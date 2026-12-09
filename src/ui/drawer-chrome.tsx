"use client";
/** Interactive bits of the detail drawer: keyboard (Esc, j/k), copyable ID chip, tabs. */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./ui";

export function DrawerKeys({ close, prev, next }: { close: string; prev: string | null; next: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if ((t instanceof Element && t.closest("input, textarea, select, [contenteditable]")) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") router.push(close, { scroll: false });
      if ((e.key === "j" || e.key === "ArrowDown") && next) { e.preventDefault(); router.push(next, { scroll: false }); }
      if ((e.key === "k" || e.key === "ArrowUp") && prev) { e.preventDefault(); router.push(prev, { scroll: false }); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, close, prev, next]);
  return null;
}

/** Phoenix's "ID 74ded4…" chip with a copy button. */
export function IdChip({ label = "ID", value }: { label?: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-phx-hover px-2 py-0.5 font-mono text-[12.5px] text-phx-fg">
      <span className="text-[11px] text-phx-muted font-sans">{label}</span>
      {value}
      <button
        type="button"
        title="Copy"
        onClick={() => navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); })}
        className="text-phx-muted hover:text-phx-fg"
      >
        {copied ? <span className="text-phx-ok text-xs">✓</span> : <Icon name="copy" className="w-3 h-3" />}
      </button>
    </span>
  );
}

export function Tabs({ tabs }: { tabs: { key: string; label: string; count?: number; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0].key);
  return (
    <div className="flex flex-col min-h-0">
      <div className="flex gap-4 px-5 border-b border-phx-line shrink-0">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActive(t.key)}
            className={`py-2.5 -mb-px border-b-2 text-sm ${t.key === active ? "border-phx-brand text-phx-fg" : "border-transparent text-phx-muted hover:text-phx-fg"}`}
          >
            {t.label}
            {t.count != null && <span className="ml-1.5 rounded-full bg-phx-hover px-1.5 text-[11px] text-phx-text tabular-nums">{t.count}</span>}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.key} hidden={t.key !== active} className="p-5 space-y-4">
          {t.content}
        </div>
      ))}
    </div>
  );
}
