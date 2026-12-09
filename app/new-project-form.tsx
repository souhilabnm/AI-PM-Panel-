"use client";

import { useActionState, useEffect, useState } from "react";
import { btn, field, Icon } from "@/ui/ui";
import { createProjectAction, type FormState } from "./actions";

/** Where the learner lands after the project is created. */
const STARTS = [
  {
    key: "connect",
    icon: "wrench",
    title: "Connect my agent's code",
    text: "Give the panel your agent's folder or a zip. It finds the prompt, models and guardrails and drafts the setup for you to check.",
    recommended: true,
  },
  {
    key: "import",
    icon: "inbox",
    title: "Bring in conversations",
    text: "You already have traces or chat logs (JSON, JSONL or CSV). Drop them in and start reviewing.",
  },
  {
    key: "overview",
    icon: "home",
    title: "Look around first",
    text: "Open the empty project. The Overview shows your next step whenever you are ready.",
  },
] as const;

const STEPS = ["Name your agent", "Choose how to start", "Check and create"];

/**
 * New-project wizard: three short steps, one question each.
 * The timezone is taken from this computer; it can be changed on the last step.
 */
export function NewProjectForm({ timezones, defaultTimezone }: { timezones: string[]; defaultTimezone: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createProjectAction, {});
  const v = state.values;
  const [step, setStep] = useState(state.error ? 2 : 0);
  const [name, setName] = useState(v?.name ?? "");
  const [description, setDescription] = useState(v?.description ?? "");
  const [start, setStart] = useState<string>(v?.start || "connect");
  const [timezone, setTimezone] = useState(v?.timezone || defaultTimezone);
  const [editTz, setEditTz] = useState(false);

  // Use this computer's timezone unless the learner already picked one.
  useEffect(() => {
    if (v?.timezone) return;
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (local && timezones.includes(local)) setTimezone(local);
  }, [timezones, v?.timezone]);

  const nameOk = name.trim().length > 0;
  const chosen = STARTS.find((s) => s.key === start) ?? STARTS[0];

  return (
    <form action={action} className="space-y-6" onSubmit={(e) => { if (step < 2) { e.preventDefault(); if (step === 0 && !nameOk) return; setStep(step + 1); } }}>
      <ol className="flex items-center gap-2 text-xs" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li key={label} className="flex items-center gap-2" aria-current={i === step ? "step" : undefined}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-full ${i < step ? "bg-phx-ok-soft text-phx-ok" : i === step ? "bg-phx-brand text-white" : "bg-phx-tile text-phx-muted"}`}>
              {i < step ? <Icon name="check" className="w-3.5 h-3.5" /> : i + 1}
            </span>
            <span className={i === step ? "text-phx-fg" : "text-phx-muted hidden sm:inline"}>{label}</span>
            {i < STEPS.length - 1 && <span className="mx-1 h-px w-6 bg-phx-line" aria-hidden />}
          </li>
        ))}
      </ol>

      {/* Values always travel with the form, whatever step is showing. */}
      <input type="hidden" name="name" value={name} />
      <input type="hidden" name="description" value={description} />
      <input type="hidden" name="start" value={start} />
      <input type="hidden" name="timezone" value={timezone} />

      {step === 0 && (
        <div className="space-y-4">
          <Field label="What is your agent called?" hint="One project per agent: a chatbot, a grader, a school assistant…">
            <input autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Homework helper" className={`${field} w-full`} />
          </Field>
          <Field label="What does it do?" hint="Optional. One sentence is enough.">
            <input maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Answers students' questions about the course" className={`${field} w-full`} />
          </Field>
          <div className="flex justify-end">
            <button type="submit" disabled={!nameOk} className={btn.primary}>Next <Icon name="chevRight" className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-phx-text">How do you want to start with <span className="text-phx-fg">{name.trim()}</span>? You can do the others later.</p>
          <div role="radiogroup" className="grid gap-3">
            {STARTS.map((s) => (
              <label key={s.key} className={`flex cursor-pointer gap-3 rounded-xl border p-4 ${start === s.key ? "border-phx-brand bg-phx-panel" : "border-phx-line hover:bg-phx-panel"}`}>
                <input type="radio" name="start-choice" value={s.key} checked={start === s.key} onChange={() => setStart(s.key)} className="sr-only" />
                <Icon name={s.icon} className="mt-0.5 w-5 h-5 shrink-0 text-phx-brand" />
                <span className="space-y-1">
                  <span className="flex items-center gap-2 text-phx-fg">{s.title}{"recommended" in s && s.recommended && <span className="rounded-md bg-phx-info-soft px-1.5 py-0.5 text-[11px] text-phx-info">Recommended</span>}</span>
                  <span className="block text-xs text-phx-muted">{s.text}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex justify-between">
            <button type="button" onClick={() => setStep(0)} className={btn.secondary}><Icon name="back" className="w-4 h-4" /> Back</button>
            <button type="submit" className={btn.primary}>Next <Icon name="chevRight" className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <dl className="rounded-xl border border-phx-line divide-y divide-phx-line text-sm">
            <Row label="Agent" onEdit={() => setStep(0)}>
              <span className="text-phx-fg">{name.trim()}</span>
              {description.trim() && <span className="block text-xs text-phx-muted">{description.trim()}</span>}
            </Row>
            <Row label="First step" onEdit={() => setStep(1)}><span className="text-phx-fg">{chosen.title}</span></Row>
            <Row label="Timezone" onEdit={() => setEditTz(true)}>
              {editTz ? (
                <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className={`${field} w-full`} aria-label="Timezone">
                  {timezones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                </select>
              ) : <span className="text-phx-fg">{timezone}</span>}
              <span className="block text-xs text-phx-muted">Days in charts and cost start at midnight here.</span>
            </Row>
          </dl>
          {state.error && <p role="alert" className="text-sm text-phx-bad">{state.error}</p>}
          <div className="flex justify-between">
            <button type="button" onClick={() => setStep(1)} className={btn.secondary}><Icon name="back" className="w-4 h-4" /> Back</button>
            <button type="submit" disabled={pending || !nameOk} className={btn.primary}>{pending ? "Creating…" : "Create project"}</button>
          </div>
        </div>
      )}
    </form>
  );
}

function Row({ label, onEdit, children }: { label: string; onEdit: () => void; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <dt className="w-24 shrink-0 text-phx-muted">{label}</dt>
      <dd className="flex-1 min-w-0">{children}</dd>
      <button type="button" onClick={onEdit} className={btn.small}>Change</button>
    </div>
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
