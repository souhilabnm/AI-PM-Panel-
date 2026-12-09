import Link from "next/link";
import { getProject } from "@/projects/registry";
import { reviewProgress } from "@/conversations/queries";
import { activeProfile } from "@/profile/store";
import { btn, Icon, PageHeader, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { fmtDate } from "@/lib/format";
import { deleteProjectAction } from "../../actions";

export default async function Overview({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  const p = reviewProgress(projectId);
  const hasProfile = activeProfile(projectId) != null;
  const base = `/p/${project.id}`;
  const steps: { title: string; body: string; done?: boolean; href?: string; milestone?: string }[] = [
    { title: "Add your bot profile", body: "Upload bot.yaml: system prompt, models, prices, guardrails, outcomes.", done: hasProfile, href: "settings" },
    { title: "Import traces", body: "Drag and drop trace files, or point your bot's exporter at the panel.", done: p.total > 0, href: "import" },
    { title: "Review conversations", body: "Mark them pass or fail, say why, and group failures into tags.", done: p.reviewed > 0, href: "review" },
    { title: "Link your chatbot (optional)", body: "Needed only for test runs and model comparison.", milestone: "M6" },
  ];

  return (
    <>
      <PageHeader title="Overview" description={project.description || "Where this chatbot stands today. Open a tile for the detail."} />
      <Tiles cols={4}>
        <Tile label="Conversations" value={p.total.toLocaleString("en")} href={`${base}/conversations`} linkLabel="Open" />
        <Tile label="Reviewed" value={p.reviewed.toLocaleString("en")} sub={p.total ? `${Math.round((100 * p.reviewed) / p.total)}% of all` : "nothing yet"} href={`${base}/review`} linkLabel="Review" />
        <Tile label="Pass" value={p.pass.toLocaleString("en")} tone={p.pass ? "ok" : undefined} sub="your reviews" />
        <Tile label="Fail" value={p.fail.toLocaleString("en")} tone={p.fail ? "bad" : undefined} sub="your reviews" />
      </Tiles>

      <SectionTitle>Set up</SectionTitle>
      <ol className="rounded-xl border border-phx-line divide-y divide-phx-line">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-start gap-3 px-4 py-3">
            <span className={`w-6 h-6 shrink-0 grid place-items-center rounded-full text-xs ${s.done ? "bg-phx-ok-soft text-phx-ok" : "bg-phx-hover text-phx-text"}`}>
              {s.done ? <Icon name="check" className="w-3.5 h-3.5" /> : i + 1}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-phx-fg">{s.href ? <Link href={`${base}/${s.href}`} className="hover:underline">{s.title}</Link> : s.title}</span>
              <span className="block text-xs text-phx-muted">{s.body}{s.milestone && ` Arrives in ${s.milestone}.`}</span>
            </span>
            {s.href && !s.done && <Link href={`${base}/${s.href}`} className={btn.small}>Open</Link>}
          </li>
        ))}
      </ol>

      <SectionTitle>Project</SectionTitle>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="text-phx-muted">Project id</dt><dd className="font-mono text-[12.5px]">{project.id}</dd>
        <dt className="text-phx-muted">Timezone</dt><dd>{project.timezone}</dd>
        <dt className="text-phx-muted">Created</dt><dd>{fmtDate(project.createdAt, project.timezone, "full")}</dd>
      </dl>
      <form action={deleteProjectAction} className="mt-10">
        <input type="hidden" name="id" value={project.id} />
        <details className="text-sm">
          <summary className="cursor-pointer text-phx-muted hover:text-phx-fg">Delete project…</summary>
          <p className="mt-2 text-phx-text">This deletes the project and all its data on this machine. It cannot be undone.</p>
          <button className={`${btn.danger} mt-3`}>Delete {project.name}</button>
        </details>
      </form>
    </>
  );
}
