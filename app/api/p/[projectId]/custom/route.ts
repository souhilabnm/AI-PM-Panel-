/**
 * Customization files (spec §20), for Claude Code's customize skill and the Settings page.
 *   GET                         files, issues, the database tables and columns, and the rules
 *   PUT {path, content}         validates, then writes; returns issues and writes nothing when there are any
 *   DELETE ?path=pages/x.yaml   removes one file; without path, removes all (restore default)
 */
import { NextResponse } from "next/server";
import { getProject } from "@/projects/registry";
import { dbSchema, listFiles, loadCustom, removeFile, writeFile } from "@/custom/store";
import { MODULES } from "@/modules";
import { refuseCrossSite } from "@/lib/local-only";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ projectId: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ error: "Unknown project" }, { status: 404 });
  return NextResponse.json({
    files: listFiles(projectId),
    issues: loadCustom(projectId).issues,
    pages: ["overview", ...MODULES.filter((m) => m.slug).map((m) => m.slug)],
    schema: dbSchema(projectId),
    rules: "Files: panel.yaml (terms, sidebar.hide, sidebar.rename, note) and pages/<slug>.yaml (title, description, group, widgets: tile|bar|line|table with one read-only SELECT, or text). See claude/skills/pm-panel-customize/SKILL.md.",
  });
}

export async function PUT(req: Request, { params }: Ctx) {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ ok: false, error: "Unknown project" }, { status: 404 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body.path !== "string" || typeof body.content !== "string") return NextResponse.json({ ok: false, error: "Send JSON {path, content}" }, { status: 400 });
  const issues = writeFile(projectId, body.path, body.content);
  return NextResponse.json({ ok: issues.length === 0, issues }, { status: issues.length ? 422 : 200 });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ ok: false, error: "Unknown project" }, { status: 404 });
  const rel = new URL(req.url).searchParams.get("path") ?? undefined;
  try { removeFile(projectId, rel); } catch (e) { return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Could not remove" }, { status: 400 }); }
  return NextResponse.json({ ok: true });
}
