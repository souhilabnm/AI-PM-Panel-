import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-test-"));
process.env.PM_PANEL_DATA_DIR = tmp;

const { createProject, listProjects, getProject, deleteProject } = await import("@/projects/registry");
const { projectDb, closeAllProjectDbs } = await import("@/db/project-db");
const { settings } = await import("@/db/project-schema");

beforeEach(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
});
afterAll(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("project registry", () => {
  it("starts empty", () => {
    expect(listProjects()).toEqual([]);
  });

  it("creates a project with its own migrated database", () => {
    const p = createProject({ name: "Support Bot", timezone: "Africa/Algiers" });
    expect(p.id).toMatch(/^support-bot-[0-9a-f]{6}$/);
    expect(getProject(p.id)?.name).toBe("Support Bot");
    expect(fs.existsSync(path.join(tmp, "projects", p.id, "project.sqlite"))).toBe(true);
    const rows = projectDb(p.id).select().from(settings).all();
    expect(rows).toEqual([{ key: "timezone", value: "Africa/Algiers" }]);
  });

  it("lists newest first", () => {
    createProject({ name: "Old", timezone: "UTC" }, new Date("2026-01-01"));
    createProject({ name: "New", timezone: "UTC" }, new Date("2026-06-01"));
    expect(listProjects().map((p) => p.name)).toEqual(["New", "Old"]);
  });

  it("rejects an empty name and an unknown timezone", () => {
    expect(() => createProject({ name: "  ", timezone: "UTC" })).toThrow();
    expect(() => createProject({ name: "Bot", timezone: "Mars/Olympus" })).toThrow();
    expect(listProjects()).toEqual([]);
  });

  it("deletes a project and its folder", () => {
    const p = createProject({ name: "Temp", timezone: "UTC" });
    expect(deleteProject(p.id)).toBe(true);
    expect(getProject(p.id)).toBeNull();
    expect(fs.existsSync(path.join(tmp, "projects", p.id))).toBe(false);
    expect(deleteProject(p.id)).toBe(false);
  });
});
