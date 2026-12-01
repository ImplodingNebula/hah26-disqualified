"""Offline evaluation of the policy lookup (keyword ranking only, no network).

Ground truth comes from the hand-written impact records: every past event and saved run lists the
policies its effects cite. For each record we query the lookup with the record's title (the kind of
sentence a user types) and measure how many of the cited policies appear in the sections handed to
the model. A random baseline is reported next to it so the number means something.

Run: cd api && ../api/.venv/Scripts/python -m app.eval_retrieval ../data
"""
import json
import sys
from pathlib import Path

from . import llm, lookup, store


def cited_policies(record: dict) -> set[str]:
    return {ev["id"] for fx in record.get("effects", []) for ev in fx.get("evidence", [])
            if ev.get("type") == "policy"}


def records(data_dir: Path) -> list[dict]:
    out = []
    for p in sorted((data_dir / "events").glob("*.json")) + sorted((data_dir / "cache").glob("*.json")):
        if p.name.startswith((".", "auto-")):
            continue
        rec = json.loads(p.read_text(encoding="utf-8"))
        if cited_policies(rec):
            out.append(rec)
    return out


def evaluate(data_dir: Path, limit: int = 6) -> dict:
    llm.embeddings_available = lambda: False  # keyword ranking only: deterministic and offline
    policies = store.load_policies(data_dir)
    sections = lookup.section_docs(policies)
    rows = []
    for rec in records(data_dir):
        query = rec.get("title") or rec.get("proposal") or rec["id"]
        gold = cited_policies(rec)
        got = {d["policy"] for d in lookup.top_sections(query, policies, limit)}
        rows.append({"id": rec["id"], "query": query, "cited": len(gold), "found": len(gold & got),
                     "top1": lookup.top_sections(query, policies, 1)[0]["policy"] in gold})
    # Expected recall of a random pick of `limit` sections, per policy, averaged over records.
    per_policy = {}
    for d in sections:
        per_policy[d["policy"]] = per_policy.get(d["policy"], 0) + 1
    n = len(sections)

    def p_hit(k: int) -> float:  # chance a policy with k sections gets at least one of `limit` random picks
        miss = 1.0
        for i in range(limit):
            miss *= max(0.0, (n - k - i) / (n - i))
        return 1 - miss

    base = [sum(p_hit(per_policy.get(pid, 1)) for pid in cited_policies(r)) / len(cited_policies(r))
            for r in records(data_dir)]
    total_cited = sum(r["cited"] for r in rows)
    return {
        "records": len(rows),
        "sections": n,
        "limit": limit,
        "recall": sum(r["found"] for r in rows) / total_cited,
        "macro_recall": sum(r["found"] / r["cited"] for r in rows) / len(rows),
        "top1_precision": sum(r["top1"] for r in rows) / len(rows),
        "random_recall": sum(base) / len(base),
        "rows": rows,
    }


def main() -> None:
    data_dir = Path(sys.argv[1] if len(sys.argv) > 1 else "../data")
    r = evaluate(data_dir)
    for row in r["rows"]:
        print(f"  {row['found']}/{row['cited']}  {'top1' if row['top1'] else '    '}  {row['query']}")
    print(f"\n{r['records']} records, {r['sections']} policy sections, top {r['limit']} sent to the model")
    print(f"cited-policy recall: {r['recall']:.0%} (macro {r['macro_recall']:.0%}), "
          f"random baseline {r['random_recall']:.0%}, top-1 precision {r['top1_precision']:.0%}")


if __name__ == "__main__":
    main()
