/**
 * Built-in agent scan (spec §18): pattern rules, no model. Finds what the panel needs to know about an agent
 * from its code and says where each finding came from. Every value read is redacted for keys first.
 * Finding nothing is a normal result: the PM pastes the prompt, or asks Claude Code.
 */
import type { Entry, Listing, Skipped } from "./source";
import { sentences } from "@/setup/draft";

export type Where = { file: string; line: number };
export type PromptFinding = Where & { text: string; how: "prompt file" | "system message" | "prompt variable"; score: number };
export type ModelFinding = Where & { id: string };
export type EndpointFinding = Where & { method: string; route: string; url: string | null };
export type Note = Where & { text: string };
export type TraceFile = { file: string; size: number };
export type AgentType = "chatbot" | "grader" | "assistant" | "embedded" | "other";

export type ScanResult = {
  source: string;
  filesRead: number;
  skipped: Skipped[];
  name: string;
  description: string | null;
  agentType: AgentType;
  agentTypeWhy: string;
  providers: Note[];
  models: ModelFinding[];
  prompts: PromptFinding[];
  guardrails: Note[];
  endpoints: EndpointFinding[];
  tracing: Note[];
  traceFiles: TraceFile[];
};

const TEXT_FILE = /\.(py|js|mjs|cjs|ts|tsx|jsx|go|java|kt|rb|php|cs|rs|swift|dart|md|txt|prompt|j2|jinja|jinja2|hbs|mustache|ya?ml|toml|json|ini|cfg|env\.example|xml|html)$/i;
const TRACE_NAME = /(trace|span|log|chat|conversation|session|transcript|run|eval|history|message)/i;
const TRACE_EXT = /\.(jsonl|ndjson|json|csv)$/i;
const PROMPT_FILE = /(prompt|system|instruction|persona|rubric|guideline|policy)/i;
const PROMPT_EXT = /\.(md|txt|prompt|j2|jinja2?|hbs|mustache)$/i;

/** Keys and tokens never leave the scan, even when they sit inside a prompt or a config value. */
export function redact(s: string): string {
  return s
    .replace(/\b(sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,}|gsk_[A-Za-z0-9]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|gh[pousr]_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g, "[redacted key]")
    .replace(/((?:api[_-]?key|secret|password|passwd|token|authorization)["']?\s*[:=]\s*["'])([^"'\s]{8,})(["'])/gi, "$1[redacted]$3");
}

const PROVIDERS: [RegExp, string][] = [
  [/\b(from\s+openai|import\s+openai|require\(["']openai["']\)|from\s+["']openai["']|@ai-sdk\/openai)/, "OpenAI"],
  [/\b(from\s+anthropic|import\s+anthropic|@anthropic-ai\/sdk|@ai-sdk\/anthropic)/, "Anthropic"],
  [/(google\.generativeai|google\.genai|from\s+google\s+import\s+genai|@google\/genai|@google\/generative-ai|vertexai|@ai-sdk\/google)/, "Google"],
  [/(mistralai|@mistralai\/)/, "Mistral"],
  [/(from\s+groq|import\s+groq|groq-sdk)/, "Groq"],
  [/(\bollama\b)/i, "Ollama"],
  [/(\bcohere\b)/, "Cohere"],
  [/(\blitellm\b)/, "LiteLLM (any provider)"],
  [/(langchain|@langchain\/)/, "LangChain"],
  [/(llama_index|llamaindex)/, "LlamaIndex"],
  [/(openrouter\.ai)/, "OpenRouter"],
  [/(bedrock-runtime|BedrockRuntime|boto3\.client\(["']bedrock)/, "AWS Bedrock"],
  [/(azure\.com\/openai|AzureOpenAI)/, "Azure OpenAI"],
];
const TRACING: [RegExp, string][] = [
  [/(openinference|arize|phoenix\.otel|from\s+phoenix)/i, "OpenInference / Phoenix"],
  [/(@opentelemetry\/|opentelemetry\.|from\s+opentelemetry|OTEL_EXPORTER_OTLP)/, "OpenTelemetry"],
  [/(\blangfuse\b)/i, "Langfuse"],
  [/(\blangsmith\b|LANGCHAIN_TRACING)/i, "LangSmith"],
  [/(traceloop|openllmetry)/i, "OpenLLMetry"],
  [/(\blogfire\b)/, "Logfire"],
  [/(\bhelicone\b)/i, "Helicone"],
  [/(\bweave\.init|import\s+weave)/, "W&B Weave"],
  [/(mlflow\.(openai|langchain|tracing|autolog))/, "MLflow"],
];
const CODE_GUARDS: [RegExp, string][] = [
  [/moderations?\.create|\/v1\/moderations|omni-moderation/i, "Calls a moderation API"],
  [/nemoguardrails|guardrails\.Guard|from\s+guardrails|llm_guard|llm-guard|lakera/i, "Uses a guardrails library"],
  [/\b(block|banned|forbidden|deny|bad)_?(list|words|terms|topics)\b/i, "Has a block list"],
  [/\b(pii|redact|anonymi[sz]e|mask_?(email|phone))/i, "Masks personal data"],
  [/max_?tokens\s*[:=]\s*\d+/i, "Caps reply length (max tokens)"],
];

const MODEL_LITERAL = /["'`]((?:gpt-[\w.-]+|o[134](?:-mini|-pro|-preview)?(?:-[\d-]+)?|chatgpt-[\w.-]+|claude-[\w.-]+|gemini-[\w.-]+|llama[\w.:-]*|meta-llama\/[\w.-]+|mistral[\w.:-]*|mixtral[\w.-]*|codestral[\w.-]*|command-r[\w.+-]*|deepseek[\w.:\/-]*|qwen[\w.:-]*|grok-[\w.-]+|phi-?\d[\w.:-]*|gemma[\w.:-]*|text-embedding-[\w-]+|(?:openai|anthropic|google|meta-llama|mistralai|deepseek|qwen)\/[\w.:-]+))["'`]/gi;
const MODEL_KEY = /\b(?:model|model_name|model_id|modelName|modelId|deployment|engine)["']?\s*[:=]\s*["'`]([\w.\/:-]{3,80})["'`]/g;
const NOT_MODEL = /^(gpt-?$|text|json|auto|default|none|null|true|false|chat|completion|model|string|test|user|assistant|system)$/i;

function lineAt(text: string, index: number) {
  let n = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

/** String literal starting at `i` (', ", `, ''' or """), with escapes undone; null when none. */
export function readLiteral(text: string, i: number): string | null {
  while (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r") i++;
  // Python prefixes: f"...", r"""...""" etc.
  if (/[fFrRbBuU]/.test(text[i] ?? "") && /["']/.test(text[i + 1] ?? "")) i++;
  const q3 = text.slice(i, i + 3);
  if (q3 === '"""' || q3 === "'''") {
    const end = text.indexOf(q3, i + 3);
    return end < 0 ? null : text.slice(i + 3, end);
  }
  const q = text[i];
  if (q !== '"' && q !== "'" && q !== "`") return null;
  let out = "";
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === "\\") { const n = text[++j]; out += n === "n" ? "\n" : n === "t" ? "\t" : n; continue; }
    if (c === q) {
      // "a" + "b" and Python's implicit "a" "b" joins.
      const rest = text.slice(j + 1).match(/^\s*\+?\s*(?=["'`])/);
      if (rest && q !== "`") { const more = readLiteral(text, j + 1 + rest[0].length); if (more != null) return out + more; }
      return out;
    }
    if (c === "\n" && q !== "`") return out;
    out += c;
  }
  return null;
}

function promptScore(text: string, how: PromptFinding["how"], name: string) {
  let s = Math.min(text.length / 400, 5);
  if (/\byou are\b|\btu es\b|\bvous êtes\b|أنت/i.test(text)) s += 3;
  if (/\b(never|always|must|do not|don't|should)\b/i.test(text)) s += 1;
  if (how === "system message") s += 2;
  if (/system/i.test(name)) s += 2;
  return Math.round(s * 10) / 10;
}

function guessType(text: string): { type: AgentType; why: string } {
  const t = text.toLowerCase();
  const count = (re: RegExp) => (t.match(re) ?? []).length;
  const grader = count(/\b(grade|grading|rubric|score|marks?|evaluate the (essay|answer|submission)|feedback on (the|their) (essay|answer))\b/g);
  const school = count(/\b(student|teacher|lesson|school|homework|class(room)?|exercise|pupil|curriculum|tutor)\b/g);
  const chat = count(/\b(chat|conversation|customer|support|reply to the user|help the user)\b/g);
  if (grader >= 2 && grader >= chat) return { type: "grader", why: `the prompt talks about grading (${grader} mentions)` };
  if (school >= 2 && school >= chat) return { type: "assistant", why: `the prompt talks about school work (${school} mentions)` };
  if (chat >= 1) return { type: "chatbot", why: "the prompt talks about conversations with users" };
  return { type: "other", why: "nothing in the prompt says what kind of agent it is" };
}

export function scan(listing: Listing): ScanResult {
  const r: ScanResult = {
    source: listing.root, filesRead: 0, skipped: listing.skipped, name: "", description: null, agentType: "other", agentTypeWhy: "",
    providers: [], models: [], prompts: [], guardrails: [], endpoints: [], tracing: [], traceFiles: [],
  };
  const seenModel = new Set<string>(), seenProv = new Set<string>(), seenTrace = new Set<string>(), seenGuard = new Set<string>();
  let port: string | null = null;
  let nextRoute = false; // a Next.js route handler: its server listens on 3000 unless the code says otherwise
  const routes: { method: string; route: string; file: string; line: number }[] = [];

  for (const e of listing.entries) {
    const base = e.path.split("/").pop()!;
    if (TRACE_EXT.test(base) && TRACE_NAME.test(e.path) && !/^(package|tsconfig|jsconfig|composer|manifest|app|vercel|firebase|tslint|eslint.*|\.?prettierrc)\.json$/i.test(base)) {
      r.traceFiles.push({ file: e.path, size: e.size });
      continue; // may hold conversations: listed, read only when the PM imports it
    }
    if (!TEXT_FILE.test(base)) continue;
    let text: string;
    try { text = e.read().toString("utf8"); } catch { continue; }
    if (text.includes("\u0000")) continue;
    r.filesRead++;
    text = redact(text);
    readMeta(e, text, r);

    if (PROMPT_EXT.test(base) && (PROMPT_FILE.test(e.path)) && text.trim().length >= 40)
      r.prompts.push({ file: e.path, line: 1, text: text.trim(), how: "prompt file", score: promptScore(text, "prompt file", e.path) + 2 });

    if (/\.(md|txt)$/i.test(base)) continue; // docs: prompts only, no code patterns

    // System messages: role "system" next to a content literal, Anthropic's system=, agents' instructions=.
    for (const m of text.matchAll(/["']?role["']?\s*[:=]\s*["']system["']\s*,\s*["']?content["']?\s*[:=]\s*/g)) {
      const lit = readLiteral(text, m.index! + m[0].length);
      if (lit && lit.trim().length >= 30) r.prompts.push({ file: e.path, line: lineAt(text, m.index!), text: lit.trim(), how: "system message", score: promptScore(lit, "system message", e.path) });
    }
    for (const m of text.matchAll(/\b(system|instructions|system_prompt|systemPrompt|system_message|systemMessage)\s*[:=]\s*/g)) {
      const lit = readLiteral(text, m.index! + m[0].length);
      if (lit && lit.trim().length >= 60) r.prompts.push({ file: e.path, line: lineAt(text, m.index!), text: lit.trim(), how: "system message", score: promptScore(lit, "system message", e.path) });
    }
    // Variables named like a prompt: SYSTEM_PROMPT = """...""", const gradingPrompt = `...`.
    for (const m of text.matchAll(/\b(?:const|let|var|final|static)?\s*([A-Za-z_][\w]*(?:prompt|PROMPT|Prompt|instruction|INSTRUCTION|Instruction|persona|PERSONA|rubric|RUBRIC)[\w]*)\s*(?::\s*[\w<>[\]]+\s*)?=\s*/g)) {
      const lit = readLiteral(text, m.index! + m[0].length);
      if (lit && lit.trim().length >= 80) r.prompts.push({ file: e.path, line: lineAt(text, m.index!), text: lit.trim(), how: "prompt variable", score: promptScore(lit, "prompt variable", m[1]) });
    }

    for (const re of [MODEL_LITERAL, MODEL_KEY]) {
      for (const m of text.matchAll(re)) {
        const id = m[1];
        if (NOT_MODEL.test(id) || /\s/.test(id) || /^\d/.test(id) || /\.(js|ts|py|json|md|ya?ml)$/i.test(id) || seenModel.has(id.toLowerCase())) continue;
        if (re === MODEL_KEY && !/[-\/.:\d]/.test(id)) continue;
        seenModel.add(id.toLowerCase());
        r.models.push({ id, file: e.path, line: lineAt(text, m.index!) });
      }
    }
    for (const [re, label] of PROVIDERS) {
      const m = text.match(re);
      if (m && !seenProv.has(label)) { seenProv.add(label); r.providers.push({ text: label, file: e.path, line: lineAt(text, m.index!) }); }
    }
    for (const [re, label] of TRACING) {
      const m = text.match(re);
      if (m && !seenTrace.has(label)) { seenTrace.add(label); r.tracing.push({ text: label, file: e.path, line: lineAt(text, m.index!) }); }
    }
    for (const [re, label] of CODE_GUARDS) {
      const m = text.match(re);
      if (m && !seenGuard.has(label)) { seenGuard.add(label); r.guardrails.push({ text: label, file: e.path, line: lineAt(text, m.index!) }); }
    }

    // Routes: Express / Fastify / Hono, Flask / FastAPI, Next.js route handlers, plain node:http.
    for (const m of text.matchAll(/\b(?:app|router|server|fastify|api|route|r)\.(post|get|put|all)\(\s*["'`]([^"'`]+)["'`]/gi))
      routes.push({ method: m[1].toUpperCase(), route: m[2], file: e.path, line: lineAt(text, m.index!) });
    for (const m of text.matchAll(/@(?:app|router|bp|api|blueprint)\.(post|get|put|route)\(\s*["']([^"']+)["']([^)]*)\)/gi))
      routes.push({ method: m[1].toLowerCase() === "route" ? (/POST/i.test(m[3]) ? "POST" : "GET") : m[1].toUpperCase(), route: m[2], file: e.path, line: lineAt(text, m.index!) });
    // Next.js: a route.ts anywhere under app/. Route groups "(name)" and slots "@name" are not part of the address;
    // dynamic segments "[id]" become ":id".
    const next = e.path.match(/(?:^|\/)(?:src\/)?app\/(.*)\/route\.(?:ts|js|mjs)$/) ?? e.path.match(/(?:^|\/)pages\/(api\/.*)\.(?:ts|js)$/);
    if (next && /export\s+(async\s+)?function\s+POST|export\s+(const|async function)\s+POST|req\.method\s*===?\s*["']POST/.test(text)) {
      const route = next[1].split("/").filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith("@"))
        .map((s) => s.replace(/^\[+\.{0,3}([^\]]+)\]+$/, ":$1")).join("/").replace(/(^|\/)index$/, "");
      routes.push({ method: "POST", route: "/" + route, file: e.path, line: lineAt(text, Math.max(0, text.search(/export\s+(?:async\s+function|const)\s+POST/))) });
      nextRoute = true;
    }
    for (const m of text.matchAll(/req\.url\s*(?:===?|\.startsWith\()\s*\(?\s*["'`](\/[^"'`]*)["'`]/g))
      routes.push({ method: /req\.method\s*!==?\s*["']POST["']|req\.method\s*===?\s*["']POST["']/.test(text) ? "POST" : "GET", route: m[1], file: e.path, line: lineAt(text, m.index!) });
    const p = text.match(/\b(?:PORT|port)\b[^\n]{0,40}?(\d{4,5})\b/) ?? text.match(/\.listen\(\s*(\d{4,5})/) ?? text.match(/--port[= ](\d{4,5})/);
    if (p && !port) port = p[1];
  }

  // Endpoints: POST routes first, chat-like paths first; the URL is a guess the PM confirms.
  const seenRoute = new Set<string>();
  const chatty = (s: string) => (/(chat|message|ask|agent|grade|answer|complet|query|invoke|run|predict)/i.test(s) ? 1 : 0);
  for (const x of routes.sort((a, b) => (b.method === "POST" ? 1 : 0) - (a.method === "POST" ? 1 : 0) || chatty(b.route) - chatty(a.route) || (a.route.includes(":") ? 1 : 0) - (b.route.includes(":") ? 1 : 0))) {
    const key = x.method + " " + x.route;
    if (seenRoute.has(key) || /[*:{<]/.test(x.route) && !chatty(x.route)) continue;
    seenRoute.add(key);
    r.endpoints.push({ ...x, url: x.method === "POST" ? `http://localhost:${port ?? (nextRoute ? "3000" : "8000")}${x.route.startsWith("/") ? x.route : "/" + x.route}` : null });
  }

  // Same prompt found twice (file + code that loads it): keep the best-scored copy.
  const byText = new Map<string, PromptFinding>();
  for (const p of r.prompts) {
    const k = p.text.slice(0, 200);
    const cur = byText.get(k);
    if (!cur || p.score > cur.score) byText.set(k, p);
  }
  r.prompts = [...byText.values()].sort((a, b) => b.score - a.score).slice(0, 8);

  // Guardrails stated in the best prompt ("never…", "do not…"), next to the ones found in code.
  const best = r.prompts[0]?.text ?? "";
  const FORBID = /\b(never|do not|don't|must not|mustn't|should not|shouldn't|avoid|refuse|not allowed|forbidden)\b|\bne\b.{0,40}\b(jamais|pas)\b|ممنوع|لا\s/iu;
  for (const s of sentences(best)) if (FORBID.test(s)) r.guardrails.push({ text: s, file: r.prompts[0].file, line: r.prompts[0].line });

  const t = guessType(best);
  r.agentType = t.type; r.agentTypeWhy = t.why;
  if (!r.name) r.name = listing.root.split(/[\\/]/).filter(Boolean).pop()?.replace(/\.zip$/i, "") ?? "My agent";
  return r;
}

/** Name and description from package.json / pyproject.toml / README, whichever comes first. */
function readMeta(e: Entry, text: string, r: ScanResult) {
  const depth = e.path.split("/").length;
  if (depth > 2) return;
  if (/(^|\/)package\.json$/.test(e.path)) {
    try { const j = JSON.parse(text); if (!r.name && j.name) r.name = String(j.name); if (!r.description && j.description) r.description = String(j.description); } catch { /* not JSON */ }
  } else if (/(^|\/)pyproject\.toml$/.test(e.path)) {
    const n = text.match(/^name\s*=\s*["']([^"']+)/m), d = text.match(/^description\s*=\s*["']([^"']+)/m);
    if (!r.name && n) r.name = n[1];
    if (!r.description && d) r.description = d[1];
  } else if (/(^|\/)readme\.md$/i.test(e.path) && !r.description) {
    const para = text.split(/\n\s*\n/).map((s) => s.trim()).find((s) => s && !s.startsWith("#") && !s.startsWith("!") && !s.startsWith("[") && !s.startsWith("<") && s.length > 20);
    if (para) {
      const flat = para.replace(/\s+/g, " ").replace(/\*\*|__|`/g, "");
      const first = flat.match(/^.{20,200}?[.!?](?=\s|$)/)?.[0];
      r.description = first ?? flat.slice(0, 200);
    }
  }
}
