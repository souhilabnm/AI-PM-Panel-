# PM Panel

A local panel for product managers to **trace, evaluate and cost an AI chatbot** — any chatbot.
Import your bot's traces, review conversations, run an LLM judge, check guardrails and see what each model costs.
Everything stays on your machine.

> Status: early (milestone M2 — conversations and review). Private preview for colleagues. See [`docs/SPEC.md`](docs/SPEC.md) for the full plan.

## Quick start

Requirements: [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/souhilabnm/AI-PM-Panel-.git
cd AI-PM-Panel-
npm install
npm run dev
```

Open http://localhost:3100 and create a project for your chatbot.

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
| Live | OTLP over HTTP with **JSON** encoding to `http://localhost:3100/api/p/<project-id>/otlp/v1/traces` (the Import page shows the exact address). Protobuf is not supported yet. |

Samples are in [`examples/traces`](examples/traces). Every import gives a report: what came in, what is missing and which features that turns off, fields the panel did not map, and problems by line.
Cost is only computed from real token counts and the prices in your `bot.yaml` — never estimated.

## Reviewing conversations

- **Conversations:** search messages, filter by review status, failure tag, outcome and language; open one to see every turn with its steps (model calls, retrieval, tools, errors), tokens and cost.
- **Review:** answer yes / no / n/a questions in three angles — honesty, helpfulness, harmlessness. Any "no" fails the conversation and asks why (quote the reply); every question answered with no "no" passes it. A quick pass / fail is there while you have not answered the questions.
- **Failure tags:** group failures into named tags; the Review page lists failures still without a tag. Each project can edit its review questions.

## Design

The panel uses one small design system in `src/ui/` (tokens in `app/globals.css`, prefix `phx-`): a console look in the style of Google AI Studio and Claude Console, with Phoenix's trace anatomy. Light theme, DM Sans (IBM Plex Sans Arabic for Arabic). Pages are built from its parts: `PageHeader`, `Tile`, `Panel`, `SectionTitle`, `FilterSelect`, `Drawer`, `Badge`, `btn`, `field`.

## Roadmap

| Milestone | What you get |
|---|---|
| M0 | Projects and the empty panel ✅ |
| M1 | Bot profile, trace import, import report ✅ |
| M2 | Conversations, review, failure tags ✅ |
| M3 | Cost, metrics, overview |
| M4 | Guardrail checks, setup proposals |
| M5 | LLM judge and calibration |
| M6 | Linked chatbot, test runs, model comparison |
| M7 | Project export / import, colleague-ready |
| M8 | Desktop installers (Windows, Mac) |

## Development

```bash
npm run typecheck
npm test
npm run db:generate   # after changing src/db/project-schema.ts
```
