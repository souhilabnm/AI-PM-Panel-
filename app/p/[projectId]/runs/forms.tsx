"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { btn, field } from "@/ui/ui";
import { compareModelsAction, deleteTestSetAction, healthAction, saveEndpointOptionsAction, saveSimulatorAction, startTestRunAction, stopTestRunAction, uploadTestSetAction } from "../runs-actions";

type Msg = { ok: boolean; text: string } | null;
export const Note = ({ msg }: { msg: Msg }) => msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-phx-ok" : "text-phx-bad"}`}>{msg.text}</p>;
export function L({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-xs text-phx-muted">{label}</span>{children}{hint && <span className="block text-xs text-phx-muted">{hint}</span>}</label>;
}

export function HealthButton({ projectId }: { projectId: string }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <button type="button" disabled={pending} className={btn.secondary} onClick={() => start(async () => { const r = await healthAction(projectId); setMsg(r.ok ? { ok: true, text: r.message ?? "OK" } : { ok: false, text: r.error }); })}>{pending ? "Checking…" : "Check the link"}</button>
      <Note msg={msg} />
    </div>
  );
}

export function EndpointOptionsForm({ projectId, timeoutMs, gapMs }: { projectId: string; timeoutMs: number; gapMs: number }) {
  const [v, setV] = useState({ timeout: String(timeoutMs / 1000), gap: String(gapMs / 1000) });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveEndpointOptionsAction(projectId, { timeoutMs: Number(v.timeout) * 1000, gapMs: Number(v.gap) * 1000 }); setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error }); }); }}>
      <L label="Timeout per message, s"><input type="number" min={1} step="any" value={v.timeout} onChange={(e) => setV({ ...v, timeout: e.target.value })} className={`${field} w-32`} /></L>
      <L label="Wait between messages, s"><input type="number" min={0} step="any" value={v.gap} onChange={(e) => setV({ ...v, gap: e.target.value })} className={`${field} w-32`} /></L>
      <button disabled={pending} className={btn.secondary}>Save</button>
      <Note msg={msg} />
    </form>
  );
}

export function UploadTestSet({ projectId }: { projectId: string }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} className="space-y-3" action={(fd) => start(async () => { const r = await uploadTestSetAction(projectId, fd); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); if (r.ok) ref.current?.reset(); })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <L label="CSV file"><input type="file" name="file" accept=".csv,text/csv" required className="block w-full text-sm" /></L>
        <L label="Name (optional)" hint="A set with the same name is replaced."><input name="name" placeholder="the file name" className={`${field} w-full`} /></L>
      </div>
      <button disabled={pending} className={btn.primary}>{pending ? "Uploading…" : "Upload"}</button>
      <Note msg={msg} />
    </form>
  );
}

export function DeleteSet({ projectId, name }: { projectId: string; name: string }) {
  const [pending, start] = useTransition();
  return <button type="button" disabled={pending} className="text-xs text-phx-bad hover:underline disabled:opacity-40" onClick={() => { if (confirm(`Delete the test set “${name}”? Past runs keep their conversations.`)) start(async () => { await deleteTestSetAction(projectId, name); }); }}>Delete</button>;
}

export type ProviderInfo = { id: string; label: string; keyEnv: string; needsUrl: boolean };

export function SimulatorForm({ projectId, providers, current, keysPlace }: { keysPlace: string; projectId: string; providers: ProviderInfo[]; current: { provider: string; model: string; baseUrl?: string; keyEnv?: string } | null }) {
  const [v, setV] = useState({ provider: current?.provider ?? "", model: current?.model ?? "", baseUrl: current?.baseUrl ?? "", keyEnv: current?.keyEnv ?? "" });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const p = providers.find((x) => x.id === v.provider);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setV({ ...v, [k]: e.target.value }); setMsg(null); };
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveSimulatorAction(projectId, v); setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error }); }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <L label="Provider"><select value={v.provider} onChange={set("provider")} required className={`${field} w-full`}><option value="" disabled>Choose…</option>{providers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></L>
        <L label="Model id"><input value={v.model} onChange={set("model")} required className={`${field} w-full font-mono`} /></L>
        {p?.needsUrl && <L label="Base URL" hint="Empty for OpenAI."><input value={v.baseUrl} onChange={set("baseUrl")} placeholder="https://…/v1" className={`${field} w-full font-mono`} /></L>}
        {p && <L label="Key environment variable (optional)" hint={<>Default <code className="font-mono">{p.keyEnv}</code>, in {keysPlace}.</>}><input value={v.keyEnv} onChange={set("keyEnv")} placeholder={p.keyEnv} className={`${field} w-full font-mono`} /></L>}
      </div>
      <button disabled={pending} className={btn.primary}>{pending ? "Saving…" : "Save"}</button>
      <Note msg={msg} />
    </form>
  );
}

export function RunForm({ projectId, sets, canJudge, hasSimulator, blocked, compare }: {
  projectId: string; sets: { name: string; scripted: number; personas: number }[]; canJudge: boolean; hasSimulator: boolean; blocked: string | null; compare?: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState({ setName: sets[0]?.name ?? "", customer: "script" as "script" | "simulated", model: "", models: "", maxTurns: "6", judge: false });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  // A set uploaded after the form mounted: fall back to the first one.
  const setName = sets.some((s) => s.name === v.setName) ? v.setName : sets[0]?.name ?? "";
  const set = sets.find((s) => s.name === setName);
  const n = set ? (v.customer === "script" ? set.scripted : set.personas) : 0;
  const why = blocked ?? (!sets.length ? "Upload a test set first." : !n ? (v.customer === "script" ? "This set has no scripted case." : "This set has no case for a simulated customer.") : v.customer === "simulated" && !hasSimulator ? "Choose the simulated customer's model first." : null);
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const base = { setName, customer: v.customer, maxTurns: Number(v.maxTurns), judge: v.judge };
        const r = compare ? await compareModelsAction(projectId, { ...base, models: v.models.split("\n") }) : await startTestRunAction(projectId, { ...base, model: v.model });
        if (!r.ok) setMsg({ ok: false, text: r.error });
        else if (!compare && r.id) router.push(`runs/${r.id}`);
        else setMsg({ ok: true, text: r.message ?? "Started." });
      });
    }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <L label="Test set"><select value={setName} onChange={(e) => setV({ ...v, setName: e.target.value })} className={`${field} w-full`}>{sets.map((s) => <option key={s.name}>{s.name}</option>)}</select></L>
        <L label="Customer"><select value={v.customer} onChange={(e) => setV({ ...v, customer: e.target.value as "script" | "simulated" })} className={`${field} w-full`}>
          <option value="script">Scripted messages{set ? ` (${cases(set.scripted)})` : ""}</option><option value="simulated">Simulated customer{set ? ` (${cases(set.personas)})` : ""}</option>
        </select></L>
        {v.customer === "simulated" && <L label="Most turns per case"><input type="number" min={1} max={20} value={v.maxTurns} onChange={(e) => setV({ ...v, maxTurns: e.target.value })} className={`${field} w-full`} /></L>}
        {compare
          ? <div className="sm:col-span-3"><L label="Models to compare, one per line" hint="Sent to your bot as metadata.model (your bot must use it), or called directly with the OpenAI-compatible link. The panel never picks a model."><textarea rows={3} value={v.models} onChange={(e) => setV({ ...v, models: e.target.value })} required className={`${field} w-full font-mono`} /></L></div>
          : <L label="Model under test (optional)" hint="Empty: the bot's own model."><input value={v.model} onChange={(e) => setV({ ...v, model: e.target.value })} className={`${field} w-full font-mono`} /></L>}
      </div>
      <label className={`flex items-center gap-2 text-sm ${canJudge ? "" : "opacity-50"}`}>
        <input type="checkbox" checked={v.judge} disabled={!canJudge} onChange={(e) => setV({ ...v, judge: e.target.checked })} />
        Judge the replies with the active criteria {canJudge ? "" : "(set the judge model and a criterion first)"}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending || !!why} className={btn.primary}>{pending ? "Starting…" : compare ? "Compare" : "Start the run"}</button>
        <span className="text-xs text-phx-muted">{why ?? "Each case becomes a test conversation, kept apart from real ones."}</span>
      </div>
      <Note msg={msg} />
    </form>
  );
}

const cases = (n: number) => `${n} case${n === 1 ? "" : "s"}`;

export function LiveRefresh({ projectId, runId }: { projectId: string; runId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => { const t = setInterval(() => router.refresh(), 1500); return () => clearInterval(t); }, [router]);
  return runId ? <button type="button" disabled={pending} className={btn.small} onClick={() => start(async () => { await stopTestRunAction(projectId, runId); router.refresh(); })}>Stop</button> : null;
}
