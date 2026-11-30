"""Reads everything from the data folder. No database; files are re-read on each request."""
import json
import re
from pathlib import Path


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_company(data_dir: Path) -> dict:
    return read_json(data_dir / "company.json")


def load_events(data_dir: Path) -> list[dict]:
    """Past impact records, newest first."""
    events = [read_json(p) for p in sorted((data_dir / "events").glob("*.json"))]
    return sorted(events, key=lambda e: e.get("date", ""), reverse=True)


def parse_policy(text: str) -> dict:
    """Split a policy file into front matter and `##` sections."""
    meta: dict = {}
    body = text
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.S)
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
        body = text[m.end():]
    sections = []
    for chunk in re.split(r"^## ", body, flags=re.M)[1:]:
        heading, _, rest = chunk.partition("\n")
        sections.append({"heading": heading.strip(), "text": rest.strip()})
    return {
        "id": meta.get("id", ""),
        "title": meta.get("title", ""),
        "owner": meta.get("owner", ""),
        "updated": meta.get("updated", ""),
        "sections": sections,
        "_meta": meta,
        "_raw": text,
    }


def load_policies(data_dir: Path) -> list[dict]:
    return [parse_policy(p.read_text(encoding="utf-8")) for p in sorted((data_dir / "policies").glob("*.md"))]


def public_policy(p: dict) -> dict:
    return {k: v for k, v in p.items() if not k.startswith("_")}


def cache_dir(data_dir: Path) -> Path:
    return data_dir / "cache"


def load_saved_runs(data_dir: Path) -> list[dict]:
    """Hand-written saved runs.

    The app writes its own files into the same folder: auto-* (model results it has
    saved) and dotfiles (the embeddings cache). Neither is a saved run, so both are skipped.
    """
    runs = []
    for p in sorted(cache_dir(data_dir).glob("*.json")):
        if not p.name.startswith(("auto-", ".")):
            runs.append(read_json(p))
    return runs


def normalise_prompt(prompt: str) -> str:
    text = re.sub(r"[^\w\s]", " ", prompt.lower())
    return re.sub(r"\s+", " ", text).strip()
