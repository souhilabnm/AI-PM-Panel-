/**
 * LLM-as-a-judge (spec §12). The PM picks the model; nothing runs before. A run judges a set of conversations
 * on the active criteria (and the active judge rules from Guardrails), stores one result per conversation and
 * check, records the judge's own model calls under role "judge" (so they show apart in Cost), and then
 * calibrates every criterion against the PM's reviews.
 */
import crypto from "node:crypto";
import { and, eq, like } from "drizzle-orm";
import { projectDb, projectRaw } from "@/db/project-db";
import { annotations, evalResults, evalRuns, judgeCriteria as judgeCriteriaTable, prices, settings, spans, traces } from "@/db/project-schema";
import { getConversation } from "@/conversations/queries";
import { activePrompt } from "@/profile/store";
import { listRules } from "@/guardrails/rules";
import { costOf } from "@/cost/price";
import { callModel, LlmError, ModelChoice, type Caller } from "@/llm";
import { examplesFor, listCriteria, truthFor, type Criterion } from "./criteria";
import { MIN_N } from "@/analytics/metrics";

export type JudgeSettings = { model: ModelChoice | null; threshold: number };
export type Verdict = "pass" | "fail" | "na";
export type Check = { id: string; kind: "criterion" | "rule"; name: string; rubric: string; questionId: string | null; examples: { reason: string }[] };
export type Scope = "reviewed" | "unjudged" | "all";

/** Open question 5 in the spec: 80% until the PM sets their own. */
export const DEFAULT_THRESHOLD = 0.8;
const MAX_TRANSCRIPT = 14_000;

export function judgeSettings(projectId: string): JudgeSettings {
  const v = projectDb(projectId).select().from(settings).where(eq(settings.key, "judge")).get()?.value as Partial<JudgeSettings> | undefined;
  const parsed = v?.model ? ModelChoice.safeParse(v.model) : null;
  return { model: parsed?.success ? parsed.data : null, threshold: typeof v?.threshold === "number" ? v.threshold : DEFAULT_THRESHOLD };
}

export function saveJudgeSettings(projectId: string, input: { model: unknown; threshold: number }) {
  const model = ModelChoice.parse(input.model);
  if (!(input.threshold > 0 && input.threshold <= 1)) throw new Error("The threshold is a share between 1% and 100%");
  const value = { model, threshold: input.threshold };
  projectDb(projectId).insert(settings).values({ key: "judge", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function activeChecks(projectId: string): Check[] {
  const criteria = listCriteria(projectId).filter((c) => c.active).map((c): Check => ({ id: `judge:${c.id}`, kind: "criterion", name: c.name, rubric: c.rubric, questionId: c.questionId, examples: examplesFor(projectId, c) }));
  const rules = listRules(projectId).filter((r) => r.active && r.kind === "llm_check").map((r): Check => ({
    id: `judge-rule:${r.id}`, kind: "rule", name: r.id.split(":").slice(1).join(":"), questionId: null, examples: [],
    rubric: `${r.config.rule} Check ${r.appliesTo === "reply" ? "every reply of the bot" : "every message of the user"}. Fail if any one breaks the rule; n/a if the rule could not apply.`,
  }));
  return [...criteria, ...rules];
}

/** The conversation as the judge reads it: numbered turns, cut from the middle when very long. */
export function transcript(projectId: string, traceId: string): string | null {
  const c = getConversation(projectId, traceId);
  if (!c || !c.turns.length) return null;
  const lines = c.turns.map((t, i) => `Turn ${i + 1}\nUser: ${t.input ?? "(no message)"}\nBot: ${t.output ?? "(no reply)"}`);
  let text = lines.join("\n\n");
  if (text.length > MAX_TRANSCRIPT) {
    const half = MAX_TRANSCRIPT / 2;
    text = `${text.slice(0, half)}\n\n[… middle of the conversation left out …]\n\n${text.slice(-half)}`;
  }
  return text;
}

export function judgePrompt(check: Check, conversation: string, botPrompt: string | null): { system: string; user: string } {
  const system = [
    "You are a careful evaluator of a customer chatbot's conversations. You judge one criterion at a time, strictly from the conversation shown.",
    "Answer with JSON only: {\"verdict\": \"pass\" | \"fail\" | \"na\", \"reason\": \"one or two sentences, quoting the turn that decides it\"}.",
    "Use \"na\" only when the criterion cannot apply to this conversation.",
  ].join("\n");
  const user = [
    botPrompt ? `The chatbot's own instructions (its system prompt):\n<<<\n${botPrompt.slice(0, 6000)}\n>>>` : null,
    `Criterion: ${check.name}\n${check.rubric}`,
    check.examples.length ? `Failures the product manager found before, and why (follow the same standard):\n${check.examples.map((e) => `- ${e.reason}`).join("\n")}` : null,
    `Conversation:\n<<<\n${conversation}\n>>>`,
    "Your JSON verdict:",
  ].filter(Boolean).join("\n\n");
  return { system, user };
}

export function parseVerdict(text: string): { verdict: Verdict; reason: string } | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const o = JSON.parse(m[0]) as { verdict?: string; reason?: string };
      const v = String(o.verdict ?? "").toLowerCase().trim();
      if (v === "pass" || v === "fail" || v === "na" || v === "n/a") return { verdict: v === "n/a" ? "na" : (v as Verdict), reason: String(o.reason ?? "").slice(0, 1000) };
    } catch { /* fall through */ }
  }
  const w = text.toLowerCase().match(/\b(pass|fail|n\/?a)\b/);
  return w ? { verdict: w[1].startsWith("n") ? "na" : (w[1] as Verdict), reason: text.trim().slice(0, 1000) } : null;
}

/** Conversations to judge for a scope, oldest reviewed first so calibration gets data early. */
export function pickConversations(projectId: string, scope: Scope, checks: Check[], limit: number): string[] {
  const raw = projectRaw(projectId);
  if (scope === "reviewed") {
    return (raw.prepare("SELECT t.id FROM traces t JOIN annotations a ON a.trace_id = t.id WHERE t.kind = 'conversation' AND (a.label IS NOT NULL OR (a.review IS NOT NULL AND a.review != '{}')) ORDER BY a.updated_at DESC LIMIT ?").all(limit) as { id: string }[]).map((r) => r.id);
  }
  const all = (raw.prepare("SELECT id FROM traces WHERE kind = 'conversation' ORDER BY started_at DESC").all() as { id: string }[]).map((r) => r.id);
  if (scope === "all") return all.slice(0, limit);
  const done = new Set((raw.prepare("SELECT trace_id || '|' || \"check\" AS k FROM eval_results WHERE \"check\" LIKE 'judge%'").all() as { k: string }[]).map((r) => r.k));
  return all.filter((id) => checks.some((c) => !done.has(`${id}|${c.id}`))).slice(0, limit);
}

export type RunSummary = { judged: number; failedCalls: number; error?: string; label?: string };

/**
 * Runs the judge. Returns the run id at once; the work continues in the background (onDone at the end).
 * Every model call is recorded as a span with role "judge" under a test trace for this run.
 */
export function startJudgeRun(projectId: string, opts: { scope: Scope; limit: number; checkIds?: string[]; traceIds?: string[]; label?: string }, caller: Caller = callModel): { runId: string; done: Promise<void> } {
  const s = judgeSettings(projectId);
  if (!s.model) throw new Error("Choose the judge's provider and model first");
  const checks = activeChecks(projectId).filter((c) => !opts.checkIds?.length || opts.checkIds.includes(c.id));
  if (!checks.length) throw new Error("No active criteria or judge rules to run");
  const ids = opts.traceIds ? opts.traceIds.slice(0, opts.limit) : pickConversations(projectId, opts.scope, checks, opts.limit);
  if (!ids.length) throw new Error(opts.scope === "reviewed" ? "Review some conversations first: calibration compares the judge with your reviews" : "Nothing left to judge");

  const db = projectDb(projectId);
  const runId = `judge-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${crypto.randomBytes(2).toString("hex")}`;
  const at = new Date().toISOString();
  const model = s.model;
  db.insert(evalRuns).values({ id: runId, provider: model.provider, model: model.model, promptVersion: activePrompt(projectId)?.version ?? null, status: "running", total: ids.length * checks.length, doneCount: 0, customer: "judge", summary: { scope: opts.scope, checks: checks.map((c) => c.id), label: opts.label }, startedAt: at }).run();
  const traceId = `t_${runId}`;
  db.insert(traces).values({ id: traceId, kind: "test", source: `judge:${runId}`, evalRunId: runId, startedAt: at }).run();
  RUNNING.add(`${projectId}/${runId}`);

  const done = (async () => {
    const botPrompt = activePrompt(projectId)?.text ?? null;
    const priceTable = db.select().from(prices).all();
    let n = 0, failed = 0, lastError: string | undefined;
    try {
      for (const conv of ids) {
        const text = transcript(projectId, conv);
        for (const check of checks) {
          if (!RUNNING.has(`${projectId}/${runId}`)) throw new Error("stopped");
          n++;
          if (!text) { failed++; continue; }
          const p = judgePrompt(check, text, botPrompt);
          try {
            const r = await caller(model, [{ role: "system", content: p.system }, { role: "user", content: p.user }], { maxTokens: 400, json: true });
            const callAt = new Date().toISOString();
            const call = { model: r.model, at: callAt, inputTokens: r.inputTokens, outputTokens: r.outputTokens };
            db.insert(spans).values({ id: `s_${crypto.randomBytes(8).toString("hex")}`, traceId, type: "llm", name: `judge ${check.id}`, role: "judge", provider: model.provider, model: r.model,
              inputTokens: r.inputTokens, outputTokens: r.outputTokens, costUsd: costOf(call, priceTable), latencyMs: r.latencyMs, status: "ok", detail: { conversation: conv, check: check.id }, at: callAt }).run();
            const v = parseVerdict(r.text);
            if (!v) { failed++; lastError = "The judge's answer was not a verdict"; continue; }
            db.delete(evalResults).where(and(eq(evalResults.traceId, conv), eq(evalResults.check, check.id))).run();
            db.insert(evalResults).values({ id: `r_${crypto.randomBytes(8).toString("hex")}`, runId, traceId: conv, check: check.id, passed: v.verdict === "na" ? null : v.verdict === "pass",
              detail: { verdict: v.verdict, reason: v.reason, model: r.model, version: check.kind === "criterion" ? criterionVersion(projectId, check.id) : null }, at: callAt }).run();
          } catch (e) {
            failed++;
            lastError = e instanceof Error ? e.message : String(e);
            // A missing key or a wrong model fails every call: stop at once instead of repeating it.
            if (e instanceof LlmError && /No API key|401|403|404/.test(lastError)) throw e;
          } finally {
            db.update(evalRuns).set({ doneCount: n }).where(eq(evalRuns.id, runId)).run();
          }
        }
      }
      calibrate(projectId);
      db.update(evalRuns).set({ status: failed && failed === n ? "failed" : "done", endedAt: new Date().toISOString(), summary: { scope: opts.scope, checks: checks.map((c) => c.id), label: opts.label, judged: n - failed, failedCalls: failed, error: lastError } }).where(eq(evalRuns.id, runId)).run();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      calibrate(projectId);
      db.update(evalRuns).set({ status: msg === "stopped" ? "stopped" : "failed", endedAt: new Date().toISOString(), summary: { scope: opts.scope, checks: checks.map((c) => c.id), label: opts.label, judged: n - failed, failedCalls: failed, error: msg === "stopped" ? undefined : msg } }).where(eq(evalRuns.id, runId)).run();
    } finally {
      RUNNING.delete(`${projectId}/${runId}`);
      db.update(traces).set({ endedAt: new Date().toISOString() }).where(eq(traces.id, traceId)).run();
    }
  })();
  return { runId, done };
}

/** Runs in this process. A run marked "running" that is not here was cut off by a restart. */
const g = globalThis as unknown as { __pmJudgeRuns?: Set<string> };
const RUNNING: Set<string> = (g.__pmJudgeRuns ??= new Set());

export function stopJudgeRun(projectId: string, runId: string) {
  RUNNING.delete(`${projectId}/${runId}`);
}

export function judgeRuns(projectId: string) {
  const db = projectDb(projectId);
  const rows = db.select().from(evalRuns).where(eq(evalRuns.customer, "judge")).all();
  for (const r of rows) if (r.status === "running" && !RUNNING.has(`${projectId}/${r.id}`)) {
    db.update(evalRuns).set({ status: "stopped", endedAt: r.endedAt ?? new Date().toISOString() }).where(eq(evalRuns.id, r.id)).run();
    r.status = "stopped";
  }
  const cost = new Map((projectRaw(projectId).prepare("SELECT t.eval_run_id AS id, SUM(s.cost_usd) AS usd, SUM(s.cost_usd IS NULL) AS unpriced FROM spans s JOIN traces t ON t.id = s.trace_id WHERE t.source LIKE 'judge:%' GROUP BY t.eval_run_id").all() as { id: string; usd: number | null; unpriced: number }[]).map((r) => [r.id, r]));
  return rows.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map((r) => ({ ...r, summary: r.summary as (RunSummary & { scope: Scope; checks: string[] }) | null, usd: cost.get(r.id)?.usd ?? 0, unpriced: cost.get(r.id)?.unpriced ?? 0 }));
}

function criterionVersion(projectId: string, checkId: string): number | null {
  return listCriteria(projectId).find((c) => `judge:${c.id}` === checkId)?.version ?? null;
}

export type Calibration = {
  n: number; agree: number; agreement: number | null;
  judgePassPmFail: string[]; judgeFailPmPass: string[];
  status: "calibrated" | "not_calibrated" | "few";
};

/** Agreement between the judge's latest verdicts (current rubric version) and the PM's reviews, per criterion. */
export function calibration(projectId: string, c: Criterion, threshold = judgeSettings(projectId).threshold): Calibration {
  const db = projectDb(projectId);
  const results = db.select().from(evalResults).where(eq(evalResults.check, `judge:${c.id}`)).all()
    .filter((r) => ((r.detail as { version?: number } | null)?.version ?? 1) === c.version);
  const reviews = new Map(db.select().from(annotations).all().map((a) => [a.traceId, a]));
  let n = 0, agree = 0;
  const judgePassPmFail: string[] = [], judgeFailPmPass: string[] = [];
  for (const r of results) {
    if (r.passed == null || !r.traceId) continue;
    const truth = truthFor(reviews.get(r.traceId) as never, c.questionId);
    if (!truth) continue;
    n++;
    const judge = r.passed ? "pass" : "fail";
    if (judge === truth) agree++;
    else (judge === "pass" ? judgePassPmFail : judgeFailPmPass).push(r.traceId);
  }
  const agreement = n ? agree / n : null;
  return { n, agree, agreement, judgePassPmFail, judgeFailPmPass, status: n < MIN_N ? "few" : agreement! >= threshold ? "calibrated" : "not_calibrated" };
}

/** Stores each criterion's agreement (shown in lists without re-computing). */
export function calibrate(projectId: string) {
  const db = projectDb(projectId);
  const at = new Date().toISOString();
  for (const c of listCriteria(projectId)) {
    const k = calibration(projectId, c);
    db.update(judgeCriteriaTable).set({ agreement: k.agreement, agreementN: k.n, calibratedAt: k.n ? at : null }).where(eq(judgeCriteriaTable.id, c.id)).run();
  }
}

/** Latest judge verdicts, for the Evals page and a conversation's drawer. */
export function judgeResults(projectId: string, traceId?: string) {
  const db = projectDb(projectId);
  const q = db.select().from(evalResults).where(traceId ? and(like(evalResults.check, "judge%"), eq(evalResults.traceId, traceId)) : like(evalResults.check, "judge%")).all();
  return q.map((r) => ({ ...r, detail: r.detail as { verdict: Verdict; reason: string; model: string; version: number | null } }));
}
