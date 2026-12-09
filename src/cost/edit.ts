/**
 * Prices the PM sets by hand on the Cost page (origin "pm"), for models bot.yaml does not price.
 * Each change re-computes cost for every model call and is logged (spec §11).
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { projectDb } from "@/db/project-db";
import { prices, settings } from "@/db/project-schema";
import { recomputeCosts } from "./price";

const rate = z.coerce.number().min(0, "Rates cannot be negative").max(100_000, "That rate looks too high (USD per 1M tokens)");
const optRate = z.preprocess((v) => (v === "" || v == null ? undefined : v), rate.optional());

export const PriceInput = z.object({
  model: z.string().trim().min(1, "Name the model").max(200),
  input: rate,
  output: rate,
  cacheRead: optRate,
  cacheWrite: optRate,
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2025-01-31"),
});
export type PriceInput = z.input<typeof PriceInput>;

export type PriceLogEntry = { at: string; action: "set" | "removed"; model: string; input?: number; output?: number; effectiveFrom: string; priced: number; unpriced: number };

export function setPrice(projectId: string, raw: PriceInput): PriceLogEntry {
  const p = PriceInput.parse(raw);
  const db = projectDb(projectId);
  const now = new Date().toISOString();
  db.insert(prices).values({ model: p.model, input: p.input, output: p.output, cacheRead: p.cacheRead ?? null, cacheWrite: p.cacheWrite ?? null, effectiveFrom: p.effectiveFrom, origin: "pm", createdAt: now }).run();
  const r = recomputeCosts(db);
  return log(projectId, { at: now, action: "set", model: p.model, input: p.input, output: p.output, effectiveFrom: p.effectiveFrom, ...r });
}

/** Only prices added by hand can be removed here; profile prices change by uploading a new bot.yaml. */
export function removePrice(projectId: string, id: number): PriceLogEntry {
  const db = projectDb(projectId);
  const row = db.select().from(prices).where(eq(prices.id, id)).get();
  if (!row) throw new Error("That price no longer exists");
  if (row.origin !== "pm") throw new Error("This price comes from bot.yaml: change it there and upload the profile again");
  db.delete(prices).where(eq(prices.id, id)).run();
  const r = recomputeCosts(db);
  return log(projectId, { at: new Date().toISOString(), action: "removed", model: row.model, effectiveFrom: row.effectiveFrom, ...r });
}

export function priceLog(projectId: string): PriceLogEntry[] {
  const row = projectDb(projectId).select().from(settings).where(eq(settings.key, "price_log")).get();
  return (row?.value as PriceLogEntry[] | undefined) ?? [];
}

function log(projectId: string, e: PriceLogEntry): PriceLogEntry {
  const next = [e, ...priceLog(projectId)].slice(0, 200);
  projectDb(projectId).insert(settings).values({ key: "price_log", value: next }).onConflictDoUpdate({ target: settings.key, set: { value: next } }).run();
  return e;
}
