import Link from "next/link";
import { measureMetrics, MIN_N } from "@/analytics/metrics";
import { asRange, RANGE_LABEL } from "@/analytics/range";
import { Empty, PageHeader, Panel, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { RangePicker } from "../range-picker";
import { MetricBar, StatusBadge, targetText } from "./shared";
import { MetricSettingsForm } from "./settings-form";

export const dynamic = "force-dynamic";

export default async function MetricsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ range?: string }> }) {
  const { projectId } = await params;
  const range = asRange((await searchParams).range);
  const all = measureMetrics(projectId, range);
  const on = all.filter((m) => m.enabled);
  const ok = on.filter((m) => m.status === "ok").length;
  const below = on.filter((m) => m.status === "watch");
  const base = `/p/${projectId}/metrics`;
  const q = range === "all" ? "" : `?range=${range}`;

  return (
    <>
      <PageHeader title="Metrics" description={`The metrics you chose, against your targets, measured on real conversations (not test runs). A metric needs ${MIN_N} conversations before it is judged.`} />
      <div className="mb-6"><RangePicker base={base} range={range} /></div>

      <Tiles cols={3}>
        <Tile label="On target" value={ok} sub={`of ${on.length} metrics on`} tone={ok ? "ok" : undefined} />
        <Tile label="Below target" value={below.length} sub={below.length ? below.map((m) => m.def.name).join(", ") : "Nothing to act on"} tone={below.length ? "bad" : undefined} />
        <Tile label="Not judged yet" value={on.length - ok - below.length} sub={`Too few conversations or nothing to measure · ${RANGE_LABEL[range]}`} />
      </Tiles>

      {on.length === 0 ? (
        <div className="mt-9"><Empty title="Every metric is off.">Turn some on below.</Empty></div>
      ) : (
        <div className="mt-9 overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead>
              <tr className="text-left text-phx-muted border-b border-phx-line">
                <th className="py-2.5 pr-4 font-normal">Metric</th>
                <th className="py-2.5 pr-4 font-normal">Target</th>
                <th className="py-2.5 pr-4 font-normal w-80">Measured</th>
                <th className="py-2.5 font-normal text-right">Status</th>
              </tr>
            </thead>
            <tbody>
              {on.map((m) => (
                <tr key={m.def.id} className="border-b border-phx-line">
                  <td className="py-3 pr-4">
                    <Link href={`${base}/${m.def.id}${q}`} className="text-phx-fg hover:underline">{m.def.name}</Link>
                    <div className="text-xs text-phx-muted max-w-md">{m.def.description}</div>
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap text-phx-text">{targetText(m)}</td>
                  <td className="py-3 pr-4"><MetricBar m={m} /></td>
                  <td className="py-3 text-right whitespace-nowrap"><StatusBadge status={m.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SectionTitle>Choose your metrics</SectionTitle>
      <Panel>
        <MetricSettingsForm projectId={projectId} rows={all.map((m) => ({ id: m.def.id, name: m.def.name, unit: m.def.unit, dir: m.def.dir, enabled: m.enabled, target: m.target }))} />
      </Panel>
    </>
  );
}
