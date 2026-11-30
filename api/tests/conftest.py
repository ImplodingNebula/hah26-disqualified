"""Small fixture data built in a temp dir, plus a fake model. No network anywhere."""
import json

import pytest
from fastapi.testclient import TestClient

from app import llm, lookup
from app.main import create_app
from app.validate import Context

POLICY = """---
id: pol-notice
title: Notice Policy
owner: ppl
updated: 2025-01-01
---

# Notice Policy

## 1. Notice
Staff affected by a layoff receive twelve weeks of notice before leaving.

## 2. Hiring
A hiring freeze needs approval from the executive office.
"""


def node(i, level, parent, name=None):
    return {"id": i, "name": name or i, "short": i.upper(), "level": level, "kind": "team" if level == 2 else "department",
            "parent": parent, "headcount": 10, "description": "d"}


def edge(i, s, t):
    return {"id": i, "source": s, "target": t, "kind": "delivers", "label": "ships to", "weight": 0.5}


COMPANY = {
    "company": {"name": "Test Co", "tagline": "t", "headcount": 100, "note": "n"},
    "levels": [{"id": 0, "name": "Executive"}, {"id": 1, "name": "Departments"}, {"id": 2, "name": "Teams"}],
    "nodes": [node("exec", 0, None), node("eng", 1, "exec"), node("cs", 1, "exec"),
              node("core", 2, "eng"), node("qa", 2, "eng"), node("mobile", 2, "eng"), node("support", 2, "cs")]
             + [node(f"x{i}", 2, None) for i in range(1, 7)],
    "edges": [edge("d1", "core", "qa"), edge("d2", "qa", "support"), edge("d3", "support", "core")]
             + [edge(f"c{i}", f"x{i}", f"x{i + 1}") for i in range(1, 6)],
}


def fx(i, node_id, via, hop, strength=0.5, evidence=None, polarity="negative", horizon="short"):
    return {"id": f"fx{i:02d}", "node": node_id, "via": via, "hop": hop, "horizon": horizon, "polarity": polarity,
            "strength": strength, "title": f"effect {i}", "reason": "because", "evidence": evidence or []}


def record(effects, epicentres=("core",), changes=None, rid="run-test"):
    rec = {"id": rid, "kind": "prediction", "title": "Test change", "summary": "s", "category": "layoff",
           "epicentres": list(epicentres), "effects": effects}
    if changes:
        rec["graphChanges"] = changes
    return rec


def good_effects():
    """Four valid effects: core -> qa -> support, core -> eng."""
    return [fx(1, "core", None, 0, 0.9), fx(2, "qa", "core", 1), fx(3, "support", "qa", 2), fx(4, "eng", "core", 1)]


EVENT = {"id": "evt-1", "kind": "past", "title": "Past event", "date": "2025-01-01", "category": "layoff",
         "summary": "s", "epicentres": ["core"], "effects": good_effects()}

SAVED_PLAIN = {"prompt": "Cut Core Platform by 10%", "interpret": None,
               "record": record(good_effects(), rid="run-cut")}
NEW_NODE = {"id": "new-ai", "name": "AI Team", "short": "AI", "level": 2, "kind": "team", "parent": "eng",
            "headcount": 5, "description": "d"}
SAVED_NEW = {"prompt": "Form an AI team",
             "interpret": {"addsNode": True, "node": {"name": "AI Team", "short": "AI", "kind": "team", "headcount": 5,
                                                      "description": "d"}, "suggestedLevel": 2, "suggestedParent": "eng"},
             "record": record([fx(1, "new-ai", None, 0, 0.8), fx(2, "eng", "new-ai", 1), fx(3, "core", "eng", 2),
                               fx(4, "qa", "core", 3)], epicentres=("new-ai",), changes={"addNodes": [NEW_NODE]},
                              rid="run-ai")}


@pytest.fixture
def data_dir(tmp_path):
    for sub in ("events", "policies", "cache"):
        (tmp_path / sub).mkdir()
    (tmp_path / "company.json").write_text(json.dumps(COMPANY))
    (tmp_path / "events" / "evt-1.json").write_text(json.dumps(EVENT))
    (tmp_path / "policies" / "pol-notice.md").write_text(POLICY)
    (tmp_path / "cache" / "plain.json").write_text(json.dumps(SAVED_PLAIN))
    (tmp_path / "cache" / "new.json").write_text(json.dumps(SAVED_NEW))
    return tmp_path


@pytest.fixture
def ctx(data_dir):
    from app import store
    return Context(COMPANY, store.load_policies(data_dir), store.load_events(data_dir))


@pytest.fixture
def env(monkeypatch, data_dir):
    monkeypatch.setenv("DATA_DIR", str(data_dir))
    monkeypatch.setenv("WEB_DIST", str(data_dir / "nope"))
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    for v in ("LLM_MODEL", "EMBED_MODEL", "LLM_FAST_MODEL"):
        monkeypatch.delenv(v, raising=False)
    monkeypatch.setattr(lookup, "_warned", False)

    def no_embeddings(texts):
        raise RuntimeError("no embeddings in tests")
    monkeypatch.setattr(llm, "embed", no_embeddings)


@pytest.fixture
def client(env):
    return TestClient(create_app())


class FakeModel:
    """Replaces llm.complete: returns queued replies in order and records every call."""

    def __init__(self):
        self.replies, self.calls, self.fast = [], [], []

    def __call__(self, system, user, fast=False):
        self.calls.append(user)
        self.fast.append(fast)
        if not self.replies:
            raise AssertionError("model called more often than the test expected")
        reply = self.replies.pop(0)
        return reply if isinstance(reply, str) else json.dumps(reply)


@pytest.fixture
def model(monkeypatch, env):
    fake = FakeModel()
    monkeypatch.setattr(llm, "complete", fake)
    return fake
