"use client";
/** Review form, in the original panel's layout: open coding (note) and axial coding (tags) first, then the questions by angle. */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ANGLES, ANGLE_LABEL, angleVerdict, derivedLabel, type Answer, type Answers, type Question } from "@/review/questions";
import type { Review } from "@/review/store";
import { btn } from "@/ui/ui";
import { createTagAction, saveReviewAction } from "../../review-actions";

const CHOICES: [Answer, string][] = [["yes", "Yes"], ["no", "No"], ["na", "n/a"]];
type V = "pass" | "fail" | "incomplete" | null;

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

  const derived = derivedLabel(questions, answers);
  const label = derived ?? manual;
  const answered = questions.filter((q) => answers[q.id]).length;
  const missingReasons = questions.filter((q) => answers[q.id] === "no" && !reasons[q.id]?.trim()).length;

  function answer(id: string, a: Answer) {
    setAnswers((cur) => {
      const next = { ...cur };
      if (next[id] === a) delete next[id]; // click again to clear
      else next[id] = a;
      return next;
    });
    setMsg(null);
  }

  function save(goNext: boolean) {
    start(async () => {
      const res = await saveReviewAction(projectId, traceId, { answers, reasons, note, tags: chosen, manualLabel: manual });
      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
      setMsg({ ok: true, text: `Saved at ${new Date().toLocaleTimeString()}` });
      if (goNext && nextHref) router.push(nextHref, { scroll: false }); else router.refresh();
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
    <div className="space-y-3 text-sm">
      <div className="space-y-4 rounded-xl bg-phx-tile p-4">
        <label className="block">
          <span className="text-xs text-phx-muted"><span className="text-phx-fg">Open coding</span>: what went wrong, in your own words (or what you were unsure about)</span>
          <textarea value={note} onChange={(e) => { setNote(e.target.value); setMsg(null); }} rows={3} dir="auto"
            className="w-full rounded-lg border border-phx-line bg-phx-bg p-2.5 mt-1.5 focus:outline-none focus:border-phx-brand" />
        </label>
        <div>
          <div className="text-xs text-phx-muted mb-1"><span className="text-phx-fg">Axial coding</span>: failure tags that group your notes</div>
          <div className="flex flex-wrap gap-1">
            {allTags.map((t) => {
              const on = chosen.includes(t);
              return (
                <button key={t} type="button" aria-pressed={on} onClick={() => { setChosen((c) => (on ? c.filter((x) => x !== t) : [...c, t])); setMsg(null); }}
                  className={`rounded-md px-2 py-0.5 text-xs ${on ? "bg-phx-brand text-white" : "bg-phx-bg text-phx-text hover:bg-phx-hover"}`}>
                  {t}
                </button>
              );
            })}
            {!allTags.length && <span className="text-xs text-phx-muted">No tags yet: create your first one below.</span>}
          </div>
          <div className="flex gap-1 mt-2">
            <input value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }}
              placeholder="New tag, e.g. unsupported claim" maxLength={60} aria-label="New tag"
              className="flex-1 min-w-0 rounded-lg border border-phx-line bg-phx-bg px-2.5 py-1.5 text-xs focus:outline-none focus:border-phx-brand" />
            <button type="button" onClick={addTag} disabled={pending || !newTag.trim()} className="text-xs rounded-lg bg-phx-bg hover:bg-phx-hover px-3 disabled:opacity-40">Add</button>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 rounded-xl bg-phx-tile px-4 py-2.5">
        <span className="text-xs text-phx-muted">Overall</span>
        <VerdictText v={label} />
        <span className="flex gap-1">{ANGLES.map((a) => <VerdictDot key={a} v={angleVerdict(a, questions, answers)} title={ANGLE_LABEL[a].label} />)}</span>
      </div>

      {!derived && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-phx-line px-4 py-2.5">
          <span className="text-xs text-phx-muted flex-1 min-w-40">Quick verdict, until the questions decide ({answered} of {questions.length} answered)</span>
          {(["pass", "fail"] as const).map((v) => (
            <button key={v} type="button" onClick={() => { setManual(manual === v ? null : v); setMsg(null); }} aria-pressed={manual === v}
              className={`rounded-md px-2.5 py-0.5 text-xs ${manual === v ? (v === "pass" ? "bg-phx-ok-soft text-phx-ok" : "bg-phx-bad-soft text-phx-bad") : "bg-phx-tile text-phx-text hover:bg-phx-hover"}`}>
              {v === "pass" ? "Pass" : "Fail"}
            </button>
          ))}
        </div>
      )}

      <p className="text-xs text-phx-muted">
        Yes = good. One No fails the conversation; it passes when every question is answered with no No. Unsure? Answer No and say why.
        Every No asks for a short reason with a quote from the bot: these become the examples a judge learns from later.
      </p>

      {ANGLES.map((angle) => {
        const qs = questions.filter((q) => q.angle === angle);
        if (!qs.length) return null;
        const info = ANGLE_LABEL[angle];
        return (
          <details key={angle} open className="rounded-xl border border-phx-line">
            <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 rounded-xl hover:bg-phx-panel">
              <span><span className="text-phx-fg">{info.label}</span> <span className="text-xs text-phx-muted">{info.ask}</span></span>
              <VerdictText v={angleVerdict(angle, questions, answers)} />
            </summary>
            <div className="px-4 pb-4 space-y-3">
              {qs.map((q) => (
                <div key={q.id}>
                  <div className={answers[q.id] === "no" ? "text-phx-bad" : "text-phx-fg"}>{q.text}</div>
                  {q.hint && <div className="text-xs text-phx-muted">{q.hint}</div>}
                  <div className="mt-1 flex gap-1" role="radiogroup" aria-label={q.text}>
                    {CHOICES.map(([a, l]) => (
                      <button key={a} type="button" role="radio" aria-checked={answers[q.id] === a} onClick={() => answer(q.id, a)}
                        className={`rounded-md px-2.5 py-0.5 text-xs ${answers[q.id] === a
                          ? a === "yes" ? "bg-phx-ok-soft text-phx-ok" : a === "no" ? "bg-phx-bad-soft text-phx-bad" : "bg-phx-hover text-phx-fg"
                          : "bg-phx-tile text-phx-text hover:bg-phx-hover"}`}>
                        {l}
                      </button>
                    ))}
                  </div>
                  {answers[q.id] === "no" && (
                    <textarea value={reasons[q.id] ?? ""} onChange={(e) => { setReasons((r) => ({ ...r, [q.id]: e.target.value })); setMsg(null); }}
                      rows={2} dir="auto" aria-label={`Why: ${q.text}`} placeholder='Why no? Quote the bot, e.g. It said "it left yesterday" with no tracking source.'
                      className={`mt-1.5 w-full rounded-lg border bg-phx-bg p-2 text-xs focus:outline-none focus:border-phx-brand ${reasons[q.id]?.trim() ? "border-phx-line" : "border-phx-bad"}`} />
                  )}
                </div>
              ))}
            </div>
          </details>
        );
      })}

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={() => save(false)} disabled={pending} className={`${btn.primary} flex-1 py-2`}>{pending ? "Saving…" : "Save review"}</button>
        {nextHref && <button type="button" onClick={() => save(true)} disabled={pending} className={`${btn.secondary} flex-1 py-2`}>Save and next unreviewed</button>}
      </div>
      {missingReasons > 0 && !msg && <div className="text-xs text-phx-bad">{missingReasons} No {missingReasons === 1 ? "answer has" : "answers have"} no reason yet: say why before saving.</div>}
      {msg && <div role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-phx-ok" : "text-phx-bad"}`}>{msg.text}</div>}
    </div>
  );
}

function VerdictText({ v }: { v: V }) {
  const [cls, text] = v === "pass" ? ["text-phx-ok", "pass"] : v === "fail" ? ["text-phx-bad", "fail"] : ["text-phx-muted", "not finished"];
  return <span className={`text-xs whitespace-nowrap ${cls}`}>{text}</span>;
}

function VerdictDot({ v, title }: { v: V; title: string }) {
  const c = v === "pass" ? "bg-phx-ok" : v === "fail" ? "bg-phx-bad" : "bg-phx-line-strong";
  return <span title={`${title}: ${v === "pass" || v === "fail" ? v : "not finished"}`} className={`inline-block w-2.5 h-2.5 rounded-full ${c}`} />;
}
