import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m10-"));
process.env.PM_PANEL_DATA_DIR = path.join(tmp, "data");
process.env.CLAUDE_SKILLS_DIR = path.join(tmp, "skills");

const { createProject } = await import("@/projects/registry");
const { closeAllProjectDbs, projectRaw } = await import("@/db/project-db");
const { importText } = await import("@/ingest");
const { saveProfile } = await import("@/profile/store");
const { saveReview, createTag } = await import("@/review/store");
const { projectStatus } = await import("@/learn/path");
const custom = await import("@/custom/store");
const portable = await import("@/projects/portable");
const skills = await import("@/claude/skills");

const ex = (f: string) => fs.readFileSync(path.join(process.cwd(), "examples", f), "utf8");
let pid: string;

beforeEach(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(process.env.PM_PANEL_DATA_DIR!, { recursive: true });
  pid = createProject({ name: "Grader", description: "", timezone: "UTC" }).id;
});
afterAll(() => { closeAllProjectDbs(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe("M10 learner path", () => {
  it("starts at connect and moves on as the PM works", () => {
    expect(projectStatus(pid).next?.id).toBe("connect");
    saveProfile(pid, ex("bot.yaml"), { name: "system.md", text: ex("prompts/system.md") });
    expect(projectStatus(pid).next?.id).toBe("traces");
    importText(pid, "sample-chat.jsonl", ex("traces/sample-chat.jsonl"));
    const s = projectStatus(pid);
    expect(s.counts.conversations).toBeGreaterThan(0);
    expect(s.next?.id).toBe("review");
    expect(s.next?.why).toMatch(/error analysis/);
  });

  it("asks for tags once failures exist without one", () => {
    saveProfile(pid, ex("bot.yaml"), { name: "system.md", text: ex("prompts/system.md") });
    importText(pid, "sample-chat.jsonl", ex("traces/sample-chat.jsonl"));
    const db = projectRaw(pid);
    const traceIds = (db.prepare("SELECT id FROM traces WHERE kind = 'conversation'").all() as { id: string }[]).map((r) => r.id);
    for (const [i, t] of traceIds.entries()) saveReview(pid, t, { answers: {}, reasons: {}, note: "", tags: [], manualLabel: i === 0 ? "fail" : "pass" });
    let s = projectStatus(pid);
    expect(s.counts.failedWithoutTag).toBe(1);
    expect(s.steps.find((x) => x.id === "tags")?.done).toBe(false);
    createTag(pid, "wrong answer");
    saveReview(pid, traceIds[0], { answers: {}, reasons: {}, note: "", tags: ["wrong answer"], manualLabel: "fail" });
    s = projectStatus(pid);
    expect(s.steps.find((x) => x.id === "tags")?.done).toBe(true);
    expect(s.topTags).toEqual([{ name: "wrong answer", count: 1 }]);
  });

  it("installs the shipped skills into the Claude Code folder", () => {
    expect(skills.skillStates().every((x) => !x.installed)).toBe(true);
    skills.installSkills();
    expect(skills.skillStates().every((x) => x.installed && x.current)).toBe(true);
    const text = fs.readFileSync(path.join(process.env.CLAUDE_SKILLS_DIR!, "pm-panel-connect", "SKILL.md"), "utf8");
    expect(text).toMatch(/^---\nname: pm-panel-connect\n/);
  });
});

const PAGE = `title: Grades
widgets:
  - type: tile
    title: Answers
    sql: SELECT COUNT(*) AS n FROM traces
  - type: bar
    title: By language
    sql: SELECT language, COUNT(*) FROM traces GROUP BY language
`;

describe("M11 customization", () => {
  it("validates files, and refuses anything that could write", () => {
    expect(custom.writeFile(pid, "panel.yaml", "terms:\n  conversations: graded answers\nsidebar:\n  hide: [models]\n")).toEqual([]);
    expect(custom.writeFile(pid, "panel.yaml", "sidebar:\n  hide: [nope]\n")[0].message).toMatch(/no page called "nope"/);
    expect(custom.writeFile(pid, "panel.yaml", "colour: red\n")[0].message).toMatch(/colour|Unrecognized/i);
    expect(custom.writeFile(pid, "pages/review.yaml", PAGE)[0].message).toMatch(/not the name of an existing page/);
    expect(custom.writeFile(pid, "../evil.yaml", PAGE)[0].message).toMatch(/Only panel.yaml/);
    const bad = (sql: string) => custom.writeFile(pid, "pages/x.yaml", `title: X\nwidgets:\n  - type: table\n    title: T\n    sql: ${JSON.stringify(sql)}\n`);
    expect(bad("DELETE FROM traces")[0].message).toMatch(/SELECT or WITH/);
    expect(bad("SELECT 1; DELETE FROM traces")[0].message).toMatch(/one statement/);
    expect(bad("SELECT nope FROM traces")[0].message).toMatch(/no such column/);
    expect(custom.writeFile(pid, "pages/grades.yaml", PAGE)).toEqual([]);
  });

  it("runs widgets read-only and reports errors instead of throwing", () => {
    importText(pid, "sample-chat.jsonl", ex("traces/sample-chat.jsonl"));
    const d = custom.runWidget(pid, "SELECT COUNT(*) AS n FROM traces");
    expect(d.error).toBeNull();
    expect(Number(d.rows[0].n)).toBeGreaterThan(0);
    expect(custom.runWidget(pid, "WITH x AS (SELECT 1) DELETE FROM traces").error).toBeTruthy();
    expect(custom.runWidget(pid, "SELECT COUNT(*) AS n FROM traces").rows[0].n).toBe(d.rows[0].n);
  });

  it("ignores a broken file and keeps the rest", () => {
    custom.writeFile(pid, "pages/grades.yaml", PAGE);
    fs.writeFileSync(path.join(custom.customDir(pid), "panel.yaml"), "terms: [oops\n");
    const c = custom.loadCustom(pid);
    expect(c.pages.map((p) => p.slug)).toEqual(["grades"]);
    expect(c.panel).toEqual({});
    expect(c.issues[0].file).toBe("panel.yaml");
  });

  it("travels with an exported project and comes back as files", () => {
    custom.writeFile(pid, "panel.yaml", "note: For Ms. Benali's class\n");
    custom.writeFile(pid, "pages/grades.yaml", PAGE);
    const { file } = portable.exportProject(pid, { withText: true });
    const { project } = portable.importProject(file);
    expect(custom.listFiles(project.id).map((f) => f.path)).toEqual(["panel.yaml", "pages/grades.yaml"]);
    expect(custom.loadCustom(project.id).panel.note).toBe("For Ms. Benali's class");
    const raw = projectRaw(project.id);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'custom_files'").get()).toEqual({ n: 0 });
  });

  it("restore default removes everything", () => {
    custom.writeFile(pid, "pages/grades.yaml", PAGE);
    custom.removeFile(pid);
    expect(custom.listFiles(pid)).toEqual([]);
  });
});
