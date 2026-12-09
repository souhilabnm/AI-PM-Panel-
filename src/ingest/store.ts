/**
 * Writes normalized conversations into a project and builds the import report (spec §6.3).
 * Ids are derived from the source ids, so re-importing the same file, or a live exporter sending a conversation
 * turn by turn, adds only what is new.
 */
import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { projectDb } from "@/db/project-db";
import { imports, prices, spans, traces } from "@/db/project-schema";
import { priceFor, recomputeCosts } from "@/cost/price";
import type { NormalizedTrace, ParseResult } from "./types";

export type ImportMeta = { way: "file" | "live" | "pull"; format: string; fileName?: string | null };

export type MissingField = { field: string; affected: number; of: number; unit: "conversations" | "model calls"; disables: string };
export type ImportReport = {
  format: string;
  fileName: string | null;
  conversations: { inFile: number; added: number; extended: number; duplicates: number };
  spans: { added: number; duplicates: number };
  turns: number;
  modelCalls: number;
  models: { model: string; calls: number; priced: boolean }[];
  missing: MissingField[];
  notFound: { field: string; disables: string }[];
  unmappedAttributes: { key: string; count: number }[];
  errors: { line: number | null; message: string }[];
  errorCount: number;
};

const sha = (s: string) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 24);
export const traceIdFor = (externalId: string) => `t_${sha(externalId)}`;
const spanIdFor = (traceExt: string, spanExt: string) => `s_${sha(`${traceExt}\u0000${spanExt}`)}`;

export function storeImport(projectId: string, parsed: ParseResult, meta: ImportMeta, now = new Date()): { importId: string; report: ImportReport } {
  const db = projectDb(projectId);
  const importId = `imp_${now.getTime().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
  const startedAt = now.toISOString();
  db.insert(imports).values({ id: importId, way: meta.way, format: meta.format, fileName: meta.fileName ?? null, status: "running", startedAt }).run();

  try {
    const conv = { inFile: parsed.traces.length, added: 0, extended: 0, duplicates: 0 };
    const sp = { added: 0, duplicates: 0 };
    const addedSpans: NormalizedTrace["spans"] = [];
    const touched: NormalizedTrace[] = [];

    db.transaction((tx) => {
      for (const t of parsed.traces) {
        const tid = traceIdFor(t.externalId);
        const existing = tx.select().from(traces).where(eq(traces.id, tid)).get();
        if (!existing) {
          tx.insert(traces).values({
            id: tid, kind: "conversation", source: meta.way === "live" ? "live" : `import:${importId}`, externalId: t.externalId,
            language: t.language, outcome: t.outcome, startedAt: t.startedAt, endedAt: t.endedAt,
          }).run();
        }
        let added = 0;
        for (const s of t.spans) {
          const res = tx.insert(spans).values({
            id: spanIdFor(t.externalId, s.externalId), traceId: tid, externalId: s.externalId,
            parentId: s.parentExternalId ? spanIdFor(t.externalId, s.parentExternalId) : null,
            type: s.type, name: s.name, role: s.role, provider: s.provider, model: s.model,
            inputTokens: s.inputTokens, outputTokens: s.outputTokens, cacheReadTokens: s.cacheReadTokens, cacheWriteTokens: s.cacheWriteTokens,
            latencyMs: s.latencyMs, status: s.status, detail: s.detail, raw: s.raw, at: s.at,
          }).onConflictDoNothing().run();
          if (res.changes) { added++; addedSpans.push(s); } else sp.duplicates++;
        }
        sp.added += added;
        if (!existing) { conv.added++; touched.push(t); }
        else if (added) {
          conv.extended++;
          touched.push(t);
          tx.update(traces).set({
            startedAt: t.startedAt < existing.startedAt ? t.startedAt : existing.startedAt,
            endedAt: [existing.endedAt, t.endedAt].filter(Boolean).sort().at(-1) ?? null,
            language: t.language ?? existing.language,
            outcome: t.outcome ?? existing.outcome,
          }).where(eq(traces.id, tid)).run();
        } else conv.duplicates++;
      }
    });

    recomputeCosts(db);
    const report = buildReport(projectId, meta, parsed, conv, sp, touched, addedSpans);
    db.update(imports).set({ status: "done", report, endedAt: new Date().toISOString() }).where(eq(imports.id, importId)).run();
    return { importId, report };
  } catch (e) {
    db.update(imports).set({ status: "failed", report: { error: (e as Error).message }, endedAt: new Date().toISOString() }).where(eq(imports.id, importId)).run();
    throw e;
  }
}

function buildReport(
  projectId: string, meta: ImportMeta, parsed: ParseResult,
  conversations: ImportReport["conversations"], spanCounts: ImportReport["spans"],
  touched: NormalizedTrace[], added: NormalizedTrace["spans"],
): ImportReport {
  const db = projectDb(projectId);
  const table = db.select().from(prices).all();
  // Judge the conversations this import touched as they now stand in the project (a live turn completes an earlier one).
  const ids = touched.map((t) => traceIdFor(t.externalId));
  const stored = ids.length ? db.select().from(spans).where(inArray(spans.traceId, ids)).all() : [];
  const byTrace = new Map<string, typeof stored>();
  for (const s of stored) byTrace.set(s.traceId, [...(byTrace.get(s.traceId) ?? []), s]);

  const n = ids.length;
  let noUser = 0, noReply = 0;
  for (const id of ids) {
    const ss = byTrace.get(id) ?? [];
    const d = (s: (typeof ss)[number]) => (s.detail ?? {}) as Record<string, unknown>;
    if (!ss.some((s) => (s.type === "turn" || s.type === "llm") && d(s).input != null && d(s).input !== "")) noUser++;
    if (!ss.some((s) => s.type === "reply" || (s.type === "turn" && d(s).output != null && d(s).output !== ""))) noReply++;
  }

  const calls = added.filter((s) => s.type === "llm");
  const modelCount = new Map<string, number>();
  for (const c of calls) if (c.model) modelCount.set(c.model, (modelCount.get(c.model) ?? 0) + 1);
  const models = [...modelCount.entries()].sort((a, b) => b[1] - a[1]).map(([model, count]) => ({
    model, calls: count, priced: calls.some((c) => c.model === model && priceFor(model, c.at, table) != null),
  }));

  const missing: MissingField[] = [];
  const add = (field: string, affected: number, of: number, unit: MissingField["unit"], disables: string) => {
    if (affected > 0 && of > 0) missing.push({ field, affected, of, unit, disables });
  };
  add("user message", noUser, n, "conversations", "Review and judge checks on these conversations");
  add("bot reply", noReply, n, "conversations", "Review and judge checks on these conversations");
  add("model name", calls.filter((c) => !c.model).length, calls.length, "model calls", "Cost and model views for these calls");
  add("token counts", calls.filter((c) => c.inputTokens == null || c.outputTokens == null).length, calls.length, "model calls", "Cost for these calls (shown as unpriced)");
  add("role", calls.filter((c) => !c.role).length, calls.length, "model calls", "Cost by role (add trace_mapping.role_by_span_name or models[].role to bot.yaml)");
  add("price", calls.filter((c) => c.model && c.inputTokens != null && !priceFor(c.model, c.at, table)).length, calls.length, "model calls", "Cost for these calls until a price is added to bot.yaml");

  const notFound: ImportReport["notFound"] = [];
  if (added.length) {
    if (calls.length === 0) notFound.push({ field: "model calls", disables: "Cost, model and token views" });
    if (!added.some((s) => (s.detail as Record<string, unknown>).system != null)) notFound.push({ field: "system prompt", disables: "Prompt-aware judge checks, unless bot.yaml gives the prompt" });
    if (!added.some((s) => s.type === "retrieval")) notFound.push({ field: "retrieved documents", disables: "Faithfulness checks" });
    if (!added.some((s) => s.type === "tool")) notFound.push({ field: "tool calls", disables: "Tool checks" });
    if (!added.some((s) => s.type === "guardrail")) notFound.push({ field: "guardrail events", disables: "Showing the bot's own blocks next to the panel's findings" });
  }

  return {
    format: meta.format,
    fileName: meta.fileName ?? null,
    conversations,
    spans: spanCounts,
    turns: added.filter((s) => s.type === "turn").length,
    modelCalls: calls.length,
    models,
    missing,
    notFound,
    unmappedAttributes: [...parsed.unmapped.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([key, count]) => ({ key, count })),
    errors: parsed.errors.slice(0, 50),
    errorCount: parsed.errors.length,
  };
}
