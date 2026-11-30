"""Hybrid policy lookup: BM25 keyword score blended 50/50 with embedding similarity.

If embeddings fail for any reason the lookup silently uses keywords only (logged once).
"""
import hashlib
import json
import logging
import math
import re
from collections import Counter

from . import llm
from .config import get_settings

log = logging.getLogger("aftershock")
_warned = False
_embeddings_down = False  # set after a failure so health reports it


def embeddings_working() -> bool:
    return llm.embeddings_available() and not _embeddings_down


def tokens(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def bm25(query: str, docs: list[str], k1: float = 1.5, b: float = 0.75) -> list[float]:
    """Plain BM25 score of every doc against the query."""
    toks = [tokens(d) for d in docs]
    avg = (sum(len(t) for t in toks) / len(toks)) or 1
    df = Counter(w for t in toks for w in set(t))
    n = len(docs)
    scores = []
    for t in toks:
        tf = Counter(t)
        score = 0.0
        for w in set(tokens(query)):
            if w not in tf:
                continue
            idf = math.log(1 + (n - df[w] + 0.5) / (df[w] + 0.5))
            score += idf * tf[w] * (k1 + 1) / (tf[w] + k1 * (1 - b + b * len(t) / avg))
        scores.append(score)
    return scores


def to_unit(values: list[float]) -> list[float]:
    """Scale to 0-1 (min-max). All-equal lists become all zeros."""
    lo, hi = min(values), max(values)
    return [0.0 if hi == lo else (v - lo) / (hi - lo) for v in values]


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na, nb = math.sqrt(sum(x * x for x in a)), math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def section_docs(policies: list[dict]) -> list[dict]:
    docs = []
    for p in policies:
        for s in p["sections"]:
            docs.append({"policy": p["id"], "title": p["title"], "heading": s["heading"],
                         "text": s["text"], "body": f"{p['title']} - {s['heading']}\n{s['text']}"})
    return docs


def _embed_cached(texts: list[str]) -> list[list[float]]:
    """Embed texts, computing each content hash only once (cached in data/cache)."""
    s = get_settings()
    path = s.data_dir / "cache" / f".embeddings-{s.provider}-{(s.embed_model or '').replace('/', '_')}.json"
    cache = {}
    if path.exists():
        try:
            cache = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            cache = {}
    keys = [hashlib.sha1(t.encode("utf-8")).hexdigest() for t in texts]
    missing = [(k, t) for k, t in zip(keys, texts) if k not in cache]
    if missing:
        for (k, _), vec in zip(missing, llm.embed([t for _, t in missing])):
            cache[k] = vec
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(cache), encoding="utf-8")
    return [cache[k] for k in keys]


def top_sections(query: str, policies: list[dict], limit: int = 6) -> list[dict]:
    global _warned, _embeddings_down
    docs = section_docs(policies)
    if not docs:
        return []
    scores = to_unit(bm25(query, [d["body"] for d in docs]))
    if llm.embeddings_available():
        try:
            vecs = _embed_cached([d["body"] for d in docs] + [query])
            sims = to_unit([cosine(v, vecs[-1]) for v in vecs[:-1]])
            scores = [0.5 * a + 0.5 * b for a, b in zip(scores, sims)]
            _embeddings_down = False
        except Exception as exc:
            _embeddings_down = True
            if not _warned:
                _warned = True
                log.warning("embeddings unavailable, using keyword search only: %s", exc)
    order = sorted(range(len(docs)), key=lambda i: -scores[i])
    return [docs[i] for i in order[:limit]]
