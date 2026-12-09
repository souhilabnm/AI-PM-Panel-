import type { ImportReport } from "@/ingest/store";
import { Badge } from "@/ui/ui";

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
                <span className="text-phx-muted">{n(m.calls)} calls</span>
                {!m.priced && <Badge tone="warn">no price</Badge>}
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
                <span className="text-phx-muted">Turns off: {m.disables}.</span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {report.notFound.length > 0 && (
        <Block title="Not in these traces">
          <ul className="space-y-1.5">
            {report.notFound.map((m) => (
              <li key={m.field}><span className="font-medium">{m.field}</span> <span className="text-phx-muted">— turns off: {m.disables}.</span></li>
            ))}
          </ul>
        </Block>
      )}

      {report.errorCount > 0 && (
        <Block title={`Problems (${n(report.errorCount)})`} tone="danger">
          <ul className="space-y-1">
            {report.errors.map((e, i) => (
              <li key={i}>{e.line != null && <span className="font-mono text-phx-muted">line {e.line}: </span>}{e.message}</li>
            ))}
            {report.errorCount > report.errors.length && <li className="text-phx-muted">…and {n(report.errorCount - report.errors.length)} more</li>}
          </ul>
        </Block>
      )}

      {report.unmappedAttributes.length > 0 && (
        <details>
          <summary className="cursor-pointer text-phx-muted">Fields the panel did not map ({report.unmappedAttributes.length}) — kept as raw data</summary>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {report.unmappedAttributes.map((u) => (
              <li key={u.key} className="rounded-md bg-phx-hover px-1.5 py-0.5 font-mono text-xs text-phx-text">{u.key} <span className="text-phx-muted">×{u.count}</span></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-phx-tile px-4 py-3" title={hint}>
      <dt className="text-xs text-phx-muted">{label}</dt>
      <dd className="mt-1.5 text-[20px] leading-none tabular-nums text-phx-fg">{value}</dd>
    </div>
  );
}

function Block({ title, tone, children }: { title: string; tone?: "danger"; children: React.ReactNode }) {
  return (
    <section className={`rounded-xl p-3.5 ${tone === "danger" ? "bg-phx-bad-soft" : "border border-phx-line"}`}>
      <h3 className={`mb-2 ${tone === "danger" ? "text-phx-bad" : "text-phx-fg"}`}>{title}</h3>
      {children}
    </section>
  );
}
