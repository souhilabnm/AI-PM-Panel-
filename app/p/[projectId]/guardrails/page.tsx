import Link from "next/link";
import { getProject } from "@/projects/registry";
import { listRules, describeRule, guardrailVersions } from "@/guardrails/rules";
import { botGuardrails, ensureGuardrailChecks, storedHits } from "@/guardrails/check";
import { Badge, Banner, Empty, PageHeader, Panel, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { fmtDate } from "@/lib/format";
import { judgeResults } from "@/evals/judge";
import { RuleForm, RuleRowActions, RerunButton } from "./rule-form";

export const dynamic = "force-dynamic";

const KIND: Record<string, string> = { blocklist: "Word list", regex: "Pattern", llm_check: "Judge rule" };
const WHERE: Record<string, string> = { user_input: "User message", reply: "Bot reply" };
const ORIGIN: Record<string, string> = { profile: "bot.yaml", proposal: "Setup", pm: "here" };

export default async function GuardrailsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ rule?: string }> }) {
  const { projectId } = await params;
  const { rule: only } = await searchParams;
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  const checked = ensureGuardrailChecks(projectId);
  const rules = listRules(projectId);
  const hits = storedHits(projectId);
  const shown = only ? hits.filter((h) => h.ruleId === only) : hits;
  const own = botGuardrails(projectId);
  const versions = guardrailVersions(projectId);
  const byRule = new Map<string, number>();
  for (const h of hits) byRule.set(h.ruleId, (byRule.get(h.ruleId) ?? 0) + 1);
  const conversations = new Set(hits.map((h) => h.traceId)).size;
  const judgeRules = rules.filter((r) => r.active && r.kind === "llm_check");
  const missed = hits.filter((h) => !h.botBlocked).length;
  const judged = judgeResults(projectId).filter((r) => r.check.startsWith("judge-rule:"));
  const judgeFails = new Map<string, number>(), judgeRan = new Set<string>();
  for (const r of judged) { const id = r.check.slice("judge-rule:".length); judgeRan.add(id); if (r.passed === false) judgeFails.set(id, (judgeFails.get(id) ?? 0) + 1); }

  return (
    <>
      <PageHeader title="Guardrails" description="The rules your chatbot should respect, checked on every stored conversation. The panel only detects; it never blocks anything." />

      {judgeRules.length > 0 && (
        <Banner tone="info">
          {judgeRules.length === 1 ? "1 rule is" : `${judgeRules.length} rules are`} checked by the judge model, not here: {judgeRules.map((r) => r.id.split(":")[1]).join(", ")}. <Link href={`${base}/judge`} className="underline underline-offset-2">Run the judge</Link>; failures show in Evals.
        </Banner>
      )}

      <Tiles cols={4}>
        <Tile label="Active rules" value={rules.filter((r) => r.active).length} sub={`${rules.length - rules.filter((r) => r.active).length} off · ${judgeRules.length} need a judge`} />
        <Tile label="Hits" value={hits.length} sub="turns that broke a rule" tone={hits.length ? "bad" : undefined} />
        <Tile label="Conversations" value={conversations} sub="with at least one hit" href={`${base}/conversations`} linkLabel="Open" />
        <Tile label="Not blocked by the bot" value={missed} sub="hits where the bot's own guardrail did not fire" tone={missed ? "bad" : undefined} />
      </Tiles>

      <SectionTitle right={<RerunButton projectId={projectId} at={checked.at} tz={project.timezone} />}>Rules</SectionTitle>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-phx-muted text-left">
            <tr className="border-b border-phx-line">
              <th className="py-2 pr-4 font-normal">Rule</th><th className="py-2 pr-4 font-normal">Kind</th><th className="py-2 pr-4 font-normal">Checks</th>
              <th className="py-2 pr-4 font-normal">Looks for</th><th className="py-2 pr-4 font-normal text-right">Hits</th><th className="py-2 pr-4 font-normal">From</th><th />
            </tr>
          </thead>
          <tbody className="divide-y divide-phx-line">
            {rules.map((r) => (
              <tr key={r.id} className={r.active ? "" : "opacity-50"}>
                <td className="py-2.5 pr-4 font-mono text-[12.5px] whitespace-nowrap">{r.id.split(":").slice(1).join(":")}</td>
                <td className="py-2.5 pr-4 whitespace-nowrap">{KIND[r.kind]}</td>
                <td className="py-2.5 pr-4 whitespace-nowrap">{WHERE[r.appliesTo]}</td>
                <td className="py-2.5 pr-4 text-phx-text max-w-[28rem]">{describeRule(r)}</td>
                <td className="py-2.5 pr-4 text-right tabular-nums">
                  {r.kind === "llm_check" ? (judgeRan.has(r.id)
                      ? judgeFails.get(r.id) ? <Link href={`${base}/evals?check=${encodeURIComponent(`judge-rule:${r.id}`)}#failures`} className="text-phx-bad underline underline-offset-2" title="Judge verdicts">{judgeFails.get(r.id)}</Link> : <span title="Judge verdicts">0</span>
                      : <span className="text-phx-muted" title="Not judged yet">—</span>)
                    : byRule.get(r.id) ? <Link href={`?rule=${encodeURIComponent(r.id)}#hits`} className="text-phx-bad underline underline-offset-2">{byRule.get(r.id)}</Link> : 0}
                </td>
                <td className="py-2.5 pr-4"><Badge tone={r.origin === "profile" ? "info" : "neutral"}>{ORIGIN[r.origin]}</Badge></td>
                <td className="py-2.5 text-right whitespace-nowrap">{r.origin !== "profile" && <RuleRowActions projectId={projectId} id={r.id} active={r.active} />}</td>
              </tr>
            ))}
            {!rules.length && <tr><td colSpan={7} className="py-6 text-center text-phx-muted">No rules yet. Add one below, list them in bot.yaml, or accept drafts on the Setup page.</td></tr>}
          </tbody>
        </table>
      </div>

      <SectionTitle>
        <span id="hits">Hits</span> {only && <span className="text-sm font-normal text-phx-muted">for {only.split(":")[1]} · <Link href="?" className="text-phx-link underline underline-offset-2">show all</Link></span>}
      </SectionTitle>
      {shown.length ? (
        <ul className="divide-y divide-phx-line border-y border-phx-line">
          {shown.slice(0, 200).map((h) => (
            <li key={h.ruleId + h.turnId} className="py-3 grid gap-1 sm:grid-cols-[11rem_1fr_auto] sm:gap-4 items-start">
              <div className="text-xs text-phx-muted">
                <div>{fmtDate(h.at, project.timezone)}</div>
                <div className="font-mono">{h.ruleId.split(":")[1]}</div>
              </div>
              <div className="text-sm text-phx-text min-w-0">
                <span className="text-xs text-phx-muted">{WHERE[h.where]}: </span>
                {highlight(h.snippet, h.match)}
              </div>
              <div className="flex items-center gap-3 whitespace-nowrap">
                {h.botBlocked ? <Badge tone="ok">bot blocked it</Badge> : <Badge tone="bad">not blocked</Badge>}
                <Link href={`${base}/conversations/${h.traceId}`} className="text-xs text-phx-link underline underline-offset-2">Open</Link>
              </div>
            </li>
          ))}
        </ul>
      ) : <Empty title={hits.length ? "No hits for this rule" : "No hits"}>{rules.some((r) => r.active && r.kind !== "llm_check") ? "No stored turn breaks a word-list or pattern rule." : "Add a word list or pattern rule to check your traces."}</Empty>}
      {shown.length > 200 && <p className="mt-2 text-xs text-phx-muted">Showing the latest 200 of {shown.length}.</p>}

      <SectionTitle>Your bot&apos;s own guardrails <span className="text-sm font-normal text-phx-muted">from its traces</span></SectionTitle>
      {own.length ? (
        <table className="w-full text-sm">
          <thead className="text-xs text-phx-muted text-left"><tr className="border-b border-phx-line"><th className="py-2 font-normal">Guardrail</th><th className="py-2 font-normal text-right">Checks</th><th className="py-2 font-normal text-right">Blocked</th><th className="py-2 font-normal text-right">Conversations</th></tr></thead>
          <tbody className="divide-y divide-phx-line">
            {own.map((g) => (
              <tr key={g.name}><td className="py-2.5 font-mono text-[12.5px]">{g.name}</td><td className="py-2.5 text-right tabular-nums">{g.checks}</td><td className="py-2.5 text-right tabular-nums">{g.blocked}</td><td className="py-2.5 text-right tabular-nums">{g.conversations}</td></tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-sm text-phx-muted">Your traces have no guardrail spans. If your bot runs its own checks, export them as spans with kind GUARDRAIL and they show here.</p>}

      <SectionTitle>Add a rule</SectionTitle>
      <Panel><div className="p-4"><RuleForm projectId={projectId} /></div></Panel>

      <SectionTitle>Versions <span className="text-sm font-normal text-phx-muted">every change to the active rules is kept · past versions can be imported on the <Link href={`/p/${projectId}/prompt`} className="text-phx-link underline underline-offset-2">Prompt page</Link></span></SectionTitle>
      <ul className="text-sm divide-y divide-phx-line border-y border-phx-line">
        {versions.slice(0, 20).map((v) => (
          <li key={v.id} className="py-2 flex flex-wrap gap-x-4 gap-y-1">
            <span className="font-mono text-[12.5px] w-28">{v.version}</span>
            <span className="text-phx-muted w-40">{fmtDate(v.createdAt, project.timezone)}</span>
            <span className="text-phx-text flex-1 min-w-0">{v.note ?? ""} · {(JSON.parse(v.content) as unknown[]).length} active</span>
            {v.active && <Badge tone="ok">current</Badge>}
          </li>
        ))}
        {!versions.length && <li className="py-3 text-phx-muted">No versions yet.</li>}
      </ul>
    </>
  );
}

function highlight(text: string, match: string) {
  const i = text.toLowerCase().indexOf(match.toLowerCase());
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark className="bg-phx-bad-soft text-phx-bad rounded px-0.5">{text.slice(i, i + match.length)}</mark>{text.slice(i + match.length)}</>;
}
