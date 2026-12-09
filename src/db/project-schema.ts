/**
 * One project's database (data/projects/<id>/project.sqlite). One project = one chatbot.
 * Spec §10: starts from the Damen obs schema, made generic (free-text roles, outcomes and check names).
 * Tables for features of later milestones exist now so the schema does not churn; they stay empty until then.
 */
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/** One conversation (or one test-run replay). */
export const traces = sqliteTable("traces", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["conversation", "test"] }).notNull(),
  source: text("source").notNull(), // import:<importId> | live | run:<runId>
  externalId: text("external_id"), // the id in the bot's own tracing, for de-duplication
  language: text("language"),
  outcome: text("outcome"), // free text, from the bot profile's outcomes
  testCaseId: text("test_case_id"),
  evalRunId: text("eval_run_id"),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at"),
}, (t) => [uniqueIndex("traces_external_idx").on(t.externalId), index("traces_started_idx").on(t.startedAt)]);

/** A step inside a trace: a turn, a model call, a tool call, a retrieval, a guardrail decision, a reply. */
export const spans = sqliteTable("spans", {
  id: text("id").primaryKey(),
  traceId: text("trace_id").notNull(),
  externalId: text("external_id"), // the span's id in the source (OTel span id, or a hash for chat logs); de-duplicates re-imports
  parentId: text("parent_id"),
  type: text("type", { enum: ["turn", "llm", "tool", "retrieval", "guardrail", "reply", "other"] }).notNull(),
  name: text("name").notNull(),
  role: text("role"), // free text, mapped: chatbot | rewrite | router | judge | simulated_customer | …
  provider: text("provider"),
  model: text("model"),
  promptVersion: text("prompt_version"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  cacheReadTokens: integer("cache_read_tokens"),
  cacheWriteTokens: integer("cache_write_tokens"),
  costUsd: real("cost_usd"), // computed from the price table; null = unpriced, never estimated
  latencyMs: integer("latency_ms"),
  status: text("status", { enum: ["ok", "blocked", "error"] }).notNull().default("ok"),
  detail: text("detail", { mode: "json" }), // normalized inputs / outputs
  raw: text("raw", { mode: "json" }), // original attributes, kept for re-mapping
  at: text("at").notNull(),
}, (t) => [index("spans_trace_at_idx").on(t.traceId, t.at), uniqueIndex("spans_external_idx").on(t.traceId, t.externalId)]);

/** Prices per model, with the date they apply from (old traces keep old prices). USD per 1M tokens. */
export const prices = sqliteTable("prices", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  model: text("model").notNull(),
  input: real("input").notNull(),
  output: real("output").notNull(),
  cacheRead: real("cache_read"),
  cacheWrite: real("cache_write"),
  longPromptAbove: integer("long_prompt_above"),
  longPromptMultiplier: real("long_prompt_multiplier"),
  effectiveFrom: text("effective_from").notNull(),
  origin: text("origin", { enum: ["profile", "pm"] }).notNull().default("profile"),
  createdAt: text("created_at").notNull(),
});

/** One import batch and its report (counts, missing fields, unmapped attributes). */
export const imports = sqliteTable("imports", {
  id: text("id").primaryKey(),
  way: text("way").notNull(), // file | live | pull
  format: text("format").notNull(),
  fileName: text("file_name"),
  status: text("status", { enum: ["running", "done", "failed"] }).notNull(),
  report: text("report", { mode: "json" }),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at"),
});

export const evalRuns = sqliteTable("eval_runs", {
  id: text("id").primaryKey(),
  provider: text("provider"),
  model: text("model"),
  promptVersion: text("prompt_version"),
  guardrailsVersion: text("guardrails_version"),
  testSetVersion: text("test_set_version"),
  status: text("status"),
  total: integer("total"),
  doneCount: integer("done_count"),
  customer: text("customer"), // script | simulated
  customerModel: text("customer_model"),
  summary: text("summary", { mode: "json" }),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at"),
});

export const evalResults = sqliteTable("eval_results", {
  id: text("id").primaryKey(),
  runId: text("run_id"),
  traceId: text("trace_id"),
  caseId: text("case_id"),
  check: text("check").notNull(), // free text: a code check id or a judge criterion id
  passed: integer("passed", { mode: "boolean" }),
  detail: text("detail", { mode: "json" }),
  at: text("at").notNull(),
});

/** The PM's review of one conversation. */
export const annotations = sqliteTable("annotations", {
  traceId: text("trace_id").primaryKey(),
  label: text("label", { enum: ["pass", "fail"] }),
  note: text("note"),
  tags: text("tags", { mode: "json" }).$type<string[]>(),
  review: text("review", { mode: "json" }).$type<Record<string, "yes" | "no" | "na">>(),
  reasons: text("reasons", { mode: "json" }).$type<Record<string, string>>(),
  updatedAt: text("updated_at").notNull(),
});

export const failureTags = sqliteTable("failure_tags", {
  name: text("name").primaryKey(),
  description: text("description"),
  createdAt: text("created_at").notNull(),
});

/** Judge criteria: rubric + examples, versioned; calibrated against PM reviews before they are trusted. */
export const judgeCriteria = sqliteTable("judge_criteria", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  rubric: text("rubric").notNull(),
  examples: text("examples", { mode: "json" }),
  version: integer("version").notNull().default(1),
  origin: text("origin", { enum: ["pm", "proposal"] }).notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(false),
  agreement: real("agreement"), // last calibration, 0..1
  agreementN: integer("agreement_n"), // reviewed conversations the last calibration compared
  calibratedAt: text("calibrated_at"),
  /** The review question this criterion matches; its yes/no answers are the ground truth. Null = the overall pass/fail. */
  questionId: text("question_id"),
  createdAt: text("created_at").notNull(),
});

/** Guardrail rules checked on stored traces (detect only in v1). */
export const guardrailRules = sqliteTable("guardrail_rules", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["blocklist", "regex", "llm_check"] }).notNull(),
  appliesTo: text("applies_to", { enum: ["user_input", "reply"] }).notNull(),
  config: text("config", { mode: "json" }).notNull(),
  origin: text("origin", { enum: ["profile", "pm", "proposal"] }).notNull(),
  version: integer("version").notNull().default(1),
  active: integer("active", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

/** Which metrics are on, and their thresholds. */
export const metricsConfig = sqliteTable("metrics_config", {
  metric: text("metric").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  threshold: real("threshold"),
  updatedAt: text("updated_at").notNull(),
});

/** Versions of the bot's system prompt and guardrail set (from bot.yaml or edits). */
export const configVersions = sqliteTable("config_versions", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["prompt", "guardrails", "profile"] }).notNull(),
  version: text("version").notNull(),
  content: text("content").notNull(),
  note: text("note"),
  active: integer("active", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const testCases = sqliteTable("test_cases", {
  id: text("id").primaryKey(),
  setName: text("set_name").notNull(),
  caseId: text("case_id").notNull(),
  language: text("language"),
  scenario: text("scenario"),
  messages: text("messages", { mode: "json" }).$type<string[]>().notNull(),
  expectedOutcome: text("expected_outcome"),
  persona: text("persona"),
  notes: text("notes"),
  uploadedAt: text("uploaded_at").notNull(),
});

/** Small key/value settings of the project (timezone, cost cap, masking…). */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
});
