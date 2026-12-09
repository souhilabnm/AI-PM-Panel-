/**
 * Test runs (spec §9): send a test set to the linked chatbot and record every case as a test conversation
 * (traces.kind "test", source "run:<id>"), so it can be read, reviewed and judged like a real one, and is
 * kept apart from real conversations in every metric and in Cost.
 *   script      the case's messages are sent in order
 *   simulated   a model the PM chooses plays the customer from the case's persona and scenario
 * A run can test another model ("model under test"): sent to the http bot as metadata.model, or called
 * directly by the OpenAI-compatible adapter. After the cases, the run can be judged on the active criteria.
 */
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { projectDb, projectRaw } from "@/db/project-db";
import { evalRuns, prices, settings, spans, traces } from "@/db/project-schema";
import { activePrompt } from "@/profile/store";
import { costOf } from "@/cost/price";
import { callModel, ModelChoice, type Caller } from "@/llm";
import { callBot, chatbotModel, endpointOf, endpointOptions, type BotCaller, type Turn } from "@/endpoint";
import { activeChecks, judgeSettings, startJudgeRun } from "@/evals/judge";
import { casesOf, type TestCase } from "./testsets";
import { percentile } from "@/analytics/metrics";

export const RunInput = z.object({
  setName: z.string().min(1, "Choose a test set"),
  customer: z.enum(["script", "simulated"]),
  model: z.string().trim().max(200).optional().or(z.literal("")),
  maxTurns: z.coerce.number().int().min(1).max(20).default(6),
  judge: z.boolean().default(false),
});
export type RunInput = z.input<typeof RunInput>;
type Deps = { bot?: BotCaller; llm?: Caller };

export function simulatorSettings(projectId: string): ModelChoice | null {
  const v = projectDb(projectId).select().from(settings).where(eq(settings.key, "simulator")).get()?.value;
  const p = ModelChoice.safeParse(v);
  return p.success ? p.data : null;
}
export function saveSimulatorSettings(projectId: string, raw: unknown) {
  const value = ModelChoice.parse(raw);
  projectDb(projectId).insert(settings).values({ key: "simulator", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

const g = globalThis as unknown as { __pmTestRuns?: Set<string> };
const RUNNING: Set<string> = (g.__pmTestRuns ??= new Set());
export const stopTestRun = (projectId: string, runId: string) => RUNNING.delete(`${projectId}/${runId}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rid = (p: string) => `${p}${crypto.randomBytes(8).toString("hex")}`;

export function simulatorPrompt(c: TestCase, history: Turn[]): { system: string; user: string } {
  const system = [
    "You play a customer talking to a company's support chatbot, to test it. Stay in character; never mention that this is a test.",
    c.persona ? `Who you are: ${c.persona}` : null,
    c.scenario ? `What you want: ${c.scenario}` : null,
    c.language ? `Write in this language: ${c.language}.` : "Write in the language of the scenario.",
    "Write only your next message, short, as a real customer would type it. When you got what you wanted, or the chatbot cannot help, answer exactly [END].",
  ].filter(Boolean).join("\n");
  const user = history.length ? `The conversation so far:\n${history.map((t) => `${t.role === "user" ? "You" : "Chatbot"}: ${t.text}`).join("\n")}\n\nYour next message:` : "Write your first message.";
  return { system, user };
}

export function startTestRun(projectId: string, raw: RunInput, deps: Deps = {}): { runId: string; done: Promise<void> } {
  const input = RunInput.parse(raw);
  const ep = endpointOf(projectId);
  if (!ep) throw new Error("Link your chatbot first: add endpoint to bot.yaml");
  const cases = casesOf(projectId, input.setName).filter((c) => (input.customer === "script" ? c.messages.length > 0 : c.messages.length === 0));
  if (!cases.length) throw new Error(input.customer === "script" ? "This set has no scripted messages" : "This set has no case for a simulated customer (a persona or scenario with no message)");
  const sim = input.customer === "simulated" ? simulatorSettings(projectId) : null;
  if (input.customer === "simulated" && !sim) throw new Error("Choose the simulated customer's model first");
  if (input.judge && (!judgeSettings(projectId).model || !activeChecks(projectId).length)) throw new Error("To judge the run, set the judge model and at least one criterion on the Judge page");
  const model = input.model || (ep.type === "openai_compatible" ? chatbotModel(projectId) : null);
  if (ep.type === "openai_compatible" && !model) throw new Error("Name the model to test, or list the chatbot model in bot.yaml");

  const bot = deps.bot ?? callBot;
  const llm = deps.llm ?? callModel;
  const opts = endpointOptions(projectId);
  const db = projectDb(projectId);
  const runId = `run-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${crypto.randomBytes(2).toString("hex")}`;
  const prompt = activePrompt(projectId);
  db.insert(evalRuns).values({
    id: runId, provider: ep.type, model: model ?? "bot's own", promptVersion: prompt?.version ?? null, testSetVersion: `${input.setName}@${cases[0].uploadedAt}`,
    status: "running", total: cases.length, doneCount: 0, customer: input.customer, customerModel: sim?.model ?? null,
    summary: { setName: input.setName, modelOverride: input.model || null, judge: input.judge, maxTurns: input.maxTurns }, startedAt: new Date().toISOString(),
  }).run();
  RUNNING.add(`${projectId}/${runId}`);

  const done = (async () => {
    const table = db.select().from(prices).all();
    const traceIds: string[] = [];
    let n = 0, errors = 0;
    try {
      for (const c of cases) {
        if (!RUNNING.has(`${projectId}/${runId}`)) throw new Error("stopped");
        const traceId = `t_${runId}_${++n}`;
        traceIds.push(traceId);
        const startedAt = new Date().toISOString();
        db.insert(traces).values({ id: traceId, kind: "test", source: `run:${runId}`, externalId: `run:${runId}:${c.caseId}`, language: c.language, testCaseId: c.id, evalRunId: runId, startedAt }).run();
        const sessionId = `pmrun-${runId}-${c.caseId}`;
        const history: Turn[] = [];
        let failed = false, ended = false;
        const turns = input.customer === "script" ? c.messages.length : input.maxTurns;
        for (let i = 0; i < turns && !failed && !ended; i++) {
          if (!RUNNING.has(`${projectId}/${runId}`)) throw new Error("stopped");
          let message: string;
          if (input.customer === "script") message = c.messages[i];
          else {
            const p = simulatorPrompt(c, history);
            try {
              const r = await llm(sim!, [{ role: "system", content: p.system }, { role: "user", content: p.user }], { maxTokens: 300 });
              const at = new Date().toISOString();
              db.insert(spans).values({ id: rid("s_"), traceId, type: "llm", name: "simulated customer", role: "simulated_customer", provider: sim!.provider, model: r.model,
                inputTokens: r.inputTokens, outputTokens: r.outputTokens, costUsd: costOf({ model: r.model, at, inputTokens: r.inputTokens, outputTokens: r.outputTokens }, table), latencyMs: r.latencyMs, status: "ok", detail: { output: r.text }, at }).run();
              message = r.text.trim();
            } catch (e) {
              db.insert(spans).values({ id: rid("s_"), traceId, type: "other", name: "simulated customer", status: "error", detail: { error: (e as Error).message }, at: new Date().toISOString() }).run();
              failed = true;
              break;
            }
            if (!message || /^\[END\]$/i.test(message)) break;
            message = message.replace(/\s*\[END\]\s*$/i, "");
          }
          const turnId = rid("s_");
          const at = new Date().toISOString();
          try {
            const r = await bot(ep, { sessionId, message, history, model, systemPrompt: prompt?.text ?? null }, opts.timeoutMs);
            db.insert(spans).values({ id: turnId, traceId, type: "turn", name: `turn ${i + 1}`, latencyMs: r.latencyMs, status: "ok", detail: { input: message, output: r.reply, botTraceId: r.traceId }, at }).run();
            db.insert(spans).values({ id: rid("s_"), traceId, parentId: turnId, type: "reply", name: "reply", status: "ok", detail: { output: r.reply }, at: new Date().toISOString() }).run();
            if (r.inputTokens != null || r.outputTokens != null) {
              db.insert(spans).values({ id: rid("s_"), traceId, parentId: turnId, type: "llm", name: "chatbot", role: "chatbot", provider: ep.type, model: r.model, promptVersion: prompt?.version ?? null,
                inputTokens: r.inputTokens, outputTokens: r.outputTokens, costUsd: costOf({ model: r.model, at, inputTokens: r.inputTokens, outputTokens: r.outputTokens }, table), latencyMs: r.latencyMs, status: "ok", at }).run();
            }
            history.push({ role: "user", text: message }, { role: "bot", text: r.reply });
            ended = r.ended;
          } catch (e) {
            db.insert(spans).values({ id: turnId, traceId, type: "turn", name: `turn ${i + 1}`, status: "error", detail: { input: message, error: (e as Error).message }, at }).run();
            failed = true;
          }
          if (opts.gapMs) await sleep(opts.gapMs);
        }
        if (failed) errors++;
        db.update(traces).set({ endedAt: new Date().toISOString(), outcome: failed ? "error" : ended ? "ended" : null }).where(eq(traces.id, traceId)).run();
        db.update(evalRuns).set({ doneCount: n }).where(eq(evalRuns.id, runId)).run();
      }
      let judgeRunId: string | null = null;
      if (input.judge) {
        const j = startJudgeRun(projectId, { scope: "all", limit: traceIds.length, traceIds, label: runId }, llm);
        judgeRunId = j.runId;
        db.update(evalRuns).set({ summary: { ...(db.select().from(evalRuns).where(eq(evalRuns.id, runId)).get()!.summary as object), judgeRunId } }).where(eq(evalRuns.id, runId)).run();
        await j.done;
      }
      setStatus(projectId, runId, errors === cases.length ? "failed" : "done", { errors, judgeRunId });
    } catch (e) {
      const msg = (e as Error).message;
      setStatus(projectId, runId, msg === "stopped" ? "stopped" : "failed", { errors, error: msg === "stopped" ? undefined : msg });
    } finally {
      RUNNING.delete(`${projectId}/${runId}`);
    }
  })();
  return { runId, done };
}

function setStatus(projectId: string, runId: string, status: string, extra: Record<string, unknown>) {
  const db = projectDb(projectId);
  const cur = db.select().from(evalRuns).where(eq(evalRuns.id, runId)).get();
  db.update(evalRuns).set({ status, endedAt: new Date().toISOString(), summary: { ...(cur?.summary as object), ...extra } }).where(eq(evalRuns.id, runId)).run();
}

export type RunSummaryData = { setName: string; modelOverride: string | null; judge: boolean; maxTurns: number; errors?: number; error?: string; judgeRunId?: string | null };

/** Every test run, newest first, with what the page needs. A run marked running that is not in this process was cut off. */
export function testRuns(projectId: string) {
  const db = projectDb(projectId);
  const rows = db.select().from(evalRuns).all().filter((r) => r.customer === "script" || r.customer === "simulated");
  for (const r of rows) if (r.status === "running" && !RUNNING.has(`${projectId}/${r.id}`)) {
    db.update(evalRuns).set({ status: "stopped", endedAt: r.endedAt ?? new Date().toISOString() }).where(eq(evalRuns.id, r.id)).run();
    r.status = "stopped";
  }
  return rows.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map((r) => ({ ...r, summary: r.summary as RunSummaryData, report: runReport(projectId, r.id) }));
}

export type RunReport = {
  cases: number; completed: number; errors: number; turns: number;
  latencyP50: number | null; latencyP95: number | null;
  botUsd: number | null; botUnpriced: number; simUsd: number; judgeUsd: number;
  costPerCase: number | null;
  checks: { id: string; pass: number; n: number }[];
  quality: number | null;
};

/** Measures one run: completion, reply time, spend by role, and the judge's pass rates on its conversations. */
export function runReport(projectId: string, runId: string): RunReport {
  const raw = projectRaw(projectId);
  const t = raw.prepare("SELECT id, outcome FROM traces WHERE source = ?").all(`run:${runId}`) as { id: string; outcome: string | null }[];
  const lat = (raw.prepare("SELECT s.latency_ms AS ms FROM spans s JOIN traces t ON t.id = s.trace_id WHERE t.source = ? AND s.type = 'turn' AND s.status = 'ok' AND s.latency_ms IS NOT NULL").all(`run:${runId}`) as { ms: number }[]).map((r) => r.ms);
  const sp = raw.prepare("SELECT s.role, SUM(s.cost_usd) AS usd, SUM(s.cost_usd IS NULL) AS unpriced, COUNT(*) AS n FROM spans s JOIN traces t ON t.id = s.trace_id WHERE t.source = ? AND s.type = 'llm' GROUP BY s.role").all(`run:${runId}`) as { role: string; usd: number | null; unpriced: number; n: number }[];
  const judgeUsd = (raw.prepare("SELECT SUM(s.cost_usd) AS usd FROM spans s JOIN traces t ON t.id = s.trace_id JOIN eval_runs r ON r.id = t.eval_run_id WHERE t.source LIKE 'judge:%' AND json_extract(r.summary, '$.label') = ?").get(runId) as { usd: number | null }).usd ?? 0;
  const res = raw.prepare(`SELECT e."check" AS id, SUM(e.passed = 1) AS pass, COUNT(e.passed) AS n FROM eval_results e JOIN traces t ON t.id = e.trace_id WHERE t.source = ? AND e."check" LIKE 'judge%' GROUP BY e."check"`).all(`run:${runId}`) as { id: string; pass: number; n: number }[];
  const turns = (raw.prepare("SELECT COUNT(*) AS n FROM spans s JOIN traces t ON t.id = s.trace_id WHERE t.source = ? AND s.type = 'turn'").get(`run:${runId}`) as { n: number }).n;
  const bot = sp.find((x) => x.role === "chatbot");
  const errors = t.filter((x) => x.outcome === "error").length;
  const botUsd = bot ? (bot.unpriced === bot.n ? null : bot.usd ?? 0) : null;
  const checks = res.filter((r) => r.n > 0);
  return {
    cases: t.length, completed: t.length - errors, errors, turns,
    latencyP50: percentile(lat, 0.5), latencyP95: percentile(lat, 0.95),
    botUsd, botUnpriced: bot?.unpriced ?? 0, simUsd: sp.find((x) => x.role === "simulated_customer")?.usd ?? 0, judgeUsd,
    costPerCase: botUsd != null && t.length ? botUsd / t.length : null,
    checks, quality: checks.length ? checks.reduce((a, c) => a + c.pass / c.n, 0) / checks.length : null,
  };
}

export function runCases(projectId: string, runId: string) {
  return projectRaw(projectId).prepare(`
    SELECT t.id, t.outcome, t.language, c.case_id AS caseId, c.scenario,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.type = 'turn') AS turns,
      (SELECT json_extract(s.detail, '$.error') FROM spans s WHERE s.trace_id = t.id AND s.status = 'error' LIMIT 1) AS error,
      (SELECT SUM(e.passed = 0) FROM eval_results e WHERE e.trace_id = t.id AND e."check" LIKE 'judge%') AS judgeFails,
      (SELECT COUNT(e.passed) FROM eval_results e WHERE e.trace_id = t.id AND e."check" LIKE 'judge%') AS judged
    FROM traces t LEFT JOIN test_cases c ON c.id = t.test_case_id WHERE t.source = ? ORDER BY t.started_at, t.id`).all(`run:${runId}`) as
    { id: string; outcome: string | null; language: string | null; caseId: string | null; scenario: string | null; turns: number; error: string | null; judgeFails: number | null; judged: number }[];
}
