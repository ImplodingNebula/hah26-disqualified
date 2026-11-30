"""Settings a model refuses must be dropped, not turned into a failed request."""
import sys
import types

from app import llm


def test_unsupported_params_are_dropped(monkeypatch):
    fake = types.ModuleType("litellm")
    fake.drop_params = False
    monkeypatch.setitem(sys.modules, "litellm", fake)
    assert llm._litellm().drop_params is True
