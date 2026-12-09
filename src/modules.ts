/** The panel's modules (spec §9), in sidebar order, with the milestone that brings each one to life. */
export type PanelModule = {
  slug: string; // "" = overview
  label: string;
  /** Sidebar group (console style: small grey label above the items). */
  group: "" | "Observe" | "Track" | "Tests" | "Configure";
  icon: string;
  milestone: string;
  summary: string;
};

export const MODULES: PanelModule[] = [
  { slug: "", group: "", icon: "home", label: "Overview", milestone: "M3", summary: "Volume, pass rate, cost and guardrail hits at a glance." },
  { slug: "connect", group: "Configure", icon: "external", label: "Connect", milestone: "M9", summary: "Give the panel your agent's code; it drafts the profile." },
  { slug: "import", group: "Configure", icon: "inbox", label: "Import", milestone: "M1", summary: "Drag and drop trace files, or receive traces live." },
  { slug: "conversations", group: "Observe", icon: "chat", label: "Conversations", milestone: "M2", summary: "Every conversation with its turns, model calls, tools, retrieval and guardrails." },
  { slug: "review", group: "Observe", icon: "clipboard", label: "Review", milestone: "M2", summary: "Mark conversations pass or fail, write notes and group failures into tags." },
  { slug: "metrics", group: "Track", icon: "gauge", label: "Metrics", milestone: "M3", summary: "The metrics you choose, with your thresholds." },
  { slug: "evals", group: "Tests", icon: "check", label: "Evals", milestone: "M5", summary: "Code checks and LLM-judge results, per check and per language." },
  { slug: "judge", group: "Tests", icon: "sliders", label: "Judge", milestone: "M5", summary: "Judge criteria, model choice and agreement with your own reviews." },
  { slug: "runs", group: "Tests", icon: "flask", label: "Test runs", milestone: "M6", summary: "Test sets and runs against your linked chatbot." },
  { slug: "models", group: "Tests", icon: "bot", label: "Models", milestone: "M6", summary: "Compare models on quality, cost and latency." },
  { slug: "setup", group: "Configure", icon: "wrench", label: "Setup", milestone: "M4", summary: "What the panel proposes from your profile and traces: accept, edit or reject." },
  { slug: "guardrails", group: "Configure", icon: "shield", label: "Guardrails", milestone: "M4", summary: "Rules checked on your traces, and the conversations that broke them." },
  { slug: "cost", group: "Track", icon: "coin", label: "Cost", milestone: "M3", summary: "Spend by day, model and role; per conversation; unpriced calls." },
  { slug: "prompt", group: "Configure", icon: "doc", label: "Prompt", milestone: "M4", summary: "System prompt versions and what changed between them." },
  { slug: "settings", group: "Configure", icon: "cog", label: "Settings", milestone: "M1", summary: "Bot profile, prices, keys, masking, export and import." },
];

export const GROUPS = ["", "Observe", "Track", "Tests", "Configure"] as const;

export function findModule(slug: string): PanelModule | undefined {
  return MODULES.find((m) => m.slug === slug);
}
