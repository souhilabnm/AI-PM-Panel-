import Link from "next/link";
import { notFound } from "next/navigation";
import { getProject } from "@/projects/registry";
import { getConversation, neighbours, type SpanNode } from "@/conversations/queries";
import { filtersFrom, type Search } from "@/conversations/filters";
import { getReview, listTags, reviewQuestions } from "@/review/store";
import { fmtDate, fmtInt, fmtMs, fmtTime, fmtUsd, qs } from "@/lib/format";
import { Badge, btn, Label, PageHeader, Panel, Pill, Stat, type Tone } from "@/ui/ui";
import { Drawer } from "@/ui/drawer";
import { ConversationsView, HEADER, listKeep } from "../view";
import { ReviewPanel } from "./review-panel";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = { turn: "turn", llm: "llm", tool: "tool", retrieval: "retrieval", guardrail: "guardrail", reply: "reply", other: "step" };
const TYPE_TONE: Record<string, Tone> = { llm: "info", tool: "neutral", retrieval: "ok", guardrail: "warn" };

export default async function ConversationPage({ params, searchParams }: { params: Promise<{ projectId: string; traceId: string }>; searchParams: Promise<Search> }) {
  const { projectId, traceId } = await params;
  const sp = await searchParams;
  const project = getProject(projectId)!;
  const conv = getConversation(projectId, traceId);
  if (!conv) notFound();
  const keep = qs(listKeep(sp));
  const nav = neighbours(projectId, traceId, filtersFrom(sp));
  const base = `/p/${projectId}/conversations`;
  const href = (id: string) => `${base}/${id}${keep}`;
  const { trace: t, totals } = conv;
  const tz = project.timezone;
  const duration = t.endedAt ? Date.parse(t.endedAt) - Date.parse(t.startedAt) : null;
  const review = getReview(projectId, traceId);

  return (
    <>
      <PageHeader {...HEADER} />
      <ConversationsView projectId={projectId} sp={sp} selectedId={traceId} />
      <Drawer
        close={`${base}${keep}`} prev={nav.prev ? href(nav.prev) : null} next={nav.next ? href(nav.next) : null} position={nav.position ?? undefined}
        kind="Conversation" id={t.externalId ?? t.id}
        nav={nav.nextUnreviewed ? <Link href={`${base}/${nav.nextUnreviewed}`} scroll={false} className={`${btn.small} ml-2`}>Next unreviewed</Link> : null}
        status={<Label label={review.label} />}
        stats={
          <>
            <Stat label="Started" value={fmtDate(t.startedAt, tz)} />
            <Stat label="Duration" value={duration != null ? fmtMs(duration) : "—"} />
            <Stat label="Turns" value={conv.turns.length} />
            <Stat label="Outcome" value={t.outcome ?? "—"} />
            <Stat label="Model calls" value={totals.modelCalls} />
            <Stat label="Tokens in / out" value={totals.modelCalls ? `${fmtInt(totals.inputTokens)} / ${fmtInt(totals.outputTokens)}` : "—"} />
            <Stat label="Cost" value={!totals.modelCalls ? "—" : totals.unpricedCalls === totals.modelCalls ? "unpriced" : fmtUsd(totals.costUsd)} />
            {totals.errors > 0 && <Stat label="Errors" value={totals.errors} tone="bad" />}
          </>
        }
      >
        <div className="h-full overflow-y-auto p-5">
          <div className="grid lg:grid-cols-5 gap-5 items-start">
            <div className="lg:col-span-3 space-y-4 min-w-0">
              <Panel title="Conversation" right={<span className="text-xs text-phx-muted">{t.source.startsWith("import:") ? "file import" : t.source}</span>}>
                <div className="flex flex-wrap gap-1.5 mb-4">
                  <Badge>language: {t.language ?? "—"}</Badge>
                  <Badge>outcome: {t.outcome ?? "—"}</Badge>
                  {totals.models.map((m) => <Badge key={m}>{m}</Badge>)}
                  {totals.unpricedCalls > 0 && totals.unpricedCalls < totals.modelCalls && <Badge tone="warn">{totals.unpricedCalls} unpriced call{totals.unpricedCalls > 1 ? "s" : ""}</Badge>}
                </div>
                {conv.turns.length === 0 && conv.orphans.length === 0 && <p className="text-phx-muted">This conversation has no steps.</p>}
                <div className="space-y-3">
                  {conv.turns.map((turn) => (
                    <div key={turn.span.id} className="space-y-1">
                      <div className="flex justify-end">
                        <div dir="auto" className="max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2 text-sm bg-phx-brand text-white whitespace-pre-wrap break-words">
                          {turn.input ?? <i className="opacity-75">User message not in the trace</i>}
                          <div className="text-[10px] opacity-75 text-right mt-0.5">{fmtTime(turn.span.at, tz)}</div>
                        </div>
                      </div>
                      <Steps spans={turn.span.children} tz={tz} />
                      <div className="flex justify-start">
                        <div dir="auto" className={`max-w-[85%] rounded-2xl rounded-bl-md px-3.5 py-2 text-sm text-phx-fg whitespace-pre-wrap break-words ${turn.span.status === "error" ? "bg-phx-bad-soft" : "bg-phx-tile"}`}>
                          {turn.output ?? <i className="text-phx-muted">Reply not in the trace</i>}
                          {turn.span.status === "error" && <div className="mt-1 text-xs text-phx-bad">This turn ended in an error{errorOf(turn.span) ? `: ${errorOf(turn.span)}` : ""}.</div>}
                          <div className="text-[10px] text-phx-muted mt-1">bot{turn.span.latencyMs != null ? ` · ${fmtMs(turn.span.latencyMs)}` : ""}</div>
                        </div>
                      </div>
                      <Raw span={turn.span} align="left" />
                    </div>
                  ))}
                </div>
                {conv.orphans.length > 0 && (
                  <div className="mt-5">
                    <div className="text-xs text-phx-muted mb-1.5">Other steps: their parent turn is not in the imported data.</div>
                    <div className="space-y-1">{conv.orphans.map((c) => <Step key={c.id} span={c} tz={tz} />)}</div>
                  </div>
                )}
              </Panel>
            </div>
            <div className="lg:col-span-2 space-y-4 lg:sticky lg:top-0">
              <Panel title="Your review">
                <ReviewPanel
                  key={traceId}
                  projectId={projectId}
                  traceId={traceId}
                  questions={reviewQuestions(projectId)}
                  initial={review}
                  tags={listTags(projectId).map((x) => x.name)}
                  nextHref={nav.nextUnreviewed ? `${base}/${nav.nextUnreviewed}` : null}
                />
              </Panel>
            </div>
          </div>
        </div>
      </Drawer>
    </>
  );
}

function countSteps(nodes: SpanNode[]): number {
  return nodes.reduce((n, c) => n + 1 + countSteps(c.children), 0);
}

function flat(nodes: SpanNode[]): SpanNode[] {
  return nodes.flatMap((n) => [n, ...flat(n.children)]);
}

function errorOf(s: SpanNode): string | null {
  const e = (s.detail as Record<string, unknown> | null)?.error;
  return e ? String(e) : null;
}

/** "3 steps: retrieve → chat → reply", folded under the user's message (as in the original panel). */
function Steps({ spans, tz }: { spans: SpanNode[]; tz: string }) {
  if (!spans.length) return null;
  const all = flat(spans);
  const bad = all.some((s) => s.status === "error");
  const blocked = all.some((s) => s.status === "blocked");
  return (
    <details className="ml-auto max-w-[85%] text-xs">
      <summary className="cursor-pointer text-phx-muted text-right">
        {countSteps(spans)} step{countSteps(spans) > 1 ? "s" : ""}: {spans.map((s) => s.name).join(" → ")}
        {blocked && <> <Badge tone="warn">blocked</Badge></>}
        {bad && <> <Badge tone="bad">error</Badge></>}
      </summary>
      <div className="mt-1 space-y-1">{spans.map((s) => <Step key={s.id} span={s} tz={tz} />)}</div>
    </details>
  );
}

function Step({ span: s, tz }: { span: SpanNode; tz: string }) {
  const d = (s.detail ?? {}) as Record<string, unknown>;
  const docs = Array.isArray(d.documents) ? (d.documents as { id?: unknown; content?: unknown; score?: unknown }[]) : [];
  const facts = [
    s.model && (s.role ? `${s.model} (${s.role})` : s.model),
    (s.inputTokens != null || s.outputTokens != null) && `${fmtInt(s.inputTokens)} in / ${fmtInt(s.outputTokens)} out`,
    s.cacheReadTokens ? `${fmtInt(s.cacheReadTokens)} cached` : null,
    s.type === "llm" && (s.costUsd != null ? fmtUsd(s.costUsd) : "unpriced"),
    s.latencyMs != null && fmtMs(s.latencyMs),
  ].filter(Boolean);
  return (
    <div className={`rounded-lg p-2.5 text-xs ${s.status === "error" ? "bg-phx-bad-soft" : s.status === "blocked" ? "bg-phx-warn-soft" : "bg-phx-panel"}`}>
      <div className="flex flex-wrap gap-2 items-center">
        <Pill tone={TYPE_TONE[s.type]}>{TYPE_LABEL[s.type] ?? s.type}</Pill>
        <span className="text-phx-fg">{s.name}</span>
        {s.status !== "ok" && <Badge tone={s.status === "error" ? "bad" : "warn"}>{s.status}</Badge>}
        <span className="text-phx-muted">{facts.join(" · ")}</span>
        <span className="ml-auto text-phx-muted">{fmtTime(s.at, tz)}</span>
      </div>
      {s.status === "error" && errorOf(s) && <p className="mt-1 text-phx-bad">{errorOf(s)}</p>}
      {typeof d.tool === "string" && <p className="mt-1"><span className="text-phx-muted">tool: </span>{d.tool}</p>}
      {docs.length > 0 && (
        <ol className="mt-1.5 space-y-1">
          {docs.map((doc, i) => (
            <li key={i} className="rounded-md bg-phx-bg px-2 py-1" dir="auto">
              <span className="text-phx-muted">{doc.id != null ? String(doc.id) : `#${i + 1}`}{typeof doc.score === "number" ? ` (${doc.score.toFixed(2)})` : ""} </span>{String(doc.content ?? "")}
            </li>
          ))}
        </ol>
      )}
      <Detail label="System prompt" value={d.system} />
      <Detail label="Input" value={d.input} />
      <Detail label="Output" value={d.output} />
      <Detail label="Tool parameters" value={d.toolParameters} />
      <Raw span={s} />
      {s.children.length > 0 && <div className="mt-1.5 space-y-1 border-l border-phx-line-strong pl-2.5">{s.children.map((c) => <Step key={c.id} span={c} tz={tz} />)}</div>}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: unknown }) {
  if (value == null || value === "") return null;
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-phx-muted hover:text-phx-fg">{label}</summary>
      <pre dir="auto" className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-phx-bg p-2.5 font-mono text-[11px] leading-relaxed text-phx-text">{text}</pre>
    </details>
  );
}

function Raw({ span, align }: { span: SpanNode; align?: "left" }) {
  if (span.raw == null) return null;
  return (
    <details className={`mt-1 text-xs ${align === "left" ? "max-w-[85%]" : ""}`}>
      <summary className="cursor-pointer text-phx-muted hover:text-phx-fg">Raw data</summary>
      <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-phx-tile p-2.5 font-mono text-[11px] leading-relaxed text-phx-text">{JSON.stringify(span.raw, null, 2)}</pre>
    </details>
  );
}
