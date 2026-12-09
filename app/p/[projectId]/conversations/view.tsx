import Link from "next/link";
import { getProject } from "@/projects/registry";
import { filterOptions, listConversations } from "@/conversations/queries";
import { filtersFrom, type Search } from "@/conversations/filters";
import { listTags } from "@/review/store";
import { clip, fmtDate, fmtUsd, qs } from "@/lib/format";
import { Badge, Empty, Icon, Label } from "@/ui/ui";
import { FilterSelect } from "@/ui/filter-select";

export const HEADER = { title: "Conversations", description: "Every conversation you imported or received live, with its outcome, cost and your review. Open one to see every step." };

export const listKeep = (sp: Search) => {
  const f = filtersFrom(sp);
  return { q: f.q, outcome: f.outcome, language: f.language, status: f.status, tag: f.tag, page: f.page && f.page > 1 ? f.page : undefined };
};

/** Conversation list; also rendered behind the conversation drawer. */
export function ConversationsView({ projectId, sp, selectedId }: { projectId: string; sp: Search; selectedId?: string }) {
  const project = getProject(projectId)!;
  const f = filtersFrom(sp);
  const { rows, total, page, pages } = listConversations(projectId, f);
  const opts = filterOptions(projectId);
  const tags = listTags(projectId);
  const keep = listKeep(sp);
  const base = `/p/${projectId}/conversations`;
  const filtered = Boolean(f.q || f.outcome || f.language || f.status || f.tag);

  return (
    <div>
      <form method="get" action={base} className="flex flex-wrap gap-2 items-center mb-4">
        <label className="flex-1 min-w-56 flex items-center gap-2 rounded-lg bg-phx-tile px-3 h-9 border border-transparent focus-within:border-phx-line focus-within:bg-phx-bg">
          <Icon name="search" className="w-4 h-4 text-phx-muted" />
          <input name="q" defaultValue={f.q} placeholder="Search messages, replies or a conversation id" aria-label="Search messages"
            className="flex-1 bg-transparent text-sm text-phx-fg placeholder:text-phx-muted focus:outline-none" />
        </label>
        <FilterSelect name="status" label="Your review" value={f.status} options={[["", "Any"], ["unreviewed", "Not reviewed"], ["pass", "Pass"], ["fail", "Fail"]]} />
        <FilterSelect name="tag" label="Tag" value={f.tag} options={[["", "Any"], ...tags.map((t) => [t.name, t.name] as [string, string])]} />
        <FilterSelect name="outcome" label="Outcome" value={f.outcome} options={[["", "Any"], ...opts.outcomes.map((o) => [o, o] as [string, string])]} />
        <FilterSelect name="language" label="Language" value={f.language} options={[["", "Any"], ...opts.languages.map((o) => [o, o] as [string, string])]} />
        {filtered && <Link href={base} className="text-sm text-phx-link underline underline-offset-2 px-2">Clear filters</Link>}
        <span className="ml-auto text-sm text-phx-muted tabular-nums">{total.toLocaleString("en")} conversation{total === 1 ? "" : "s"}</span>
      </form>

      {rows.length === 0 ? (
        filtered
          ? <Empty title="No conversation matches these filters." action={<Link href={base} className="text-sm text-phx-link underline underline-offset-2">Clear filters</Link>} />
          : <Empty title="No conversations yet." action={<Link href={`/p/${projectId}/import`} className="inline-flex items-center gap-1.5 rounded-lg bg-phx-brand text-white px-3 py-1.5 text-sm hover:opacity-90">Import traces</Link>}>Import a trace file or send traces live to see them here.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[820px]">
            <thead>
              <tr className="text-left text-phx-muted border-b border-phx-line">
                <th className="py-2.5 pr-4 font-normal">Started</th>
                <th className="py-2.5 pr-4 font-normal">First message</th>
                <th className="py-2.5 pr-4 font-normal">Outcome</th>
                <th className="py-2.5 pr-4 font-normal text-right">Turns</th>
                <th className="py-2.5 pr-4 font-normal text-right">Cost</th>
                <th className="py-2.5 font-normal">Your review</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const href = `${base}/${r.id}${qs(keep)}`;
                return (
                  <tr key={r.id} className={`border-b border-phx-line align-top ${r.id === selectedId ? "bg-phx-hover" : "hover:bg-phx-panel"}`}>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <Link className="text-phx-link hover:underline" href={href} scroll={false}>{fmtDate(r.startedAt, project.timezone)}</Link>
                    </td>
                    <td className="py-3 pr-4 max-w-sm">
                      <Link href={href} scroll={false} className="block truncate text-phx-fg" dir="auto" title={r.firstMessage ?? undefined}>
                        {r.firstMessage ? clip(r.firstMessage, 120) : <span className="text-phx-muted">(no user message)</span>}
                      </Link>
                      <div className="text-xs text-phx-muted">
                        {r.externalId}{r.language ? ` · ${r.language}` : ""}
                        {r.errors > 0 && <span className="text-phx-bad"> · {r.errors} error{r.errors > 1 ? "s" : ""}</span>}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-phx-fg">{r.outcome ?? <span className="text-phx-muted">—</span>}</td>
                    <td className="py-3 pr-4 text-right tabular-nums text-phx-text">{r.turns}</td>
                    <td className="py-3 pr-4 text-right tabular-nums text-phx-text whitespace-nowrap">
                      {r.modelCalls === 0 ? <span className="text-phx-muted">—</span>
                        : r.unpricedCalls === r.modelCalls ? <span className="text-phx-muted" title="No price or no token counts for these model calls">unpriced</span>
                        : <>{fmtUsd(r.costUsd)}{r.unpricedCalls > 0 && <div className="text-xs text-phx-muted" title="Model calls without tokens or price">+{r.unpricedCalls} unpriced</div>}</>}
                    </td>
                    <td className="py-3">
                      <Label label={r.label} />
                      {r.tags.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{r.tags.map((t) => <Badge key={t}>{t}</Badge>)}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-center gap-3 text-sm" aria-label="Pages">
          {page > 1 && <Link href={`${base}${qs({ ...keep, page: page - 1 })}`} className="text-phx-link underline underline-offset-2">← Newer</Link>}
          <span className="text-phx-muted">Page {page} of {pages}</span>
          {page < pages && <Link href={`${base}${qs({ ...keep, page: page + 1 })}`} className="text-phx-link underline underline-offset-2">Older →</Link>}
        </nav>
      )}
    </div>
  );
}
