import Link from "next/link";
import { listProjects } from "@/projects/registry";
import { Avatar, Empty, Icon, Logo, PageHeader, Panel, page } from "@/ui/ui";
import { NewProjectForm } from "./new-project-form";
import { ImportProjectForm } from "./import-project-form";

export const dynamic = "force-dynamic";

export default function Home() {
  const projects = listProjects();
  const timezones = Intl.supportedValuesOf("timeZone");
  if (!timezones.includes("UTC")) timezones.unshift("UTC");
  return (
    <main className={`${page} mx-auto max-w-3xl`}>
      <div className="mb-8 flex items-center gap-2"><Logo /><span className="text-[15px] font-medium">PM Panel</span></div>
      <PageHeader title="Your projects" description="One project per chatbot: trace it, review it, evaluate it and track its cost. Everything stays on this machine." />

      {projects.length === 0 ? (
        <Empty title="No projects yet">Create one for your chatbot below.</Empty>
      ) : (
        <ul className="rounded-xl border border-phx-line divide-y divide-phx-line overflow-hidden">
          {projects.map((p) => (
            <li key={p.id}>
              <Link href={`/p/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-phx-panel">
                <Avatar name={p.name} />
                <span className="flex-1 min-w-0">
                  <span className="block text-phx-fg">{p.name}</span>
                  {p.description && <span className="block truncate text-xs text-phx-muted">{p.description}</span>}
                </span>
                <span className="shrink-0 text-xs text-phx-muted">{p.timezone}</span>
                <Icon name="chevRight" className="w-4 h-4 text-phx-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Panel title="New project" className="mt-8">
        <NewProjectForm timezones={timezones} defaultTimezone="UTC" />
      </Panel>

      <Panel title="Import a project" className="mt-6">
        <ImportProjectForm />
      </Panel>
    </main>
  );
}
