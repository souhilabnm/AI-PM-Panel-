import { asc } from "drizzle-orm";
import { projectDb } from "@/db/project-db";
import { prices } from "@/db/project-schema";
import { activeProfile, activePrompt } from "@/profile/store";
import { getProject } from "@/projects/registry";
import { ProfileForm } from "./profile-form";

export const dynamic = "force-dynamic";

const usd = (v: number | null) => (v == null ? "—" : `$${v}`);

export default async function SettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  const active = activeProfile(projectId);
  const prompt = activePrompt(projectId);
  const priceRows = projectDb(projectId).select().from(prices).orderBy(asc(prices.model), asc(prices.effectiveFrom)).all();
  const p = active?.profile;

  return (
    <div className="max-w-4xl space-y-10">
      <header>
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="mt-1 text-muted">Your bot profile tells the panel what your chatbot is: prompt, models, prices, guardrails and outcomes.</p>
      </header>

      <section className="rounded-lg border border-line bg-surface p-5">
        <h2 className="mb-1 font-semibold">Bot profile</h2>
        <p className="mb-4 text-sm text-muted">
          {active ? <>Active: <strong>{active.version}</strong>, saved {new Date(active.savedAt).toLocaleString("en-GB", { timeZone: project.timezone })}.</> : "No profile yet."}{" "}
          Start from <code className="font-mono">examples/bot.yaml</code> in the repository.
        </p>
        <ProfileForm projectId={projectId} hasProfile={!!active} />
      </section>

      {p && (
        <section className="space-y-6">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
            <dt className="text-muted">Name</dt><dd>{p.name}</dd>
            {p.description && (<><dt className="text-muted">Description</dt><dd>{p.description}</dd></>)}
            <dt className="text-muted">Languages</dt><dd>{p.languages?.join(", ") || "—"}</dd>
            <dt className="text-muted">Timezone</dt><dd>{project.timezone}</dd>
            <dt className="text-muted">System prompt</dt>
            <dd>{prompt ? `${prompt.version} · ${prompt.text.length.toLocaleString("en")} characters` : <span className="text-muted">not provided</span>}</dd>
            <dt className="text-muted">Models</dt><dd>{p.models?.map((m) => `${m.id} (${m.role})`).join(", ") || "—"}</dd>
            <dt className="text-muted">Cost cap per conversation</dt><dd>{p.cost_cap_per_conversation_usd != null ? `$${p.cost_cap_per_conversation_usd}` : "—"}</dd>
            <dt className="text-muted">Guardrail rules</dt><dd>{p.guardrails?.length ?? 0}</dd>
            <dt className="text-muted">Outcomes</dt><dd>{p.outcomes?.join(", ") || "—"}</dd>
            <dt className="text-muted">Endpoint</dt><dd className="break-all">{p.endpoint ? `${p.endpoint.type} · ${p.endpoint.url}` : <span className="text-muted">not linked</span>}</dd>
          </dl>

          <div>
            <h2 className="mb-2 font-semibold">Prices <span className="font-normal text-muted">(USD per 1M tokens)</span></h2>
            {priceRows.length === 0 ? (
              <p className="text-sm text-muted">No prices. Model calls will show as unpriced until you add them to bot.yaml.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-sm">
                  <thead className="bg-surface text-left text-muted">
                    <tr>{["Model", "Input", "Output", "Cache read", "Cache write", "Long prompt", "From"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {priceRows.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-mono">{r.model}</td>
                        <td className="px-3 py-2">{usd(r.input)}</td>
                        <td className="px-3 py-2">{usd(r.output)}</td>
                        <td className="px-3 py-2">{usd(r.cacheRead)}</td>
                        <td className="px-3 py-2">{usd(r.cacheWrite)}</td>
                        <td className="px-3 py-2">{r.longPromptAbove ? `×${r.longPromptMultiplier} above ${r.longPromptAbove.toLocaleString("en")}` : "—"}</td>
                        <td className="px-3 py-2">{r.effectiveFrom}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <details>
            <summary className="cursor-pointer text-sm text-muted">Show the active bot.yaml</summary>
            <pre className="mt-2 overflow-x-auto rounded-md border border-line bg-surface p-3 font-mono text-xs">{active!.yaml}</pre>
          </details>
        </section>
      )}
    </div>
  );
}
