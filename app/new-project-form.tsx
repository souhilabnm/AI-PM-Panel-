"use client";

import { useActionState } from "react";
import { btn, field } from "@/ui/ui";
import { createProjectAction, type FormState } from "./actions";

export function NewProjectForm({ timezones, defaultTimezone }: { timezones: string[]; defaultTimezone: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createProjectAction, {});
  const v = state.values;
  return (
    <form action={action} className="space-y-4">
      <Field label="Chatbot name" hint="One project per chatbot.">
        <input name="name" required maxLength={80} defaultValue={v?.name} placeholder="e.g. Support assistant" className={`${field} w-full`} />
      </Field>
      <Field label="Description" hint="Optional. What the bot does.">
        <input name="description" maxLength={300} defaultValue={v?.description} className={`${field} w-full`} />
      </Field>
      <Field label="Timezone" hint="Days in charts and cost start at midnight in this timezone.">
        <select name="timezone" defaultValue={v?.timezone || defaultTimezone} className={`${field} w-full`}>
          {timezones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
        </select>
      </Field>
      {state.error && <p role="alert" className="text-sm text-phx-bad">{state.error}</p>}
      <button disabled={pending} className={btn.primary}>{pending ? "Creating…" : "Create project"}</button>
    </form>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm text-phx-fg">{label}</span>
      {children}
      {hint && <span className="block text-xs text-phx-muted">{hint}</span>}
    </label>
  );
}
