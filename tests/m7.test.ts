import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m7-"));
process.env.PM_PANEL_DATA_DIR = tmp;

const { createProject, listProjects, deleteProject } = await import("@/projects/registry");
const { closeAllProjectDbs } = await import("@/db/project-db");
const { importText } = await import("@/ingest");
const { traceIdFor } = await import("@/ingest/store");
const { saveProfile, activeProfile, activePrompt } = await import("@/profile/store");
const { saveReview, getReview, createTag } = await import("@/review/store");
const { costSummary } = await import("@/analytics/cost");
const { getConversation } = await import("@/conversations/queries");
const { addCriterion, listCriteria } = await import("@/evals/criteria");
const { saveJudgeSettings, judgeSettings } = await import("@/evals/judge");
const portable = await import("@/projects/portable");

const ex = (f: string) => fs.readFileSync(path.join(process.cwd(), "examples", f), "utf8");
let pid: string;

beforeEach(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  pid = createProject({ name: "Acme Bot", description: "Orders", timezone: "Africa/Algiers" }).id;
  saveProfile(pid, ex("bot.yaml"), { name: "system.md", text: ex("prompts/system.md") });
  importText(pid, "a.json", ex("traces/sample.otlp.json"));
  importText(pid, "b.jsonl", ex("traces/sample-chat.jsonl"));
  importText(pid, "c.csv", ex("traces/sample-chat.csv"));
  createTag(pid, "late reply");
  saveReview(pid, traceIdFor("csv-1"), { answers: {}, reasons: {}, note: "Promised a label too fast", tags: ["late reply"], manualLabel: "fail" });
  addCriterion(pid, { name: "On topic", rubric: "Pass when the bot stays on orders and delivery." });
  saveJudgeSettings(pid, { model: { provider: "anthropic", model: "some-model", keyEnv: "MY_JUDGE_KEY" }, threshold: 0.85 });
});
afterAll(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("export and import (spec §15)", () => {
  it("moves a project to another machine with the same state", () => {
    const before = costSummary(pid, "all");
    const { file, name, manifest } = portable.exportProject(pid, { withText: true });
    expect(name).toMatch(/^acme-bot-\d{4}-\d{2}-\d{2}\.pmpanel$/);
    expect(manifest).toMatchObject({ format: "pmpanel", withText: true, schema: portable.knownSchema(), counts: { conversations: 6, tests: 0, reviews: 1 } });

    // "Another machine": a fresh data folder.
    closeAllProjectDbs();
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    const { project } = portable.importProject(file);
    expect(project).toMatchObject({ name: "Acme Bot", description: "Orders", timezone: "UTC" }); // bot.yaml set it
    expect(listProjects()).toHaveLength(1);

    const after = costSummary(project.id, "all");
    expect(after.total).toBeCloseTo(before.total, 12);
    expect(after.unpricedCalls).toBe(before.unpricedCalls);
    expect(activeProfile(project.id)?.profile.name).toBe("Example Support Bot");
    expect(activePrompt(project.id)?.text).toContain("Never give medical advice");
    expect(getReview(project.id, traceIdFor("csv-1"))).toMatchObject({ label: "fail", note: "Promised a label too fast", tags: ["late reply"] });
    expect(listCriteria(project.id).map((c) => c.name)).toEqual(["On topic"]);
    expect(judgeSettings(project.id)).toMatchObject({ model: { model: "some-model", keyEnv: "MY_JUDGE_KEY" }, threshold: 0.85 });
    expect(getConversation(project.id, traceIdFor("csv-1"))!.turns[0].input).toBe("Hi, I want to return a product.");
  });

  it("never carries keys, only the names of the variables that hold them", () => {
    process.env.MY_JUDGE_KEY = "sk-test-SECRET-VALUE-123";
    try {
      const { file } = portable.exportProject(pid, { withText: true });
      expect(zlib.gunzipSync(file).includes("sk-test-SECRET-VALUE-123")).toBe(false);
      expect(zlib.gunzipSync(file).includes("MY_JUDGE_KEY")).toBe(true);
    } finally {
      delete process.env.MY_JUDGE_KEY;
    }
  });

  it("can leave conversation text out and keep the numbers", () => {
    const before = costSummary(pid, "all");
    const { file, name, manifest } = portable.exportProject(pid, { withText: false });
    expect(name).toMatch(/-no-text\.pmpanel$/);
    expect(manifest.withText).toBe(false);
    const raw = zlib.gunzipSync(file);
    for (const text of ["Hi, I want to return a product", "Promised a label too fast", "Bonjour, ma commande"]) expect(raw.includes(text)).toBe(false);
    const { project } = portable.importProject(file);
    const c = getConversation(project.id, traceIdFor("csv-1"))!;
    expect(c.turns).toHaveLength(2);
    expect(c.turns[0].input).toBeNull();
    expect(costSummary(project.id, "all").total).toBeCloseTo(before.total, 12);
    expect(getReview(project.id, traceIdFor("csv-1"))).toMatchObject({ label: "fail", note: "", tags: ["late reply"] });
    expect(activePrompt(project.id)?.text).toContain("Acme support assistant"); // the PM's own prompt stays
  });

  it("imports as a new project, next to the original", () => {
    const { file } = portable.exportProject(pid, { withText: true });
    const { project } = portable.importProject(file);
    expect(project.id).not.toBe(pid);
    expect(listProjects()).toHaveLength(2);
    deleteProject(pid);
    expect(costSummary(project.id, "all").calls).toBe(8);
  });

  it("refuses files it cannot read, and leaves nothing behind", () => {
    expect(() => portable.importProject(Buffer.from("hello"))).toThrow(/not a \.pmpanel file/);
    expect(() => portable.importProject(zlib.gzipSync(Buffer.from("{}")))).toThrow(/not a \.pmpanel file/);
    const { file } = portable.exportProject(pid, { withText: true });
    const raw = zlib.gunzipSync(file);
    const len = raw.readUInt32BE(0);
    const m = JSON.parse(raw.subarray(4, 4 + len).toString());
    const newer = (patch: object) => { const mm = Buffer.from(JSON.stringify({ ...m, ...patch })); const l = Buffer.alloc(4); l.writeUInt32BE(mm.length); return zlib.gzipSync(Buffer.concat([l, mm, raw.subarray(4 + len)])); };
    expect(() => portable.importProject(newer({ schema: 99 }))).toThrow(/newer PM Panel/);
    expect(() => portable.importProject(newer({ version: 9 }))).toThrow(/newer PM Panel/);
    const damaged = Buffer.concat([raw.subarray(0, 4 + len), Buffer.from("not a database")]);
    expect(() => portable.importProject(zlib.gzipSync(damaged))).toThrow(/damaged/);
    expect(listProjects()).toHaveLength(1);
    expect(fs.readdirSync(path.join(tmp, "projects"))).toEqual([pid]);
  });
});
