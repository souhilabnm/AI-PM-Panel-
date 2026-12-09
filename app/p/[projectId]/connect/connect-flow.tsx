"use client";
/**
 * Connect flow (spec §18): folder path or zip → scan → what was found and skipped → editable draft → save.
 * Nothing is saved until the PM presses Save.
 */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ScanResult } from "@/connect/scan";
import { Badge, btn, field, Panel, SectionTitle } from "@/ui/ui";

type Draft = { yaml: string; prompt: string | null; promptFile: string };
type ScanResponse = { ok: true; kind: "folder" | "zip"; scan: ScanResult; draft: Draft } | { ok: false; error: string };
type Issue = { path: string; line: number | null; message: string };

const TYPE_LABEL: Record<string, string> = { chatbot: "Chatbot", grader: "Grader", assistant: "Assistant (school, teacher…)", embedded: "Agent inside a program", other: "Other agent" };
const why = (s: string) => <span className="font-mono text-[11.5px] text-phx-muted">{s}</span>;

export function ConnectFlow({ projectId, hasProfile }: { projectId: string; hasProfile: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"folder" | "zip">("folder");
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<Extract<ScanResponse, { ok: true }> | null>(null);
  const [scannedFolder, setScannedFolder] = useState("");
  const [yaml, setYaml] = useState("");
  const [prompt, setPrompt] = useState("");
  const [saved, setSaved] = useState<{ ok: boolean; text: string; issues?: Issue[] } | null>(null);
  const [imported, setImported] = useState<Record<string, string>>({});

  async function runScan(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError(null); setSaved(null); setImported({});
    try {
      const fd = new FormData(e.currentTarget);
      const r: ScanResponse = await (await fetch(`/api/p/${projectId}/connect/scan`, { method: "POST", body: fd })).json();
      if (!r.ok) { setError(r.error); setRes(null); return; }
      setRes(r); setScannedFolder(folder.trim().replace(/^["']|["']$/g, ""));
      setYaml(r.draft.yaml); setPrompt(r.draft.prompt ?? "");
    } catch {
      setError("Could not reach the panel. Is it still running?");
    } finally { setBusy(false); }
  }

  async function save() {
    setBusy(true); setSaved(null);
    try {
      const fd = new FormData();
      // A pasted prompt needs the profile to point at it.
      const withPrompt = prompt.trim() && !/^system_prompt:/m.test(yaml) ? `${yaml.trimEnd()}\nsystem_prompt:\n  file: ${res?.draft.promptFile ?? "system.md"}\n` : yaml;
      fd.set("yaml", withPrompt);
      if (prompt.trim()) fd.set("prompt", new File([prompt], res?.draft.promptFile ?? "system.md", { type: "text/markdown" }));
      const r = await (await fetch(`/api/p/${projectId}/profile`, { method: "POST", body: fd })).json();
      if (r.ok) { setSaved({ ok: true, text: `Saved as ${r.version}.${r.warnings?.length ? " " + r.warnings.join(" ") : ""}` }); router.refresh(); }
      else setSaved({ ok: false, text: "Not saved. Fix these and save again:", issues: r.issues });
    } catch { setSaved({ ok: false, text: "Could not reach the panel." }); }
    finally { setBusy(false); }
  }

  async function importTrace(file: string) {
    setImported((m) => ({ ...m, [file]: "Importing…" }));
    try {
      const r = await (await fetch(`/api/p/${projectId}/connect/import-trace`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ folder: scannedFolder, file }) })).json();
      setImported((m) => ({ ...m, [file]: r.ok ? `Imported: ${r.report.conversations.added} new, ${r.report.errorCount} problem lines` : r.error }));
    } catch { setImported((m) => ({ ...m, [file]: "Could not reach the panel." })); }
  }

  const s = res?.scan;
  const skippedBy = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const x of s?.skipped ?? []) m.set(x.reason, [...(m.get(x.reason) ?? []), x.path]);
    return [...m.entries()];
  }, [s]);

  return (
    <>
      <Panel title="1 · Your agent's code">
        <form onSubmit={runScan} className="space-y-3">
          <div className="flex gap-2 text-sm" role="radiogroup" aria-label="Where the code is">
            {(["folder", "zip"] as const).map((k) => (
              <button type="button" key={k} role="radio" aria-checked={mode === k} onClick={() => setMode(k)}
                className={`rounded-md px-3 py-1.5 ${mode === k ? "bg-phx-hover text-phx-fg font-medium" : "text-phx-text hover:bg-phx-hover"}`}>
                {k === "folder" ? "A folder on this computer" : "A zip file"}
              </button>
            ))}
          </div>
          {mode === "folder" ? (
            <label className="block space-y-1">
              <span className="text-xs text-phx-muted">Folder path (copy it from File Explorer or Finder)</span>
              <input name="folder" value={folder} onChange={(e) => setFolder(e.target.value)} required placeholder="C:\Users\me\projects\my-agent" className={`${field} w-full font-mono`} />
            </label>
          ) : (
            <input type="file" name="file" accept=".zip,application/zip" required className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-phx-tile file:text-phx-fg file:px-3 file:py-1.5 hover:file:bg-phx-hover text-phx-text" />
          )}
          <p className="text-xs text-phx-muted max-w-3xl">
            Read on this computer only. Never read: <code>.env</code> files, keys and certificates, databases, dependencies and build folders, media, files over 1 MB. Keys found inside code are hidden. Try it on <code className="font-mono">examples/sample-grader</code>.
          </p>
          <button disabled={busy} className={btn.primary}>{busy && !res ? "Scanning…" : "Scan"}</button>
          {error && <p role="alert" className="text-sm text-phx-bad">{error}</p>}
        </form>
      </Panel>

      {s && res && (
        <>
          <Panel title="2 · What the panel found" right={<span className="text-xs text-phx-muted">{s.filesRead} files read · {s.skipped.length} skipped</span>}>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-[11rem_1fr]">
              <dt className="text-phx-muted">Kind of agent</dt>
              <dd>{TYPE_LABEL[s.agentType]} <span className="text-phx-muted">— guessed because {s.agentTypeWhy}</span></dd>

              <dt className="text-phx-muted">System prompt</dt>
              <dd>
                {s.prompts.length === 0 ? <span className="text-phx-warn">Not found. Paste it in step 3, or ask Claude Code to find it.</span> : (
                  <ul className="space-y-1.5">
                    {s.prompts.map((p, i) => (
                      <li key={i}>
                        <button type="button" onClick={() => setPrompt(p.text)} className="text-left hover:underline">
                          {prompt === p.text ? "● " : "○ "}{p.text.replace(/\s+/g, " ").slice(0, 110)}{p.text.length > 110 ? "…" : ""}
                        </button>{" "}{why(`${p.file}:${p.line} · ${p.how}`)}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>

              <dt className="text-phx-muted">Models</dt>
              <dd>{s.models.length ? s.models.map((m) => <div key={m.id}><code className="font-mono">{m.id}</code> {why(`${m.file}:${m.line}`)}</div>) : <span className="text-phx-warn">None in the code — it may come from a setting.</span>}
                {s.providers.length > 0 && <div className="mt-1 text-phx-muted">Libraries: {s.providers.map((p) => p.text).join(", ")}</div>}
              </dd>

              <dt className="text-phx-muted">Guardrails</dt>
              <dd>{s.guardrails.length ? <ul className="list-disc pl-5 space-y-1">{s.guardrails.map((g, i) => <li key={i}>{g.text.replace(/\s+/g, " ")} {why(`${g.file}:${g.line}`)}</li>)}</ul> : <span className="text-phx-muted">None found.</span>}</dd>

              <dt className="text-phx-muted">Address (for test runs)</dt>
              <dd>{s.endpoints.length ? s.endpoints.slice(0, 5).map((e, i) => <div key={i}><Badge>{e.method}</Badge> <code className="font-mono">{e.url ?? e.route}</code> {why(`${e.file}:${e.line}`)}</div>) : <span className="text-phx-muted">No HTTP route found. Test runs need one; observing traces does not.</span>}</dd>

              <dt className="text-phx-muted">Tracing</dt>
              <dd>{s.tracing.length ? <>Set up with {s.tracing.map((t) => t.text).join(", ")} {why(`${s.tracing[0].file}:${s.tracing[0].line}`)}. Point it at the address on the Import page.</>
                : <span className="text-phx-warn">Not set up. Traces can come from test runs, from log files, or by adding tracing (Claude Code can do it for you).</span>}</dd>

              <dt className="text-phx-muted">Trace or log files</dt>
              <dd>{s.traceFiles.length === 0 ? <span className="text-phx-muted">None in the folder.</span> : (
                <ul className="space-y-1">{s.traceFiles.map((t) => (
                  <li key={t.file} className="flex flex-wrap items-center gap-2">
                    <code className="font-mono">{t.file}</code> <span className="text-xs text-phx-muted">{(t.size / 1024).toFixed(1)} KB</span>
                    {res.kind === "folder" ? <button type="button" onClick={() => importTrace(t.file)} className={btn.secondary}>Import</button> : <span className="text-xs text-phx-muted">drop it on the Import page</span>}
                    {imported[t.file] && <span className="text-xs text-phx-text">{imported[t.file]}</span>}
                  </li>))}
                </ul>)}
              </dd>
            </dl>

            {skippedBy.length > 0 && (
              <details className="mt-5 text-sm">
                <summary className="cursor-pointer text-phx-muted">Not read, for safety or size ({s.skipped.length})</summary>
                <ul className="mt-2 space-y-1">{skippedBy.map(([reason, paths]) => (
                  <li key={reason}><span className="text-phx-fg">{reason}</span>: <span className="font-mono text-xs text-phx-muted">{paths.slice(0, 12).join(", ")}{paths.length > 12 ? ` and ${paths.length - 12} more` : ""}</span></li>
                ))}</ul>
              </details>
            )}
          </Panel>

          <Panel title="3 · Check the draft and save">
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs text-phx-muted">agent.yaml — every line says where it came from</span>
                <textarea value={yaml} onChange={(e) => setYaml(e.target.value)} rows={22} spellCheck={false} className={`${field} w-full font-mono text-[12.5px] leading-5`} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-phx-muted">System prompt ({res.draft.promptFile})</span>
                <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={22} placeholder="Paste the prompt your agent uses." className={`${field} w-full text-[13px] leading-5`} />
              </label>
            </div>
            <SectionTitle>Before you save</SectionTitle>
            <ul className="mb-4 list-disc pl-5 text-sm text-phx-text space-y-1">
              <li>Prices are never guessed: add them from your provider&apos;s price page, or later on the Cost page.</li>
              <li>The address must answer the panel&apos;s test contract (spec §7) for test runs; otherwise remove it for now.</li>
              <li>Guardrails are only checked on traces, never enforced on your agent.</li>
            </ul>
            <button type="button" disabled={busy} onClick={save} className={btn.primary}>{busy ? "Saving…" : hasProfile ? "Save as a new profile version" : "Save profile"}</button>
            {saved && (
              <div role="status" className={`mt-3 rounded-xl px-4 py-3 text-sm ${saved.ok ? "bg-phx-ok-soft text-phx-ok" : "bg-phx-bad-soft text-phx-bad"}`}>
                {saved.text}
                {saved.issues && <ul className="mt-1 text-phx-fg">{saved.issues.map((i, k) => <li key={k}>{i.line != null && <span className="font-mono text-phx-muted">line {i.line} </span>}{i.path && <span className="font-mono">{i.path}: </span>}{i.message}</li>)}</ul>}
              </div>
            )}
          </Panel>
        </>
      )}
    </>
  );
}
