/**
 * Cost analysis (spec §11): what the model calls cost, by day, model, role and kind of trace.
 * Only priced calls are summed; calls without tokens or price are counted apart as "unpriced", never estimated.
 */
import { projectDb, projectRaw } from "@/db/project-db";
import { sameModel } from "@/ingest/types";
import { prices } from "@/db/project-schema";
import { priceFor } from "@/cost/price";
import { activeProfile } from "@/profile/store";
import { getProject } from "@/projects/registry";
import { chartDays, dayOf, sinceOf, type Range } from "./range";

type Call = { traceId: string; kind: "conversation" | "test"; model: string | null; role: string | null; cost: number | null; input: number | null; output: number | null; at: string };

export type CostSummary = {
  total: number;
  real: number; // conversations
  tests: number; // test runs, judge and simulated customer inside them
  calls: number;
  unpricedCalls: number;
  conversations: number; // real conversations with at least one model call in the range
  perConversation: number | null; // average over real conversations with priced calls
  cap: number | null;
  overCap: { traceId: string; externalId: string | null; cost: number }[];
  byRole: { role: string; usd: number; calls: number }[];
  byModel: { model: string; usd: number; calls: number; unpriced: number; inputTokens: number; outputTokens: number; hasPrice: boolean }[];
  days: { date: string; byModel: Record<string, number> }[];
  models: string[]; // models with priced spend, biggest first (chart series order)
  top: { traceId: string; externalId: string | null; startedAt: string; cost: number; calls: number }[];
  promptSize: { largest: { tokens: number; model: string; step: number | null; multiplier: number | null } | null; over: number; near: boolean };
};

export function costSummary(projectId: string, range: Range, now = Date.now()): CostSummary {
  const tz = getProject(projectId)?.timezone ?? "UTC";
  const since = sinceOf(range, now);
  const calls = projectRaw(projectId).prepare(`
    SELECT s.trace_id AS traceId, t.kind AS kind, s.model AS model, s.role AS role, s.cost_usd AS cost,
           s.input_tokens AS input, s.output_tokens AS output, s.at AS at
    FROM spans s JOIN traces t ON t.id = s.trace_id
    WHERE s.type = 'llm' ${since ? "AND s.at >= ?" : ""}`).all(...(since ? [since] : [])) as Call[];
  const table = projectDb(projectId).select().from(prices).all();
  const cap = activeProfile(projectId)?.profile.cost_cap_per_conversation_usd ?? null;

  let total = 0, real = 0, tests = 0, unpricedCalls = 0;
  const roles = new Map<string, { usd: number; calls: number }>();
  const models = new Map<string, CostSummary["byModel"][number]>();
  const perDay = new Map<string, Record<string, number>>();
  const perTrace = new Map<string, { cost: number; calls: number; priced: number; kind: Call["kind"] }>();
  let largest: CostSummary["promptSize"]["largest"] = null;
  let over = 0;

  for (const c of calls) {
    const m = c.model ?? "(no model)";
    const mm = models.get(m) ?? { model: m, usd: 0, calls: 0, unpriced: 0, inputTokens: 0, outputTokens: 0, hasPrice: c.model ? table.some((p) => sameModel(p.model, c.model!)) : false };
    mm.calls++; mm.inputTokens += c.input ?? 0; mm.outputTokens += c.output ?? 0;
    const t = perTrace.get(c.traceId) ?? { cost: 0, calls: 0, priced: 0, kind: c.kind };
    t.calls++;
    if (c.cost == null) { unpricedCalls++; mm.unpriced++; }
    else {
      total += c.cost; mm.usd += c.cost; t.cost += c.cost; t.priced++;
      if (c.kind === "test") tests += c.cost; else real += c.cost;
      const r = roles.get(c.role ?? "unknown") ?? { usd: 0, calls: 0 };
      r.usd += c.cost; r.calls++; roles.set(c.role ?? "unknown", r);
      const day = dayOf(c.at, tz);
      const d = perDay.get(day) ?? {};
      d[m] = (d[m] ?? 0) + c.cost; perDay.set(day, d);
    }
    models.set(m, mm); perTrace.set(c.traceId, t);
    // Prompt size against the model's long-prompt price step.
    if (c.model && c.input != null) {
      const p = priceFor(c.model, c.at, table);
      const step = p?.longPromptAbove ?? null;
      if (step != null && c.input > step) over++;
      if (!largest || c.input > largest.tokens) largest = { tokens: c.input, model: c.model, step, multiplier: p?.longPromptMultiplier ?? null };
    }
  }

  const realTraces = [...perTrace.entries()].filter(([, t]) => t.kind === "conversation");
  const pricedReal = realTraces.filter(([, t]) => t.priced > 0);
  const ext = externalIds(projectId, [...perTrace.keys()]);
  const byModel = [...models.values()].sort((a, b) => b.usd - a.usd || b.calls - a.calls);
  const days = chartDays(range, [...perDay.keys()], tz, now).map((date) => ({ date, byModel: perDay.get(date) ?? {} }));

  return {
    total, real, tests, calls: calls.length, unpricedCalls,
    conversations: realTraces.length,
    perConversation: pricedReal.length ? pricedReal.reduce((a, [, t]) => a + t.cost, 0) / pricedReal.length : null,
    cap,
    overCap: cap == null ? [] : realTraces.filter(([, t]) => t.cost > cap).map(([id, t]) => ({ traceId: id, externalId: ext.get(id)?.externalId ?? null, cost: t.cost })).sort((a, b) => b.cost - a.cost),
    byRole: [...roles.entries()].map(([role, v]) => ({ role, ...v })).sort((a, b) => b.usd - a.usd),
    byModel,
    days,
    models: byModel.filter((m) => m.usd > 0).map((m) => m.model),
    top: realTraces.filter(([, t]) => t.priced > 0).sort((a, b) => b[1].cost - a[1].cost).slice(0, 10)
      .map(([id, t]) => ({ traceId: id, externalId: ext.get(id)?.externalId ?? null, startedAt: ext.get(id)?.startedAt ?? "", cost: t.cost, calls: t.calls })),
    promptSize: { largest, over, near: largest?.step != null && largest.tokens >= 0.8 * largest.step && over === 0 },
  };
}

function externalIds(projectId: string, ids: string[]): Map<string, { externalId: string | null; startedAt: string }> {
  const out = new Map<string, { externalId: string | null; startedAt: string }>();
  const q = projectRaw(projectId).prepare("SELECT id, external_id AS externalId, started_at AS startedAt FROM traces WHERE id = ?");
  for (const id of ids) {
    const r = q.get(id) as { id: string; externalId: string | null; startedAt: string } | undefined;
    if (r) out.set(id, { externalId: r.externalId, startedAt: r.startedAt });
  }
  return out;
}
