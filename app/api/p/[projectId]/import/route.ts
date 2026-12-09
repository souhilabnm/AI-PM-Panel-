import { NextResponse } from "next/server";
import { getProject } from "@/projects/registry";
import { importText, ImportError, type Format } from "@/ingest";

export const runtime = "nodejs";
const MAX_BYTES = 50 * 1024 * 1024;
const FORMATS: Format[] = ["otlp", "chat-jsonl", "chat-csv", "messages-json"];

export async function POST(req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ error: "Unknown project" }, { status: 404 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file received" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "The file is over 50 MB. Split it and import the parts." }, { status: 413 });
  const chosen = String(form.get("format") ?? "");
  const format = FORMATS.includes(chosen as Format) ? (chosen as Format) : undefined;
  const modified = Number(form.get("lastModified"));
  const fileTime = Number.isFinite(modified) && modified > 0 ? new Date(modified) : new Date();
  try {
    return NextResponse.json(importText(projectId, file.name, await file.text(), format, fileTime));
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: 422 });
    console.error(e);
    return NextResponse.json({ error: "The import failed. Nothing was half-saved; check the file and try again." }, { status: 500 });
  }
}
