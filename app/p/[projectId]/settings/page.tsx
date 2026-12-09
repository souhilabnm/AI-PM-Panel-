import { asc } from "drizzle-orm";
import { projectDb } from "@/db/project-db";
import { prices } from "@/db/project-schema";
import { activeProfile, activePrompt } from "@/profile/store";
import { getProject } from "@/projects/registry";
import { ProfileForm } from "./profile-form";
import { DeleteProject } from "../delete-project";
import { RestoreDefault } from "./custom-panel";
import { customDir, listFiles, loadCustom } from "@/custom/store";
import { btn, PageHeader, Panel, SectionTitle, TitleBadge } from "@/ui/ui";

export const dynamic = "force-dynamic";

const usd = (v: number | null) => (v == null ? "—" : `$${v}`);

export default async function SettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  const active = activeProfile(projectId);
  const prompt = activePrompt(projectId);
  const priceRows = projectDb(projectId).select().from(prices).orderBy(asc(prices.model), asc(prices.effectiveFrom)).all();
  const p = active?.profile;
  const customFiles = listFiles(projectId);
  const customIssues = loadCustom(projectId).issues;

  return (
    <>
      <PageHeader title="Settings" description={"Your bot profile tells the panel what your chatbot is: prompt, models, prices, guardrails and outcomes."} />

      <Panel title="Customization" right={customFiles.length ? <TitleBadge tone="info">{customFiles.length} file{customFiles.length === 1 ? "" : "s"}</TitleBadge> : <TitleBadge>standard panel</TitleBadge>}>
        <p className="mb-3 text-sm text-phx-text max-w-3xl">
          Shape the panel for this agent: its own words, hidden or renamed pages, extra pages with your own numbers. Ask Claude Code (skill <code className="font-mono">pm-panel-customize</code>), or edit the files in <code className="font-mono break-all">{customDir(projectId)}</code>. They survive updates and travel with an exported project.
        </p>
        {customFiles.length > 0 && (
          <ul className="mb-3 divide-y divide-phx-line rounded-lg border border-phx-line text-sm">
            {customFiles.map((f) => (
              <li key={f.path} className="flex items-center gap-3 px-3 py-2">
                <code className="flex-1 font-mono">{f.path}</code>
                {customIssues.some((i) => i.file === f.path) && <span className="text-xs text-phx-bad">ignored: has errors</span>}
                <RestoreDefault projectId={projectId} file={f.path} />
              </li>
            ))}
          </ul>
        )}
        {customIssues.length > 0 && (
          <ul role="alert" className="mb-3 rounded-xl bg-phx-bad-soft px-4 py-3 text-sm space-y-1">
            {customIssues.map((i, k) => <li key={k}><span className="font-mono">{i.file}{i.line != null ? `:${i.line}` : ""}</span> {i.message}</li>)}
          </ul>
        )}
        {customFiles.length > 0 && <RestoreDefault projectId={projectId} />}
      </Panel>

      <Panel title="Bot profile" right={active ? <TitleBadge tone="ok">{active.version} active</TitleBadge> : <TitleBadge>none yet</TitleBadge>}>
        <p className="mb-4 text-sm text-phx-text">
          {active ? <>Active: <span className="text-phx-fg">{active.version}</span>, saved {new Date(active.savedAt).toLocaleString("en-GB", { timeZone: project.timezone })}.</> : "No profile yet."}{" "}
          Start from <code className="font-mono">examples/bot.yaml</code> in the repository.
        </p>
        <ProfileForm projectId={projectId} hasProfile={!!active} />
      </Panel>

      {p && (
        <section>
          <SectionTitle>Profile</SectionTitle>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
            <dt className="text-phx-muted">Name</dt><dd>{p.name}</dd>
            {p.description && (<><dt className="text-phx-muted">Description</dt><dd>{p.description}</dd></>)}
            <dt className="text-phx-muted">Languages</dt><dd>{p.languages?.join(", ") || "—"}</dd>
            <dt className="text-phx-muted">Timezone</dt><dd>{project.timezone}</dd>
            <dt className="text-phx-muted">System prompt</dt>
            <dd>{prompt ? `${prompt.version} · ${prompt.text.length.toLocaleString("en")} characters` : <span className="text-phx-muted">not provided</span>}</dd>
            <dt className="text-phx-muted">Models</dt><dd>{p.models?.map((m) => `${m.id} (${m.role})`).join(", ") || "—"}</dd>
            <dt className="text-phx-muted">Cost cap per conversation</dt><dd>{p.cost_cap_per_conversation_usd != null ? `$${p.cost_cap_per_conversation_usd}` : "—"}</dd>
            <dt className="text-phx-muted">Guardrail rules</dt><dd>{p.guardrails?.length ?? 0}</dd>
            <dt className="text-phx-muted">Outcomes</dt><dd>{p.outcomes?.join(", ") || "—"}</dd>
            <dt className="text-phx-muted">Endpoint</dt><dd className="break-all">{p.endpoint ? `${p.endpoint.type} · ${p.endpoint.url}` : <span className="text-phx-muted">not linked</span>}</dd>
          </dl>

          <div>
            <SectionTitle right={<span className="text-xs text-phx-muted">USD per 1M tokens</span>}>Prices</SectionTitle>
            {priceRows.length === 0 ? (
              <p className="text-sm text-phx-muted">No prices. Model calls will show as unpriced until you add them to bot.yaml.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-phx-line">
                <table className="w-full text-sm">
                  <thead className="text-left text-phx-muted">
                    <tr className="border-b border-phx-line">{["Model", "Input", "Output", "Cache read", "Cache write", "Long prompt", "From"].map((h) => <th key={h} className="py-2.5 pr-4 font-normal">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-phx-line">
                    {priceRows.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 pr-4 font-mono">{r.model}</td>
                        <td className="py-3 pr-4">{usd(r.input)}</td>
                        <td className="py-3 pr-4">{usd(r.output)}</td>
                        <td className="py-3 pr-4">{usd(r.cacheRead)}</td>
                        <td className="py-3 pr-4">{usd(r.cacheWrite)}</td>
                        <td className="py-3 pr-4">{r.longPromptAbove ? `×${r.longPromptMultiplier} above ${r.longPromptAbove.toLocaleString("en")}` : "—"}</td>
                        <td className="py-3 pr-4">{r.effectiveFrom}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <details className="mt-8">
            <summary className="cursor-pointer text-sm text-phx-muted hover:text-phx-fg">Show the active bot.yaml</summary>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-phx-tile p-4 font-mono text-xs leading-relaxed text-phx-text">{active!.yaml}</pre>
          </details>
        </section>
      )}
      <SectionTitle>Export this project</SectionTitle>
      <Panel>
        <div className="space-y-3 text-sm">
          <p className="text-phx-text">
            One <code className="font-mono">.pmpanel</code> file with everything in this project: bot profile, prompt versions, prices, rules, criteria, reviews, traces, runs and settings.
            Open it on another computer from the projects page. <span className="text-phx-fg">API keys and tokens are never in it</span>: only the names of the variables that hold them, so each person uses their own <code className="font-mono">.env.local</code>.
          </p>
          <div className="flex flex-wrap gap-3">
            <a href={`/api/p/${project.id}/export`} className={btn.primary} download>Export with conversation text</a>
            <a href={`/api/p/${project.id}/export?text=0`} className={btn.secondary} download>Export without conversation text</a>
          </div>
          <p className="text-xs text-phx-muted">Without text: messages, replies, raw payloads, review notes and reasons, guardrail snippets and judge reasons are left out. Counts, tokens, cost, times, labels and tags stay, and so does your own material (bot.yaml, prompt, criteria, rules, test sets).</p>
        </div>
      </Panel>
      <div id="delete" className="scroll-mt-6"><SectionTitle>Delete this project</SectionTitle></div>
      <Panel><DeleteProject id={project.id} name={project.name} /></Panel>
    </>
  );
}
