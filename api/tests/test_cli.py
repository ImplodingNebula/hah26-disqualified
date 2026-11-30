import json

from app import validate

from .conftest import fx, good_effects, record


def test_clean_data_dir_has_no_problems(data_dir):
    assert validate.validate_data_dir(data_dir) == []


def test_bad_event_and_policy_are_reported(data_dir, capsys):
    bad = record(good_effects())
    bad["id"] = "evt-bad"
    bad["effects"][1]["via"] = "mobile"
    (data_dir / "events" / "evt-bad.json").write_text(json.dumps(bad))
    (data_dir / "policies" / "pol-x.md").write_text("---\nid: pol-x\ntitle: T\n---\n\n## 1. A\ntext\n")
    code = validate.main(["validate", str(data_dir)])
    out = capsys.readouterr().out
    assert code == 1
    assert "evt-bad.json" in out and "pol-x" in out and "owner" in out
