"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ImportReport } from "@/ingest/store";
import { ReportView } from "./report-view";

type Done = { name: string; report?: ImportReport; error?: string };

export function DropZone({ projectId, formats }: { projectId: string; formats: { value: string; label: string }[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [format, setFormat] = useState("");
  const [results, setResults] = useState<Done[]>([]);

  async function upload(files: FileList | File[]) {
    const list = [...files];
    const done: Done[] = [];
    for (const f of list) {
      setBusy(f.name);
      const body = new FormData();
      body.set("file", f);
      if (format) body.set("format", format);
      try {
        const res = await fetch(`/api/p/${projectId}/import`, { method: "POST", body });
        const json = await res.json();
        done.push(res.ok ? { name: f.name, report: json.report } : { name: f.name, error: json.error ?? `Failed (${res.status})` });
      } catch {
        done.push({ name: f.name, error: "Could not reach the panel. Is it still running?" });
      }
    }
    setBusy(null);
    setResults(done);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) upload(e.dataTransfer.files); }}
        className={`rounded-lg border-2 border-dashed p-8 text-center transition-colors ${over ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}
      >
        <p className="font-medium">{busy ? `Importing ${busy}…` : "Drop trace files here"}</p>
        <p className="mt-1 text-sm text-muted">OTLP JSON or JSONL · chat log JSONL · chat log CSV · up to 50 MB each</p>
        <button type="button" disabled={!!busy} onClick={() => input.current?.click()}
          className="mt-4 rounded-md bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Choose files</button>
        <input ref={input} type="file" multiple accept=".json,.jsonl,.ndjson,.csv" className="hidden"
          onChange={(e) => { if (e.target.files?.length) upload(e.target.files); e.target.value = ""; }} />
      </div>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Format</span>
        <select value={format} onChange={(e) => setFormat(e.target.value)} className="rounded-md border border-line bg-surface px-2 py-1">
          <option value="">Detect automatically</option>
          {formats.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
      </label>
      {results.map((r) => (
        <section key={r.name} className="rounded-lg border border-line bg-surface p-4" aria-live="polite">
          <h3 className="mb-3 font-semibold">{r.name}</h3>
          {r.error ? <p className="text-sm text-danger">{r.error}</p> : r.report && <ReportView report={r.report} />}
        </section>
      ))}
    </div>
  );
}
