import Link from "next/link";
import { getProject } from "@/projects/registry";
import { PROVIDERS, type Provider } from "@/llm";
import { endpointOf, endpointOptions, chatbotModel } from "@/endpoint";
import { testSets } from "@/runs/testsets";
import { simulatorSettings, testRuns } from "@/runs/engine";
import { activeChecks, judgeSettings } from "@/evals/judge";
import { Badge, Banner, Empty, PageHeader, Panel, SectionTitle } from "@/ui/ui";
import { fmtDate, fmtMs, fmtUsd } from "@/lib/format";
import { DeleteSet, EndpointOptionsForm, HealthButton, LiveRefresh, RunForm, SimulatorForm, UploadTestSet } from "./forms";
import { pct } from "../judge/shared";
import { STATUS_TONE } from "./shared";
import { keysPlace } from "@/lib/paths";

export const dynamic = "force-dynamic";


export default async function RunsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  const ep = endpointOf(projectId);
  const opts = endpointOptions(projectId);
  const sets = testSets(projectId);
  const runs = testRuns(projectId);
  const live = runs.find((r) => r.status === "running");
  const sim = simulatorSettings(projectId);
  const canJudge = !!judgeSettings(projectId).model && activeChecks(projectId).length > 0;
  const providers = (Object.keys(PROVIDERS) as Provider[]).map((id) => ({ id, label: PROVIDERS[id].label, keyEnv: PROVIDERS[id].keyEnv, needsUrl: PROVIDERS[id].needsUrl }));

  return (
    <>
      <PageHeader title="Test runs" description="Send a test set to your chatbot, scripted or with a simulated customer, and read, review and judge the answers. Test conversations are kept apart from real ones." />
      {live && <LiveRefresh projectId={projectId} />}

      <SectionTitle>Your chatbot</SectionTitle>
      {ep ? (
        <Panel><div className="p-4 space-y-4">
          <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[9rem_1fr]">
            <dt className="text-phx-muted">Link</dt><dd>{ep.type === "http" ? "HTTP endpoint" : "OpenAI-compatible model, with your system prompt"}</dd>
            <dt className="text-phx-muted">URL</dt><dd className="font-mono text-[12.5px] break-all">{ep.url}</dd>
            {ep.type === "openai_compatible" && <><dt className="text-phx-muted">Model</dt><dd className="font-mono text-[12.5px]">{chatbotModel(projectId) ?? "none in bot.yaml"}</dd></>}
            <dt className="text-phx-muted">Token</dt><dd>{ep.auth_env ? <><code className="font-mono text-[12.5px]">{ep.auth_env}</code> {process.env[ep.auth_env] ? <span className="text-phx-ok">found</span> : <span className="text-phx-bad">not set in {keysPlace()}</span>}</> : "none"}</dd>
          </dl>
          {ep.type === "openai_compatible" && <p className="text-xs text-phx-muted">This link calls the model directly: no retrieval, tools or guardrails of your bot. Use the HTTP link for faithful runs.</p>}
          <HealthButton projectId={projectId} />
          <EndpointOptionsForm projectId={projectId} timeoutMs={opts.timeoutMs} gapMs={opts.gapMs} />
        </div></Panel>
      ) : (
        <Empty title="No chatbot linked" action={<Link href={`${base}/settings`} className="text-phx-link underline underline-offset-2">Open settings</Link>}>
          Add <code className="font-mono text-[12.5px]">endpoint</code> to bot.yaml. Try it with the sample bot: run <code className="font-mono text-[12.5px]">npm run sample-bot</code> and use <code className="font-mono text-[12.5px]">http://localhost:3200/api/chat</code>.
        </Empty>
      )}

      <SectionTitle>Run</SectionTitle>
      {live && (
        <Banner tone="info" action={<Link href={`${base}/runs/${live.id}`} className="underline underline-offset-2">Open</Link>}>
          Running on {live.summary.setName}: {live.doneCount ?? 0} of {live.total} cases.
        </Banner>
      )}
      <Panel><div className="p-4"><RunForm projectId={projectId} sets={sets} canJudge={canJudge} hasSimulator={!!sim} blocked={!ep ? "Link your chatbot first." : live ? "A run is going." : null} /></div></Panel>

      <SectionTitle>Runs</SectionTitle>
      {runs.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-phx-muted text-left"><tr className="border-b border-phx-line">
              <th className="py-2 pr-4 font-normal">Started</th><th className="py-2 pr-4 font-normal">Set</th><th className="py-2 pr-4 font-normal">Model</th><th className="py-2 pr-4 font-normal">Customer</th>
              <th className="py-2 pr-4 font-normal text-right">Completed</th><th className="py-2 pr-4 font-normal text-right">Judge pass</th><th className="py-2 pr-4 font-normal text-right">Reply p95</th><th className="py-2 pr-4 font-normal text-right">Spend</th><th className="py-2 font-normal">Status</th>
            </tr></thead>
            <tbody className="divide-y divide-phx-line">
              {runs.slice(0, 30).map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-4 whitespace-nowrap"><Link href={`${base}/runs/${r.id}`} className="text-phx-fg hover:underline">{fmtDate(r.startedAt, project.timezone)}</Link></td>
                  <td className="py-2 pr-4">{r.summary.setName}</td>
                  <td className="py-2 pr-4 font-mono text-[12.5px]">{r.model}</td>
                  <td className="py-2 pr-4">{r.customer === "simulated" ? `simulated (${r.customerModel})` : "script"}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{r.report.completed} / {r.total}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{pct(r.report.quality)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{fmtMs(r.report.latencyP95)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{fmtUsd((r.report.botUsd ?? 0) + r.report.simUsd + r.report.judgeUsd)}</td>
                  <td className="py-2"><Badge tone={STATUS_TONE[r.status as keyof typeof STATUS_TONE] ?? "neutral"}>{r.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="text-sm text-phx-muted">No runs yet.</p>}

      <SectionTitle>Test sets</SectionTitle>
      {sets.length > 0 && (
        <ul className="mb-4 divide-y divide-phx-line border-y border-phx-line text-sm">
          {sets.map((s) => (
            <li key={s.name} className="py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-medium text-phx-fg">{s.name}</span>
              <span className="text-phx-text">{s.scripted} scripted · {s.personas} simulated{s.languages.length ? ` · ${s.languages.join(", ")}` : ""}</span>
              <span className="flex-1 text-xs text-phx-muted">uploaded {fmtDate(s.uploadedAt, project.timezone)}</span>
              <DeleteSet projectId={projectId} name={s.name} />
            </li>
          ))}
        </ul>
      )}
      <Panel><div className="p-4 space-y-3">
        <UploadTestSet projectId={projectId} />
        <p className="text-xs text-phx-muted">
          One row per user message; rows with the same <code className="font-mono">case_id</code> form one conversation, in order.
          Columns: <code className="font-mono">case_id, message</code>, and optionally <code className="font-mono">language, scenario, expected_outcome, persona, notes</code>.
          A case with a persona or scenario and no message is played by the simulated customer. See <code className="font-mono">examples/tests/sample-tests.csv</code>.
        </p>
      </div></Panel>

      <SectionTitle>Simulated customer</SectionTitle>
      <Panel><div className="p-4 space-y-3">
        <p className="text-sm text-phx-muted">A model plays the customer from each case&apos;s persona and scenario. You choose it; the panel never picks one.</p>
        <SimulatorForm projectId={projectId} providers={providers} current={sim} keysPlace={keysPlace()} />
      </div></Panel>
    </>
  );
}
