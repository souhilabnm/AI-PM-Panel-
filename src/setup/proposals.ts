/**
 * Setup proposals (spec §8). The panel looks at the bot profile and the imported traces and proposes:
 *   - prices for models found in traces with no price,
 *   - outcome values found in traces but not listed in bot.yaml,
 *   - a role for model calls that have none,
 *   - guardrail checks and judge criteria drafted from the system prompt.
 * Proposals are computed from the data each time; the PM's decisions are stored (settings "proposal_decisions").
 * Nothing becomes active until the PM accepts it, possibly after editing it.
 */
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { projectDb, projectRaw } from "@/db/project-db";
import { judgeCriteria, prices, settings, spans } from "@/db/project-schema";
import { activeProfile, activePrompt } from "@/profile/store";
import { setPrice } from "@/cost/edit";
import { addRule, listRules, describeRule } from "@/guardrails/rules";
import { sameModel } from "@/ingest/types";
import { draftFromPrompt, overlap } from "./draft";

export const ROLES = ["chatbot", "rewrite", "router", "judge", "simulated_customer", "embedding", "other"] as const;

export type Proposal =
  | { id: string; kind: "price"; model: string; calls: number }
  | { id: string; kind: "outcome"; value: string; conversations: number }
  | { id: string; kind: "role"; model: string; calls: number; suggested: string }
  | { id: string; kind: "guardrail"; source: string; rule: string }
  | { id: string; kind: "criterion"; source: string; name: string; rubric: string };

export type Decision = { decision: "accepted" | "rejected"; at: string; note?: string };
export const KIND_LABEL: Record<Proposal["kind"], string> = { price: "Prices", outcome: "Outcomes", role: "Roles", guardrail: "Guardrail checks", criterion: "Judge criteria" };

const hash = (s: string) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);

export function decisions(projectId: string): Record<string, Decision> {
  return (projectDb(projectId).select().from(settings).where(eq(settings.key, "proposal_decisions")).get()?.value as Record<string, Decision> | undefined) ?? {};
}

function decide(projectId: string, id: string, d: Decision) {
  const value = { ...decisions(projectId), [id]: d };
  projectDb(projectId).insert(settings).values({ key: "proposal_decisions", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

/** Every proposal the data supports today, decided or not. */
export function allProposals(projectId: string): Proposal[] {
  const db = projectDb(projectId);
  const raw = projectRaw(projectId);
  const profile = activeProfile(projectId)?.profile;
  const out: Proposal[] = [];

  // Prices: models with calls and no price at all.
  const table = db.select().from(prices).all();
  const models = raw.prepare("SELECT model, COUNT(*) AS calls FROM spans WHERE type = 'llm' AND model IS NOT NULL GROUP BY model ORDER BY calls DESC").all() as { model: string; calls: number }[];
  for (const m of models) if (!table.some((p) => sameModel(p.model, m.model))) out.push({ id: `price:${m.model}`, kind: "price", model: m.model, calls: m.calls });

  // Outcomes: values in traces that bot.yaml does not list.
  const known = profile?.outcomes ?? [];
  const outcomes = raw.prepare("SELECT outcome, COUNT(*) AS n FROM traces WHERE outcome IS NOT NULL GROUP BY outcome ORDER BY n DESC").all() as { outcome: string; n: number }[];
  for (const o of outcomes) if (!known.includes(o.outcome)) out.push({ id: `outcome:${o.outcome}`, kind: "outcome", value: o.outcome, conversations: o.n });

  // Roles: model calls with no role. The guess is "chatbot" unless the name says otherwise.
  const noRole = raw.prepare("SELECT model, COUNT(*) AS calls FROM spans WHERE type = 'llm' AND role IS NULL AND model IS NOT NULL GROUP BY model").all() as { model: string; calls: number }[];
  for (const m of noRole) out.push({ id: `role:${m.model}`, kind: "role", model: m.model, calls: m.calls, suggested: guessRole(m.model) });

  // Drafts from the system prompt, skipping what a rule or criterion already covers.
  const prompt = activePrompt(projectId)?.text;
  const decided = decisions(projectId);
  if (prompt) {
    const rules = listRules(projectId).map((r) => describeRule(r));
    const criteria = db.select().from(judgeCriteria).all().map((c) => c.rubric);
    for (const d of draftFromPrompt(prompt)) {
      if (d.kind === "guardrail") {
        const id = `guardrail:${hash(d.sentence)}`;
        if (!decided[id] && rules.some((r) => overlap(r, d.sentence) >= 0.6)) continue;
        out.push({ id, kind: "guardrail", source: d.sentence, rule: d.text });
      } else {
        const id = `criterion:${hash(d.sentence)}`;
        if (!decided[id] && criteria.some((c) => overlap(c, d.sentence) >= 0.6)) continue;
        out.push({ id, kind: "criterion", source: d.sentence, name: nameFor(d.sentence), rubric: d.text });
      }
    }
  }
  return out;
}

/** Open proposals (not yet accepted or rejected) and the decided ones, for the Setup page. */
export function proposals(projectId: string): { open: Proposal[]; decided: (Proposal & { decision: Decision })[] } {
  const all = allProposals(projectId);
  const d = decisions(projectId);
  return {
    open: all.filter((p) => !d[p.id]),
    decided: all.filter((p) => d[p.id]).map((p) => ({ ...p, decision: d[p.id] })),
  };
}

export type AcceptInput = { input?: number; output?: number; effectiveFrom?: string; role?: string; rule?: string; name?: string; rubric?: string };

/** Accept a proposal, with the PM's edits. Throws with a readable message when the edits are not valid. */
export function acceptProposal(projectId: string, id: string, edits: AcceptInput = {}): void {
  const p = allProposals(projectId).find((x) => x.id === id);
  if (!p) throw new Error("This proposal no longer applies (the data changed). Reload the page.");
  const at = new Date().toISOString();
  if (p.kind === "price") {
    if (edits.input == null || edits.output == null || Number.isNaN(edits.input) || Number.isNaN(edits.output)) throw new Error("Enter the input and output rates (USD per 1M tokens)");
    setPrice(projectId, { model: p.model, input: edits.input as number, output: edits.output as number, effectiveFrom: edits.effectiveFrom ?? "2000-01-01" });
  } else if (p.kind === "outcome") {
    const value = [...new Set([...acceptedOutcomes(projectId), p.value])];
    projectDb(projectId).insert(settings).values({ key: "outcomes_accepted", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  } else if (p.kind === "role") {
    const role = edits.role ?? p.suggested;
    if (!(ROLES as readonly string[]).includes(role)) throw new Error("Pick one of the listed roles");
    applyRole(projectId, p.model, role);
  } else if (p.kind === "guardrail") {
    addRule(projectId, { kind: "llm_check", appliesTo: "reply", rule: (edits.rule ?? p.rule).trim() }, "proposal", `proposal:${id.split(":")[1]}`);
  } else {
    const name = (edits.name ?? p.name).trim(), rubric = (edits.rubric ?? p.rubric).trim();
    if (name.length < 2 || rubric.length < 10) throw new Error("Give the criterion a name and a rubric of at least a sentence");
    projectDb(projectId).insert(judgeCriteria).values({ id: `criterion:${id.split(":")[1]}`, name, rubric, examples: [], origin: "proposal", active: true, createdAt: at }).run();
  }
  decide(projectId, id, { decision: "accepted", at });
}

export function rejectProposal(projectId: string, id: string): void {
  decide(projectId, id, { decision: "rejected", at: new Date().toISOString() });
}

/** Puts a rejected proposal back in the open list (accepted ones are undone where they now live). */
export function reopenProposal(projectId: string, id: string): void {
  const value = { ...decisions(projectId) };
  if (value[id]?.decision === "accepted") throw new Error("Accepted items are changed where they now live (Cost, Guardrails, Judge).");
  delete value[id];
  projectDb(projectId).insert(settings).values({ key: "proposal_decisions", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function acceptedOutcomes(projectId: string): string[] {
  return (projectDb(projectId).select().from(settings).where(eq(settings.key, "outcomes_accepted")).get()?.value as string[] | undefined) ?? [];
}

/** Role for a model: kept for future imports (settings "role_mapping") and applied to stored calls with no role. */
export function applyRole(projectId: string, model: string, role: string) {
  const db = projectDb(projectId);
  const map = roleMapping(projectId);
  const value = { ...map, [model]: role };
  db.insert(settings).values({ key: "role_mapping", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  const calls = db.select({ id: spans.id, model: spans.model, role: spans.role }).from(spans).where(eq(spans.type, "llm")).all();
  db.transaction((tx) => {
    for (const c of calls) if (c.role == null && c.model && sameModel(model, c.model)) tx.update(spans).set({ role }).where(eq(spans.id, c.id)).run();
  });
}

export function roleMapping(projectId: string): Record<string, string> {
  return (projectDb(projectId).select().from(settings).where(eq(settings.key, "role_mapping")).get()?.value as Record<string, string> | undefined) ?? {};
}

function guessRole(model: string): string {
  if (/embed/i.test(model)) return "embedding";
  if (/rerank|router|classif/i.test(model)) return "router";
  return "chatbot";
}

/** "Answer order and delivery questions." → "Answers order and delivery questions" (first words, readable). */
function nameFor(sentence: string): string {
  const s = sentence.replace(/[.!?؟]+$/u, "");
  return s.length > 60 ? s.slice(0, 57).replace(/\s+\S*$/, "") + "…" : s;
}
