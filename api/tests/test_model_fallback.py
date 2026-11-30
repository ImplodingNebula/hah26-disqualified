"""When the main model is overloaded or slow, the quick model answers instead."""
import sys
import types

import pytest
from fastapi import HTTPException

from app import llm

from .conftest import good_effects, record

MAIN, FAST = "gemini/gemini-3.6-flash", "gemini/gemini-3.5-flash-lite"


class ServiceUnavailableError(Exception):
    status_code = 503


class AuthenticationError(Exception):
    status_code = 401


class FakeProvider:
    """Stands in for the litellm module: per-model replies or errors, and a log of who was asked."""

    def __init__(self, monkeypatch, answers):
        self.answers, self.asked = answers, []
        mod = types.ModuleType("litellm")
        mod.completion = self.completion
        monkeypatch.setitem(sys.modules, "litellm", mod)

    def completion(self, model, **kw):
        self.asked.append(model)
        answer = self.answers[model]
        if isinstance(answer, list):
            answer = answer.pop(0)
        if isinstance(answer, Exception):
            raise answer
        message = types.SimpleNamespace(content=answer)
        return types.SimpleNamespace(choices=[types.SimpleNamespace(message=message)])


def test_busy_main_model_falls_back_to_the_quick_one(env, monkeypatch):
    provider = FakeProvider(monkeypatch, {MAIN: ServiceUnavailableError(), FAST: '{"ok": 1}'})
    assert llm.complete("s", "u") == '{"ok": 1}'
    assert provider.asked == [MAIN, FAST]
    assert llm.answered_by() == "gemini-3.5-flash-lite"


def test_a_rejected_key_is_not_retried_on_another_model(env, monkeypatch):
    provider = FakeProvider(monkeypatch, {MAIN: AuthenticationError(), FAST: "{}"})
    with pytest.raises(HTTPException) as err:
        llm.complete("s", "u")
    assert err.value.detail["code"] == "bad_key"
    assert provider.asked == [MAIN]


def test_both_models_busy_says_so_plainly(env, monkeypatch):
    FakeProvider(monkeypatch, {MAIN: ServiceUnavailableError(), FAST: ServiceUnavailableError()})
    with pytest.raises(HTTPException) as err:
        llm.complete("s", "u")
    assert err.value.status_code == 503 and err.value.detail["code"] == "busy"
    assert "internet" not in err.value.detail["message"]


def test_fast_step_asks_the_quick_model_first(env, monkeypatch):
    provider = FakeProvider(monkeypatch, {MAIN: "{}", FAST: "{}"})
    llm.complete("s", "u", fast=True)
    assert provider.asked == [FAST]


def test_fallback_can_be_switched_off(env, monkeypatch):
    monkeypatch.setenv("LLM_FAST_MODEL", "none")
    provider = FakeProvider(monkeypatch, {MAIN: ServiceUnavailableError()})
    with pytest.raises(HTTPException):
        llm.complete("s", "u", fast=True)
    assert provider.asked == [MAIN]


def test_only_the_first_step_of_a_prediction_is_marked_fast(client, model):
    model.replies = [{"addsNode": False, "node": None}, record(good_effects())]
    client.post("/api/simulate", json={"prompt": "Freeze all hiring"})
    assert model.fast == [True, False]


def test_response_and_saved_run_name_the_model_that_answered(client, env, monkeypatch, data_dir):
    import json
    provider = FakeProvider(monkeypatch, {FAST: ['{"addsNode": false, "node": null}', json.dumps(record(good_effects()))],
                                          MAIN: ServiceUnavailableError()})
    body = client.post("/api/simulate", json={"prompt": "Freeze all hiring"}).json()
    assert provider.asked == [FAST, MAIN, FAST]
    assert body["status"] == "ok" and body["model"] == "gemini-3.5-flash-lite"
    assert body["quick"] is True
    again = client.post("/api/simulate", json={"prompt": "Freeze all hiring"}).json()
    assert again["source"] == "saved" and again["quick"] is True  # the replay still says so
    saved = json.loads(next((data_dir / "cache").glob("auto-*.json")).read_text())
    assert saved["model"] == "gemini-3.5-flash-lite"
