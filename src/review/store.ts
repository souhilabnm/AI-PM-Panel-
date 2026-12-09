/** Reviews (annotations), review questions and failure tags of a project. Server only. */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { projectDb } from "@/db/project-db";
import { annotations, failureTags, settings } from "@/db/project-schema";
import { ANGLES, DEFAULT_QUESTIONS, derivedLabel, type Answers, type Question } from "./questions";

export type Review = {
  traceId: string;
  label: "pass" | "fail" | null;
  note: string;
  tags: string[];
  review: Answers;
  reasons: Record<string, string>;
  updatedAt: string | null;
};

export function reviewQuestions(projectId: string): Question[] {
  const row = projectDb(projectId).select().from(settings).where(eq(settings.key, "review_questions")).get();
  return (row?.value as Question[] | undefined) ?? DEFAULT_QUESTIONS;
}

const QuestionList = z.array(z.object({
  id: z.string().min(1),
  angle: z.enum(ANGLES),
  text: z.string().trim().min(1, "A question cannot be empty"),
  hint: z.string().trim().optional(),
})).refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, "Question ids must be unique");

export function saveReviewQuestions(projectId: string, questions: Question[]) {
  const value = QuestionList.parse(questions).map((q) => (q.hint ? q : { id: q.id, angle: q.angle, text: q.text }));
  projectDb(projectId).insert(settings).values({ key: "review_questions", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function resetReviewQuestions(projectId: string) {
  projectDb(projectId).delete(settings).where(eq(settings.key, "review_questions")).run();
}

export function getReview(projectId: string, traceId: string): Review {
  const a = projectDb(projectId).select().from(annotations).where(eq(annotations.traceId, traceId)).get();
  return {
    traceId,
    label: a?.label ?? null,
    note: a?.note ?? "",
    tags: a?.tags ?? [],
    review: (a?.review as Answers) ?? {},
    reasons: a?.reasons ?? {},
    updatedAt: a?.updatedAt ?? null,
  };
}

export const ReviewInput = z.object({
  answers: z.record(z.string(), z.enum(["yes", "no", "na"])),
  reasons: z.record(z.string(), z.string()),
  note: z.string().max(5000),
  tags: z.array(z.string().min(1)),
  manualLabel: z.enum(["pass", "fail"]).nullable(),
});
export type ReviewInput = z.infer<typeof ReviewInput>;

/**
 * The label comes from the questions when they decide it (any "no" → fail, all answered → pass);
 * otherwise from the PM's quick verdict. A "no" without a reason is refused: the reason is the judge's future rubric.
 */
export function saveReview(projectId: string, traceId: string, input: ReviewInput, now = new Date()): Review {
  const data = ReviewInput.parse(input);
  const questions = reviewQuestions(projectId);
  const known = new Set(questions.map((q) => q.id));
  const answers = Object.fromEntries(Object.entries(data.answers).filter(([id]) => known.has(id))) as Answers;
  const missingReason = questions.filter((q) => answers[q.id] === "no" && !data.reasons[q.id]?.trim());
  if (missingReason.length) throw new ReviewError(`Say why for every "no": ${missingReason.map((q) => `"${q.text}"`).join(", ")}`);
  const reasons = Object.fromEntries(Object.entries(data.reasons).filter(([id, r]) => answers[id] === "no" && r.trim()).map(([id, r]) => [id, r.trim()]));
  const tags = [...new Set(data.tags)];
  const existing = new Set(listTags(projectId).map((t) => t.name));
  const unknown = tags.filter((t) => !existing.has(t));
  if (unknown.length) throw new ReviewError(`Unknown tag: ${unknown.join(", ")}`);
  const label = derivedLabel(questions, answers) ?? data.manualLabel;
  const row = { label, note: data.note.trim() || null, tags, review: answers, reasons, updatedAt: now.toISOString() };
  projectDb(projectId).insert(annotations).values({ traceId, ...row }).onConflictDoUpdate({ target: annotations.traceId, set: row }).run();
  return getReview(projectId, traceId);
}

export class ReviewError extends Error {}

// ── Failure tags (axial coding: the PM groups failure notes into named categories) ──

export type Tag = { name: string; description: string; createdAt: string; count: number };

const TagName = z.string().trim().min(1, "Give the tag a name").max(60, "Keep tag names under 60 characters");

export function listTags(projectId: string): Tag[] {
  const db = projectDb(projectId);
  const counts = new Map<string, number>();
  for (const a of db.select({ tags: annotations.tags }).from(annotations).all()) for (const t of a.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return db.select().from(failureTags).all()
    .map((t) => ({ name: t.name, description: t.description ?? "", createdAt: t.createdAt, count: counts.get(t.name) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function createTag(projectId: string, name: string, description = "", now = new Date()): Tag {
  const n = TagName.parse(name);
  const db = projectDb(projectId);
  if (db.select().from(failureTags).where(eq(failureTags.name, n)).get()) throw new ReviewError(`The tag "${n}" already exists`);
  db.insert(failureTags).values({ name: n, description: description.trim() || null, createdAt: now.toISOString() }).run();
  return { name: n, description: description.trim(), createdAt: now.toISOString(), count: 0 };
}

/** Renames a tag (and updates every review that uses it), or only changes its description. */
export function updateTag(projectId: string, name: string, next: { name?: string; description?: string }) {
  const db = projectDb(projectId);
  const cur = db.select().from(failureTags).where(eq(failureTags.name, name)).get();
  if (!cur) throw new ReviewError(`No tag "${name}"`);
  const newName = next.name !== undefined ? TagName.parse(next.name) : name;
  if (newName !== name && db.select().from(failureTags).where(eq(failureTags.name, newName)).get()) throw new ReviewError(`The tag "${newName}" already exists`);
  db.transaction((tx) => {
    tx.update(failureTags).set({ name: newName, description: next.description !== undefined ? next.description.trim() || null : cur.description }).where(eq(failureTags.name, name)).run();
    if (newName !== name) {
      for (const a of tx.select().from(annotations).all()) {
        if (a.tags?.includes(name)) tx.update(annotations).set({ tags: a.tags.map((t) => (t === name ? newName : t)) }).where(eq(annotations.traceId, a.traceId)).run();
      }
    }
  });
}

/** Deletes a tag and removes it from every review. */
export function deleteTag(projectId: string, name: string) {
  const db = projectDb(projectId);
  db.transaction((tx) => {
    tx.delete(failureTags).where(eq(failureTags.name, name)).run();
    for (const a of tx.select().from(annotations).all()) {
      if (a.tags?.includes(name)) tx.update(annotations).set({ tags: a.tags.filter((t) => t !== name) }).where(eq(annotations.traceId, a.traceId)).run();
    }
  });
}
