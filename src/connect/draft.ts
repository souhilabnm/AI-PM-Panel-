/**
 * Turns a scan into a draft agent.yaml (spec §18). Every value carries a comment saying where it was found,
 * so the PM can check it. Nothing is invented: what was not found is left out or commented.
 */
import type { ScanResult } from "./scan";

export type DraftChoice = { promptIndex?: number; endpointIndex?: number };

export function draftProfile(r: ScanResult, choice: DraftChoice = {}): { yaml: string; prompt: string | null; promptFile: string } {
  const prompt = r.prompts[choice.promptIndex ?? 0] ?? null;
  const endpoint = r.endpoints.filter((e) => e.url)[choice.endpointIndex ?? 0] ?? null;
  const promptFile = "system.md";
  const lines: string[] = [];
  // JSON strings are valid one-line YAML scalars: no folding, no surprises with colons or quotes.
  const val = (v: string) => (/^[\w./:@+-]+$/.test(v) && !/^(true|false|null|yes|no|on|off|~|\d.*)$/i.test(v) ? v : JSON.stringify(v.replace(/\s+/g, " ").trim()));

  lines.push(`# Drafted by the panel's agent scan of ${r.source}. Check every line, then save.`);
  lines.push(`name: ${val(r.name || "My agent")}`);
  if (r.description) lines.push(`description: ${val(r.description)}`);
  lines.push(`agent_type: ${r.agentType}            # guessed: ${r.agentTypeWhy} — chatbot | grader | assistant | embedded | other`);

  if (prompt) {
    lines.push("system_prompt:");
    lines.push(`  file: ${promptFile}             # found in ${prompt.file}:${prompt.line} (${prompt.how})`);
  } else {
    lines.push("# system_prompt: no prompt found — paste it below, or ask Claude Code to find it");
  }

  if (r.models.length) {
    lines.push("models:                        # model names found in the code; set each one's role");
    r.models.forEach((m, i) => {
      const role = /embed/i.test(m.id) ? "embedding" : "chatbot";
      lines.push(`  - id: ${val(m.id)}`);
      lines.push(`    role: ${role}               # ${m.file}:${m.line}${i === 0 ? " — roles: chatbot | rewrite | router | judge | embedding | other" : ""}`);
    });
    lines.push("# prices: copy them from your provider's price page (USD per 1M tokens) — the panel never guesses prices");
  } else {
    lines.push("# models: no model name found in the code (it may come from a setting or an environment variable)");
  }

  const fromPrompt = r.guardrails.filter((g) => prompt && g.file === prompt.file && g.line === prompt.line);
  if (fromPrompt.length) {
    lines.push("guardrails:                    # rules stated in the prompt, checked on your traces by the judge");
    fromPrompt.slice(0, 12).forEach((g, i) => {
      lines.push(`  - id: rule-${i + 1}`);
      lines.push("    kind: llm_check");
      lines.push("    applies_to: reply");
      lines.push(`    rule: ${val(`The agent must respect this: ${g.text}`)}`);
    });
  }
  const inCode = r.guardrails.filter((g) => !fromPrompt.includes(g));
  for (const g of inCode) lines.push(`# guardrail in code: ${g.text} (${g.file}:${g.line})`);

  if (endpoint) {
    lines.push("endpoint:                      # needed for test runs — check the address and that it follows the panel's contract");
    lines.push("  type: http");
    lines.push(`  url: ${endpoint.url}   # ${endpoint.method} ${endpoint.route} in ${endpoint.file}:${endpoint.line}`);
  } else {
    lines.push("# endpoint: no HTTP route found — test runs need one (see the spec, §7), or use type openai_compatible");
  }
  return { yaml: lines.join("\n") + "\n", prompt: prompt?.text ?? null, promptFile };
}
