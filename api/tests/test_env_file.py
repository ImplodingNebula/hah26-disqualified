"""The .env loader: values are read, comments and blanks skipped, real variables win."""
import os

from app.config import load_env_file


def test_env_file_sets_missing_values_only(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    env.write_text('# comment\nAFTERSHOCK_A=from-file\nAFTERSHOCK_B="quoted"\nAFTERSHOCK_EMPTY=\n\nnot a pair\n')
    monkeypatch.delenv("AFTERSHOCK_A", raising=False)
    monkeypatch.delenv("AFTERSHOCK_EMPTY", raising=False)
    monkeypatch.setenv("AFTERSHOCK_B", "already-set")

    load_env_file(env)

    assert os.environ["AFTERSHOCK_A"] == "from-file"
    assert os.environ["AFTERSHOCK_B"] == "already-set"
    assert "AFTERSHOCK_EMPTY" not in os.environ
    monkeypatch.delenv("AFTERSHOCK_A")


def test_missing_env_file_is_ignored(tmp_path):
    load_env_file(tmp_path / "nope.env")
