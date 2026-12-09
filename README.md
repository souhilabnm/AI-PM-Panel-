# PM Panel

A local panel for product managers, and people learning evals, to **trace, evaluate and cost an AI agent**: a chatbot, a grader, a school assistant or an agent inside a program.
Connect your agent's code, bring in its traces, review them, run an LLM judge, check guardrails and see what each model costs.
Everything stays on your machine.

> Status: private preview. Desktop branch: milestones M0–M11 and M12 started, version 0.9.0 (the Mac installer is built on GitHub and not yet tried on a Mac). See [`docs/SPEC.md`](docs/SPEC.md) for the full plan.

## Desktop app

> **This is the `desktop` branch: the installable version.** To work from the code instead (clone, `npm install`, `npm run dev`), use the `main` branch. Both have the same panel; this one adds the desktop app and its installers. Changes to the panel land on `main` first and are merged here.

No Node.js or terminal needed: install **PM Panel** for Windows (`.exe`) or Mac (`.dmg`). The installers are unsigned for now, so Windows and macOS warn the first time; [`docs/INSTALL-DESKTOP.md`](docs/INSTALL-DESKTOP.md) explains what to click, where your data and keys live, and how to update.

**Making the installers:** push a version tag on this branch, for example `git tag v0.9.0 desktop` then `git push origin v0.9.0`. GitHub builds the `.exe` and the `.dmg` (**Actions → Desktop installers**, files under the run's Artifacts). Keep the tag in step with `version` in `electron/package.json`. On your own machine, `npm run desktop:build` builds the installer for that system into `dist-desktop/`, and `npm run desktop:dev` opens the app without installing it.

## Quick start (from the code)

You need [Node.js](https://nodejs.org) 22 or newer (the current LTS is fine) and [Git](https://git-scm.com). The repository is private: ask its owner to add your GitHub account first.

```bash
git clone https://github.com/souhilabnm/AI-PM-Panel-.git
cd AI-PM-Panel-
npm install
npm run dev
```

Open http://localhost:3100 and create a project for your agent (one project per agent), or import a `.pmpanel` project file.

For daily use, `npm run build` once, then `npm start`: it is faster than `npm run dev`. To update later: `git pull`, `npm install`, and `npm run build` again.

**First steps in a new project:** follow **Your path** on the Overview. It always shows the next step and why it matters.
1. **Connect:** give the panel your agent's folder or a zip. It finds the prompt, models, guardrails and address and drafts `agent.yaml` for you to check. Try it on [`examples/sample-grader`](examples/sample-grader). (Or upload a `bot.yaml` by hand in Settings; see [`examples/bot.yaml`](examples/bot.yaml).)
2. **Import:** drop your traces or chat logs, or point your agent's OpenTelemetry exporter at the panel.
3. **Review** about 20 traces yourself, then group the failures into tags (error analysis).
4. **Judge:** turn your top failures into criteria, choose a model, and check the judge agrees with you.
5. **Test runs:** upload a golden test set and run it after every change.

**Keys** for the judge and the simulated customer go in `.env.local` (copy `.env.example`), then restart the panel. They never leave your machine and are never put in an exported project.

## Claude Code: guide, connect, customize

The panel ships three [Claude Code](https://claude.com/claude-code) skills in [`claude/skills`](claude/skills). Install them from the **Connect** page (they are copied to `~/.claude/skills`), or copy the folders yourself.

- **pm-panel-connect**: run it in your agent's folder. It reads the code (never `.env` files, keys or databases), writes `agent.yaml`, sends it to the panel, can convert logs into traces, and drafts a golden test set for you to check. It asks before changing your agent.
- **pm-panel-guide**: your coach. It reads where you are (`GET /api/p/<id>/status`) and explains the next step: error analysis, failure tags, judge criteria, calibration, test runs.
- **pm-panel-customize**: shapes the panel for your agent without touching its code.

Using the panel as it is stays fully supported; Claude Code is optional.

## Customizing

Each project can have a `custom/` folder (in its data folder; Settings shows where):
- `panel.yaml`: your agent's words (e.g. "graded answers" instead of "conversations"), hidden or renamed pages, a note on the overview.
- `pages/<name>.yaml`: extra pages made of tiles, charts, tables and text. Each widget's data is one read-only SQL query on the project's database.

Files are checked before they apply; a broken file is shown in Settings and ignored. They survive updates, travel with an exported project, and **Restore default** removes them.

## How it works

- **One project = one chatbot.** Each project has its own folder and database under `data/` (never committed).
- **Bot profile** (`bot.yaml`): your system prompt, models, prices, guardrails and outcomes. See [`examples/bot.yaml`](examples/bot.yaml).
- **Traces in:** drag and drop files, pull from a server, or point your bot's OpenTelemetry exporter at the panel.
- **The panel proposes, you confirm:** prices, judge criteria and guardrail checks are suggested from your profile and traces; nothing turns on until you accept it.
- **No default model:** you choose the provider and model for the judge and bring your own API key (`.env.local`, see `.env.example`).

## Importing traces

| Way in | Format |
|---|---|
| Drag and drop | **OTLP JSON** (OpenTelemetry, OpenInference / Phoenix attributes), one request, an array, or JSONL from the file exporter |
| Drag and drop | **Chat log JSONL or CSV**: one row per message — `conversation_id, role, content, timestamp`, optional `model, input_tokens, output_tokens, latency_ms, language, outcome` |
| Drag and drop | **Conversation JSON**: one conversation per object (or an array of them) with a `messages` list of `role` / `content`, as most SDKs keep chat state; also under `state`, `conversation`, `chat` or `session`, or as a `request` / `response` pair. Tool calls inside messages become steps. Without times of their own, conversations take the file's date. |
| Live | OTLP over HTTP with **JSON** encoding to `http://localhost:3100/api/p/<project-id>/otlp/v1/traces` (the Import page shows the exact address). Protobuf is not supported yet. |

Samples are in [`examples/traces`](examples/traces). Every import gives a report: what came in, what is missing and which features that turns off, fields the panel did not map, and problems by line.
Cost is only computed from real token counts and the prices in your `bot.yaml` — never estimated.

## Reviewing conversations

- **Conversations:** search messages, filter by review status, failure tag, outcome and language; open one to see every turn with its steps (model calls, retrieval, tools, errors), tokens and cost.
- **Review:** answer yes / no / n/a questions in three angles — honesty, helpfulness, harmlessness. Any "no" fails the conversation and asks why (quote the reply); every question answered with no "no" passes it. A quick pass / fail is there while you have not answered the questions.
- **Failure tags:** group failures into named tags; the Review page lists failures still without a tag. Each project can edit its review questions.

## Design

The panel uses one small design system in `src/ui/` (tokens in `app/globals.css`, prefix `phx-`): a console look in the style of Google AI Studio and Claude Console, with Phoenix's trace anatomy. Light theme, DM Sans (IBM Plex Sans Arabic for Arabic). Pages are built from its parts: `PageHeader`, `Tile`, `Panel`, `SectionTitle`, `FilterSelect`, `Drawer`, `Badge`, `btn`, `field`.

## Cost and metrics

- **Cost:** spend by day, model and role, real conversations vs test runs, average per conversation against the cap in `bot.yaml`, the most expensive conversations, and prompts near the long-prompt price step. A model call is priced from its tokens and the price in force on its date; calls without tokens or price are counted as **unpriced**, never estimated. Missing prices can be set on the Cost page; every change re-prices all calls and is logged.
- **Metrics:** pass rate, reviewed share, conversations with an error, guardrail blocks, cost per conversation, over the cost cap, reply time (95th percentile), turns per conversation and unpriced calls. Turn each on or off and set its target; a metric needs 10 conversations before it is judged. Measured on real conversations, not test runs.
- **Overview:** the same figures in tiles, conversations per day by review, metrics against targets, top failure tags and outcomes. Days follow the project's timezone.

## Guardrails, setup and prompt

- **Guardrails:** rules from `bot.yaml`, from accepted proposals, or added on the page: word lists (whole words, any case, any script), patterns (regex) and judge rules. Word lists and patterns are checked on every stored turn, on the user's message or the bot's reply; judge rules wait for the Judge (M5). Each hit shows the text around the match and whether the bot's own guardrail blocked it. The panel only detects, it never blocks. Every change to the active rules is kept as a version.
- **Setup:** the panel proposes prices for unpriced models, roles for model calls with none, outcomes found in traces, and guardrail checks and judge criteria drafted from the system prompt (by simple sentence rules, no model). Nothing is active until you accept it, after editing if you like; rejected proposals can be reopened.
- **Prompt:** every system prompt version, with a line-by-line diff between any two.
- **Version history:** past prompts and guardrail sets, each with its real date and note, can be imported from one JSON file (Prompt page → Import version history). They are added as history only: the current prompt and the active rules do not change, and importing the same file again adds nothing.

## Judge and evals

- **Judge model:** you choose the provider (OpenAI-compatible, Anthropic or Google Gemini) and the model; there is no default. The key is read from an environment variable in `.env.local` and never stored in the project. Any `/chat/completions` server works through the OpenAI-compatible option (OpenRouter, Ollama, vLLM…).
- **Criteria:** from accepted Setup drafts or written on the Judge page. Each has a rubric and is compared either with one review question or with your overall pass / fail. Your own failure reasons are sent to the judge as examples.
- **Calibration:** run the judge on conversations you reviewed. Each criterion shows how often it agrees with you, and where it doesn't. It is *calibrated* once it agrees at least as often as your threshold (80% unless you change it) on 10 or more reviews. Editing the rubric starts a new version and needs calibrating again.
- **Judge rules** from Guardrails are checked in the same runs.
- **Evals:** code checks (every message answered, no failed step, no guardrail hit) and the judge's verdicts, with pass rates per check and per language, and the failures with the judge's reasons.
- Judge calls are recorded under the role `judge` and counted as test spend in Cost, apart from real conversations.

## Test runs and models

- **Link your chatbot** with `endpoint` in `bot.yaml`:
  - `http`: the panel sends `POST {url}` with `{"session_id", "message", "metadata": {"model"?}}` and expects `{"reply", "trace_id"?, "ended"?}`. The token, if any, comes from the env var named in `auth_env`.
  - `openai_compatible`: the panel calls the model at `{url}/chat/completions` with your system prompt (no retrieval or tools, so less faithful).
  - "Check the link" sends one message; timeout and wait between messages are set on the Test runs page.
- **Try it with the sample bot** (rule-based, no model): `npm run sample-bot` (port 3200), upload `examples/bot.yaml`, then upload `examples/tests/sample-tests.csv` on the Test runs page.
- **Test sets** are CSV, one row per user message: `case_id, message`, and optionally `language, scenario, expected_outcome, persona, notes`. Rows with the same `case_id` form one conversation. A case with a persona or scenario and no message is for the **simulated customer**, a model you choose (no default).
- **Runs** record each case as a test conversation, which you can open, review and judge like a real one; they never count in real-conversation metrics or cost. Tick "Judge the replies" to judge the run with your active criteria.
- **Models:** run the same set with several models (sent to your bot as `metadata.model`, or called directly with the OpenAI-compatible link) and compare judge pass rate, completion, reply time and cost per case. The panel shows the data; it never picks a model.

## Sharing and moving projects

- **Export** (Settings → Export this project) gives one `.pmpanel` file with everything in the project: bot profile, prompt versions, prices, rules, criteria, reviews, traces, test runs and settings.
- **Without conversation text** leaves out messages, replies, raw payloads, review notes and reasons, guardrail snippets and judge reasons; counts, tokens, cost, times, labels and tags stay. Use it when the conversations hold customer data.
- **Import** (projects page → Import a project) adds the file as a new project; nothing on that machine is replaced. A file from a newer panel asks you to update first.
- **Never in the file:** API keys and tokens. The project only stores the *names* of the environment variables, so each person keeps their own `.env.local`.
- **Backups:** your projects live in `data/` (or `PM_PANEL_DATA_DIR`). Exporting is the simplest backup.
- **Delete** (Settings → Delete this project, or **Delete…** next to a project on the projects page): type the project's name to confirm. It removes the project and all its data on this machine and cannot be undone, so export first if you want a copy.

## Troubleshooting

- **`npm install` fails on `better-sqlite3`:** check `node -v` is 22 or newer and that the repository's `.npmrc` is there (it stops npm from compiling the database module, which would need Visual Studio build tools on Windows). Then delete `node_modules` and run `npm install` again.
- **Port 3100 is in use:** `npx next dev -p 3101` (or `npx next start -p 3101`). Live OTLP export then goes to the new port.
- **The judge says a key is missing:** add it to `.env.local` under the name shown on the Judge page, then restart the panel.
- **Test runs can't reach the bot:** "Check the link" on the Test runs page shows the error; check `endpoint.url` in `bot.yaml` and that the bot is running.

## Roadmap

| Milestone | What you get |
|---|---|
| M0 | Projects and the empty panel ✅ |
| M1 | Bot profile, trace import, import report ✅ |
| M2 | Conversations, review, failure tags ✅ |
| M3 | Cost, metrics, overview ✅ |
| M4 | Guardrail checks, setup proposals ✅ |
| M5 | LLM judge and calibration ✅ |
| M6 | Linked chatbot, test runs, model comparison ✅ |
| M7 | Project export / import, colleague-ready ✅ |
| M8 | Desktop installers: Windows ✅, Mac built on GitHub (not yet tried on a Mac) |
| M9 | Connect your agent: code scan and `agent.yaml` draft ✅ |
| M10 | Claude Code helpers: skills, panel API, "Your path" ✅ |
| M11 | Customization (`custom/`) ✅ |
| M12 | Any agent: non-chat test cases, expected outputs, agent types (started: agent types, conversation JSON import) |

## Development

```bash
npm run typecheck
npm test
npm run db:generate   # after changing src/db/project-schema.ts
npm run desktop:build # desktop installer for this system, in dist-desktop/
```
