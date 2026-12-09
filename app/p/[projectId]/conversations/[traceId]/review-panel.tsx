"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ANGLES, ANGLE_LABEL, angleVerdict, derivedLabel, type Answer, type Answers, type Question } from "@/review/questions";
import type { Review } from "@/review/store";
import { createTagAction, saveReviewAction } from "../../review-actions";

const CHOICES: [Answer, string][] = [["yes", "Yes"], ["no", "No"], ["na", "n/a"]];

export function ReviewPanel({ projectId, traceId, questions, initial, tags, nextHref }: {
  projectId: string; traceId: string; questions: Question[]; initial: Review; tags: string[]; nextHref: string | null;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>(initial.review);
  const [reasons, setReasons] = useState<Record<string, string>>(initial.reasons);
  const [note, setNote] = useState(initial.note);
  const [chosen, setChosen] = useState<string[]>(initial.tags);
  const [allTags, setAllTags] = useState(tags);
  const [manual, setManual] = useState<"pass" | "fail" | null>(initial.label);
  const [newTag, setNewTag] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(Object.keys(initial.review).length > 0);

  const derived = derivedLabel(questions, answers);
  const label = derived ?? manual;
  const answered = questions.filter((q) => answers[q.id]).length;

  function answer(id: string, a: Answer) {
    setAnswers((cur) => ({ ...cur, [id]: a }));
    setMsg(null);
  }

  function save(goNext: boolean) {
    start(async () => {
      const res = await saveReviewAction(projectId, traceId, { answers, reasons, note, tags: chosen, manualLabel: manual });
      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
      setMsg({ ok: true, text: "Saved." });
      if (goNext && nextHref) router.push(nextHref); else router.refresh();
    });
  }

  function addTag() {
    const name = newTag.trim();
    if (!name) return;
    start(async () => {
      const res = await createTagAction(projectId, name);
      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
      setAllTags((t) => [...t, name]);
      setChosen((c) => [...c, name]);
      setNewTag("");
    });
  }

  return (
    <section aria-label="Review" className="space-y-4 rounded-lg border border-line bg-surface p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Your review</h2>
        <span className={`rounded px-2 py-0.5 text-xs font-medium ${label === "pass" ? "bg-success/15 text-success" : label === "fail" ? "bg-danger/15 text-danger" : "text-muted"}`}>
          {label === "pass" ? "Pass" : label === "fail" ? "Fail" : "Not decided"}
        </span>
      </div>

      {!derived && (
        <div>
          <p className="mb-1.5 text-muted">Quick verdict</p>
          <div className="flex gap-2">
            {(["pass", "fail"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setManual(manual === v ? null : v)} aria-pressed={manual === v}
                className={`rounded-md border px-3 py-1 ${manual === v ? (v === "pass" ? "border-success bg-success/15 text-success" : "border-danger bg-danger/15 text-danger") : "border-line"}`}>
                {v === "pass" ? "Pass" : "Fail"}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">Answering the questions decides the verdict for you.</p>
        </div>
      )}

      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="rounded-md border border-line">
        <summary className="cursor-pointer px-3 py-2 font-medium">Questions <span className="font-normal text-muted">({answered} of {questions.length} answered)</span></summary>
        <div className="space-y-4 border-t border-line p-3">
          {ANGLES.map((angle) => {
            const qs = questions.filter((q) => q.angle === angle);
            if (!qs.length) return null;
            const v = angleVerdict(angle, questions, answers);
            return (
              <fieldset key={angle} className="space-y-2">
                <legend className="flex w-full items-center justify-between gap-2 font-medium">
                  {ANGLE_LABEL[angle].label}
                  <span className={`text-xs ${v === "pass" ? "text-success" : v === "fail" ? "text-danger" : "text-muted"}`}>{v === "incomplete" ? "incomplete" : v}</span>
                </legend>
                <p className="text-xs text-muted">{ANGLE_LABEL[angle].ask}</p>
                {qs.map((q) => (
                  <div key={q.id} className="space-y-1.5">
                    <p>{q.text}{q.hint && <span className="block text-xs text-muted">{q.hint}</span>}</p>
                    <div className="flex gap-1" role="radiogroup" aria-label={q.text}>
                      {CHOICES.map(([a, l]) => (
                        <button key={a} type="button" role="radio" aria-checked={answers[q.id] === a} onClick={() => answer(q.id, a)}
                          className={`rounded border px-2.5 py-0.5 text-xs ${answers[q.id] === a ? (a === "yes" ? "border-success bg-success/15 text-success" : a === "no" ? "border-danger bg-danger/15 text-danger" : "border-ink/40 bg-line") : "border-line text-muted"}`}>
                          {l}
                        </button>
                      ))}
                    </div>
                    {answers[q.id] === "no" && (
                      <textarea value={reasons[q.id] ?? ""} onChange={(e) => setReasons((r) => ({ ...r, [q.id]: e.target.value }))} rows={2}
                        placeholder="Why? Quote the reply that shows it." aria-label={`Why: ${q.text}`}
                        className="w-full rounded-md border border-line bg-bg px-2 py-1 text-xs" />
                    )}
                  </div>
                ))}
              </fieldset>
            );
          })}
        </div>
      </details>

      <label className="block space-y-1">
        <span className="font-medium">Note</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What happened, in your words"
          className="w-full rounded-md border border-line bg-bg px-2 py-1.5" />
      </label>

      <div className="space-y-1.5">
        <span className="font-medium">Failure tags</span>
        <div className="flex flex-wrap gap-1.5">
          {allTags.length === 0 && <span className="text-xs text-muted">No tags yet — create one below.</span>}
          {allTags.map((t) => {
            const on = chosen.includes(t);
            return (
              <button key={t} type="button" aria-pressed={on} onClick={() => setChosen((c) => (on ? c.filter((x) => x !== t) : [...c, t]))}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-accent bg-accent-soft text-accent" : "border-line text-muted"}`}>
                {t}
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <input value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }}
            placeholder="New tag" maxLength={60} className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1 text-xs" />
          <button type="button" onClick={addTag} disabled={pending || !newTag.trim()} className="rounded-md border border-line px-2 py-1 text-xs disabled:opacity-50">Add</button>
        </div>
      </div>

      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-success" : "text-danger"}>{msg.text}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => save(false)} disabled={pending} className="rounded-md bg-accent px-4 py-2 font-medium text-white disabled:opacity-60">
          {pending ? "Saving…" : "Save"}
        </button>
        {nextHref && (
          <button type="button" onClick={() => save(true)} disabled={pending} className="rounded-md border border-line px-4 py-2 disabled:opacity-60">Save and next unreviewed</button>
        )}
      </div>
    </section>
  );
}
