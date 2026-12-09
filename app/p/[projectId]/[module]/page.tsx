import { notFound } from "next/navigation";
import { findModule } from "@/modules";
import { Placeholder } from "../placeholder";

export default async function ModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  const m = findModule(module);
  if (!m || !m.slug) notFound();
  return <Placeholder module={m} />;
}
