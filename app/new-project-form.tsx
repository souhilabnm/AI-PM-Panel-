"use client";

import { useActionState } from "react";
import { createProjectAction, type FormState } from "./actions";

export function NewProjectForm({ timezones, defaultTimezone }: { timezones: string[]; defaultTimezone: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createProjectAction, {});
  const v = state.values;
  return (
    <form action={action} className="space-y-4">
      <Field label="Chatbot name" hint="One project per chatbot.">
        <input name="name" required maxLength={80} defaultValue={v?.name} placeholder="e.g. Support assistant"
          className="w-full rounded-md border border-line bg-surface px-3 py-2 outline-none focus:border-accent" />
      </Field>
      <Field label="Description" hint="Optional. What the bot does.">
        <input name="description" maxLength={300} defaultValue={v?.description}
          className="w-full rounded-md border border-line bg-surface px-3 py-2 outline-none focus:border-accent" />
      </Field>
      <Field label="Timezone" hint="Days in charts and cost start at midnight in this timezone.">
        <select name="timezone" defaultValue={v?.timezone || defaultTimezone}
          className="w-full rounded-md border border-line bg-surface px-3 py-2 outline-none focus:border-accent">
          {timezones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
        </select>
      </Field>
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <button disabled={pending}
        className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Creating…" : "Create project"}
      </button>
    </form>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}
