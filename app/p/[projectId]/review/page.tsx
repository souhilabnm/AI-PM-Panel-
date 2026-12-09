import Link from "next/link";
import { getProject } from "@/projects/registry";
import { failureNotes, listConversations, reviewProgress } from "@/conversations/queries";
import { listTags, reviewQuestions } from "@/review/store";
import { DEFAULT_QUESTIONS } from "@/review/questions";
import { fmtDate } from "@/lib/format";
import { TagManager } from "./tag-manager";
import { QuestionEditor } from "./question-editor";
import { Badge, btn, PageHeader, SectionTitle, Tile, Tiles } from "@/ui/ui";

export const dynamic = "force-dynamic";

export default async function ReviewPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  const p = reviewProgress(projectId);
  const firstUnreviewed = listConversations(projectId, { status: "unreviewed" }).rows[0];
  const tags = listTags(projectId);
  const notes = failureNotes(projectId);
  const questions = reviewQuestions(projectId);
  const qText = new Map(questions.map((q) => [q.id, q.text]));
  const untagged = notes.filter((n) => n.tags.length === 0);
  const pct = (n: number) => (p.total ? Math.round((n / p.total) * 100) : 0);
  const conv = (id: string) => `/p/${projectId}/conversations/${id}`;
  const customised = JSON.stringify(questions) !== JSON.stringify(DEFAULT_QUESTIONS);

  return (
    <>
      <PageHeader title="Review" description="Read conversations, mark them pass or fail, say why, then group the failures into tags. Your reasons become the judge's rubric later." right={firstUnreviewed ? <Link href={conv(firstUnreviewed.id)} className={btn.primary}>{p.reviewed ? "Continue reviewing" : "Start reviewing"}</Link> : null} />

      <section className="space-y-3">
        <Tiles cols={4}>
          <Tile label="Conversations" value={p.total.toLocaleString("en")} href={`/p/${projectId}/conversations`} linkLabel="Open" />
          <Tile label="Reviewed" value={p.reviewed.toLocaleString("en")} sub={`${pct(p.reviewed)}% of all`} href={`/p/${projectId}/conversations?status=unreviewed`} linkLabel="To do" />
          <Tile label="Pass" value={p.pass.toLocaleString("en")} tone={p.pass ? "ok" : undefined} href={`/p/${projectId}/conversations?status=pass`} linkLabel="Open" />
          <Tile label="Fail" value={p.fail.toLocaleString("en")} tone={p.fail ? "bad" : undefined} href={`/p/${projectId}/conversations?status=fail`} linkLabel="Open" />
        </Tiles>
        {p.total > 0 && (
          <div className="flex h-1.5 overflow-hidden rounded-full bg-phx-hover" role="img" aria-label={`${p.pass} pass, ${p.fail} fail, ${p.total - p.reviewed} not reviewed`}>
            <div className="bg-phx-ok" style={{ width: `${pct(p.pass)}%` }} />
            <div className="bg-phx-bad" style={{ width: `${pct(p.fail)}%` }} />
          </div>
        )}
        {firstUnreviewed ? null : p.total > 0 ? (
          <p className="text-sm text-phx-muted">Every conversation is reviewed.</p>
        ) : (
          <p className="text-sm text-phx-muted">No conversations yet. <Link href={`/p/${projectId}/import`} className="text-phx-link hover:underline">Import traces</Link> first.</p>
        )}
      </section>

      <section>
        <SectionTitle>Failure tags</SectionTitle>
        <p className="mb-3 text-sm text-phx-text">Name the kinds of failure you see, so you can count them and track them over time.</p>
        <TagManager projectId={projectId} tags={tags} />
      </section>

      {notes.length > 0 && (
        <section>
          <SectionTitle right={<span className="text-xs text-phx-muted">{untagged.length} without a tag</span>}>Failures to group</SectionTitle>
          <ul className="rounded-xl border border-phx-line divide-y divide-phx-line">
            {[...untagged, ...notes.filter((n) => n.tags.length > 0)].slice(0, 100).map((n) => (
              <li key={n.traceId} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={conv(n.traceId)} className="text-phx-link hover:underline">Open conversation</Link>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-phx-muted">{n.tags.length ? n.tags.map((t) => <Badge key={t}>{t}</Badge>) : <Badge tone="warn">no tag</Badge>} {fmtDate(n.updatedAt, project.timezone)}</span>
                </div>
                {n.note && <p className="mt-1 whitespace-pre-wrap text-phx-fg" dir="auto">{n.note}</p>}
                {Object.keys(n.reasons).length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {Object.entries(n.reasons).map(([id, r]) => <li key={id}><span className="text-phx-muted">{qText.get(id) ?? id} — </span>{r}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <SectionTitle>Review questions</SectionTitle>
        <p className="mb-3 text-sm text-phx-text max-w-3xl">
          Write each question so that <span className="text-phx-fg">yes</span> is good and it checks one thing only. Removing a question keeps past answers but no longer counts them.
          {customised ? " You have customised these questions." : " These are the default questions."}
        </p>
        <QuestionEditor projectId={projectId} initial={questions} customised={customised} />
      </section>
    </>
  );
}
