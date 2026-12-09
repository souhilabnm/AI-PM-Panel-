/** Date ranges and day buckets for Overview, Metrics and Cost. Days start at midnight in the project's timezone (spec §11). */
export const RANGES = ["7d", "30d", "90d", "all"] as const;
export type Range = (typeof RANGES)[number];
export const RANGE_LABEL: Record<Range, string> = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", all: "All time" };

/** Imported traces are often older than today, so "all" is the default. */
export const asRange = (v: string | undefined): Range => (RANGES as readonly string[]).includes(v ?? "") ? (v as Range) : "all";

/** First instant included, or null for all time. */
export function sinceOf(range: Range, now = Date.now()): string | null {
  if (range === "all") return null;
  const days = { "7d": 7, "30d": 30, "90d": 90 }[range];
  return new Date(now - days * 86_400_000).toISOString();
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
/** "2026-12-09": the calendar day of an instant in a timezone. */
export function dayOf(iso: string, timeZone: string): string {
  let f = fmtCache.get(timeZone);
  if (!f) { f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }); fmtCache.set(timeZone, f); }
  return f.format(new Date(iso));
}

/** Every calendar day from first to last (inclusive), so charts show empty days too. */
export function daySpan(first: string, last: string): string[] {
  const out: string[] = [];
  const d = new Date(first + "T12:00:00Z");
  const end = new Date(last + "T12:00:00Z");
  while (d <= end && out.length < 3700) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

/** The days a chart shows: the range up to today, or (all time) from the first to the last day with data. */
export function chartDays(range: Range, dataDays: string[], timeZone: string, now = Date.now()): string[] {
  const today = dayOf(new Date(now).toISOString(), timeZone);
  if (range !== "all") return daySpan(dayOf(sinceOf(range, now)!, timeZone), today);
  if (!dataDays.length) return [];
  const sorted = [...dataDays].sort();
  return daySpan(sorted[0], sorted[sorted.length - 1]);
}
