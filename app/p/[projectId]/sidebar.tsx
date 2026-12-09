"use client";
/**
 * Console-style sidebar: small grey group labels, one item = one page, soft grey pill on the current page,
 * and the project switcher at the bottom (like the consoles' account / role switcher).
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GROUPS, MODULES } from "@/modules";
import { Avatar, Icon, Logo } from "@/ui/ui";

type P = { id: string; name: string };
/** What custom/panel.yaml and custom/pages change in the sidebar (spec §20). */
export type SidebarCustom = { hide: string[]; rename: Record<string, string>; pages: { slug: string; title: string; group: string }[] };

export function Sidebar({ project, projects, custom }: { project: P; projects: P[]; custom?: SidebarCustom }) {
  const path = usePathname();
  const base = `/p/${project.id}`;
  const hidden = new Set(custom?.hide ?? []);
  const label = (slug: string, fallback: string) => custom?.rename[slug || "overview"] ?? fallback;
  const extra = custom?.pages ?? [];
  const groups = [...GROUPS, ...(extra.some((x) => x.group === "Custom") ? ["Custom"] : [])];
  return (
    <aside className="md:w-60 md:shrink-0 md:h-screen md:sticky md:top-0 bg-phx-panel border-b md:border-b-0 md:border-r border-phx-line flex md:flex-col gap-4 px-3 py-3 md:py-5 overflow-x-auto md:overflow-y-auto">
      <Link href="/" className="flex items-center gap-2 px-2 md:pb-2 shrink-0" aria-label="PM Panel: all projects">
        <Logo />
        <span className="hidden md:inline text-[15px] font-medium text-phx-fg">PM Panel</span>
      </Link>
      <nav aria-label="Panel" className="flex md:flex-col gap-4 text-sm">
        {groups.map((g) => {
          const items = [
            ...MODULES.filter((m) => m.group === g && !hidden.has(m.slug || "overview")).map((m) => ({ ...m, label: label(m.slug, m.label) })),
            ...extra.filter((x) => x.group === g).map((x) => ({ slug: `custom/${x.slug}`, label: x.title, icon: "chart" })),
          ];
          if (!items.length) return null;
          return (
            <div key={g || "top"} className="flex md:flex-col gap-0.5">
              {g && <div className="hidden md:block px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-phx-muted">{g}</div>}
              {items.map((m) => {
                const href = m.slug ? `${base}/${m.slug}` : base;
                const active = m.slug ? path === href || path.startsWith(href + "/") : path === href;
                return (
                  <Link key={m.slug || "overview"} href={href} aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 whitespace-nowrap ${active ? "bg-phx-hover text-phx-fg font-medium" : "text-phx-text hover:bg-phx-hover hover:text-phx-fg"}`}>
                    <Icon name={m.icon} className="w-4 h-4 text-phx-muted" />
                    <span className="flex-1">{m.label}</span>
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
      <ProjectSwitcher project={project} projects={projects} />
    </aside>
  );
}

function ProjectSwitcher({ project, projects }: { project: P; projects: P[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  return (
    <div ref={ref} className="relative md:mt-auto shrink-0">
      {open && (
        <div role="menu" className="absolute z-30 right-0 md:left-0 top-full md:top-auto md:bottom-full mt-2 md:mt-0 md:mb-2 w-60 md:w-auto rounded-xl border border-phx-line bg-phx-bg shadow-lg p-1.5">
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-phx-muted">Projects</div>
          {projects.map((p) => (
            <button key={p.id} role="menuitemradio" aria-checked={p.id === project.id}
              onClick={() => { setOpen(false); if (p.id !== project.id) router.push(`/p/${p.id}`); }}
              className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-phx-hover">
              <Avatar name={p.name} />
              <span className="flex-1 min-w-0 truncate text-sm text-phx-fg">{p.name}</span>
              {p.id === project.id && <Icon name="check" className="w-4 h-4 text-phx-brand" />}
            </button>
          ))}
          <div className="my-1 border-t border-phx-line" />
          <Link href="/" role="menuitem" onClick={() => setOpen(false)} className="block rounded-lg px-2.5 py-2 text-phx-muted hover:bg-phx-hover hover:text-phx-fg">All projects · New project</Link>
        </div>
      )}
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        className="w-full flex items-center gap-2.5 rounded-xl border border-phx-line bg-phx-bg px-2.5 py-2 text-left hover:bg-phx-hover">
        <Avatar name={project.name} />
        <span className="flex-1 min-w-0 hidden md:block">
          <span className="block text-sm text-phx-fg truncate" title={project.name}>{project.name}</span>
          <span className="block text-xs text-phx-muted truncate">Chatbot project</span>
        </span>
        <Icon name="chevUpDown" className="w-4 h-4 text-phx-muted" />
      </button>
    </div>
  );
}
