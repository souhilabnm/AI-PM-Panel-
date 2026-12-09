"use client";
/** Import past prompt and guardrail versions with their real dates (src/profile/history.ts). */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn, field } from "@/ui/ui";

type Res = { ok: true; message: string } | { ok: false; issues?: { path: string; message: string }[]; error?: string };

export function HistoryForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Res | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setRes(null);
    try {
      const r: Res = await (await fetch(`/api/p/${projectId}/history`, { method: "POST", body: new FormData(e.currentTarget) })).json();
      setRes(r);
      if (r.ok) router.refresh();
    } catch { setRes({ ok: false, error: "Could not reach the panel. Is it still running?" }); }
    finally { setBusy(false); }
  }

  return (
    <details className="mt-8 rounded-xl border border-phx-line">
      <summary className="cursor-pointer px-4 py-3 text-sm text-phx-fg">Import version history</summary>
      <div className="px-4 pb-4 space-y-3 text-sm text-phx-text">
        <p className="text-phx-muted">
          Past prompts and guardrail sets, each with its real date and note. They are added as history only: the current prompt and the
          active rules stay as they are. Importing the same file again adds nothing.
        </p>
        <pre className="rounded-lg bg-phx-hover p-3 text-[12px] font-mono whitespace-pre-wrap">{`{
  "prompts":    [{ "version": "v3", "created_at": "2026-11-18", "note": "…", "text": "…" }],
  "guardrails": [{ "version": "g-v1", "created_at": "2026-11-18", "note": "…",
                   "rules": [{ "id": "no-price", "kind": "regex", "applies_to": "reply", "pattern": "…" }] }]
}`}</pre>
        <form onSubmit={submit} className="flex flex-wrap items-center gap-3">
          <input type="file" name="file" accept=".json,application/json" required className={field} />
          <button type="submit" disabled={busy} className={btn.primary}>{busy ? "Importing…" : "Import"}</button>
        </form>
        {res?.ok && <p className="text-phx-ok">{res.message}</p>}
        {res && !res.ok && (
          <div className="text-phx-bad">
            {res.error ?? "Not imported. Fix these and try again:"}
            {res.issues && <ul className="list-disc pl-5">{res.issues.map((i, n) => <li key={n}>{i.path ? <code className="font-mono">{i.path}</code> : null} {i.message}</li>)}</ul>}
          </div>
        )}
      </div>
    </details>
  );
}
