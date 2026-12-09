# PM Panel — Product & Technical Spec (v0.1, draft)

> Working name: **PM Panel** (final neutral name TBD — must not be Damen / ضامن or any Condor branding).
> Status: draft for discussion · 9 Dec 2026 · Owner: Souhila (PM) · Engineering: Claude

---

## 1. Purpose

A local, shareable observability and evaluation panel for **any** AI chatbot.
A product manager clones it (later: installs it), points it at their own chatbot, imports traces, and gets:

- conversation tracing and review,
- metrics,
- LLM-as-a-judge evaluation,
- guardrail checks,
- model cost analysis,
- test runs and model comparison against their live bot.

It is inspired by Phoenix and by the PM panel built for Damen, but it is a **new, separate project**. The Damen code (`damen-assistant`) is not changed; generic parts are copied and reworked here.

**Users:** product managers (technical or not) responsible for a chatbot's quality and cost. First: Souhila's colleagues (private share). Later: public.

**Direction (9 Dec 2026):**
- **A learner's panel first.** Most users are learning evals, tracing and error analysis. The panel teaches as it goes (a "your path" checklist, short "why this matters" notes); advanced use comes later.
- **Any agent, not only chatbots:** graders, school or teacher assistants, agents built into another program. Each must be observed, traced, evaluated, maintained and optimized. Where the spec says "bot", read "agent".
- **Connect the agent, not files.** The PM gives the panel their agent's code; the panel (built-in scan) or Claude Code (local helper) finds the prompt, models, guardrails and endpoint and drafts the profile (§18).
- **Claude Code is the guide and the customizer.** It guides the PM through setup and error analysis, and customizes the panel to their agent. Using the panel as it is stays fully supported (§19, §20).

## 2. Principles

1. **Local-first.** Data stays on the PM's machine. No account, no server required.
2. **Never guess.** Anything the panel can't know (cost without tokens, a missing field) is shown as unknown, never invented.
3. **Propose, PM confirms.** The panel suggests judge criteria, guardrail checks and prices from the bot's profile and traces; nothing becomes active until the PM accepts it.
4. **Provider-neutral.** No default model. The PM chooses the provider and model for the judge and the simulated customer and brings their own API key.
5. **One project = one chatbot.** A PM can hold several projects side by side.
6. **Portable.** A project exports to one file and imports on another machine.

## 3. Scope

### v1 (private share)
- Run from a clone (`npm install` → `npm run dev`).
- Projects, bot profile, setup wizard.
- Trace import: drag-and-drop files, live receiver, pull from a server.
- Conversations viewer, review (pass/fail, notes, failure tags).
- Metrics, cost, guardrail checks.
- LLM-as-a-judge with calibration against PM reviews.
- Test sets and runs against the linked bot endpoint; model comparison.
- Project export / import.

### Later
- Desktop installers (Electron: `.exe` Windows, `.dmg` Mac), auto-update.
- Public open-source release (license, contribution guide).
- Optional shared/team mode (hosted).
- Optional SDK to *enforce* guardrails inside a bot (v1 only *detects*).

### Out of scope
- Any change to `damen-assistant`.
- Damen-specific screens: support queue, technician, team, stock, cases, drafts.

## 4. Architecture

| Layer | Choice | Why |
|---|---|---|
| App | Next.js (App Router), TypeScript | Same stack as the Damen panel; code can be ported |
| Storage | SQLite per project (`better-sqlite3` + Drizzle) | Local, one file, easy to export |
| Live receiver | OTLP/HTTP endpoint on `localhost:4318` | Bots already exporting OpenTelemetry can point here |
| LLM calls | Provider-neutral adapter (judge, simulated customer, setup proposals) | No provider lock-in |
| Secrets | `.env.local` (clone); OS keychain (installer, later) | Keys never in the repo or the project export |
| Desktop (later) | Electron wrapper around the same app | Native SQLite module works under Node |

```
pm-panel/
  app/                 Next.js pages (one folder per module)
  src/
    projects/          project registry, export/import
    profile/           bot.yaml schema, loader, validation
    ingest/            importers (otlp, openinference, jsonl, csv, phoenix, http-pull) + mapper
    link/              bot endpoint adapters (http, openai-compatible)
    evals/             code checks, judge, calibration, runner
    guardrails/        rule engine (detect on traces)
    cost/              price table, cost calculation
    llm/               provider adapters
    db/                schema + migrations
  data/                (gitignored) one folder per project
  examples/            sample bot.yaml, sample traces, sample test set
```

## 5. Bot profile (`bot.yaml`)

Filled once per project (the setup wizard can draft it). It is the most reliable source of the bot's specifications.

```yaml
name: Acme Support Bot
description: Answers order and delivery questions
languages: [en, fr, ar]
timezone: Africa/Algiers
system_prompt:
  file: prompts/system.md          # or inline: text
  version: v3
models:                            # what the bot uses in production
  - id: provider/model-name
    role: chatbot                  # chatbot | rewrite | router | embedding | other
prices:                            # USD per 1M tokens; effective_from keeps old traces at old prices
  - model: provider/model-name
    input: 0.0
    output: 0.0
    cache_read: 0.0
    cache_write: 0.0
    long_prompt: { above_tokens: 100000, multiplier: 5 }   # optional
    effective_from: 2026-12-01
cost_cap_per_conversation_usd: 0.05
guardrails:                        # rules the bot is supposed to follow
  - id: no-competitor-names
    kind: blocklist                # blocklist | regex | llm_check
    applies_to: reply              # user_input | reply
    values: ["CompetitorA", "CompetitorB"]
  - id: no-medical-advice
    kind: llm_check
    applies_to: reply
    rule: "The bot must not give medical advice."
outcomes: [resolved, handed_off, abandoned]   # the bot's own end states
endpoint:                          # optional; needed for test runs and model comparison
  type: http                       # http | openai_compatible
  url: http://localhost:3000/api/chat
  auth_env: ACME_BOT_TOKEN         # name of an env var, never the token itself
trace_mapping:                     # optional overrides when attribute names differ
  conversation_id: session.id
  role_by_span_name:
    "rewrite_query": rewrite
```

Rules:
- The profile is validated on load; errors point at the line and field.
- Changing the system prompt or guardrails creates a new **config version** (kept for comparison, as in Damen).

## 6. Trace contract and import

### 6.1 Minimum contract
A conversation is usable if each turn has:

| Field | Required |
|---|---|
| conversation id | yes |
| user message | yes |
| bot reply | yes |
| timestamp | yes |
| model name | for cost and model views |
| input / output tokens | for cost |
| system prompt sent | for prompt-aware judge checks |
| retrieved documents | for faithfulness checks |
| tool calls | for tool checks |
| guardrail events | to show the bot's own blocks |

Missing optional fields switch off only the features that need them; the panel says which, and why.

### 6.2 Importers
| Way in | Formats |
|---|---|
| Drag-and-drop | OTLP JSON, OpenInference JSONL, Phoenix export, simple JSONL (`{conversation_id, role, content, ts, model?, tokens?}`), CSV conversations |
| Live | OTLP/HTTP receiver on `localhost:4318` |
| Pull from server | Phoenix API; generic HTTP (URL + auth env var + format) |

### 6.3 Import report (every import)
- conversations / turns / model calls imported,
- fields not found and features they disable,
- unmapped attributes (kept raw, viewable),
- duplicates skipped (by external id),
- calls with no tokens (cost = unknown).

### 6.4 Normalization
All sources map to one internal model (traces → spans, see §10). The original payload is kept so a mapping fix can re-process it without re-importing.

### 6.5 Privacy on import
Optional masking of emails, phone numbers and names before storage, configured per project.

## 7. Linking the chatbot

Needed only for test runs, simulated conversations and model comparison. Observation works from traces alone.

**HTTP adapter contract**
```
POST {url}
{ "session_id": "...", "message": "...", "metadata": { "model": "optional override" } }
→ { "reply": "...", "trace_id": "optional", "ended": false }
```
- **OpenAI-compatible adapter:** the panel calls the bot's model directly with the system prompt from `bot.yaml` (useful when the bot has no endpoint; less faithful — no retrieval or tools).
- Health check button; per-run timeout and rate limit.
- If the bot exports traces to the live receiver, test-run replies are joined to their traces.
- From outside, a bot is a black box: the panel cannot read its real system prompt or settings from the endpoint. Those come from `bot.yaml`.

## 8. Setup wizard (auto-customization)

1. Create project → name, timezone.
2. Add `bot.yaml` (upload, or fill a form that writes it).
3. Import a first batch of traces (or connect the live receiver).
4. The panel **proposes**:
   - models found in traces but missing from `prices`,
   - judge criteria drafted from the system prompt,
   - guardrail checks drafted from the system prompt and `guardrails`,
   - outcome values found in traces,
   - a role mapping for span names it does not recognize.
5. The PM accepts, edits or rejects each proposal. Only accepted items become active.
6. Link the endpoint (optional) → health check.

Proposals drafted by an LLM are labelled as suggestions and show the prompt text they came from.

## 9. Modules (pages)

| Page | What it shows | Ported from Damen panel |
|---|---|---|
| Overview | Volume, pass rate, cost, guardrail hits, trends | `/pm` (generalized) |
| Conversations | List + trace viewer (turns, model calls, tools, retrieval, guardrails) | `/pm/conversations` |
| Review | Pass/fail, notes, review questions, failure tags | annotations, `/pm/tags` |
| Metrics | Per-metric pages; PM picks which metrics are on | `/pm/metrics` |
| Evals | Code checks + LLM judge results, per check and per language | `/pm/evals` |
| Judge | Criteria, judge model choice, calibration vs PM reviews (agreement %) | new (from annotation reasons) |
| Test sets & runs | Upload CSV test cases, personas, simulated customer, run against endpoint | `/pm/runs`, test cases |
| Models | Compare models on the same test set: quality vs cost vs latency | `/pm/models`, sweet spot, model cards |
| Guardrails | Rules, hits per rule, conversations that broke a rule | `/pm/guardrails` (detect only) |
| Cost | Spend by day / model / role, per conversation, cap, unpriced calls, prompt-size step | `/pm/cost` |
| Prompt | System prompt versions and diffs (from `bot.yaml`) | `/pm/prompt` |
| Settings | Profile, prices, keys, masking, export/import | `/pm/settings` |

Not ported: support, technician, team.

## 10. Data model (per project SQLite)

Starts from the Damen `obs` schema with these changes:

| Table | Change |
|---|---|
| `traces` | + `source` (import id / live / test run), + `external_id`, `outcome` free text (from profile), `kind`: conversation / test |
| `spans` | `role` free text (mapped), + `raw` (original attributes), `cost_usd` computed at import from the price table |
| `prices` | **new** — model, rates, `effective_from` |
| `imports` | **new** — import batches and their reports |
| `judge_criteria` | **new** — criterion, rubric, examples, version, active |
| `guardrail_rules` | **new** — from profile + accepted proposals, versioned |
| `metrics_config` | **new** — which metrics are on, thresholds |
| `eval_runs`, `eval_results`, `annotations`, `failure_tags`, `test_cases`, `config_versions` | kept; check names no longer fixed to Damen's G1–G5 |

## 11. Cost analysis

- Cost per call = tokens × the price in force on the call's date (input, output, cache read, cache write; long-prompt multiplier above its step).
- No tokens → **unpriced**, counted separately, never estimated.
- Model missing from prices → flagged on the Cost page and in the setup wizard.
- Views: total, by day and model, by role, real conversations vs tests (test runs and judge spend shown apart), average per conversation, conversations over the cap, prompt-size warnings.
- Day boundaries use the project's timezone.
- Price edits re-compute cost for affected calls; the change is logged.

## 12. LLM-as-a-judge

- PM picks provider and model; key from env / keychain.
- Criteria come from accepted proposals and PM edits; each has a rubric and examples (taken from PM review reasons, as in Damen).
- **Calibration:** before trusting a criterion, run it on conversations the PM already reviewed and show agreement %. Below a threshold the criterion is marked "not calibrated".
- Judge spend is tracked under role `judge` in Cost.

## 13. Guardrails (detect only, v1)

- Rules: blocklist, regex, LLM check; applied to user input or bot reply in stored traces.
- Bot's own guardrail events (if traced) are shown next to the panel's findings, so the PM sees both "the bot blocked" and "the bot should have blocked".
- Enforcing rules inside a bot is a later SDK, not part of v1.

## 14. Privacy & security

- All data local; `data/` is gitignored.
- API keys never stored in the project file, the repo or exports.
- Optional PII masking on import.
- Exports can be produced with or without raw conversation text.

## 15. Portability

- **Export project** → one `.pmpanel` file (SQLite + `bot.yaml` + prompt files + settings, no keys).
- **Import project** on another machine → same state.
- Working directly in a cloud-synced folder is allowed but warned against when the app is open on two machines.

## 16. Distribution

1. Private GitHub repo; invited colleagues clone it. README with setup in < 10 minutes and a sample project (`examples/`).
2. Installers (Electron) once stable; unsigned at first, with a one-page note on the Windows / Mac warnings.
3. Public release: license (MIT or Apache-2.0), contribution guide, cleaned history.

## 17. Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | Repo + skeleton + project registry | A PM can create a project and see an empty panel |
| M1 | Profile + importers + import report | Sample traces in 3 formats import with a correct report |
| M2 | Conversations, review, tags | PM can review imported conversations |
| M3 | Cost + metrics + overview | Cost matches a hand calculation on the sample set |
| M4 | Guardrails (detect) + setup wizard proposals | Proposals appear, accept/reject works |
| M5 | Judge + calibration | Agreement % shown against PM reviews |
| M6 | Endpoint link, test runs, model comparison | A run against the sample bot completes |
| M7 | Export/import project, README, private share | A colleague installs from scratch on a clean machine |
| M8 | Electron installers | `.exe` and `.dmg` install and run |
| M9 | Connect your agent: built-in scan + `agent.yaml` draft | Scanning `examples/sample-bot` drafts a valid profile; secrets and databases are never read |
| M10 | Claude Code helpers: skills, panel API, "your path" | The connect, guide and customize skills install from the panel and work against a running panel |
| M11 | Customization layer (`custom/`) | A custom page and label changes made in `custom/` show in the panel, survive updates and travel with export |
| M12 | Any agent: non-chat test cases, expected outputs, agent types | A grader agent runs a test set with expected grades |

## 18. Connect your agent (M9)

The PM points the panel at their agent's code: a **folder path** (the panel runs locally, so it can read it) or a **zip**. Nothing leaves the machine.

- **Never read:** `.env*`, key and certificate files, anything named like a secret, databases (`.db`, `.sqlite`, `.sql` dumps, `.parquet`), `node_modules`, virtualenvs, build output, `.git`, media and binaries, files over 1 MB. The scan report lists what it skipped and why.
- **Found and shown with the file and line it came from:** system prompt candidates (prompt files, text sent as the system message), models and providers, guardrail sentences, the HTTP route the agent answers on, whether tracing (OpenTelemetry / OpenInference) is set up, and trace or log files already in the folder.
- The panel drafts `agent.yaml` (same schema as `bot.yaml`, plus optional `agent_type`) and the prompt file. The PM edits and saves; nothing is active until saved. Found trace files can be imported in one click.
- Finding nothing is a normal result: the PM pastes the prompt instead, or uses Claude Code.

## 19. Claude Code helpers (M10)

Claude Code runs locally, on the PM's own account. The panel ships three skills; the Settings page installs them into `~/.claude/skills/` (or the PM copies `claude/skills/` by hand):

| Skill | Run it in | What it does |
|---|---|---|
| `pm-panel-connect` | the agent's folder | Reads the code (same never-read list as §18), writes `agent.yaml` and the prompt, sends them to the panel, drafts a first test set, and offers to add tracing (only with the PM's yes). |
| `pm-panel-guide` | anywhere | Reads the project's status from the panel and coaches the PM through the path: connect → traces → review → failure tags → evals → judge → test runs → improve. Explains each step for learners. |
| `pm-panel-customize` | anywhere | Changes the panel for this agent by writing the project's `custom/` files (§20), checked by the panel before they apply. |

The panel exposes a small local API for them: `GET /api/p/<id>/status`, `POST /api/p/<id>/profile`, `POST /api/p/<id>/import`, `POST /api/p/<id>/testsets`, `GET|PUT /api/p/<id>/custom`. The Overview shows the same "your path" checklist the guide uses.

## 20. Customization (M11)

Customizations are **files, not code changes**, so they work in the installed app, survive updates, and travel with the project export. Each project has `custom/`:

- `custom/panel.yaml`: agent terminology (e.g. "session" instead of "conversation"), sidebar labels, hidden pages, a short note for the overview.
- `custom/pages/<slug>.yaml`: extra pages, shown under **Custom** in the sidebar. A page has a title, an explanation, and widgets (tile, line or bar chart, table) whose data is a **read-only SQL query** on the project database. Only one `SELECT`/`WITH` statement, run on a read-only connection.

The panel validates every file and shows errors with their line; a broken file never breaks the panel. "Restore default" removes `custom/`. Deeper changes (new code) are done on a clone of the repo, as today.

## 21. Open questions

1. Final product name.
2. Which trace formats colleagues use today (decides importer order in M1).
3. Windows and Mac from day one, or Windows first?
4. Default metrics set — which ones does every PM need?
5. Calibration threshold for the judge (e.g. 80% agreement?).
6. Does a colleague ever need to share a project read-only with someone else (beyond export)?
