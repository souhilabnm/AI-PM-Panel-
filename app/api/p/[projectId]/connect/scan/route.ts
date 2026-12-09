/**
 * Connect your agent (spec §18): POST a folder path (field "folder") or a zip (field "file").
 * Returns what the scan found and a draft agent.yaml. Nothing is saved; the PM saves from the Connect page.
 */
import { NextResponse } from "next/server";
import { getProject } from "@/projects/registry";
import { listFolder, listZip } from "@/connect/source";
import { scan } from "@/connect/scan";
import { draftProfile } from "@/connect/draft";
import { refuseCrossSite } from "@/lib/local-only";

export const runtime = "nodejs";
const MAX_ZIP = 100 * 1024 * 1024;

export async function POST(req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ ok: false, error: "Unknown project" }, { status: 404 });
  const form = await req.formData();
  const folder = String(form.get("folder") ?? "").trim().replace(/^["']|["']$/g, "");
  const file = form.get("file");
  try {
    let listing;
    if (file instanceof File && file.size) {
      if (file.size > MAX_ZIP) return NextResponse.json({ ok: false, error: "The zip is over 100 MB. Leave out data, media and dependencies, or give the folder path instead." }, { status: 413 });
      listing = listZip(Buffer.from(await file.arrayBuffer()), file.name);
    } else if (folder) {
      listing = listFolder(folder);
    } else {
      return NextResponse.json({ ok: false, error: "Give the folder of your agent's code, or a zip of it." }, { status: 400 });
    }
    const result = scan(listing);
    return NextResponse.json({ ok: true, kind: file instanceof File && file.size ? "zip" : "folder", scan: result, draft: draftProfile(result) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "The scan failed" }, { status: 422 });
  }
}
