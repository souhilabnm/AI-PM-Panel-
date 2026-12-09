import Link from "next/link";
import { asc } from "drizzle-orm";
import { getProject } from "@/projects/registry";
import { costSummary, type CostSummary } from "@/analytics/cost";
import { asRange, RANGE_LABEL } from "@/analytics/range";
import { priceLog } from "@/cost/edit";
import { projectDb } from "@/db/project-db";
import { prices } from "@/db/project-schema";
import { fmtDate, fmtInt, fmtUsd } from "@/lib/format";
import { Badge, Banner, PageHeader, Panel, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { StackedDaily } from "@/ui/charts";
import { RangePicker } from "../range-picker";
import { PriceForm, RemovePrice } from "./price-form";

export const dynamic = "force-dynamic";

const ROLE_LABEL: Record<string, string> = { chatbot: "Chatbot replies", rewrite: "Query rewrite", router: "Router", judge: "Judge", simulated_customer: "Test customer", embedding: "Embeddings", unknown: "No role" };
const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));

export default async function CostPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ range?: string }> }) {
  const { projectId } = await params;
  const range = asRange((await searchParams).range);
  const project = getProject(projectId)!;
  const c = costSummary(projectId, range);
  const base = `/p/${projectId}`;
  const noPrice = c.byModel.filter((m) => !m.hasPrice && m.model !== "(no model)");
  const noPriceCalls = noPrice.reduce((a, m) => a + m.calls, 0);
  const priceRows = projectDb(projectId).select().from(prices).orderBy(asc(prices.model), asc(prices.effectiveFrom)).all();
  const log = priceLog(projectId).slice(0, 20);

  return (
    <>
      <PageHeader title="Cost" description="What your chatbot's model calls cost: by day, model and role, per conversation, and against your cost cap. Calls without tokens or a price are counted apart, never estimated." />
      <div className="mb-6"><RangePicker base={`${base}/cost`} range={range} /></div>

      {noPrice.length > 0 && (
        <Banner action={<a href="#prices" className="text-sm text-phx-link underline underline-offset-2 whitespace-nowrap">Set a price</a>}>
          {noPrice.length === 1 ? "1 model has" : `${noPrice.length} models have`} no price: {noPrice.map((m) => m.model).join(", ")}.
          {" "}{noPriceCalls === 1 ? "Its 1 call is" : `Their ${noPriceCalls} calls are`} left out of every total.
        </Banner>
      )}

      <Tiles cols={4}>
        <Tile label="Total spend" value={fmtUsd(c.total)} sub={`${RANGE_LABEL[range]} · ${fmtInt(c.calls - c.unpricedCalls)} priced calls`} />
        <Tile label="Real conversations" value={fmtUsd(c.real)} sub={`${c.conversations} conversations with a model call`} />
        <Tile label="Per conversation" value={fmtUsd(c.perConversation)} tone={c.cap != null && c.perConversation != null && c.perConversation > c.cap ? "bad" : undefined}
          sub={`Average${c.cap != null ? ` · cap ${fmtUsd(c.cap)}${c.overCap.length ? ` · ${c.overCap.length} over` : ""}` : " · no cap in bot.yaml"}`} />
        <Tile label="Unpriced calls" value={fmtInt(c.unpricedCalls)} tone={c.unpricedCalls ? "warn" : undefined} sub={c.unpricedCalls ? "No tokens or no price: not counted" : "Every call is priced"} />
      </Tiles>

      <PromptSizeNote p={c.promptSize} range={RANGE_LABEL[range]} />

      <div className="mt-6 grid xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 min-w-0">
          <StackedDaily title="Daily cost" subtitle={`${RANGE_LABEL[range]}, priced model calls, by model`} unit="usd"
            days={c.days.map((d) => ({ date: d.date, values: d.byModel }))} series={c.models.map((m) => ({ key: m, label: m }))} empty="No priced model calls in this range." />
        </div>
        <div className="rounded-xl border border-phx-line px-5 pt-4 pb-4">
          <div className="text-[15px] text-phx-fg">Where it goes</div>
          <div className="text-sm text-phx-muted mb-3">Spend by role of the model call</div>
          <ul className="divide-y divide-phx-line">
            {c.byRole.map((r) => (
              <li key={r.role} className="py-2.5">
                <div className="flex items-center gap-3 text-sm">
                  <span className="flex-1 text-phx-fg">{ROLE_LABEL[r.role] ?? r.role}</span>
                  <span className="tabular-nums text-phx-text">{fmtUsd(r.usd)}</span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-phx-hover">
                  <div className="h-full rounded-full bg-phx-brand" style={{ width: `${c.total ? Math.max(2, (r.usd / c.total) * 100) : 0}%` }} />
                </div>
              </li>
            ))}
            {!c.byRole.length && <li className="py-6 text-center text-sm text-phx-muted">No spend in this range.</li>}
          </ul>
          <dl className="mt-3 grid grid-cols-2 gap-y-1 text-xs">
            <dt className="text-phx-muted">Real conversations</dt><dd className="text-right tabular-nums">{fmtUsd(c.real)}</dd>
            <dt className="text-phx-muted">Test runs</dt><dd className="text-right tabular-nums">{fmtUsd(c.tests)}</dd>
          </dl>
        </div>
      </div>

      <SectionTitle>Models</SectionTitle>
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[640px]">
          <thead><tr className="text-left text-phx-muted border-b border-phx-line">
            <th className="py-2.5 pr-4 font-normal">Model</th><th className="py-2.5 pr-4 font-normal text-right">Calls</th>
            <th className="py-2.5 pr-4 font-normal text-right">Tokens in / out</th><th className="py-2.5 pr-4 font-normal text-right">Spend</th>
            <th className="py-2.5 pr-4 font-normal text-right">Per call</th><th className="py-2.5 font-normal">Price</th>
          </tr></thead>
          <tbody>
            {c.byModel.map((m) => (
              <tr key={m.model} className="border-b border-phx-line">
                <td className="py-3 pr-4 font-mono text-[12.5px] text-phx-fg">{m.model}</td>
                <td className="py-3 pr-4 text-right tabular-nums">{fmtInt(m.calls)}</td>
                <td className="py-3 pr-4 text-right tabular-nums text-phx-text">{fmtInt(m.inputTokens)} / {fmtInt(m.outputTokens)}</td>
                <td className="py-3 pr-4 text-right tabular-nums">{m.calls > m.unpriced ? fmtUsd(m.usd) : "—"}</td>
                <td className="py-3 pr-4 text-right tabular-nums text-phx-text">{m.calls > m.unpriced ? fmtUsd(m.usd / (m.calls - m.unpriced)) : "—"}</td>
                <td className="py-3">{m.hasPrice ? (m.unpriced ? <Badge tone="warn">{m.unpriced} without tokens</Badge> : <Badge tone="ok">priced</Badge>) : <Badge tone="warn">no price</Badge>}</td>
              </tr>
            ))}
            {!c.byModel.length && <tr><td colSpan={6} className="py-8 text-center text-phx-muted">No model calls in this range.</td></tr>}
          </tbody>
        </table>
      </div>

      <SectionTitle right={c.cap != null ? <span className="text-xs text-phx-muted">Cap {fmtUsd(c.cap)} per conversation</span> : null}>Most expensive conversations</SectionTitle>
      {c.top.length ? (
        <ul className="rounded-xl border border-phx-line divide-y divide-phx-line">
          {c.top.map((t) => (
            <li key={t.traceId}>
              <Link href={`${base}/conversations/${t.traceId}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-phx-panel">
                <span className="flex-1 min-w-0 truncate text-phx-fg">{t.externalId ?? t.traceId}</span>
                <span className="text-xs text-phx-muted">{fmtDate(t.startedAt, project.timezone)} · {t.calls} call{t.calls > 1 ? "s" : ""}</span>
                {c.cap != null && t.cost > c.cap && <Badge tone="bad">over cap</Badge>}
                <span className="w-24 text-right tabular-nums">{fmtUsd(t.cost)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-phx-muted">No priced conversations in this range.</p>}

      <div id="prices" className="scroll-mt-6">
        <SectionTitle right={<span className="text-xs text-phx-muted">USD per 1M tokens</span>}>Prices</SectionTitle>
      </div>
      {priceRows.length > 0 && (
        <div className="overflow-x-auto mb-5">
          <table className="w-full text-sm min-w-[640px]">
            <thead><tr className="text-left text-phx-muted border-b border-phx-line">
              {["Model", "Input", "Output", "Cache read", "Cache write", "From", "Set in", ""].map((h, i) => <th key={i} className="py-2.5 pr-4 font-normal">{h}</th>)}
            </tr></thead>
            <tbody>
              {priceRows.map((r) => (
                <tr key={r.id} className="border-b border-phx-line">
                  <td className="py-3 pr-4 font-mono text-[12.5px]">{r.model}</td>
                  <td className="py-3 pr-4 tabular-nums">{r.input}</td>
                  <td className="py-3 pr-4 tabular-nums">{r.output}</td>
                  <td className="py-3 pr-4 tabular-nums text-phx-text">{r.cacheRead ?? "—"}</td>
                  <td className="py-3 pr-4 tabular-nums text-phx-text">{r.cacheWrite ?? "—"}</td>
                  <td className="py-3 pr-4">{r.effectiveFrom}</td>
                  <td className="py-3 pr-4">{r.origin === "pm" ? <Badge tone="info">here</Badge> : <Badge>bot.yaml</Badge>}</td>
                  <td className="py-3 text-right">{r.origin === "pm" && <RemovePrice projectId={projectId} id={r.id} model={r.model} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Panel title="Set a price">
        <PriceForm projectId={projectId} suggest={noPrice.map((m) => m.model)} />
      </Panel>
      {log.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-phx-muted hover:text-phx-fg">Price changes ({log.length})</summary>
          <ul className="mt-2 space-y-1 text-xs text-phx-text">
            {log.map((e, i) => (
              <li key={i}>{fmtDate(e.at, project.timezone)} · {e.action === "set" ? `set ${e.model} to ${e.input} in / ${e.output} out from ${e.effectiveFrom}` : `removed the price of ${e.model} from ${e.effectiveFrom}`} · {e.priced} priced, {e.unpriced} unpriced after</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** Prompt size against the model's long-prompt price step (above it the whole call costs more). */
function PromptSizeNote({ p, range }: { p: CostSummary["promptSize"]; range: string }) {
  const l = p.largest;
  if (!l || l.step == null) return null;
  const mult = l.multiplier ? `${l.multiplier}x` : "more";
  const largest = `Largest prompt: ${k(l.tokens)} tokens on ${l.model}, price step at ${k(l.step)}.`;
  if (p.over > 0)
    return <div className="mt-4"><Banner tone="bad">{p.over} {p.over === 1 ? "call" : "calls"} went over the {k(l.step)}-token prompt size ({range.toLowerCase()}). Above it the whole call is priced {mult}. {largest} Usual causes: very long conversations or too much retrieved text in the prompt.</Banner></div>;
  if (p.near) return <div className="mt-4"><Banner tone="info">Prompts are getting close to the price step: above {k(l.step)} tokens a call costs {mult}. {largest}</Banner></div>;
  return <p className="mt-3 text-xs text-phx-muted">{largest} Calls above it cost {mult}; none so far.</p>;
}
