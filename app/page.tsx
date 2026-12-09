import Link from "next/link";
import { listProjects } from "@/projects/registry";
import { Avatar, Icon, Logo, PageHeader, Panel, page } from "@/ui/ui";
import { NewProjectForm } from "./new-project-form";
import { ImportProjectForm } from "./import-project-form";

export const dynamic = "force-dynamic";

export default function Home() {
  const projects = listProjects();
  const timezones = Intl.supportedValuesOf("timeZone");
  if (!timezones.includes("UTC")) timezones.unshift("UTC");
  const firstRun = projects.length === 0;
  return (
    <main className={`${page} mx-auto max-w-3xl`}>
      <div className="mb-8 flex items-center gap-2"><Logo /><span className="text-[15px] font-medium">PM Panel</span></div>

      {firstRun ? (
        <>
          <PageHeader
            title="Welcome! Let's set up your first agent"
            description="Three short steps. Each project is one AI agent (a chatbot, a grader, an assistant…) that you will trace, review, evaluate and cost. Everything stays on this machine."
          />
          <Panel>
            <NewProjectForm timezones={timezones} defaultTimezone="UTC" />
          </Panel>
          <details className="mt-6 rounded-xl border border-phx-line px-4 py-3">
            <summary className="cursor-pointer text-sm text-phx-text">A colleague sent you a <code>.pmpanel</code> file? Open it instead</summary>
            <div className="mt-3"><ImportProjectForm /></div>
          </details>
        </>
      ) : (
        <>
          <PageHeader title="Your projects" description="One project per AI agent (a chatbot, a grader, an assistant…): trace it, review it, evaluate it and track its cost. Everything stays on this machine." />
          <ul className="rounded-xl border border-phx-line divide-y divide-phx-line overflow-hidden">
            {projects.map((p) => (
              <li key={p.id} className="flex items-center hover:bg-phx-panel">
                <Link href={`/p/${p.id}`} className="flex flex-1 min-w-0 items-center gap-3 px-4 py-3">
                  <Avatar name={p.name} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-phx-fg">{p.name}</span>
                    {p.description && <span className="block truncate text-xs text-phx-muted">{p.description}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-phx-muted">{p.timezone}</span>
                  <Icon name="chevRight" className="w-4 h-4 text-phx-muted" />
                </Link>
                <Link href={`/p/${p.id}/settings#delete`} className="shrink-0 px-4 py-3 text-xs text-phx-muted hover:text-phx-bad" title={`Delete ${p.name}`}>Delete…</Link>
              </li>
            ))}
          </ul>

          <Panel title="Set up another agent" className="mt-8">
            <NewProjectForm timezones={timezones} defaultTimezone="UTC" />
          </Panel>

          <Panel title="Import a project" className="mt-6">
            <ImportProjectForm />
          </Panel>
        </>
      )}
    </main>
  );
}
