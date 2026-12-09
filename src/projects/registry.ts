/**
 * Project registry: the list of projects on this machine (data/projects.json).
 * One project = one chatbot, with its own folder and database (data/projects/<id>/). Server only.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";
import { dataDir, projectDir } from "@/lib/paths";
import { closeProjectDb, projectDb } from "@/db/project-db";
import { settings } from "@/db/project-schema";

export const ProjectInput = z.object({
  name: z.string().trim().min(1, "Give the project a name").max(80, "Keep the name under 80 characters"),
  description: z.string().trim().max(300).optional().default(""),
  timezone: z.string().trim().refine(isTimeZone, "Unknown timezone"),
});
export type ProjectInput = z.input<typeof ProjectInput>;

export type Project = {
  id: string;
  name: string;
  description: string;
  timezone: string;
  createdAt: string;
};

type RegistryFile = { version: 1; projects: Project[] };

function registryPath() {
  return path.join(dataDir(), "projects.json");
}

function readRegistry(): RegistryFile {
  try {
    const parsed = JSON.parse(fs.readFileSync(registryPath(), "utf8")) as RegistryFile;
    return { version: 1, projects: Array.isArray(parsed.projects) ? parsed.projects : [] };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, projects: [] };
    throw e;
  }
}

/** Write to a temp file then rename, so a crash never leaves a half-written registry. */
function writeRegistry(reg: RegistryFile) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = registryPath() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(reg, null, 2));
  fs.renameSync(tmp, registryPath());
}

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function slug(name: string): string {
  const s = name.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 40);
  return s || "project";
}

export function listProjects(): Project[] {
  return readRegistry().projects.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getProject(id: string): Project | null {
  return readRegistry().projects.find((p) => p.id === id) ?? null;
}

export function createProject(input: ProjectInput, now = new Date()): Project {
  const data = ProjectInput.parse(input);
  const reg = readRegistry();
  const project: Project = {
    id: `${slug(data.name)}-${crypto.randomBytes(3).toString("hex")}`,
    name: data.name,
    description: data.description,
    timezone: data.timezone,
    createdAt: now.toISOString(),
  };
  // Create the database first: if that fails, the registry is not touched.
  const db = projectDb(project.id);
  db.insert(settings).values({ key: "timezone", value: project.timezone }).run();
  reg.projects.push(project);
  writeRegistry(reg);
  return project;
}

/** Removes the project from the registry and deletes its folder. */
export function deleteProject(id: string): boolean {
  const reg = readRegistry();
  const next = reg.projects.filter((p) => p.id !== id);
  if (next.length === reg.projects.length) return false;
  closeProjectDb(id);
  writeRegistry({ ...reg, projects: next });
  fs.rmSync(projectDir(id), { recursive: true, force: true });
  return true;
}
