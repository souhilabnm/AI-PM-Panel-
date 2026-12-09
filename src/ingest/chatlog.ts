/**
 * Chat logs: one row per message, as JSONL or CSV (spec §6.2 "simple JSONL" and "CSV conversations").
 *   required: conversation_id, role (user | assistant | system | tool), content, timestamp
 *   optional: model, provider, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, latency_ms, language, outcome
 * Each user message opens a turn; the assistant message that follows is the reply (plus a model call when model or tokens are given).
 */
import crypto from "node:crypto";
import { parseCsv } from "./csv";
import { emptySpan, toInt, toIso, type NormalizedSpan, type NormalizedTrace, type ParseResult } from "./types";

const ALIASES: Record<string, string> = {
  conversation_id: "conversation_id", session_id: "conversation_id", thread_id: "conversation_id", conversation: "conversation_id",
  role: "role", speaker: "role", author: "role",
  content: "content", message: "content", text: "content",
  timestamp: "timestamp", ts: "timestamp", time: "timestamp", created_at: "timestamp", date: "timestamp",
  model: "model", provider: "provider",
  input_tokens: "input_tokens", prompt_tokens: "input_tokens",
  output_tokens: "output_tokens", completion_tokens: "output_tokens",
  cache_read_tokens: "cache_read_tokens", cache_write_tokens: "cache_write_tokens",
  latency_ms: "latency_ms", language: "language", outcome: "outcome",
};
const ROLE: Record<string, "user" | "assistant" | "system" | "tool"> = {
  user: "user", human: "user", customer: "user",
  assistant: "assistant", bot: "assistant", ai: "assistant", chatbot: "assistant",
  system: "system", tool: "tool", function: "tool",
};

type Row = { line: number; data: Record<string, unknown>; raw: unknown };

export function parseChatJsonl(text: string): ParseResult {
  const rows: Row[] = [];
  const errors: ParseResult["errors"] = [];
  text.split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    try {
      const obj = JSON.parse(l);
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("not an object");
      rows.push({ line: i + 1, data: obj, raw: obj });
    } catch {
      errors.push({ line: i + 1, message: "Not a valid JSON object" });
    }
  });
  return fromRows(rows, errors);
}

export function parseChatCsv(text: string): ParseResult {
  const table = parseCsv(text);
  if (table.length === 0) return { traces: [], errors: [{ line: null, message: "The file is empty" }], unmapped: new Map() };
  const header = table[0].cells.map((h) => h.trim().toLowerCase());
  const rows: Row[] = table.slice(1).map((r) => {
    const data: Record<string, unknown> = {};
    header.forEach((h, i) => { if (h) data[h] = r.cells[i] ?? ""; });
    return { line: r.line, data, raw: data };
  });
  return fromRows(rows, []);
}

/** Chat rows built by another reader (e.g. a messages-list JSON file); `line` is where each row came from. */
export function parseChatRows(rows: { line: number; data: Record<string, unknown>; raw: unknown }[], errors: ParseResult["errors"] = []): ParseResult {
  return fromRows(rows, errors);
}

function fromRows(rows: Row[], errors: ParseResult["errors"]): ParseResult {
  const unmapped = new Map<string, number>();
  type Msg = { line: number; conv: string; role: "user" | "assistant" | "system" | "tool"; content: string; at: string; f: Record<string, unknown>; raw: unknown; seq: number };
  const byConv = new Map<string, Msg[]>();
  rows.forEach((r, seq) => {
    const f: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r.data)) {
      const key = ALIASES[k.toLowerCase()];
      if (key) f[key] = v;
      else unmapped.set(k, (unmapped.get(k) ?? 0) + 1);
    }
    const conv = f.conversation_id == null ? "" : String(f.conversation_id).trim();
    const role = ROLE[String(f.role ?? "").trim().toLowerCase()];
    const at = toIso(f.timestamp);
    const missing = [!conv && "conversation_id", !role && "role (user, assistant, system or tool)", f.content == null && "content", !at && "timestamp"].filter(Boolean);
    if (missing.length) {
      errors.push({ line: r.line, message: `Skipped: missing or invalid ${missing.join(", ")}` });
      return;
    }
    const list = byConv.get(conv) ?? [];
    list.push({ line: r.line, conv, role: role!, content: String(f.content), at: at!, f, raw: r.raw, seq });
    byConv.set(conv, list);
  });

  const traces: NormalizedTrace[] = [];
  for (const [conv, msgs] of byConv) {
    msgs.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
    const spans: NormalizedSpan[] = [];
    let turn: NormalizedSpan | null = null;
    let system: string | null = null;
    let lastUserAt: string | null = null;
    const id = (m: Msg, kind: string) => crypto.createHash("sha1").update(`${conv}\u0000${kind}\u0000${m.role}\u0000${m.at}\u0000${m.content}`).digest("hex").slice(0, 16);
    let language: string | null = null;
    let outcome: string | null = null;
    for (const m of msgs) {
      if (m.f.language) language = String(m.f.language);
      if (m.f.outcome) outcome = String(m.f.outcome);
      if (m.role === "system") { system = m.content; continue; }
      if (m.role === "user" || !turn) {
        turn = emptySpan({ externalId: id(m, "turn"), type: "turn", name: "turn", at: m.at, detail: {}, raw: null });
        if (m.role === "user") { turn.detail.input = m.content; lastUserAt = m.at; turn.raw = m.raw; }
        if (system) turn.detail.system = system;
        spans.push(turn);
        if (m.role === "user") continue;
      }
      if (m.role === "tool") {
        spans.push(emptySpan({ externalId: id(m, "tool"), parentExternalId: turn.externalId, type: "tool", name: "tool", at: m.at, detail: { output: m.content }, raw: m.raw }));
        continue;
      }
      // assistant
      const tokens = { input: toInt(m.f.input_tokens), output: toInt(m.f.output_tokens) };
      const latency = toInt(m.f.latency_ms) ?? (lastUserAt ? Math.max(0, Date.parse(m.at) - Date.parse(lastUserAt)) : null);
      if (m.f.model || tokens.input != null || tokens.output != null) {
        spans.push(emptySpan({
          externalId: id(m, "llm"), parentExternalId: turn.externalId, type: "llm", name: "chat", role: "chatbot", at: m.at,
          model: m.f.model ? String(m.f.model) : null, provider: m.f.provider ? String(m.f.provider) : null,
          inputTokens: tokens.input, outputTokens: tokens.output,
          cacheReadTokens: toInt(m.f.cache_read_tokens), cacheWriteTokens: toInt(m.f.cache_write_tokens),
          latencyMs: toInt(m.f.latency_ms), detail: { input: turn.detail.input ?? null, output: m.content, ...(system ? { system } : {}) }, raw: m.raw,
        }));
      }
      spans.push(emptySpan({ externalId: id(m, "reply"), parentExternalId: turn.externalId, type: "reply", name: "reply", at: m.at, latencyMs: latency, detail: { output: m.content }, raw: m.raw }));
      turn.detail.output = m.content;
    }
    if (!spans.length) continue;
    traces.push({ externalId: conv, language, outcome, startedAt: msgs[0].at, endedAt: msgs[msgs.length - 1].at, spans });
  }
  return { traces, errors, unmapped };
}
