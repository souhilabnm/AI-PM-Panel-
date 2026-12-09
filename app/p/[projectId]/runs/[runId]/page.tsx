import Link from "next/link";
import { notFound } from "next/navigation";
import { getProject } from "@/projects/registry";
import { runCases, testRuns } from "@/runs/engine";
import { listCriteria } from "@/evals/criteria";
import { Badge, PageHeader, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { fmtDate, fmtMs, fmtUsd } from "@/lib/format";
import { LiveRefresh } from "../forms";
import { pct } from "../../judge/shared";
import { STATUS_TONE } from "../shared";

export const dynamic = "force-dynamic";

export default async function RunPage({ params }: { params: Promise<{ projectId: string; runId: string }> }) {
  const { projectId, runId } = await params;
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  const r = testRuns(projectId).find((x) => x.id === runId);
  if (!r) notFound();
  const cases = runCases(projectId, runId);
  const rep = r.report;
  const names = new Map(listCriteria(projectId).map((c) => [`judge:${c.id}`, c.name]));
  const checkName = (id: string) => names.get(id) ?? id.replace(/^judge-rule:[^:]+:/, "").replace(/^judge:/, "");

  return (
    <>
      <PageHeader eyebrow={<Link href={`${base}/runs`} className="hover:underline">← Test runs</Link>}
        title={`${r.summary.setName} · ${r.model}`}
        badge={<Badge tone={STATUS_TONE[r.status as keyof typeof STATUS_TONE] ?? "neutral"}>{r.status}</Badge>}
        right={r.status === "running" ? <LiveRefresh projectId={projectId} runId={r.id} /> : undefined}
        description={`${r.customer === "simulated" ? `Simulated customer (${r.customerModel})` : "Scripted messages"} · started ${fmtDate(r.startedAt, project.timezone)}${r.promptVersion ? ` · prompt ${r.promptVersion}` : ""}`} />
      {r.summary.error && <p className="mb-4 text-sm text-phx-bad">{r.summary.error}</p>}

      <Tiles cols={4}>
        <Tile label="Completed" value={`${rep.completed} / ${r.total}`} sub={rep.errors ? `${rep.errors} with an error` : `${rep.turns} messages`} tone={rep.errors ? "bad" : undefined} />
        <Tile label="Judge pass rate" value={pct(rep.quality)} sub={rep.checks.length ? "average over the checks" : r.summary.judge ? "judging…" : "not judged"} />
        <Tile label="Reply time" value={fmtMs(rep.latencyP95)} sub={`95th percentile · median ${fmtMs(rep.latencyP50)}`} />
        <Tile label="Spend" value={fmtUsd((rep.botUsd ?? 0) + rep.simUsd + rep.judgeUsd)} sub={`bot ${rep.botUsd == null ? "unknown" : fmtUsd(rep.botUsd)} · customer ${fmtUsd(rep.simUsd)} · judge ${fmtUsd(rep.judgeUsd)}`} />
      </Tiles>
      {rep.botUsd == null && r.provider === "http" && <p className="mt-2 text-xs text-phx-muted">The bot&apos;s own model cost is unknown here: its endpoint does not return tokens. Export its traces to the panel to see it.</p>}

      {rep.checks.length > 0 && (
        <>
          <SectionTitle>Checks</SectionTitle>
          <ul className="grid gap-2 sm:grid-cols-2">
            {rep.checks.map((c) => <li key={c.id} className="flex justify-between gap-3 rounded-lg bg-phx-tile px-3 py-2 text-sm"><span className="text-phx-fg">{checkName(c.id)}</span><span className="tabular-nums">{pct(c.pass / c.n)} <span className="text-xs text-phx-muted">of {c.n}</span></span></li>)}
          </ul>
        </>
      )}

      <SectionTitle>Cases</SectionTitle>
      <ul className="divide-y divide-phx-line border-y border-phx-line">
        {cases.map((c) => (
          <li key={c.id} className="py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="font-mono text-[12.5px] w-28">{c.caseId}</span>
            <span className="text-xs uppercase text-phx-muted w-8">{c.language ?? ""}</span>
            <span className="flex-1 min-w-0 text-phx-text">{c.error ? <span className="text-phx-bad">{c.error}</span> : c.scenario ?? `${c.turns} messages`}</span>
            {c.judged > 0 && (c.judgeFails ? <Badge tone="bad">{c.judgeFails} failed</Badge> : <Badge tone="ok">passed</Badge>)}
            <Link href={`${base}/conversations/${c.id}`} className="text-xs text-phx-link underline underline-offset-2">Open</Link>
          </li>
        ))}
        {!cases.length && <li className="py-4 text-sm text-phx-muted">Starting…</li>}
      </ul>
    </>
  );
}
