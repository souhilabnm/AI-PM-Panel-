/**
 * Bot profile (bot.yaml), spec §5: what the PM states about their chatbot.
 * parseProfile() validates it and points every error at its line in the YAML.
 */
import { z } from "zod";
import { LineCounter, parseDocument } from "yaml";
import { isTimeZone } from "@/lib/timezone";

const isoDate = z.union([z.string(), z.date()])
  .transform((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v))
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a date like 2026-12-01");

const usd = z.number().min(0, "Prices cannot be negative");

export const PriceSchema = z.object({
  model: z.string().min(1),
  input: usd,
  output: usd,
  cache_read: usd.optional(),
  cache_write: usd.optional(),
  long_prompt: z.object({ above_tokens: z.number().int().positive(), multiplier: z.number().positive() }).optional(),
  effective_from: isoDate,
});

export const GuardrailSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.string().min(1), kind: z.literal("blocklist"), applies_to: z.enum(["user_input", "reply"]), values: z.array(z.string().min(1)).min(1) }),
  z.object({ id: z.string().min(1), kind: z.literal("regex"), applies_to: z.enum(["user_input", "reply"]), pattern: z.string().min(1).refine(isRegex, "Not a valid regular expression") }),
  z.object({ id: z.string().min(1), kind: z.literal("llm_check"), applies_to: z.enum(["user_input", "reply"]), rule: z.string().min(1) }),
]);

export const ProfileSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  /** What kind of agent (spec §1 direction): changes wording and test ideas, never the checks themselves. */
  agent_type: z.enum(["chatbot", "grader", "assistant", "embedded", "other"]).optional(),
  languages: z.array(z.string().min(1)).optional(),
  timezone: z.string().refine(isTimeZone, "Unknown timezone (use a name like Africa/Algiers or UTC)").optional(),
  system_prompt: z.union([
    z.object({ text: z.string().min(1), version: z.string().optional() }),
    z.object({ file: z.string().min(1), version: z.string().optional() }),
  ]).optional(),
  models: z.array(z.object({ id: z.string().min(1), role: z.string().min(1).default("chatbot") })).optional(),
  prices: z.array(PriceSchema).optional(),
  cost_cap_per_conversation_usd: usd.optional(),
  guardrails: z.array(GuardrailSchema).optional(),
  outcomes: z.array(z.string().min(1)).optional(),
  endpoint: z.object({
    type: z.enum(["http", "openai_compatible"]),
    url: z.url(),
    auth_env: z.string().regex(/^[A-Z_][A-Z0-9_]*$/, "Name of an environment variable, e.g. MY_BOT_TOKEN — never the token itself").optional(),
  }).optional(),
  trace_mapping: z.object({
    conversation_id: z.string().min(1).optional(),
    role_by_span_name: z.record(z.string(), z.string()).optional(),
  }).optional(),
}).strict();

export type BotProfile = z.output<typeof ProfileSchema>;
export type ProfileIssue = { path: string; line: number | null; message: string };
export type ProfileResult = { ok: true; profile: BotProfile } | { ok: false; issues: ProfileIssue[] };

function isRegex(p: string) {
  try {
    new RegExp(p);
    return true;
  } catch {
    return false;
  }
}

export function parseProfile(yamlText: string): ProfileResult {
  const lines = new LineCounter();
  const doc = parseDocument(yamlText, { lineCounter: lines });
  if (doc.errors.length) {
    return { ok: false, issues: doc.errors.map((e) => ({ path: "", line: e.linePos?.[0]?.line ?? null, message: e.message.split("\n")[0] })) };
  }
  const data = doc.toJS();
  if (!data || typeof data !== "object") return { ok: false, issues: [{ path: "", line: 1, message: "The file is empty or is not a YAML mapping" }] };
  const parsed = ProfileSchema.safeParse(data);
  if (parsed.success) return { ok: true, profile: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.map((i) => {
      // Point at the deepest node that exists in the YAML (a missing field points at its parent).
      let line: number | null = null;
      for (let n = i.path.length; n >= 0 && line == null; n--) {
        const node = n === 0 ? doc.contents : doc.getIn(i.path.slice(0, n) as (string | number)[], true);
        const range = (node as { range?: [number, number, number] } | undefined)?.range;
        if (range) line = lines.linePos(range[0]).line;
      }
      const key = i.code === "unrecognized_keys" ? ` (${i.keys.join(", ")})` : "";
      return { path: i.path.join("."), line, message: i.message + key };
    }),
  };
}
