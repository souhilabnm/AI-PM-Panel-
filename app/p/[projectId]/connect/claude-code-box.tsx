"use client";
/** "Or let Claude Code do it" (spec §19): install the panel's skills, then copy one sentence into Claude Code. */
import { useEffect, useState } from "react";
import { btn, Panel } from "@/ui/ui";

type State = { dir: string; skills: { name: string; installed: boolean; current: boolean }[] };

export function ClaudeCodeBox({ projectId, origin, name }: { projectId: string; origin: string; name?: string }) {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const ask = `Use the pm-panel-connect skill to connect this agent to my PM Panel at ${origin}, project ${projectId}${name ? ` (${name})` : ""}.`;

  useEffect(() => { fetch("/api/claude/skills").then((r) => r.json()).then(setState).catch(() => {}); }, []);
  const all = state?.skills.every((s) => s.current);
  const some = state?.skills.some((s) => s.installed);

  async function install() {
    setBusy(true); setMsg(null);
    try {
      const r = await (await fetch("/api/claude/skills", { method: "POST" })).json();
      if (r.ok) { setState({ dir: r.dir, skills: r.skills }); setMsg(`Installed in ${r.dir}.`); } else setMsg(r.error);
    } catch { setMsg("Could not reach the panel."); } finally { setBusy(false); }
  }

  return (
    <Panel title="Let Claude Code do it" right={<span className="text-xs text-phx-muted">optional · runs on your computer</span>}>
      <ol className="space-y-3 text-sm text-phx-text">
        <li>
          <span className="text-phx-fg">1. Add the panel&apos;s skills to Claude Code</span> — connect, guide and customize.{" "}
          {all ? <span className="text-phx-ok">Installed.</span> : (
            <button type="button" onClick={install} disabled={busy} className={btn.secondary}>{busy ? "Installing…" : some ? "Update skills" : "Install skills"}</button>
          )}
          {msg && <span className="ml-2 text-xs text-phx-muted">{msg}</span>}
        </li>
        <li>
          <span className="text-phx-fg">2. Open Claude Code in your agent&apos;s folder and send:</span>
          <div className="mt-1.5 flex items-start gap-2">
            <code className="flex-1 rounded-lg bg-phx-tile px-3 py-2 font-mono text-[12.5px] text-phx-fg">{ask}</code>
            <button type="button" className={btn.small} onClick={() => { navigator.clipboard.writeText(ask).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </li>
        <li className="text-xs text-phx-muted">
          Claude Code reads the code on your machine (never <code>.env</code> files, keys or databases), writes agent.yaml, sends it here, drafts a golden test set for you to check, and asks before changing anything in your agent. Works for agents the scan below cannot read well: prompts built in code, several prompts, any language.
        </li>
      </ol>
    </Panel>
  );
}
