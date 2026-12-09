import { notFound } from "next/navigation";
import { getProject, listProjects } from "@/projects/registry";
import { page } from "@/ui/ui";
import { Sidebar } from "./sidebar";
import { loadCustom } from "@/custom/store";

export const dynamic = "force-dynamic";

/** Console shell: quiet left sidebar, the page itself on white. */
export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId);
  if (!project) notFound();
  const projects = listProjects().map((p) => ({ id: p.id, name: p.name }));
  const c = loadCustom(projectId);
  const rename = { ...(c.panel.terms?.conversations ? { conversations: cap(c.panel.terms.conversations) } : {}), ...(c.panel.sidebar?.rename ?? {}) };
  const custom = { hide: c.panel.sidebar?.hide ?? [], rename, pages: c.pages.map((p) => ({ slug: p.slug, title: p.title, group: p.group ?? "Custom" })) };
  return (
    <div className="min-h-screen md:flex">
      <Sidebar project={{ id: project.id, name: project.name }} projects={projects} custom={custom} />
      <div className="flex-1 min-w-0">
        <main className={page}>{children}</main>
      </div>
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
