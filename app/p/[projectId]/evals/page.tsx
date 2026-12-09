import Link from "next/link";
import { getProject } from "@/projects/registry";
import { CODE_CHECKS, codeResults } from "@/evals/code";
import { listCriteria } from "@/evals/criteria";
import { judgeResults } from "@/evals/judge";
import { listRules } from "@/guardrails/rules";
import { ensureGuardrailChecks } from "@/guardrails/check";
import { projectRaw } from "@/db/project-db";
import { Badge, Empty, PageHeader, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { pct } from "../judge/shared";

export const dynamic = "force-dynamic";

type Row = { id: string; name: string; kind: "code" | "judge" | "rule"; rubric: string; results: { traceId: string; passed: boolean | null; reason?: string }[] };

export default async function EvalsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ check?: string }> }) {
  const { projectId } = await params;
  const { check: open } = await searchParams;
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  ensureGuardrailChecks(projectId);
  const lang = new Map((projectRaw(projectId).prepare("SELECT id, language FROM traces WHERE kind = 'conversation'").all() as { id: string; language: string | null }[]).map((r) => [r.id, r.language ?? "no language"]));
  const code = codeResults(projectId);
  const judged = judgeResults(projectId).filter((r) => r.traceId && lang.has(r.traceId)); // real conversations only; test runs have their own page
  const criteria = listCriteria(projectId);
  const rules = listRules(projectId).filter((r) => r.kind === "llm_check");

  const rows: Row[] = [
    ...CODE_CHECKS.map((c): Row => ({ id: c.id, name: c.name, kind: "code", rubric: c.rubric, results: code.filter((r) => r.check === c.id) })),
    ...criteria.map((c): Row => ({ id: `judge:${c.id}`, name: c.name, kind: "judge", rubric: c.rubric,
      results: judged.filter((r) => r.check === `judge:${c.id}` && (r.detail.version ?? 1) === c.version).map((r) => ({ traceId: r.traceId!, passed: r.passed, reason: r.detail.reason })) })),
    ...rules.map((g): Row => ({ id: `judge-rule:${g.id}`, name: g.id.split(":").slice(1).join(":"), kind: "rule", rubric: g.config.rule ?? "",
      results: judged.filter((r) => r.check === `judge-rule:${g.id}`).map((r) => ({ traceId: r.traceId!, passed: r.passed, reason: r.detail.reason })) })),
  ];
  const languages = [...new Set(lang.values())].sort();
  const rate = (rs: Row["results"]) => { const d = rs.filter((r) => r.passed != null); return d.length ? { v: d.filter((r) => r.passed).length / d.length, n: d.length } : null; };
  const failing = new Set(rows.flatMap((r) => r.results.filter((x) => x.passed === false).map((x) => x.traceId)));
  const judgedConvs = new Set(judged.map((r) => r.traceId)).size;
  const sel = rows.find((r) => r.id === open);

  return (
    <>
      <PageHeader title="Evals" description="Every check on your conversations: exact code checks, and the judge's verdicts on your criteria and judge rules. Pass rate per check and per language." />
      <Tiles cols={3}>
        <Tile label="Checks" value={rows.length} sub={`${CODE_CHECKS.length} code · ${criteria.length} criteria · ${rules.length} judge rules`} />
        <Tile label="Judged conversations" value={`${judgedConvs} / ${lang.size}`} sub="at least one judge verdict" href={`${base}/judge`} linkLabel="Run the judge" />
        <Tile label="Failing something" value={failing.size} sub="conversations that fail at least one check" tone={failing.size ? "bad" : undefined} />
      </Tiles>

      <SectionTitle>By check</SectionTitle>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-phx-muted text-left">
            <tr className="border-b border-phx-line">
              <th className="py-2 pr-4 font-normal">Check</th><th className="py-2 pr-4 font-normal">Kind</th><th className="py-2 pr-4 font-normal text-right">Pass rate</th>
              {languages.map((l) => <th key={l} className={`py-2 pr-4 font-normal text-right ${l.length <= 3 ? "uppercase" : ""}`}>{l}</th>)}
              <th className="py-2 font-normal text-right">Failures</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-phx-line">
            {rows.map((r) => {
              const all = rate(r.results);
              const fails = r.results.filter((x) => x.passed === false).length;
              return (
                <tr key={r.id}>
                  <td className="py-2.5 pr-4" title={r.rubric}>{r.kind === "judge" ? <Link href={`${base}/judge/${encodeURIComponent(r.id.slice(6))}`} className="text-phx-fg hover:underline">{r.name}</Link> : r.name}</td>
                  <td className="py-2.5 pr-4"><Badge tone={r.kind === "code" ? "neutral" : "info"}>{r.kind === "code" ? "code" : r.kind === "judge" ? "judge" : "judge rule"}</Badge></td>
                  <td className="py-2.5 pr-4 text-right tabular-nums whitespace-nowrap">{all ? <>{pct(all.v)} <span className="text-xs text-phx-muted">of {all.n}</span></> : <span className="text-phx-muted">not run</span>}</td>
                  {languages.map((l) => { const x = rate(r.results.filter((y) => lang.get(y.traceId) === l)); return <td key={l} className="py-2.5 pr-4 text-right tabular-nums text-phx-text">{x ? <span title={`${x.n} conversations`}>{pct(x.v)}</span> : "—"}</td>; })}
                  <td className="py-2.5 text-right tabular-nums">{fails ? <Link href={`?check=${encodeURIComponent(r.id)}#failures`} className="text-phx-bad underline underline-offset-2">{fails}</Link> : 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {sel && (
        <>
          <SectionTitle><span id="failures">Failures: {sel.name}</span> <Link href="?" className="text-sm font-normal text-phx-link underline underline-offset-2">close</Link></SectionTitle>
          <p className="-mt-1 mb-3 text-sm text-phx-muted">{sel.rubric}</p>
          <ul className="divide-y divide-phx-line border-y border-phx-line">
            {sel.results.filter((x) => x.passed === false).map((x) => (
              <li key={x.traceId} className="py-2.5 flex gap-3 text-sm">
                <span className="w-10 shrink-0 text-xs uppercase text-phx-muted pt-0.5">{lang.get(x.traceId)}</span>
                <span className="flex-1 min-w-0 text-phx-text">{x.reason ?? "—"}</span>
                <Link href={`${base}/conversations/${x.traceId}`} className="text-xs text-phx-link underline underline-offset-2 whitespace-nowrap">Open</Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {!criteria.length && <div className="mt-8"><Empty title="No judge criteria yet">Code checks run on their own. For the judge, add criteria on the <Link href={`${base}/judge`} className="text-phx-link underline underline-offset-2">Judge page</Link>.</Empty></div>}
    </>
  );
}
