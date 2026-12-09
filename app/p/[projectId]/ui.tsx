/** Small presentational pieces shared by project pages. */
export function Label({ label }: { label: "pass" | "fail" | null }) {
  if (label === "pass") return <span className="rounded bg-success/15 px-1.5 py-0.5 text-xs font-medium text-success">Pass</span>;
  if (label === "fail") return <span className="rounded bg-danger/15 px-1.5 py-0.5 text-xs font-medium text-danger">Fail</span>;
  return <span className="text-xs text-muted">Not reviewed</span>;
}
