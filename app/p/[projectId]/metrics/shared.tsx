import { MIN_N, type MetricResult, type Status } from "@/analytics/metrics";
import { fmtValue } from "@/lib/format";
import { TargetBar, TitleBadge } from "@/ui/ui";

export function StatusBadge({ status }: { status: Status }) {
  if (status === "ok") return <TitleBadge tone="ok">On target</TitleBadge>;
  if (status === "watch") return <TitleBadge tone="bad">Below target</TitleBadge>;
  if (status === "few") return <TitleBadge>Too few to judge</TitleBadge>;
  return <TitleBadge>Not measured</TitleBadge>;
}

export const targetText = (m: MetricResult) => `${m.def.dir === "min" ? "at least" : "at most"} ${fmtValue(m.target, m.def.unit)}`;

/** The measured value against its target line, or why there is none. */
export function MetricBar({ m }: { m: MetricResult }) {
  if (m.value == null) return <span className="text-xs text-phx-muted">{m.def.id === "over_cap_rate" ? "No cost cap in bot.yaml" : "Nothing to measure yet"}</span>;
  const label = `${fmtValue(m.value, m.def.unit)} · ${m.n} ${m.nUnit}`;
  if (m.status === "few") return <span className="text-xs tabular-nums text-phx-text">{label} <span className="text-phx-muted">· needs {MIN_N}</span></span>;
  return <TargetBar value={m.value} target={m.target} dir={m.def.dir} max={m.def.unit === "pct" ? 1 : Math.max(m.target * 2, m.value)} label={label} />;
}
