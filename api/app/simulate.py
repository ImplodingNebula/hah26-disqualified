"""The simulate flow: saved run -> (interpret) -> predict -> repair -> save."""
import copy
import hashlib
import json
import re

from . import llm, lookup, store
from .config import get_settings
from .errors import fail
from .validate import MIN_EFFECTS, Context, check_record, repair_record

FORMAT_RULES = """Return ONE JSON object and nothing else, shaped like this:
{
  "title": "<= 60 chars, states the change",
  "summary": "one or two plain sentences describing the change",
  "category": "layoff | new-team | policy | budget | restructure | tooling",
  "epicentres": ["node ids where the change lands directly (1-3)"],
  "graphChanges": {"addNodes": [], "addEdges": [], "removeNodes": [], "resize": [{"id": "node id", "headcount": 29}]},
  "effects": [
    {"id": "fx01", "node": "node id", "via": null, "hop": 0, "horizon": "short or long",
     "polarity": "positive or negative", "strength": 0.05-1.0,
     "title": "<= 48 chars, the effect in a few words",
     "reason": "one or two plain sentences naming the causal mechanism",
     "evidence": [{"type": "policy", "id": "pol-...", "quote": "exact phrase copied from that policy"},
                  {"type": "event", "id": "evt-...", "quote": "what happened then, in brief"}]}
  ]
}
Rules (your answer is checked against these):
1. Every node, via, epicentre and evidence id must exist in the data given.
2. via is null only for an epicentre at hop 0. Otherwise via must be a neighbour of the node (its parent, its child,
   or joined by a dependency edge in either direction) and must itself have an effect with hop one lower.
   Effects form causal chains that spread out from the epicentres.
3. A node has at most 3 effects. Mixed outcomes are good: a team can lose short term and gain long term.
4. Max hop is 4. Aim for 8-16 nodes and 12-24 effects.
5. Policy quotes must be exact substrings of the policy text given. Event evidence may only cite the past events given.
Horizon "short" means about 3 months, "long" about 2 years. Use past events as precedent and cite them."""

SYSTEM = ("You are an organisational analyst for a fictional company. Given a proposed business change, you predict how "
          "it ripples through the company's org graph. You answer with JSON only.\n\n" + FORMAT_RULES)

INTERPRET_SYSTEM = ("You read a proposed business change and decide whether it creates a NEW team or department that "
                    "does not exist yet. Answer with JSON only:\n"
                    '{"addsNode": true or false, "node": {"name": "...", "short": "<= 8 letters", "kind": "team or department", '
                    '"headcount": 10, "description": "one sentence"}, "suggestedLevel": 1 or 2, "suggestedParent": "existing node id"}\n'
                    'When addsNode is false, use "node": null.')


# ---------------------------------------------------------------- helpers

def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "new"


def short_hash(*parts) -> str:
    return hashlib.sha1(json.dumps(parts, sort_keys=True).encode("utf-8")).hexdigest()[:12]


def company_text(company: dict) -> str:
    nodes = [f"{n['id']} | {n['name']} | level {n['level']} | parent {n['parent']} | {n['headcount']} people | {n['description']}"
             for n in company["nodes"]]
    edges = [f"{e['source']} {e['label']} {e['target']} ({e['kind']}, {e['weight']})" for e in company["edges"]]
    return "NODES (id | name | level | parent | headcount | description)\n" + "\n".join(nodes) + \
           "\n\nDEPENDENCY EDGES (source label target)\n" + "\n".join(edges)


def events_text(events: list[dict]) -> str:
    out = []
    for e in events:
        out.append(f"[{e['id']}] {e.get('date', '')} {e['title']} ({e.get('category', '')}): {e.get('summary', '')}")
        for fx in e.get("effects", []):
            out.append(f"  - {fx['node']} via={fx.get('via')} hop={fx.get('hop')} {fx.get('horizon')} {fx.get('polarity')} "
                       f"{fx.get('strength')}: {fx.get('title')} - {fx.get('reason', '')}")
    return "\n".join(out)


def policy_text(sections: list[dict]) -> str:
    return "\n\n".join(f"[{s['policy']}] {s['title']} / {s['heading']}\n{s['text']}" for s in sections)


def check_placement(placement: dict | None, company: dict) -> dict | None:
    if placement is None:
        return None
    level, parent = placement.get("level"), placement.get("parent")
    if not isinstance(level, int) or parent not in {n["id"] for n in company["nodes"]}:
        raise fail(400, "bad_placement", "Pick a level and an existing parent for the new team.")
    return {"level": level, "parent": parent}


# ---------------------------------------------------------------- saved runs

def find_hand_run(data_dir, norm: str) -> dict | None:
    for run in store.load_saved_runs(data_dir):
        if store.normalise_prompt(run.get("prompt", "")) == norm:
            return run
    return None


def auto_path(data_dir, *key):
    return store.cache_dir(data_dir) / f"auto-{short_hash(*key)}.json"


def read_auto(path) -> dict | None:
    try:
        return store.read_json(path) if path.exists() else None
    except ValueError:
        return None


def write_auto(path, data: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2), encoding="utf-8")


def needs_placement(interp: dict, proposal: dict | None = None) -> dict:
    node = proposal or interp["node"]
    return {"status": "needs_placement", "proposal": {
        "name": node["name"], "short": node.get("short", ""), "kind": node.get("kind", "team"),
        "headcount": node.get("headcount", 0), "description": node.get("description", ""),
        "suggestedLevel": interp["suggestedLevel"], "suggestedParent": interp["suggestedParent"]}}


def apply_placement(record: dict, placement: dict, ctx: Context) -> dict:
    """Move the new node(s) of a saved record to the user's level and parent, keeping rule 2 true."""
    rec = copy.deepcopy(record)
    changed = False
    for n in (rec.get("graphChanges") or {}).get("addNodes") or []:
        if n.get("level") != placement["level"] or n.get("parent") != placement["parent"]:
            changed = True
        n["level"], n["parent"] = placement["level"], placement["parent"]
        n["kind"] = "department" if placement["level"] == 1 else "team"
    return repair_record(rec, ctx)[0] if changed else rec


def retrieved_from_record(record: dict, ctx: Context, policies: list[dict], events: list[dict]) -> list[dict]:
    """List what a saved record cites, in the same shape as a model run's retrieved list."""
    out, seen = [], set()
    titles = {e["id"]: e["title"] for e in events}
    ptitles = {p["id"]: p for p in policies}
    for fx in record.get("effects", []):
        for ev in fx.get("evidence", []):
            key = (ev["type"], ev["id"])
            if key in seen:
                continue
            seen.add(key)
            if ev["type"] == "policy" and ev["id"] in ptitles:
                p = ptitles[ev["id"]]
                sec = next((s["heading"] for s in p["sections"] if ev.get("quote") and ev["quote"] in s["text"]), None)
                item = {"type": "policy", "id": p["id"], "title": p["title"]}
                if sec:
                    item["section"] = sec
                out.append(item)
            elif ev["type"] == "event" and ev["id"] in titles:
                out.append({"type": "event", "id": ev["id"], "title": titles[ev["id"]]})
    return out


# ---------------------------------------------------------------- model steps

def call_json(system: str, user: str, fast: bool = False) -> dict:
    try:
        return llm.extract_json(llm.complete(system, user, fast=fast))
    except ValueError:
        return {}


def interpret(prompt: str, company: dict) -> dict:
    """One model call: does the proposal create a new team or department?

    A yes/no reading of the proposal, so the quick model does it and the main one is kept
    for the prediction itself.
    """
    data = call_json(INTERPRET_SYSTEM, f"{company_text(company)}\n\nPROPOSAL: {prompt}", fast=True)
    node = data.get("node")
    if not data.get("addsNode") or not isinstance(node, dict) or not node.get("name"):
        return {"addsNode": False, "node": None, "suggestedLevel": None, "suggestedParent": None}
    by_id = {n["id"]: n for n in company["nodes"]}
    parent = data.get("suggestedParent")
    if parent not in by_id:
        parent = "exec"
    level = min(by_id[parent]["level"] + 1, max(lv["id"] for lv in company["levels"]))
    node.setdefault("short", node["name"][:8].upper())
    node["kind"] = "department" if level == 1 else "team"
    node["headcount"] = node["headcount"] if isinstance(node.get("headcount"), int) else 8
    node.setdefault("description", "")
    return {"addsNode": True, "node": node, "suggestedLevel": level, "suggestedParent": parent}


def with_new_node(rec: dict, proposal: dict, placement: dict) -> dict:
    """Make sure the record adds the proposed node at the user's chosen place."""
    rec = copy.deepcopy(rec)
    changes = rec.setdefault("graphChanges", {})
    if not isinstance(changes, dict):
        changes = rec["graphChanges"] = {}
    nodes = [n for n in changes.get("addNodes") or [] if isinstance(n, dict)]
    node = nodes[0] if nodes else {}
    node.update({"id": node.get("id") or "new-" + slug(proposal["name"]), "name": proposal["name"],
                 "short": proposal.get("short") or proposal["name"][:8].upper(),
                 "kind": "department" if placement["level"] == 1 else "team",
                 "level": placement["level"], "parent": placement["parent"],
                 "headcount": proposal.get("headcount", 0), "description": proposal.get("description", "")})
    changes["addNodes"] = [node]
    return rec


def predict(prompt: str, proposal: dict | None, placement: dict | None, ctx: Context,
            events: list[dict], policies: list[dict]) -> tuple[dict, list[dict]]:
    sections = lookup.top_sections(prompt, policies, 6)
    user = (f"{company_text(ctx.company)}\n\nPAST EVENTS (precedent; cite by id)\n{events_text(events)}\n\n"
            f"POLICY SECTIONS (cite policy id; quotes must be copied exactly)\n{policy_text(sections)}\n\n"
            f"PROPOSED CHANGE: {prompt}\n")
    if proposal and placement:
        user += (f"This change creates a new node with id new-{slug(proposal['name'])}: {proposal['name']} "
                 f"({proposal.get('kind', 'team')}, {proposal.get('headcount', 0)} people, {proposal.get('description', '')}), "
                 f"placed at level {placement['level']} under parent {placement['parent']}. Add it in graphChanges.addNodes "
                 f"with that id, level and parent.\n")
    problem = ""
    for attempt in range(2):
        data = call_json(SYSTEM, user + problem)
        notes = []
        if not data:
            notes.append("the answer was not a JSON object")
            rec = None
        else:
            if proposal and placement:
                data = with_new_node(data, proposal, placement)
            rec, notes = repair_record(data, ctx)
            if len(rec["effects"]) < MIN_EFFECTS:
                notes.append(f"only {len(rec['effects'])} usable effects survived, at least {MIN_EFFECTS} are needed")
            notes += check_record(rec, ctx)
        if not notes:
            rec["id"] = "run-" + short_hash(prompt, placement)[:8]
            rec.setdefault("summary", "")
            rec.setdefault("category", "restructure")
            return rec, [{"type": "policy", "id": s["policy"], "title": s["title"], "section": s["heading"]} for s in sections]
        problem = "\nYour previous answer was rejected: " + "; ".join(notes[:8]) + ". Return the corrected JSON object only."
    raise fail(502, "bad_output", "The model's answer could not be turned into a usable prediction. "
                                  "Try again, rephrase the proposal, or pick a saved proposal.")


# ---------------------------------------------------------------- entry point

def simulate(prompt: str, placement: dict | None, proposal: dict | None) -> dict:
    s = get_settings()
    d = s.data_dir
    norm = store.normalise_prompt(prompt)
    if not norm:
        raise fail(400, "empty_prompt", "Type a proposal first, for example: Cut Customer Support by 15%.")
    company = store.load_company(d)
    placement = check_placement(placement, company)
    policies, events = store.load_policies(d), store.load_events(d)
    ctx = Context(company, policies, events)

    def ok(record, source, retrieved, provider=None, model=None):
        # quick: the lighter model answered in place of the main one (it was busy or too slow).
        quick = bool(model) and model != s.model and model == s.fast_model
        return {"status": "ok", "record": record, "source": source, "provider": provider,
                "model": model, "quick": quick, "retrieved": retrieved}

    hand = find_hand_run(d, norm)
    base_path = auto_path(d, norm)
    run = hand or read_auto(base_path)
    interp = run.get("interpret") if run else None
    adds = bool(interp and interp.get("addsNode"))
    if run:
        if adds and not placement:
            return needs_placement(interp)
        if hand:
            rec = apply_placement(run["record"], placement, ctx) if adds else run["record"]
            return ok(rec, "saved", retrieved_from_record(rec, ctx, policies, events))
        if not adds and run.get("record"):
            return ok(run["record"], "saved", run.get("retrieved", []), run.get("provider"), run.get("model"))
        hit = read_auto(auto_path(d, norm, placement))
        if hit and hit.get("record"):
            return ok(hit["record"], "saved", hit.get("retrieved", []), hit.get("provider"), hit.get("model"))
        if adds:
            proposal = proposal or interp["node"]
    else:
        llm.require_configured()
        if not placement:
            interp = interpret(prompt, company)
            if interp["addsNode"]:
                write_auto(base_path, {"prompt": prompt, "interpret": interp, "record": None})
                return needs_placement(interp)
        elif not proposal:
            interp = interpret(prompt, company)
            if interp["addsNode"]:
                proposal = interp["node"]
            else:
                placement = None
        if proposal is None:
            placement = None
        if proposal and not placement:
            raise fail(400, "bad_placement", "Pick a level and an existing parent for the new team.")
    if proposal is not None:
        proposal = {**proposal, "name": str(proposal.get("name") or "New team")}
    llm.require_configured()
    llm.forget_answer()
    record, retrieved = predict(prompt, proposal, placement, ctx, events, policies)
    # Name the model that really answered: it is the stand-in when the main one was busy.
    model = llm.answered_by() or s.model
    saved = {"prompt": prompt, "record": record, "retrieved": retrieved, "provider": s.provider, "model": model}
    if placement and proposal:
        write_auto(auto_path(d, norm, placement), saved)
        if not run:
            write_auto(base_path, {"prompt": prompt, "interpret": {
                "addsNode": True, "node": proposal, "suggestedLevel": placement["level"],
                "suggestedParent": placement["parent"]}, "record": None})
    else:
        write_auto(base_path, {**saved, "interpret": None})
    return ok(record, "model", retrieved, s.provider, model)
