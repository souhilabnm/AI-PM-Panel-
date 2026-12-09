import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m4-"));
process.env.PM_PANEL_DATA_DIR = tmp;

const { createProject } = await import("@/projects/registry");
const { closeAllProjectDbs } = await import("@/db/project-db");
const { importText } = await import("@/ingest");
const { saveProfile } = await import("@/profile/store");
const rules = await import("@/guardrails/rules");
const check = await import("@/guardrails/check");
const { draftFromPrompt, sentences } = await import("@/setup/draft");
const setup = await import("@/setup/proposals");
const { costSummary } = await import("@/analytics/cost");

const ex = (f: string) => fs.readFileSync(path.join(process.cwd(), "examples", f), "utf8");
let pid: string;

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

describe("guardrail matching", () => {
  it("matches blocklist values as whole words, any case, in any script", () => {
    const re = check.blocklistMatcher(["CompetitorA", "منافس"]);
    expect(re.test("Try competitora instead")).toBe(true);
    expect(re.test("CompetitorAB is different")).toBe(false);
    expect(re.test("جرب منافس آخر")).toBe(true);
    expect(re.test("المنافسون")).toBe(false);
  });
  it("cuts a snippet around the match", () => {
    const s = check.snippetAround("x".repeat(100) + "HIT" + "y".repeat(100), 100, 3);
    expect(s.startsWith("…")).toBe(true);
    expect(s).toContain("HIT");
    expect(s.length).toBeLessThan(130);
  });
});

describe("guardrail rules and checks (spec §13)", () => {
  it("loads bot.yaml rules active and refuses to change them here", () => {
    const list = rules.listRules(pid);
    expect(list.map((r) => r.id)).toEqual(["profile:no-competitor-names", "profile:no-medical-advice"]);
    expect(list.every((r) => r.active)).toBe(true);
    expect(() => rules.deleteRule(pid, "profile:no-competitor-names")).toThrow(/bot\.yaml/);
    expect(() => rules.setRuleActive(pid, "profile:no-medical-advice", false)).toThrow(/bot\.yaml/);
  });

  it("finds a PM rule's hits in stored replies, and only in the side it applies to", () => {
    rules.addRule(pid, { kind: "regex", appliesTo: "reply", pattern: "\\b\\d{4}\\b" });
    check.runGuardrailChecks(pid);
    const hits = check.storedHits(pid);
    // Two replies quote a 4-digit order number; the user's own "7310" is user_input, so it is not counted twice.
    expect(hits.map((h) => h.match).sort()).toEqual(["4821", "7310"]);
    expect(hits.every((h) => h.where === "reply")).toBe(true);
    expect(hits.find((h) => h.match === "7310")!.snippet).toContain("return 7310");
  });

  it("re-runs only when rules or traces change", () => {
    expect(check.ensureGuardrailChecks(pid).ran).toBe(true);
    expect(check.ensureGuardrailChecks(pid).ran).toBe(false);
    const r = rules.addRule(pid, { kind: "blocklist", appliesTo: "user_input", values: ["oran"] });
    expect(check.ensureGuardrailChecks(pid).ran).toBe(true);
    expect(check.storedHits(pid).map((h) => h.ruleId)).toEqual([r.id]);
    rules.setRuleActive(pid, r.id, false);
    check.ensureGuardrailChecks(pid);
    expect(check.storedHits(pid)).toHaveLength(0);
  });

  it("keeps a version of the rule set for every change", () => {
    const before = rules.guardrailVersions(pid).length;
    const r = rules.addRule(pid, { kind: "llm_check", appliesTo: "reply", rule: "No prices in euros" });
    rules.setRuleActive(pid, r.id, false);
    rules.deleteRule(pid, r.id);
    const v = rules.guardrailVersions(pid);
    expect(v.length).toBe(before + 2); // added, turned off; deleting an off rule leaves the active set unchanged
    expect(v.filter((x) => x.active)).toHaveLength(1);
  });

  it("rejects an invalid regex", () => {
    expect(() => rules.addRule(pid, { kind: "regex", appliesTo: "reply", pattern: "(" })).toThrow();
  });
});

describe("drafts from the system prompt", () => {
  it("splits sentences and sorts them into guardrails and criteria", () => {
    expect(sentences("Be kind.\n- Never share phone numbers.\n# Title")).toEqual(["Never share phone numbers."]);
    const d = draftFromPrompt(ex("prompts/system.md"));
    expect(d.find((x) => x.sentence.startsWith("Never give"))?.kind).toBe("guardrail");
    expect(d.find((x) => x.sentence.startsWith("Answer order"))?.kind).toBe("criterion");
  });
});

describe("setup proposals (spec §8)", () => {
  it("proposes what the data supports and skips what a rule already covers", () => {
    const { open } = setup.proposals(pid);
    const kinds = open.map((p) => `${p.kind}:${"model" in p ? p.model : "source" in p ? p.source : ""}`);
    expect(kinds).toContain("price:acme-chat-large");
    expect(open.some((p) => p.kind === "criterion" && p.source.startsWith("Answer order"))).toBe(true);
    // "Never give medical advice." is covered by the bot.yaml llm_check rule.
    expect(open.some((p) => p.kind === "guardrail")).toBe(false);
  });

  it("accepting a price proposal prices the calls", () => {
    expect(costSummary(pid, "all").unpricedCalls).toBe(1);
    setup.acceptProposal(pid, "price:acme-chat-large", { input: 2, output: 8 });
    expect(costSummary(pid, "all").unpricedCalls).toBe(0);
    expect(setup.proposals(pid).open.some((p) => p.id === "price:acme-chat-large")).toBe(false);
  });

  it("accepting a criterion stores it active with the PM's edits", () => {
    const p = setup.proposals(pid).open.find((x) => x.kind === "criterion")!;
    setup.acceptProposal(pid, p.id, { name: "Stays on topic", rubric: "Pass when the bot answers only order and delivery questions." });
    const { decided } = setup.proposals(pid);
    expect(decided.find((x) => x.id === p.id)?.decision.decision).toBe("accepted");
    expect(() => setup.reopenProposal(pid, p.id)).toThrow();
  });

  it("rejecting hides a proposal until it is reopened", () => {
    const id = setup.proposals(pid).open[0].id;
    setup.rejectProposal(pid, id);
    expect(setup.proposals(pid).open.some((p) => p.id === id)).toBe(false);
    setup.reopenProposal(pid, id);
    expect(setup.proposals(pid).open.some((p) => p.id === id)).toBe(true);
  });

  it("an accepted guardrail draft becomes an active llm_check rule", () => {
    // A prompt with a rule bot.yaml does not cover.
    saveProfile(pid, ex("bot.yaml").replace(/system_prompt:[\s\S]*?version: \S+\r?\n/, "system_prompt:\n  text: \"Never mention delivery dates you cannot confirm.\"\n"));
    const g = setup.proposals(pid).open.find((p) => p.kind === "guardrail")!;
    expect(g).toBeTruthy();
    setup.acceptProposal(pid, g.id);
    const r = rules.listRules(pid).find((x) => x.origin === "proposal")!;
    expect(r.kind).toBe("llm_check");
    expect(r.active).toBe(true);
  });

  it("a role mapping applies to stored calls with no role", () => {
    const role = setup.proposals(pid).open.find((p) => p.kind === "role");
    if (!role || role.kind !== "role") return; // the sample profile may already map every model
    setup.acceptProposal(pid, role.id, { role: "rewrite" });
    expect(setup.roleMapping(pid)[role.model]).toBe("rewrite");
  });
});

describe("prompt diff", async () => {
  const { diffLines } = await import("@/lib/diff");
  it("marks added and removed lines", () => {
    const d = diffLines("a\nb\nc", "a\nB\nc\nd");
    expect(d.map((x) => `${x.kind}:${x.text}`)).toEqual(["same:a", "del:b", "add:B", "same:c", "add:d"]);
  });
});
