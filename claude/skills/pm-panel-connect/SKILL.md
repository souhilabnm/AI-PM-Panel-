---
name: pm-panel-connect
description: Connect an AI agent (a chatbot, a grader, a school or teacher assistant, or an agent inside a program) to the user's local PM Panel. Reads the agent's code in the current folder, finds its system prompt, models, guardrails and address, writes agent.yaml, sends it to the panel, and drafts a first golden test set. Use when the user asks to connect, link, set up or import their agent or bot into the PM Panel.
---

# Connect an agent to the PM Panel

The PM Panel is a local app for learning and doing evals: observe an agent's traces, review them, find failures, write evals, test changes. You are helping a product manager who may be learning this for the first time. Explain what you do in plain words, one step at a time, and say why it matters.

Work in the agent's folder (the current directory). The panel runs on the user's machine, by default at `http://localhost:3100`.

## 0. Find the panel and the project

- `curl -s http://localhost:3100/api/projects` lists the projects. If it fails, ask the user to start the panel (or give its address).
- Ask which project this agent belongs to if there is more than one, or if the user did not say. A new project is created in the panel's home page.
- Keep the address in `PANEL` and the project id in `PID` for the calls below.

## 1. Safety rules (always)

- **Never open** `.env` files (only `.env.example`), keys, certificates, credential files, databases (`.db`, `.sqlite`, SQL dumps, `.parquet`), data exports, customer or student data, `node_modules`, virtualenvs or build folders.
- Never print, copy or send a key or token, even one you see by accident in code. Write `[redacted]` instead.
- If the prompt or settings live in a database or a remote service, do not query it: ask the user to paste them.
- Do not change the agent's code without the user's explicit yes for that change. Show the change first.
- Nothing about the agent leaves the machine: the only calls you make are to the local panel.

## 2. Understand the agent

Find and note, with the file and line for each:

1. **What it is**: chatbot, grader, assistant (school, teacher…), an agent inside a program, or other. What goes in (a message, an essay and a rubric, a form…) and what comes out (a reply, a grade and feedback, a decision…).
2. **System prompt**: the text the model receives as instructions. If it is assembled from parts, rebuild the template and mark the variable parts as `{like_this}`. If there are several prompts (router, rewrite, grader), list each with its role.
3. **Models and providers**: model names in code, config or `.env.example`. If the model comes from an environment variable, say so; never guess a value.
4. **Guardrails**: rules in the prompt ("never…", "do not…") and checks in code (block lists, moderation calls, output validation, length caps).
5. **How it is called**: the HTTP route, function or command that runs one request.
6. **Tracing and logs**: OpenTelemetry / OpenInference / Langfuse / LangSmith set up or not; log files that hold real runs.

## 3. Write agent.yaml and send it

Write `agent.yaml` (keep it outside the agent's repository unless the user wants it there, for example in a `pm-panel/` folder they choose). Schema:

```yaml
name: My grader                      # required
description: Grades history essays out of 20
agent_type: grader                   # chatbot | grader | assistant | embedded | other
languages: [en, fr]                  # optional
system_prompt:
  file: system.md                    # sent alongside; or text: "…"
  version: v1
models:
  - id: gpt-4o-mini                  # exactly as the code names it
    role: chatbot                    # chatbot | rewrite | router | judge | embedding | other
# prices: only if the user gives them from their provider's price page (USD per 1M tokens):
#   - { model: gpt-4o-mini, input: 0.15, output: 0.6, effective_from: 2025-01-01 }
guardrails:
  - { id: no-invented-facts, kind: llm_check, applies_to: reply, rule: "The agent must not invent facts about the student." }
  - { id: kind-feedback, kind: blocklist, applies_to: reply, values: ["stupid", "lazy"] }
endpoint:                            # only if it follows the panel's contract (step 5)
  type: http
  url: http://localhost:8010/panel
```

Never invent prices, models or rules. Show the file to the user, explain each part in one line, then send it:

```bash
curl -s -X POST "$PANEL/api/p/$PID/profile" -F "yaml=<agent.yaml" -F "prompt=@system.md"
```

The answer lists problems by line if the file is not valid; fix them and send again.

## 4. Get traces

Traces are what the agent really did. Offer what fits, and let the user choose:

- **Log files already there**: the panel imports OTLP JSON, or chat logs as JSONL/CSV with `conversation_id, role, content, timestamp` (optional `model, input_tokens, output_tokens, latency_ms, language, outcome`). For an agent that is not a chat (a grader), write each run as one conversation: the input as the `user` row, the output as the `assistant` row. Convert in a scratch file, never in place, then: `curl -s -X POST "$PANEL/api/p/$PID/import" -F "file=@traces.jsonl"`.
- **Add tracing** (only with the user's yes, after showing the diff): an OpenTelemetry exporter over HTTP with **JSON** encoding to `$PANEL/api/p/$PID/otlp/v1/traces`, with OpenInference attributes and `session.id` set per conversation or per run. Keep it to a few lines and easy to switch off.
- **Test runs**: once step 5 is done, the panel runs the test set against the agent and stores those traces.

## 5. The address for test runs

The panel sends: `POST {url}` with `{"session_id": "...", "message": "...", "metadata": {"model": "optional"}}` and expects `{"reply": "...", "trace_id": "optional", "ended": false}`.

If the agent's route already looks like that, use it. If not (for example a grader that takes `{rubric, answer}`), offer to write a **small separate adapter** (a new file, not a change to the agent) that receives the panel's request, calls the agent, and returns `reply` as text. Ask before writing it.

## 6. Draft a golden test set

A golden set is a fixed list of cases with the answer a good agent should give. It lets the user compare versions fairly.

Draft 10 to 20 cases as CSV with columns `case_id, message, language, scenario, expected_outcome, persona, notes`:
- normal cases, edge cases (empty, off-topic, very long, another language), and one case per rule in the prompt;
- for a grader: `message` holds the rubric and the student answer, `expected_outcome` the grade a teacher would give (or a range) and the key reason;
- rows with the same `case_id` are one multi-turn conversation.

Tell the user clearly: **the expected outcomes are a draft; a person who knows the job (a teacher, a support lead) must check them** — a golden set is only as good as its answers. When they agree:

```bash
curl -s -X POST "$PANEL/api/p/$PID/testsets" -F "file=@golden-set.csv" -F "name=golden-v1"
```

## 7. Finish

Summarise what was found, what was sent, and what is still missing. Then point to the panel's **Overview → Your path**: the next step is to review about 20 real traces by hand. Offer the `pm-panel-guide` skill to coach them through it.
