import type { Search } from "@/conversations/filters";
import { PageHeader } from "@/ui/ui";
import { ConversationsView, HEADER } from "./view";

export const dynamic = "force-dynamic";

export default async function ConversationsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Search> }) {
  const { projectId } = await params;
  return (
    <>
      <PageHeader {...HEADER} />
      <ConversationsView projectId={projectId} sp={await searchParams} />
    </>
  );
}
