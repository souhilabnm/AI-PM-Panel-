import Link from "next/link";
import { getProject } from "@/projects/registry";
import { promptVersions } from "@/profile/store";
import { diffLines } from "@/lib/diff";
import { Badge, Empty, PageHeader, SectionTitle, btn } from "@/ui/ui";
import { fmtDate } from "@/lib/format";
import { HistoryForm } from "./history-form";

export const dynamic = "force-dynamic";

export default async function PromptPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ v?: string; vs?: string }> }) {
  const { projectId } = await params;
  const sp = await searchParams;
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  const versions = promptVersions(projectId);
  if (!versions.length) {
    return (
      <>
        <PageHeader title="Prompt" description="Your chatbot's system prompt, every version of it, and what changed between them." />
        <Empty title="No system prompt yet" action={<Link href={`${base}/settings`} className={btn.primary}>Open settings</Link>}>
          Add <code className="font-mono text-[12.5px]">system_prompt</code> to bot.yaml (inline text, or a file you upload with it). Each new prompt becomes a version here.
        </Empty>
        <HistoryForm projectId={project.id} />
      </>
    );
  }
  const shown = versions.find((v) => v.id === sp.v) ?? versions.find((v) => v.active) ?? versions[0];
  const idx = versions.indexOf(shown);
  const other = sp.vs === "none" ? null : versions.find((v) => v.id === sp.vs) ?? versions[idx + 1] ?? null;
  const diff = other ? diffLines(other.content, shown.content) : null;
  const added = diff?.filter((d) => d.kind === "add").length ?? 0, removed = diff?.filter((d) => d.kind === "del").length ?? 0;
  const href = (v: string, vs?: string) => `?v=${encodeURIComponent(v)}${vs ? `&vs=${encodeURIComponent(vs)}` : ""}`;

  return (
    <>
      <PageHeader title="Prompt" description="Your chatbot's system prompt, every version of it, and what changed between them. A new prompt in bot.yaml makes a new version." />

      <div className="grid gap-8 lg:grid-cols-[16rem_1fr]">
        <aside>
          <div className="text-xs text-phx-muted mb-2">Versions</div>
          <ul className="space-y-1">
            {versions.map((v) => (
              <li key={v.id}>
                <Link href={href(v.id)} className={`block rounded-lg px-3 py-2 text-sm ${v.id === shown.id ? "bg-phx-hover text-phx-fg" : "text-phx-text hover:bg-phx-hover"}`}>
                  <span className="flex items-center gap-2"><span className="font-mono text-[12.5px]">{v.version}</span>{v.active && <Badge tone="ok">current</Badge>}</span>
                  <span className="block text-xs text-phx-muted">{fmtDate(v.createdAt, project.timezone)}{v.note ? ` · ${v.note}` : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>

        <section className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg text-phx-fg font-mono">{shown.version}</h2>
            <span className="text-sm text-phx-muted">{shown.content.length.toLocaleString("en")} characters · {shown.content.split(/\n/).length} lines</span>
          </div>
          {versions.length > 1 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-phx-muted">Compare with</span>
              {versions.filter((v) => v.id !== shown.id).map((v) => (
                <Link key={v.id} href={href(shown.id, v.id)} className={`rounded-md px-2 py-0.5 font-mono text-[12.5px] ${other?.id === v.id ? "bg-phx-brand text-white" : "bg-phx-hover text-phx-text"}`}>{v.version}</Link>
              ))}
              <Link href={href(shown.id, "none")} className={`rounded-md px-2 py-0.5 text-xs ${!other ? "bg-phx-brand text-white" : "bg-phx-hover text-phx-text"}`}>full text</Link>
            </div>
          )}

          {diff && other ? (
            <>
              <SectionTitle>Changes from {other.version} <span className="text-sm font-normal"><span className="text-phx-ok">+{added}</span> <span className="text-phx-bad">−{removed}</span> lines</span></SectionTitle>
              <pre dir="auto" className="rounded-xl border border-phx-line overflow-x-auto text-[13px] leading-6 font-mono">
                {diff.map((d, i) => (
                  <div key={i} className={`px-3 whitespace-pre-wrap ${d.kind === "add" ? "bg-phx-ok-soft text-phx-ok" : d.kind === "del" ? "bg-phx-bad-soft text-phx-bad line-through decoration-1" : "text-phx-text"}`}>
                    <span className="select-none inline-block w-4 text-phx-muted">{d.kind === "add" ? "+" : d.kind === "del" ? "−" : " "}</span>{d.text || " "}
                  </div>
                ))}
              </pre>
            </>
          ) : (
            <>
              <SectionTitle>Text</SectionTitle>
              <pre dir="auto" className="rounded-xl border border-phx-line p-4 whitespace-pre-wrap text-[13px] leading-6 font-mono text-phx-text">{shown.content}</pre>
            </>
          )}
          <p className="mt-4 text-sm text-phx-muted">Drafts for guardrails and judge criteria from this prompt are on the <Link href={`${base}/setup`} className="text-phx-link underline underline-offset-2">Setup page</Link>.</p>
          <HistoryForm projectId={project.id} />
        </section>
      </div>
    </>
  );
}
