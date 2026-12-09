"use client";

import { useState, useTransition } from "react";
import { btn, field } from "@/ui/ui";
import type { Proposal } from "@/setup/proposals";
import { acceptProposalAction, rejectProposalAction, reopenProposalAction } from "../config-actions";

const ROLES = ["chatbot", "rewrite", "router", "judge", "simulated_customer", "embedding", "other"];

export function ProposalCard({ projectId, p }: { projectId: string; p: Proposal }) {
  const [v, setV] = useState<Record<string, string>>((): Record<string, string> =>
    p.kind === "role" ? { role: p.suggested } : p.kind === "guardrail" ? { rule: p.rule } : p.kind === "criterion" ? { name: p.name, rubric: p.rubric } : p.kind === "price" ? { input: "", output: "", effectiveFrom: "2000-01-01" } : {});
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => { setV({ ...v, [k]: e.target.value }); setErr(null); };
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await fn(); if (!r.ok) setErr(r.error ?? "Failed"); });

  return (
    <div className="rounded-xl border border-phx-line p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-medium text-phx-fg">{head(p)}</span>
        <span className="text-xs text-phx-muted">{sub(p)}</span>
      </div>

      {(p.kind === "guardrail" || p.kind === "criterion") && (
        <blockquote className="mt-2 border-s-2 border-phx-mint ps-3 text-sm text-phx-text">From your prompt: “{p.source}”</blockquote>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {p.kind === "price" && <>
          <L label="Input, USD per 1M tokens"><input inputMode="decimal" value={v.input} onChange={set("input")} className={`${field} w-full`} /></L>
          <L label="Output, USD per 1M tokens"><input inputMode="decimal" value={v.output} onChange={set("output")} className={`${field} w-full`} /></L>
          <L label="Applies from"><input type="date" value={v.effectiveFrom} onChange={set("effectiveFrom")} className={`${field} w-full`} /></L>
        </>}
        {p.kind === "role" && (
          <L label="Role"><select value={v.role} onChange={set("role")} className={`${field} w-full`}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></L>
        )}
        {p.kind === "guardrail" && <div className="sm:col-span-3"><L label="Rule (checked on the bot's replies by a judge model)"><textarea rows={2} value={v.rule} onChange={set("rule")} className={`${field} w-full`} /></L></div>}
        {p.kind === "criterion" && <>
          <L label="Name"><input value={v.name} onChange={set("name")} className={`${field} w-full`} /></L>
          <div className="sm:col-span-2"><L label="Rubric"><textarea rows={2} value={v.rubric} onChange={set("rubric")} className={`${field} w-full`} /></L></div>
        </>}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending} className={btn.primary} onClick={() => act(() => acceptProposalAction(projectId, p.id, v as never))}>{pending ? "Saving…" : "Accept"}</button>
        <button type="button" disabled={pending} className={btn.secondary} onClick={() => act(() => rejectProposalAction(projectId, p.id))}>Reject</button>
        {err && <span role="alert" className="text-sm text-phx-bad">{err}</span>}
      </div>
    </div>
  );
}

export function ReopenButton({ projectId, id }: { projectId: string; id: string }) {
  const [pending, start] = useTransition();
  return <button type="button" disabled={pending} className="text-xs text-phx-link hover:underline disabled:opacity-40" onClick={() => start(async () => { await reopenProposalAction(projectId, id); })}>Reopen</button>;
}

function head(p: Proposal) {
  if (p.kind === "price") return `Price for ${p.model}`;
  if (p.kind === "role") return `Role for ${p.model}`;
  if (p.kind === "outcome") return `Outcome “${p.value}”`;
  if (p.kind === "guardrail") return "Guardrail check";
  return "Judge criterion";
}
function sub(p: Proposal) {
  if (p.kind === "price" || p.kind === "role") return `${p.calls} call${p.calls === 1 ? "" : "s"}`;
  if (p.kind === "outcome") return `${p.conversations} conversation${p.conversations === 1 ? "" : "s"} · accept to treat it as a known outcome`;
  return "suggestion";
}
function L({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-xs text-phx-muted">{label}</span>{children}</label>;
}
