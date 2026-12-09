/** Upload a test set as CSV (spec §9): form field "file" (or "csv" text) and optional "name". Same name replaces. */
import { NextResponse } from "next/server";
import { getProject } from "@/projects/registry";
import { saveTestSet, testSets } from "@/runs/testsets";
import { refuseCrossSite } from "@/lib/local-only";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ error: "Unknown project" }, { status: 404 });
  return NextResponse.json({ sets: testSets(projectId) });
}

export async function POST(req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ ok: false, error: "Unknown project" }, { status: 404 });
  const form = await req.formData();
  const file = form.get("file");
  const text = file instanceof File ? await file.text() : String(form.get("csv") ?? "");
  if (!text.trim()) return NextResponse.json({ ok: false, error: "Send the CSV as the form field file (or csv)." }, { status: 400 });
  if (text.length > 5_000_000) return NextResponse.json({ ok: false, error: "The file is over 5 MB" }, { status: 413 });
  const name = String(form.get("name") || (file instanceof File ? file.name : "") || "test-set");
  try {
    return NextResponse.json({ ok: true, ...saveTestSet(projectId, name, text) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Could not save" }, { status: 422 });
  }
}
