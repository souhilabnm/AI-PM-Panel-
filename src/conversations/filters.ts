import type { ConversationFilters } from "./queries";

export type Search = Record<string, string | undefined>;

/** Reads list filters from the URL. */
export function filtersFrom(sp: Search): ConversationFilters {
  const status = sp.status === "unreviewed" || sp.status === "pass" || sp.status === "fail" ? sp.status : undefined;
  return { q: sp.q || undefined, outcome: sp.outcome || undefined, language: sp.language || undefined, status, tag: sp.tag || undefined, page: Number(sp.page) || 1 };
}
