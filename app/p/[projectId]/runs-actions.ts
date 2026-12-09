"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getProject } from "@/projects/registry";
import { healthCheck, saveEndpointOptions } from "@/endpoint";
import { deleteTestSet, saveTestSet } from "@/runs/testsets";
import { saveSimulatorSettings, startTestRun, stopTestRun, type RunInput } from "@/runs/engine";

type Result = { ok: true; message?: string; id?: string; ids?: string[] } | { ok: false; error: string };

async function run(projectId: string, fn: () => Promise<Omit<Extract<Result, { ok: true }>, "ok"> | void> | Omit<Extract<Result, { ok: true }>, "ok"> | void): Promise<Result> {
  if (!getProject(projectId)) return { ok: false, error: "Unknown project" };
  try {
    const r = (await fn()) ?? {};
    revalidatePath(`/p/${projectId}`, "layout");
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input" };
    if (e instanceof Error) return { ok: false, error: e.message };
    throw e;
  }
}

export async function healthAction(projectId: string) {
  return run(projectId, async () => {
    const h = await healthCheck(projectId);
    if (!h.ok) throw new Error(h.error);
    return { message: `The bot answered in ${h.latencyMs} ms: “${h.reply.slice(0, 160)}”` };
  });
}
export async function saveEndpointOptionsAction(projectId: string, input: { timeoutMs: number; gapMs: number }) {
  return run(projectId, () => { saveEndpointOptions(projectId, input); return { message: "Saved." }; });
}
export async function uploadTestSetAction(projectId: string, form: FormData) {
  return run(projectId, async () => {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new Error("Choose a CSV file");
    if (file.size > 5_000_000) throw new Error("The file is over 5 MB");
    const name = String(form.get("name") || file.name);
    const r = saveTestSet(projectId, name, await file.text());
    return { message: `${r.cases} case${r.cases === 1 ? "" : "s"} saved.${r.errors.length ? ` ${r.errors.length} row${r.errors.length === 1 ? "" : "s"} skipped: ${r.errors.slice(0, 3).map((e) => (e.line ? `line ${e.line}: ` : "") + e.message).join("; ")}` : ""}` };
  });
}
export async function deleteTestSetAction(projectId: string, name: string) {
  return run(projectId, () => deleteTestSet(projectId, name));
}
export async function saveSimulatorAction(projectId: string, input: unknown) {
  return run(projectId, () => { saveSimulatorSettings(projectId, input); return { message: "Saved." }; });
}
export async function startTestRunAction(projectId: string, input: RunInput) {
  return run(projectId, () => {
    const { runId, done } = startTestRun(projectId, input);
    done.finally(() => revalidatePath(`/p/${projectId}`, "layout")).catch(() => {});
    return { id: runId };
  });
}
/** Model comparison: one run per model, one after the other, on the same set. */
export async function compareModelsAction(projectId: string, input: Omit<RunInput, "model"> & { models: string[] }) {
  return run(projectId, () => {
    const models = [...new Set(input.models.map((m) => m.trim()).filter(Boolean))];
    if (models.length < 2) throw new Error("List at least two models to compare");
    if (models.length > 6) throw new Error("Compare at most 6 models at once");
    const ids: string[] = [];
    const first = startTestRun(projectId, { ...input, model: models[0] });
    ids.push(first.runId);
    (async () => {
      await first.done;
      for (const m of models.slice(1)) {
        try { await startTestRun(projectId, { ...input, model: m }).done; } catch { /* the error is on the run */ }
        revalidatePath(`/p/${projectId}`, "layout");
      }
    })().catch(() => {});
    return { ids, message: `Running ${models.length} models one after the other.` };
  });
}
export async function stopTestRunAction(projectId: string, runId: string) {
  return run(projectId, () => { stopTestRun(projectId, runId); });
}
