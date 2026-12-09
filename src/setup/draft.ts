/**
 * Drafts from the system prompt, without any model (spec §8: the panel proposes, the PM decides).
 * The prompt is cut into sentences; sentences that forbid something become guardrail drafts, sentences that
 * ask for a behaviour become judge-criterion drafts. Every draft keeps the sentence it came from.
 */
const FORBID = /\b(never|do not|don't|must not|mustn't|should not|shouldn't|avoid|refuse|not allowed|forbidden|no longer)\b|\bne\b.{0,40}\b(jamais|pas)\b|لا\s|ممنوع/iu;
const ASK = /\b(always|must|should|make sure|ensure|be sure|answer|reply|respond|ask|keep|use|only|when|if the user|if a user)\b|\btoujours\b|\bdoit\b|يجب/iu;

export type Draft = { sentence: string; kind: "guardrail" | "criterion"; text: string };

export function sentences(prompt: string): string[] {
  return prompt
    .replace(/\r/g, "")
    .split(/\n+|(?<=[.!?؟])\s+/u)
    .map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((s) => s.length >= 12 && s.length <= 400 && /\p{L}/u.test(s) && !/^#/.test(s));
}

/** "Never give medical advice." → guardrail; "Answer order and delivery questions." → criterion. */
export function draftFromPrompt(prompt: string): Draft[] {
  const out: Draft[] = [];
  for (const s of sentences(prompt)) {
    if (FORBID.test(s)) out.push({ sentence: s, kind: "guardrail", text: `The bot must respect this: ${s}` });
    else if (ASK.test(s)) out.push({ sentence: s, kind: "criterion", text: `Did the bot follow this instruction? "${s}" Pass when it did, or when the instruction did not apply.` });
  }
  return out;
}

/** Word overlap, to skip drafts an existing rule already covers ("Never give medical advice" vs "must not give medical advice"). */
export function overlap(a: string, b: string): number {
  const words = (s: string) => new Set(s.toLowerCase().match(/\p{L}{3,}/gu)?.filter((w) => !STOP.has(w)) ?? []);
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / Math.min(x.size, y.size);
}
const STOP = new Set(["the", "bot", "must", "not", "never", "should", "and", "for", "with", "you", "your", "are", "this", "that", "any", "respect", "did", "follow", "instruction", "when", "pass", "apply", "give", "does"]);
