"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getProject } from "@/projects/registry";
import {
  createTag, deleteTag, resetReviewQuestions, ReviewError, saveReview, saveReviewQuestions, updateTag,
  type Review, type ReviewInput,
} from "@/review/store";
import type { Question } from "@/review/questions";

type Result<T = void> = { ok: true; data?: T } | { ok: false; error: string };

async function run<T>(projectId: string, fn: () => T): Promise<Result<T>> {
  if (!getProject(projectId)) return { ok: false, error: "Unknown project" };
  try {
    const data = fn();
    revalidatePath(`/p/${projectId}`, "layout");
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ReviewError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input" };
    throw e;
  }
}

export async function saveReviewAction(projectId: string, traceId: string, input: ReviewInput): Promise<Result<Review>> {
  return run(projectId, () => saveReview(projectId, traceId, input));
}

export async function createTagAction(projectId: string, name: string, description = ""): Promise<Result<string>> {
  return run(projectId, () => createTag(projectId, name, description).name);
}

export async function updateTagAction(projectId: string, name: string, next: { name?: string; description?: string }): Promise<Result<void>> {
  return run(projectId, () => { updateTag(projectId, name, next); });
}

export async function deleteTagAction(projectId: string, name: string): Promise<Result<void>> {
  return run(projectId, () => { deleteTag(projectId, name); });
}

export async function saveQuestionsAction(projectId: string, questions: Question[]): Promise<Result<void>> {
  return run(projectId, () => { saveReviewQuestions(projectId, questions); });
}

export async function resetQuestionsAction(projectId: string): Promise<Result<void>> {
  return run(projectId, () => { resetReviewQuestions(projectId); });
}
