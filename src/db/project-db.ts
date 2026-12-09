/** Opens a project's SQLite database, applying migrations on first open. Server only. */
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./project-schema";
import { migrationsDir, projectDir } from "@/lib/paths";

export type ProjectDb = BetterSQLite3Database<typeof schema>;

// One list for the whole server process. Next.js can load this module more than once (pages and server actions,
// hot reload); a list per copy would let one copy keep a file open that another copy "closed", and Windows then
// refuses to delete the project's folder (EPERM).
const g = globalThis as unknown as { __pmPanelOpenDbs?: Map<string, { db: ProjectDb; raw: Database.Database }> };
const open = (g.__pmPanelOpenDbs ??= new Map());

export function projectDbPath(projectId: string): string {
  return path.join(projectDir(projectId), "project.sqlite");
}

export function projectDb(projectId: string): ProjectDb {
  const hit = open.get(projectId);
  if (hit) return hit.db;
  fs.mkdirSync(projectDir(projectId), { recursive: true });
  const raw = new Database(projectDbPath(projectId));
  raw.pragma("journal_mode = WAL");
  raw.pragma("foreign_keys = ON");
  const db = drizzle(raw, { schema });
  migrate(db, { migrationsFolder: migrationsDir() });
  open.set(projectId, { db, raw });
  return db;
}

/** The raw better-sqlite3 handle, for read queries that are clearer in SQL. */
export function projectRaw(projectId: string): Database.Database {
  projectDb(projectId);
  return open.get(projectId)!.raw;
}

export function closeProjectDb(projectId: string) {
  open.get(projectId)?.raw.close();
  open.delete(projectId);
}

export function closeAllProjectDbs() {
  for (const id of [...open.keys()]) closeProjectDb(id);
}
