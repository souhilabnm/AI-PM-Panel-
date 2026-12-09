/**
 * Version history import: past system prompts and guardrail sets, with their real dates and notes, so the Prompt and
 * Guardrails pages show what changed before the agent was connected.
 *
 * History is a record only. An import never changes which prompt is current (except in a project that has none yet,
 * where the newest imported prompt becomes current) and never changes the active guardrail rules.
 * Importing the same file twice adds nothing: a version with the same name and text is matched, not added again.
 *
 * File (JSON):
 * {
 *   "prompts":    [{ "version": "agent-v3", "created_at": "2026-11-18T10:00:00Z", "note": "first version", "text": "…" }],
 *   "guardrails": [{ "version": "g-v1", "created_at": "2026-11-18T10:00:00Z", "note": "…",
 *                    "rules": [{ "id": "g1.price", "kind": "regex", "applies_to": "reply", "pattern": "…" }] }]
 * }
 * Guardrail rules use the same shape as in bot.yaml (regex · blocklist · llm_check).
 */
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { projectDb } from "@/db/project-db";
import { configVersions } from "@/db/project-schema";
import { GuardrailSchema } from "./schema";

const when = z.union([z.string(), z.date()])
  .transform((v) => (v instanceof Date ? v.toISOString() : v))
  .refine((v) => !Number.isNaN(Date.parse(v)), "Use a date like 2026-11-18 or 2026-11-18T10:00:00Z")
  .transform((v) => new Date(v).toISOString());

const base = { version: z.string().trim().min(1, "Each version needs a name"), created_at: when, note: z.string().optional().nullable() };

export const HistorySchema = z.object({
  prompts: z.array(z.object({ ...base, text: z.string().refine((t) => t.trim().length > 0, "The prompt text is empty") })).default([]),
  guardrails: z.array(z.object({ ...base, rules: z.array(GuardrailSchema) })).default([]),
}).strict().refine((h) => h.prompts.length + h.guardrails.length > 0, "The file has no prompt or guardrail versions");

export type HistoryReport = {
  prompts: { added: number; matched: number; dated: number; conflicts: string[] };
  guardrails: { added: number; matched: number; dated: number; conflicts: string[] };
  current: string | null; // the prompt made current by this import (only when the project had none)
};
export type HistoryResult = { ok: true; report: HistoryReport } | { ok: false; issues: { path: string; message: string }[] };

/** Guardrail content as the panel stores it (same as guardrails/rules.ts snapshot()). */
const ruleContent = (rules: z.infer<typeof GuardrailSchema>[]) =>
  JSON.stringify(rules.map(({ id, kind, applies_to, ...config }) => ({ id, kind, appliesTo: applies_to, config })), null, 2);

export function importHistory(projectId: string, raw: unknown): HistoryResult {
  const parsed = HistorySchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) };
  const h = parsed.data;
  const db = projectDb(projectId);
  const report: HistoryReport = {
    prompts: { added: 0, matched: 0, dated: 0, conflicts: [] },
    guardrails: { added: 0, matched: 0, dated: 0, conflicts: [] },
    current: null,
  };

  const items = [
    ...h.prompts.map((p) => ({ kind: "prompt" as const, version: p.version, at: p.created_at, note: p.note ?? null, content: p.text.trim() })),
    ...h.guardrails.map((g) => ({ kind: "guardrails" as const, version: g.version, at: g.created_at, note: g.note ?? null, content: ruleContent(g.rules) })),
  ];

  db.transaction((tx) => {
    for (const it of items) {
      const r = report[it.kind === "prompt" ? "prompts" : "guardrails"];
      const same = tx.select().from(configVersions).where(and(eq(configVersions.kind, it.kind), eq(configVersions.version, it.version))).all();
      const twin = same.find((v) => v.content.trim() === it.content);
      if (twin) {
        r.matched++;
        // The same version, sent earlier through bot.yaml: give it its real (earlier) date and the note.
        if (it.at < twin.createdAt) {
          tx.update(configVersions).set({ createdAt: it.at, note: it.note ?? twin.note }).where(eq(configVersions.id, twin.id)).run();
          r.dated++;
        }
        continue;
      }
      if (same.length) { r.conflicts.push(it.version); continue; } // same name, other text: never overwrite
      tx.insert(configVersions).values({
        id: `${it.kind}:history:${it.version}:${crypto.randomBytes(3).toString("hex")}`,
        kind: it.kind, version: it.version, content: it.content, note: it.note ?? "imported history", active: false, createdAt: it.at,
      }).run();
      r.added++;
    }

    // A project with no current prompt takes the newest one from the history.
    const hasCurrent = tx.select().from(configVersions).where(and(eq(configVersions.kind, "prompt"), eq(configVersions.active, true))).get();
    if (!hasCurrent && h.prompts.length) {
      const newest = tx.select().from(configVersions).where(eq(configVersions.kind, "prompt")).all()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (newest) {
        tx.update(configVersions).set({ active: true }).where(eq(configVersions.id, newest.id)).run();
        report.current = newest.version;
      }
    }
  });
  return { ok: true, report };
}

/** One line for the PM, e.g. "Prompts: 5 added, 1 matched (dated) · Guardrails: 2 added". */
export function describeReport(r: HistoryReport): string {
  const part = (label: string, x: HistoryReport["prompts"]) => {
    const bits = [`${x.added} added`];
    if (x.matched) bits.push(`${x.matched} already here${x.dated ? ` (${x.dated} given ${x.dated === 1 ? "its" : "their"} real date)` : ""}`);
    if (x.conflicts.length) bits.push(`skipped ${x.conflicts.join(", ")}: same name as a version here but different text`);
    return `${label}: ${bits.join(", ")}`;
  };
  return [part("Prompts", r.prompts), part("Guardrails", r.guardrails), r.current ? `${r.current} is now the current prompt` : ""].filter(Boolean).join(" · ");
}
