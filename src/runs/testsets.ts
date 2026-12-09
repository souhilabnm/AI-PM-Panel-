/**
 * Test sets (spec §9): uploaded as CSV, one row per user message; rows with the same case_id form one
 * scripted conversation, in file order. Columns (case-insensitive):
 *   case_id, message                                  required
 *   language, scenario, expected_outcome, persona, notes   optional, read from the case's first row
 * A case with messages is scripted. A case with no message and a persona or scenario is for the simulated
 * customer, who writes the messages.
 * Uploading a set with an existing name replaces it.
 */
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { projectDb, projectRaw } from "@/db/project-db";
import { testCases } from "@/db/project-schema";
import { parseCsv } from "@/ingest/csv";

export type TestCase = typeof testCases.$inferSelect;
export type ParsedSet = { cases: Omit<TestCase, "id" | "setName" | "uploadedAt">[]; errors: { line: number; message: string }[] };

const COLS: Record<string, string> = {
  case_id: "case_id", case: "case_id", id: "case_id",
  message: "message", user_message: "message", content: "message", text: "message",
  language: "language", lang: "language",
  scenario: "scenario", expected_outcome: "expected_outcome", outcome: "expected_outcome",
  persona: "persona", notes: "notes", note: "notes",
};

export function parseTestSet(text: string): ParsedSet {
  const table = parseCsv(text.replace(/^﻿/, ""));
  const errors: ParsedSet["errors"] = [];
  if (table.length < 2) return { cases: [], errors: [{ line: 1, message: "The file needs a header row and at least one case" }] };
  const header = table[0].cells.map((h) => COLS[h.trim().toLowerCase()] ?? null);
  if (!header.includes("case_id")) return { cases: [], errors: [{ line: 1, message: "Missing the case_id column" }] };
  if (!header.includes("message") && !header.includes("persona")) return { cases: [], errors: [{ line: 1, message: "Add a message column (scripted cases) or a persona column (simulated customer)" }] };
  const byCase = new Map<string, ParsedSet["cases"][number]>();
  for (const r of table.slice(1)) {
    const f: Record<string, string> = {};
    header.forEach((h, i) => { if (h) f[h] = (r.cells[i] ?? "").trim(); });
    if (!Object.values(f).some(Boolean)) continue;
    if (!f.case_id) { errors.push({ line: r.line, message: "Skipped: no case_id" }); continue; }
    let c = byCase.get(f.case_id);
    if (!c) {
      c = { caseId: f.case_id, messages: [], language: f.language || null, scenario: f.scenario || null, expectedOutcome: f.expected_outcome || null, persona: f.persona || null, notes: f.notes || null };
      byCase.set(f.case_id, c);
    }
    if (f.message) c.messages.push(f.message);
  }
  for (const c of byCase.values()) if (!c.messages.length && !c.persona) errors.push({ line: 0, message: `Case ${c.caseId}: no message and no persona, skipped` });
  return { cases: [...byCase.values()].filter((c) => c.messages.length || c.persona), errors };
}

export function saveTestSet(projectId: string, name: string, text: string): { cases: number; errors: ParsedSet["errors"] } {
  const setName = name.trim().replace(/\.(csv|txt)$/i, "");
  if (!setName) throw new Error("Name the test set");
  const parsed = parseTestSet(text);
  if (!parsed.cases.length) throw new Error(parsed.errors[0]?.message ?? "No cases found");
  const db = projectDb(projectId);
  const at = new Date().toISOString();
  db.transaction((tx) => {
    tx.delete(testCases).where(eq(testCases.setName, setName)).run();
    for (const c of parsed.cases) tx.insert(testCases).values({ id: `tc_${crypto.randomBytes(6).toString("hex")}`, setName, uploadedAt: at, ...c }).run();
  });
  return { cases: parsed.cases.length, errors: parsed.errors };
}

export function testSets(projectId: string): { name: string; cases: number; scripted: number; personas: number; languages: string[]; uploadedAt: string }[] {
  const all = projectDb(projectId).select().from(testCases).all();
  const by = new Map<string, TestCase[]>();
  for (const c of all) by.set(c.setName, [...(by.get(c.setName) ?? []), c]);
  return [...by.entries()].map(([name, cs]) => ({
    name, cases: cs.length, scripted: cs.filter((c) => c.messages.length).length, personas: cs.filter((c) => !c.messages.length).length,
    languages: [...new Set(cs.map((c) => c.language).filter((l): l is string => !!l))].sort(), uploadedAt: cs[0].uploadedAt,
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The set's cases in file order. */
export function casesOf(projectId: string, setName: string): TestCase[] {
  const order = new Map((projectRaw(projectId).prepare("SELECT id FROM test_cases WHERE set_name = ? ORDER BY rowid").all(setName) as { id: string }[]).map((r, i) => [r.id, i]));
  return projectDb(projectId).select().from(testCases).where(eq(testCases.setName, setName)).all().sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

export function deleteTestSet(projectId: string, setName: string) {
  projectDb(projectId).delete(testCases).where(eq(testCases.setName, setName)).run();
}
