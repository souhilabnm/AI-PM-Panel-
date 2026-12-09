/** Entry point for every way traces come in: pick the format, read the profile's mapping, store, report. Server only. */
import { eq } from "drizzle-orm";
import { projectDb } from "@/db/project-db";
import { settings } from "@/db/project-schema";
import { activeProfile } from "@/profile/store";
import { parseChatCsv, parseChatJsonl } from "./chatlog";
import { isOtlp, parseOtlpRequests, parseOtlpText } from "./otlp";
import { isMessagesJson, parseMessagesJson } from "./messages";
import { storeImport, type ImportMeta, type ImportReport } from "./store";
import type { MappingOptions, ParseResult } from "./types";

export type Format = "otlp" | "chat-jsonl" | "chat-csv" | "messages-json";
export const FORMAT_LABEL: Record<Format, string> = {
  otlp: "OpenTelemetry / OpenInference (OTLP JSON)",
  "chat-jsonl": "Chat log (JSONL)",
  "chat-csv": "Chat log (CSV)",
  "messages-json": "Conversation JSON (messages list)",
};

export class ImportError extends Error {}

/** Detects the format from the file name and the first record. */
export function detectFormat(fileName: string, text: string): Format {
  const name = fileName.toLowerCase();
  if (name.endsWith(".csv")) return "chat-csv";
  const trimmed = text.trim();
  if (!trimmed) throw new ImportError("The file is empty.");
  let first: unknown;
  let wholeFile = false; // the whole file is one JSON value (not JSONL)
  try {
    first = JSON.parse(trimmed);
    wholeFile = true;
  } catch {
    const line = trimmed.split(/\r?\n/).find((l) => l.trim());
    try { first = JSON.parse(line!); } catch { throw new ImportError("Not JSON, JSONL or CSV. Supported: OTLP JSON, chat log JSONL, chat log CSV."); }
  }
  if (isOtlp(first)) return "otlp";
  if (isMessagesJson(first)) return "messages-json";
  const obj = (Array.isArray(first) ? first[0] : first) as Record<string, unknown> | undefined;
  if (obj && typeof obj === "object" && "context" in obj && "span_kind" in obj)
    throw new ImportError("This looks like a Phoenix span export. Phoenix exports are not supported yet — export the traces as OTLP JSON instead.");
  // One JSON value over several lines is not a chat log (JSONL wants one row per line): say what was looked for,
  // instead of failing every line.
  if (wholeFile && trimmed.split(/\r?\n/).filter((l) => l.trim()).length > 1)
    throw new ImportError(
      "This JSON file has no conversation the panel can read. It looks for a messages list (each message with a role and content) " +
      "at the top level, under state, conversation, chat or session, or as a request / response pair. Other shapes: convert to a chat log (JSONL or CSV).",
    );
  return "chat-jsonl";
}

function storedRoles(projectId: string): Record<string, string> {
  return (projectDb(projectId).select().from(settings).where(eq(settings.key, "role_mapping")).get()?.value as Record<string, string> | undefined) ?? {};
}

export function mappingFor(projectId: string): MappingOptions {
  const p = activeProfile(projectId)?.profile;
  return {
    conversationIdKey: p?.trace_mapping?.conversation_id,
    roleBySpanName: p?.trace_mapping?.role_by_span_name,
    // Roles the PM accepted on the Setup page, then the profile's own (the profile wins).
    roleByModel: { ...storedRoles(projectId), ...Object.fromEntries((p?.models ?? []).map((m) => [m.id, m.role])) },
  };
}

function parse(format: Format, text: string, mapping: MappingOptions, fileName: string, fileTime: Date): ParseResult {
  if (format === "otlp") return parseOtlpText(text, mapping);
  if (format === "messages-json") {
    try { return parseMessagesJson(text, fileName, fileTime); }
    catch { throw new ImportError("Not a JSON file with a messages list. Check the format, or choose Detect automatically."); }
  }
  if (format === "chat-csv") return parseChatCsv(text);
  const trimmed = text.trim();
  // A JSON array of chat rows is read like JSONL.
  if (trimmed.startsWith("[")) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) return parseChatJsonl(arr.map((r) => JSON.stringify(r)).join("\n"));
    } catch { /* fall through to JSONL errors */ }
  }
  return parseChatJsonl(text);
}

/** `fileTime` dates conversations that carry no time of their own (the file's modified date when known). */
export function importText(projectId: string, fileName: string, text: string, format?: Format, fileTime = new Date()): { importId: string; report: ImportReport } {
  const f = format ?? detectFormat(fileName, text);
  const mapping = mappingFor(projectId);
  // Recorded even when nothing could be read, so the PM sees the errors in the import history.
  return storeImport(projectId, parse(f, text, mapping, fileName, fileTime), { way: "file", format: f, fileName });
}

/** Live receiver: one OTLP/JSON export request from a bot's exporter. */
export function importLiveOtlp(projectId: string, body: unknown): { importId: string; report: ImportReport } {
  if (!isOtlp(body)) throw new ImportError("Expected an OTLP/JSON ExportTraceServiceRequest with resourceSpans.");
  const parsed = parseOtlpRequests(Array.isArray(body) ? body : [body as object], mappingFor(projectId));
  const meta: ImportMeta = { way: "live", format: "otlp", fileName: null };
  return storeImport(projectId, parsed, meta);
}
