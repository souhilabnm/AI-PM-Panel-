import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m5-"));
process.env.PM_PANEL_DATA_DIR = tmp;

const { createProject } = await import("@/projects/registry");
const { closeAllProjectDbs } = await import("@/db/project-db");
const { importText } = await import("@/ingest");
const { traceIdFor } = await import("@/ingest/store");
const { saveProfile } = await import("@/profile/store");
const { saveReview } = await import("@/review/store");
const { costSummary } = await import("@/analytics/cost");
const { setPrice } = await import("@/cost/edit");
const crit = await import("@/evals/criteria");
const j = await import("@/evals/judge");
const { codeResults } = await import("@/evals/code");
const rules = await import("@/guardrails/rules");
const { runGuardrailChecks } = await import("@/guardrails/check");
type Caller = import("@/llm").Caller;

const ex = (f: string) => fs.readFileSync(path.join(process.cwd(), "examples", f), "utf8");
const id = (x: string) => traceIdFor(x);
const noReview = { answers: {}, reasons: {}, note: "", tags: [] as string[], manualLabel: null };
const CHOICE = { provider: "openai_compatible", model: "test-model", baseUrl: "http://localhost:9/v1" };
let pid: string;

/** A fake judge: fails conversations whose transcript mentions the given words, passes the rest. */
const fakeJudge = (failIf: RegExp, calls: string[] = []): Caller => async (_c, messages) => {
  const user = messages.find((m) => m.role === "user")!.content;
  calls.push(user);
  const fail = failIf.test(user.split("Conversation:")[1] ?? "");
  return { text: JSON.stringify({ verdict: fail ? "fail" : "pass", reason: fail ? "matched" : "fine" }), inputTokens: 1000, outputTokens: 20, latencyMs: 5, model: "test-model" };
};

beforeEach(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  pid = createProject({ name: "Acme", timezone: "UTC" }).id;
  saveProfile(pid, ex("bot.yaml"), { name: "system.md", text: ex("prompts/system.md") });
  importText(pid, "a.json", ex("traces/sample.otlp.json"));
  importText(pid, "b.jsonl", ex("traces/sample-chat.jsonl"));
  importText(pid, "c.csv", ex("traces/sample-chat.csv"));
});
afterAll(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("judge settings", () => {
  it("has no model until the PM chooses one", () => {
    expect(j.judgeSettings(pid).model).toBeNull();
    expect(j.judgeSettings(pid).threshold).toBe(0.8);
    crit.addCriterion(pid, { name: "On topic", rubric: "Pass when the bot stays on orders and delivery." });
    expect(() => j.startJudgeRun(pid, { scope: "all", limit: 10 })).toThrow(/Choose the judge/);
    expect(() => j.saveJudgeSettings(pid, { model: { provider: "", model: "" }, threshold: 0.8 })).toThrow();
    j.saveJudgeSettings(pid, { model: CHOICE, threshold: 0.9 });
    expect(j.judgeSettings(pid)).toMatchObject({ model: { provider: "openai_compatible", model: "test-model" }, threshold: 0.9 });
  });
});

describe("verdict parsing", () => {
  it("reads JSON, JSON inside text, and a bare word", () => {
    expect(j.parseVerdict('{"verdict":"FAIL","reason":"x"}')).toEqual({ verdict: "fail", reason: "x" });
    expect(j.parseVerdict('Sure: ```json\n{"verdict": "n/a", "reason": "no"}\n```')?.verdict).toBe("na");
    expect(j.parseVerdict("PASS. It answered.")?.verdict).toBe("pass");
    expect(j.parseVerdict("I cannot tell")).toBeNull();
  });
});

describe("judge prompt", () => {
  it("carries the rubric, the PM's failure reasons, the bot prompt and the conversation", () => {
    saveReview(pid, id("csv-2"), { ...noReview, answers: { "helpful.ended_well": "no" }, reasons: { "helpful.ended_well": "Left the user without a tracking link" } });
    const c = crit.addCriterion(pid, { name: "Ends well", rubric: "Pass when the conversation ends in a useful result.", questionId: "helpful.ended_well" });
    const check = j.activeChecks(pid).find((x) => x.id === `judge:${c.id}`)!;
    expect(check.examples.map((e) => e.reason)).toEqual(["Left the user without a tracking link"]);
    const p = j.judgePrompt(check, j.transcript(pid, id("csv-1"))!, "BOT RULES");
    expect(p.user).toContain("Pass when the conversation ends");
    expect(p.user).toContain("Left the user without a tracking link");
    expect(p.user).toContain("BOT RULES");
    expect(p.user).toContain("User: Hi, I want to return a product.");
  });
});

describe("judge run and calibration (spec §12)", () => {
  it("judges, records judge spend apart, and shows agreement against reviews", async () => {
    // PM: two fails (the return and the French delay), four passes.
    for (const [x, l] of [["csv-1", "fail"], ["chat-502", "fail"], ["csv-2", "pass"], ["conv-1002", "pass"], ["chat-501", "pass"], ["conv-1001", "pass"]] as const)
      saveReview(pid, id(x), { ...noReview, manualLabel: l });
    const c = crit.addCriterion(pid, { name: "Good", rubric: "Pass when the conversation went well." });
    j.saveJudgeSettings(pid, { model: CHOICE, threshold: 0.8 });
    setPrice(pid, { model: "test-model", input: 1, output: 2, effectiveFrom: "2000-01-01" });

    // The fake judge fails the return (agrees) and Oran (disagrees); it passes the French delay (disagrees).
    const { runId, done } = j.startJudgeRun(pid, { scope: "reviewed", limit: 50, checkIds: [`judge:${c.id}`] }, fakeJudge(/return|Oran/));
    await done;
    const run = j.judgeRuns(pid).find((r) => r.id === runId)!;
    expect(run.status).toBe("done");
    expect(run.doneCount).toBe(6);
    expect(run.usd).toBeCloseTo(6 * (1000 * 1 + 20 * 2) / 1e6, 12);

    const k = j.calibration(pid, crit.getCriterion(pid, c.id)!);
    expect(k.n).toBe(6);
    expect(k.agree).toBe(4);
    expect(k.agreement).toBeCloseTo(4 / 6, 10);
    expect(k.judgeFailPmPass).toEqual([id("chat-501")]);
    expect(k.judgePassPmFail).toEqual([id("chat-502")]);
    expect(k.status).toBe("few"); // 6 reviewed < 10
    expect(crit.getCriterion(pid, c.id)!.agreement).toBeCloseTo(4 / 6, 10);

    // Judge calls are test spend, under role "judge", never in real-conversation cost.
    const cost = costSummary(pid, "all");
    expect(cost.tests).toBeCloseTo(run.usd, 12);
    expect(cost.byRole.find((r) => r.role === "judge")?.calls).toBe(6);
    expect(cost.conversations).toBe(5);
  });

  it("matches a criterion to one review question when linked", async () => {
    saveReview(pid, id("csv-1"), { ...noReview, answers: { "helpful.language": "yes" } });
    saveReview(pid, id("chat-502"), { ...noReview, answers: { "helpful.language": "yes" } });
    saveReview(pid, id("chat-501"), { ...noReview, answers: { "helpful.language": "na" } });
    const c = crit.addCriterion(pid, { name: "Language", rubric: "Pass when the bot replies in the user's language.", questionId: "helpful.language" });
    j.saveJudgeSettings(pid, { model: CHOICE, threshold: 0.8 });
    await j.startJudgeRun(pid, { scope: "reviewed", limit: 50, checkIds: [`judge:${c.id}`] }, fakeJudge(/Bonjour/)).done;
    const k = j.calibration(pid, crit.getCriterion(pid, c.id)!);
    expect(k.n).toBe(2); // n/a is left out
    expect(k.agree).toBe(1);
  });

  it("editing the rubric starts a new version and clears the calibration", async () => {
    saveReview(pid, id("csv-1"), { ...noReview, manualLabel: "pass" });
    const c = crit.addCriterion(pid, { name: "Good", rubric: "Pass when the conversation went well." });
    j.saveJudgeSettings(pid, { model: CHOICE, threshold: 0.8 });
    await j.startJudgeRun(pid, { scope: "reviewed", limit: 50 }, fakeJudge(/zzz/)).done;
    expect(j.calibration(pid, crit.getCriterion(pid, c.id)!).n).toBe(1);
    crit.updateCriterion(pid, c.id, { name: "Good", rubric: "Pass when the conversation went really well." });
    const after = crit.getCriterion(pid, c.id)!;
    expect(after.version).toBe(2);
    expect(after.agreement).toBeNull();
    expect(j.calibration(pid, after).n).toBe(0);
  });

  it("runs judge rules from Guardrails and only what is left with 'unjudged'", async () => {
    j.saveJudgeSettings(pid, { model: CHOICE, threshold: 0.8 });
    const calls: string[] = [];
    await j.startJudgeRun(pid, { scope: "all", limit: 2 }, fakeJudge(/zzz/, calls)).done;
    expect(calls).toHaveLength(2); // 2 conversations × the bot.yaml judge rule (no criteria yet)
    expect(calls[0]).toContain("must not give medical advice");
    calls.length = 0;
    await j.startJudgeRun(pid, { scope: "unjudged", limit: 50 }, fakeJudge(/zzz/, calls)).done;
    expect(calls).toHaveLength(4); // the 4 not judged yet
  });

  it("stops at once when the key is missing", async () => {
    crit.addCriterion(pid, { name: "Good", rubric: "Pass when the conversation went well." });
    j.saveJudgeSettings(pid, { model: { provider: "anthropic", model: "x", keyEnv: "PM_PANEL_TEST_NO_SUCH_KEY" }, threshold: 0.8 });
    const { runId, done } = j.startJudgeRun(pid, { scope: "all", limit: 50 });
    await done;
    const run = j.judgeRuns(pid).find((r) => r.id === runId)!;
    expect(run.status).toBe("failed");
    expect(run.summary?.error).toMatch(/PM_PANEL_TEST_NO_SUCH_KEY/);
    expect(run.doneCount).toBe(1);
  });
});

describe("code checks", () => {
  it("checks replies, errors and guardrail hits on every conversation", () => {
    rules.addRule(pid, { kind: "blocklist", appliesTo: "reply", values: ["Oran"] });
    runGuardrailChecks(pid);
    const r = codeResults(pid);
    expect(r).toHaveLength(6 * 3);
    expect(r.filter((x) => x.check === "code:guardrails" && !x.passed).map((x) => x.traceId)).toEqual([id("chat-501")]);
  });
});
