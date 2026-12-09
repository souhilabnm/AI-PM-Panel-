"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getProject } from "@/projects/registry";
import { removePrice, setPrice, type PriceInput } from "@/cost/edit";
import { saveMetricSettings } from "@/analytics/metrics";

type Result = { ok: true; message?: string } | { ok: false; error: string };

async function run(projectId: string, fn: () => string | void): Promise<Result> {
  if (!getProject(projectId)) return { ok: false, error: "Unknown project" };
  try {
    const message = fn() ?? undefined;
    revalidatePath(`/p/${projectId}`, "layout");
    return { ok: true, message };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input" };
    if (e instanceof Error) return { ok: false, error: e.message };
    throw e;
  }
}

export async function setPriceAction(projectId: string, input: PriceInput) {
  return run(projectId, () => {
    const r = setPrice(projectId, input);
    return `Price saved. ${r.priced} model calls priced, ${r.unpriced} unpriced.`;
  });
}

export async function removePriceAction(projectId: string, id: number) {
  return run(projectId, () => { removePrice(projectId, id); });
}

export async function saveMetricsAction(projectId: string, input: Record<string, { enabled: boolean; target: number }>) {
  return run(projectId, () => { saveMetricSettings(projectId, input); return "Metrics saved."; });
}
