import Link from "next/link";
import { getProject } from "@/projects/registry";
import { activeProfile, activePrompt } from "@/profile/store";
import { KIND_LABEL, proposals, type Proposal } from "@/setup/proposals";
import { Badge, Empty, PageHeader, SectionTitle, Tile, Tiles } from "@/ui/ui";
import { fmtDate } from "@/lib/format";
import { ProposalCard, ReopenButton } from "./proposal-card";

export const dynamic = "force-dynamic";

const ORDER: Proposal["kind"][] = ["price", "role", "outcome", "guardrail", "criterion"];
const WHY: Record<Proposal["kind"], string> = {
  price: "Models found in your traces with no price. Their calls are left out of cost until they have one.",
  role: "Model calls with no role. Roles split cost and metrics by what each call does.",
  outcome: "End states found in your traces that bot.yaml does not list.",
  guardrail: "Sentences in your system prompt that forbid something. Accepted ones become judge rules on the Guardrails page.",
  criterion: "Sentences in your system prompt that ask for a behaviour. Accepted ones become judge criteria (used from M5).",
};

export default async function SetupPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId)!;
  const base = `/p/${project.id}`;
  const { open, decided } = proposals(projectId);
  const profile = activeProfile(projectId);
  const prompt = activePrompt(projectId);

  return (
    <>
      <PageHeader title="Setup" description="The panel reads your bot profile and traces and proposes what is missing. Nothing becomes active until you accept it; you can edit each proposal first." />
      <Tiles cols={3}>
        <Tile label="Open proposals" value={open.length} sub={open.length ? "waiting for your decision" : "nothing to decide"} tone={open.length ? "warn" : "ok"} />
        <Tile label="Accepted" value={decided.filter((d) => d.decision.decision === "accepted").length} sub="now live where they belong" />
        <Tile label="Rejected" value={decided.filter((d) => d.decision.decision === "rejected").length} sub="hidden; you can reopen them" />
      </Tiles>
      {!profile && <p className="mt-4 text-sm text-phx-muted">No bot profile yet: <Link href={`${base}/settings`} className="text-phx-link underline underline-offset-2">upload bot.yaml</Link> to get prompt drafts.</p>}
      {profile && !prompt && <p className="mt-4 text-sm text-phx-muted">Your profile has no system prompt text, so there are no prompt drafts. <Link href={`${base}/settings`} className="text-phx-link underline underline-offset-2">Upload the prompt file</Link>.</p>}

      {ORDER.map((kind) => {
        const items = open.filter((p) => p.kind === kind);
        if (!items.length) return null;
        return (
          <section key={kind}>
            <SectionTitle>{KIND_LABEL[kind]} <span className="text-sm font-normal text-phx-muted">{items.length}</span></SectionTitle>
            <p className="-mt-1 mb-3 text-sm text-phx-muted">{WHY[kind]}{(kind === "guardrail" || kind === "criterion") && " Drafted from your prompt by simple rules, not by a model: read and edit before accepting."}</p>
            <div className="space-y-3">{items.map((p) => <ProposalCard key={p.id} projectId={projectId} p={p} />)}</div>
          </section>
        );
      })}
      {!open.length && <div className="mt-8"><Empty title="Nothing to decide">Proposals appear here when you import traces or change your bot profile.</Empty></div>}

      {decided.length > 0 && (
        <>
          <SectionTitle>Decided</SectionTitle>
          <ul className="divide-y divide-phx-line border-y border-phx-line text-sm">
            {decided.sort((a, b) => b.decision.at.localeCompare(a.decision.at)).map((d) => (
              <li key={d.id} className="py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                <Badge tone={d.decision.decision === "accepted" ? "ok" : "neutral"}>{d.decision.decision}</Badge>
                <span className="text-phx-muted w-32">{KIND_LABEL[d.kind]}</span>
                <span className="flex-1 min-w-0 text-phx-text truncate">{title(d)}</span>
                <span className="text-xs text-phx-muted">{fmtDate(d.decision.at, project.timezone)}</span>
                {d.decision.decision === "rejected" ? <ReopenButton projectId={projectId} id={d.id} /> : <Link href={`${base}/${where(d.kind)}`} className="text-xs text-phx-link underline underline-offset-2">Open</Link>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function title(p: Proposal) {
  if (p.kind === "price" || p.kind === "role") return p.model;
  if (p.kind === "outcome") return p.value;
  return p.source;
}
const where = (k: Proposal["kind"]) => ({ price: "cost", role: "cost", outcome: "conversations", guardrail: "guardrails", criterion: "judge" })[k];
