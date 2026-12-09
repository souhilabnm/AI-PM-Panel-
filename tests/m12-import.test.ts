import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m12-"));
process.env.PM_PANEL_DATA_DIR = path.join(tmp, "data");

const { createProject } = await import("@/projects/registry");
const { closeAllProjectDbs, projectRaw } = await import("@/db/project-db");
const { importText, detectFormat } = await import("@/ingest");
const { skipReason, listFolder } = await import("@/connect/source");
const { scan } = await import("@/connect/scan");

let pid: string;
beforeEach(() => {
  closeAllProjectDbs();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(process.env.PM_PANEL_DATA_DIR!, { recursive: true });
  pid = createProject({ name: "Support", description: "", timezone: "UTC" }).id;
});
afterAll(() => { closeAllProjectDbs(); fs.rmSync(tmp, { recursive: true, force: true }); });

// The shape an AI SDK agent keeps: tool calls as content parts, the final reply outside the list.
const run = JSON.stringify({
  state: {
    id: "run-1-case-1",
    language: "en",
    messages: [
      { role: "user", content: "Where is my order? Ref A-12" },
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "t1", toolName: "lookup_order", input: { ref: "A-12" } }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "t1", toolName: "lookup_order", output: { type: "json", value: { found: true } } }] },
    ],
    terminal: { type: "resolved", text: "Your order ships tomorrow." },
    model: null,
  },
  expected: "resolved",
});

describe("messages-list JSON", () => {
  it("is detected and read as one conversation with its tool steps and final reply", () => {
    expect(detectFormat("case-1.json", run)).toBe("messages-json");
    const { report } = importText(pid, "case-1.json", run, undefined, new Date("2026-11-19T10:00:00Z"));
    expect(report.errorCount).toBe(0);
    expect(report.conversations.added).toBe(1);
    const db = projectRaw(pid);
    const trace = db.prepare("select external_id, language, outcome from traces").get() as Record<string, string>;
    expect(trace).toMatchObject({ external_id: "run-1-case-1", language: "en", outcome: "resolved" });
    const types = (db.prepare("select type from spans order by at, rowid").all() as { type: string }[]).map((r) => r.type);
    expect(types.filter((t) => t === "tool")).toHaveLength(2);
    expect(types).toContain("reply");
  });

  // A request / response pair (course datasets, API wrappers): the response repeats the whole conversation.
  const pair = (response: unknown[]) => JSON.stringify({
    request: { messages: [{ role: "user", content: "need easy dairy free curry recipes" }] },
    response: { messages: response },
    id: "SYN001",
    open_coding: "",
  }, null, 2);

  it("reads a request / response pair, with the system prompt kept apart", () => {
    const text = pair([
      { role: "system", content: "You are a helpful recipe assistant." },
      { role: "user", content: "need easy dairy free curry recipes" },
      { role: "assistant", content: "Here is a dairy-free chicken curry…" },
    ]);
    expect(detectFormat("trace_2024-01-15_120012.json", text)).toBe("messages-json");
    const { report } = importText(pid, "trace_2024-01-15_120012.json", text);
    expect(report.errorCount).toBe(0);
    expect(report.conversations.added).toBe(1);
    expect(report.turns).toBe(1);
    const db = projectRaw(pid);
    expect((db.prepare("select external_id from traces").get() as { external_id: string }).external_id).toBe("SYN001");
    const reply = db.prepare("select detail from spans where type = 'reply'").get() as { detail: string };
    expect(reply.detail).toContain("dairy-free chicken curry");
  });

  it("puts the request first when the response holds only the reply", () => {
    const { report } = importText(pid, "t.json", pair([{ role: "assistant", content: "Try a chickpea curry." }]));
    expect(report.errorCount).toBe(0);
    expect(report.turns).toBe(1);
    const turn = projectRaw(pid).prepare("select detail from spans where type = 'turn'").get() as { detail: string };
    expect(turn.detail).toContain("dairy free curry");
  });

  it("says what it looked for when a JSON file has no conversation it can read", () => {
    expect(() => detectFormat("other.json", JSON.stringify({ items: [{ q: "a", a: "b" }] }, null, 2))).toThrow(/no conversation the panel can read/);
    // A one-line JSONL file still reads as a chat log.
    expect(detectFormat("one.jsonl", JSON.stringify({ conversation_id: "c", role: "user", content: "hi", timestamp: "2026-01-01T00:00:00Z" }))).toBe("chat-jsonl");
  });

  it("adds nothing when the same file is imported again", () => {
    const at = new Date("2026-11-19T10:00:00Z");
    importText(pid, "case-1.json", run, undefined, at);
    const { report } = importText(pid, "case-1.json", run, undefined, at);
    expect(report.conversations.added).toBe(0);
    expect(report.spans.added).toBe(0);
  });

  it("shows a question asked through a tool as the reply, and reads a model given as an object", () => {
    const text = JSON.stringify({ state: {
      id: "btn-1", model: { provider: "google", model: "gemini-x" },
      messages: [
        { role: "user", content: "My fridge is broken" },
        { role: "assistant", content: [{ type: "tool-call", toolName: "show_buttons", input: { question: "Which model?", answers: ["T36", "NT52"] } }] },
        { role: "tool", content: [{ type: "tool-result", toolName: "show_buttons", output: { shown: true } }] },
      ],
    } });
    importText(pid, "btn.json", text);
    const db = projectRaw(pid);
    const reply = db.prepare("select detail from spans where type = 'reply'").get() as { detail: string };
    expect(reply.detail).toContain("Which model?");
    expect(reply.detail).toContain("[NT52]");
    expect((db.prepare("select model from spans where type = 'llm'").get() as { model: string }).model).toBe("gemini-x");
  });

  it("reads OpenAI-style string content and an array of conversations", () => {
    const text = JSON.stringify([
      { id: "a", messages: [{ role: "system", content: "Be brief." }, { role: "user", content: "Hi" }, { role: "assistant", content: "Hello!" }] },
      { id: "b", messages: [{ role: "user", content: "Bye" }, { role: "assistant", content: "Goodbye!" }] },
    ]);
    const { report } = importText(pid, "chats.json", text);
    expect(report.conversations.added).toBe(2);
    expect(report.errorCount).toBe(0);
  });
});

describe("connect scan", () => {
  it("never offers build output as traces", () => {
    expect(skipReason(".next-prod/server/app/api/chat/route.js.nft.json", 10)).toBe("dependencies or build output");
    expect(skipReason(".next-3001/trace", 10)).toBe("dependencies or build output");
    expect(skipReason("app/chat/page.js.map", 10)).toBe("dependencies or build output");
    expect(skipReason("data/manual-runs/run-1/case-1.json", 10)).toBeNull();

    const root = path.join(tmp, "agent");
    fs.mkdirSync(path.join(root, ".next-prod", "server"), { recursive: true });
    fs.mkdirSync(path.join(root, "data", "runs"), { recursive: true });
    fs.writeFileSync(path.join(root, ".next-prod", "server", "chat.js.nft.json"), "{}");
    fs.writeFileSync(path.join(root, "data", "runs", "case-1.json"), run);
    expect(scan(listFolder(root)).traceFiles.map((t) => t.file)).toEqual(["data/runs/case-1.json"]);
  });

  it("finds Next.js routes inside route groups, slots and dynamic folders", () => {
    const root = path.join(tmp, "next-agent");
    const put = (rel: string, body: string) => {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), body);
    };
    put("src/app/(customer)/api/chat/route.ts", 'export const runtime = "nodejs";\n\nexport async function POST(req: Request) {\n  return Response.json({});\n}\n');
    put("app/@admin/(tools)/api/runs/[id]/route.ts", "export const POST = async () => new Response();\n");
    put("src/app/(customer)/api/health/route.ts", "export async function GET() { return new Response('ok'); }\n");
    const found = scan(listFolder(root)).endpoints;
    expect(found[0]).toMatchObject({ method: "POST", route: "/api/chat", file: "src/app/(customer)/api/chat/route.ts", line: 3, url: "http://localhost:3000/api/chat" });
    expect(found.map((e) => e.route)).toContain("/api/runs/:id");
    expect(found.map((e) => e.route)).not.toContain("/api/health");
  });
});
