import { getProject } from "@/projects/registry";
import { exportProject } from "@/projects/portable";

export const runtime = "nodejs";

/** GET ?text=0 leaves conversation text out. Downloads one .pmpanel file. */
export async function GET(req: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!getProject(projectId)) return new Response("Unknown project", { status: 404 });
  const withText = new URL(req.url).searchParams.get("text") !== "0";
  const { file, name } = exportProject(projectId, { withText });
  return new Response(new Uint8Array(file), {
    headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${name}"`, "content-length": String(file.length), "cache-control": "no-store" },
  });
}
