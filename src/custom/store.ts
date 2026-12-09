/**
 * Customization (spec §20): files, not code, in data/projects/<id>/custom/:
 *   panel.yaml         words for this agent, sidebar labels and hidden pages, a note on the overview
 *   pages/<slug>.yaml  extra pages made of widgets whose data is one read-only SQL query on the project database
 * Every file is validated; a broken file is reported and ignored, never breaks the panel.
 * Claude Code (pm-panel-customize skill) writes them through the API, or directly in the folder. Server only.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { LineCounter, parseDocument } from "yaml";
import { projectDir } from "@/lib/paths";
import { projectDbPath } from "@/db/project-db";
import { MODULES } from "@/modules";

export const PanelSchema = z.object({
  terms: z.object({
    agent: z.string().min(1).max(40).optional(),
    conversation: z.string().min(1).max(40).optional(),
    conversations: z.string().min(1).max(40).optional(),
  }).strict().optional(),
  sidebar: z.object({
    hide: z.array(z.string()).optional(),
    rename: z.record(z.string(), z.string().min(1).max(40)).optional(),
  }).strict().optional(),
  note: z.string().max(2000).optional(),
}).strict();

const Widget = z.discriminatedUnion("type", [
  z.object({ type: z.literal("tile"), title: z.string().min(1), sql: z.string().min(1), note: z.string().optional(), format: z.enum(["number", "percent", "usd"]).optional() }).strict(),
  z.object({ type: z.literal("bar"), title: z.string().min(1), sql: z.string().min(1), note: z.string().optional() }).strict(),
  z.object({ type: z.literal("line"), title: z.string().min(1), sql: z.string().min(1), note: z.string().optional() }).strict(),
  z.object({ type: z.literal("table"), title: z.string().min(1), sql: z.string().min(1), note: z.string().optional(), limit: z.number().int().min(1).max(500).optional() }).strict(),
  z.object({ type: z.literal("text"), title: z.string().optional(), text: z.string().min(1) }).strict(),
]);
export const PageSchema = z.object({
  title: z.string().min(1).max(60),
  description: z.string().max(500).optional(),
  group: z.enum(["Observe", "Track", "Tests", "Custom"]).optional(),
  widgets: z.array(Widget).min(1).max(20),
}).strict();

export type PanelCustom = z.infer<typeof PanelSchema>;
export type CustomPage = z.infer<typeof PageSchema> & { slug: string };
export type Widget = z.infer<typeof Widget>;
export type FileIssue = { file: string; line: number | null; message: string };

export const customDir = (projectId: string) => path.join(projectDir(projectId), "custom");
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** "panel.yaml" or "pages/<slug>.yaml"; anything else is refused. */
export function validPath(rel: string): boolean {
  if (rel === "panel.yaml") return true;
  const m = rel.match(/^pages\/([a-z0-9-]+)\.yaml$/);
  return !!m && SLUG.test(m[1]) && !MODULES.some((x) => x.slug === m[1]);
}

function parseYaml<T>(file: string, text: string, schema: z.ZodType<T>): { ok: true; value: T } | { ok: false; issues: FileIssue[] } {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  if (doc.errors.length) return { ok: false, issues: doc.errors.map((e) => ({ file, line: e.linePos?.[0]?.line ?? null, message: e.message.split("\n")[0] })) };
  const parsed = schema.safeParse(doc.toJS() ?? {});
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.map((i) => {
      const node = doc.getIn(i.path as (string | number)[], true) as { range?: [number, number] } | undefined;
      return { file, line: node?.range ? lines.linePos(node.range[0]).line : null, message: `${i.path.join(".") || "file"}: ${i.message}` };
    }),
  };
}

/** Checks one file's text. SQL in pages is also prepared (not run) on a read-only connection. */
export function checkFile(projectId: string, rel: string, text: string): FileIssue[] {
  if (!validPath(rel)) return [{ file: rel, line: null, message: "Only panel.yaml and pages/<name>.yaml are allowed (lower case, digits and dashes; not the name of an existing page)" }];
  if (rel === "panel.yaml") {
    const r = parseYaml(rel, text, PanelSchema);
    if (!r.ok) return r.issues;
    const unknown = [...(r.value.sidebar?.hide ?? []), ...Object.keys(r.value.sidebar?.rename ?? {})].filter((s) => !MODULES.some((m) => m.slug === s) && s !== "overview");
    return unknown.map((s) => ({ file: rel, line: null, message: `sidebar: no page called "${s}" (use: overview, ${MODULES.filter((m) => m.slug).map((m) => m.slug).join(", ")})` }));
  }
  const r = parseYaml(rel, text, PageSchema);
  if (!r.ok) return r.issues;
  const issues: FileIssue[] = [];
  r.value.widgets.forEach((w, i) => {
    if (!("sql" in w)) return;
    const err = sqlProblem(projectId, w.sql);
    if (err) issues.push({ file: rel, line: null, message: `widgets.${i} (${w.title}): ${err}` });
  });
  return issues;
}

export function writeFile(projectId: string, rel: string, text: string): FileIssue[] {
  const issues = checkFile(projectId, rel, text);
  if (issues.length) return issues;
  const full = path.join(customDir(projectId), rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text.endsWith("\n") ? text : text + "\n");
  return [];
}

export function removeFile(projectId: string, rel?: string) {
  if (!rel) { fs.rmSync(customDir(projectId), { recursive: true, force: true }); return; }
  if (!validPath(rel)) throw new Error("Unknown custom file");
  fs.rmSync(path.join(customDir(projectId), rel), { force: true });
}

export function listFiles(projectId: string): { path: string; text: string }[] {
  const dir = customDir(projectId);
  const out: { path: string; text: string }[] = [];
  if (fs.existsSync(path.join(dir, "panel.yaml"))) out.push({ path: "panel.yaml", text: fs.readFileSync(path.join(dir, "panel.yaml"), "utf8") });
  const pages = path.join(dir, "pages");
  if (fs.existsSync(pages)) for (const f of fs.readdirSync(pages).sort()) if (f.endsWith(".yaml")) out.push({ path: `pages/${f}`, text: fs.readFileSync(path.join(pages, f), "utf8") });
  return out;
}

/** Everything the panel applies, plus the issues of files it had to ignore. */
export function loadCustom(projectId: string): { panel: PanelCustom; pages: CustomPage[]; issues: FileIssue[] } {
  const issues: FileIssue[] = [];
  let panel: PanelCustom = {};
  const pages: CustomPage[] = [];
  for (const f of listFiles(projectId)) {
    if (f.path === "panel.yaml") {
      const r = parseYaml(f.path, f.text, PanelSchema);
      if (r.ok) panel = r.value; else issues.push(...r.issues);
    } else {
      const slug = f.path.slice(6, -5);
      if (!validPath(f.path)) { issues.push({ file: f.path, line: null, message: "This name is not allowed; rename the file" }); continue; }
      const r = parseYaml(f.path, f.text, PageSchema);
      if (r.ok) pages.push({ ...r.value, slug }); else issues.push(...r.issues);
    }
  }
  return { panel, pages, issues };
}

function readOnlyDb(projectId: string) {
  const db = new Database(projectDbPath(projectId), { readonly: true, fileMustExist: true });
  db.pragma("query_only = ON");
  return db;
}

const READ_ONLY_SQL = /^\s*(--[^\n]*\n\s*)*(select|with)\b/i;

function sqlProblem(projectId: string, sql: string): string | null {
  if (!READ_ONLY_SQL.test(sql)) return "the query must start with SELECT or WITH";
  if (/;\s*\S/.test(sql.replace(/'[^']*'/g, ""))) return "only one statement is allowed";
  let db: Database.Database | null = null;
  try {
    db = readOnlyDb(projectId);
    const st = db.prepare(sql);
    if (!st.reader) return "the query must return rows";
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "invalid query";
  } finally { db?.close(); }
}

export type WidgetData = { columns: string[]; rows: Record<string, unknown>[]; error: string | null; truncated: boolean };

/** Runs one widget's query on a read-only connection; errors are returned, never thrown. */
export function runWidget(projectId: string, sql: string, limit = 200): WidgetData {
  const problem = READ_ONLY_SQL.test(sql) ? null : "the query must start with SELECT or WITH";
  if (problem) return { columns: [], rows: [], error: problem, truncated: false };
  let db: Database.Database | null = null;
  try {
    db = readOnlyDb(projectId);
    const st = db.prepare(sql);
    if (!st.reader) return { columns: [], rows: [], error: "the query must return rows", truncated: false };
    const rows: Record<string, unknown>[] = [];
    let truncated = false;
    for (const r of st.iterate() as Iterable<Record<string, unknown>>) {
      if (rows.length >= limit) { truncated = true; break; }
      rows.push(r);
    }
    return { columns: st.columns().map((c) => c.name), rows, error: null, truncated };
  } catch (e) {
    return { columns: [], rows: [], error: e instanceof Error ? e.message : "query failed", truncated: false };
  } finally { db?.close(); }
}

/** Tables and columns, for Claude Code to write queries against. */
export function dbSchema(projectId: string): { table: string; columns: { name: string; type: string }[] }[] {
  const db = readOnlyDb(projectId);
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name").all() as { name: string }[];
    return tables.map((t) => ({ table: t.name, columns: (db.prepare(`PRAGMA table_info("${t.name.replace(/"/g, '""')}")`).all() as { name: string; type: string }[]).map((c) => ({ name: c.name, type: c.type })) }));
  } finally { db.close(); }
}
