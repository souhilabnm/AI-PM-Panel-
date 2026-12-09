import Link from "next/link";
import { getProject } from "@/projects/registry";
import { PROVIDERS, hasKey, type Provider } from "@/llm";
import { listCriteria } from "@/evals/criteria";
import { activeChecks, judgeRuns, judgeSettings, pickConversations } from "@/evals/judge";
import { reviewQuestions } from "@/review/store";
import { reviewProgress } from "@/conversations/queries";
import { Badge, Banner, Empty, PageHeader, Panel, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { fmtDate, fmtUsd } from "@/lib/format";
import { CriterionForm, CriterionRowActions, JudgeModelForm, RunForm, RunLive } from "./forms";
import { CalibrationBadge, pct } from "./shared";
import { keysPlace } from "@/lib/paths";

export const dynamic = "force-dynamic";

const SCOPE: Record<string, string> = { reviewed: "reviewed", unjudged: "not judged yet", all: "all" };

export default async function JudgePage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  const s = judgeSettings(projectId);
  const criteria = listCriteria(projectId);
  const questions = reviewQuestions(projectId);
  const qText = new Map(questions.map((q) => [q.id, q.text]));
  const checks = activeChecks(projectId);
  const runs = judgeRuns(projectId);
  const live = runs.find((r) => r.status === "running");
  const progress = reviewProgress(projectId);
  const unjudged = checks.length ? pickConversations(projectId, "unjudged", checks, 100000).length : 0;
  const providers = (Object.keys(PROVIDERS) as Provider[]).map((id) => ({ id, label: PROVIDERS[id].label, keyEnv: PROVIDERS[id].keyEnv, needsUrl: PROVIDERS[id].needsUrl, keySet: hasKey({ provider: id, keyEnv: s.model?.provider === id ? s.model.keyEnv : undefined }) }));
  const ready = !s.model ? "Choose the judge's model first." : !checks.length ? "Add or turn on a criterion first." : live ? "A run is going." : null;
  const calibrated = criteria.filter((c) => c.active && (c.agreementN ?? 0) >= 10 && (c.agreement ?? 0) >= s.threshold).length;
  const judgeUsd = runs.reduce((a, r) => a + r.usd, 0);

  return (
    <>
      <PageHeader title="Judge" description="A model of your choice reads conversations and judges them on your criteria. Before you trust a criterion, run it on conversations you reviewed and check that it agrees with you." />

      {!s.model && <Banner tone="info">No judge model yet. The panel never picks one for you: choose a provider and model below, with your own key.</Banner>}

      <Tiles cols={4}>
        <Tile label="Active criteria" value={criteria.filter((c) => c.active).length} sub={`${checks.length - criteria.filter((c) => c.active).length} judge rules from Guardrails too`} />
        <Tile label="Calibrated" value={`${calibrated} / ${criteria.filter((c) => c.active).length}`} sub={`agree with you ≥ ${pct(s.threshold)} on 10+ reviews`} tone={criteria.length && calibrated < criteria.filter((c) => c.active).length ? "warn" : undefined} />
        <Tile label="Your reviews" value={progress.reviewed} sub="the judge's answer key" href={`${base}/review`} linkLabel="Review" />
        <Tile label="Judge spend" value={fmtUsd(judgeUsd)} sub={runs.some((r) => r.unpriced) ? "some calls unpriced: set the judge model's price" : "all runs"} href={`${base}/cost`} linkLabel="Cost" />
      </Tiles>

      <SectionTitle>Criteria</SectionTitle>
      {criteria.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-phx-muted text-left">
              <tr className="border-b border-phx-line">
                <th className="py-2 pr-4 font-normal">Criterion</th><th className="py-2 pr-4 font-normal">Answer key</th><th className="py-2 pr-4 font-normal text-right">Agreement</th>
                <th className="py-2 pr-4 font-normal">Status</th><th className="py-2 pr-4 font-normal">From</th><th />
              </tr>
            </thead>
            <tbody className="divide-y divide-phx-line">
              {criteria.map((c) => (
                <tr key={c.id} className={c.active ? "" : "opacity-50"}>
                  <td className="py-2.5 pr-4"><Link href={`${base}/judge/${encodeURIComponent(c.id)}`} className="text-phx-fg hover:underline">{c.name}</Link> <span className="text-xs text-phx-muted">v{c.version}</span></td>
                  <td className="py-2.5 pr-4 text-phx-text max-w-[18rem] truncate" title={c.questionId ? qText.get(c.questionId) : undefined}>{c.questionId ? qText.get(c.questionId) ?? c.questionId : "overall pass / fail"}</td>
                  <td className="py-2.5 pr-4 text-right tabular-nums whitespace-nowrap">{pct(c.agreement)} <span className="text-xs text-phx-muted">{c.agreementN ? `of ${c.agreementN}` : ""}</span></td>
                  <td className="py-2.5 pr-4"><CalibrationBadge agreement={c.agreement} n={c.agreementN} threshold={s.threshold} ran={!!c.calibratedAt} /></td>
                  <td className="py-2.5 pr-4"><Badge>{c.origin === "proposal" ? "Setup" : "here"}</Badge></td>
                  <td className="py-2.5 text-right whitespace-nowrap"><CriterionRowActions projectId={projectId} id={c.id} active={c.active} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty title="No criteria yet">Add one below, or accept the drafts from your prompt on the <Link href={`${base}/setup`} className="text-phx-link underline underline-offset-2">Setup page</Link>.</Empty>}

      <SectionTitle>Run</SectionTitle>
      {live && (
        <div className="mb-4 rounded-xl bg-phx-mint-soft px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-phx-fg">Judging… {live.doneCount ?? 0} of {live.total} checks</span>
          <span className="flex-1 h-1.5 min-w-24 rounded-full bg-phx-bg overflow-hidden"><span className="block h-full bg-phx-brand" style={{ width: `${Math.round(100 * (live.doneCount ?? 0) / Math.max(1, live.total ?? 1))}%` }} /></span>
          <RunLive projectId={projectId} runId={live.id} />
        </div>
      )}
      <Panel><div className="p-4"><RunForm projectId={projectId} ready={ready} reviewed={progress.reviewed} unjudged={unjudged} total={progress.total} /></div></Panel>

      {runs.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-phx-muted text-left"><tr className="border-b border-phx-line">
              <th className="py-2 pr-4 font-normal">Started</th><th className="py-2 pr-4 font-normal">Model</th><th className="py-2 pr-4 font-normal">Conversations</th>
              <th className="py-2 pr-4 font-normal text-right">Checks</th><th className="py-2 pr-4 font-normal text-right">Spend</th><th className="py-2 font-normal">Status</th>
            </tr></thead>
            <tbody className="divide-y divide-phx-line">
              {runs.slice(0, 15).map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-4 whitespace-nowrap">{fmtDate(r.startedAt, project.timezone)}</td>
                  <td className="py-2 pr-4 font-mono text-[12.5px]">{r.model}</td>
                  <td className="py-2 pr-4">{r.summary?.label ? <Link href={`${base}/runs/${r.summary.label}`} className="text-phx-link underline underline-offset-2">test run</Link> : SCOPE[r.summary?.scope ?? ""] ?? "—"}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{r.doneCount ?? 0} / {r.total}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{fmtUsd(r.usd)}{r.unpriced ? <span className="text-xs text-phx-warn"> +{r.unpriced} unpriced</span> : null}</td>
                  <td className="py-2">
                    <Badge tone={r.status === "done" ? "ok" : r.status === "failed" ? "bad" : r.status === "running" ? "info" : "neutral"}>{r.status}</Badge>
                    {r.summary?.error && <span className="ms-2 text-xs text-phx-bad">{r.summary.error}</span>}
                    {!!r.summary?.failedCalls && r.status === "done" && <span className="ms-2 text-xs text-phx-warn">{r.summary.failedCalls} calls failed</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SectionTitle>Judge model</SectionTitle>
      <Panel><div className="p-4"><JudgeModelForm projectId={projectId} providers={providers} current={s.model} threshold={s.threshold} keysPlace={keysPlace()} /></div></Panel>

      <SectionTitle>Add a criterion</SectionTitle>
      <Panel><div className="p-4"><CriterionForm projectId={projectId} questions={questions} /></div></Panel>
    </>
  );
}
