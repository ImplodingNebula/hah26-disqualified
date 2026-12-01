from pathlib import Path

from app import eval_retrieval

DATA = Path(__file__).resolve().parents[2] / "data"


def test_lookup_beats_random_baseline():
    r = eval_retrieval.evaluate(DATA)
    assert r["records"] >= 8
    assert r["recall"] > r["random_recall"]
    assert r["top1_precision"] >= 0.5
