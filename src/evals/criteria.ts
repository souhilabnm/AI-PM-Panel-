/** Judge criteria (spec §12): from accepted Setup proposals or written by the PM. Server only. */
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { projectDb } from "@/db/project-db";
import { annotations, judgeCriteria } from "@/db/project-schema";

export type Criterion = typeof judgeCriteria.$inferSelect;

export const CriterionInput = z.object({
  name: z.string().trim().min(2, "Name the criterion").max(80),
  rubric: z.string().trim().min(10, "Write the rubric: what passes and what fails").max(4000),
  questionId: z.string().trim().optional().or(z.literal("")),
  active: z.boolean().optional(),
});
export type CriterionInput = z.input<typeof CriterionInput>;

export function listCriteria(projectId: string): Criterion[] {
  return projectDb(projectId).select().from(judgeCriteria).all().sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}

export function getCriterion(projectId: string, id: string): Criterion | undefined {
  return projectDb(projectId).select().from(judgeCriteria).where(eq(judgeCriteria.id, id)).get();
}

export function addCriterion(projectId: string, raw: CriterionInput): Criterion {
  const c = CriterionInput.parse(raw);
  const row = { id: `pm:${crypto.randomBytes(4).toString("hex")}`, name: c.name, rubric: c.rubric, questionId: c.questionId || null, examples: [], origin: "pm" as const, active: c.active ?? true, createdAt: new Date().toISOString() };
  projectDb(projectId).insert(judgeCriteria).values(row).run();
  return getCriterion(projectId, row.id)!;
}

/** Editing the rubric or the matched question makes a new version and clears the calibration. */
export function updateCriterion(projectId: string, id: string, raw: CriterionInput) {
  const c = CriterionInput.parse(raw);
  const db = projectDb(projectId);
  const cur = getCriterion(projectId, id);
  if (!cur) throw new Error("That criterion no longer exists");
  const changed = cur.rubric !== c.rubric || (cur.questionId ?? "") !== (c.questionId ?? "");
  db.update(judgeCriteria).set({
    name: c.name, rubric: c.rubric, questionId: c.questionId || null, active: c.active ?? cur.active,
    ...(changed ? { version: cur.version + 1, agreement: null, agreementN: null, calibratedAt: null } : {}),
  }).where(eq(judgeCriteria.id, id)).run();
}

export function setCriterionActive(projectId: string, id: string, active: boolean) {
  projectDb(projectId).update(judgeCriteria).set({ active }).where(eq(judgeCriteria.id, id)).run();
}

export function deleteCriterion(projectId: string, id: string) {
  projectDb(projectId).delete(judgeCriteria).where(eq(judgeCriteria.id, id)).run();
}

/**
 * Examples for the judge, from the PM's own reviews: the reasons given for a "no" on the matched question,
 * or, with no question, the notes on conversations marked fail. Newest first, at most `max`.
 */
export function examplesFor(projectId: string, c: Pick<Criterion, "questionId">, max = 5): { traceId: string; reason: string }[] {
  const rows = projectDb(projectId).select().from(annotations).all().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const out: { traceId: string; reason: string }[] = [];
  for (const a of rows) {
    const reason = c.questionId
      ? (a.review?.[c.questionId] === "no" ? a.reasons?.[c.questionId] : undefined)
      : (a.label === "fail" ? [a.note, ...Object.values(a.reasons ?? {})].filter(Boolean).join(" · ") : undefined);
    if (reason?.trim()) out.push({ traceId: a.traceId, reason: reason.trim() });
    if (out.length >= max) break;
  }
  return out;
}

/** The PM's answer for a criterion on one conversation: pass, fail, or null (not reviewed, or n/a). */
export function truthFor(a: { label: "pass" | "fail" | null; review: Record<string, string> | null } | undefined, questionId: string | null): "pass" | "fail" | null {
  if (!a) return null;
  if (questionId) {
    const v = a.review?.[questionId];
    return v === "yes" ? "pass" : v === "no" ? "fail" : null;
  }
  return a.label ?? null;
}
