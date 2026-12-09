"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ANGLES, ANGLE_LABEL, type Angle, type Question } from "@/review/questions";
import { resetQuestionsAction, saveQuestionsAction } from "../review-actions";
import { btn } from "@/ui/ui";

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
        <fieldset key={angle} className="space-y-2 rounded-xl border border-phx-line px-4 pb-4 pt-1">
          <legend className="px-1 text-phx-fg">{ANGLE_LABEL[angle].label} <span className="text-xs text-phx-muted">{ANGLE_LABEL[angle].ask}</span></legend>
          {qs.filter((q) => q.angle === angle).map((q) => (
            <div key={q.id} className="flex flex-wrap gap-2">
              <input value={q.text} onChange={(e) => set(q.id, { text: e.target.value })} aria-label="Question" placeholder="Question (yes = good)"
                className="min-w-0 flex-[2_1_18rem] rounded-lg border border-phx-line bg-phx-bg px-2.5 py-1 focus:outline-none focus:border-phx-brand" />
              <input value={q.hint ?? ""} onChange={(e) => set(q.id, { hint: e.target.value || undefined })} aria-label="Hint" placeholder="Hint (optional)"
                className="min-w-0 flex-[1_1_12rem] rounded-lg border border-phx-line bg-phx-bg px-2.5 py-1 focus:outline-none focus:border-phx-brand text-phx-muted" />
              <button type="button" onClick={() => setQs((cur) => cur.filter((x) => x.id !== q.id))} className="px-1 text-xs text-phx-bad hover:underline" aria-label={`Remove: ${q.text}`}>Remove</button>
            </div>
          ))}
          <button type="button" onClick={() => add(angle)} className={btn.small}>+ Add a question</button>
        </fieldset>
      ))}
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-phx-ok" : "text-phx-bad"}>{msg.text}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending || !dirty} onClick={() => run(() => saveQuestionsAction(projectId, qs), "Questions saved.")}
          className={btn.primary}>Save questions</button>
        {dirty && <button type="button" onClick={() => setQs(initial)} className={btn.secondary}>Undo changes</button>}
        {customised && !dirty && (
          <button type="button" disabled={pending} onClick={() => { if (confirm("Go back to the default questions? Answers to your own questions are kept but no longer counted.")) run(() => resetQuestionsAction(projectId), "Back to the default questions."); }}
            className={btn.secondary}>Use the default questions</button>
        )}
      </div>
    </div>
  );
}
