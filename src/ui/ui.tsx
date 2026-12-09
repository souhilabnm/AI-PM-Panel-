/**
 * Design system primitives, shared with the original PM panel (console style: Google AI Studio / Claude Console,
 * Phoenix trace anatomy). Light theme only, server-safe. Tokens live in app/globals.css (--color-phx-*).
 */
import { Fragment } from "react";

// ---------- icons (lucide-style strokes, like Phoenix) ----------
const ICON: Record<string, React.ReactNode> = {
  inbox: <><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></>,
  chart: <><path d="M3 3v18h18" /><path d="M7 16V9" /><path d="M12 16V5" /><path d="M17 16v-4" /></>,
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  filter: <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  chevRight: <path d="m9 18 6-6-6-6" />,
  chevsRight: <><path d="m6 17 5-5-5-5" /><path d="m13 17 5-5-5-5" /></>,
  up: <><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></>,
  down: <><path d="M12 5v14" /><path d="m19 12-7 7-7-7" /></>,
  copy: <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>,
  phone: <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  clipboard: <><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" /></>,
  wrench: <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />,
  gauge: <><path d="m12 14 4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" /></>,
  flask: <><path d="M10 2v7.31L4.2 19.1A2 2 0 0 0 5.93 22h12.14a2 2 0 0 0 1.73-2.9L14 9.31V2" /><path d="M8.5 2h7" /><path d="M7 16h10" /></>,
  sliders: <><path d="M4 21v-7" /><path d="M4 10V3" /><path d="M12 21v-9" /><path d="M12 8V3" /><path d="M20 21v-5" /><path d="M20 12V3" /><path d="M2 14h4" /><path d="M10 8h4" /><path d="M18 16h4" /></>,
  span: <><circle cx="12" cy="12" r="3" /><path d="M12 3v6" /><path d="M12 15v6" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  bot: <><rect x="4" y="8" width="16" height="12" rx="2" /><path d="M12 4v4" /><circle cx="9" cy="14" r="1" /><circle cx="15" cy="14" r="1" /></>,
  cog: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>,
  mail: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>,
  coin: <><circle cx="12" cy="12" r="9" /><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.6-.6-3-1.6" /><path d="M12 6.5v1.5" /><path d="M12 16v1.5" /></>,
  home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9" /></>,
  back: <><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  doc: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M8 13h8" /><path d="M8 17h5" /></>,
  shield: <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />,
  tag: <><path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" /><circle cx="7" cy="7" r="1.5" /></>,
  chevUpDown: <><path d="m7 15 5 5 5-5" /><path d="m7 9 5-5 5 5" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5" /><path d="M12 16h.01" /></>,
  external: <><path d="M15 3h6v6" /><path d="M10 14 21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></>,
};

export function Icon({ name, className = "w-4 h-4" }: { name: keyof typeof ICON | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      {ICON[name]}
    </svg>
  );
}

// ---------- primitives ----------
export type Tone = "neutral" | "ok" | "bad" | "warn" | "info";
export const TONE_TEXT: Record<Tone, string> = { neutral: "text-phx-text", ok: "text-phx-ok", bad: "text-phx-bad", warn: "text-phx-warn", info: "text-phx-info" };
export const TONE_DOT: Record<Tone, string> = { neutral: "bg-phx-muted", ok: "bg-phx-ok", bad: "bg-phx-bad", warn: "bg-phx-warn", info: "bg-phx-info" };
/** Soft filled chip backgrounds (Claude Console "Free" / "Paid"): no border. */
export const TONE_SOFT: Record<Tone, string> = { neutral: "bg-phx-hover", ok: "bg-phx-ok-soft", bad: "bg-phx-bad-soft", warn: "bg-phx-warn-soft", info: "bg-phx-info-soft" };

/** Phoenix status chip ("Unset", "OK", "ERROR"): bordered, small, coloured dot. */
export function Status({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs whitespace-nowrap ${TONE_SOFT[tone]} ${TONE_TEXT[tone]}`}>
      {children}
    </span>
  );
}

/** Phoenix kind pill ("chain", "llm"): filled grey, rounded. */
export function Pill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: Tone }) {
  return <span className={`inline-block rounded-full bg-phx-hover px-2 py-0.5 text-[11px] leading-4 whitespace-nowrap ${TONE_TEXT[tone]}`}>{children}</span>;
}

/** Bordered panel; Phoenix cards have a 1px #303030 border on #1d1d1d. */
export function Panel({ title, right, children, className = "" }: { title?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-phx-line bg-phx-bg ${className}`}>
      {(title || right) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-1">
          {title && <h2 className="text-[15px] font-medium text-phx-fg">{title}</h2>}
          {right}
        </div>
      )}
      <div className="px-5 pt-3 pb-5">{children}</div>
    </section>
  );
}

/** Collapsible card like Phoenix's Input / Output / Metadata blocks. */
export function Section({ title, count, right, children, open = true }: { title: string; count?: number; right?: React.ReactNode; children: React.ReactNode; open?: boolean }) {
  return (
    <details open={open} className="rounded-xl border border-phx-line bg-phx-bg group">
      <summary className="flex items-center gap-2 px-4 py-3 cursor-pointer select-none hover:bg-phx-panel rounded-xl">
        <Icon name="chevRight" className="phx-chev w-3.5 h-3.5 text-phx-muted transition-transform" />
        <span className="text-sm text-phx-fg">{title}</span>
        {count != null && <span className="text-xs text-phx-muted tabular-nums">{count}</span>}
        <span className="ml-auto">{right}</span>
      </summary>
      <div className="px-4 pb-4 pt-1">{children}</div>
    </details>
  );
}

/** Label-over-value stat, like Phoenix's "Total Traces 14" / "Latency P50 6.6s". */
export function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: Tone }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-phx-muted">{label}</div>
      <div className={`mt-0.5 text-lg tabular-nums ${tone ? TONE_TEXT[tone] : "text-phx-fg"}`}>{value}</div>
    </div>
  );
}

export const btn = {
  primary: "inline-flex items-center justify-center gap-1.5 rounded-lg bg-phx-brand text-white px-3 py-1.5 text-sm hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed",
  secondary: "inline-flex items-center justify-center gap-1.5 rounded-lg bg-phx-tile text-phx-fg px-3 py-1.5 text-sm hover:bg-phx-hover disabled:opacity-40",
  danger: "inline-flex items-center justify-center gap-1.5 rounded-lg bg-phx-bad text-white px-3 py-1.5 text-sm hover:opacity-90 disabled:opacity-40",
  icon: "inline-flex items-center justify-center rounded-lg text-phx-text w-8 h-8 hover:bg-phx-hover hover:text-phx-fg aria-disabled:opacity-30 aria-disabled:pointer-events-none",
  small: "inline-flex items-center gap-1 rounded-md bg-phx-tile text-phx-fg px-2 py-1 text-xs hover:bg-phx-hover",
};
export const field = "rounded-lg border border-phx-line bg-phx-bg text-phx-fg px-3 py-1.5 text-sm placeholder:text-phx-muted focus:outline-none focus:border-phx-brand";

/** Check status → text colour class (support pre-checks, eval results). */
export const CHECK_TONE_TEXT: Record<"ok" | "warn" | "bad" | "unknown", string> = { ok: "text-phx-ok", warn: "text-phx-warn", bad: "text-phx-bad", unknown: "text-phx-muted" };

// ---------- console page anatomy (Google AI Studio / Claude Console) ----------
/** Page title + optional badge + one plain sentence, actions on the right. */
export function PageHeader({ title, badge, description, right, eyebrow }: { title: React.ReactNode; badge?: React.ReactNode; description?: React.ReactNode; right?: React.ReactNode; eyebrow?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-start gap-4 mb-6">
      <div className="min-w-0 flex-1">
        {eyebrow && <div className="text-xs text-phx-muted mb-1">{eyebrow}</div>}
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="font-title text-[26px] leading-tight text-phx-fg">{title}</h1>
          {badge}
        </div>
        {description && <p className="mt-1.5 text-sm text-phx-text max-w-3xl">{description}</p>}
      </div>
      {right && <div className="flex items-center gap-2 shrink-0">{right}</div>}
    </header>
  );
}

/** Small outlined badge next to a title, like "Free tier" / "Scale tier". */
export function TitleBadge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: Tone }) {
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs ${TONE_SOFT[tone]} ${TONE_TEXT[tone]}`}>
      {children}
    </span>
  );
}

/** "Group by [API Key] [Project]": a label and link pills; the current one is filled. */
export function Segmented({ label, items }: { label?: string; items: { key: string; label: React.ReactNode; href: string; active: boolean }[] }) {
  return (
    <div className="inline-flex flex-wrap items-center gap-2 text-sm">
      {label && <span className="text-xs text-phx-muted">{label}</span>}
      {items.map((it) => (
        <a
          key={it.key}
          href={it.href}
          aria-current={it.active ? "true" : undefined}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 ${it.active ? "border-phx-line-strong bg-phx-hover text-phx-fg font-medium" : "border-phx-line text-phx-text hover:bg-phx-hover"}`}
        >
          {it.active && <span className="w-1.5 h-1.5 rounded-full bg-phx-fg" />}
          {it.label}
        </a>
      ))}
    </div>
  );
}

/** One number tile: label, one big number, one small grey line. Optional "Open …" link top right. */
export function Tile({ label, value, sub, href, linkLabel, tone }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; href?: string; linkLabel?: string; tone?: Tone }) {
  return (
    <div className="rounded-xl bg-phx-tile px-4 py-4 min-w-0">
      <div className="flex items-start gap-2">
        <div className="text-sm text-phx-text flex-1 min-w-0">{label}</div>
        {href && linkLabel && <a href={href} className="text-xs text-phx-link underline underline-offset-2 whitespace-nowrap">{linkLabel}</a>}
      </div>
      <div className={`mt-3 text-[24px] leading-none tabular-nums ${tone ? TONE_TEXT[tone] : "text-phx-fg"}`}>{value}</div>
      {sub && <div className="mt-2 text-xs text-phx-muted">{sub}</div>}
    </div>
  );
}

export function Tiles({ children, cols = 3 }: { children: React.ReactNode; cols?: 2 | 3 | 4 | 5 }) {
  const c = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4", 5: "sm:grid-cols-3 2xl:grid-cols-5" }[cols];
  return <div className={`grid gap-4 ${c}`}>{children}</div>;
}

/** Section heading between blocks ("Overview", "Usage per model"). */
export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 mt-9 mb-3">
      <h2 className="text-base font-medium text-phx-fg">{children}</h2>
      {right && <div className="ml-auto flex items-center gap-3">{right}</div>}
    </div>
  );
}

/**
 * Value against a target, like the consoles' "28 / 15" limit bars. The dashed red line is the target;
 * the bar turns red only when the target is missed.
 */
export function TargetBar({ value, target, dir, max = 1, label }: { value: number | null; target: number; dir: "min" | "max"; max?: number; label?: React.ReactNode }) {
  const scale = Math.max(max, target * 1.25, value ?? 0);
  const ok = value == null ? null : dir === "min" ? value >= target : value <= target;
  return (
    <div className="flex items-center gap-3 min-w-0">
      <div className="relative h-1.5 flex-1 min-w-24 rounded-full bg-phx-hover">
        {value != null && <div className={`absolute inset-y-0 left-0 rounded-full ${ok ? "bg-phx-brand" : "bg-phx-bad"}`} style={{ width: `${Math.max(2, (value / scale) * 100)}%` }} />}
        <div className="absolute -top-1 -bottom-1 border-l border-dashed border-phx-bad" style={{ left: `${(target / scale) * 100}%` }} title="Target" />
      </div>
      {label && <span className="text-xs tabular-nums text-phx-text whitespace-nowrap">{label}</span>}
    </div>
  );
}

/** One banner, only when something needs action (like the consoles' rate-limit alert). */
export function Banner({ tone = "bad", children, action }: { tone?: "bad" | "info"; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 mb-6 ${tone === "bad" ? "bg-phx-bad-soft" : "bg-phx-mint-soft"}`}>
      <Icon name="alert" className={`w-4 h-4 ${tone === "bad" ? "text-phx-bad" : "text-phx-brand"}`} />
      <div className="flex-1 min-w-0 text-sm text-phx-fg">{children}</div>
      {action}
    </div>
  );
}

/** Empty state: one sentence, one action. */
export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-phx-line px-6 py-10 text-center">
      <div className="text-sm font-medium text-phx-fg">{title}</div>
      {children && <div className="mt-1 text-sm text-phx-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Page body width and padding shared by every console page. */
export const page = "px-5 md:px-10 py-6 md:py-9 max-w-[1320px]";

/** Give server-built cell arrays stable keys (React warns on unkeyed element arrays passed as props). */
export const keyed = (cells: React.ReactNode[]) => cells.map((c, i) => <Fragment key={i}>{c}</Fragment>);

/** Soft filled badge ("Pass", "Fail", a tag). */
export function Badge({ children, tone = "neutral", title }: { children: React.ReactNode; tone?: Tone; title?: string }) {
  return <span title={title} className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs whitespace-nowrap ${TONE_SOFT[tone]} ${TONE_TEXT[tone]}`}>{children}</span>;
}

/** Review label badge. */
export function Label({ label }: { label: "pass" | "fail" | null }) {
  if (label === "pass") return <Badge tone="ok">Pass</Badge>;
  if (label === "fail") return <Badge tone="bad">Fail</Badge>;
  return <span className="text-xs text-phx-muted">Not reviewed</span>;
}

/** Navy square with a small pulse line: the panel's mark (no product branding). */
export function Logo({ className = "w-7 h-7" }: { className?: string }) {
  return (
    <span className={`${className} shrink-0 rounded-lg bg-phx-brand text-phx-mint grid place-items-center`} aria-hidden>
      <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M3 12h4l2-5 4 10 2-5h6" /></svg>
    </span>
  );
}

/** Round mint initial, like the consoles' account avatar. */
export function Avatar({ name }: { name: string }) {
  return <span className="w-7 h-7 shrink-0 rounded-full bg-phx-mint text-phx-brand grid place-items-center text-xs font-semibold">{name.trim().charAt(0).toUpperCase() || "?"}</span>;
}
