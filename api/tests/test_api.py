import json

from app import llm, lookup, simulate, store

from .conftest import fx, good_effects, record

PLAIN = "cut core platform by 10"


def model_record(**kw):
    return record(good_effects(), **kw)


def test_health_and_data_endpoints(client):
    h = client.get("/api/health").json()
    assert h["provider"] == "gemini" and h["configured"] is True
    assert client.get("/api/company").json()["company"]["name"] == "Test Co"
    assert client.get("/api/events").json()[0]["id"] == "evt-1"
    pol = client.get("/api/policies").json()[0]
    assert pol["id"] == "pol-notice" and pol["sections"][0] == {
        "heading": "1. Notice", "text": "Staff affected by a layoff receive twelve weeks of notice before leaving."}
    sug = client.get("/api/suggestions").json()
    assert {s["prompt"]: s["addsNode"] for s in sug} == {"Cut Core Platform by 10%": False, "Form an AI team": True}


def test_saved_run_matches_after_normalising_and_needs_no_key(client, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY")
    r = client.post("/api/simulate", json={"prompt": "  CUT  Core Platform, by 10%!! "})
    body = r.json()
    assert r.status_code == 200 and body["status"] == "ok" and body["source"] == "saved"
    assert body["record"]["id"] == "run-cut"


def test_saved_run_that_adds_a_node_asks_for_placement(client):
    body = client.post("/api/simulate", json={"prompt": "form an AI team"}).json()
    assert body["status"] == "needs_placement"
    assert body["proposal"] == {"name": "AI Team", "short": "AI", "kind": "team", "headcount": 5, "description": "d",
                                "suggestedLevel": 2, "suggestedParent": "eng"}


def test_placement_rewrites_the_new_node_and_keeps_chains_valid(client, data_dir):
    from app.validate import Context, check_record
    body = client.post("/api/simulate", json={"prompt": "Form an AI team", "placement": {"level": 2, "parent": "cs"}}).json()
    rec = body["record"]
    new = rec["graphChanges"]["addNodes"][0]
    assert (new["level"], new["parent"]) == (2, "cs")
    ctx = Context(json.loads((data_dir / "company.json").read_text()), store.load_policies(data_dir), store.load_events(data_dir))
    assert check_record(rec, ctx) == []  # eng was the old parent; the chain through it had to be repaired
    assert not any(e["via"] == "new-ai" and e["node"] == "eng" for e in rec["effects"])


def test_unknown_parent_is_a_clear_error(client):
    r = client.post("/api/simulate", json={"prompt": "Form an AI team", "placement": {"level": 2, "parent": "ghost"}})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "bad_placement"


def test_model_path_saves_and_replays_without_a_model(client, model, data_dir):
    model.replies = [{"addsNode": False, "node": None}, model_record()]
    first = client.post("/api/simulate", json={"prompt": "Freeze all hiring"}).json()
    assert first["status"] == "ok" and first["source"] == "model" and first["provider"] == "gemini"
    assert first["quick"] is False  # the main model answered
    assert list((data_dir / "cache").glob("auto-*.json"))
    assert len(model.calls) == 2
    again = client.post("/api/simulate", json={"prompt": "freeze all hiring!"}).json()
    assert again["source"] == "saved" and again["record"]["effects"] == first["record"]["effects"]
    assert len(model.calls) == 2  # no new model call


def test_unknown_prompt_that_adds_a_node_goes_through_placement(client, model):
    model.replies = [{"addsNode": True, "node": {"name": "Data Guild", "short": "GUILD", "kind": "team", "headcount": 6,
                                                 "description": "x"}, "suggestedLevel": 2, "suggestedParent": "eng"}]
    first = client.post("/api/simulate", json={"prompt": "Start a data guild"}).json()
    assert first["status"] == "needs_placement" and first["proposal"]["suggestedParent"] == "eng"
    effects = [fx(1, "new-data-guild", None, 0, 0.8), fx(2, "cs", "new-data-guild", 1), fx(3, "support", "cs", 2),
               fx(4, "qa", "support", 3)]
    model.replies = [record(effects, epicentres=("new-data-guild",))]  # model forgot addNodes: the app adds it
    done = client.post("/api/simulate", json={"prompt": "Start a data guild", "placement": {"level": 2, "parent": "cs"},
                                              "proposal": first["proposal"]}).json()
    assert done["status"] == "ok"
    assert done["record"]["graphChanges"]["addNodes"][0]["parent"] == "cs"
    assert len(model.calls) == 2  # one interpret call earlier, then only the prediction call


def test_too_few_effects_retries_once_then_succeeds(client, model):
    thin = record(good_effects()[:2])
    model.replies = [{"addsNode": False}, thin, model_record()]
    body = client.post("/api/simulate", json={"prompt": "Do something new"}).json()
    assert body["status"] == "ok"
    assert len(model.calls) == 3 and "rejected" in model.calls[2]


def test_too_few_effects_twice_fails_with_a_plain_message(client, model, data_dir):
    thin = record(good_effects()[:2])
    model.replies = [{"addsNode": False}, thin, thin]
    r = client.post("/api/simulate", json={"prompt": "Do something new"})
    assert r.status_code == 502 and r.json()["detail"]["code"] == "bad_output"
    assert not list((data_dir / "cache").glob("auto-*.json"))


def test_no_provider_error_body(client, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY")
    r = client.post("/api/simulate", json={"prompt": "Something never saved"})
    assert r.status_code == 503
    assert r.json() == {"detail": {"code": "no_provider", "message":
                        "No model provider is configured. Add GEMINI_API_KEY to .env, or pick a saved proposal."}}
    assert client.get("/api/health").json()["configured"] is False


def test_missing_prompt_uses_the_same_error_shape(client):
    r = client.post("/api/simulate", json={})
    assert r.status_code == 400 and set(r.json()["detail"]) == {"code", "message"}


def test_extract_json_handles_fences_and_chatter():
    text = 'Sure!\n```json\n{"a": {"b": "}"}, "c": 1}\n```\nhope that helps'
    assert llm.extract_json(text) == {"a": {"b": "}"}, "c": 1}


# ------------------------------------------------------------ lookup

def test_keyword_only_fallback_when_embeddings_raise(env, data_dir, caplog):
    sections = lookup.top_sections("hiring freeze approval", store.load_policies(data_dir))
    assert sections[0]["heading"] == "2. Hiring"
    lookup.top_sections("hiring freeze approval", store.load_policies(data_dir))
    assert sum("keyword search only" in r.message for r in caplog.records) == 1  # logged once
    assert lookup.embeddings_working() is False


def test_embeddings_are_blended_and_cached(env, data_dir, monkeypatch):
    calls = []

    def fake_embed(texts):
        calls.append(len(texts))
        return [[1.0, 0.0] if "Notice" in t else [0.0, 1.0] for t in texts]
    monkeypatch.setattr(llm, "embed", fake_embed)
    pols = store.load_policies(data_dir)
    # keywords point at hiring, but the query vector matches the notice section
    top = lookup.top_sections("Notice hiring", pols, limit=2)
    assert {s["heading"] for s in top} == {"1. Notice", "2. Hiring"}
    lookup.top_sections("Notice hiring", pols)
    assert calls == [3]  # two sections and the query, embedded once; the second search reads the cache
    assert list((data_dir / "cache").glob(".embeddings-gemini-*.json"))


def test_anthropic_has_no_embeddings(env, monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "anthropic")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "k")
    assert llm.embeddings_available() is False


def test_bm25_ranks_the_matching_doc_first():
    scores = lookup.bm25("severance notice", ["lunch menu", "severance notice period", "notice board"])
    assert scores.index(max(scores)) == 1
