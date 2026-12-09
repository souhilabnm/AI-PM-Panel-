/** The shape every importer produces before storage: one entry per conversation (spec §6.4). */
export type SpanType = "turn" | "llm" | "tool" | "retrieval" | "guardrail" | "reply" | "other";

export type NormalizedSpan = {
  externalId: string;
  parentExternalId: string | null;
  type: SpanType;
  name: string;
  role: string | null;
  provider: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  latencyMs: number | null;
  status: "ok" | "blocked" | "error";
  /** Normalized content: input (user message), output (bot reply), system prompt, messages, retrieved docs, tool args. */
  detail: Record<string, unknown>;
  raw: unknown;
  at: string; // ISO
};

export type NormalizedTrace = {
  externalId: string; // conversation id in the source
  language: string | null;
  outcome: string | null;
  startedAt: string;
  endedAt: string | null;
  spans: NormalizedSpan[];
};

/** What an importer reports besides the conversations: problems by line, and attributes it did not map. */
export type ParseResult = {
  traces: NormalizedTrace[];
  errors: { line: number | null; message: string }[];
  unmapped: Map<string, number>;
};

/** How importers read the project's profile. */
export type MappingOptions = {
  conversationIdKey?: string;
  roleBySpanName?: Record<string, string>;
  roleByModel?: Record<string, string>;
};

export function emptySpan(p: Partial<NormalizedSpan> & Pick<NormalizedSpan, "externalId" | "type" | "name" | "at">): NormalizedSpan {
  return {
    parentExternalId: null, role: null, provider: null, model: null, inputTokens: null, outputTokens: null,
    cacheReadTokens: null, cacheWriteTokens: null, latencyMs: null, status: "ok", detail: {}, raw: null, ...p,
  };
}

export function toIso(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())) v = Number(v); // OTLP sends nanoseconds as a string
  if (typeof v === "number") return new Date(v > 1e14 ? v / 1e6 : v > 1e11 ? v : v * 1000).toISOString(); // ns, ms or s
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function toInt(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** "openai/gpt-x" and "gpt-x" name the same model: a provider prefix on one side only is ignored. */
export function sameModel(a: string, b: string): boolean {
  return a === b || a.endsWith("/" + b) || b.endsWith("/" + a);
}

export function roleForModel(map: Record<string, string> | undefined, model: string | null): string | null {
  if (!map || !model) return null;
  for (const [id, role] of Object.entries(map)) if (sameModel(id, model)) return role;
  return null;
}
