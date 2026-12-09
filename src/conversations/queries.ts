/** Reading conversations for the list, the detail page and the review queue. Server only. */
import { projectDb, projectRaw } from "@/db/project-db";
import { asc, eq } from "drizzle-orm";
import { spans } from "@/db/project-schema";

export type ConversationFilters = {
  q?: string;
  outcome?: string;
  language?: string;
  status?: "unreviewed" | "pass" | "fail";
  tag?: string;
  page?: number;
};

export type ConversationRow = {
  id: string;
  externalId: string | null;
  startedAt: string;
  endedAt: string | null;
  outcome: string | null;
  language: string | null;
  firstMessage: string | null;
  turns: number;
  modelCalls: number;
  costUsd: number;
  unpricedCalls: number;
  errors: number;
  label: "pass" | "fail" | null;
  tags: string[];
};

export const PAGE_SIZE = 50;

function raw(projectId: string) {
  return projectRaw(projectId);
}

function where(f: ConversationFilters): { sql: string; args: unknown[] } {
  const parts = ["t.kind = 'conversation'"];
  const args: unknown[] = [];
  if (f.outcome) { parts.push("t.outcome = ?"); args.push(f.outcome); }
  if (f.language) { parts.push("t.language = ?"); args.push(f.language); }
  if (f.status === "unreviewed") parts.push("a.label IS NULL");
  else if (f.status) { parts.push("a.label = ?"); args.push(f.status); }
  if (f.tag) { parts.push("EXISTS (SELECT 1 FROM json_each(a.tags) WHERE json_each.value = ?)"); args.push(f.tag); }
  if (f.q?.trim()) {
    parts.push(`(t.external_id LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM spans s WHERE s.trace_id = t.id AND s.type IN ('turn','reply','llm')
      AND (json_extract(s.detail, '$.input') LIKE ? ESCAPE '\\' OR json_extract(s.detail, '$.output') LIKE ? ESCAPE '\\')))`);
    const like = `%${f.q.trim().replace(/[\\%_]/g, (c) => "\\" + c)}%`;
    args.push(like, like, like);
  }
  return { sql: parts.join(" AND "), args };
}

export function listConversations(projectId: string, f: ConversationFilters = {}): { rows: ConversationRow[]; total: number; page: number; pages: number } {
  const db = raw(projectId);
  const w = where(f);
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM traces t LEFT JOIN annotations a ON a.trace_id = t.id WHERE ${w.sql}`).get(...w.args) as { n: number }).n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, f.page ?? 1), pages);
  const rows = db.prepare(`
    SELECT t.id, t.external_id AS externalId, t.started_at AS startedAt, t.ended_at AS endedAt, t.outcome, t.language,
      (SELECT json_extract(s.detail, '$.input') FROM spans s WHERE s.trace_id = t.id AND s.type = 'turn' AND json_extract(s.detail, '$.input') IS NOT NULL ORDER BY s.at LIMIT 1) AS firstMessage,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.type = 'turn') AS turns,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.type = 'llm') AS modelCalls,
      (SELECT COALESCE(SUM(s.cost_usd), 0) FROM spans s WHERE s.trace_id = t.id AND s.type = 'llm') AS costUsd,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.type = 'llm' AND s.cost_usd IS NULL) AS unpricedCalls,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.status = 'error') AS errors,
      a.label, a.tags
    FROM traces t LEFT JOIN annotations a ON a.trace_id = t.id
    WHERE ${w.sql}
    ORDER BY t.started_at DESC, t.id
    LIMIT ? OFFSET ?`).all(...w.args, PAGE_SIZE, (page - 1) * PAGE_SIZE) as (Omit<ConversationRow, "tags" | "firstMessage"> & { tags: string | null; firstMessage: unknown })[];
  return {
    rows: rows.map((r) => ({ ...r, firstMessage: r.firstMessage == null ? null : String(r.firstMessage), tags: r.tags ? JSON.parse(r.tags) : [] })),
    total, page, pages,
  };
}

/** Values for the filter menus. */
export function filterOptions(projectId: string): { outcomes: string[]; languages: string[] } {
  const db = raw(projectId);
  const col = (c: "outcome" | "language") =>
    (db.prepare(`SELECT DISTINCT ${c} AS v FROM traces WHERE kind = 'conversation' AND ${c} IS NOT NULL ORDER BY ${c}`).all() as { v: string }[]).map((r) => r.v);
  return { outcomes: col("outcome"), languages: col("language") };
}

export type Span = typeof spans.$inferSelect;
export type SpanNode = Span & { children: SpanNode[] };
export type Turn = { span: SpanNode; input: string | null; output: string | null };

export type Conversation = {
  trace: { id: string; externalId: string | null; source: string; startedAt: string; endedAt: string | null; outcome: string | null; language: string | null };
  turns: Turn[];
  orphans: SpanNode[]; // spans whose turn is not in the data
  totals: { modelCalls: number; costUsd: number; unpricedCalls: number; inputTokens: number; outputTokens: number; errors: number; models: string[] };
};

/** Text of a span's input / output; OpenInference often stores a JSON string, which is kept as-is for display. */
const text = (v: unknown): string | null => (v == null || v === "" ? null : typeof v === "string" ? v : JSON.stringify(v, null, 2));

export function getConversation(projectId: string, traceId: string): Conversation | null {
  const db = projectDb(projectId);
  const t = projectRaw(projectId).prepare("SELECT id, external_id AS externalId, source, started_at AS startedAt, ended_at AS endedAt, outcome, language FROM traces WHERE id = ?").get(traceId) as Conversation["trace"] | undefined;
  if (!t) return null;
  const all = db.select().from(spans).where(eq(spans.traceId, traceId)).orderBy(asc(spans.at)).all();
  const nodes = new Map<string, SpanNode>(all.map((s) => [s.id, { ...s, children: [] }]));
  const roots: SpanNode[] = [];
  for (const n of nodes.values()) {
    const parent = n.parentId ? nodes.get(n.parentId) : undefined;
    if (parent) parent.children.push(n); else roots.push(n);
  }
  const turns: Turn[] = [];
  const orphans: SpanNode[] = [];
  for (const r of roots) {
    if (r.type === "turn") {
      const d = (r.detail ?? {}) as Record<string, unknown>;
      const reply = r.children.find((c) => c.type === "reply");
      turns.push({ span: r, input: text(d.input), output: text(d.output) ?? text((reply?.detail as Record<string, unknown> | null)?.output) });
    } else orphans.push(r);
  }
  const llm = all.filter((s) => s.type === "llm");
  return {
    trace: t,
    turns,
    orphans,
    totals: {
      modelCalls: llm.length,
      costUsd: llm.reduce((s, c) => s + (c.costUsd ?? 0), 0),
      unpricedCalls: llm.filter((c) => c.costUsd == null).length,
      inputTokens: llm.reduce((s, c) => s + (c.inputTokens ?? 0), 0),
      outputTokens: llm.reduce((s, c) => s + (c.outputTokens ?? 0), 0),
      errors: all.filter((s) => s.status === "error").length,
      models: [...new Set(llm.map((c) => c.model).filter((m): m is string => !!m))],
    },
  };
}

/** The neighbours of a conversation in the same filtered list (newest first), for previous / next. */
export function neighbours(projectId: string, traceId: string, f: ConversationFilters = {}): { prev: string | null; next: string | null; nextUnreviewed: string | null; position: string | null } {
  const db = raw(projectId);
  const w = where(f);
  const ids = (db.prepare(`SELECT t.id FROM traces t LEFT JOIN annotations a ON a.trace_id = t.id WHERE ${w.sql} ORDER BY t.started_at DESC, t.id`).all(...w.args) as { id: string }[]).map((r) => r.id);
  const i = ids.indexOf(traceId);
  const unreviewed = (db.prepare(`SELECT t.id FROM traces t LEFT JOIN annotations a ON a.trace_id = t.id WHERE t.kind = 'conversation' AND a.label IS NULL AND t.id != ? ORDER BY t.started_at DESC, t.id LIMIT 1`).get(traceId) as { id: string } | undefined)?.id ?? null;
  return { prev: i > 0 ? ids[i - 1] : null, next: i >= 0 && i < ids.length - 1 ? ids[i + 1] : null, nextUnreviewed: unreviewed, position: i >= 0 ? `${i + 1} / ${ids.length}` : null };
}

export function reviewProgress(projectId: string): { total: number; reviewed: number; pass: number; fail: number } {
  return raw(projectId).prepare(`
    SELECT COUNT(*) AS total, COUNT(a.label) AS reviewed,
      COALESCE(SUM(a.label = 'pass'), 0) AS pass, COALESCE(SUM(a.label = 'fail'), 0) AS fail
    FROM traces t LEFT JOIN annotations a ON a.trace_id = t.id WHERE t.kind = 'conversation'`).get() as { total: number; reviewed: number; pass: number; fail: number };
}

/** Failed conversations with their notes and reasons, to group into tags. */
export function failureNotes(projectId: string): { traceId: string; note: string | null; reasons: Record<string, string>; tags: string[]; updatedAt: string }[] {
  const rows = raw(projectId).prepare(`SELECT trace_id AS traceId, note, reasons, tags, updated_at AS updatedAt FROM annotations WHERE label = 'fail' ORDER BY updated_at DESC`).all() as { traceId: string; note: string | null; reasons: string | null; tags: string | null; updatedAt: string }[];
  return rows.map((r) => ({ ...r, reasons: r.reasons ? JSON.parse(r.reasons) : {}, tags: r.tags ? JSON.parse(r.tags) : [] }));
}
