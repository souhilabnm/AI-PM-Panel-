/**
 * Provider-neutral model calls (spec §3.4, §12). The panel never picks a provider or a model: the PM chooses
 * both, and the key comes from an environment variable (.env.local), never from the project file.
 * Plain fetch, no SDKs: OpenAI-compatible (OpenAI, OpenRouter, Ollama, vLLM, any /chat/completions server),
 * Anthropic Messages, and Google Gemini.
 */
import { z } from "zod";
import { keysPlace } from "@/lib/paths";

export const PROVIDERS = {
  openai_compatible: { label: "OpenAI-compatible", keyEnv: "OPENAI_API_KEY", needsUrl: true, defaultUrl: "https://api.openai.com/v1" },
  anthropic: { label: "Anthropic", keyEnv: "ANTHROPIC_API_KEY", needsUrl: false, defaultUrl: "https://api.anthropic.com/v1" },
  google: { label: "Google Gemini", keyEnv: "GOOGLE_GENERATIVE_AI_API_KEY", needsUrl: false, defaultUrl: "https://generativelanguage.googleapis.com/v1beta" },
} as const;
export type Provider = keyof typeof PROVIDERS;

export const ModelChoice = z.object({
  provider: z.enum(Object.keys(PROVIDERS) as [Provider, ...Provider[]], "Choose a provider"),
  model: z.string().trim().min(1, "Type the model id from your provider"),
  baseUrl: z.union([z.url("Use a full URL like https://…/v1"), z.literal("")]).optional(),
  keyEnv: z.string().regex(/^[A-Z_][A-Z0-9_]*$/, "The name of an environment variable, e.g. MY_KEY — never the key itself").optional().or(z.literal("")),
});
export type ModelChoice = z.output<typeof ModelChoice>;

export type ChatMessage = { role: "system" | "user"; content: string };
export type CallResult = { text: string; inputTokens: number | null; outputTokens: number | null; latencyMs: number; model: string };
/** What runs a model call: the real fetch in the app, a fake in tests. */
export type Caller = (choice: ModelChoice, messages: ChatMessage[], opts?: { maxTokens?: number; json?: boolean }) => Promise<CallResult>;

export const keyEnvOf = (c: Pick<ModelChoice, "provider" | "keyEnv">) => c.keyEnv || PROVIDERS[c.provider].keyEnv;
export const hasKey = (c: Pick<ModelChoice, "provider" | "keyEnv">) => !!process.env[keyEnvOf(c)];

export class LlmError extends Error {}

export const callModel: Caller = async (choice, messages, opts = {}) => {
  const key = process.env[keyEnvOf(choice)];
  const local = choice.provider === "openai_compatible" && !!choice.baseUrl && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(choice.baseUrl);
  if (!key && !local) throw new LlmError(`No API key: set ${keyEnvOf(choice)} in ${keysPlace()} and restart the panel.`);
  const base = (choice.baseUrl || PROVIDERS[choice.provider].defaultUrl).replace(/\/$/, "");
  const maxTokens = opts.maxTokens ?? 600;
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const user = messages.filter((m) => m.role === "user");
  const started = Date.now();
  let url: string, init: RequestInit;

  if (choice.provider === "anthropic") {
    url = `${base}/messages`;
    init = { method: "POST", headers: { "content-type": "application/json", "x-api-key": key!, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: choice.model, max_tokens: maxTokens, system: system || undefined, messages: user.map((m) => ({ role: "user", content: m.content })) }) };
  } else if (choice.provider === "google") {
    url = `${base}/models/${encodeURIComponent(choice.model)}:generateContent`;
    init = { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key! },
      body: JSON.stringify({ systemInstruction: system ? { parts: [{ text: system }] } : undefined, contents: user.map((m) => ({ role: "user", parts: [{ text: m.content }] })),
        generationConfig: { maxOutputTokens: maxTokens, ...(opts.json ? { responseMimeType: "application/json" } : {}) } }) };
  } else {
    url = `${base}/chat/completions`;
    init = { method: "POST", headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: choice.model, max_tokens: maxTokens, messages, ...(opts.json ? { response_format: { type: "json_object" } } : {}) }) };
  }

  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(90_000) });
  } catch (e) {
    throw new LlmError(`Could not reach ${new URL(url).host}: ${(e as Error).message}`);
  }
  const body = await res.json().catch(() => null) as Record<string, any> | null;
  if (!res.ok) throw new LlmError(`${PROVIDERS[choice.provider].label} answered ${res.status}: ${body?.error?.message ?? body?.message ?? res.statusText}`);
  const latencyMs = Date.now() - started;

  if (choice.provider === "anthropic") {
    return { text: (body?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join(""), inputTokens: body?.usage?.input_tokens ?? null, outputTokens: body?.usage?.output_tokens ?? null, latencyMs, model: body?.model ?? choice.model };
  }
  if (choice.provider === "google") {
    return { text: (body?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join(""), inputTokens: body?.usageMetadata?.promptTokenCount ?? null, outputTokens: body?.usageMetadata?.candidatesTokenCount ?? null, latencyMs, model: choice.model };
  }
  return { text: body?.choices?.[0]?.message?.content ?? "", inputTokens: body?.usage?.prompt_tokens ?? null, outputTokens: body?.usage?.completion_tokens ?? null, latencyMs, model: body?.model ?? choice.model };
};
