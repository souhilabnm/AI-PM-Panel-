import Link from "next/link";
import { notFound } from "next/navigation";
import { getProject } from "@/projects/registry";
import { getConversation, neighbours, type SpanNode } from "@/conversations/queries";
import { filtersFrom, type Search } from "@/conversations/filters";
import { getReview, listTags, reviewQuestions } from "@/review/store";
import { fmtDate, fmtInt, fmtMs, fmtUsd, qs } from "@/lib/format";
import { ReviewPanel } from "./review-panel";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = { turn: "Turn", llm: "Model call", tool: "Tool", retrieval: "Retrieval", guardrail: "Guardrail", reply: "Reply", other: "Step" };

export default async function ConversationPage({ params, searchParams }: { params: Promise<{ projectId: string; traceId: string }>; searchParams: Promise<Search> }) {
  const { projectId, traceId } = await params;
  const sp = await searchParams;
  const project = getProject(projectId)!;
  const conv = getConversation(projectId, traceId);
  if (!conv) notFound();
  const f = filtersFrom(sp);
  const keep = qs({ q: f.q, outcome: f.outcome, language: f.language, status: f.status, tag: f.tag });
  const nav = neighbours(projectId, traceId, f);
  const base = `/p/${projectId}/conversations`;
  const { trace: t, totals } = conv;
  const tz = project.timezone;
  const duration = t.endedAt ? Date.parse(t.endedAt) - Date.parse(t.startedAt) : null;

  return (
    <div className="max-w-6xl space-y-5">
      <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <Link href={`${base}${keep}`} className="text-muted hover:text-ink">← Conversations</Link>
        {nav.prev && <Link href={`${base}/${nav.prev}${keep}`} className="text-accent hover:underline">Newer</Link>}
        {nav.next && <Link href={`${base}/${nav.next}${keep}`} className="text-accent hover:underline">Older</Link>}
        {nav.nextUnreviewed && <Link href={`${base}/${nav.nextUnreviewed}`} className="text-accent hover:underline">Next unreviewed</Link>}
      </nav>

      <header>
        <h1 className="break-all text-xl font-semibold">{t.externalId ?? t.id}</h1>
        <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <Item k="Started" v={fmtDate(t.startedAt, tz, "full")} />
          <Item k="Duration" v={duration != null ? fmtMs(duration) : "—"} />
          <Item k="Turns" v={String(conv.turns.length)} />
          <Item k="Outcome" v={t.outcome ?? "—"} />
          <Item k="Language" v={t.language ?? "—"} />
          <Item k="Model calls" v={String(totals.modelCalls)} />
          <Item k="Tokens" v={totals.modelCalls ? `${fmtInt(totals.inputTokens)} in · ${fmtInt(totals.outputTokens)} out` : "—"} />
          <Item k="Cost" v={totals.modelCalls ? `${fmtUsd(totals.costUsd)}${totals.unpricedCalls ? ` + ${totals.unpricedCalls} unpriced` : ""}` : "—"} />
          {totals.models.length > 0 && <Item k="Models" v={totals.models.join(", ")} />}
          {totals.errors > 0 && <Item k="Errors" v={String(totals.errors)} danger />}
          <Item k="Source" v={t.source.startsWith("import:") ? "file import" : t.source} />
        </dl>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          {conv.turns.length === 0 && conv.orphans.length === 0 && <p className="text-muted">This conversation has no steps.</p>}
          {conv.turns.map((turn, i) => (
            <article key={turn.span.id} className="space-y-2 rounded-lg border border-line bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Turn {i + 1}</span>
                <span>{fmtDate(turn.span.at, tz, "full")}{turn.span.latencyMs != null ? ` · ${fmtMs(turn.span.latencyMs)}` : ""}</span>
              </div>
              <Bubble who="User" text={turn.input} />
              <Bubble who="Bot" text={turn.output} bot />
              {turn.span.status === "error" && <p className="text-sm text-danger">This turn ended in an error{errorOf(turn.span) ? `: ${errorOf(turn.span)}` : ""}.</p>}
              {turn.span.children.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted">Steps ({countSteps(turn.span.children)})</summary>
                  <ul className="mt-2 space-y-2">{turn.span.children.map((c) => <Step key={c.id} span={c} tz={tz} />)}</ul>
                </details>
              )}
              <Raw span={turn.span} />
            </article>
          ))}
          {conv.orphans.length > 0 && (
            <section className="rounded-lg border border-line bg-surface p-4 text-sm">
              <h2 className="mb-2 font-medium">Other steps</h2>
              <p className="mb-2 text-xs text-muted">Steps whose parent turn is not in the imported data.</p>
              <ul className="space-y-2">{conv.orphans.map((c) => <Step key={c.id} span={c} tz={tz} />)}</ul>
            </section>
          )}
        </div>

        <div className="lg:sticky lg:top-4 lg:self-start">
          <ReviewPanel
            key={traceId}
            projectId={projectId}
            traceId={traceId}
            questions={reviewQuestions(projectId)}
            initial={getReview(projectId, traceId)}
            tags={listTags(projectId).map((x) => x.name)}
            nextHref={nav.nextUnreviewed ? `${base}/${nav.nextUnreviewed}` : null}
          />
        </div>
      </div>
    </div>
  );
}

function Item({ k, v, danger }: { k: string; v: string; danger?: boolean }) {
  return <div><dt className="inline text-muted">{k} </dt><dd className={`inline ${danger ? "text-danger" : ""}`}>{v}</dd></div>;
}

function Bubble({ who, text, bot }: { who: string; text: string | null; bot?: boolean }) {
  return (
    <div className={`rounded-md px-3 py-2 ${bot ? "bg-accent-soft" : "bg-bg"}`}>
      <div className="mb-0.5 text-xs font-medium text-muted">{who}</div>
      {text ? <p className="whitespace-pre-wrap break-words">{text}</p> : <p className="text-sm italic text-muted">Not in the trace</p>}
    </div>
  );
}

function countSteps(nodes: SpanNode[]): number {
  return nodes.reduce((n, c) => n + 1 + countSteps(c.children), 0);
}

function errorOf(s: SpanNode): string | null {
  const e = (s.detail as Record<string, unknown> | null)?.error;
  return e ? String(e) : null;
}

function Step({ span: s, tz }: { span: SpanNode; tz: string }) {
  const d = (s.detail ?? {}) as Record<string, unknown>;
  const docs = Array.isArray(d.documents) ? (d.documents as { id?: unknown; content?: unknown }[]) : [];
  const facts = [
    s.model && `${s.model}`,
    s.role && `role ${s.role}`,
    (s.inputTokens != null || s.outputTokens != null) && `${fmtInt(s.inputTokens)} in · ${fmtInt(s.outputTokens)} out`,
    s.cacheReadTokens ? `${fmtInt(s.cacheReadTokens)} cached` : null,
    s.type === "llm" && (s.costUsd != null ? fmtUsd(s.costUsd) : "unpriced"),
    s.latencyMs != null && fmtMs(s.latencyMs),
  ].filter(Boolean);
  return (
    <li className={`rounded-md border p-2.5 ${s.status === "error" ? "border-danger/50" : s.status === "blocked" ? "border-accent" : "border-line"}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="rounded bg-line px-1.5 py-0.5 text-xs">{TYPE_LABEL[s.type] ?? s.type}</span>
        <span className="font-medium">{s.name}</span>
        {s.status !== "ok" && <span className={`text-xs ${s.status === "error" ? "text-danger" : "text-accent"}`}>{s.status}</span>}
        <span className="text-xs text-muted">{facts.join(" · ")}</span>
      </div>
      {s.status === "error" && errorOf(s) && <p className="mt-1 text-xs text-danger">{errorOf(s)}</p>}
      {typeof d.tool === "string" && <p className="mt-1 text-xs"><span className="text-muted">Tool </span>{d.tool}</p>}
      {docs.length > 0 && (
        <ol className="mt-2 space-y-1 text-xs">
          {docs.map((doc, i) => <li key={i} className="rounded bg-bg px-2 py-1"><span className="text-muted">{doc.id != null ? String(doc.id) : `#${i + 1}`} </span>{String(doc.content ?? "")}</li>)}
        </ol>
      )}
      <Detail label="System prompt" value={d.system} />
      <Detail label="Input" value={d.input} />
      <Detail label="Output" value={d.output} />
      <Detail label="Tool parameters" value={d.toolParameters} />
      <Raw span={s} />
      {s.children.length > 0 && <ul className="mt-2 space-y-2 border-l border-line pl-3">{s.children.map((c) => <Step key={c.id} span={c} tz={tz} />)}</ul>}
    </li>
  );
}

function Detail({ label, value }: { label: string; value: unknown }) {
  if (value == null || value === "") return null;
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted">{label}</summary>
      <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-bg p-2 font-mono">{text}</pre>
    </details>
  );
}

function Raw({ span }: { span: SpanNode }) {
  if (span.raw == null) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted">Raw data</summary>
      <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-bg p-2 font-mono">{JSON.stringify(span.raw, null, 2)}</pre>
    </details>
  );
}
