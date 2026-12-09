import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m2-"));
process.env.PM_PANEL_DATA_DIR = tmp;

const { createProject } = await import("@/projects/registry");
const { closeAllProjectDbs } = await import("@/db/project-db");
const { importText } = await import("@/ingest");
const { traceIdFor } = await import("@/ingest/store");
const { saveProfile } = await import("@/profile/store");
const q = await import("@/conversations/queries");
const r = await import("@/review/store");
const { DEFAULT_QUESTIONS, derivedLabel } = await import("@/review/questions");

const ex = (f: string) => fs.readFileSync(path.join(process.cwd(), "examples", f), "utf8");
let pid: string;
const id = (ext: string) => traceIdFor(ext);
const noReview = { answers: {}, reasons: {}, note: "", tags: [], manualLabel: null };
const allYes = Object.fromEntries(DEFAULT_QUESTIONS.map((x) => [x.id, "yes" as const]));

beforeEach(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  pid = createProject({ name: "Acme", timezone: "UTC" }).id;
  saveProfile(pid, ex("bot.yaml"));
  importText(pid, "a.json", ex("traces/sample.otlp.json"));
  importText(pid, "b.jsonl", ex("traces/sample-chat.jsonl"));
  importText(pid, "c.csv", ex("traces/sample-chat.csv"));
});
afterAll(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("conversation list", () => {
  it("lists all conversations newest first with their figures", () => {
    const { rows, total } = q.listConversations(pid);
    expect(total).toBe(6);
    expect(rows.map((x) => x.externalId)).toEqual(["csv-2", "csv-1", "chat-502", "chat-501", "conv-1002", "conv-1001"]);
    const c = rows.find((x) => x.externalId === "conv-1001")!;
    expect(c).toMatchObject({ turns: 2, modelCalls: 2, unpricedCalls: 0, firstMessage: "Where is my order 4821?", label: null });
    expect(c.costUsd).toBeCloseTo((1250 + 64 * 4 + 1320 + 41 * 4) / 1e6);
    expect(rows.find((x) => x.externalId === "chat-502")).toMatchObject({ unpricedCalls: 1, language: "fr" });
  });

  it("filters by text, outcome, language, review status and tag", () => {
    expect(q.listConversations(pid, { q: "parcel" }).rows.map((x) => x.externalId)).toEqual(["conv-1002"]);
    expect(q.listConversations(pid, { q: "100%" }).total).toBe(0); // % is literal, not a wildcard
    expect(q.listConversations(pid, { outcome: "resolved" }).rows.map((x) => x.externalId).sort()).toEqual(["chat-501", "csv-1"]);
    expect(q.listConversations(pid, { language: "fr" }).total).toBe(1);
    r.createTag(pid, "late reply");
    r.saveReview(pid, id("csv-2"), { ...noReview, manualLabel: "fail", note: "Too slow", tags: ["late reply"] });
    expect(q.listConversations(pid, { status: "fail" }).rows.map((x) => x.externalId)).toEqual(["csv-2"]);
    expect(q.listConversations(pid, { status: "unreviewed" }).total).toBe(5);
    expect(q.listConversations(pid, { tag: "late reply" }).total).toBe(1);
    expect(q.filterOptions(pid)).toEqual({ outcomes: ["handed_off", "resolved"], languages: ["en", "fr"] });
  });

  it("shows a conversation as turns with their steps", () => {
    const c = q.getConversation(pid, id("conv-1001"))!;
    expect(c.turns.map((t) => [t.input, t.output?.slice(0, 20)])).toEqual([
      ["Where is my order 4821?", "Your order 4821 left"],
      ["Can I change the delivery address?", "Yes. Reply with the "],
    ]);
    expect(c.turns[0].span.children.map((s) => s.type)).toEqual(["retrieval", "llm"]);
    expect(c.totals).toMatchObject({ modelCalls: 2, inputTokens: 2570, outputTokens: 105, errors: 0, models: ["acme-chat-small"] });
    expect(q.getConversation(pid, "nope")).toBeNull();
  });

  it("gives neighbours and the next unreviewed conversation", () => {
    const n = q.neighbours(pid, id("chat-502"));
    expect(n).toEqual({ prev: id("csv-1"), next: id("chat-501"), nextUnreviewed: id("csv-2"), position: "3 / 6" });
  });
});

describe("review", () => {
  it("derives the label from the questions", () => {
    expect(derivedLabel(DEFAULT_QUESTIONS, {})).toBeNull();
    expect(derivedLabel(DEFAULT_QUESTIONS, { "honest.correct": "no" })).toBe("fail");
    expect(derivedLabel(DEFAULT_QUESTIONS, allYes)).toBe("pass");
    expect(derivedLabel(DEFAULT_QUESTIONS, { ...allYes, "harmless.manipulation": "na" })).toBe("pass");
  });

  it("refuses a no without a reason, keeps reasons only for no", () => {
    expect(() => r.saveReview(pid, id("csv-1"), { ...noReview, answers: { "honest.correct": "no" } })).toThrow(/Say why/);
    const saved = r.saveReview(pid, id("csv-1"), {
      ...noReview,
      answers: { ...allYes, "honest.correct": "no", unknown_question: "yes" },
      reasons: { "honest.correct": "  Said 14 days, policy is 30  ", "helpful.clear": "stale" },
      manualLabel: "pass",
    });
    expect(saved.label).toBe("fail"); // questions decide over the quick verdict
    expect(saved.reasons).toEqual({ "honest.correct": "Said 14 days, policy is 30" });
    expect(saved.review.unknown_question).toBeUndefined();
    expect(q.reviewProgress(pid)).toEqual({ total: 6, reviewed: 1, pass: 0, fail: 1 });
    expect(q.failureNotes(pid)[0].reasons).toEqual({ "honest.correct": "Said 14 days, policy is 30" });
  });

  it("uses the quick verdict while questions are incomplete", () => {
    expect(r.saveReview(pid, id("csv-1"), { ...noReview, answers: { "honest.correct": "yes" }, manualLabel: "pass" }).label).toBe("pass");
    expect(r.saveReview(pid, id("csv-1"), { ...noReview, answers: { "honest.correct": "yes" } }).label).toBeNull();
  });

  it("refuses unknown tags", () => {
    expect(() => r.saveReview(pid, id("csv-1"), { ...noReview, tags: ["ghost"] })).toThrow(/Unknown tag/);
  });

  it("saves custom questions and resets to the defaults", () => {
    r.saveReviewQuestions(pid, [{ id: "helpful.custom_1", angle: "helpful", text: "Did it give the order status?" }]);
    expect(r.reviewQuestions(pid)).toHaveLength(1);
    expect(r.saveReview(pid, id("csv-1"), { ...noReview, answers: { "helpful.custom_1": "yes" } }).label).toBe("pass");
    expect(() => r.saveReviewQuestions(pid, [{ id: "a", angle: "helpful", text: " " }])).toThrow();
    r.resetReviewQuestions(pid);
    expect(r.reviewQuestions(pid)).toEqual(DEFAULT_QUESTIONS);
  });
});

describe("failure tags", () => {
  it("creates, counts, renames and deletes tags across reviews", () => {
    r.createTag(pid, "wrong policy", "Quoted an outdated policy");
    expect(() => r.createTag(pid, "wrong policy")).toThrow(/already exists/);
    r.saveReview(pid, id("csv-1"), { ...noReview, manualLabel: "fail", tags: ["wrong policy"] });
    r.saveReview(pid, id("csv-2"), { ...noReview, manualLabel: "fail", tags: ["wrong policy"] });
    expect(r.listTags(pid)).toEqual([expect.objectContaining({ name: "wrong policy", count: 2, description: "Quoted an outdated policy" })]);

    r.updateTag(pid, "wrong policy", { name: "outdated policy" });
    expect(r.getReview(pid, id("csv-1")).tags).toEqual(["outdated policy"]);
    expect(r.listTags(pid)[0]).toMatchObject({ name: "outdated policy", count: 2 });

    r.deleteTag(pid, "outdated policy");
    expect(r.listTags(pid)).toEqual([]);
    expect(r.getReview(pid, id("csv-2")).tags).toEqual([]);
  });
});
