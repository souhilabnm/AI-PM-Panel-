/**
 * Code checks (spec §9 Evals): cheap, exact, no model. Computed from stored traces on every page load.
 *   replied       every user message got a bot reply
 *   no_error      no step ended in an error
 *   guardrails    no word-list or pattern rule was broken (from Guardrails)
 */
import { projectRaw } from "@/db/project-db";
import { storedHits } from "@/guardrails/check";

export const CODE_CHECKS = [
  { id: "code:replied", name: "Every message answered", rubric: "Each turn with a user message has a bot reply." },
  { id: "code:no_error", name: "No failed step", rubric: "No model call, tool or turn ended in an error." },
  { id: "code:guardrails", name: "No guardrail hit", rubric: "No word-list or pattern rule from Guardrails matched." },
] as const;

export type CodeResult = { traceId: string; check: string; passed: boolean; language: string | null };

export function codeResults(projectId: string): CodeResult[] {
  const rows = projectRaw(projectId).prepare(`
    SELECT t.id, t.language,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.status = 'error') AS errors,
      (SELECT COUNT(*) FROM spans s WHERE s.trace_id = t.id AND s.type = 'turn'
         AND json_extract(s.detail, '$.input') IS NOT NULL
         AND COALESCE(NULLIF(TRIM(json_extract(s.detail, '$.output')), ''), (SELECT NULLIF(TRIM(json_extract(r.detail, '$.output')), '') FROM spans r WHERE r.parent_id = s.id AND r.type = 'reply' LIMIT 1)) IS NULL) AS unanswered
    FROM traces t WHERE t.kind = 'conversation'`).all() as { id: string; language: string | null; errors: number; unanswered: number }[];
  const hit = new Set(storedHits(projectId).map((h) => h.traceId));
  return rows.flatMap((r) => [
    { traceId: r.id, check: "code:replied", passed: r.unanswered === 0, language: r.language },
    { traceId: r.id, check: "code:no_error", passed: r.errors === 0, language: r.language },
    { traceId: r.id, check: "code:guardrails", passed: !hit.has(r.id), language: r.language },
  ]);
}
