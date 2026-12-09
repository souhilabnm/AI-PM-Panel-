/**
 * Linking the chatbot (spec §7). Needed only for test runs and model comparison; observation works from traces.
 *   http               the bot's own endpoint: POST {session_id, message, metadata} → {reply, trace_id?, ended?}
 *   openai_compatible  the panel calls the bot's model directly with the system prompt from bot.yaml
 *                      (less faithful: no retrieval or tools). The model is the profile's chatbot model, or a
 *                      model under test in a comparison run.
 * The token comes from the environment variable named in bot.yaml (auth_env), never from the profile.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { projectDb } from "@/db/project-db";
import { settings } from "@/db/project-schema";
import { activeProfile, activePrompt } from "@/profile/store";
import type { BotProfile } from "@/profile/schema";
import { keysPlace } from "@/lib/paths";

export type Endpoint = NonNullable<BotProfile["endpoint"]>;
export type Turn = { role: "user" | "bot"; text: string };
export type BotReply = { reply: string; traceId: string | null; ended: boolean; latencyMs: number; inputTokens: number | null; outputTokens: number | null; model: string | null };
/** One message to the bot. `history` is used only by the OpenAI-compatible adapter (the http bot keeps its own session). */
export type BotCaller = (ep: Endpoint, msg: { sessionId: string; message: string; history: Turn[]; model?: string | null; systemPrompt?: string | null }, timeoutMs: number) => Promise<BotReply>;

export const EndpointOptions = z.object({
  timeoutMs: z.coerce.number().int().min(1000, "At least 1 second").max(600_000, "At most 10 minutes"),
  gapMs: z.coerce.number().int().min(0).max(60_000, "At most 60 seconds between messages"),
});
export type EndpointOptions = z.output<typeof EndpointOptions>;
const DEFAULTS: EndpointOptions = { timeoutMs: 60_000, gapMs: 0 };

export function endpointOf(projectId: string): Endpoint | null {
  return activeProfile(projectId)?.profile.endpoint ?? null;
}

/** The model the profile says the chatbot uses (role chatbot), for the OpenAI-compatible adapter. */
export function chatbotModel(projectId: string): string | null {
  const models = activeProfile(projectId)?.profile.models ?? [];
  return (models.find((m) => m.role === "chatbot") ?? models[0])?.id ?? null;
}

export function endpointOptions(projectId: string): EndpointOptions {
  const v = projectDb(projectId).select().from(settings).where(eq(settings.key, "endpoint_options")).get()?.value;
  const p = EndpointOptions.safeParse(v);
  return p.success ? p.data : DEFAULTS;
}

export function saveEndpointOptions(projectId: string, raw: unknown) {
  const value = EndpointOptions.parse(raw);
  projectDb(projectId).insert(settings).values({ key: "endpoint_options", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export class EndpointError extends Error {}

const str = (v: unknown) => (typeof v === "string" ? v : null);

export const callBot: BotCaller = async (ep, msg, timeoutMs) => {
  const token = ep.auth_env ? process.env[ep.auth_env] : undefined;
  if (ep.auth_env && !token) throw new EndpointError(`The bot's token is not set: add ${ep.auth_env} to ${keysPlace()} and restart the panel.`);
  const started = Date.now();
  let url: string, body: unknown;
  if (ep.type === "http") {
    url = ep.url;
    body = { session_id: msg.sessionId, message: msg.message, metadata: msg.model ? { model: msg.model } : {} };
  } else {
    if (!msg.model) throw new EndpointError("No model to call: list the chatbot model in bot.yaml (models, role chatbot).");
    url = `${ep.url.replace(/\/$/, "")}/chat/completions`;
    const messages = [
      ...(msg.systemPrompt ? [{ role: "system", content: msg.systemPrompt }] : []),
      ...msg.history.map((t) => ({ role: t.role === "user" ? "user" : "assistant", content: t.text })),
      { role: "user", content: msg.message },
    ];
    body = { model: msg.model, messages };
  }
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const err = e as Error;
    throw new EndpointError(err.name === "TimeoutError" ? `No answer within ${Math.round(timeoutMs / 1000)} s` : `Could not reach ${safeHost(url)}: ${err.message}`);
  }
  const latencyMs = Date.now() - started;
  const json = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!res.ok) throw new EndpointError(`The bot answered ${res.status}${json?.error ? `: ${typeof json.error === "string" ? json.error : json.error.message ?? ""}` : ""}`);
  if (ep.type === "http") {
    const reply = str(json?.reply);
    if (reply == null) throw new EndpointError("The bot's answer has no \"reply\" text (see the contract in the README)");
    return { reply, traceId: str(json?.trace_id), ended: json?.ended === true, latencyMs, inputTokens: null, outputTokens: null, model: msg.model ?? null };
  }
  const reply = str(json?.choices?.[0]?.message?.content);
  if (reply == null) throw new EndpointError("The model's answer has no message text");
  return { reply, traceId: null, ended: false, latencyMs, inputTokens: json?.usage?.prompt_tokens ?? null, outputTokens: json?.usage?.completion_tokens ?? null, model: str(json?.model) ?? msg.model ?? null };
};

function safeHost(url: string) {
  try { return new URL(url).host; } catch { return url; }
}

/** One short message to check the link; the session id marks it as a health check. */
export async function healthCheck(projectId: string, caller: BotCaller = callBot): Promise<{ ok: true; reply: string; latencyMs: number } | { ok: false; error: string }> {
  const ep = endpointOf(projectId);
  if (!ep) return { ok: false, error: "No endpoint in bot.yaml" };
  try {
    const r = await caller(ep, { sessionId: `pm-panel-health-${Date.now()}`, message: "Hello", history: [], model: ep.type === "openai_compatible" ? chatbotModel(projectId) : null, systemPrompt: activePrompt(projectId)?.text ?? null }, Math.min(endpointOptions(projectId).timeoutMs, 30_000));
    return { ok: true, reply: r.reply, latencyMs: r.latencyMs };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
