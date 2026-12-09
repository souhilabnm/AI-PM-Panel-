/** Display helpers shared by pages (safe on server and client). */
export function fmtDate(iso: string | null | undefined, timeZone: string, style: "short" | "full" = "short"): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { timeZone, dateStyle: style === "full" ? "medium" : "short", timeStyle: style === "full" ? "medium" : "short" });
}

export function fmtUsd(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v === 0) return "$0";
  if (v < 0.01) return `$${v.toFixed(5)}`;
  return `$${v.toFixed(v < 1 ? 4 : 2)}`;
}

export function fmtMs(v: number | null | undefined): string {
  if (v == null) return "—";
  return v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(1)} s`;
}

export function fmtInt(v: number | null | undefined): string {
  return v == null ? "—" : v.toLocaleString("en");
}

export function clip(s: string | null | undefined, n: number): string {
  if (!s) return "";
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n - 1) + "…" : one;
}

/** Builds a query string from defined, non-empty values. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
}
