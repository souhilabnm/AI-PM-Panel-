/**
 * Live receiver (spec §6.2): point a bot's OTLP/HTTP exporter at
 *   http://localhost:3100/api/p/<projectId>/otlp/v1/traces
 * with JSON encoding. Protobuf is not supported yet.
 */
import { NextResponse } from "next/server";
import { getProject } from "@/projects/registry";
import { importLiveOtlp, ImportError } from "@/ingest";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!getProject(projectId)) return NextResponse.json({ error: "Unknown project" }, { status: 404 });
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("protobuf")) {
    return NextResponse.json({ error: "Protobuf is not supported yet: set your exporter to OTLP/HTTP JSON (application/json)." }, { status: 415 });
  }
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Body is not JSON" }, { status: 400 }); }
  try {
    const { report } = importLiveOtlp(projectId, body);
    // OTLP success response; partialSuccess lists spans that could not be read.
    return NextResponse.json(report.errorCount ? { partialSuccess: { rejectedSpans: report.errorCount, errorMessage: report.errors[0]?.message } } : {});
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error(e);
    return NextResponse.json({ error: "Could not store the spans" }, { status: 500 });
  }
}
