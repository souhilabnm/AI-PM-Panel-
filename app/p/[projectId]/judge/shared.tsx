import { Badge } from "@/ui/ui";
import { MIN_N } from "@/analytics/metrics";

export function CalibrationBadge({ agreement, n, threshold, ran }: { agreement: number | null; n: number | null; threshold: number; ran: boolean }) {
  if (!ran || n == null || n === 0) return <Badge>not run</Badge>;
  if (n < MIN_N) return <Badge tone="warn" title={`Needs ${MIN_N} reviewed conversations it could judge`}>too few reviews</Badge>;
  return agreement != null && agreement >= threshold ? <Badge tone="ok">calibrated</Badge> : <Badge tone="bad">not calibrated</Badge>;
}

export const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);
