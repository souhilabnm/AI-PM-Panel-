import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-delete-"));
process.env.PM_PANEL_DATA_DIR = tmp;

// The action redirects home after deleting: stand-ins for Next.js's server helpers.
const redirect = vi.fn((to: string) => { throw new Error(`redirect:${to}`); });
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { createProject, getProject } = await import("@/projects/registry");
const { closeAllProjectDbs } = await import("@/db/project-db");
const { projectDir } = await import("@/lib/paths");
const { deleteProjectAction } = await import("../app/actions");

const form = (id: string, confirm: string) => { const f = new FormData(); f.set("id", id); f.set("confirm", confirm); return f; };

beforeEach(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  redirect.mockClear();
});
afterAll(() => { closeAllProjectDbs(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe("delete a project", () => {
  it("refuses until the exact name is typed, and keeps everything", async () => {
    const p = createProject({ name: "Recipe bot", timezone: "UTC" });
    for (const typed of ["", "recipe bot", "Recipe", "Recipe bot!"]) {
      const r = await deleteProjectAction({}, form(p.id, typed));
      expect(r.error).toMatch(/Type the project's name, Recipe bot/);
    }
    expect(getProject(p.id)).toBeTruthy();
    expect(fs.existsSync(projectDir(p.id))).toBe(true);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("deletes the project and its folder once the name matches, then goes home", async () => {
    const p = createProject({ name: "Recipe bot", timezone: "UTC" });
    const keep = createProject({ name: "Other", timezone: "UTC" });
    await expect(deleteProjectAction({}, form(p.id, "  Recipe bot "))).rejects.toThrow("redirect:/");
    expect(getProject(p.id)).toBeFalsy();
    expect(fs.existsSync(projectDir(p.id))).toBe(false);
    expect(getProject(keep.id)).toBeTruthy();
  });

  it("keeps the project listed and says why when its folder cannot be deleted", async () => {
    const p = createProject({ name: "Locked", timezone: "UTC" });
    const spy = vi.spyOn(fs, "rmSync").mockImplementation(() => { throw Object.assign(new Error("EPERM"), { code: "EPERM" }); });
    try {
      const r = await deleteProjectAction({}, form(p.id, "Locked"));
      expect(r.error).toMatch(/still in use/);
    } finally { spy.mockRestore(); }
    expect(getProject(p.id)).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("closes the database even when another copy of the module opened it", async () => {
    const p = createProject({ name: "Shared", timezone: "UTC" });
    const { projectDb } = await import("@/db/project-db");
    projectDb(p.id);
    vi.resetModules(); // a second copy of the module, as Next.js can load
    const again = await import("@/db/project-db");
    again.closeProjectDb(p.id);
    const g = globalThis as unknown as { __pmPanelOpenDbs: Map<string, unknown> };
    expect(g.__pmPanelOpenDbs.has(p.id)).toBe(false);
  });

  it("says so when the project is already gone", async () => {
    const r = await deleteProjectAction({}, form("nope-000000", "nope"));
    expect(r.error).toMatch(/no longer exists/);
  });
});
