import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { listFolder, listZip, skipReason } from "@/connect/source";
import { redact, scan, readLiteral } from "@/connect/scan";
import { draftProfile } from "@/connect/draft";
import { parseProfile } from "@/profile/schema";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-panel-m9-"));
const agent = path.join(tmp, "sample-grader");
fs.cpSync(path.join(process.cwd(), "examples", "sample-grader"), agent, { recursive: true });
// Things a real agent folder holds that the scan must never read.
const FAKE_KEY = "sk-proj-" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4";
fs.writeFileSync(path.join(agent, ".env"), `OPENAI_API_KEY=${FAKE_KEY}\n`);
fs.writeFileSync(path.join(agent, "students.db"), "SQLite format 3\u0000 secret rows");
fs.mkdirSync(path.join(agent, "node_modules", "x"), { recursive: true });
fs.writeFileSync(path.join(agent, "node_modules", "x", "index.js"), "const SYSTEM_PROMPT = 'not this one, it is a dependency of the agent and must be skipped entirely'");
fs.mkdirSync(path.join(agent, "logs"));
fs.writeFileSync(path.join(agent, "logs", "chat_log.jsonl"), '{"conversation_id":"c1","role":"user","content":"hi"}\n');
fs.writeFileSync(path.join(agent, "config.py"), `API_KEY = "${FAKE_KEY}"\n`);

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("M9 never-read rules", () => {
  it("skips secrets, databases, dependencies and big files by name, before reading", () => {
    expect(skipReason(".env", 10)).toBe("secret");
    expect(skipReason(".env.production", 10)).toBe("secret");
    expect(skipReason("keys/server.pem", 10)).toBe("secret");
    expect(skipReason("tokens.json", 10)).toBe("secret");
    expect(skipReason("tokenizer.py", 10)).toBeNull();
    expect(skipReason("data/app.sqlite", 10)).toBe("database");
    expect(skipReason("dump.sql", 10)).toBe("database");
    expect(skipReason("node_modules/a/b.js", 10)).toBe("dependencies or build output");
    expect(skipReason("src/big.py", 5 * 1024 * 1024)).toBe("too large");
    expect(skipReason("src/app.py", 10)).toBeNull();
  });

  it("redacts keys inside files it reads", () => {
    expect(redact(`key = "${FAKE_KEY}"`)).not.toContain(FAKE_KEY);
    expect(redact(`api_key: "abcdefgh12345678"`)).toContain("[redacted]");
  });

  it("reads Python and JS string literals", () => {
    expect(readLiteral(`x = """multi\nline"""`, 4)).toBe("multi\nline");
    expect(readLiteral(`("You are " "kind")`, 1)).toBe("You are kind");
    expect(readLiteral("`a ${b}`", 0)).toBe("a ${b}");
  });
});

describe("M9 scan of the sample grader", () => {
  const listing = listFolder(agent);
  const r = scan(listing);

  it("lists what it skipped and why", () => {
    const reasons = Object.fromEntries(r.skipped.map((s) => [s.path, s.reason]));
    expect(reasons[".env"]).toBe("secret");
    expect(reasons["students.db"]).toBe("database");
    expect(reasons["node_modules/"]).toBe("dependencies or build output");
    expect(JSON.stringify(r)).not.toContain(FAKE_KEY);
    expect(JSON.stringify(r)).not.toContain("secret rows");
  });

  it("finds the prompt, model, provider, guardrails, endpoint and type", () => {
    expect(r.prompts[0].file).toBe("prompts/grading_system.md");
    expect(r.prompts.some((p) => p.text.includes("not this one"))).toBe(false);
    expect(r.models.map((m) => m.id)).toContain("gpt-4o-mini");
    expect(r.providers.map((p) => p.text)).toContain("OpenAI");
    expect(r.guardrails.some((g) => g.text.startsWith("Never invent facts"))).toBe(true);
    expect(r.guardrails.some((g) => g.text === "Has a block list")).toBe(true);
    expect(r.endpoints[0]).toMatchObject({ method: "POST", route: "/api/grade", url: "http://localhost:8010/api/grade" });
    expect(r.agentType).toBe("grader");
    expect(r.tracing).toEqual([]);
  });

  it("lists trace files without reading them", () => {
    expect(r.traceFiles.map((t) => t.file)).toEqual(["logs/chat_log.jsonl"]);
  });

  it("drafts an agent.yaml the panel accepts", () => {
    const d = draftProfile(r);
    const parsed = parseProfile(d.yaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.profile.agent_type).toBe("grader");
    expect(parsed.profile.models?.[0].id).toBe("gpt-4o-mini");
    expect(parsed.profile.endpoint?.url).toBe("http://localhost:8010/api/grade");
    expect(parsed.profile.guardrails?.length).toBeGreaterThanOrEqual(3);
    expect(d.prompt).toContain("grading assistant");
  });
});

/** Minimal zip writer for the test (deflate), one folder at the top like a "Compress folder" zip. */
function zipOf(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = zlib.deflateRawSync(raw), n = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, data); centrals.push(ch, n);
    off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

describe("M9 zip", () => {
  it("reads a zip in memory with the same rules", () => {
    const zip = zipOf({
      "grader/prompts/grading_system.md": fs.readFileSync(path.join(agent, "prompts", "grading_system.md"), "utf8"),
      "grader/app.py": fs.readFileSync(path.join(agent, "app.py"), "utf8"),
      "grader/.env": `OPENAI_API_KEY=${FAKE_KEY}`,
    });
    const l = listZip(zip, "grader.zip");
    expect(l.entries.map((e) => e.path).sort()).toEqual(["app.py", "prompts/grading_system.md"]);
    expect(l.skipped).toEqual([{ path: ".env", reason: "secret" }]);
    const r = scan(l);
    expect(r.prompts[0].file).toBe("prompts/grading_system.md");
    expect(r.name).toBe("grader");
  });
});
