import Link from "next/link";
import { notFound } from "next/navigation";
import { getProject } from "@/projects/registry";
import { examplesFor, getCriterion } from "@/evals/criteria";
import { calibration, judgeResults, judgeSettings } from "@/evals/judge";
import { reviewQuestions } from "@/review/store";
import { MIN_N } from "@/analytics/metrics";
import { PageHeader, Panel, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { CriterionForm } from "../forms";
import { CalibrationBadge, pct } from "../shared";

export const dynamic = "force-dynamic";

export default async function CriterionPage({ params }: { params: Promise<{ projectId: string; criterion: string }> }) {
  const { projectId, criterion } = await params;
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  const c = getCriterion(projectId, decodeURIComponent(criterion));
  if (!c) notFound();
  const s = judgeSettings(projectId);
  const k = calibration(projectId, c, s.threshold);
  const results = new Map(judgeResults(projectId).filter((r) => r.check === `judge:${c.id}`).map((r) => [r.traceId, r]));
  const questions = reviewQuestions(projectId);
  const examples = examplesFor(projectId, c);
  const conv = (id: string) => `${base}/conversations/${id}`;

  const Disagree = ({ ids, label }: { ids: string[]; label: string }) => (
    <section>
      <div className="text-xs text-phx-muted mb-1.5">{label} ({ids.length})</div>
      {ids.length ? (
        <ul className="divide-y divide-phx-line border-y border-phx-line">
          {ids.map((id) => (
            <li key={id} className="py-2 text-sm flex gap-3">
              <span className="flex-1 min-w-0 text-phx-text">{results.get(id)?.detail.reason || "—"}</span>
              <Link href={conv(id)} className="text-xs text-phx-link underline underline-offset-2 whitespace-nowrap">Open</Link>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-phx-muted">None.</p>}
    </section>
  );

  return (
    <>
      <PageHeader eyebrow={<Link href={`${base}/judge`} className="hover:underline">← Judge</Link>} title={c.name}
        badge={<CalibrationBadge agreement={k.agreement} n={k.n} threshold={s.threshold} ran={k.n > 0} />}
        description={`Version ${c.version}. Compared with ${c.questionId ? `your answers to “${questions.find((q) => q.id === c.questionId)?.text ?? c.questionId}”` : "your overall pass / fail"}.`} />

      <Tiles cols={3}>
        <Tile label="Agreement" value={pct(k.agreement)} sub={`target ${pct(s.threshold)}`} tone={k.n >= MIN_N ? (k.agreement! >= s.threshold ? "ok" : "bad") : undefined} />
        <Tile label="Compared on" value={k.n} sub={k.n < MIN_N ? `reviewed conversations · needs ${MIN_N}` : "reviewed conversations"} />
        <Tile label="Disagreements" value={k.judgePassPmFail.length + k.judgeFailPmPass.length} sub="read them to sharpen the rubric" tone={k.judgePassPmFail.length + k.judgeFailPmPass.length ? "warn" : undefined} />
      </Tiles>

      <SectionTitle>Where the judge and you disagree</SectionTitle>
      <div className="grid gap-6 lg:grid-cols-2">
        <Disagree ids={k.judgePassPmFail} label="Judge passed, you failed" />
        <Disagree ids={k.judgeFailPmPass} label="Judge failed, you passed" />
      </div>

      <SectionTitle>Examples the judge sees <span className="text-sm font-normal text-phx-muted">your own failure reasons, newest first</span></SectionTitle>
      {examples.length ? <ul className="list-disc ps-5 text-sm text-phx-text space-y-1">{examples.map((e) => <li key={e.traceId}>{e.reason} <Link href={conv(e.traceId)} className="text-xs text-phx-link underline underline-offset-2">open</Link></li>)}</ul>
        : <p className="text-sm text-phx-muted">None yet. When you answer &ldquo;no&rdquo; in a review and say why, the reason becomes an example here.</p>}

      <SectionTitle>Edit</SectionTitle>
      <Panel><div className="p-4"><CriterionForm projectId={projectId} questions={questions} criterion={{ id: c.id, name: c.name, rubric: c.rubric, questionId: c.questionId }} onDone="stay" /></div></Panel>
    </>
  );
}
