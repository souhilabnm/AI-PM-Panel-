/**
 * Saving a bot profile into a project: a new profile version, the system prompt version, the profile's prices
 * and guardrail rules, and the settings the importers and later modules read. Server only.
 */
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { projectDb } from "@/db/project-db";
import { configVersions, guardrailRules, prices, settings } from "@/db/project-schema";
import { updateProject } from "@/projects/registry";
import { recomputeCosts } from "@/cost/price";
import { sameModel } from "@/ingest/types";
import { snapshot as snapshotGuardrails } from "@/guardrails/rules";
import { parseProfile, type BotProfile, type ProfileIssue } from "./schema";

export type SaveResult =
  | { ok: true; version: string; warnings: string[]; priced: number; unpriced: number }
  | { ok: false; issues: ProfileIssue[] };

export function saveProfile(projectId: string, yamlText: string, promptFile?: { name: string; text: string }, now = new Date()): SaveResult {
  const parsed = parseProfile(yamlText);
  if (!parsed.ok) return parsed;
  const profile = parsed.profile;
  const db = projectDb(projectId);
  const at = now.toISOString();
  const warnings: string[] = [];

  const prior = db.select().from(configVersions).where(eq(configVersions.kind, "profile")).all();
  const version = `profile-v${prior.length + 1}`;

  // System prompt: inline text, or the uploaded file the profile names.
  let promptText: string | null = null;
  const sp = profile.system_prompt;
  if (sp && "text" in sp) promptText = sp.text;
  else if (sp && "file" in sp) {
    if (promptFile?.text.trim()) promptText = promptFile.text;
    else warnings.push(`The profile names the prompt file "${sp.file}" but it was not uploaded — prompt-aware checks stay off until it is.`);
  }

  db.transaction((tx) => {
    tx.update(configVersions).set({ active: false }).where(eq(configVersions.kind, "profile")).run();
    tx.insert(configVersions).values({ id: `profile:${version}`, kind: "profile", version, content: yamlText, active: true, createdAt: at }).run();

    if (promptText != null) {
      const current = tx.select().from(configVersions).where(and(eq(configVersions.kind, "prompt"), eq(configVersions.active, true))).get();
      if (current?.content !== promptText) {
        const n = tx.select().from(configVersions).where(eq(configVersions.kind, "prompt")).all().length + 1;
        const v = sp?.version ? `${sp.version}` : `prompt-v${n}`;
        tx.update(configVersions).set({ active: false }).where(eq(configVersions.kind, "prompt")).run();
        tx.insert(configVersions).values({ id: `prompt:${v}:${crypto.randomBytes(3).toString("hex")}`, kind: "prompt", version: v, content: promptText, note: `from ${version}`, active: true, createdAt: at }).run();
      }
    }

    // Prices stated in the profile replace the profile's earlier prices; prices the PM added by hand stay.
    tx.delete(prices).where(eq(prices.origin, "profile")).run();
    for (const p of profile.prices ?? []) {
      tx.insert(prices).values({
        model: p.model, input: p.input, output: p.output, cacheRead: p.cache_read ?? null, cacheWrite: p.cache_write ?? null,
        longPromptAbove: p.long_prompt?.above_tokens ?? null, longPromptMultiplier: p.long_prompt?.multiplier ?? null,
        effectiveFrom: p.effective_from, origin: "profile", createdAt: at,
      }).run();
    }

    // Guardrails stated in the profile are the PM's own rules: active. Rules from other origins are untouched.
    tx.delete(guardrailRules).where(eq(guardrailRules.origin, "profile")).run();
    for (const g of profile.guardrails ?? []) {
      const { id, kind, applies_to, ...config } = g;
      tx.insert(guardrailRules).values({ id: `profile:${id}`, kind, appliesTo: applies_to, config, origin: "profile", active: true, createdAt: at }).run();
    }

    const put = (key: string, value: unknown) =>
      tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
    put("profile", profile);
    if (profile.timezone) put("timezone", profile.timezone);
  });

  snapshotGuardrails(projectId, `from ${version}`);
  if (profile.timezone) updateProject(projectId, { timezone: profile.timezone });
  for (const m of profile.models ?? []) {
    if (!(profile.prices ?? []).some((p) => sameModel(p.model, m.id)))
      warnings.push(`No price for model "${m.id}" — its calls will show as unpriced.`);
  }
  const { priced, unpriced } = recomputeCosts(db);
  return { ok: true, version, warnings, priced, unpriced };
}

/** The active profile, or null when none was uploaded yet. */
export function activeProfile(projectId: string): { profile: BotProfile; yaml: string; version: string; savedAt: string } | null {
  const db = projectDb(projectId);
  const row = db.select().from(configVersions).where(and(eq(configVersions.kind, "profile"), eq(configVersions.active, true))).get();
  if (!row) return null;
  const parsed = parseProfile(row.content);
  return parsed.ok ? { profile: parsed.profile, yaml: row.content, version: row.version, savedAt: row.createdAt } : null;
}

export function activePrompt(projectId: string): { text: string; version: string } | null {
  const row = projectDb(projectId).select().from(configVersions).where(and(eq(configVersions.kind, "prompt"), eq(configVersions.active, true))).get();
  return row ? { text: row.content, version: row.version } : null;
}

/** Every system prompt version, newest first. */
export function promptVersions(projectId: string) {
  return projectDb(projectId).select().from(configVersions).where(eq(configVersions.kind, "prompt")).all()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}
