/** The panel's modules (spec §9), in sidebar order, with the milestone that brings each one to life. */
export type PanelModule = {
  slug: string; // "" = overview
  label: string;
  milestone: string;
  summary: string;
};

export const MODULES: PanelModule[] = [
  { slug: "", label: "Overview", milestone: "M3", summary: "Volume, pass rate, cost and guardrail hits at a glance." },
  { slug: "import", label: "Import", milestone: "M1", summary: "Drag and drop trace files, pull from a server, or receive traces live." },
  { slug: "conversations", label: "Conversations", milestone: "M2", summary: "Every conversation with its turns, model calls, tools, retrieval and guardrails." },
  { slug: "review", label: "Review", milestone: "M2", summary: "Mark conversations pass or fail, write notes and group failures into tags." },
  { slug: "metrics", label: "Metrics", milestone: "M3", summary: "The metrics you choose, with your thresholds." },
  { slug: "evals", label: "Evals", milestone: "M5", summary: "Code checks and LLM-judge results, per check and per language." },
  { slug: "judge", label: "Judge", milestone: "M5", summary: "Judge criteria, model choice and agreement with your own reviews." },
  { slug: "runs", label: "Test runs", milestone: "M6", summary: "Test sets and runs against your linked chatbot." },
  { slug: "models", label: "Models", milestone: "M6", summary: "Compare models on quality, cost and latency." },
  { slug: "guardrails", label: "Guardrails", milestone: "M4", summary: "Rules checked on your traces, and the conversations that broke them." },
  { slug: "cost", label: "Cost", milestone: "M3", summary: "Spend by day, model and role; per conversation; unpriced calls." },
  { slug: "prompt", label: "Prompt", milestone: "M4", summary: "System prompt versions and what changed between them." },
  { slug: "settings", label: "Settings", milestone: "M1", summary: "Bot profile, prices, keys, masking, export and import." },
];

export function findModule(slug: string): PanelModule | undefined {
  return MODULES.find((m) => m.slug === slug);
}
