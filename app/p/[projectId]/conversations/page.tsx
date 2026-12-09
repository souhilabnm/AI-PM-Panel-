import Link from "next/link";
import { getProject } from "@/projects/registry";
import { filterOptions, listConversations } from "@/conversations/queries";
import { filtersFrom, type Search } from "@/conversations/filters";
import { listTags } from "@/review/store";
import { clip, fmtDate, fmtUsd, qs } from "@/lib/format";
import { Label } from "../ui";

export const dynamic = "force-dynamic";


export default async function ConversationsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Search> }) {
  const { projectId } = await params;
  const sp = await searchParams;
  const project = getProject(projectId)!;
  const f = filtersFrom(sp);
  const { rows, total, page, pages } = listConversations(projectId, f);
  const opts = filterOptions(projectId);
  const tags = listTags(projectId);
  const keep = { q: f.q, outcome: f.outcome, language: f.language, status: f.status, tag: f.tag };
  const base = `/p/${projectId}/conversations`;
  const filtered = Object.values(keep).some(Boolean);

  return (
    <div className="max-w-6xl space-y-5">
      <header>
        <h1 className="text-xl font-semibold">Conversations</h1>
        <p className="mt-1 text-muted">{total.toLocaleString("en")} {filtered ? "matching" : "in this project"}. Open one to see every step and review it.</p>
      </header>

      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex min-w-48 flex-1 flex-col gap-1">
          <span className="text-muted">Search messages</span>
          <input name="q" defaultValue={f.q} placeholder="Words in a message or reply, or a conversation id" className="rounded-md border border-line bg-surface px-3 py-1.5" />
        </label>
        <Select name="status" label="Review" value={f.status} options={[["unreviewed", "Not reviewed"], ["pass", "Pass"], ["fail", "Fail"]]} />
        <Select name="tag" label="Failure tag" value={f.tag} options={tags.map((t) => [t.name, t.name])} />
        <Select name="outcome" label="Outcome" value={f.outcome} options={opts.outcomes.map((o) => [o, o])} />
        <Select name="language" label="Language" value={f.language} options={opts.languages.map((o) => [o, o])} />
        <button className="rounded-md bg-accent px-3 py-1.5 font-medium text-white">Filter</button>
        {filtered && <Link href={base} className="px-2 py-1.5 text-muted hover:text-ink">Clear</Link>}
      </form>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-8 text-center text-muted">
          {filtered ? "No conversation matches these filters." : <>No conversations yet. <Link href={`/p/${projectId}/import`} className="text-accent hover:underline">Import traces</Link> to start.</>}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-muted">
              <tr className="border-b border-line">
                {["Started", "First message", "Turns", "Cost", "Outcome", "Review"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => {
                const href = `${base}/${r.id}${qs(keep)}`;
                return (
                  <tr key={r.id} className="hover:bg-accent-soft">
                    <td className="whitespace-nowrap px-3 py-2 text-muted"><Link href={href}>{fmtDate(r.startedAt, project.timezone)}</Link></td>
                    <td className="px-3 py-2">
                      <Link href={href} className="block">
                        {r.firstMessage ? clip(r.firstMessage, 90) : <span className="text-muted">(no user message)</span>}
                        <span className="block text-xs text-muted">
                          {r.externalId}{r.language ? ` · ${r.language}` : ""}{r.errors ? <span className="text-danger"> · {r.errors} error{r.errors > 1 ? "s" : ""}</span> : null}
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2">{r.turns}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {r.modelCalls === 0 ? <span className="text-muted">—</span> : r.unpricedCalls === r.modelCalls ? <span className="text-muted">unpriced</span> : <>{fmtUsd(r.costUsd)}{r.unpricedCalls > 0 && <span className="ml-1 text-xs text-muted" title="Model calls without tokens or price">+{r.unpricedCalls} unpriced</span>}</>}
                    </td>
                    <td className="px-3 py-2">{r.outcome ?? <span className="text-muted">—</span>}</td>
                    <td className="px-3 py-2">
                      <Label label={r.label} />
                      {r.tags.length > 0 && <span className="mt-1 block text-xs text-muted">{r.tags.join(", ")}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav className="flex items-center gap-3 text-sm" aria-label="Pages">
          {page > 1 && <Link href={`${base}${qs({ ...keep, page: page - 1 })}`} className="text-accent hover:underline">← Newer</Link>}
          <span className="text-muted">Page {page} of {pages}</span>
          {page < pages && <Link href={`${base}${qs({ ...keep, page: page + 1 })}`} className="text-accent hover:underline">Older →</Link>}
        </nav>
      )}
    </div>
  );
}

function Select({ name, label, value, options }: { name: string; label: string; value?: string; options: string[][] }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-muted">{label}</span>
      <select name={name} defaultValue={value ?? ""} className="rounded-md border border-line bg-surface px-2 py-1.5">
        <option value="">All</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}
