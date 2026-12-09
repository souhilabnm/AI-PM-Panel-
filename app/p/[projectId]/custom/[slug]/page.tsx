/** A page the PM (or Claude Code) added in custom/pages/<slug>.yaml (spec §20). */
import { notFound } from "next/navigation";
import { loadCustom, runWidget, type Widget } from "@/custom/store";
import { Banner, PageHeader, Panel, Tile, Tiles } from "@/ui/ui";
import { StackedDaily } from "@/ui/charts";
import { fmtUsd } from "@/lib/format";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => (v == null ? "—" : typeof v === "number" ? (Number.isInteger(v) ? v.toLocaleString("en") : v.toFixed(3)) : String(v));

export default async function CustomPage({ params }: { params: Promise<{ projectId: string; slug: string }> }) {
  const { projectId, slug } = await params;
  const page = loadCustom(projectId).pages.find((p) => p.slug === slug);
  if (!page) notFound();
  const tiles = page.widgets.filter((w) => w.type === "tile");
  const rest = page.widgets.filter((w) => w.type !== "tile");
  return (
    <>
      <PageHeader title={page.title} eyebrow="Custom page" description={page.description} />
      {tiles.length > 0 && (
        <Tiles cols={Math.min(5, Math.max(2, tiles.length)) as 2 | 3 | 4 | 5}>
          {tiles.map((w, i) => {
            if (w.type !== "tile") return null;
            const d = runWidget(projectId, w.sql, 1);
            const v = d.rows[0]?.[d.columns[0]];
            const shown = d.error ? "error" : typeof v === "number" ? (w.format === "percent" ? `${Math.round(v * 100)}%` : w.format === "usd" ? fmtUsd(v) : cell(v)) : cell(v);
            return <Tile key={i} label={w.title} value={shown} sub={d.error ?? w.note} tone={d.error ? "bad" : undefined} />;
          })}
        </Tiles>
      )}
      <div className="mt-6 space-y-6">{rest.map((w, i) => <WidgetView key={i} projectId={projectId} w={w} />)}</div>
    </>
  );
}

function WidgetView({ projectId, w }: { projectId: string; w: Widget }) {
  if (w.type === "text") return <Panel title={w.title}><p className="whitespace-pre-line text-sm text-phx-text">{w.text}</p></Panel>;
  if (w.type === "tile") return null;
  const d = runWidget(projectId, w.sql, w.type === "table" ? (w.limit ?? 100) : 200);
  if (d.error) return <Banner>{w.title}: {d.error}</Banner>;
  const [k, v] = d.columns;
  if (w.type === "line") {
    const days = d.rows.map((r) => ({ date: String(r[k]).slice(0, 10), values: { value: Number(r[v]) || 0 } }));
    return <StackedDaily title={w.title} subtitle={w.note} unit="count" days={days} series={[{ key: "value", label: v ?? "value" }]} />;
  }
  if (w.type === "bar") {
    const max = Math.max(1, ...d.rows.map((r) => Number(r[v]) || 0));
    return (
      <Panel title={w.title}>
        {w.note && <p className="mb-3 text-xs text-phx-muted">{w.note}</p>}
        {d.rows.length === 0 ? <p className="text-sm text-phx-muted">No data yet.</p> : (
          <ul className="space-y-1.5 text-sm">
            {d.rows.map((r, i) => (
              <li key={i} className="grid grid-cols-[minmax(6rem,14rem)_1fr_4rem] items-center gap-3">
                <span className="truncate text-phx-text">{cell(r[k])}</span>
                <span className="h-2.5 rounded-full bg-phx-tile"><span className="block h-full rounded-full bg-phx-brand" style={{ width: `${(100 * (Number(r[v]) || 0)) / max}%` }} /></span>
                <span className="text-right tabular-nums text-phx-fg">{cell(r[v])}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );
  }
  return (
    <Panel title={w.title} right={d.truncated ? <span className="text-xs text-phx-muted">first {d.rows.length} rows</span> : undefined}>
      {w.note && <p className="mb-3 text-xs text-phx-muted">{w.note}</p>}
      {d.rows.length === 0 ? <p className="text-sm text-phx-muted">No rows.</p> : (
        <div className="overflow-x-auto rounded-lg border border-phx-line">
          <table className="w-full text-sm">
            <thead className="text-left text-phx-muted"><tr className="border-b border-phx-line">{d.columns.map((c) => <th key={c} className="py-2 px-3 font-normal">{c}</th>)}</tr></thead>
            <tbody className="divide-y divide-phx-line">{d.rows.map((r, i) => <tr key={i}>{d.columns.map((c) => <td key={c} className="py-2 px-3 align-top max-w-md truncate">{cell(r[c])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
