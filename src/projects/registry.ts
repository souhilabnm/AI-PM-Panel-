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
import { isTimeZone } from "@/lib/timezone";

export { isTimeZone };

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

/** Changes a project's name, description or timezone. */
/** A new project record (new id) for an imported project; added with addToRegistry() once its database is in place. */
export function registerProject(input: { name: string; description: string; timezone: string; createdAt: string }): Project {
  const project: Project = {
    id: `${slug(input.name)}-${crypto.randomBytes(3).toString("hex")}`,
    name: input.name.slice(0, 80) || "Imported project",
    description: input.description.slice(0, 300),
    timezone: isTimeZone(input.timezone) ? input.timezone : "UTC",
    createdAt: input.createdAt,
  };
  return project;
}

/** Adds a project prepared by registerProject() once its database is in place. */
export function addToRegistry(project: Project) {
  const reg = readRegistry();
  reg.projects.push(project);
  writeRegistry(reg);
}

export function updateProject(id: string, patch: Partial<Pick<Project, "name" | "description" | "timezone">>): Project | null {
  const reg = readRegistry();
  const p = reg.projects.find((x) => x.id === id);
  if (!p) return null;
  if (patch.timezone !== undefined && !isTimeZone(patch.timezone)) throw new Error("Unknown timezone");
  Object.assign(p, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
  writeRegistry(reg);
  return p;
}

/**
 * Deletes the project's folder, then removes it from the registry. The folder goes first: if a file in it cannot be
 * deleted (Windows keeps open files locked), the project stays listed and whole, and the error says why.
 */
export function deleteProject(id: string): boolean {
  const reg = readRegistry();
  const next = reg.projects.filter((p) => p.id !== id);
  if (next.length === reg.projects.length) return false;
  closeProjectDb(id);
  try {
    fs.rmSync(projectDir(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EBUSY" || code === "ENOTEMPTY")
      throw new Error("A file of this project is still in use, so it was not deleted. Restart the panel and try again.");
    throw e;
  }
  writeRegistry({ ...reg, projects: next });
  return true;
}
