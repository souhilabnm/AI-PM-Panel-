import { NextResponse } from "next/server";
import { importProject } from "@/projects/portable";

export const runtime = "nodejs";

/** POST a .pmpanel file (form field "file"): it becomes a new project on this machine. */
export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ ok: false, error: "Choose a .pmpanel file" }, { status: 400 });
  try {
    const { project, manifest } = importProject(Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ ok: true, id: project.id, name: project.name, withText: manifest.withText, counts: manifest.counts });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Import failed" }, { status: 422 });
  }
}
