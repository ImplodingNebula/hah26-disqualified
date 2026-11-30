"""Files the app writes into data/cache must never be listed as saved runs."""
import json

from app import store


def test_app_written_files_are_not_saved_runs(tmp_path):
    cache = tmp_path / "cache"
    cache.mkdir()
    run = {"prompt": "freeze hiring", "record": {"title": "Hiring freeze"}}
    (cache / "hiring-freeze.json").write_text(json.dumps(run), encoding="utf-8")
    (cache / "auto-0123456789ab.json").write_text(json.dumps(run), encoding="utf-8")
    (cache / ".embeddings-gemini-some-model.json").write_text(json.dumps({"vectors": {}}), encoding="utf-8")

    runs = store.load_saved_runs(tmp_path)

    assert [r["prompt"] for r in runs] == ["freeze hiring"]
