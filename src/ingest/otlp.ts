/**
 * OpenTelemetry traces in OTLP/JSON (ExportTraceServiceRequest), one request, an array, or JSONL of requests
 * (the OpenTelemetry file exporter). Attributes are read with the OpenInference conventions (Phoenix) first,
 * then the OpenTelemetry GenAI conventions. Spans are grouped into conversations by session id; without one,
 * each OpenTelemetry trace is a conversation.
 */
import { emptySpan, roleForModel, toInt, toIso, type MappingOptions, type NormalizedSpan, type NormalizedTrace, type ParseResult, type SpanType } from "./types";

type AnyValue = { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean; bytesValue?: string; arrayValue?: { values?: AnyValue[] }; kvlistValue?: { values?: KeyValue[] } };
type KeyValue = { key: string; value?: AnyValue };
type OtlpSpan = { traceId?: string; spanId?: string; parentSpanId?: string; name?: string; startTimeUnixNano?: string | number; endTimeUnixNano?: string | number; attributes?: KeyValue[]; status?: { code?: number | string; message?: string } };
type OtlpRequest = { resourceSpans?: { resource?: { attributes?: KeyValue[] }; scopeSpans?: { spans?: OtlpSpan[] }[]; instrumentationLibrarySpans?: { spans?: OtlpSpan[] }[] }[] };

const MAPPED_PREFIXES = [
  "openinference.span.kind", "llm.model_name", "llm.provider", "llm.system", "llm.token_count.", "llm.input_messages.", "llm.output_messages.",
  "llm.invocation_parameters", "llm.prompt_template.", "input.value", "input.mime_type", "output.value", "output.mime_type",
  "retrieval.documents.", "reranker.", "tool.", "tool_call.", "session.id", "user.id", "metadata", "tag.tags", "language", "outcome",
  "gen_ai.",
];

export function isOtlp(v: unknown): boolean {
  const first = Array.isArray(v) ? v[0] : v;
  return !!first && typeof first === "object" && "resourceSpans" in (first as object);
}

export function parseOtlpText(text: string, opts: MappingOptions = {}): ParseResult {
  const errors: ParseResult["errors"] = [];
  const requests: OtlpRequest[] = [];
  const trimmed = text.trim();
  try {
    const whole = JSON.parse(trimmed);
    requests.push(...(Array.isArray(whole) ? whole : [whole]));
  } catch {
    trimmed.split(/\r?\n/).forEach((l, i) => {
      if (!l.trim()) return;
      try { requests.push(JSON.parse(l)); } catch { errors.push({ line: i + 1, message: "Not a valid JSON line" }); }
    });
  }
  const result = parseOtlpRequests(requests, opts);
  result.errors.unshift(...errors);
  return result;
}

export function parseOtlpRequests(requests: OtlpRequest[], opts: MappingOptions = {}): ParseResult {
  const errors: ParseResult["errors"] = [];
  const unmapped = new Map<string, number>();
  type Flat = { span: OtlpSpan; attrs: Record<string, unknown>; resource: Record<string, unknown> };
  const flat: Flat[] = [];
  requests.forEach((req, i) => {
    if (!req || !Array.isArray(req.resourceSpans)) { errors.push({ line: null, message: `Request ${i + 1} has no resourceSpans` }); return; }
    for (const rs of req.resourceSpans) {
      const resource = attrsToObject(rs.resource?.attributes);
      for (const ss of [...(rs.scopeSpans ?? []), ...(rs.instrumentationLibrarySpans ?? [])])
        for (const span of ss.spans ?? []) flat.push({ span, attrs: attrsToObject(span.attributes), resource });
    }
  });

  // Conversation id per OpenTelemetry trace: the first session id found on any of its spans.
  const convOfTrace = new Map<string, string>();
  for (const f of flat) {
    const tid = f.span.traceId ?? "";
    if (convOfTrace.has(tid)) continue;
    const sid = (opts.conversationIdKey && (f.attrs[opts.conversationIdKey] ?? f.resource[opts.conversationIdKey]))
      ?? f.attrs["session.id"] ?? f.attrs["gen_ai.conversation.id"] ?? f.resource["session.id"];
    if (sid != null && sid !== "") convOfTrace.set(tid, String(sid));
  }

  const groups = new Map<string, { spans: NormalizedSpan[]; ends: string[]; language: string | null; outcome: string | null }>();
  for (const { span, attrs } of flat) {
    if (!span.traceId || !span.spanId) { errors.push({ line: null, message: `Span "${span.name ?? "?"}" has no traceId or spanId — skipped` }); continue; }
    const at = toIso(span.startTimeUnixNano);
    if (!at) { errors.push({ line: null, message: `Span "${span.name ?? span.spanId}" has no start time — skipped` }); continue; }
    for (const k of Object.keys(attrs)) if (!MAPPED_PREFIXES.some((p) => k === p || k.startsWith(p))) unmapped.set(k, (unmapped.get(k) ?? 0) + 1);

    const isRoot = !span.parentSpanId;
    const model = str(attrs["llm.model_name"] ?? attrs["gen_ai.response.model"] ?? attrs["gen_ai.request.model"]);
    const name = span.name ?? "span";
    const startNs = Number(span.startTimeUnixNano), endNs = Number(span.endTimeUnixNano);
    const latency = Number.isFinite(startNs) && Number.isFinite(endNs) && endNs >= startNs ? Math.round((endNs - startNs) / 1e6) : null;
    const code = span.status?.code;
    const conv = convOfTrace.get(span.traceId) ?? span.traceId;
    const g = groups.get(conv) ?? { spans: [], ends: [], language: null, outcome: null };
    if (attrs.language) g.language = String(attrs.language);
    if (attrs.outcome) g.outcome = String(attrs.outcome);
    const end = toIso(span.endTimeUnixNano);
    if (end) g.ends.push(end);
    g.spans.push(emptySpan({
      externalId: `${span.traceId}:${span.spanId}`,
      parentExternalId: isRoot ? null : `${span.traceId}:${span.parentSpanId}`,
      type: spanType(attrs, isRoot),
      name,
      role: opts.roleBySpanName?.[name] ?? roleForModel(opts.roleByModel, model),
      provider: str(attrs["llm.provider"] ?? attrs["llm.system"] ?? attrs["gen_ai.provider.name"] ?? attrs["gen_ai.system"]),
      model,
      inputTokens: toInt(attrs["llm.token_count.prompt"] ?? attrs["gen_ai.usage.input_tokens"] ?? attrs["gen_ai.usage.prompt_tokens"]),
      outputTokens: toInt(attrs["llm.token_count.completion"] ?? attrs["gen_ai.usage.output_tokens"] ?? attrs["gen_ai.usage.completion_tokens"]),
      cacheReadTokens: toInt(attrs["llm.token_count.prompt_details.cache_read"] ?? attrs["gen_ai.usage.cache_read_input_tokens"]),
      cacheWriteTokens: toInt(attrs["llm.token_count.prompt_details.cache_write"] ?? attrs["gen_ai.usage.cache_creation_input_tokens"]),
      latencyMs: latency,
      status: code === 2 || code === "STATUS_CODE_ERROR" ? "error" : "ok",
      detail: detailOf(attrs, span.status?.message),
      raw: { name, attributes: attrs, status: span.status ?? null },
      at,
    }));
    groups.set(conv, g);
  }

  const traces: NormalizedTrace[] = [];
  for (const [conv, g] of groups) {
    g.spans.sort((a, b) => a.at.localeCompare(b.at));
    const startedAt = g.spans[0].at;
    const endedAt = [...g.ends, ...g.spans.map((s) => s.at)].sort().at(-1) ?? null;
    traces.push({ externalId: conv, language: g.language, outcome: g.outcome, startedAt, endedAt, spans: g.spans });
  }
  return { traces, errors, unmapped };
}

function spanType(a: Record<string, unknown>, isRoot: boolean): SpanType {
  const kind = String(a["openinference.span.kind"] ?? "").toUpperCase();
  switch (kind) {
    case "LLM": return "llm";
    case "TOOL": return "tool";
    case "RETRIEVER": case "RERANKER": return "retrieval";
    case "GUARDRAIL": return "guardrail";
    case "CHAIN": case "AGENT": return isRoot ? "turn" : "other";
    case "EMBEDDING": case "EVALUATOR": return "other";
  }
  const op = String(a["gen_ai.operation.name"] ?? "");
  if (["chat", "text_completion", "generate_content"].includes(op)) return "llm";
  if (op === "execute_tool") return "tool";
  return isRoot ? "turn" : "other";
}

function detailOf(a: Record<string, unknown>, statusMessage?: string): Record<string, unknown> {
  const d: Record<string, unknown> = {};
  if (a["input.value"] != null) d.input = a["input.value"];
  if (a["output.value"] != null) d.output = a["output.value"];
  const msgs = indexed(a, "llm.input_messages.", "message.role", "message.content").map(([role, content]) => ({ role, content }));
  const gen = parseJson(a["gen_ai.input.messages"]);
  const messages = msgs.length ? msgs : Array.isArray(gen) ? gen : [];
  if (messages.length) {
    d.messages = messages;
    const sys = messages.find((m: { role?: unknown }) => m.role === "system") as { content?: unknown } | undefined;
    if (sys?.content != null) d.system = sys.content;
    if (d.input == null) d.input = [...messages].reverse().find((m: { role?: unknown }) => m.role === "user")?.content ?? null;
  }
  if (d.output == null) {
    const out = indexed(a, "llm.output_messages.", "message.role", "message.content")[0];
    if (out) d.output = out[1];
  }
  const docs = indexed(a, "retrieval.documents.", "document.id", "document.content").map(([id, content]) => ({ id, content }));
  if (docs.length) d.documents = docs;
  if (a["tool.name"] != null) d.tool = a["tool.name"];
  if (a["tool.parameters"] != null) d.toolParameters = a["tool.parameters"];
  if (statusMessage) d.error = statusMessage;
  return d;
}

/** Reads OpenInference flattened lists: prefix.0.a, prefix.0.b, prefix.1.a… → [[a, b], …] in index order. */
function indexed(a: Record<string, unknown>, prefix: string, k1: string, k2: string): [unknown, unknown][] {
  const out = new Map<number, [unknown, unknown]>();
  for (const [k, v] of Object.entries(a)) {
    if (!k.startsWith(prefix)) continue;
    const rest = k.slice(prefix.length);
    const dot = rest.indexOf(".");
    const i = Number(rest.slice(0, dot));
    if (!Number.isInteger(i)) continue;
    const field = rest.slice(dot + 1);
    const cur = out.get(i) ?? [undefined, undefined];
    if (field === k1) cur[0] = v;
    else if (field === k2) cur[1] = v;
    out.set(i, cur);
  }
  return [...out.entries()].sort((x, y) => x[0] - y[0]).map(([, v]) => v);
}

function attrsToObject(list?: KeyValue[]): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const kv of list ?? []) if (kv?.key) o[kv.key] = anyValue(kv.value);
  return o;
}

function anyValue(v?: AnyValue): unknown {
  if (!v) return null;
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.intValue !== undefined) return Number(v.intValue);
  if (v.doubleValue !== undefined) return v.doubleValue;
  if (v.boolValue !== undefined) return v.boolValue;
  if (v.arrayValue) return (v.arrayValue.values ?? []).map(anyValue);
  if (v.kvlistValue) return attrsToObject(v.kvlistValue.values);
  if (v.bytesValue !== undefined) return v.bytesValue;
  return null;
}

function str(v: unknown): string | null {
  return v == null || v === "" ? null : String(v);
}

function parseJson(v: unknown): unknown {
  if (typeof v !== "string") return v;
  try { return JSON.parse(v); } catch { return null; }
}
