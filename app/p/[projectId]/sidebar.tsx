"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MODULES } from "@/modules";

export function Sidebar({ projectId }: { projectId: string }) {
  const path = usePathname();
  const base = `/p/${projectId}`;
  return (
    <nav aria-label="Panel" className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {MODULES.map((m) => {
        const href = m.slug ? `${base}/${m.slug}` : base;
        const active = m.slug ? path === href || path.startsWith(href + "/") : path === href;
        return (
          <Link key={m.slug || "overview"} href={href} aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm ${active ? "bg-accent-soft font-medium text-accent" : "text-ink hover:bg-accent-soft"}`}>
            {m.label}
          </Link>
        );
      })}
    </nav>
  );
}
