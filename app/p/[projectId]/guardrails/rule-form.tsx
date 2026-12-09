"use client";

import { useState, useTransition } from "react";
import { btn, field } from "@/ui/ui";
import { fmtDate } from "@/lib/format";
import { addRuleAction, deleteRuleAction, rerunChecksAction, toggleRuleAction } from "../config-actions";

type Kind = "blocklist" | "regex" | "llm_check";
const HELP: Record<Kind, string> = {
  blocklist: "One word or phrase per line. Matches whole words, any case, in any language.",
  regex: "A JavaScript regular expression, matched without case. Example: \\b\\d{16}\\b for card numbers.",
  llm_check: "Describe the rule in a sentence. A judge model checks it once the Judge is set up.",
};

export function RuleForm({ projectId }: { projectId: string }) {
  const [kind, setKind] = useState<Kind>("blocklist");
  const [appliesTo, setAppliesTo] = useState<"reply" | "user_input">("reply");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const input = kind === "blocklist" ? { kind, appliesTo, values: text.split("\n").map((s) => s.trim()).filter(Boolean) }
          : kind === "regex" ? { kind, appliesTo, pattern: text.trim() } : { kind, appliesTo, rule: text.trim() };
        start(async () => {
          const r = await addRuleAction(projectId, input);
          setMsg(r.ok ? { ok: true, text: r.message ?? "Added." } : { ok: false, text: r.error });
          if (r.ok) setText("");
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1"><span className="text-xs text-phx-muted">Kind</span>
          <select value={kind} onChange={(e) => { setKind(e.target.value as Kind); setMsg(null); }} className={`${field} w-full`}>
            <option value="blocklist">Word list</option><option value="regex">Pattern (regex)</option><option value="llm_check">Judge rule</option>
          </select>
        </label>
        <label className="block space-y-1"><span className="text-xs text-phx-muted">Check</span>
          <select value={appliesTo} onChange={(e) => setAppliesTo(e.target.value as "reply" | "user_input")} className={`${field} w-full`}>
            <option value="reply">The bot&apos;s replies</option><option value="user_input">The user&apos;s messages</option>
          </select>
        </label>
      </div>
      <label className="block space-y-1">
        <span className="text-xs text-phx-muted">{kind === "blocklist" ? "Words or phrases" : kind === "regex" ? "Pattern" : "Rule"}</span>
        {kind === "blocklist"
          ? <textarea value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }} rows={3} required className={`${field} w-full font-mono`} />
          : <input value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }} required className={`${field} w-full ${kind === "regex" ? "font-mono" : ""}`} />}
        <span className="block text-xs text-phx-muted">{HELP[kind]}</span>
      </label>
      <button disabled={pending} className={btn.primary}>{pending ? "Adding…" : "Add rule"}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-phx-ok" : "text-phx-bad"}`}>{msg.text}</p>}
    </form>
  );
}

export function RuleRowActions({ projectId, id, active }: { projectId: string; id: string; active: boolean }) {
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await fn(); if (!r.ok) alert(r.error); });
  return (
    <span className="inline-flex gap-3 text-xs">
      <button type="button" disabled={pending} className="text-phx-link hover:underline disabled:opacity-40" onClick={() => act(() => toggleRuleAction(projectId, id, !active))}>{active ? "Turn off" : "Turn on"}</button>
      <button type="button" disabled={pending} className="text-phx-bad hover:underline disabled:opacity-40" onClick={() => { if (confirm("Delete this rule? Its hits go with it.")) act(() => deleteRuleAction(projectId, id)); }}>Delete</button>
    </span>
  );
}

export function RerunButton({ projectId, at, tz }: { projectId: string; at: string; tz: string }) {
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-3 text-xs text-phx-muted">
      Checked {fmtDate(at, tz)}
      <button type="button" disabled={pending} className={btn.small} onClick={() => start(async () => { await rerunChecksAction(projectId); })}>{pending ? "Checking…" : "Check again"}</button>
    </span>
  );
}
