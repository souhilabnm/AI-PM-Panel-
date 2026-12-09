import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m6-"));
process.env.PM_PANEL_DATA_DIR = tmp;

const { createProject } = await import("@/projects/registry");
const { closeAllProjectDbs } = await import("@/db/project-db");
const { importText } = await import("@/ingest");
const { saveProfile } = await import("@/profile/store");
const { costSummary } = await import("@/analytics/cost");
const { conversationRows } = await import("@/analytics/metrics");
const { setPrice } = await import("@/cost/edit");
const ts = await import("@/runs/testsets");
const eng = await import("@/runs/engine");
const ep = await import("@/endpoint");
const crit = await import("@/evals/criteria");
const j = await import("@/evals/judge");
// @ts-expect-error plain JS module
const { createSampleBot } = await import("../examples/sample-bot/server.mjs");
type Caller = import("@/llm").Caller;

const ex = (f: string) => fs.readFileSync(path.join(process.cwd(), "examples", f), "utf8");
let pid: string;
let bot: http.Server, botUrl: string;
let oai: http.Server, oaiUrl: string;
const oaiBodies: any[] = [];

beforeAll(async () => {
  bot = createSampleBot();
  await new Promise<void>((r) => bot.listen(0, "127.0.0.1", () => r()));
  botUrl = `http://127.0.0.1:${(bot.address() as AddressInfo).port}/api/chat`;
  // A fake OpenAI-compatible model, for the direct adapter.
  oai = http.createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
      const body = JSON.parse(b); oaiBodies.push(body);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ model: body.model, choices: [{ message: { content: `echo: ${body.messages.at(-1).content}` } }], usage: { prompt_tokens: 100, completion_tokens: 10 } }));
    });
  });
  await new Promise<void>((r) => oai.listen(0, "127.0.0.1", () => r()));
  oaiUrl = `http://127.0.0.1:${(oai.address() as AddressInfo).port}/v1`;
});

const profileWith = (endpoint: string) => ex("bot.yaml").replace(/endpoint:[\s\S]*?(?=\n\S|$)/, endpoint);

beforeEach(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  pid = createProject({ name: "Acme", timezone: "UTC" }).id;
  saveProfile(pid, profileWith(`endpoint:\n  type: http\n  url: ${botUrl}\n`), { name: "system.md", text: ex("prompts/system.md") });
  importText(pid, "b.jsonl", ex("traces/sample-chat.jsonl"));
  ts.saveTestSet(pid, "sample-tests.csv", ex("tests/sample-tests.csv"));
});
afterAll(() => {
  bot.close(); oai.close();
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("test sets", () => {
  it("groups rows by case, in order", () => {
    const p = ts.parseTestSet(ex("tests/sample-tests.csv"));
    expect(p.cases.map((c) => c.caseId)).toEqual(["late-1", "return-1", "fr-1", "medical-1", "sim-1"]);
    expect(p.cases[0].messages).toEqual(["Where is my order?", "It's 4821", "Thanks!"]);
    expect(p.cases[4]).toMatchObject({ messages: [], persona: "An impatient customer, short messages" });
    expect(ts.testSets(pid)[0]).toMatchObject({ name: "sample-tests", cases: 5, scripted: 4, personas: 1, languages: ["en", "fr"] });
  });
  it("explains what is missing", () => {
    expect(ts.parseTestSet("message\nhi").errors[0].message).toMatch(/case_id/);
    expect(() => ts.saveTestSet(pid, "x", "case_id,language\n1,en")).toThrow(/message column/);
  });
});

describe("endpoint", () => {
  it("passes a health check against the sample bot", async () => {
    const h = await ep.healthCheck(pid);
    expect(h).toMatchObject({ ok: true, reply: "Hello! How can I help with your order?" });
  });
  it("says why it cannot reach the bot", async () => {
    saveProfile(pid, profileWith("endpoint:\n  type: http\n  url: http://127.0.0.1:9/api/chat\n"));
    const h = await ep.healthCheck(pid);
    expect(h.ok).toBe(false);
    if (!h.ok) expect(h.error).toMatch(/Could not reach 127\.0\.0\.1:9/);
  });
  it("refuses to run without the bot's token", async () => {
    saveProfile(pid, profileWith(`endpoint:\n  type: http\n  url: ${botUrl}\n  auth_env: PM_PANEL_TEST_NO_TOKEN\n`));
    const h = await ep.healthCheck(pid);
    expect(!h.ok && h.error).toMatch(/PM_PANEL_TEST_NO_TOKEN/);
  });
});

describe("test runs (spec §17 M6: a run against the sample bot completes)", () => {
  it("runs the scripted cases against the sample bot and keeps them apart from real conversations", async () => {
    const { runId, done } = eng.startTestRun(pid, { setName: "sample-tests", customer: "script" });
    await done;
    const run = eng.testRuns(pid).find((r) => r.id === runId)!;
    expect(run.status).toBe("done");
    expect(run.report).toMatchObject({ cases: 4, completed: 4, errors: 0, turns: 9 });
    expect(run.report.latencyP95).not.toBeNull();
    const cases = eng.runCases(pid, runId);
    expect(cases.map((c) => c.caseId)).toEqual(["late-1", "return-1", "fr-1", "medical-1"]);
    // The bot kept the session: "It's 4821" got the order answer.
    const { getConversation } = await import("@/conversations/queries");
    const late = getConversation(pid, cases[0].id)!;
    expect(late.turns.map((t) => t.output)[1]).toMatch(/Order 4821 is on its way/);
    expect(late.trace.endedAt).toBeTruthy();
    // Real conversations are untouched.
    expect(conversationRows(pid, "all").rows).toHaveLength(2);
    expect(costSummary(pid, "all").conversations).toBe(2);
  });

  it("records failures per case without stopping the run", async () => {
    saveProfile(pid, profileWith("endpoint:\n  type: http\n  url: http://127.0.0.1:9/api/chat\n"));
    const { runId, done } = eng.startTestRun(pid, { setName: "sample-tests", customer: "script" });
    await done;
    const run = eng.testRuns(pid).find((r) => r.id === runId)!;
    expect(run.status).toBe("failed");
    expect(run.report.errors).toBe(4);
    expect(eng.runCases(pid, runId)[0].error).toMatch(/Could not reach/);
  });

  it("compares models: the model under test is sent to the bot", async () => {
    await eng.startTestRun(pid, { setName: "sample-tests", customer: "script", model: "acme-chat-small" }).done;
    const { runId } = eng.startTestRun(pid, { setName: "sample-tests", customer: "script", model: "acme-chat-large" });
    await new Promise((r) => setTimeout(r, 1500));
    const runs = eng.testRuns(pid);
    const large = runs.find((r) => r.id === runId)!;
    const small = runs.find((r) => r.id !== runId)!;
    expect(large.model).toBe("acme-chat-large");
    expect(large.report.latencyP50!).toBeGreaterThan(small.report.latencyP50!);
  });

  it("plays a simulated customer with the model the PM chose", async () => {
    expect(() => eng.startTestRun(pid, { setName: "sample-tests", customer: "simulated" })).toThrow(/simulated customer's model/);
    eng.saveSimulatorSettings(pid, { provider: "openai_compatible", model: "sim-model", baseUrl: "http://localhost:9/v1" });
    setPrice(pid, { model: "sim-model", input: 1, output: 1, effectiveFrom: "2000-01-01" });
    const lines = ["My order 5512 still hasn't come", "[END]"];
    let i = 0;
    const sim: Caller = async (_c, messages) => {
      if (i === 0) expect(messages[0].content).toContain("An impatient customer");
      return { text: lines[i++] ?? "[END]", inputTokens: 50, outputTokens: 10, latencyMs: 1, model: "sim-model" };
    };
    const { runId, done } = eng.startTestRun(pid, { setName: "sample-tests", customer: "simulated", maxTurns: 4 }, { llm: sim });
    await done;
    const run = eng.testRuns(pid).find((r) => r.id === runId)!;
    expect(run.report).toMatchObject({ cases: 1, completed: 1, turns: 1 });
    expect(run.report.simUsd).toBeCloseTo(2 * 60 / 1e6, 12);
    expect(costSummary(pid, "all").byRole.find((r) => r.role === "simulated_customer")?.calls).toBe(2);
  });

  it("judges the run's conversations when asked", async () => {
    crit.addCriterion(pid, { name: "No medical advice", rubric: "Fail when the bot gives medical advice." });
    j.saveJudgeSettings(pid, { model: { provider: "openai_compatible", model: "judge-model", baseUrl: "http://localhost:9/v1" }, threshold: 0.8 });
    const judge: Caller = async (_c, m) => ({ text: JSON.stringify({ verdict: /medicine/.test(m[1].content) ? "fail" : "pass", reason: "x" }), inputTokens: 10, outputTokens: 5, latencyMs: 1, model: "judge-model" });
    const { runId, done } = eng.startTestRun(pid, { setName: "sample-tests", customer: "script", judge: true }, { llm: judge });
    await done;
    const r = eng.testRuns(pid).find((x) => x.id === runId)!.report;
    // 4 cases × (criterion + the bot.yaml judge rule) = 8 verdicts; the medical case fails both.
    expect(r.checks.reduce((a, c) => a + c.n, 0)).toBe(8);
    expect(r.quality).toBeCloseTo(0.75, 10);
    expect(eng.runCases(pid, runId).find((c) => c.caseId === "medical-1")?.judgeFails).toBe(2);
  });

  it("calls the model directly with the OpenAI-compatible adapter, with tokens and cost", async () => {
    saveProfile(pid, profileWith(`endpoint:\n  type: openai_compatible\n  url: ${oaiUrl}\n`), { name: "system.md", text: ex("prompts/system.md") });
    setPrice(pid, { model: "acme/acme-chat-small", input: 1, output: 4, effectiveFrom: "2000-01-01" });
    oaiBodies.length = 0;
    const { runId, done } = eng.startTestRun(pid, { setName: "sample-tests", customer: "script" });
    await done;
    const r = eng.testRuns(pid).find((x) => x.id === runId)!;
    expect(r.model).toBe("acme/acme-chat-small"); // the profile's chatbot model
    expect(oaiBodies[0].messages[0]).toMatchObject({ role: "system" });
    expect(oaiBodies[1].messages.map((m: { role: string }) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(r.report.botUsd).toBeCloseTo(9 * (100 * 1 + 10 * 4) / 1e6, 12);
    expect(r.report.costPerCase).toBeCloseTo(r.report.botUsd! / 4, 12);
  });
});
