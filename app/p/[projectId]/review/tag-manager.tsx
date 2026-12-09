"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Tag } from "@/review/store";
import { createTagAction, deleteTagAction, updateTagAction } from "../review-actions";
import { btn } from "@/ui/ui";

export function TagManager({ projectId, tags }: { projectId: string; tags: Tag[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", description: "" });

  function act(fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) { setError(r.error ?? "Failed"); return; }
      after?.();
      router.refresh();
    });
  }

  return (
    <div className="space-y-3 text-sm">
      {tags.length > 0 && (
        <ul className="divide-y divide-phx-line rounded-xl border border-phx-line">
          {tags.map((t) => (
            <li key={t.name} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
              {editing === t.name ? (
                <>
                  <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-label="Tag name" maxLength={60} className="rounded-lg border border-phx-line bg-phx-bg px-2.5 py-1 focus:outline-none focus:border-phx-brand" />
                  <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} aria-label="Description" placeholder="Description" className="min-w-0 flex-1 rounded-lg border border-phx-line bg-phx-bg px-2.5 py-1 focus:outline-none focus:border-phx-brand" />
                  <button type="button" disabled={pending} onClick={() => act(() => updateTagAction(projectId, t.name, draft), () => setEditing(null))} className={btn.small}>Save</button>
                  <button type="button" onClick={() => setEditing(null)} className="text-xs text-phx-muted hover:text-phx-fg">Cancel</button>
                </>
              ) : (
                <>
                  <Link href={`/p/${projectId}/conversations?tag=${encodeURIComponent(t.name)}`} className="text-phx-fg hover:underline">{t.name}</Link>
                  <span className="text-xs text-phx-muted tabular-nums">{t.count} conversation{t.count === 1 ? "" : "s"}</span>
                  {t.description && <span className="min-w-0 flex-1 text-phx-muted">{t.description}</span>}
                  <span className="ml-auto flex gap-3">
                    <button type="button" onClick={() => { setEditing(t.name); setDraft({ name: t.name, description: t.description }); }} className="text-xs text-phx-link hover:underline">Edit</button>
                    <button type="button" disabled={pending}
                      onClick={() => { if (confirm(`Delete the tag "${t.name}"? It is removed from ${t.count} review${t.count === 1 ? "" : "s"}.`)) act(() => deleteTagAction(projectId, t.name)); }}
                      className="text-xs text-phx-bad hover:underline">Delete</button>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => { e.preventDefault(); act(() => createTagAction(projectId, name, desc), () => { setName(""); setDesc(""); }); }} className="flex flex-wrap gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New tag, e.g. wrong delivery time" maxLength={60} aria-label="New tag name" className="rounded-lg border border-phx-line bg-phx-bg px-3 py-1.5 focus:outline-none focus:border-phx-brand" />
        <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What it means (optional)" aria-label="New tag description" className="min-w-0 flex-1 rounded-lg border border-phx-line bg-phx-bg px-3 py-1.5 focus:outline-none focus:border-phx-brand" />
        <button disabled={pending || !name.trim()} className={btn.secondary}>Add tag</button>
      </form>
      {error && <p role="alert" className="text-phx-bad">{error}</p>}
    </div>
  );
}
