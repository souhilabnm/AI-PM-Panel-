import Link from "next/link";
import { getProject } from "@/projects/registry";
import { failureNotes, listConversations, reviewProgress } from "@/conversations/queries";
import { listTags, reviewQuestions } from "@/review/store";
import { DEFAULT_QUESTIONS } from "@/review/questions";
import { fmtDate } from "@/lib/format";
import { TagManager } from "./tag-manager";
import { QuestionEditor } from "./question-editor";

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
    <div className="max-w-5xl space-y-10">
      <header>
        <h1 className="text-xl font-semibold">Review</h1>
        <p className="mt-1 text-muted">Read conversations, mark them pass or fail, say why, then group the failures into tags. Your reasons become the judge&apos;s rubric later.</p>
      </header>

      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Conversations" value={p.total} />
          <Stat label="Reviewed" value={p.reviewed} sub={`${pct(p.reviewed)}%`} />
          <Stat label="Pass" value={p.pass} tone="success" />
          <Stat label="Fail" value={p.fail} tone="danger" />
        </div>
        {p.total > 0 && (
          <div className="flex h-2 overflow-hidden rounded-full bg-line" role="img" aria-label={`${p.pass} pass, ${p.fail} fail, ${p.total - p.reviewed} not reviewed`}>
            <div className="bg-success" style={{ width: `${pct(p.pass)}%` }} />
            <div className="bg-danger" style={{ width: `${pct(p.fail)}%` }} />
          </div>
        )}
        {firstUnreviewed ? (
          <Link href={conv(firstUnreviewed.id)} className="inline-block rounded-md bg-accent px-4 py-2 text-sm font-medium text-white">
            {p.reviewed ? "Continue reviewing" : "Start reviewing"}
          </Link>
        ) : p.total > 0 ? (
          <p className="text-sm text-muted">Every conversation is reviewed.</p>
        ) : (
          <p className="text-sm text-muted">No conversations yet. <Link href={`/p/${projectId}/import`} className="text-accent hover:underline">Import traces</Link> first.</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Failure tags</h2>
        <p className="text-sm text-muted">Name the kinds of failure you see, so you can count them and track them over time.</p>
        <TagManager projectId={projectId} tags={tags} />
      </section>

      {notes.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Failures to group <span className="font-normal text-muted">({untagged.length} without a tag)</span></h2>
          <ul className="space-y-2">
            {[...untagged, ...notes.filter((n) => n.tags.length > 0)].slice(0, 100).map((n) => (
              <li key={n.traceId} className="rounded-lg border border-line bg-surface p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={conv(n.traceId)} className="text-accent hover:underline">Open conversation</Link>
                  <span className="text-xs text-muted">{n.tags.length ? n.tags.join(", ") : "no tag"} · {fmtDate(n.updatedAt, project.timezone)}</span>
                </div>
                {n.note && <p className="mt-1 whitespace-pre-wrap">{n.note}</p>}
                {Object.keys(n.reasons).length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {Object.entries(n.reasons).map(([id, r]) => <li key={id}><span className="text-muted">{qText.get(id) ?? id} — </span>{r}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-semibold">Review questions</h2>
        <p className="text-sm text-muted">
          Write each question so that <strong>yes</strong> is good and it checks one thing only. Removing a question keeps past answers but no longer counts them.
          {customised ? " You have customised these questions." : " These are the default questions."}
        </p>
        <QuestionEditor projectId={projectId} initial={questions} customised={customised} />
      </section>
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: "success" | "danger" }) {
  return (
    <div className="rounded-md border border-line bg-surface p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={`text-lg font-semibold ${tone === "success" ? "text-success" : tone === "danger" ? "text-danger" : ""}`}>
        {value.toLocaleString("en")}{sub && <span className="ml-1 text-sm font-normal text-muted">{sub}</span>}
      </div>
    </div>
  );
}
