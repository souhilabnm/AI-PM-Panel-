import { RANGES, RANGE_LABEL, type Range } from "@/analytics/range";
import { Segmented } from "@/ui/ui";

/** "Range [Last 7 days] [Last 30 days] … [All time]" as links; All time is the default (no query). */
export function RangePicker({ base, range }: { base: string; range: Range }) {
  return (
    <Segmented label="Range" items={RANGES.map((r) => ({ key: r, label: RANGE_LABEL[r], href: r === "all" ? base : `${base}?range=${r}`, active: r === range }))} />
  );
}
