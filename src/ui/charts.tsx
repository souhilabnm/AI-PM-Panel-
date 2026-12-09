"use client";
/**
 * Console chart cards (ported from the original panel's daily cost chart): title, grey subtitle, chart / table toggle,
 * legend below, hover read-out in the top right corner. Plain SVG, no chart library.
 */
import { useState } from "react";
import { fmtDay, fmtValue, type Unit } from "@/lib/format";

export const SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const GRID = "#efeee9";
const MUTED = "#7a7a74";

type Day = { date: string; values: Record<string, number> };
type Series = { key: string; label: string; color?: string };

function niceMax(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Short axis label: "$0.002", "40%", "3 s", "12". */
function axis(v: number, unit: Unit | "count") {
  if (unit === "count") return Number.isInteger(v) ? String(v) : v.toFixed(1);
  if (unit === "usd") return v === 0 ? "$0" : v < 0.01 ? `$${+v.toPrecision(2)}` : v < 10 ? `$${v.toFixed(2)}` : `$${v.toFixed(0)}`;
  return fmtValue(v, unit);
}

function ViewToggle({ view, setView }: { view: "chart" | "table"; setView: (v: "chart" | "table") => void }) {
  const icon = (v: "chart" | "table", path: React.ReactNode, label: string) => (
    <button type="button" onClick={() => setView(v)} aria-pressed={view === v} aria-label={label} title={label}
      className={`w-7 h-7 grid place-items-center rounded-md ${view === v ? "bg-phx-hover text-phx-fg" : "text-phx-muted hover:text-phx-fg"}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden>{path}</svg>
    </button>
  );
  return (
    <div className="flex gap-0.5">
      {icon("chart", <><path d="M3 3v18h18" /><path d="m7 15 4-4 3 3 5-6" /></>, "Chart")}
      {icon("table", <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M3 15h18" /><path d="M9 4v16" /></>, "Table")}
    </div>
  );
}

function Card({ title, subtitle, view, setView, children }: { title: string; subtitle?: string; view: "chart" | "table"; setView: (v: "chart" | "table") => void; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-phx-line bg-phx-bg px-5 pt-4 pb-4">
      <div className="flex items-start gap-2 mb-3">
        <div className="flex-1 min-w-0">
          <div className="text-[15px] text-phx-fg">{title}</div>
          {subtitle && <div className="text-sm text-phx-muted">{subtitle}</div>}
        </div>
        <ViewToggle view={view} setView={setView} />
      </div>
      {children}
    </div>
  );
}

/** Stacked bars per day (cost by model, conversations by review label). */
export function StackedDaily({ title, subtitle, days, series, unit, empty = "Nothing in this range." }: {
  title: string; subtitle?: string; days: Day[]; series: Series[]; unit: Unit | "count"; empty?: string;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [hover, setHover] = useState<number | null>(null);
  const color = new Map(series.map((s, i) => [s.key, s.color ?? SERIES[i % SERIES.length]]));
  const totals = days.map((d) => Object.values(d.values).reduce((a, v) => a + v, 0));
  const nice = niceMax(Math.max(unit === "count" ? 1 : 0.0001, ...totals));
  const W = 720, H = 220, L = 48, R = 8, T = 10, B = 26;
  const band = (W - L - R) / Math.max(1, days.length);
  const bw = Math.max(2, Math.min(22, band * 0.6));
  const sy = (v: number) => T + (1 - v / nice) * (H - T - B);
  const every = Math.max(1, Math.ceil(days.length / 6));
  const h = hover != null ? days[hover] : null;
  const fmt = (v: number) => (unit === "count" ? String(v) : fmtValue(v, unit));
  const hasData = totals.some((t) => t > 0);

  return (
    <Card title={title} subtitle={subtitle} view={view} setView={setView}>
      {!hasData ? (
        <div className="h-40 grid place-items-center text-sm text-phx-muted">{empty}</div>
      ) : view === "chart" ? (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${title}: stacked bar chart by day`}>
            {[0, nice / 2, nice].map((v, i) => (
              <g key={i}>
                <line x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} stroke={GRID} />
                <text x={L - 8} y={sy(v) + 3} fontSize={10} textAnchor="end" fill={MUTED}>{axis(v, unit)}</text>
              </g>
            ))}
            {days.map((d, i) => {
              const x = L + band * i + (band - bw) / 2;
              let acc = 0;
              return (
                <g key={d.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} opacity={hover != null && hover !== i ? 0.55 : 1}>
                  {series.map((s) => {
                    const v = d.values[s.key] ?? 0;
                    if (!v) return null;
                    const y0 = sy(acc), y1 = sy(acc + v);
                    acc += v;
                    return <rect key={s.key} x={x} y={y1} width={bw} height={Math.max(1, y0 - y1)} fill={color.get(s.key)} rx={1.5} />;
                  })}
                  {(i % every === 0 || i === days.length - 1) && <text x={x + bw / 2} y={H - 8} fontSize={10} textAnchor="middle" fill={MUTED}>{fmtDay(d.date)}</text>}
                  <rect x={L + band * i} y={T} width={band} height={H - T - B} fill="transparent" />
                </g>
              );
            })}
          </svg>
          {h && (
            <div className="absolute top-2 right-2 z-10 rounded-lg border border-phx-line bg-phx-bg shadow-lg px-3 py-2 text-xs pointer-events-none min-w-44">
              <div className="text-phx-muted mb-1">{fmtDay(h.date)}</div>
              {series.filter((s) => h.values[s.key]).map((s) => (
                <div key={s.key} className="flex items-center gap-2 py-0.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: color.get(s.key) }} />
                  <span className="flex-1 text-phx-text">{s.label}</span>
                  <span className="tabular-nums text-phx-fg">{fmt(h.values[s.key])}</span>
                </div>
              ))}
              {!Object.values(h.values).some(Boolean) && <div className="text-phx-muted">Nothing</div>}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-phx-text">
            {series.map((s) => <span key={s.key} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: color.get(s.key) }} />{s.label}</span>)}
          </div>
        </div>
      ) : (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-phx-bg">
              <tr className="text-left text-phx-muted border-b border-phx-line">
                <th className="py-2 pr-4 font-normal">Day</th>
                {series.map((s) => <th key={s.key} className="py-2 pr-4 font-normal text-right">{s.label}</th>)}
                <th className="py-2 font-normal text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d, i) => totals[i] > 0 && (
                <tr key={d.date} className="border-b border-phx-line">
                  <td className="py-2 pr-4">{fmtDay(d.date)}</td>
                  {series.map((s) => <td key={s.key} className="py-2 pr-4 text-right tabular-nums text-phx-text">{d.values[s.key] ? fmt(d.values[s.key]) : "—"}</td>)}
                  <td className="py-2 text-right tabular-nums">{fmt(totals[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/**
 * One metric per day against its target: a bar per day (navy when on target, red when it misses),
 * the target as a dashed red line. Days with nothing measured stay empty.
 */
export function MetricDaily({ title, subtitle, days, unit, target, dir, nUnit }: {
  title: string; subtitle?: string; days: { date: string; value: number | null; n: number }[];
  unit: Unit; target: number; dir: "min" | "max"; nUnit: string;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [hover, setHover] = useState<number | null>(null);
  const vals = days.map((d) => d.value ?? 0);
  const nice = unit === "pct" ? 1 : niceMax(Math.max(target * 1.25, ...vals, unit === "usd" ? 0.0001 : 1));
  const W = 720, H = 200, L = 52, R = 8, T = 10, B = 26;
  const band = (W - L - R) / Math.max(1, days.length);
  const bw = Math.max(2, Math.min(22, band * 0.6));
  const sy = (v: number) => T + (1 - v / nice) * (H - T - B);
  const every = Math.max(1, Math.ceil(days.length / 6));
  const h = hover != null ? days[hover] : null;
  const ok = (v: number) => (dir === "min" ? v >= target : v <= target);
  const hasData = days.some((d) => d.value != null);

  return (
    <Card title={title} subtitle={subtitle} view={view} setView={setView}>
      {!hasData ? (
        <div className="h-40 grid place-items-center text-sm text-phx-muted">Nothing measured in this range.</div>
      ) : view === "chart" ? (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${title} by day, against the target`}>
            {[0, nice / 2, nice].map((v, i) => (
              <g key={i}>
                <line x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} stroke={GRID} />
                <text x={L - 8} y={sy(v) + 3} fontSize={10} textAnchor="end" fill={MUTED}>{axis(v, unit)}</text>
              </g>
            ))}
            {days.map((d, i) => {
              const x = L + band * i + (band - bw) / 2;
              return (
                <g key={d.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} opacity={hover != null && hover !== i ? 0.55 : 1}>
                  {d.value != null && <rect x={x} y={sy(d.value)} width={bw} height={Math.max(1.5, sy(0) - sy(d.value))} fill={ok(d.value) ? "#323559" : "#d03a2b"} rx={1.5} />}
                  {(i % every === 0 || i === days.length - 1) && <text x={x + bw / 2} y={H - 8} fontSize={10} textAnchor="middle" fill={MUTED}>{fmtDay(d.date)}</text>}
                  <rect x={L + band * i} y={T} width={band} height={H - T - B} fill="transparent" />
                </g>
              );
            })}
            <line x1={L} x2={W - R} y1={sy(Math.min(target, nice))} y2={sy(Math.min(target, nice))} stroke="#d03a2b" strokeDasharray="4 4" />
            <text x={W - R} y={sy(Math.min(target, nice)) - 4} fontSize={10} textAnchor="end" fill="#d03a2b">target {fmtValue(target, unit)}</text>
          </svg>
          {h && (
            <div className="absolute top-2 left-14 z-10 rounded-lg border border-phx-line bg-phx-bg shadow-lg px-3 py-2 text-xs pointer-events-none min-w-36">
              <div className="text-phx-muted mb-1">{fmtDay(h.date)}</div>
              <div className="tabular-nums text-phx-fg">{fmtValue(h.value, unit)}</div>
              <div className="text-phx-muted">{h.n} {nUnit}</div>
            </div>
          )}
        </div>
      ) : (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-phx-bg">
              <tr className="text-left text-phx-muted border-b border-phx-line">
                <th className="py-2 pr-4 font-normal">Day</th>
                <th className="py-2 pr-4 font-normal text-right">Value</th>
                <th className="py-2 font-normal text-right">Measured on</th>
              </tr>
            </thead>
            <tbody>
              {days.filter((d) => d.n > 0).map((d) => (
                <tr key={d.date} className="border-b border-phx-line">
                  <td className="py-2 pr-4">{fmtDay(d.date)}</td>
                  <td className={`py-2 pr-4 text-right tabular-nums ${d.value != null && !ok(d.value) ? "text-phx-bad" : ""}`}>{fmtValue(d.value, unit)}</td>
                  <td className="py-2 text-right tabular-nums text-phx-muted">{d.n} {nUnit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
