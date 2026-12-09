/**
 * Moving a project between machines (spec §15). A .pmpanel file is gzip of:
 *   4 bytes   manifest length (big-endian)
 *   manifest  JSON: format, version, schema (migrations applied), project name/description/timezone, options
 *   rest      a consistent copy of the project's SQLite database (bot.yaml, prompts, prices, rules, criteria,
 *             reviews, traces, runs and settings all live in it)
 * Never in the file: API keys or tokens (they live in .env.local, and the database only holds the names of
 * the environment variables). "Without conversation text" removes messages, replies, raw payloads, review
 * notes and reasons, guardrail snippets and judge reasons, and keeps the numbers (tokens, cost, times, labels).
 * Your own material stays: bot.yaml, the system prompt, criteria, rules and test sets.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import Database from "better-sqlite3";
import { closeProjectDb, projectDbPath, projectRaw } from "@/db/project-db";
import { migrationsDir, projectDir } from "@/lib/paths";
import { addToRegistry, getProject, registerProject, type Project } from "./registry";
import { listFiles, writeFile } from "@/custom/store";

/** Customization files (spec §20) travel inside the copy, in settings under this key, and go back to custom/ on import. */
const CUSTOM_KEY = "custom_files";

export const FORMAT = "pmpanel";
export const VERSION = 1;
export type Manifest = {
  format: typeof FORMAT; version: number; schema: number; exportedAt: string; withText: boolean;
  project: { name: string; description: string; timezone: string; createdAt: string };
  counts: { conversations: number; tests: number; reviews: number };
};

/** Migrations this copy of the panel knows. */
export function knownSchema(): number {
  const j = JSON.parse(fs.readFileSync(path.join(migrationsDir(), "meta", "_journal.json"), "utf8")) as { entries: unknown[] };
  return j.entries.length;
}

function appliedSchema(db: Database.Database): number {
  try { return (db.prepare("SELECT COUNT(*) AS n FROM __drizzle_migrations").get() as { n: number }).n; } catch { return 0; }
}

const tmpFile = (ext: string) => path.join(os.tmpdir(), `pmpanel-${crypto.randomBytes(6).toString("hex")}${ext}`);

/** Removes conversation text from a database copy, keeping structure and numbers. */
export function stripText(db: Database.Database) {
  db.exec(`
    UPDATE spans SET raw = NULL, detail = CASE WHEN detail IS NULL THEN NULL ELSE json_remove(detail, '$.input', '$.output', '$.error', '$.messages', '$.system', '$.documents', '$.toolParameters') END;
    UPDATE annotations SET note = NULL, reasons = '{}';
    UPDATE eval_results SET detail = CASE WHEN detail IS NULL THEN NULL ELSE json_remove(detail, '$.reason', '$.snippet', '$.match') END;
    UPDATE imports SET report = NULL;
  `);
}

export function exportProject(projectId: string, opts: { withText: boolean }): { file: Buffer; name: string; manifest: Manifest } {
  const project = getProject(projectId);
  if (!project) throw new Error("Unknown project");
  const copy = tmpFile(".sqlite");
  try {
    // VACUUM INTO writes a consistent, compact copy even while the panel is using the database.
    projectRaw(projectId).prepare("VACUUM INTO ?").run(copy);
    const db = new Database(copy);
    if (!opts.withText) { stripText(db); db.exec("VACUUM"); }
    const custom = listFiles(projectId);
    if (custom.length) db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(CUSTOM_KEY, JSON.stringify(custom));
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    const manifest: Manifest = {
      format: FORMAT, version: VERSION, schema: appliedSchema(db), exportedAt: new Date().toISOString(), withText: opts.withText,
      project: { name: project.name, description: project.description, timezone: project.timezone, createdAt: project.createdAt },
      counts: { conversations: count("SELECT COUNT(*) AS n FROM traces WHERE kind = 'conversation'"), tests: count("SELECT COUNT(*) AS n FROM traces WHERE kind = 'test'"), reviews: count("SELECT COUNT(*) AS n FROM annotations WHERE label IS NOT NULL") },
    };
    db.close();
    const m = Buffer.from(JSON.stringify(manifest), "utf8");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(m.length);
    const file = zlib.gzipSync(Buffer.concat([len, m, fs.readFileSync(copy)]), { level: 6 });
    const date = manifest.exportedAt.slice(0, 10);
    return { file, manifest, name: `${project.id.replace(/-[0-9a-f]{6}$/, "")}-${date}${opts.withText ? "" : "-no-text"}.pmpanel` };
  } finally {
    fs.rmSync(copy, { force: true });
  }
}

export function readManifest(file: Buffer): { manifest: Manifest; sqlite: Buffer } {
  let raw: Buffer;
  try { raw = zlib.gunzipSync(file); } catch { throw new Error("This is not a .pmpanel file"); }
  const len = raw.length >= 4 ? raw.readUInt32BE(0) : 0;
  let manifest: Manifest;
  try { manifest = JSON.parse(raw.subarray(4, 4 + len).toString("utf8")); } catch { throw new Error("This is not a .pmpanel file"); }
  if (manifest?.format !== FORMAT) throw new Error("This is not a .pmpanel file");
  if (manifest.version > VERSION) throw new Error("This file comes from a newer PM Panel: update the panel (git pull, npm install) and try again");
  const sqlite = raw.subarray(4 + len);
  if (sqlite.subarray(0, 16).toString("latin1") !== "SQLite format 3\u0000") throw new Error("The file is damaged: its database is missing");
  return { manifest, sqlite };
}

/** Imports a .pmpanel file as a new project (a new id; nothing on this machine is replaced). */
export function importProject(file: Buffer): { project: Project; manifest: Manifest } {
  const { manifest, sqlite } = readManifest(file);
  if (manifest.schema > knownSchema()) throw new Error("This project was saved by a newer PM Panel: update the panel (git pull, npm install) and try again");
  const project = registerProject(manifest.project);
  const dir = projectDir(project.id);
  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.writeFileSync(projectDbPath(project.id), sqlite);
    const check = new Database(projectDbPath(project.id));
    const ok = (check.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
    check.close();
    if (ok !== "ok") throw new Error("The file is damaged: its database does not pass the integrity check");
    const raw = projectRaw(project.id); // opens it and applies any newer migrations
    const row = raw.prepare("SELECT value FROM settings WHERE key = ?").get(CUSTOM_KEY) as { value: string } | undefined;
    if (row) {
      raw.prepare("DELETE FROM settings WHERE key = ?").run(CUSTOM_KEY);
      // Checked like any other custom file; a file this panel cannot read is dropped, not fatal.
      for (const f of JSON.parse(row.value) as { path: string; text: string }[]) writeFile(project.id, f.path, f.text);
    }
    addToRegistry(project);
    return { project, manifest };
  } catch (e) {
    closeProjectDb(project.id);
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}
