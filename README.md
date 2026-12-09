# PM Panel

A local panel for product managers to **trace, evaluate and cost an AI chatbot** — any chatbot.
Import your bot's traces, review conversations, run an LLM judge, check guardrails and see what each model costs.
Everything stays on your machine.

> Status: early (milestone M0 — skeleton). Private preview for colleagues. See [`docs/SPEC.md`](docs/SPEC.md) for the full plan.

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

## Roadmap

| Milestone | What you get |
|---|---|
| M0 | Projects and the empty panel ✅ |
| M1 | Bot profile, trace import, import report |
| M2 | Conversations, review, failure tags |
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
