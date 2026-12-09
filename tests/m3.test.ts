import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m3-"));
process.env.PM_PANEL_DATA_DIR = tmp;

const { createProject } = await import("@/projects/registry");
const { closeAllProjectDbs } = await import("@/db/project-db");
const { importText } = await import("@/ingest");
const { traceIdFor } = await import("@/ingest/store");
const { saveProfile } = await import("@/profile/store");
const { saveReview } = await import("@/review/store");
const { costSummary } = await import("@/analytics/cost");
const m = await import("@/analytics/metrics");
const { dayOf, chartDays, sinceOf } = await import("@/analytics/range");
const { setPrice, removePrice, priceLog } = await import("@/cost/edit");
const { projectDb } = await import("@/db/project-db");
const { prices } = await import("@/db/project-schema");

const ex = (f: string) => fs.readFileSync(path.join(process.cwd(), "examples", f), "utf8");
let pid: string;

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

describe("cost (spec §11)", () => {
  it("matches a hand calculation on the sample set", () => {
    // Priced model: acme-chat-small at $1 in / $4 out per 1M tokens.
    // OTLP 1250+1320+980 in, 64+41+52 out · JSONL 900+960 in, 30+22 out · CSV 850+910 in, 26+31 out
    const input = 1250 + 1320 + 980 + 900 + 960 + 850 + 910; // 7170
    const output = 64 + 41 + 52 + 30 + 22 + 26 + 31; // 266
    const expected = (input * 1 + output * 4) / 1e6; // 0.008234
    const c = costSummary(pid, "all");
    expect(c.total).toBeCloseTo(expected, 10);
    expect(c.real).toBeCloseTo(expected, 10);
    expect(c.tests).toBe(0);
    expect(c.calls).toBe(8);
    expect(c.unpricedCalls).toBe(1); // acme-chat-large has no price
    expect(c.conversations).toBe(5); // csv-2 has no model call
    expect(c.perConversation).toBeCloseTo(expected / 4, 10); // 4 conversations have priced calls
    expect(c.cap).toBe(0.05);
    expect(c.overCap).toEqual([]);
    expect(c.byModel.find((x) => x.model === "acme-chat-large")).toMatchObject({ calls: 1, unpriced: 1, usd: 0, hasPrice: false });
    expect(c.byModel.find((x) => x.model === "acme-chat-small")).toMatchObject({ calls: 7, unpriced: 0, hasPrice: true });
    expect(c.byRole).toEqual([{ role: "chatbot", usd: expect.closeTo(expected, 10), calls: 7 }]);
    expect(c.days.reduce((a, d) => a + Object.values(d.byModel).reduce((x, y) => x + y, 0), 0)).toBeCloseTo(expected, 10);
    expect(c.top[0]).toMatchObject({ traceId: traceIdFor("conv-1001"), cost: expect.closeTo((2570 + 105 * 4) / 1e6, 10) });
  });

  it("re-computes cost when the PM sets a price, logs it, and can undo it", () => {
    setPrice(pid, { model: "acme-chat-large", input: 2, output: 8, effectiveFrom: "2025-01-01" });
    let c = costSummary(pid, "all");
    expect(c.unpricedCalls).toBe(0);
    expect(c.total).toBeCloseTo(0.008234 + (700 * 2 + 28 * 8) / 1e6, 10);
    expect(priceLog(pid)[0]).toMatchObject({ action: "set", model: "acme-chat-large", priced: 8, unpriced: 0 });
    const id = projectDb(pid).select().from(prices).all().find((p) => p.origin === "pm")!.id;
    removePrice(pid, id);
    c = costSummary(pid, "all");
    expect(c.unpricedCalls).toBe(1);
    expect(priceLog(pid)[0].action).toBe("removed");
  });

  it("refuses to remove a bot.yaml price and rejects bad input", () => {
    const id = projectDb(pid).select().from(prices).all()[0].id;
    expect(() => removePrice(pid, id)).toThrow(/bot.yaml/);
    expect(() => setPrice(pid, { model: "x", input: -1, output: 1, effectiveFrom: "2025-01-01" })).toThrow();
    expect(() => setPrice(pid, { model: "x", input: 1, output: 1, effectiveFrom: "01/02/2025" })).toThrow();
  });

  it("counts prompts over the long-prompt price step", () => {
    setPrice(pid, { model: "acme-chat-large", input: 2, output: 8, effectiveFrom: "2025-01-01" });
    projectDb(pid).update(prices).set({ longPromptAbove: 1000, longPromptMultiplier: 2 }).run();
    const c = costSummary(pid, "all");
    expect(c.promptSize.largest).toMatchObject({ tokens: 1320, step: 1000 });
    expect(c.promptSize.over).toBe(2); // 1250 and 1320 (OTLP); every other call is under 1000
  });

  it("ranges count only calls inside them", () => {
    const now = Date.parse("2025-12-12T00:00:00Z");
    expect(costSummary(pid, "7d", now).total).toBeCloseTo(0.008234, 10);
    expect(costSummary(pid, "7d", Date.parse("2026-12-09T00:00:00Z")).total).toBe(0);
  });
});

describe("ranges and days", () => {
  it("buckets by the project's calendar day", () => {
    expect(dayOf("2025-12-09T23:30:00Z", "UTC")).toBe("2025-12-09");
    expect(dayOf("2025-12-09T23:30:00Z", "Africa/Algiers")).toBe("2025-12-10");
    expect(chartDays("all", ["2025-12-11", "2025-12-09"], "UTC")).toEqual(["2025-12-09", "2025-12-10", "2025-12-11"]);
    expect(chartDays("7d", [], "UTC", Date.parse("2026-12-09T10:00:00Z"))).toHaveLength(8);
    expect(sinceOf("all")).toBeNull();
  });
});

describe("metrics", () => {
  it("measures the catalogue on real conversations", () => {
    const r = Object.fromEntries(m.measureMetrics(pid, "all").map((x) => [x.def.id, x]));
    expect(r.reviewed.value).toBe(0);
    expect(r.pass_rate.value).toBeNull();
    expect(r.pass_rate.status).toBeNull();
    expect(r.unpriced_share.value).toBeCloseTo(1 / 8, 10);
    expect(r.cost_per_conversation.value).toBeCloseTo(0.008234 / 4, 10);
    expect(r.cost_per_conversation.target).toBe(0.05); // the profile's cost cap
    expect(r.turns_per_conversation.n).toBe(6);
    expect(r.reviewed.status).toBe("few"); // 6 conversations < MIN_N
  });

  it("follows reviews and the PM's targets", () => {
    saveReview(pid, traceIdFor("conv-1001"), { answers: {}, reasons: {}, note: "", tags: [], manualLabel: "fail" });
    saveReview(pid, traceIdFor("conv-1002"), { answers: {}, reasons: {}, note: "", tags: [], manualLabel: "pass" });
    m.saveMetricSettings(pid, { pass_rate: { enabled: false, target: 0.5 } });
    const pr = m.measureMetrics(pid, "all").find((x) => x.def.id === "pass_rate")!;
    expect(pr.value).toBe(0.5);
    expect(pr.n).toBe(2);
    expect(pr.enabled).toBe(false);
    expect(pr.target).toBe(0.5);
    expect(() => m.saveMetricSettings(pid, { pass_rate: { enabled: true, target: 1.5 } })).toThrow(/100%/);
  });

  it("decides status only with enough data", () => {
    expect(m.statusOf(0.95, 20, 0.9, "min")).toBe("ok");
    expect(m.statusOf(0.85, 20, 0.9, "min")).toBe("watch");
    expect(m.statusOf(0.85, 3, 0.9, "min")).toBe("few");
    expect(m.statusOf(3000, 20, 5000, "max")).toBe("ok");
    expect(m.percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10);
    expect(m.percentile([], 0.95)).toBeNull();
  });
});
