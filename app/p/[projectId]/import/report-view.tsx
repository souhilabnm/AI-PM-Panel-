import type { ImportReport } from "@/ingest/store";

const n = (v: number) => v.toLocaleString("en");

export function ReportView({ report }: { report: ImportReport }) {
  const c = report.conversations;
  return (
    <div className="space-y-4 text-sm">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="New conversations" value={n(c.added)} />
        <Stat label="Extended" value={n(c.extended)} hint="Conversations that got new turns" />
        <Stat label="Already imported" value={n(c.duplicates)} />
        <Stat label="Model calls" value={n(report.modelCalls)} />
      </dl>

      {report.models.length > 0 && (
        <Block title="Models found">
          <ul className="space-y-1">
            {report.models.map((m) => (
              <li key={m.model} className="flex flex-wrap items-center gap-2">
                <span className="font-mono">{m.model}</span>
                <span className="text-muted">{n(m.calls)} calls</span>
                {!m.priced && <span className="rounded bg-accent-soft px-1.5 py-0.5 text-xs text-accent">no price</span>}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {report.missing.length > 0 && (
        <Block title="Missing in part of the data">
          <ul className="space-y-1.5">
            {report.missing.map((m) => (
              <li key={m.field}>
                <span className="font-medium">{m.field}</span>: missing in {n(m.affected)} of {n(m.of)} {m.unit}.{" "}
                <span className="text-muted">Turns off: {m.disables}.</span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {report.notFound.length > 0 && (
        <Block title="Not in these traces">
          <ul className="space-y-1.5">
            {report.notFound.map((m) => (
              <li key={m.field}><span className="font-medium">{m.field}</span> <span className="text-muted">— turns off: {m.disables}.</span></li>
            ))}
          </ul>
        </Block>
      )}

      {report.errorCount > 0 && (
        <Block title={`Problems (${n(report.errorCount)})`} tone="danger">
          <ul className="space-y-1">
            {report.errors.map((e, i) => (
              <li key={i}>{e.line != null && <span className="font-mono text-muted">line {e.line}: </span>}{e.message}</li>
            ))}
            {report.errorCount > report.errors.length && <li className="text-muted">…and {n(report.errorCount - report.errors.length)} more</li>}
          </ul>
        </Block>
      )}

      {report.unmappedAttributes.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted">Fields the panel did not map ({report.unmappedAttributes.length}) — kept as raw data</summary>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {report.unmappedAttributes.map((u) => (
              <li key={u.key} className="rounded border border-line px-1.5 py-0.5 font-mono text-xs">{u.key} <span className="text-muted">×{u.count}</span></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border border-line bg-surface p-3" title={hint}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-lg font-semibold">{value}</dd>
    </div>
  );
}

function Block({ title, tone, children }: { title: string; tone?: "danger"; children: React.ReactNode }) {
  return (
    <section className={`rounded-md border p-3 ${tone === "danger" ? "border-danger/40" : "border-line"}`}>
      <h3 className={`mb-2 font-medium ${tone === "danger" ? "text-danger" : ""}`}>{title}</h3>
      {children}
    </section>
  );
}
