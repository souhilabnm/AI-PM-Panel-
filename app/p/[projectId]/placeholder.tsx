import type { PanelModule } from "@/modules";
import { Empty, PageHeader, TitleBadge } from "@/ui/ui";

export function Placeholder({ module }: { module: PanelModule }) {
  return (
    <>
      <PageHeader title={module.label} badge={<TitleBadge>{module.milestone}</TitleBadge>} description={module.summary} />
      <Empty title="Not built yet">This page arrives in milestone {module.milestone}.</Empty>
    </>
  );
}
