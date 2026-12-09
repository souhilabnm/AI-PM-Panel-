import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getProject } from "@/projects/registry";
import { describeReport, importHistory } from "@/profile/history";

export const runtime = "nodejs";

/** Version history import (src/profile/history.ts): a JSON file as "file" in a form, or a JSON body. */
export async function POST(req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ error: "Unknown project" }, { status: 404 });
  let raw: unknown;
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const file = (await req.formData()).get("file");
      if (!(file instanceof File) || !file.size) return NextResponse.json({ ok: false, issues: [{ path: "", message: "Choose a history .json file" }] }, { status: 400 });
      raw = JSON.parse(await file.text());
    } else raw = await req.json();
  } catch {
    return NextResponse.json({ ok: false, issues: [{ path: "", message: "The file is not valid JSON" }] }, { status: 400 });
  }
  const result = importHistory(projectId, raw);
  if (!result.ok) return NextResponse.json(result, { status: 422 });
  revalidatePath(`/p/${projectId}`, "layout");
  return NextResponse.json({ ...result, message: describeReport(result.report) });
}
