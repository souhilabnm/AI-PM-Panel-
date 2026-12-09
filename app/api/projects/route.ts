/** The projects on this machine, for Claude Code's skills to find the right one. */
import { NextResponse } from "next/server";
import { listProjects } from "@/projects/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ projects: listProjects().map((p) => ({ id: p.id, name: p.name, description: p.description })) });
}
