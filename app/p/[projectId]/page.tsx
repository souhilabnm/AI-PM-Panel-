import Link from "next/link";
import { getProject } from "@/projects/registry";
import { projectStatus } from "@/learn/path";
import { loadCustom } from "@/custom/store";
import { listTags } from "@/review/store";
import { costSummary } from "@/analytics/cost";
import { conversationRows, measureMetrics } from "@/analytics/metrics";
import { asRange, chartDays, dayOf, RANGE_LABEL } from "@/analytics/range";
import { Badge, Banner, btn, Icon, PageHeader, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { StackedDaily } from "@/ui/charts";
import { fmtDate, fmtUsd } from "@/lib/format";
import { RangePicker } from "./range-picker";
import { MetricBar } from "./metrics/shared";
import { deleteProjectAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function Overview({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ range?: string }> }) {
  const { projectId } = await params;
  const range = asRange((await searchParams).range);
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  const q = range === "all" ? "" : `?range=${range}`;
  const { rows } = conversationRows(projectId, range);
  const cost = costSummary(projectId, range);
  const metrics = measureMetrics(projectId, range).filter((m) => m.enabled);
  const judged = metrics.filter((m) => m.status === "ok" || m.status === "watch");
  const below = judged.filter((m) => m.status === "watch");
  const reviewed = rows.filter((r) => r.label).length;
  const pass = rows.filter((r) => r.label === "pass").length;
  const errors = rows.filter((r) => r.errors > 0).length;
  const tags = listTags(projectId).filter((t) => t.count > 0).sort((a, b) => b.count - a.count);
  const count = (pick: (r: (typeof rows)[number]) => string) => [...rows.reduce((m, r) => m.set(pick(r), (m.get(pick(r)) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const outcomes = count((r) => r.outcome ?? "no outcome");

  const perDay = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const d = dayOf(r.startedAt, project.timezone);
    const v = perDay.get(d) ?? {};
    const k = r.label ?? "none";
    v[k] = (v[k] ?? 0) + 1;
    perDay.set(d, v);
  }
  const days = chartDays(range, [...perDay.keys()], project.timezone).map((date) => ({ date, values: perDay.get(date) ?? {} }));

  const status = projectStatus(projectId);
  const note = loadCustom(projectId).panel.note;
  const doneCount = status.steps.filter((s) => s.done).length;

  return (
    <>
      <PageHeader title="Overview" description={project.description || "Where this chatbot stands. Open a tile for the detail."} />
      {note && <p className="mb-4 max-w-3xl whitespace-pre-line rounded-xl bg-phx-tile px-4 py-3 text-sm text-phx-text">{note}</p>}
      <div className="mb-6"><RangePicker base={base} range={range} /></div>

      {below.length > 0 && (
        <Banner action={<Link href={`${base}/metrics${q}`} className={btn.secondary}>Open metrics</Link>}>
          {below.length === 1 ? "1 metric is" : `${below.length} metrics are`} below target: {below.map((m) => m.def.name).join(", ")}.
        </Banner>
      )}

      {status.next && (
        <section className="mb-6 rounded-xl border border-phx-line bg-phx-panel">
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-3">
            <h2 className="text-[15px] font-medium text-phx-fg">Your path · {doneCount} of {status.steps.length} done</h2>
            <span className="text-xs text-phx-muted">Stuck? Ask Claude Code: &quot;use pm-panel-guide on this project&quot;</span>
          </div>
          <ol className="mt-2 divide-y divide-phx-line">
            {status.steps.map((s, i) => {
              const current = s.id === status.next!.id;
              return (
                <li key={s.id} className={`flex items-start gap-3 px-4 py-2.5 ${current ? "bg-phx-bg" : ""}`}>
                  <span className={`mt-0.5 w-6 h-6 shrink-0 grid place-items-center rounded-full text-xs ${s.done ? "bg-phx-ok-soft text-phx-ok" : current ? "bg-phx-brand text-white" : "bg-phx-hover text-phx-text"}`}>
                    {s.done ? <Icon name="check" className="w-3.5 h-3.5" /> : i + 1}
                  </span>
                  <span className="flex-1 min-w-0">
                    <Link href={`${base}/${s.page}`} className={`block hover:underline ${s.done ? "text-phx-muted" : "text-phx-fg"}`}>{s.title}</Link>
                    {current && <span className="block text-sm text-phx-text">{s.now}</span>}
                    {current && <span className="block text-xs text-phx-muted">Why: {s.why}</span>}
                  </span>
                  {current && <Link href={`${base}/${s.page}`} className={btn.small}>Open</Link>}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <Tiles cols={5}>
        <Tile label="Conversations" value={rows.length.toLocaleString("en")} sub={RANGE_LABEL[range]} href={`${base}/conversations`} linkLabel="Open" />
        <Tile label="Spend" value={fmtUsd(cost.total)} sub={`${fmtUsd(cost.perConversation)} per conversation${cost.unpricedCalls ? ` · ${cost.unpricedCalls} unpriced` : ""}`} href={`${base}/cost${q}`} linkLabel="Open cost" />
        <Tile label="Pass rate" value={reviewed ? `${Math.round((100 * pass) / reviewed)}%` : "—"} sub={`${reviewed} of ${rows.length} reviewed`} href={`${base}/review`} linkLabel="Review" tone={reviewed ? (pass / reviewed >= 0.9 ? "ok" : "bad") : undefined} />
        <Tile label="Metrics on target" value={judged.length ? `${judged.length - below.length} / ${judged.length}` : "—"} sub={judged.length < metrics.length ? `${metrics.length - judged.length} not judged yet` : "every metric judged"} href={`${base}/metrics${q}`} linkLabel="Open" tone={below.length ? "bad" : undefined} />
        <Tile label="With an error" value={errors} sub="conversations with a failed step" tone={errors ? "bad" : undefined} href={`${base}/conversations`} linkLabel="Open" />
      </Tiles>

      <div className="mt-6">
        <StackedDaily title="Conversations per day" subtitle={`${RANGE_LABEL[range]}, by your review`} unit="count" days={days}
          series={[{ key: "pass", label: "Pass", color: "#1a7f5a" }, { key: "fail", label: "Fail", color: "#d03a2b" }, { key: "none", label: "Not reviewed", color: "#cfcdc4" }]}
          empty="No conversations in this range." />
      </div>

      <div className="grid lg:grid-cols-2 gap-x-8">
        <section>
          <SectionTitle right={<Link href={`${base}/metrics${q}`} className="text-xs text-phx-link underline underline-offset-2">Open metrics</Link>}>
            Metrics <span className="text-sm font-normal text-phx-muted">measured vs target</span>
          </SectionTitle>
          <ul className="divide-y divide-phx-line border-y border-phx-line">
            {metrics.map((m) => (
              <li key={m.def.id} className="py-3 grid grid-cols-[1fr_minmax(9rem,16rem)] gap-4 items-center">
                <Link href={`${base}/metrics/${m.def.id}${q}`} className="text-sm text-phx-fg hover:underline min-w-0">{m.def.name}</Link>
                <MetricBar m={m} />
              </li>
            ))}
            {!metrics.length && <li className="py-6 text-center text-sm text-phx-muted">Every metric is off.</li>}
          </ul>
        </section>

        <section>
          <SectionTitle right={<Link href={`${base}/review`} className="text-xs text-phx-link underline underline-offset-2">Open review</Link>}>
            What goes wrong <span className="text-sm font-normal text-phx-muted">from your reviews</span>
          </SectionTitle>
          <div className="text-xs text-phx-muted">Top failure tags</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {tags.length ? tags.slice(0, 8).map((t) => (
              <Link key={t.name} href={`${base}/conversations?tag=${encodeURIComponent(t.name)}`}><Badge>{t.name} · {t.count}</Badge></Link>
            )) : <span className="text-sm text-phx-muted">None yet.</span>}
          </div>
          <div className="mt-5 text-xs text-phx-muted">Outcomes</div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-phx-text">
            {outcomes.length ? outcomes.map(([k, v]) => <span key={k}>{k} <span className="tabular-nums text-phx-fg">{v}</span></span>) : <span className="text-phx-muted">No conversations.</span>}
          </div>
        </section>
      </div>

      <SectionTitle>Project</SectionTitle>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="text-phx-muted">Project id</dt><dd className="font-mono text-[12.5px]">{project.id}</dd>
        <dt className="text-phx-muted">Timezone</dt><dd>{project.timezone}</dd>
        <dt className="text-phx-muted">Created</dt><dd>{fmtDate(project.createdAt, project.timezone, "full")}</dd>
      </dl>
      <form action={deleteProjectAction} className="mt-10">
        <input type="hidden" name="id" value={project.id} />
        <details className="text-sm">
          <summary className="cursor-pointer text-phx-muted hover:text-phx-fg">Delete project…</summary>
          <p className="mt-2 text-phx-text">This deletes the project and all its data on this machine. It cannot be undone.</p>
          <button className={`${btn.danger} mt-3`}>Delete {project.name}</button>
        </details>
      </form>
    </>
  );
}
