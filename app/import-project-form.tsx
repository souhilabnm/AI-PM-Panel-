"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn } from "@/ui/ui";

export function ImportProjectForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true); setError(null);
      try {
        const res = await fetch("/api/projects/import", { method: "POST", body: new FormData(e.currentTarget) });
        const r = await res.json();
        if (r.ok) router.push(`/p/${r.id}`);
        else setError(r.error);
      } catch {
        setError("Could not reach the panel. Is it still running?");
      } finally {
        setBusy(false);
      }
    }}>
      <p className="text-sm text-phx-text">Open a project a colleague exported, or one you moved from another computer. It is added as a new project; nothing here is replaced.</p>
      <input type="file" name="file" accept=".pmpanel" required className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-phx-tile file:text-phx-fg file:px-3 file:py-1.5 hover:file:bg-phx-hover text-phx-text" />
      <button disabled={busy} className={btn.secondary}>{busy ? "Importing…" : "Import project"}</button>
      {error && <p role="alert" className="text-sm text-phx-bad">{error}</p>}
    </form>
  );
}
