import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-history-"));
process.env.PM_PANEL_DATA_DIR = tmp;

const { createProject } = await import("@/projects/registry");
const { closeAllProjectDbs } = await import("@/db/project-db");
const { saveProfile, activePrompt, promptVersions } = await import("@/profile/store");
const { importHistory, describeReport } = await import("@/profile/history");
const { guardrailVersions, listRules } = await import("@/guardrails/rules");

let pid: string;
const PROMPT_V2 = "You are a helpful support bot. Version two of the instructions, long enough to count.";
const history = {
  prompts: [
    { version: "v1", created_at: "2026-11-01", note: "first", text: "You are a support bot. Version one of the instructions." },
    { version: "v2", created_at: "2026-11-10T09:30:00Z", note: "shorter replies", text: PROMPT_V2 },
  ],
  guardrails: [
    { version: "g-v1", created_at: "2026-11-01", note: "first rules", rules: [{ id: "no-price", kind: "regex", applies_to: "reply", pattern: "\\d+\\s?€" }] },
    { version: "g-v2", created_at: "2026-11-12", rules: [
      { id: "no-price", kind: "regex", applies_to: "reply", pattern: "\\d+\\s?€" },
      { id: "kind", kind: "blocklist", applies_to: "reply", values: ["stupid"] },
    ] },
  ],
};

beforeEach(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  pid = createProject({ name: "Acme", timezone: "UTC" }).id;
});
afterAll(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("version history import", () => {
  it("adds past versions with their own dates, newest first, and makes the newest prompt current in an empty project", () => {
    const r = importHistory(pid, history);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.report.prompts.added).toBe(2);
    expect(r.report.guardrails.added).toBe(2);
    expect(r.report.current).toBe("v2");
    const pv = promptVersions(pid);
    expect(pv.map((v) => v.version)).toEqual(["v2", "v1"]);
    expect(pv[1].createdAt).toBe("2026-11-01T00:00:00.000Z");
    expect(pv[1].note).toBe("first");
    expect(activePrompt(pid)?.version).toBe("v2");
    const gv = guardrailVersions(pid);
    expect(gv.map((v) => v.version)).toEqual(["g-v2", "g-v1"]);
    expect(JSON.parse(gv[0].content)).toHaveLength(2);
    expect(describeReport(r.report)).toContain("Prompts: 2 added");
  });

  it("never changes the current prompt or the active rules", () => {
    saveProfile(pid, `name: Bot\nsystem_prompt:\n  text: "Current prompt, sent today through bot.yaml."\n  version: v9\nguardrails:\n  - { id: x, kind: blocklist, applies_to: reply, values: [bad] }\n`);
    const rulesBefore = listRules(pid).map((r) => r.id);
    const r = importHistory(pid, history);
    expect(r.ok && r.report.current).toBeNull();
    expect(activePrompt(pid)?.version).toBe("v9");
    expect(listRules(pid).map((x) => x.id)).toEqual(rulesBefore);
    expect(guardrailVersions(pid).every((v) => !v.active || !["g-v1", "g-v2"].includes(v.version))).toBe(true);
  });

  it("is idempotent, and gives a version sent earlier through bot.yaml its real date", () => {
    saveProfile(pid, `name: Bot\nsystem_prompt:\n  text: "${PROMPT_V2}"\n  version: v2\n`);
    const r1 = importHistory(pid, history);
    expect(r1.ok && r1.report.prompts).toMatchObject({ added: 1, matched: 1, dated: 1 });
    expect(promptVersions(pid).find((v) => v.version === "v2")?.createdAt).toBe("2026-11-10T09:30:00.000Z");
    expect(activePrompt(pid)?.version).toBe("v2");
    const r2 = importHistory(pid, history);
    expect(r2.ok && r2.report.prompts).toMatchObject({ added: 0, matched: 2, dated: 0 });
    expect(r2.ok && r2.report.guardrails).toMatchObject({ added: 0, matched: 2 });
    expect(promptVersions(pid)).toHaveLength(2);
  });

  it("skips a version whose name exists with other text", () => {
    importHistory(pid, history);
    const r = importHistory(pid, { prompts: [{ version: "v1", created_at: "2026-11-02", text: "Something else entirely." }] });
    expect(r.ok && r.report.prompts.conflicts).toEqual(["v1"]);
    expect(promptVersions(pid).filter((v) => v.version === "v1")).toHaveLength(1);
  });

  it("explains what is wrong in the file", () => {
    const bad = importHistory(pid, { prompts: [{ version: "v1", created_at: "yesterday", text: "" }], guardrails: [{ version: "g", created_at: "2026-11-01", rules: [{ id: "r", kind: "regex", applies_to: "reply", pattern: "(" }] }] });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    const paths = bad.issues.map((i) => i.path);
    expect(paths).toContain("prompts.0.created_at");
    expect(paths).toContain("prompts.0.text");
    expect(paths).toContain("guardrails.0.rules.0.pattern");
    expect(importHistory(pid, {}).ok).toBe(false);
    expect(importHistory(pid, { extra: [] }).ok).toBe(false);
  });
});
