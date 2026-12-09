"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getProject } from "@/projects/registry";
import { addRule, deleteRule, setRuleActive, type RuleInput } from "@/guardrails/rules";
import { runGuardrailChecks } from "@/guardrails/check";
import { acceptProposal, rejectProposal, reopenProposal, type AcceptInput } from "@/setup/proposals";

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

export async function addRuleAction(projectId: string, input: RuleInput) {
  return run(projectId, () => { const r = addRule(projectId, input); const { hits } = runGuardrailChecks(projectId); return `Rule added (${r.id}). ${hits} hit${hits === 1 ? "" : "s"} across all rules.`; });
}
export async function toggleRuleAction(projectId: string, id: string, active: boolean) {
  return run(projectId, () => { setRuleActive(projectId, id, active); runGuardrailChecks(projectId); });
}
export async function deleteRuleAction(projectId: string, id: string) {
  return run(projectId, () => { deleteRule(projectId, id); runGuardrailChecks(projectId); });
}
export async function rerunChecksAction(projectId: string) {
  return run(projectId, () => { const { hits } = runGuardrailChecks(projectId); return `Checked again: ${hits} hit${hits === 1 ? "" : "s"}.`; });
}
export async function acceptProposalAction(projectId: string, id: string, edits: AcceptInput) {
  return run(projectId, () => {
    const num = (v: unknown) => (v === "" || v == null ? undefined : Number(v));
    acceptProposal(projectId, id, { ...edits, input: num(edits.input), output: num(edits.output) });
    if (id.startsWith("guardrail:")) runGuardrailChecks(projectId);
    return "Accepted.";
  });
}
export async function rejectProposalAction(projectId: string, id: string) {
  return run(projectId, () => rejectProposal(projectId, id));
}
export async function reopenProposalAction(projectId: string, id: string) {
  return run(projectId, () => reopenProposal(projectId, id));
}
