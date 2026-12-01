<p align="center">
  <img src="docs/banner.svg" alt="Aftershock - see how a business change ripples through a company" width="100%">
</p>

<p align="center">
  <b>Team disqualified</b>  |  Hack After Hours 2026 (ACM-W, BITS Pilani Dubai Campus)  |  Track: <b>Future of Work / Productivity</b>
</p>

<p align="center">
  <a href="#1-the-problem-and-our-track">Problem</a>  - 
  <a href="#2-our-solution-and-its-architecture">Solution</a>  - 
  <a href="#3-the-ai--data-component">AI component</a>  - 
  <a href="#4-datasets-models-libraries-and-apis">Credits</a>  - 
  <a href="#5-team">Team</a>  - 
  <a href="#run-the-prototype">Run it</a>
</p>

<p align="center">
  <img src="docs/hero.png" alt="The impact graph playing a past change: a 15% cut to Customer Support spreading across three levels of the company" width="100%">
</p>

Type a proposal such as "Cut Customer Support by 15%". Aftershock predicts which teams feel it, how
strongly, when (about 3 months or about 2 years) and why, and plays the result as a cascade across a 3D
map of the company. Every claim cites the company policy or past event it leans on.

The company shown, Fernhollow Software, is fictional. The pitch deck is in the `pitch/` folder.

---

## 1. The problem and our track

**Track: Future of Work / Productivity** (internal tools, workflow automation and collaboration technology).

Leaders change their organisations all the time: a layoff, a merged team, a budget moved from one
department to another, a new approval rule. The first-order effect is easy to see and is usually the only
one that gets discussed. The second and third-order effects are not. The team that depended on the one
that was cut, the payroll run that now has to handle six departures, the renewals that slip because
support is slower: these surface months later, when they are expensive to undo.

The people affected are the decision makers (executives, department heads, people operations), who have
no way to rehearse a change before making it, and the teams downstream of the change, who absorb
consequences nobody planned for.

The information needed to foresee most of this already exists inside a company: who reports to whom, who
depends on whom, what the written policies require, and what happened the last time something similar was
tried. It is scattered across an org chart, a policy folder and people's memories. Aftershock puts it in
one place and reasons over it.

## 2. Our solution and its architecture

Aftershock is a rehearsal room for organisational change.

- **A 3D map of the company.** Three stacked levels (executive office, departments, teams) with 34 units
  and 412 people, joined by reporting lines and working dependencies.
- **A record of past changes.** Eight earlier changes can be replayed, each as a cascade that starts at
  the unit where it happened and spreads outwards step by step.
- **A prompt bar for new proposals.** A typed proposal is turned into the same kind of cascade: which
  units are hit, at which step, whether each effect is a gain or a loss, how strong it is, and whether it
  lands within about 3 months or about 2 years.
- **Reasons, not just colours.** Selecting a unit shows the causal trail that reached it (lit on the
  graph, with step numbers), the explanation for each effect, and the policy section or past event cited
  as evidence.
- **Proposals that create a team.** If a proposal adds a new unit, the app asks where it should sit and
  draws it into the graph before predicting.

### Architecture

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#0f0d13", "primaryColor": "#1f1a26", "primaryTextColor": "#f7e8d4", "primaryBorderColor": "#ff8a5c", "lineColor": "#ffc24d", "secondaryColor": "#2a2333", "tertiaryColor": "#16131b", "clusterBkg": "#16131b", "clusterBorder": "#b06be0", "edgeLabelBackground": "#16131b", "fontFamily": "Segoe UI, Helvetica, Arial, sans-serif"}}}%%
flowchart LR
  subgraph WEB["Browser - web/"]
    UI["Panels and prompt bar<br/>React"]
    G["3D impact graph<br/>three.js, hand-written shaders"]
    UI --- G
  end

  subgraph API["API - api/ (FastAPI)"]
    S["Saved runs<br/>instant replay"]
    L["Lookup<br/>keyword ranking + embeddings"]
    M["Model call<br/>via LiteLLM"]
    V["Check and repair<br/>five format rules"]
    L --> M --> V
  end

  subgraph DATA["Plain files - data/"]
    C["company.json"]
    E["events/"]
    P["policies/"]
    K["cache/"]
  end

  UI -- "proposal" --> S
  S -- "no match" --> L
  V -- "impact record" --> UI
  V -- "save" --> K
  S --- K
  L --- P
  M --- C
  M --- E
  M -. "HTTPS" .-> X["Gemini API<br/>or OpenAI, Anthropic, Ollama"]
```

What happens when a proposal is submitted:

1. **Saved run check.** The proposal is normalised (case and punctuation ignored) and compared with the
   saved runs. A match is returned instantly, with no key and no network.
2. **Reading the proposal.** A small model call decides whether the proposal creates a new team. If it
   does, the user picks where the team goes.
3. **Lookup.** The six most relevant policy sections are selected by keyword ranking (BM25) combined with
   embedding similarity. All past events are included as precedent.
4. **Prediction.** The model receives the org graph, the past events and the policy sections, and returns
   one impact record: a list of effects, each with a unit, the unit it came through, a step number, a
   direction, a strength, a time horizon, a reason and evidence.
5. **Check and repair.** The record is checked against five rules (see section 3). Fixable problems are
   repaired; if too little survives, the model is asked once more with the list of problems.
6. **Playback.** The record is saved for instant replay and sent to the browser, which plays it as a
   cascade.

The frontend also works without the API: the graph, past changes and saved proposals are bundled from
`data/`, and only new proposals need the API and a model key. The whole app ships as one Docker container.
There is no database; everything is a readable file.

## 3. The AI / data component

### What it does

The model is the prediction engine, not a decoration: it is the only part of the system that can take a
sentence nobody has seen before and produce a cascade. Around it sit two data layers that keep it honest.

- **Retrieval.** Before the model is asked anything, the app selects the policy sections that matter for
  this proposal (keyword ranking plus embeddings) and attaches every past change as precedent. The model
  reasons from the company's own rules and history rather than from general knowledge.
- **Structured prediction.** The model must answer with one impact record in a fixed format. Each effect
  names the unit it reached and the neighbouring unit it came through, so the effects form causal chains
  out of the starting point.
- **Validation.** Every answer is checked before anyone sees it. An effect that cites a policy must quote
  it exactly; an effect that claims to arrive through a unit must be adjacent to that unit, and that unit
  must itself have been hit one step earlier.

### Why we built it this way

- **A language model, because the input is open-ended.** "Outsource the IT helpdesk" and "move to a
  four-day week" share no fields. A classifier or a regression would need a fixed list of change types
  and far more historical data than any single company has.
- **Retrieval and citations, because a prediction nobody can check is worthless to a decision maker.**
  Each effect points at a named policy section or past event, so a reader can open it and disagree.
- **A graph constraint, because impact travels along real relationships.** Requiring every effect to
  arrive through a neighbour stops the model from scattering plausible-sounding effects across unrelated
  teams.
- **Two models, because speed matters in front of an audience.** The small first step runs on a quick
  model. If the main model is overloaded or too slow, the quick model writes the prediction instead, and
  the response names the model that really answered.
- **Saved answers, because the same question should get the same answer.** Every validated prediction is
  stored and replayed.

### How we tested it

- **Rules enforced on every model answer.** The five rules in `data/FORMAT.md`:
  1. Every unit, path and piece of evidence refers to something that exists.
  2. Every effect arrives through a neighbouring unit that was itself hit one step earlier.
  3. A unit carries at most three effects (a short-term loss and a long-term gain can coexist).
  4. No chain is longer than four steps.
  5. Policy quotes are exact substrings of the policy file; event evidence cites real past events.
- **Automated tests.** 42 backend tests run without a network (`make test`), using a stand-in model that
  returns good, broken and partly broken answers. They cover the repair step, the retry, the saved-run
  replay, the team-placement flow, the fallback to the quick model and the error messages. Each check has
  a test that fails when the check is removed.
- **Data validation.** `make validate` runs the same five rules over every hand-written past event and
  saved run, so the examples the model learns from obey the format the model is held to.
- **Retrieval accuracy.** `make eval` measures the lookup offline. Each past event lists the policies
  its effects cite; we query the lookup with the event's title and count how many of those policies
  appear in the six sections sent to the model. With keyword ranking alone (no embeddings, no network):

  | Metric (8 past events, 60 policy sections, top 6) | Lookup | Random pick of 6 |
  | ------------------------------------------------- | ------ | ---------------- |
  | Cited policies retrieved (recall)                 | 60%    | 48%              |
  | Top-ranked section belongs to a cited policy      | 75%    | -                |

  A short title is a hard query, so this is a floor: in the app the model also receives every past event
  in full, and embeddings are blended in when available. A test fails if the lookup ever drops to the
  random baseline.
- **Live runs.** We ran real proposals through the Gemini API end to end and compared the two models.
  Every answer below passed validation, and every effect carried evidence.

| Proposal                        | Quick model (`gemini-3.5-flash-lite`) | Main model (`gemini-3.6-flash`) |
| ------------------------------- | --------------------------------------- | --------------------------------- |
| Merge QA into Core Platform     | 4-5 effects, 1 step out, 6-10 s         | 14 effects, 3 steps out, 50-90 s  |
| Outsource the IT Helpdesk       | 10 effects, 2 steps out, 7 s            | 16 effects, 3 steps out           |
| Cut the marketing budget by 30% | 8 effects, 3 steps out, 6 s             | not run                           |

The trade-off is visible: the quick model is valid and grounded but sees fewer knock-on effects.

**Limits.** A prediction is a reasoned estimate drawn from the recorded policies and past changes of a
fictional company. It has not been measured against real outcomes, and the app labels it "Estimate" for
that reason.

## 4. Datasets, models, libraries and APIs

### Datasets

All data is synthetic and was written by the team for this project. No third-party dataset is used.

| File                  | Contents                                                                              |
| --------------------- | ------------------------------------------------------------------------------------- |
| `data/company.json` | Fernhollow Software: 3 levels, 34 units, 412 people, reporting lines and dependencies |
| `data/events/`      | 8 past changes, one impact record each                                                |
| `data/policies/`    | 10 company policies in Markdown (the lookup corpus)                                   |
| `data/cache/`       | 3 hand-written predictions for the demo proposals                                     |

### Models and APIs

| Service                                                            | Used for                                        | Terms                                |
| ------------------------------------------------------------------ | ----------------------------------------------- | ------------------------------------ |
| Google Gemini API: `gemini-3.6-flash`, `gemini-3.5-flash-lite` | Reading the proposal and writing the prediction | Gemini API Terms of Service          |
| Google Gemini API: `gemini-embedding-2`                          | Embeddings for policy lookup                    | Gemini API Terms of Service          |
| OpenAI API, Anthropic API (optional)                               | Alternative providers, off by default           | Each provider's API terms            |
| Ollama with `qwen2.5:7b` and `nomic-embed-text` (optional)     | Running fully on a local machine                | Ollama: MIT; both models: Apache-2.0 |

### Libraries

| Library                                     | Used for                                        | License                   |
| ------------------------------------------- | ----------------------------------------------- | ------------------------- |
| React, React DOM                            | Interface                                       | MIT                       |
| three.js                                    | 3D rendering                                    | MIT                       |
| @react-three/fiber, @react-three/drei       | React bindings and camera controls for three.js | MIT                       |
| @react-three/postprocessing, postprocessing | Bloom                                           | MIT, Zlib                 |
| zustand                                     | App state                                       | MIT                       |
| motion                                      | Panel transitions                               | MIT                       |
| Archivo (via @fontsource-variable/archivo)  | Typeface                                        | SIL Open Font License 1.1 |
| Vite, oxlint                                | Build and lint                                  | MIT                       |
| TypeScript                                  | Language                                        | Apache-2.0                |
| FastAPI                                     | API                                             | MIT                       |
| Uvicorn, httpx                              | Server, test client                             | BSD-3-Clause              |
| LiteLLM                                     | One interface to every model provider           | MIT                       |
| pytest                                      | Tests                                           | MIT                       |

The shaders, the layout of the graph, the keyword ranking and the validation rules are our own code.

## 5. Team

Team **disqualified**.

| Member                         | Role                                                    |
| ------------------------------ | ------------------------------------------------------- |
| Suraj Singh (@ImplodingNebula) | Frontend and 3D impact graph, API and model integration |
| Kamya                          | Pitch deck and presentation                             |
| Samwin                         | Pitch deck and presentation                             |
| Priyanshu (@prxcode)           | Retrieval evaluation, testing and documentation         |

---

## Run the prototype

### With Docker

1. Copy `.env.example` to `.env` and add the key for your provider (see "Switching provider").
   You can skip this step to try only the saved proposals.
2. Run `make up` (or `docker compose up --build`).
3. Open http://localhost:8000.

`make down` stops it. Edits to files in `data/` show up straight away because the folder is mounted.

### Without Docker

You need Python 3.12 or newer and Node 22.

```
py -3 -m venv api/.venv
api/.venv/Scripts/python -m pip install -r api/requirements-dev.txt
make api        # API on http://localhost:8000, reloads on change
make web        # in a second terminal: frontend dev server
make test       # API tests (no network needed)
make validate   # check every event and saved run in data/ against the rules
make eval       # measure policy lookup recall against the past events (offline)
```

Run `make` from Git Bash; `make help` (or plain `make`) lists every command. If `web/dist` exists the API
also serves the built frontend at `/`. The API reads `.env` from the project root on start, so the same
file works with and without Docker.

### Moving around the graph

| Action                     | Mouse                                 | Keyboard        |
| -------------------------- | ------------------------------------- | --------------- |
| Turn the structure         | Drag                                  | -               |
| Move the view              | Right-drag, middle-drag or Shift-drag | Arrow keys      |
| Zoom (towards the pointer) | Scroll                                | `+` and `-` |
| Back to the starting view  | Double-click empty space              | `0`           |

The same zoom and reset actions are on the buttons at the top right of the graph. Left alone, the
structure turns slowly; it stops as soon as you move it.

### Switching provider

Set `LLM_PROVIDER` in `.env` to one of `gemini` (default), `openai`, `anthropic` or `ollama`, and add the
matching key (`GEMINI_API_KEY`, `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`). Restart the app afterwards.
`LLM_MODEL` and `EMBED_MODEL` override the default models. Keys live only in `.env`, which is never
committed.

| Provider  | Chat model        | Embeddings             |
| --------- | ----------------- | ---------------------- |
| gemini    | gemini-3.6-flash  | gemini-embedding-2     |
| openai    | gpt-6-luna        | text-embedding-3-small |
| anthropic | claude-sonnet-5-5 | none (keyword search)  |
| ollama    | qwen2.5:7b        | nomic-embed-text       |

A prediction is two model calls: a small one that reads the proposal and the prediction itself. The small
one goes to a quicker model (`gemini-3.5-flash-lite` for Gemini, `claude-haiku-5-5` for Anthropic). If the
main model is overloaded, rate limited or does not answer within 60 seconds, the quicker model writes the
prediction instead. `LLM_FAST_MODEL` picks a different quick model, and `LLM_FAST_MODEL=none` switches
this off. For the fastest demo, set `LLM_MODEL` to the quick model itself.

Embeddings only improve which policy sections are shown to the model. Without them the app uses keyword
search (BM25) alone, and nothing else changes.

### Using Ollama (no key, runs on your machine)

1. Install Ollama on the host and run `ollama pull qwen2.5:7b` and `ollama pull nomic-embed-text`.
2. Set `LLM_PROVIDER=ollama` in `.env`.
3. Docker Compose already points `OLLAMA_BASE_URL` at `http://host.docker.internal:11434`, so the
   container can reach Ollama on the host. Without Docker the default `http://localhost:11434` is used.

Small local models are slower and less reliable. The app repairs their output, and retries once if too
little survives.

### How saved/cached runs work

In case of no LLM API key or loss of internet, `data/cache/*.json` holds hand-written predictions for the demo proposals. If a typed proposal matches one
(ignoring case and punctuation) the saved prediction is returned instantly with no key and no network.
These also fill the suggestion chips in the UI.

Any other proposal goes to the model. Every successful answer is checked, repaired where possible, and
saved as `data/cache/auto-<hash>.json`, so asking again replays instantly. Delete an `auto-` file to force
a fresh prediction.

### The data folder

```
data/
  company.json     the org graph: levels, teams, dependency edges
  events/          past events, one impact record per file
  policies/        company policies in Markdown (the lookup corpus)
  cache/           saved runs; auto-* and .embeddings-* are written by the app
  FORMAT.md        file formats and the five rules every impact record must satisfy
```

Check your edits with `make validate`. It prints one line per problem and exits with an error if there is
any.
