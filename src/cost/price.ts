/**
 * Cost of one model call from the price table (spec §11). USD per 1M tokens.
 * Never estimates: no tokens or no price → null ("unpriced").
 */
import { eq } from "drizzle-orm";
import type { ProjectDb } from "@/db/project-db";
import { prices, spans } from "@/db/project-schema";
import { sameModel } from "@/ingest/types";

export type PriceRow = typeof prices.$inferSelect;
export type CallTokens = { model: string | null; at: string; inputTokens: number | null; outputTokens: number | null; cacheReadTokens?: number | null; cacheWriteTokens?: number | null };

/**
 * A price applies to a call when the model names match exactly, or when the price is written with a provider prefix
 * ("openai/gpt-x") and the trace has the bare name ("gpt-x"). The latest price in force on the call's date wins.
 */
export function priceFor(model: string, at: string, table: PriceRow[]): PriceRow | null {
  const day = at.slice(0, 10);
  let best: PriceRow | null = null;
  for (const p of table) {
    if (!sameModel(p.model, model)) continue;
    if (p.effectiveFrom > day) continue;
    if (!best || p.effectiveFrom > best.effectiveFrom || (p.effectiveFrom === best.effectiveFrom && p.id > best.id)) best = p;
  }
  return best;
}

/** Input tokens include cached ones (as OpenTelemetry / OpenInference report them). */
export function costOf(call: CallTokens, table: PriceRow[]): number | null {
  if (!call.model || call.inputTokens == null || call.outputTokens == null) return null;
  const p = priceFor(call.model, call.at, table);
  if (!p) return null;
  const read = call.cacheReadTokens ?? 0;
  const write = call.cacheWriteTokens ?? 0;
  const fresh = Math.max(0, call.inputTokens - read - write);
  let usd = (fresh * p.input + read * (p.cacheRead ?? p.input) + write * (p.cacheWrite ?? p.input) + call.outputTokens * p.output) / 1e6;
  if (p.longPromptAbove != null && p.longPromptMultiplier != null && call.inputTokens > p.longPromptAbove) usd *= p.longPromptMultiplier;
  return usd;
}

/** Re-computes cost_usd for every model call (after an import or a price change). Returns how many calls are priced. */
export function recomputeCosts(db: ProjectDb): { priced: number; unpriced: number } {
  const table = db.select().from(prices).all();
  const calls = db.select().from(spans).where(eq(spans.type, "llm")).all();
  let priced = 0, unpriced = 0;
  db.transaction((tx) => {
    for (const c of calls) {
      const usd = costOf(c, table);
      if (usd == null) unpriced++; else priced++;
      if (usd !== c.costUsd) tx.update(spans).set({ costUsd: usd }).where(eq(spans.id, c.id)).run();
    }
  });
  return { priced, unpriced };
}
