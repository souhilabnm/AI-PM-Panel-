import Link from "next/link";
import { getProject } from "@/projects/registry";
import { deleteProjectAction } from "../../actions";

const STEPS: { title: string; body: string; milestone: string; href?: string }[] = [
  { title: "Add your bot profile", body: "Upload bot.yaml: system prompt, models, prices, guardrails, outcomes.", milestone: "M1", href: "settings" },
  { title: "Import traces", body: "Drag and drop trace files, or point your bot's exporter at the panel.", milestone: "M1", href: "import" },
  { title: "Review the proposals", body: "Accept or edit the prices, judge criteria and guardrail checks the panel suggests.", milestone: "M4" },
  { title: "Link your chatbot (optional)", body: "Needed only for test runs and model comparison.", milestone: "M6" },
];

export default async function Overview({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  return (
    <div className="max-w-3xl">
      <h1 className="text-xl font-semibold">Overview</h1>
      <p className="mt-1 text-muted">Set up this project in four steps. Charts arrive in M3.</p>
      <ol className="mt-6 space-y-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-4 rounded-lg border border-line bg-surface p-4">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent">{i + 1}</span>
            <span>
              <span className="block font-medium">{s.href ? <Link href={`/p/${project.id}/${s.href}`} className="text-accent hover:underline">{s.title}</Link> : s.title}</span>
              <span className="block text-sm text-muted">{s.body}</span>
              {!s.href && <span className="mt-1 block text-xs text-muted">Available from {s.milestone}</span>}
            </span>
          </li>
        ))}
      </ol>
      <dl className="mt-8 grid grid-cols-1 gap-2 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="text-muted">Project id</dt><dd className="font-mono">{project.id}</dd>
        <dt className="text-muted">Timezone</dt><dd>{project.timezone}</dd>
        <dt className="text-muted">Created</dt><dd>{new Date(project.createdAt).toLocaleString("en-GB", { timeZone: project.timezone })}</dd>
      </dl>
      <form action={deleteProjectAction} className="mt-10">
        <input type="hidden" name="id" value={project.id} />
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">Delete project…</summary>
          <p className="mt-2 text-muted">This deletes the project and all its data on this machine. It cannot be undone.</p>
          <button className="mt-2 rounded-md border border-danger px-3 py-1.5 text-danger">Delete {project.name}</button>
        </details>
      </form>
    </div>
  );
}
