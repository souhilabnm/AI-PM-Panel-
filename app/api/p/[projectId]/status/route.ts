/** The learner's path and the project's counts (spec §19), read by Claude Code's guide skill. */
import { NextResponse } from "next/server";
import { getProject } from "@/projects/registry";
import { projectStatus } from "@/learn/path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ error: "Unknown project" }, { status: 404 });
  return NextResponse.json(projectStatus(projectId));
}
