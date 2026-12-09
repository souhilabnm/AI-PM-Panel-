/**
 * Metrics (spec §9): a catalogue of metrics every chatbot has, measured on real conversations (not test runs).
 * The PM turns each one on or off and sets its target (metrics_config). A metric with fewer than MIN_N
 * conversations behind it shows its value but is "too few to judge".
 */
import { projectDb, projectRaw } from "@/db/project-db";
import { metricsConfig } from "@/db/project-schema";
import { activeProfile } from "@/profile/store";
import { getProject } from "@/projects/registry";
import { chartDays, dayOf, sinceOf, type Range } from "./range";

export const MIN_N = 10;

export type ConvRow = {
  id: string; startedAt: string; outcome: string | null; label: "pass" | "fail" | null;
  turns: number; errors: number; blocked: number; calls: number; unpriced: number; cost: number | null;
};
type Ctx = { cap: number | null; latencies: number[] };
export type { Unit } from "@/lib/format";
import type { Unit } from "@/lib/format";

export type MetricDef = {
  id: string;
  name: string;
  description: string;
  unit: Unit;
  dir: "min" | "max"; // min: higher is better, target is a floor; max: lower is better, target is a ceiling
  target: number;
  /** Where to look when it misses (a conversation filter). */
  href?: string;
  /** The value and how many conversations (or calls / turns) it is measured on. */
  measure: (rows: ConvRow[], ctx: Ctx) => { value: number | null; n: number; unit: string };
};

const share = (rows: ConvRow[], pick: (r: ConvRow) => boolean, of: (r: ConvRow) => boolean = () => true, unit = "conversations") => {
  const base = rows.filter(of);
  return { value: base.length ? base.filter(pick).length / base.length : null, n: base.length, unit };
};

export const METRICS: MetricDef[] = [
  {
    id: "pass_rate", name: "Pass rate", unit: "pct", dir: "min", target: 0.9, href: "conversations?status=fail",
    description: "Share of the conversations you reviewed that you marked Pass.",
    measure: (rows) => share(rows, (r) => r.label === "pass", (r) => r.label != null, "reviewed conversations"),
  },
  {
    id: "reviewed", name: "Reviewed", unit: "pct", dir: "min", target: 0.1, href: "conversations?status=unreviewed",
    description: "Share of conversations you have reviewed. A pass rate on too few reviews is not worth much.",
    measure: (rows) => share(rows, (r) => r.label != null),
  },
  {
    id: "error_rate", name: "Conversations with an error", unit: "pct", dir: "max", target: 0.02,
    description: "Share of conversations where at least one step ended in an error (a model call, a tool or a turn).",
    measure: (rows) => share(rows, (r) => r.errors > 0),
  },
  {
    id: "guardrail_block_rate", name: "Blocked by a guardrail", unit: "pct", dir: "max", target: 0.05,
    description: "Share of conversations where the bot's own guardrail blocked something (from the bot's traces).",
    measure: (rows) => share(rows, (r) => r.blocked > 0),
  },
  {
    id: "cost_per_conversation", name: "Cost per conversation", unit: "usd", dir: "max", target: 0.05,
    description: "Average cost of a conversation, over conversations whose model calls are priced. The target is your cost cap when bot.yaml sets one.",
    measure: (rows) => {
      const priced = rows.filter((r) => r.cost != null);
      return { value: priced.length ? priced.reduce((a, r) => a + (r.cost ?? 0), 0) / priced.length : null, n: priced.length, unit: "priced conversations" };
    },
  },
  {
    id: "over_cap_rate", name: "Over the cost cap", unit: "pct", dir: "max", target: 0.05,
    description: "Share of priced conversations that cost more than the cap in bot.yaml (cost_cap_per_conversation_usd).",
    measure: (rows, ctx) => ctx.cap == null ? { value: null, n: 0, unit: "priced conversations" } : share(rows, (r) => (r.cost ?? 0) > ctx.cap!, (r) => r.cost != null, "priced conversations"),
  },
  {
    id: "reply_latency_p95", name: "Reply time (95th percentile)", unit: "ms", dir: "max", target: 5000,
    description: "95% of bot replies come faster than this. Measured on turns that report a duration.",
    measure: (_rows, ctx) => ({ value: percentile(ctx.latencies, 0.95), n: ctx.latencies.length, unit: "turns" }),
  },
  {
    id: "turns_per_conversation", name: "Turns per conversation", unit: "num", dir: "max", target: 8,
    description: "Average number of user messages in a conversation. Long conversations often mean the bot is not getting to the point.",
    measure: (rows) => ({ value: rows.length ? rows.reduce((a, r) => a + r.turns, 0) / rows.length : null, n: rows.length, unit: "conversations" }),
  },
  {
    id: "unpriced_share", name: "Unpriced model calls", unit: "pct", dir: "max", target: 0,
    description: "Share of model calls the panel cannot price (no token counts, or no price for the model). Their cost is left out of every total.",
    measure: (rows) => {
      const calls = rows.reduce((a, r) => a + r.calls, 0);
      return { value: calls ? rows.reduce((a, r) => a + r.unpriced, 0) / calls : null, n: calls, unit: "model calls" };
    },
  },
];

export const metricDef = (id: string) => METRICS.find((m) => m.id === id);

export type Status = "ok" | "watch" | "few" | null;
export type MetricResult = {
  def: MetricDef; enabled: boolean; target: number;
  value: number | null; n: number; nUnit: string; status: Status;
  days: { date: string; value: number | null; n: number }[];
};

/** The PM's choices (on / off, target), with the defaults for metrics they never touched. */
export function metricSettings(projectId: string): Record<string, { enabled: boolean; target: number }> {
  const rows = projectDb(projectId).select().from(metricsConfig).all();
  const cap = activeProfile(projectId)?.profile.cost_cap_per_conversation_usd;
  const out: Record<string, { enabled: boolean; target: number }> = {};
  for (const m of METRICS) {
    const r = rows.find((x) => x.metric === m.id);
    const fallback = m.id === "cost_per_conversation" && cap != null ? cap : m.target;
    out[m.id] = { enabled: r ? r.enabled : true, target: r?.threshold ?? fallback };
  }
  return out;
}

export function saveMetricSettings(projectId: string, input: Record<string, { enabled: boolean; target: number }>) {
  const db = projectDb(projectId);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    for (const m of METRICS) {
      const v = input[m.id];
      if (!v) continue;
      if (!Number.isFinite(v.target) || v.target < 0) throw new Error(`${m.name}: the target must be a number of 0 or more`);
      if (m.unit === "pct" && v.target > 1) throw new Error(`${m.name}: the target must be between 0% and 100%`);
      tx.insert(metricsConfig).values({ metric: m.id, enabled: v.enabled, threshold: v.target, updatedAt: now })
        .onConflictDoUpdate({ target: metricsConfig.metric, set: { enabled: v.enabled, threshold: v.target, updatedAt: now } }).run();
    }
  });
}

export function statusOf(value: number | null, n: number, target: number, dir: "min" | "max"): Status {
  if (value == null) return null;
  if (n < MIN_N) return "few";
  return (dir === "min" ? value >= target : value <= target) ? "ok" : "watch";
}

/** Every metric (on and off) measured over the range, with a value per day. */
export function measureMetrics(projectId: string, range: Range, now = Date.now()): MetricResult[] {
  const tz = getProject(projectId)?.timezone ?? "UTC";
  const { rows, latencies } = conversationRows(projectId, range, now);
  const cap = activeProfile(projectId)?.profile.cost_cap_per_conversation_usd ?? null;
  const conf = metricSettings(projectId);
  const byDay = new Map<string, ConvRow[]>();
  for (const r of rows) { const d = dayOf(r.startedAt, tz); byDay.set(d, [...(byDay.get(d) ?? []), r]); }
  const latByDay = new Map<string, number[]>();
  for (const l of latencies) { const d = dayOf(l.at, tz); latByDay.set(d, [...(latByDay.get(d) ?? []), l.ms]); }
  const days = chartDays(range, [...byDay.keys()], tz, now);

  return METRICS.map((def) => {
    const c = conf[def.id];
    const m = def.measure(rows, { cap, latencies: latencies.map((l) => l.ms) });
    return {
      def, enabled: c.enabled, target: c.target, value: m.value, n: m.n, nUnit: m.unit,
      status: statusOf(m.value, m.n, c.target, def.dir),
      days: days.map((date) => {
        const d = def.measure(byDay.get(date) ?? [], { cap, latencies: latByDay.get(date) ?? [] });
        return { date, value: d.value, n: d.n };
      }),
    };
  });
}

export function conversationRows(projectId: string, range: Range, now = Date.now()): { rows: ConvRow[]; latencies: { at: string; ms: number }[] } {
  const since = sinceOf(range, now);
  const db = projectRaw(projectId);
  const args = since ? [since] : [];
  const rows = db.prepare(`
    SELECT t.id, t.started_at AS startedAt, t.outcome, a.label,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.type = 'turn') AS turns,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.status = 'error') AS errors,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.status = 'blocked') AS blocked,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.type = 'llm') AS calls,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.type = 'llm' AND s.cost_usd IS NULL) AS unpriced,
      (SELECT SUM(s.cost_usd) FROM spans s WHERE s.trace_id = t.id AND s.type = 'llm') AS cost
    FROM traces t LEFT JOIN annotations a ON a.trace_id = t.id
    WHERE t.kind = 'conversation' ${since ? "AND t.started_at >= ?" : ""}`).all(...args) as ConvRow[];
  const latencies = db.prepare(`
    SELECT s.at, s.latency_ms AS ms FROM spans s JOIN traces t ON t.id = s.trace_id
    WHERE t.kind = 'conversation' AND s.type = 'turn' AND s.latency_ms IS NOT NULL ${since ? "AND t.started_at >= ?" : ""}`).all(...args) as { at: string; ms: number }[];
  return { rows, latencies };
}

/** Nearest-rank percentile; null when there is nothing to measure. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}

export { fmtValue as fmtMetric } from "@/lib/format";
