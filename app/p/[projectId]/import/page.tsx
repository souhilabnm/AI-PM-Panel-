import { headers } from "next/headers";
import { desc } from "drizzle-orm";
import { projectDb } from "@/db/project-db";
import { imports } from "@/db/project-schema";
import { FORMAT_LABEL } from "@/ingest";
import type { ImportReport } from "@/ingest/store";
import { getProject } from "@/projects/registry";
import { DropZone } from "./drop-zone";
import { ReportView } from "./report-view";
import { Badge, Icon, PageHeader, SectionTitle } from "@/ui/ui";

export const dynamic = "force-dynamic";

export default async function ImportPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  const history = projectDb(projectId).select().from(imports).orderBy(desc(imports.startedAt)).limit(50).all();
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3100"}`;
  const liveUrl = `${origin}/api/p/${projectId}/otlp/v1/traces`;
  const fmt = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: project.timezone, dateStyle: "medium", timeStyle: "short" });

  return (
    <>
      <PageHeader title="Import traces" description={"Bring in your chatbot's conversations. Re-importing the same file only adds what is new."} />

      <DropZone projectId={projectId} formats={Object.entries(FORMAT_LABEL).map(([value, label]) => ({ value, label }))} />

      <section>
        <SectionTitle>Live from your bot</SectionTitle>
        <p className="text-sm text-phx-text max-w-3xl">
          Point your bot&apos;s OpenTelemetry exporter (OTLP over HTTP, <strong>JSON</strong> encoding) at this address while the panel is running.
          Conversations are grouped by <code className="font-mono">session.id</code>.
        </p>
        <code className="mt-3 block overflow-x-auto rounded-lg bg-phx-tile px-3 py-2 font-mono text-[12.5px] text-phx-fg">{liveUrl}</code>
      </section>

      <section>
        <SectionTitle>Import history</SectionTitle>
        {history.length === 0 ? (
          <p className="text-sm text-phx-muted">Nothing imported yet.</p>
        ) : (
          <ul className="space-y-2">
            {history.map((h) => {
              const r = h.report as ImportReport | { error: string } | null;
              const ok = r && "conversations" in r;
              return (
                <li key={h.id}>
                  <details className="rounded-xl border border-phx-line bg-phx-bg group">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm rounded-xl hover:bg-phx-panel">
                      <Icon name="chevRight" className="phx-chev w-3.5 h-3.5 text-phx-muted transition-transform" />
                      <span className="text-phx-fg">{h.fileName ?? (h.way === "live" ? "Live" : h.way)}</span>
                      <span className="text-phx-muted">{FORMAT_LABEL[h.format as keyof typeof FORMAT_LABEL] ?? h.format}</span>
                      <span className="text-phx-muted">{fmt(h.startedAt)}</span>
                      {ok && <span>{r.conversations.added} new · {r.conversations.extended} extended · {r.conversations.duplicates} already there</span>}
                      {h.status === "failed" && <Badge tone="bad">failed</Badge>}
                      {ok && r.errorCount > 0 && <Badge tone="warn">{r.errorCount} problems</Badge>}
                    </summary>
                    <div className="border-t border-phx-line px-4 py-4">
                      {ok ? <ReportView report={r} /> : <p className="text-sm text-phx-bad">{(r as { error?: string })?.error ?? "No report"}</p>}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
