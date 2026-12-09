"use client";
/** Delete a project: the button works only once the PM types the project's name (the server checks it again). */
import { useActionState, useState } from "react";
import { deleteProjectAction, type FormState } from "../../actions";
import { btn, field } from "@/ui/ui";

export function DeleteProject({ id, name }: { id: string; name: string }) {
  const [typed, setTyped] = useState("");
  const [state, action, pending] = useActionState<FormState, FormData>(deleteProjectAction, {});
  const ok = typed.trim() === name.trim();
  return (
    <form action={action} className="space-y-3 text-sm">
      <input type="hidden" name="id" value={id} />
      <p className="text-phx-text max-w-3xl">
        Deletes <span className="text-phx-fg">{name}</span> and everything in it on this computer: profile, prompts, rules, conversations,
        reviews, test sets and runs. It cannot be undone. To keep a copy, use Export on this page first.
      </p>
      <label className="block">
        <span className="text-phx-muted">Type <span className="font-mono text-phx-fg">{name}</span> to confirm</span>
        <input name="confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className={`${field} mt-1 block w-full max-w-sm`} />
      </label>
      <button disabled={!ok || pending} className={btn.danger}>{pending ? "Deleting…" : "Delete this project"}</button>
      {state.error && <p role="alert" className="text-phx-bad">{state.error}</p>}
    </form>
  );
}
