"use client";
/**
 * Console filter chip ("Workspace All ▾"): grey label and value in one soft pill. Changing it submits its form,
 * so filter rows need no "Apply" button. Works inside a plain GET form (server pages).
 */
export function FilterSelect({ name, label, value, options }: { name: string; label: string; value?: string; options: [string, string][] }) {
  const cur = value ?? "";
  return (
    <label className="relative inline-flex items-center gap-1.5 rounded-lg bg-phx-tile hover:bg-phx-hover px-3 py-1.5 text-sm cursor-pointer">
      <span className="text-phx-muted">{label}</span>
      <span className="text-phx-fg max-w-56 truncate">{options.find(([v]) => v === cur)?.[1] ?? cur}</span>
      <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-phx-muted" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden><path d="m6 9 6 6 6-6" /></svg>
      <select
        name={name}
        defaultValue={cur}
        aria-label={label}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="absolute inset-0 opacity-0 cursor-pointer"
      >
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}
