/** Imports one trace file the scan listed, from the scanned folder. JSON body: { folder, file }. */
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getProject } from "@/projects/registry";
import { importText, ImportError } from "@/ingest";
import { skipReason } from "@/connect/source";
import { refuseCrossSite } from "@/lib/local-only";

export const runtime = "nodejs";
const MAX_BYTES = 50 * 1024 * 1024;

export async function POST(req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ ok: false, error: "Unknown project" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const root = path.resolve(String(body.folder ?? ""));
  const rel = String(body.file ?? "");
  const full = path.resolve(root, rel);
  if (!rel || !full.startsWith(root + path.sep) || !/\.(jsonl|ndjson|json|csv)$/i.test(rel))
    return NextResponse.json({ ok: false, error: "Not a trace file from the scanned folder." }, { status: 400 });
  const stat = fs.statSync(full, { throwIfNoEntry: false });
  if (!stat?.isFile()) return NextResponse.json({ ok: false, error: "The file is gone." }, { status: 404 });
  const reason = skipReason(rel, Math.min(stat.size, 1));
  if (reason && reason !== "too large") return NextResponse.json({ ok: false, error: `Not imported: ${reason}.` }, { status: 400 });
  if (stat.size > MAX_BYTES) return NextResponse.json({ ok: false, error: "The file is over 50 MB. Split it and import the parts on the Import page." }, { status: 413 });
  try {
    const { report } = importText(projectId, path.basename(full), fs.readFileSync(full, "utf8"), undefined, stat.mtime);
    return NextResponse.json({ ok: true, report });
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ ok: false, error: e.message }, { status: 422 });
    return NextResponse.json({ ok: false, error: "The import failed." }, { status: 500 });
  }
}
