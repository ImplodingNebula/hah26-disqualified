# Aftershock data format

Everything the app shows comes from files in this folder. No database.

```
data/
  company.json            the org graph (levels, nodes, dependency edges)
  events/*.json           past events, one impact record per file
  policies/*.md           company policies (lookup corpus)
  cache/*.json            saved prediction runs for scripted demo proposals
```

## company.json

- `levels[]`: `{ id, name }`, 0 is the top of the org.
- `nodes[]`: `{ id, name, short, level, kind, parent, headcount, description }`.
  `kind` is `executive | department | team`. `parent` is the node it answers to (null for the top).
  The hierarchy is derived from `parent`; do not add edges for it.
- `edges[]`: dependency links `{ id, source, target, kind, label, weight }`, read as
  "`source` `label` `target`" (for example "Core Platform ships builds to Quality Assurance").
  `kind` is `delivers | supports | funds | informs`. `weight` 0-1 is how strongly target relies on source.

Two nodes are **neighbours** when one is the other's `parent`, or a dependency edge joins them in
either direction.

## Impact record

One shape for both past events (`kind: "past"`) and model predictions (`kind: "prediction"`).

```jsonc
{
  "id": "evt-2025-03-support-reduction",   // unique, kebab-case; file name = id + ".json" for events
  "kind": "past",                           // "past" | "prediction"
  "title": "Customer Support reduced by 15%",   // <= 60 chars, states the change
  "date": "2025-03-10",                     // past events only (ISO date)
  "category": "layoff",                     // layoff | new-team | policy | budget | restructure | tooling
  "summary": "One or two plain sentences describing the change that was made.",
  "epicentres": ["cs-support"],             // node ids where the change lands directly (1-3)
  "graphChanges": {                         // optional; omit when the org chart does not change
    "addNodes": [ { "id": "...", "name": "...", "short": "...", "level": 2, "kind": "team",
                    "parent": "eng", "headcount": 12, "description": "..." } ],
    "addEdges": [ { "id": "...", "source": "...", "target": "...", "kind": "delivers",
                    "label": "...", "weight": 0.6 } ],
    "removeNodes": [],
    "resize": [ { "id": "eng-core", "headcount": 29 } ]   // new headcount after the change
  },
  "effects": [
    {
      "id": "fx01",                 // unique within the record
      "node": "cs-support",         // node that feels this effect
      "via": null,                  // neighbour that passed the effect on; null on an epicentre
      "hop": 0,                     // 0 on an epicentre, otherwise hop of the `via` effect + 1
      "horizon": "short",           // "short" (about 3 months) | "long" (about 2 years)
      "polarity": "negative",       // "positive" | "negative"
      "strength": 0.8,              // 0.05 - 1.0, how large the effect is for that node
      "title": "Ticket backlog doubles",        // <= 48 chars, the effect in a few words
      "reason": "One or two sentences: the causal step, in plain language, naming the mechanism.",
      "evidence": [                 // 0-2 items; every claim that leans on a rule or precedent cites it
        { "type": "policy", "id": "pol-severance", "quote": "short exact phrase from the policy" },
        { "type": "event", "id": "evt-2024-06-hiring-freeze", "quote": "what happened then, in brief" }
      ]
    }
  ]
}
```

Rules every record must satisfy (the backend enforces these on model output too):

1. Every `node`, `via`, epicentre and evidence `id` exists (company nodes plus this record's `addNodes`).
2. `via` is null only when `node` is an epicentre and `hop` is 0. Otherwise `via` must be a neighbour of
   `node` (counting this record's `addEdges` and new nodes' `parent`), and `via` must itself appear as a
   `node` in an effect with `hop` one lower. Effects therefore form causal chains out of the epicentres.
3. A node may carry up to 3 effects. Mixed outcomes are normal and wanted: a team can lose in the short
   term and gain in the long term.
4. Max hop is 4. A good record touches 8-16 nodes with 12-24 effects.
5. Policy quotes are exact substrings of the policy file. Evidence of type `event` only cites past events.

## Policies

Markdown, one file per policy, `data/policies/<id>.md`, id like `pol-severance`.

```markdown
---
id: pol-severance
title: Severance and Redundancy Policy
owner: ppl-ops
updated: 2025-01-15
---

# Severance and Redundancy Policy

## 1. Notice
...
```

Keep each to 250-450 words with 4-6 numbered `##` sections. Sections are the lookup unit, so each
section should make one concrete, checkable rule (numbers, deadlines, who must approve, who does the work).

## Saved runs (cache)

`data/cache/<slug>.json`:

```jsonc
{
  "prompt": "Lay off 30% of the Core Platform team and form a new AI Engineering team",
  "interpret": {                 // null when the proposal adds no node
    "addsNode": true,
    "node": { "name": "AI Engineering", "short": "AI", "kind": "team", "headcount": 12,
              "description": "..." },
    "suggestedLevel": 2,
    "suggestedParent": "eng"
  },
  "record": { /* impact record, kind "prediction", id "run-<slug>" */ }
}
```

In a saved run that adds a node, the new node's id is `new-<slug of name>` and the record is written as if
the user accepted the suggested level and parent.
