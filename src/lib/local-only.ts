/**
 * The panel listens on localhost; a web page in the PM's browser could still send it requests. Routes that read
 * local folders or write files refuse requests sent by another site (a browser always sends Origin then).
 * Tools on the PM's own machine (Claude Code, curl) send no Origin and are allowed.
 */
import { NextResponse } from "next/server";

export function refuseCrossSite(req: Request): NextResponse | null {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  try {
    const o = new URL(origin);
    const host = req.headers.get("host") ?? "";
    if (o.host === host || ["localhost", "127.0.0.1", "[::1]"].includes(o.hostname) && host.split(":")[1] === o.port) return null;
  } catch { /* fall through */ }
  return NextResponse.json({ ok: false, error: "Refused: this request came from another website." }, { status: 403 });
}
