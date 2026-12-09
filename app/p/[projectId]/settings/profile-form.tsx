"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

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
        <span className="text-sm font-medium">bot.yaml</span>
        <input type="file" name="profile" accept=".yaml,.yml" required className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1.5" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">System prompt file</span>
        <input type="file" name="prompt" accept=".md,.txt" className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1.5" />
        <span className="block text-xs text-muted">Only if bot.yaml uses <code className="font-mono">system_prompt.file</code>.</span>
      </label>
      <button disabled={busy} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
        {busy ? "Checking…" : hasProfile ? "Upload new version" : "Upload profile"}
      </button>

      {result && !result.ok && (
        <div role="alert" className="rounded-md border border-danger/40 p-3 text-sm">
          <p className="mb-2 font-medium text-danger">The profile was not saved. Fix these and upload again:</p>
          <ul className="space-y-1">
            {result.issues.map((i, k) => (
              <li key={k}>
                {i.line != null && <span className="font-mono text-muted">line {i.line} </span>}
                {i.path && <span className="font-mono">{i.path}: </span>}
                {i.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result?.ok && (
        <div className="rounded-md border border-line p-3 text-sm" aria-live="polite">
          <p className="font-medium">Saved as {result.version}.</p>
          <p className="text-muted">{result.priced} model calls priced, {result.unpriced} unpriced.</p>
          {result.warnings.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
        </div>
      )}
    </form>
  );
}
