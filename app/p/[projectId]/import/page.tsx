import { headers } from "next/headers";
import { desc } from "drizzle-orm";
import { projectDb } from "@/db/project-db";
import { imports } from "@/db/project-schema";
import { FORMAT_LABEL } from "@/ingest";
import type { ImportReport } from "@/ingest/store";
import { getProject } from "@/projects/registry";
import { DropZone } from "./drop-zone";
import { ReportView } from "./report-view";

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
    <div className="max-w-4xl space-y-10">
      <header>
        <h1 className="text-xl font-semibold">Import traces</h1>
        <p className="mt-1 text-muted">Bring in your chatbot&apos;s conversations. Re-importing the same file only adds what is new.</p>
      </header>

      <DropZone projectId={projectId} formats={Object.entries(FORMAT_LABEL).map(([value, label]) => ({ value, label }))} />

      <section>
        <h2 className="mb-2 font-semibold">Live from your bot</h2>
        <p className="text-sm text-muted">
          Point your bot&apos;s OpenTelemetry exporter (OTLP over HTTP, <strong>JSON</strong> encoding) at this address while the panel is running.
          Conversations are grouped by <code className="font-mono">session.id</code>.
        </p>
        <code className="mt-2 block overflow-x-auto rounded-md border border-line bg-surface px-3 py-2 font-mono text-sm">{liveUrl}</code>
      </section>

      <section>
        <h2 className="mb-3 font-semibold">Import history</h2>
        {history.length === 0 ? (
          <p className="text-sm text-muted">Nothing imported yet.</p>
        ) : (
          <ul className="space-y-2">
            {history.map((h) => {
              const r = h.report as ImportReport | { error: string } | null;
              const ok = r && "conversations" in r;
              return (
                <li key={h.id}>
                  <details className="rounded-lg border border-line bg-surface">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                      <span className="font-medium">{h.fileName ?? (h.way === "live" ? "Live" : h.way)}</span>
                      <span className="text-muted">{FORMAT_LABEL[h.format as keyof typeof FORMAT_LABEL] ?? h.format}</span>
                      <span className="text-muted">{fmt(h.startedAt)}</span>
                      {ok && <span>{r.conversations.added} new · {r.conversations.extended} extended · {r.conversations.duplicates} already there</span>}
                      {h.status === "failed" && <span className="text-danger">failed</span>}
                      {ok && r.errorCount > 0 && <span className="text-danger">{r.errorCount} problems</span>}
                    </summary>
                    <div className="border-t border-line p-4">
                      {ok ? <ReportView report={r} /> : <p className="text-sm text-danger">{(r as { error?: string })?.error ?? "No report"}</p>}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
