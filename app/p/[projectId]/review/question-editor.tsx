"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ANGLES, ANGLE_LABEL, type Angle, type Question } from "@/review/questions";
import { resetQuestionsAction, saveQuestionsAction } from "../review-actions";

export function QuestionEditor({ projectId, initial, customised }: { projectId: string; initial: Question[]; customised: boolean }) {
  const router = useRouter();
  const [qs, setQs] = useState(initial);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(qs) !== JSON.stringify(initial);

  const set = (id: string, patch: Partial<Question>) => setQs((cur) => cur.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  const add = (angle: Angle) => setQs((cur) => [...cur, { id: `${angle}.custom_${Date.now().toString(36)}`, angle, text: "" }]);

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) {
    setMsg(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) { setMsg({ ok: false, text: r.error ?? "Failed" }); return; }
      setMsg({ ok: true, text: ok });
      router.refresh();
    });
  }

  return (
    <div className="space-y-4 text-sm">
      {ANGLES.map((angle) => (
        <fieldset key={angle} className="space-y-2 rounded-lg border border-line bg-surface p-3">
          <legend className="px-1 font-medium">{ANGLE_LABEL[angle].label}</legend>
          {qs.filter((q) => q.angle === angle).map((q) => (
            <div key={q.id} className="flex flex-wrap gap-2">
              <input value={q.text} onChange={(e) => set(q.id, { text: e.target.value })} aria-label="Question" placeholder="Question (yes = good)"
                className="min-w-0 flex-[2_1_18rem] rounded-md border border-line bg-bg px-2 py-1" />
              <input value={q.hint ?? ""} onChange={(e) => set(q.id, { hint: e.target.value || undefined })} aria-label="Hint" placeholder="Hint (optional)"
                className="min-w-0 flex-[1_1_12rem] rounded-md border border-line bg-bg px-2 py-1 text-muted" />
              <button type="button" onClick={() => setQs((cur) => cur.filter((x) => x.id !== q.id))} className="px-1 text-danger" aria-label={`Remove: ${q.text}`}>Remove</button>
            </div>
          ))}
          <button type="button" onClick={() => add(angle)} className="text-accent">+ Add a question</button>
        </fieldset>
      ))}
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-success" : "text-danger"}>{msg.text}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending || !dirty} onClick={() => run(() => saveQuestionsAction(projectId, qs), "Questions saved.")}
          className="rounded-md bg-accent px-4 py-2 font-medium text-white disabled:opacity-50">Save questions</button>
        {dirty && <button type="button" onClick={() => setQs(initial)} className="rounded-md border border-line px-4 py-2">Undo changes</button>}
        {customised && !dirty && (
          <button type="button" disabled={pending} onClick={() => { if (confirm("Go back to the default questions? Answers to your own questions are kept but no longer counted.")) run(() => resetQuestionsAction(projectId), "Back to the default questions."); }}
            className="rounded-md border border-line px-4 py-2">Use the default questions</button>
        )}
      </div>
    </div>
  );
}
