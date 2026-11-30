"""The five impact-record rules: a strict checker, a repair step for model output, and a CLI.

Run the CLI from api/:  py -3 -m app.validate ../data
"""
import copy
import sys
from pathlib import Path

from . import store

MAX_HOP = 4
MAX_PER_NODE = 3
MIN_EFFECTS = 4
HORIZONS = ("short", "long")
POLARITIES = ("positive", "negative")


class Context:
    """What a record is checked against: the graph, the policy texts and the past events."""

    def __init__(self, company: dict, policies: list[dict], events: list[dict]):
        self.company = company
        self.policy_text = {p["id"]: p["_raw"] for p in policies}
        self.event_ids = {e["id"] for e in events}

    def graph(self, record: dict) -> "Graph":
        return Graph(self.company, record.get("graphChanges") or {})


class Graph:
    """Company nodes and edges plus the additions of one record."""

    def __init__(self, company: dict, changes: dict):
        self.nodes = {n["id"]: n for n in company["nodes"]}
        for n in changes.get("addNodes") or []:
            self.nodes[n["id"]] = n
        self.links: dict[str, set[str]] = {i: set() for i in self.nodes}
        for n in self.nodes.values():
            if n.get("parent") in self.nodes:
                self._link(n["id"], n["parent"])
        for e in list(company["edges"]) + list(changes.get("addEdges") or []):
            if e["source"] in self.nodes and e["target"] in self.nodes:
                self._link(e["source"], e["target"])

    def _link(self, a: str, b: str):
        self.links[a].add(b)
        self.links[b].add(a)

    def neighbours(self, node: str) -> set[str]:
        return self.links.get(node, set())


def check_record(record: dict, ctx: Context) -> list[str]:
    """Return a list of problems (empty when the record satisfies every rule)."""
    problems: list[str] = []
    g = ctx.graph(record)
    epicentres = record.get("epicentres") or []
    if not 1 <= len(epicentres) <= 3:
        problems.append("epicentres must list 1 to 3 nodes")
    for e in epicentres:
        if e not in g.nodes:
            problems.append(f"epicentre '{e}' is not a known node")  # rule 1
    effects = record.get("effects") or []
    by_node: dict[str, list[dict]] = {}
    seen_ids = set()
    for fx in effects:
        by_node.setdefault(fx.get("node"), []).append(fx)
        if fx.get("id") in seen_ids:
            problems.append(f"effect id '{fx.get('id')}' is used twice")
        seen_ids.add(fx.get("id"))
    for fx in effects:
        fid, node, via, hop = fx.get("id"), fx.get("node"), fx.get("via"), fx.get("hop")
        if node not in g.nodes:
            problems.append(f"{fid}: node '{node}' is not a known node")  # rule 1
            continue
        if not isinstance(hop, int) or not 0 <= hop <= MAX_HOP:
            problems.append(f"{fid}: hop must be a whole number from 0 to {MAX_HOP}")  # rule 4
            continue
        if via is None:  # rule 2
            if node not in epicentres or hop != 0:
                problems.append(f"{fid}: via is null but node '{node}' is not an epicentre at hop 0")
        else:
            if via not in g.nodes:
                problems.append(f"{fid}: via '{via}' is not a known node")  # rule 1
            elif via not in g.neighbours(node):
                problems.append(f"{fid}: via '{via}' is not a neighbour of '{node}'")
            elif not any(o.get("hop") == hop - 1 for o in by_node.get(via, [])):
                problems.append(f"{fid}: no effect on '{via}' with hop {hop - 1} to pass this one on")
            if hop == 0:
                problems.append(f"{fid}: hop 0 effects must have via null")
        s = fx.get("strength")
        if not isinstance(s, (int, float)) or not 0.05 <= s <= 1:
            problems.append(f"{fid}: strength must be between 0.05 and 1")
        if fx.get("horizon") not in HORIZONS:
            problems.append(f"{fid}: horizon must be short or long")
        if fx.get("polarity") not in POLARITIES:
            problems.append(f"{fid}: polarity must be positive or negative")
        for ev in fx.get("evidence") or []:
            problems += _check_evidence(fid, ev, ctx)
        if len(fx.get("evidence") or []) > 2:
            problems.append(f"{fid}: at most 2 evidence items")
    for node, fxs in by_node.items():
        if len(fxs) > MAX_PER_NODE:  # rule 3
            problems.append(f"node '{node}' has {len(fxs)} effects (max {MAX_PER_NODE})")
    return problems


def _check_evidence(fid: str, ev: dict, ctx: Context) -> list[str]:
    kind, eid = ev.get("type"), ev.get("id")
    if kind == "policy":
        text = ctx.policy_text.get(eid)
        if text is None:
            return [f"{fid}: evidence cites unknown policy '{eid}'"]
        if ev.get("quote") and ev["quote"] not in text:  # rule 5
            return [f"{fid}: quote is not an exact substring of policy '{eid}'"]
        return []
    if kind == "event":
        if eid not in ctx.event_ids:  # rule 5
            return [f"{fid}: evidence cites unknown past event '{eid}'"]
        return []
    return [f"{fid}: evidence type must be policy or event"]


# ---------------------------------------------------------------- repair

def repair_record(record: dict, ctx: Context) -> tuple[dict, list[str]]:
    """Fix model output so it satisfies the rules where possible. Returns (record, notes)."""
    rec = copy.deepcopy(record)
    notes: list[str] = []
    rec["graphChanges"] = _clean_changes(rec.get("graphChanges"), ctx.company)
    g = ctx.graph(rec)
    rec["kind"] = "prediction"
    rec["title"] = str(rec.get("title") or "Predicted impact")[:60]
    rec["epicentres"] = [e for e in (rec.get("epicentres") or []) if e in g.nodes][:3]
    if not rec["epicentres"]:
        notes.append("the record has no valid epicentre")
    fxs = []
    for fx in rec.get("effects") or []:
        if not isinstance(fx, dict) or fx.get("node") not in g.nodes:
            notes.append(f"dropped an effect on unknown node '{fx.get('node') if isinstance(fx, dict) else fx}'")
            continue
        if fx.get("horizon") not in HORIZONS or fx.get("polarity") not in POLARITIES:
            notes.append(f"dropped an effect on '{fx['node']}' with a bad horizon or polarity")
            continue
        try:
            fx["strength"] = min(1.0, max(0.05, float(fx.get("strength"))))  # clamp
        except (TypeError, ValueError):
            fx["strength"] = 0.5
        fx["title"] = str(fx.get("title") or "")[:48]
        fx["evidence"] = _repair_evidence(fx.get("evidence"), ctx)[:2]
        fxs.append(fx)
    # All effects on one node share a hop (it depends only on the node's neighbours), so capping
    # a node to its strongest effects can never orphan an effect that leans on it.
    fxs = _cap_per_node(_resolve_chains(fxs, rec["epicentres"], g))
    for i, fx in enumerate(fxs, 1):
        fx["id"] = f"fx{i:02d}"
    rec["effects"] = fxs
    return rec, notes


def _clean_changes(changes, company: dict) -> dict:
    """Keep only well-formed graph additions whose ends exist."""
    changes = changes if isinstance(changes, dict) else {}
    ids = {n["id"] for n in company["nodes"]}
    nodes = []
    for n in changes.get("addNodes") or []:
        if isinstance(n, dict) and n.get("id") and n.get("name") and n["id"] not in ids:
            n.setdefault("short", n["name"][:8].upper())
            n["level"] = n["level"] if isinstance(n.get("level"), int) else 2
            n.setdefault("kind", "team")
            n.setdefault("headcount", 0)
            n.setdefault("description", "")
            nodes.append(n)
            ids.add(n["id"])
    edges = [e for e in changes.get("addEdges") or []
             if isinstance(e, dict) and e.get("source") in ids and e.get("target") in ids]
    for i, e in enumerate(edges, 1):
        e.setdefault("id", f"n{i:02d}")
        e.setdefault("kind", "supports")
        e.setdefault("label", "works with")
        e.setdefault("weight", 0.5)
    out = {"addNodes": nodes, "addEdges": edges}
    out["removeNodes"] = [i for i in changes.get("removeNodes") or [] if i in ids]
    out["resize"] = [r for r in changes.get("resize") or [] if isinstance(r, dict) and r.get("id") in ids]
    return {k: v for k, v in out.items() if v}


def _repair_evidence(items, ctx: Context) -> list[dict]:
    kept = []
    for ev in items or []:
        if not isinstance(ev, dict):
            continue
        if ev.get("type") == "policy" and ev.get("id") in ctx.policy_text:
            quote = ev.get("quote") or ""
            if quote not in ctx.policy_text[ev["id"]]:
                quote = ""  # keep the citation, drop the made-up wording
            kept.append({"type": "policy", "id": ev["id"], "quote": quote})
        elif ev.get("type") == "event" and ev.get("id") in ctx.event_ids:
            kept.append({"type": "event", "id": ev["id"], "quote": ev.get("quote") or ""})
    return kept


def _resolve_chains(fxs: list[dict], epicentres: list[str], g: Graph) -> list[dict]:
    """Recompute `via` and `hop` level by level, starting from the epicentres."""
    hops: dict[str, set[int]] = {}  # node -> hops of the effects placed so far
    placed: list[dict] = []
    rest = list(fxs)
    for fx in [f for f in rest if f.get("via") is None and f["node"] in epicentres]:
        fx["hop"] = 0
        placed.append(fx)
        rest.remove(fx)
        hops.setdefault(fx["node"], set()).add(0)
    for level in range(1, MAX_HOP + 1):
        snapshot = {n: set(h) for n, h in hops.items()}
        for fx in list(rest):
            ready = sorted(n for n in g.neighbours(fx["node"]) if level - 1 in snapshot.get(n, ()))
            if not ready:
                continue
            if fx.get("via") not in ready:
                fx["via"] = ready[0]  # via was wrong: use a neighbour that has a lower-hop effect
            fx["hop"] = level
            placed.append(fx)
            rest.remove(fx)
            hops.setdefault(fx["node"], set()).add(level)
    return placed


def _cap_per_node(fxs: list[dict]) -> list[dict]:
    keep = set()
    for node in {f["node"] for f in fxs}:
        mine = sorted((f for f in fxs if f["node"] == node), key=lambda f: -f["strength"])
        keep.update(id(f) for f in mine[:MAX_PER_NODE])
    return [f for f in fxs if id(f) in keep]


# ---------------------------------------------------------------- CLI

def validate_data_dir(data_dir: Path) -> list[str]:
    problems: list[str] = []
    company = store.load_company(data_dir)
    policies = store.load_policies(data_dir)
    for p in policies:
        for key in ("id", "title", "owner", "updated"):
            if not p["_meta"].get(key):
                problems.append(f"policy {p['id'] or '?'}: front matter is missing '{key}'")
        if not p["sections"]:
            problems.append(f"policy {p['id'] or '?'}: no '##' sections")
    events = store.load_events(data_dir)
    ctx = Context(company, policies, events)
    for path in sorted((data_dir / "events").glob("*.json")):
        rec = store.read_json(path)
        if path.stem != rec.get("id"):
            problems.append(f"{path.name}: file name does not match id '{rec.get('id')}'")
        problems += [f"{path.name}: {m}" for m in check_record(rec, ctx)]
    for path in sorted(store.cache_dir(data_dir).glob("*.json")):
        run = store.read_json(path)
        if run.get("record"):
            problems += [f"{path.name}: {m}" for m in check_record(run["record"], ctx)]
    return problems


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: py -3 -m app.validate <data_dir>")
        return 2
    problems = validate_data_dir(Path(argv[1]))
    for line in problems:
        print(line)
    print(f"{len(problems)} problem(s)" if problems else "ok: no problems found")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
