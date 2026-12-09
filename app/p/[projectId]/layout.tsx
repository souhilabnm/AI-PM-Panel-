import Link from "next/link";
import { notFound } from "next/navigation";
import { getProject } from "@/projects/registry";
import { Sidebar } from "./sidebar";

export const dynamic = "force-dynamic";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId);
  if (!project) notFound();
  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-line bg-surface p-3 md:w-56 md:shrink-0 md:border-b-0 md:border-r md:p-4">
        <Link href="/" className="mb-1 block text-xs text-muted hover:text-ink">← All projects</Link>
        <div className="mb-3 truncate font-semibold" title={project.name}>{project.name}</div>
        <Sidebar projectId={project.id} />
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8">{children}</main>
    </div>
  );
}
