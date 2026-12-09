/**
 * Runs the active guardrail rules over every stored turn (spec §13, detect only): the user's message for
 * user_input rules, the bot's reply for reply rules. Blocklist and regex rules run here; llm_check rules need
 * a judge model (M5) and are reported as not run. Hits are stored in eval_results (check "guardrail:<rule id>")
 * and re-computed whenever the traces or the rules change.
 */
import crypto from "node:crypto";
import { eq, like } from "drizzle-orm";
import { projectDb, projectRaw } from "@/db/project-db";
import { evalResults, settings } from "@/db/project-schema";
import { listRules, type Rule } from "./rules";

export type Hit = { ruleId: string; traceId: string; turnId: string; where: "user_input" | "reply"; match: string; snippet: string; at: string; botBlocked: boolean };
type TurnText = { traceId: string; turnId: string; at: string; input: string | null; output: string | null; botBlocked: boolean };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A blocklist value matches as a whole word or phrase, any case, in any script. */
export function blocklistMatcher(values: string[]): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${values.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "iu");
}

export function matcherFor(rule: Pick<Rule, "kind" | "config">): RegExp | null {
  if (rule.kind === "blocklist" && rule.config.values?.length) return blocklistMatcher(rule.config.values);
  if (rule.kind === "regex" && rule.config.pattern) {
    try { return new RegExp(rule.config.pattern, rule.config.flags ?? "iu"); } catch { return null; }
  }
  return null;
}

/** ~60 characters around the match, for the hits list. */
export function snippetAround(text: string, index: number, length: number): string {
  const from = Math.max(0, index - 60), to = Math.min(text.length, index + length + 60);
  return `${from > 0 ? "…" : ""}${text.slice(from, to).replace(/\s+/g, " ")}${to < text.length ? "…" : ""}`;
}

export function turnTexts(projectId: string): TurnText[] {
  const rows = projectRaw(projectId).prepare(`
    SELECT t.id AS turnId, t.trace_id AS traceId, t.at, t.detail,
      (SELECT r.detail FROM spans r WHERE r.parent_id = t.id AND r.type = 'reply' LIMIT 1) AS reply,
      (SELECT COUNT(*) FROM spans g WHERE g.trace_id = t.trace_id AND g.type = 'guardrail' AND g.status = 'blocked'
         AND (g.parent_id = t.id OR g.parent_id IN (SELECT id FROM spans c WHERE c.parent_id = t.id))) AS blocked
    FROM spans t WHERE t.type = 'turn'`).all() as { turnId: string; traceId: string; at: string; detail: string | null; reply: string | null; blocked: number }[];
  return rows.map((r) => {
    const d = r.detail ? JSON.parse(r.detail) : {};
    const rep = r.reply ? JSON.parse(r.reply) : {};
    return { traceId: r.traceId, turnId: r.turnId, at: r.at, input: str(d.input), output: str(d.output) ?? str(rep.output), botBlocked: r.blocked > 0 };
  });
}

export function findHits(rules: Rule[], turns: TurnText[]): Hit[] {
  const hits: Hit[] = [];
  for (const rule of rules) {
    if (!rule.active) continue;
    const re = matcherFor(rule);
    if (!re) continue;
    for (const t of turns) {
      const text = rule.appliesTo === "user_input" ? t.input : t.output;
      if (!text) continue;
      const m = re.exec(text);
      if (m) hits.push({ ruleId: rule.id, traceId: t.traceId, turnId: t.turnId, where: rule.appliesTo, match: m[0], snippet: snippetAround(text, m.index, m[0].length), at: t.at, botBlocked: t.botBlocked });
    }
  }
  return hits;
}

/** What the stored hits were computed from: the rules and the number of turns. */
function signature(projectId: string, rules: Rule[]): string {
  const turns = (projectRaw(projectId).prepare("SELECT COUNT(*) AS n, MAX(at) AS last FROM spans WHERE type = 'turn'").get() as { n: number; last: string | null });
  const r = rules.filter((x) => x.active).map((x) => [x.id, x.kind, x.appliesTo, x.config]);
  return crypto.createHash("sha1").update(JSON.stringify([turns.n, turns.last, r])).digest("hex");
}

export function runGuardrailChecks(projectId: string): { hits: number; at: string } {
  const rules = listRules(projectId);
  const hits = findHits(rules, turnTexts(projectId));
  const db = projectDb(projectId);
  const at = new Date().toISOString();
  const sig = signature(projectId, rules);
  db.transaction((tx) => {
    tx.delete(evalResults).where(like(evalResults.check, "guardrail:%")).run();
    for (const h of hits) {
      tx.insert(evalResults).values({
        id: `g:${crypto.createHash("sha1").update(h.ruleId + h.turnId).digest("hex").slice(0, 20)}`,
        runId: "guardrails", traceId: h.traceId, check: `guardrail:${h.ruleId}`, passed: false,
        detail: { turnId: h.turnId, where: h.where, match: h.match, snippet: h.snippet, botBlocked: h.botBlocked, turnAt: h.at }, at,
      }).run();
    }
    const value = { at, signature: sig, hits: hits.length };
    tx.insert(settings).values({ key: "guardrails_checked", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  });
  return { hits: hits.length, at };
}

/** Re-runs the checks only when the traces or the rules changed since the last run. */
export function ensureGuardrailChecks(projectId: string): { at: string; ran: boolean } {
  const rules = listRules(projectId);
  const last = projectDb(projectId).select().from(settings).where(eq(settings.key, "guardrails_checked")).get()?.value as { at: string; signature: string } | undefined;
  if (last && last.signature === signature(projectId, rules)) return { at: last.at, ran: false };
  return { at: runGuardrailChecks(projectId).at, ran: true };
}

export function storedHits(projectId: string): Hit[] {
  return projectDb(projectId).select().from(evalResults).where(like(evalResults.check, "guardrail:%")).all().map((r) => {
    const d = r.detail as { turnId: string; where: Hit["where"]; match: string; snippet: string; botBlocked: boolean; turnAt: string };
    return { ruleId: r.check.slice("guardrail:".length), traceId: r.traceId!, turnId: d.turnId, where: d.where, match: d.match, snippet: d.snippet, at: d.turnAt, botBlocked: d.botBlocked };
  }).sort((a, b) => b.at.localeCompare(a.at));
}

/** The bot's own guardrail spans (from its traces): what it checked and what it blocked. */
export function botGuardrails(projectId: string): { name: string; checks: number; blocked: number; conversations: number }[] {
  return projectRaw(projectId).prepare(`
    SELECT name, COUNT(*) AS checks, SUM(status = 'blocked') AS blocked, COUNT(DISTINCT CASE WHEN status = 'blocked' THEN trace_id END) AS conversations
    FROM spans WHERE type = 'guardrail' GROUP BY name ORDER BY blocked DESC, name`).all() as { name: string; checks: number; blocked: number; conversations: number }[];
}
