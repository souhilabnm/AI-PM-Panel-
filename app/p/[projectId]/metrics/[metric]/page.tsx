import Link from "next/link";
import { notFound } from "next/navigation";
import { measureMetrics, metricDef, MIN_N } from "@/analytics/metrics";
import { asRange, RANGE_LABEL } from "@/analytics/range";
import { fmtValue } from "@/lib/format";
import { btn, PageHeader, Tile, Tiles } from "@/ui/ui";
import { MetricDaily } from "@/ui/charts";
import { RangePicker } from "../../range-picker";
import { StatusBadge, targetText } from "../shared";

export const dynamic = "force-dynamic";

export default async function MetricPage({ params, searchParams }: { params: Promise<{ projectId: string; metric: string }>; searchParams: Promise<{ range?: string }> }) {
  const { projectId, metric } = await params;
  if (!metricDef(metric)) notFound();
  const range = asRange((await searchParams).range);
  const m = measureMetrics(projectId, range).find((x) => x.def.id === metric)!;
  const base = `/p/${projectId}`;

  return (
    <>
      <PageHeader
        eyebrow={<Link href={`${base}/metrics${range === "all" ? "" : `?range=${range}`}`} className="hover:underline">← Metrics</Link>}
        title={m.def.name} badge={<StatusBadge status={m.status} />} description={m.def.description}
        right={m.def.href ? <Link href={`${base}/${m.def.href}`} className={btn.secondary}>See the conversations</Link> : null}
      />
      <div className="mb-6"><RangePicker base={`${base}/metrics/${metric}`} range={range} /></div>
      <Tiles cols={3}>
        <Tile label="Measured" value={fmtValue(m.value, m.def.unit)} tone={m.status === "ok" ? "ok" : m.status === "watch" ? "bad" : undefined} sub={RANGE_LABEL[range]} />
        <Tile label="Target" value={fmtValue(m.target, m.def.unit)} sub={`${targetText(m)}${m.enabled ? "" : " · this metric is off"}`} />
        <Tile label="Measured on" value={m.n} sub={m.n < MIN_N ? `${m.nUnit} · needs ${MIN_N} to judge` : m.nUnit} />
      </Tiles>
      <div className="mt-6">
        <MetricDaily title={`${m.def.name} by day`} subtitle="Red bars miss the target (dashed line). Hover a day for how many it is measured on."
          days={m.days} unit={m.def.unit} target={m.target} dir={m.def.dir} nUnit={m.nUnit} />
      </div>
    </>
  );
}
