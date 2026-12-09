/** GET: are the panel's Claude Code skills installed? POST: install or update them in ~/.claude/skills. */
import { NextResponse } from "next/server";
import { installSkills, skillStates, userSkillsDir } from "@/claude/skills";
import { refuseCrossSite } from "@/lib/local-only";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ dir: userSkillsDir(), skills: skillStates() });
}

export async function POST(req: Request) {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  try {
    return NextResponse.json({ ok: true, ...installSkills(), skills: skillStates() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Could not install" }, { status: 500 });
  }
}
