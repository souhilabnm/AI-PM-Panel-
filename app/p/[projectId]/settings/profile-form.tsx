"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn } from "@/ui/ui";

type Issue = { path: string; line: number | null; message: string };
type Result = { ok: true; version: string; warnings: string[]; priced: number; unpriced: number } | { ok: false; issues: Issue[] };

export function ProfileForm({ projectId, hasProfile }: { projectId: string; hasProfile: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/p/${projectId}/profile`, { method: "POST", body: new FormData(e.currentTarget) });
      setResult(await res.json());
      if (res.ok) router.refresh();
    } catch {
      setResult({ ok: false, issues: [{ path: "", line: null, message: "Could not reach the panel. Is it still running?" }] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block space-y-1">
        <span className="text-sm text-phx-fg">bot.yaml</span>
        <input type="file" name="profile" accept=".yaml,.yml" required className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-phx-tile file:text-phx-fg file:px-3 file:py-1.5 hover:file:bg-phx-hover text-phx-text" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm text-phx-fg">System prompt file</span>
        <input type="file" name="prompt" accept=".md,.txt" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-phx-tile file:text-phx-fg file:px-3 file:py-1.5 hover:file:bg-phx-hover text-phx-text" />
        <span className="block text-xs text-phx-muted">Only if bot.yaml uses <code className="font-mono">system_prompt.file</code>.</span>
      </label>
      <button disabled={busy} className={btn.primary}>
        {busy ? "Checking…" : hasProfile ? "Upload new version" : "Upload profile"}
      </button>

      {result && !result.ok && (
        <div role="alert" className="rounded-xl bg-phx-bad-soft px-4 py-3 text-sm">
          <p className="mb-2 text-phx-bad">The profile was not saved. Fix these and upload again:</p>
          <ul className="space-y-1">
            {result.issues.map((i, k) => (
              <li key={k}>
                {i.line != null && <span className="font-mono text-phx-muted">line {i.line} </span>}
                {i.path && <span className="font-mono">{i.path}: </span>}
                {i.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result?.ok && (
        <div className="rounded-xl bg-phx-ok-soft px-4 py-3 text-sm" aria-live="polite">
          <p className="text-phx-ok">Saved as {result.version}.</p>
          <p className="text-phx-muted">{result.priced} model calls priced, {result.unpriced} unpriced.</p>
          {result.warnings.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
        </div>
      )}
    </form>
  );
}
