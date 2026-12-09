"use client";
/** Turn metrics on or off and set their targets. Percent metrics are typed as percents and stored as shares. */
import { useState, useTransition } from "react";
import { btn } from "@/ui/ui";
import { saveMetricsAction } from "../analytics-actions";

type Row = { id: string; name: string; unit: "pct" | "usd" | "ms" | "num"; dir: "min" | "max"; enabled: boolean; target: number };
const SUFFIX = { pct: "%", usd: "USD", ms: "ms", num: "" };
const toInput = (r: Row) => String(r.unit === "pct" ? +(r.target * 100).toFixed(4) : r.target);

export function MetricSettingsForm({ projectId, rows }: { projectId: string; rows: Row[] }) {
  const [state, setState] = useState(rows.map((r) => ({ ...r, text: toInput(r) })));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const dirty = state.some((s, i) => s.enabled !== rows[i].enabled || s.text !== toInput(rows[i]));

  function save() {
    const out: Record<string, { enabled: boolean; target: number }> = {};
    for (const s of state) {
      const n = Number(s.text.replace(",", "."));
      if (s.text.trim() === "" || !Number.isFinite(n)) { setMsg({ ok: false, text: `${s.name}: type a number for the target` }); return; }
      out[s.id] = { enabled: s.enabled, target: s.unit === "pct" ? n / 100 : n };
    }
    start(async () => {
      const r = await saveMetricsAction(projectId, out);
      setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
    });
  }

  return (
    <div className="space-y-3 text-sm">
      <ul className="divide-y divide-phx-line">
        {state.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <label className="flex flex-1 min-w-52 items-center gap-2.5 cursor-pointer">
              <input type="checkbox" checked={s.enabled} onChange={(e) => { setState(state.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x))); setMsg(null); }} className="accent-[#323559] w-4 h-4" />
              <span className={s.enabled ? "text-phx-fg" : "text-phx-muted"}>{s.name}</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-phx-muted">
              {s.dir === "min" ? "at least" : "at most"}
              <input value={s.text} inputMode="decimal" aria-label={`${s.name} target`} onChange={(e) => { setState(state.map((x, j) => (j === i ? { ...x, text: e.target.value } : x))); setMsg(null); }}
                className="w-24 rounded-lg border border-phx-line bg-phx-bg px-2 py-1 text-right text-sm text-phx-fg tabular-nums focus:outline-none focus:border-phx-brand" />
              <span className="w-8">{SUFFIX[s.unit]}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={pending || !dirty} className={btn.primary}>{pending ? "Saving…" : "Save metrics"}</button>
        {msg && <span role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-phx-ok" : "text-phx-bad"}>{msg.text}</span>}
      </div>
    </div>
  );
}
