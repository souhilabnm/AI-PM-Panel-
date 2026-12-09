---
name: pm-panel-customize
description: Customize the user's local PM Panel for their own agent — rename words and pages, hide pages they do not need, add a note, and build extra pages of tiles, charts and tables from their project's data. Writes only the project's custom files through the panel's API, which checks them first. Use when the user wants to change, tailor, adapt or add something to their PM Panel.
---

# Customize the PM Panel

The panel works as it is. Customizing is optional: it shapes the panel to one agent (a grader, a school assistant…) without touching the panel's code, so updates never break it and the changes travel when the project is exported.

Ask what the user wants to see or change, and why. Propose the smallest change that does it, show the file, and send it only when they agree. Explain in plain words; the user may be learning.

## 0. Find the project and what exists

```bash
curl -s http://localhost:3100/api/projects
curl -s http://localhost:3100/api/p/<id>/custom      # files, issues, page names, database tables and columns
curl -s http://localhost:3100/api/p/<id>/status      # agent type, counts, top failure tags
```

## 1. panel.yaml — words, sidebar, note

```yaml
terms:
  agent: grader
  conversation: graded answer
  conversations: graded answers      # also renames the Conversations page
sidebar:
  hide: [models, cost]               # page names from GET /custom "pages"
  rename: { review: "Check grades", overview: "Home" }
note: |
  Grades history essays out of 20. Golden set checked by Ms. Benali.
```

## 2. pages/<name>.yaml — extra pages

```yaml
title: Grades
description: How the grader's answers are spread, from the traces.
group: Custom                        # or Observe | Track | Tests
widgets:
  - type: tile                       # first column of the first row; format: number | percent | usd
    title: Graded answers
    sql: SELECT COUNT(*) FROM traces WHERE kind = 'conversation'
  - type: line                       # two columns: day (YYYY-MM-DD), value
    title: Answers per day
    sql: SELECT substr(started_at, 1, 10) AS day, COUNT(*) AS n FROM traces WHERE kind = 'conversation' GROUP BY day ORDER BY day
  - type: bar                        # two columns: label, value
    title: Failures by tag
    sql: SELECT j.value AS tag, COUNT(*) AS n FROM annotations a, json_each(a.tags) j WHERE a.label = 'fail' GROUP BY tag ORDER BY n DESC
  - type: table                      # any columns; limit up to 500
    title: Latest failures
    limit: 20
    sql: SELECT trace_id, note, updated_at FROM annotations WHERE label = 'fail' ORDER BY updated_at DESC
  - type: text
    title: How to read this page
    text: Each bar is one failure tag from your reviews.
```

Rules the panel enforces: one `SELECT` or `WITH` statement per widget, run on a **read-only** connection; file names in lower case with dashes; a page cannot take the name of an existing page. Write queries from the real tables in `GET /custom` → `schema` (main ones: `traces`, `spans`, `annotations`, `failure_tags`, `eval_results`, `eval_runs`, `judge_criteria`, `test_cases`, `prices`). Span details are JSON in `spans.detail` (use `json_extract`). Test the query's meaning with the user's numbers before calling it done.

## 3. Send, check, undo

```bash
# content is the file text; the panel answers {ok, issues} and writes nothing if there are issues
curl -s -X PUT http://localhost:3100/api/p/<id>/custom -H "content-type: application/json" \
  --data "$(node -e 'console.log(JSON.stringify({path: "pages/grades.yaml", content: require("fs").readFileSync("grades.yaml", "utf8")}))')"
curl -s -X DELETE "http://localhost:3100/api/p/<id>/custom?path=pages/grades.yaml"   # remove one file
curl -s -X DELETE http://localhost:3100/api/p/<id>/custom                          # back to the standard panel
```

Fix any issue by its line and send again. Then ask the user to open the panel and look: the sidebar shows new pages right away.

## Limits

- Customizations change what the panel **shows**, never the data: no writes, no deleting traces or reviews.
- For something files cannot do (a new kind of check, a new import format), say so. It needs a change to the panel's code, on a clone of its repository.
- Never pick a model or provider for the user. Never send project data outside the machine.
