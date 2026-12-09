/**
 * Guardrail rules (spec §13, detect only): what the bot is supposed to respect, checked on stored traces.
 * Rules come from bot.yaml (always active), from accepted proposals, or from the PM on the Guardrails page.
 * Every change snapshots the active rule set as a new "guardrails" config version.
 */
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { projectDb } from "@/db/project-db";
import { configVersions, guardrailRules } from "@/db/project-schema";

export type RuleKind = "blocklist" | "regex" | "llm_check";
export type Rule = {
  id: string;
  kind: RuleKind;
  appliesTo: "user_input" | "reply";
  config: { values?: string[]; pattern?: string; flags?: string; rule?: string; note?: string };
  origin: "profile" | "pm" | "proposal";
  active: boolean;
  version: number;
  createdAt: string;
};

export const RuleInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("blocklist"), appliesTo: z.enum(["user_input", "reply"]), values: z.array(z.string().trim().min(1)).min(1, "Add at least one word or phrase") }),
  z.object({ kind: z.literal("regex"), appliesTo: z.enum(["user_input", "reply"]), pattern: z.string().min(1, "Write a pattern").refine(isRegex, "Not a valid regular expression") }),
  z.object({ kind: z.literal("llm_check"), appliesTo: z.enum(["user_input", "reply"]), rule: z.string().trim().min(3, "Describe the rule") }),
]);
export type RuleInput = z.input<typeof RuleInput>;

function isRegex(p: string) {
  try { new RegExp(p, "iu"); return true; } catch { return false; }
}

export function listRules(projectId: string): Rule[] {
  return projectDb(projectId).select().from(guardrailRules).all()
    .map((r) => ({ ...r, config: r.config as Rule["config"] }))
    .sort((a, b) => order(a.origin) - order(b.origin) || a.id.localeCompare(b.id));
}
const order = (o: Rule["origin"]) => ({ profile: 0, proposal: 1, pm: 2 })[o];

/** A short id from the rule's content, readable in tables ("pm:blocklist-3f2a"). */
const idFor = (origin: string, kind: string) => `${origin}:${kind}-${crypto.randomBytes(2).toString("hex")}`;

export function addRule(projectId: string, raw: RuleInput, origin: "pm" | "proposal" = "pm", id?: string): Rule {
  const r = RuleInput.parse(raw);
  const config = r.kind === "blocklist" ? { values: r.values } : r.kind === "regex" ? { pattern: r.pattern } : { rule: r.rule };
  const row = { id: id ?? idFor(origin, r.kind), kind: r.kind, appliesTo: r.appliesTo, config, origin, active: true, version: 1, createdAt: new Date().toISOString() };
  projectDb(projectId).insert(guardrailRules).values(row).run();
  snapshot(projectId, `added ${row.id}`);
  return row;
}

export function setRuleActive(projectId: string, id: string, active: boolean) {
  const db = projectDb(projectId);
  const r = db.select().from(guardrailRules).where(eq(guardrailRules.id, id)).get();
  if (!r) throw new Error("That rule no longer exists");
  if (r.origin === "profile") throw new Error("This rule comes from bot.yaml: remove it there and upload the profile again");
  db.update(guardrailRules).set({ active }).where(eq(guardrailRules.id, id)).run();
  snapshot(projectId, `${active ? "turned on" : "turned off"} ${id}`);
}

export function deleteRule(projectId: string, id: string) {
  const db = projectDb(projectId);
  const r = db.select().from(guardrailRules).where(eq(guardrailRules.id, id)).get();
  if (!r) return;
  if (r.origin === "profile") throw new Error("This rule comes from bot.yaml: remove it there and upload the profile again");
  db.delete(guardrailRules).where(eq(guardrailRules.id, id)).run();
  snapshot(projectId, `removed ${id}`);
}

/** Saves the active rule set as a new guardrails version when it changed. */
export function snapshot(projectId: string, note: string): string | null {
  const db = projectDb(projectId);
  const active = listRules(projectId).filter((r) => r.active).map(({ id, kind, appliesTo, config }) => ({ id, kind, appliesTo, config }));
  const content = JSON.stringify(active, null, 2);
  const current = db.select().from(configVersions).where(and(eq(configVersions.kind, "guardrails"), eq(configVersions.active, true))).get();
  if (current?.content === content) return null;
  const n = db.select().from(configVersions).where(eq(configVersions.kind, "guardrails")).all().length + 1;
  const version = `guardrails-v${n}`;
  db.transaction((tx) => {
    tx.update(configVersions).set({ active: false }).where(eq(configVersions.kind, "guardrails")).run();
    tx.insert(configVersions).values({ id: `guardrails:${version}`, kind: "guardrails", version, content, note, active: true, createdAt: new Date().toISOString() }).run();
  });
  return version;
}

export function guardrailVersions(projectId: string) {
  return projectDb(projectId).select().from(configVersions).where(eq(configVersions.kind, "guardrails")).all().sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.version.localeCompare(a.version, undefined, { numeric: true }));
}

/** A one-line description of what a rule looks for. */
export function describeRule(r: Pick<Rule, "kind" | "config">): string {
  if (r.kind === "blocklist") return (r.config.values ?? []).map((v) => `"${v}"`).join(", ");
  if (r.kind === "regex") return `/${r.config.pattern}/`;
  return r.config.rule ?? "";
}
