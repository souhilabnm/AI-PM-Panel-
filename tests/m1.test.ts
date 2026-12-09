import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m1-"));
process.env.PM_PANEL_DATA_DIR = tmp;

const { createProject } = await import("@/projects/registry");
const { closeAllProjectDbs, projectDb } = await import("@/db/project-db");
const { spans, traces, imports } = await import("@/db/project-schema");
const { importText, importLiveOtlp, detectFormat, ImportError } = await import("@/ingest");
const { parseProfile } = await import("@/profile/schema");
const { saveProfile, activeProfile, activePrompt } = await import("@/profile/store");
const { costOf } = await import("@/cost/price");
const { parseCsv } = await import("@/ingest/csv");

const ex = (f: string) => fs.readFileSync(path.join(process.cwd(), "examples", f), "utf8");
let pid: string;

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

describe("bot profile", () => {
  it("accepts the example profile", () => {
    const r = parseProfile(ex("bot.yaml"));
    expect(r.ok).toBe(true);
  });

  it("points errors at their line", () => {
    const r = parseProfile("name: Bot\ntimezone: Mars/Base\nprices:\n  - model: m\n    input: -1\n    output: 2\n    effective_from: 2026-01-01\nextra_key: 1\n");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const byPath = Object.fromEntries(r.issues.map((i) => [i.path, i]));
    expect(byPath.timezone.line).toBe(2);
    expect(byPath["prices.0.input"].line).toBe(5);
    expect(r.issues.some((i) => i.message.includes("extra_key"))).toBe(true);
  });

  it("reports YAML syntax errors", () => {
    const r = parseProfile("name: [unclosed\n");
    expect(r.ok).toBe(false);
  });

  it("saves prices, guardrails, prompt file, and warns about unpriced models", () => {
    const r = saveProfile(pid, ex("bot.yaml"), { name: "system.md", text: ex("prompts/system.md") });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.version).toBe("profile-v1");
    expect(r.warnings.some((w) => w.includes("acme/acme-chat-large"))).toBe(true);
    expect(activeProfile(pid)?.profile.name).toBe("Example Support Bot");
    expect(activePrompt(pid)?.text).toContain("Acme support assistant");
    const second = saveProfile(pid, ex("bot.yaml"));
    expect(second.ok && second.version).toBe("profile-v2");
    expect(second.ok && second.warnings.some((w) => w.includes("prompts/system.md"))).toBe(true);
  });
});

describe("cost", () => {
  const price = { id: 1, model: "acme/m", input: 1, output: 4, cacheRead: 0.1, cacheWrite: null, longPromptAbove: 1000, longPromptMultiplier: 2, effectiveFrom: "2026-01-01", origin: "profile" as const, createdAt: "" };
  it("prices tokens, cache reads and the long-prompt step", () => {
    expect(costOf({ model: "m", at: "2026-02-01T00:00:00Z", inputTokens: 500, outputTokens: 100 }, [price])).toBeCloseTo((500 + 400) / 1e6);
    expect(costOf({ model: "m", at: "2026-02-01T00:00:00Z", inputTokens: 500, outputTokens: 0, cacheReadTokens: 400 }, [price])).toBeCloseTo((100 + 40) / 1e6);
    expect(costOf({ model: "m", at: "2026-02-01T00:00:00Z", inputTokens: 2000, outputTokens: 0 }, [price])).toBeCloseTo((2000 * 2) / 1e6);
  });
  it("never estimates", () => {
    expect(costOf({ model: "m", at: "2026-02-01T00:00:00Z", inputTokens: null, outputTokens: 10 }, [price])).toBeNull();
    expect(costOf({ model: "m", at: "2025-12-31T00:00:00Z", inputTokens: 10, outputTokens: 10 }, [price])).toBeNull(); // before the price applies
    expect(costOf({ model: "other", at: "2026-02-01T00:00:00Z", inputTokens: 10, outputTokens: 10 }, [price])).toBeNull();
  });
});

describe("format detection", () => {
  it("detects the three formats", () => {
    expect(detectFormat("x.json", ex("traces/sample.otlp.json"))).toBe("otlp");
    expect(detectFormat("x.jsonl", ex("traces/sample-chat.jsonl"))).toBe("chat-jsonl");
    expect(detectFormat("x.csv", ex("traces/sample-chat.csv"))).toBe("chat-csv");
  });
  it("refuses garbage and Phoenix span exports with a clear message", () => {
    expect(() => detectFormat("x.txt", "hello")).toThrow(ImportError);
    expect(() => detectFormat("x.jsonl", '{"context":{"trace_id":"1"},"span_kind":"LLM"}')).toThrow(/Phoenix/);
  });
  it("reads quoted CSV fields", () => {
    expect(parseCsv('a,b\n"x, ""y""",2\n')[1].cells).toEqual(['x, "y"', "2"]);
  });
});

describe("OTLP / OpenInference import", () => {
  it("groups turns into conversations by session id and reports what it found", () => {
    saveProfile(pid, ex("bot.yaml"));
    const { report } = importText(pid, "sample.otlp.json", ex("traces/sample.otlp.json"));
    expect(report.conversations).toEqual({ inFile: 2, added: 2, extended: 0, duplicates: 0 });
    expect(report.turns).toBe(3);
    expect(report.modelCalls).toBe(3);
    expect(report.models).toEqual([{ model: "acme-chat-small", calls: 3, priced: true }]);
    expect(report.missing).toEqual([]); // roles come from bot.yaml models[]
    expect(report.notFound.map((m) => m.field)).toEqual(["tool calls", "guardrail events"]);
    expect(report.unmappedAttributes).toEqual([{ key: "deployment.region", count: 3 }]);

    const db = projectDb(pid);
    const conv = db.select().from(traces).all();
    expect(conv.map((t) => t.externalId).sort()).toEqual(["conv-1001", "conv-1002"]);
    expect(conv.find((t) => t.externalId === "conv-1002")?.outcome).toBe("handed_off");
    const llm = db.select().from(spans).all().filter((s) => s.type === "llm");
    expect(llm.every((s) => s.role === "chatbot")).toBe(true);
    expect(llm.find((s) => s.inputTokens === 1250)?.costUsd).toBeCloseTo((1250 * 1 + 64 * 4) / 1e6);
    const d = llm[0].detail as Record<string, unknown>;
    expect(String(d.system)).toContain("Acme support assistant");
  });

  it("re-importing the same file adds nothing", () => {
    importText(pid, "a.json", ex("traces/sample.otlp.json"));
    const { report } = importText(pid, "a.json", ex("traces/sample.otlp.json"));
    expect(report.conversations).toMatchObject({ added: 0, extended: 0, duplicates: 2 });
    expect(report.spans.added).toBe(0);
    expect(projectDb(pid).select().from(imports).all()).toHaveLength(2);
  });

  it("without a profile, model calls are unpriced and roles are reported missing", () => {
    const { report } = importText(pid, "a.json", ex("traces/sample.otlp.json"));
    expect(report.models[0].priced).toBe(false);
    expect(report.missing.map((m) => m.field).sort()).toEqual(["price", "role"]);
    expect(projectDb(pid).select().from(spans).all().filter((s) => s.type === "llm").every((s) => s.costUsd == null)).toBe(true);
  });

  it("live requests extend a conversation turn by turn", () => {
    const req = JSON.parse(ex("traces/sample.otlp.json"));
    const all = req.resourceSpans[0].scopeSpans[0].spans as { traceId: string }[];
    const traceIds = [...new Set(all.map((s) => s.traceId))];
    const part = (tid: string) => ({ resourceSpans: [{ resource: {}, scopeSpans: [{ spans: all.filter((s) => s.traceId === tid) }] }] });
    expect(importLiveOtlp(pid, part(traceIds[0])).report.conversations.added).toBe(1);
    expect(importLiveOtlp(pid, part(traceIds[1])).report.conversations.extended).toBe(1);
    expect(projectDb(pid).select().from(traces).all()).toHaveLength(1);
  });
});

describe("chat log import", () => {
  it("imports JSONL with turns, replies and model calls", () => {
    saveProfile(pid, ex("bot.yaml"));
    const { report } = importText(pid, "sample-chat.jsonl", ex("traces/sample-chat.jsonl"));
    expect(report.conversations.added).toBe(2);
    expect(report.turns).toBe(3);
    expect(report.modelCalls).toBe(3);
    expect(report.models).toEqual([
      { model: "acme-chat-small", calls: 2, priced: true },
      { model: "acme-chat-large", calls: 1, priced: false },
    ]);
    expect(report.missing.find((m) => m.field === "price")).toMatchObject({ affected: 1, of: 3 });
    expect(report.unmappedAttributes).toEqual([{ key: "channel", count: 2 }]);
    const t = projectDb(pid).select().from(traces).all().find((x) => x.externalId === "chat-501");
    expect(t).toMatchObject({ outcome: "resolved", language: "en" });
  });

  it("imports CSV, flags the bad row with its line, and counts calls without tokens", () => {
    const { report } = importText(pid, "sample-chat.csv", ex("traces/sample-chat.csv"));
    expect(report.conversations.added).toBe(2);
    expect(report.errors).toEqual([{ line: 8, message: "Skipped: missing or invalid timestamp" }]);
    expect(report.modelCalls).toBe(2);
    const turn = projectDb(pid).select().from(spans).all().find((s) => s.type === "turn" && (s.detail as { input?: string }).input === "Yes, it's 7310.");
    expect((turn?.detail as { output?: string }).output).toContain('"usually within the hour"');
  });
});
