import { headers } from "next/headers";
import { activeProfile } from "@/profile/store";
import { getProject } from "@/projects/registry";
import { PageHeader, TitleBadge } from "@/ui/ui";
import { ConnectFlow } from "./connect-flow";
import { ClaudeCodeBox } from "./claude-code-box";

export const dynamic = "force-dynamic";

export default async function ConnectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const active = activeProfile(projectId);
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3100"}`;
  return (
    <>
      <PageHeader
        title="Connect your agent"
        badge={active ? <TitleBadge tone="ok">profile {active.version}</TitleBadge> : <TitleBadge>not connected</TitleBadge>}
        description="Give the panel your agent's code. It finds the prompt, models, guardrails and address, and drafts the profile for you to check. Chatbots, graders, assistants or agents inside a program all work."
      />
      <ClaudeCodeBox projectId={projectId} origin={origin} name={getProject(projectId)?.name} />
      <ConnectFlow projectId={projectId} hasProfile={!!active} />
    </>
  );
}
