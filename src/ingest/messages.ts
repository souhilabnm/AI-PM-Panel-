/**
 * Messages-list JSON: one conversation per object, the way most SDKs keep chat state.
 *   { "id": "...", "messages": [ { "role": "user", "content": "..." }, ... ] }
 * Also read: the list under `state.messages` or `conversation.messages`, a request / response pair
 * ({ "request": { "messages" }, "response": { "messages" } }, as logged by many API wrappers and course datasets),
 * a JSON array of such objects, and
 * content given as parts (text, tool-call, tool-result, as in the OpenAI, Anthropic and Vercel AI SDK formats).
 * Optional, at the top level or under `state`: language, model / modelId, outcome, timestamp / created_at,
 * and a final reply the list does not hold (reply, answer, output, response or terminal.text).
 * Messages carry no time of their own, so they are spaced one millisecond apart from the conversation's time
 * (its timestamp, else the file's date), which keeps a re-import of the same file from adding duplicates.
 */
import { parseChatRows } from "./chatlog";
import type { ParseResult } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** The object that holds the messages list, if this record has one. */
function holder(rec: unknown): Obj | null {
  if (!isObj(rec)) return null;
  if (Array.isArray(rec.messages)) return rec;
  for (const k of ["state", "conversation", "chat", "session"]) {
    const inner = rec[k];
    if (isObj(inner) && Array.isArray(inner.messages)) return inner;
  }
  return requestResponse(rec);
}

const msgs = (v: unknown): unknown[] | null => (isObj(v) && Array.isArray(v.messages) ? v.messages : null);
const hasRole = (list: unknown[], role: string) => list.some((x) => isObj(x) && x.role === role);

/**
 * { request: { messages }, response: { messages } }: the response often repeats the whole conversation (system, user,
 * assistant); when it holds only the new reply, the request's messages come first.
 */
function requestResponse(rec: Obj): Obj | null {
  const req = msgs(rec.request), res = msgs(rec.response);
  if (!req && !res) return null;
  const messages = res && hasRole(res, "user") ? res : [...(req ?? []), ...(res ?? [])];
  return { ...(isObj(rec.response) ? rec.response : {}), messages };
}

/** True when the parsed file is one messages-list object or an array of them. */
export function isMessagesJson(parsed: unknown): boolean {
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  const h = holder(first);
  return !!h && (h.messages as unknown[]).some((m) => isObj(m) && typeof m.role === "string");
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const json = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

type Piece = { role: string; content: string };

/** One message can become several rows: its text, then each tool call and tool result in it. */
function pieces(m: Obj): Piece[] {
  const role = String(m.role);
  if (typeof m.content === "string") return [{ role, content: m.content }];
  const out: Piece[] = [];
  const texts: string[] = [];
  for (const p of Array.isArray(m.content) ? m.content : []) {
    if (!isObj(p)) continue;
    const type = String(p.type ?? "");
    if (type === "text" && typeof p.text === "string") texts.push(p.text);
    else if (type === "tool-call" || type === "tool_use" || type === "function_call")
      out.push({ role: "tool", content: `Call ${p.toolName ?? p.name ?? "tool"}(${json(p.input ?? p.args ?? p.arguments ?? {})})` });
    else if (type === "tool-result" || type === "tool_result") {
      const o = isObj(p.output) && "value" in p.output ? p.output.value : p.output ?? p.content ?? p.result;
      out.push({ role: "tool", content: `${p.toolName ?? "Tool"} result: ${json(o)}` });
    }
  }
  // OpenAI style: tool calls next to the content, not inside it.
  for (const c of Array.isArray(m.tool_calls) ? m.tool_calls : []) {
    if (isObj(c) && isObj(c.function)) out.push({ role: "tool", content: `Call ${c.function.name}(${json(c.function.arguments ?? {})})` });
  }
  // A turn with no text that asks the user through a tool (a question with buttons, a message to show):
  // what the user saw is that tool's text, so it stands as the reply.
  if (!texts.length && role === "assistant") {
    for (const p of Array.isArray(m.content) ? m.content : []) {
      const input = isObj(p) && isObj(p.input) ? p.input : null;
      const said = input && (str(input.question) ?? str(input.message) ?? str(input.text) ?? str(input.reply));
      if (!said) continue;
      const options = Array.isArray(input.answers ?? input.options ?? input.buttons) ? (input.answers ?? input.options ?? input.buttons) as unknown[] : [];
      const labels = options.map((o) => (isObj(o) ? str(o.label) ?? str(o.text) ?? str(o.title) : str(o))).filter(Boolean);
      texts.push(labels.length ? `${said}\n${labels.map((l) => `[${l}]`).join(" ")}` : said);
    }
  }
  if (texts.length) out.unshift({ role: role === "tool" ? "tool" : role, content: texts.join("\n") });
  return out;
}

/** A text value, or the name inside an object ({ model: "…" }, { id: "…" }); null otherwise. */
function name(v: unknown): string | null {
  if (typeof v === "string") return str(v);
  if (typeof v === "number") return String(v);
  if (isObj(v)) return str(v.model) ?? str(v.id) ?? str(v.name) ?? str(v.type);
  return null;
}

function finalReply(rec: Obj, h: Obj): string | null {
  for (const o of [h, rec]) {
    for (const k of ["reply", "answer", "output", "response", "final"]) if (str(o[k])) return o[k] as string;
    if (isObj(o.terminal) && str(o.terminal.text)) return o.terminal.text as string;
  }
  return null;
}

function pick(rec: Obj, h: Obj, keys: string[]): unknown {
  for (const o of [h, rec]) for (const k of keys) if (o[k] != null && o[k] !== "") return o[k];
  return null;
}

export function parseMessagesJson(text: string, fileName: string, fileTime: Date): ParseResult {
  const parsed = JSON.parse(text.trim());
  const records = Array.isArray(parsed) ? parsed : [parsed];
  const rows: Parameters<typeof parseChatRows>[0] = [];
  const errors: ParseResult["errors"] = [];
  records.forEach((rec, i) => {
    const h = holder(rec);
    if (!h) { errors.push({ line: i + 1, message: "Skipped: no messages list in this record" }); return; }
    const r = rec as Obj;
    const id = str(pick(r, h, ["id", "conversation_id", "session_id", "thread_id"])) ?? `${fileName.replace(/\.[^.]+$/, "")}${records.length > 1 ? `-${i + 1}` : ""}`;
    const given = Date.parse(String(pick(r, h, ["timestamp", "created_at", "createdAt", "started_at", "date"]) ?? ""));
    const base = Number.isNaN(given) ? fileTime.getTime() : given;
    const extra = {
      language: name(pick(r, h, ["language", "lang"])),
      model: name(pick(r, h, ["model", "model_id"])) ?? name(pick(r, h, ["modelId"])),
      outcome: name(pick(r, h, ["outcome"])) ?? (isObj(h.terminal) ? name(h.terminal.type) : null),
    };
    const list = (h.messages as unknown[]).filter(isObj).flatMap(pieces);
    const reply = finalReply(r, h);
    if (reply && list[list.length - 1]?.role !== "assistant") list.push({ role: "assistant", content: reply });
    list.forEach((p, n) => {
      const data: Obj = { conversation_id: id, role: p.role, content: p.content, timestamp: new Date(base + n).toISOString() };
      for (const [k, v] of Object.entries(extra)) if (v != null && (k !== "model" || p.role === "assistant")) data[k] = v;
      rows.push({ line: i + 1, data, raw: p });
    });
  });
  return parseChatRows(rows, errors);
}
