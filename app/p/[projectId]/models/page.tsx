import Link from "next/link";
import { getProject } from "@/projects/registry";
import { endpointOf } from "@/endpoint";
import { testSets } from "@/runs/testsets";
import { simulatorSettings, testRuns } from "@/runs/engine";
import { activeChecks, judgeSettings } from "@/evals/judge";
import { Badge, Empty, PageHeader, Panel, SectionTitle } from "@/ui/ui";
import { fmtDate, fmtMs, fmtUsd } from "@/lib/format";
import { LiveRefresh, RunForm } from "../runs/forms";
import { pct } from "../judge/shared";

export const dynamic = "force-dynamic";

export default async function ModelsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ set?: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  const sets = testSets(projectId);
  const runs = testRuns(projectId);
  const live = runs.some((r) => r.status === "running");
  const ep = endpointOf(projectId);
  const canJudge = !!judgeSettings(projectId).model && activeChecks(projectId).length > 0;

  // Latest finished run per (test set, model).
  const latest = new Map<string, (typeof runs)[number]>();
  for (const r of runs) {
    if (r.status !== "done") continue;
    const k = `${r.summary.setName}|${r.model}`;
    if (!latest.has(k)) latest.set(k, r);
  }
  const bySet = new Map<string, (typeof runs)[number][]>();
  for (const r of latest.values()) bySet.set(r.summary.setName, [...(bySet.get(r.summary.setName) ?? []), r]);
  const setNames = [...bySet.keys()].sort();
  const chosen = (await searchParams).set;
  const shown = chosen && bySet.has(chosen) ? chosen : setNames.find((s) => bySet.get(s)!.length > 1) ?? setNames[0];
  const rows = (bySet.get(shown ?? "") ?? []).sort((a, b) => (b.report.quality ?? -1) - (a.report.quality ?? -1));

  return (
    <>
      <PageHeader title="Models" description="Compare models on the same test set: quality, cost per case and reply time side by side. The panel shows the data; the choice is yours." />
      {live && <LiveRefresh projectId={projectId} />}

      <SectionTitle>Compare</SectionTitle>
      {setNames.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2 text-sm">
          <span className="text-phx-muted">Test set</span>
          {setNames.map((s) => <Link key={s} href={`?set=${encodeURIComponent(s)}`} className={`rounded-md px-2 py-0.5 ${s === shown ? "bg-phx-brand text-white" : "bg-phx-hover text-phx-text"}`}>{s}</Link>)}
        </div>
      )}
      {rows.length ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-phx-muted text-left"><tr className="border-b border-phx-line">
                <th className="py-2 pr-4 font-normal">Model</th><th className="py-2 pr-4 font-normal text-right">Judge pass</th><th className="py-2 pr-4 font-normal text-right">Completed</th>
                <th className="py-2 pr-4 font-normal text-right">Reply p95</th><th className="py-2 pr-4 font-normal text-right">Cost per case</th><th className="py-2 font-normal">Run</th>
              </tr></thead>
              <tbody className="divide-y divide-phx-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-4 font-mono text-[12.5px]">{r.model}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{pct(r.report.quality)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{r.report.completed} / {r.report.cases}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{fmtMs(r.report.latencyP95)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{r.report.costPerCase == null ? <span className="text-phx-muted" title="The bot's endpoint does not return tokens">unknown</span> : fmtUsd(r.report.costPerCase)}</td>
                    <td className="py-2.5"><Link href={`${base}/runs/${r.id}`} className="text-xs text-phx-link underline underline-offset-2">{fmtDate(r.startedAt, project.timezone)}</Link> {r.customer === "simulated" && <Badge>simulated</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Scatter rows={rows.map((r) => ({ model: r.model ?? "", q: r.report.quality, x: r.report.costPerCase ?? r.report.latencyP95, unit: r.report.costPerCase != null ? "usd" : "ms" }))} />
          {rows.some((r) => r.report.quality == null) && <p className="mt-2 text-xs text-phx-muted">Runs without a judge have no pass rate: tick &ldquo;Judge the replies&rdquo; to compare quality.</p>}
        </>
      ) : <Empty title="Nothing to compare yet">Run the same test set with two or more models below. Each model&apos;s latest finished run is shown.</Empty>}

      <SectionTitle>Run a comparison</SectionTitle>
      <Panel><div className="p-4"><RunForm projectId={projectId} sets={sets} canJudge={canJudge} hasSimulator={!!simulatorSettings(projectId)} blocked={!ep ? "Link your chatbot first (Test runs page)." : live ? "A run is going." : null} compare /></div></Panel>
    </>
  );
}

/** Quality against cost per case (or reply time when cost is unknown). Points only: no "best" is marked. */
function Scatter({ rows }: { rows: { model: string; q: number | null; x: number | null; unit: string }[] }) {
  const pts = rows.filter((r) => r.q != null && r.x != null);
  if (pts.length < 2 || new Set(pts.map((p) => p.unit)).size > 1) return null;
  const W = 640, H = 260, P = { l: 48, r: 16, t: 16, b: 36 };
  const maxX = Math.max(...pts.map((p) => p.x!)) * 1.15 || 1;
  const sx = (v: number) => P.l + (v / maxX) * (W - P.l - P.r);
  const sy = (v: number) => H - P.b - v * (H - P.t - P.b);
  const unit = pts[0].unit;
  const fmt = (v: number) => (unit === "usd" ? fmtUsd(v) : fmtMs(v));
  return (
    <figure className="mt-6 rounded-xl border border-phx-line p-4">
      <figcaption className="text-sm text-phx-fg">Quality against {unit === "usd" ? "cost per case" : "reply time (p95)"}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full h-auto" role="img" aria-label="Judge pass rate against cost per model">
        {[0, 0.25, 0.5, 0.75, 1].map((v) => <g key={v}><line x1={P.l} x2={W - P.r} y1={sy(v)} y2={sy(v)} stroke="var(--color-phx-line)" /><text x={P.l - 6} y={sy(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-phx-muted)">{Math.round(v * 100)}%</text></g>)}
        {[0, 0.5, 1].map((f) => <text key={f} x={sx(f * maxX)} y={H - P.b + 18} textAnchor="middle" fontSize="11" fill="var(--color-phx-muted)">{fmt(f * maxX)}</text>)}
        {pts.map((p) => (
          <g key={p.model}>
            <circle cx={sx(p.x!)} cy={sy(p.q!)} r={6} fill="var(--color-phx-brand)" />
            <text x={sx(p.x!) + 9} y={sy(p.q!) + 4} fontSize="11" fill="var(--color-phx-fg)">{p.model}</text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
