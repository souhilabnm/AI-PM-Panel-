import { NextResponse } from "next/server";
import { getProject } from "@/projects/registry";
import { saveProfile } from "@/profile/store";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ error: "Unknown project" }, { status: 404 });
  const form = await req.formData();
  const profile = form.get("profile");
  const yaml = profile instanceof File ? await profile.text() : String(form.get("yaml") ?? "");
  if (!yaml.trim()) return NextResponse.json({ ok: false, issues: [{ path: "", line: null, message: "Choose a bot.yaml file or paste its content" }] }, { status: 400 });
  const prompt = form.get("prompt");
  const promptFile = prompt instanceof File && prompt.size > 0 ? { name: prompt.name, text: await prompt.text() } : undefined;
  const result = saveProfile(projectId, yaml, promptFile);
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
