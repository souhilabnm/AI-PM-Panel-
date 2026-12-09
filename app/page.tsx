import Link from "next/link";
import { listProjects } from "@/projects/registry";
import { NewProjectForm } from "./new-project-form";

export const dynamic = "force-dynamic";

export default function Home() {
  const projects = listProjects();
  const timezones = Intl.supportedValuesOf("timeZone");
  if (!timezones.includes("UTC")) timezones.unshift("UTC");
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold">PM Panel</h1>
        <p className="mt-1 text-muted">Trace, evaluate and cost your AI chatbot. Everything stays on this machine.</p>
      </header>

      <section className="mb-10">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Your projects</h2>
        {projects.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line p-6 text-center text-muted">
            No projects yet. Create one for your chatbot below.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
            {projects.map((p) => (
              <li key={p.id}>
                <Link href={`/p/${p.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-accent-soft">
                  <span>
                    <span className="block font-medium">{p.name}</span>
                    {p.description && <span className="block text-sm text-muted">{p.description}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-muted">{p.timezone}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-line bg-surface p-5">
        <h2 className="mb-4 font-semibold">New project</h2>
        <NewProjectForm timezones={timezones} defaultTimezone="UTC" />
      </section>
    </main>
  );
}
