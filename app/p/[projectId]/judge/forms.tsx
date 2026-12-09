"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { btn, field } from "@/ui/ui";
import type { Question } from "@/review/questions";
import { addCriterionAction, deleteCriterionAction, saveJudgeAction, startRunAction, stopRunAction, toggleCriterionAction, updateCriterionAction } from "../judge-actions";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ msg }: { msg: Msg }) => msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-phx-ok" : "text-phx-bad"}`}>{msg.text}</p>;
function L({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-xs text-phx-muted">{label}</span>{children}{hint && <span className="block text-xs text-phx-muted">{hint}</span>}</label>;
}

export type ProviderInfo = { id: string; label: string; keyEnv: string; needsUrl: boolean; keySet: boolean };

export function JudgeModelForm({ projectId, providers, current, threshold, keysPlace }: {
  keysPlace: string;
  projectId: string; providers: ProviderInfo[]; current: { provider: string; model: string; baseUrl?: string; keyEnv?: string } | null; threshold: number;
}) {
  const [v, setV] = useState({ provider: current?.provider ?? "", model: current?.model ?? "", baseUrl: current?.baseUrl ?? "", keyEnv: current?.keyEnv ?? "", threshold: String(Math.round(threshold * 100)) });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const p = providers.find((x) => x.id === v.provider);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setV({ ...v, [k]: e.target.value }); setMsg(null); };
  const keyName = v.keyEnv || p?.keyEnv;
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(v.baseUrl);
  const keySet = p && (v.keyEnv ? (v.keyEnv === current?.keyEnv ? p.keySet : null) : p.keySet);

  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await saveJudgeAction(projectId, { model: { provider: v.provider, model: v.model, baseUrl: v.baseUrl, keyEnv: v.keyEnv }, threshold: Number(v.threshold) / 100 });
        setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
      });
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <L label="Provider">
          <select value={v.provider} onChange={set("provider")} required className={`${field} w-full`}>
            <option value="" disabled>Choose…</option>
            {providers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </L>
        <L label="Model id" hint="Exactly as your provider names it.">
          <input value={v.model} onChange={set("model")} required className={`${field} w-full font-mono`} />
        </L>
        {p?.needsUrl && (
          <L label="Base URL" hint="Leave empty for OpenAI. Any server with /chat/completions works: OpenRouter, Ollama, vLLM…">
            <input value={v.baseUrl} onChange={set("baseUrl")} placeholder="https://…/v1" className={`${field} w-full font-mono`} />
          </L>
        )}
        {p && (
          <L label="Key environment variable (optional)" hint={<>Reads the key from <code className="font-mono">{keyName}</code> in {keysPlace}. {local ? <span>Not needed for a local server.</span> : keySet === true ? <span className="text-phx-ok">Found.</span> : keySet === false ? <span className="text-phx-bad">Not set: add it and restart the panel.</span> : null}</>}>
            <input value={v.keyEnv} onChange={set("keyEnv")} placeholder={p.keyEnv} className={`${field} w-full font-mono`} />
          </L>
        )}
        <L label="Calibration threshold, %" hint="A criterion is trusted when it agrees with your reviews at least this often.">
          <input type="number" min={1} max={100} value={v.threshold} onChange={set("threshold")} required className={`${field} w-full`} />
        </L>
      </div>
      <button disabled={pending} className={btn.primary}>{pending ? "Saving…" : "Save"}</button>
      <Note msg={msg} />
    </form>
  );
}

export function CriterionForm({ projectId, questions, criterion, onDone }: {
  projectId: string; questions: Question[]; criterion?: { id: string; name: string; rubric: string; questionId: string | null }; onDone?: "reset" | "stay";
}) {
  const empty = { name: "", rubric: "", questionId: "" };
  const [v, setV] = useState(criterion ? { name: criterion.name, rubric: criterion.rubric, questionId: criterion.questionId ?? "" } : empty);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => { setV({ ...v, [k]: e.target.value }); setMsg(null); };
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = criterion ? await updateCriterionAction(projectId, criterion.id, v) : await addCriterionAction(projectId, v);
        setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
        if (r.ok && onDone !== "stay") setV(empty);
      });
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <L label="Name"><input value={v.name} onChange={set("name")} required className={`${field} w-full`} /></L>
        <L label="Compare with" hint="Your answers to this review question are the judge's answer key. Otherwise your overall pass / fail.">
          <select value={v.questionId} onChange={set("questionId")} className={`${field} w-full`}>
            <option value="">Overall pass / fail</option>
            {questions.map((q) => <option key={q.id} value={q.id}>{q.text}</option>)}
          </select>
        </L>
      </div>
      <L label="Rubric" hint="Say what passes and what fails, as you would brief a new reviewer. Your own failure reasons are added as examples.">
        <textarea rows={4} value={v.rubric} onChange={set("rubric")} required className={`${field} w-full`} />
      </L>
      {criterion && <p className="text-xs text-phx-muted">Changing the rubric or the question starts a new version: run calibration again.</p>}
      <button disabled={pending} className={btn.primary}>{pending ? "Saving…" : criterion ? "Save" : "Add criterion"}</button>
      <Note msg={msg} />
    </form>
  );
}

export function CriterionRowActions({ projectId, id, active }: { projectId: string; id: string; active: boolean }) {
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await fn(); if (!r.ok) alert(r.error); });
  return (
    <span className="inline-flex gap-3 text-xs">
      <button type="button" disabled={pending} className="text-phx-link hover:underline disabled:opacity-40" onClick={() => act(() => toggleCriterionAction(projectId, id, !active))}>{active ? "Turn off" : "Turn on"}</button>
      <button type="button" disabled={pending} className="text-phx-bad hover:underline disabled:opacity-40" onClick={() => { if (confirm("Delete this criterion? Its results stay in past runs.")) act(() => deleteCriterionAction(projectId, id)); }}>Delete</button>
    </span>
  );
}

export function RunForm({ projectId, ready, reviewed, unjudged, total }: { projectId: string; ready: string | null; reviewed: number; unjudged: number; total: number }) {
  const [scope, setScope] = useState<"reviewed" | "unjudged" | "all">("reviewed");
  const [limit, setLimit] = useState("50");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const count = { reviewed, unjudged, all: total }[scope];
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => { const r = await startRunAction(projectId, { scope, limit: Number(limit) }); setMsg(r.ok ? null : { ok: false, text: r.error }); });
    }}>
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <L label="Conversations">
          <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className={`${field} w-full`}>
            <option value="reviewed">The ones you reviewed ({reviewed}): calibration</option>
            <option value="unjudged">Not judged yet ({unjudged})</option>
            <option value="all">All, judged again ({total})</option>
          </select>
        </L>
        <L label="At most"><input type="number" min={1} max={500} value={limit} onChange={(e) => setLimit(e.target.value)} className={`${field} w-full`} /></L>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending || !!ready || !count} className={btn.primary}>{pending ? "Starting…" : "Run the judge"}</button>
        <span className="text-xs text-phx-muted">{ready ?? `${Math.min(count, Number(limit) || 0)} conversations × each active check. Every call is billed by your provider and shown in Cost under "judge".`}</span>
      </div>
      <Note msg={msg} />
    </form>
  );
}

/** Refreshes the page every 2 s while a run is going, and offers to stop it. */
export function RunLive({ projectId, runId }: { projectId: string; runId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => { const t = setInterval(() => router.refresh(), 2000); return () => clearInterval(t); }, [router]);
  return <button type="button" disabled={pending} className={btn.small} onClick={() => start(async () => { await stopRunAction(projectId, runId); router.refresh(); })}>Stop</button>;
}
