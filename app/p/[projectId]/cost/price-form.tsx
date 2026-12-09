"use client";

import { useState, useTransition } from "react";
import { btn, field } from "@/ui/ui";
import { removePriceAction, setPriceAction } from "../analytics-actions";

export function PriceForm({ projectId, suggest }: { projectId: string; suggest: string[] }) {
  const [v, setV] = useState({ model: suggest[0] ?? "", input: "", output: "", cacheRead: "", cacheWrite: "", effectiveFrom: "2025-01-01" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => { setV({ ...v, [k]: e.target.value }); setMsg(null); };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await setPriceAction(projectId, { ...v, input: v.input as unknown as number, output: v.output as unknown as number, cacheRead: v.cacheRead as unknown as number, cacheWrite: v.cacheWrite as unknown as number });
          setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
          if (r.ok) setV({ ...v, input: "", output: "", cacheRead: "", cacheWrite: "" });
        });
      }}
      className="space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <L label="Model">
          <input list="unpriced-models" value={v.model} onChange={set("model")} required placeholder="e.g. acme-chat-large" className={`${field} w-full`} />
          <datalist id="unpriced-models">{suggest.map((m) => <option key={m} value={m} />)}</datalist>
        </L>
        <L label="Input, USD per 1M tokens"><input inputMode="decimal" value={v.input} onChange={set("input")} required className={`${field} w-full`} /></L>
        <L label="Output, USD per 1M tokens"><input inputMode="decimal" value={v.output} onChange={set("output")} required className={`${field} w-full`} /></L>
        <L label="Cache read (optional)"><input inputMode="decimal" value={v.cacheRead} onChange={set("cacheRead")} className={`${field} w-full`} /></L>
        <L label="Cache write (optional)"><input inputMode="decimal" value={v.cacheWrite} onChange={set("cacheWrite")} className={`${field} w-full`} /></L>
        <L label="Applies from"><input type="date" value={v.effectiveFrom} onChange={set("effectiveFrom")} required className={`${field} w-full`} /></L>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={btn.primary}>{pending ? "Saving…" : "Save price"}</button>
        <span className="text-xs text-phx-muted">Calls on or after this date are re-priced. Copy the rates from your provider&apos;s price page.</span>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-phx-ok" : "text-phx-bad"}`}>{msg.text}</p>}
    </form>
  );
}

export function RemovePrice({ projectId, id, model }: { projectId: string; id: number; model: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} className="text-xs text-phx-bad hover:underline disabled:opacity-40"
      onClick={() => { if (confirm(`Remove this price for ${model}? Its calls become unpriced again.`)) start(async () => { const r = await removePriceAction(projectId, id); if (!r.ok) alert(r.error); }); }}>
      Remove
    </button>
  );
}

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-xs text-phx-muted">{label}</span>{children}</label>;
}
