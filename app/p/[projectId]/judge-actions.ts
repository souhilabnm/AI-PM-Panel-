"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getProject } from "@/projects/registry";
import { addCriterion, deleteCriterion, setCriterionActive, updateCriterion, type CriterionInput } from "@/evals/criteria";
import { saveJudgeSettings, startJudgeRun, stopJudgeRun, type Scope } from "@/evals/judge";

type Result = { ok: true; message?: string; id?: string } | { ok: false; error: string };

async function run(projectId: string, fn: () => { message?: string; id?: string } | void): Promise<Result> {
  if (!getProject(projectId)) return { ok: false, error: "Unknown project" };
  try {
    const r = fn() ?? {};
    revalidatePath(`/p/${projectId}`, "layout");
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input" };
    if (e instanceof Error) return { ok: false, error: e.message };
    throw e;
  }
}

export async function saveJudgeAction(projectId: string, input: { model: unknown; threshold: number }) {
  return run(projectId, () => { saveJudgeSettings(projectId, input); return { message: "Saved." }; });
}
export async function addCriterionAction(projectId: string, input: CriterionInput) {
  return run(projectId, () => ({ id: addCriterion(projectId, input).id, message: "Criterion added." }));
}
export async function updateCriterionAction(projectId: string, id: string, input: CriterionInput) {
  return run(projectId, () => { updateCriterion(projectId, id, input); return { message: "Saved." }; });
}
export async function toggleCriterionAction(projectId: string, id: string, active: boolean) {
  return run(projectId, () => setCriterionActive(projectId, id, active));
}
export async function deleteCriterionAction(projectId: string, id: string) {
  return run(projectId, () => deleteCriterion(projectId, id));
}
export async function startRunAction(projectId: string, input: { scope: Scope; limit: number; checkIds?: string[] }) {
  return run(projectId, () => {
    const limit = Math.max(1, Math.min(500, Math.floor(Number(input.limit) || 0)));
    const { runId, done } = startJudgeRun(projectId, { scope: input.scope, limit, checkIds: input.checkIds });
    done.finally(() => revalidatePath(`/p/${projectId}`, "layout")).catch(() => {});
    return { id: runId, message: "Started." };
  });
}
export async function stopRunAction(projectId: string, runId: string) {
  return run(projectId, () => stopJudgeRun(projectId, runId));
}
