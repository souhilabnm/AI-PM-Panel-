import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A build next to a running dev server needs its own folder (NEXT_DIST_DIR=.next-build), or the two clash.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["better-sqlite3"],
  // The desktop app (npm run desktop:build) runs a self-contained server; see scripts/desktop-prepare.mjs.
  ...(process.env.PM_PANEL_STANDALONE === "1" ? { output: "standalone" as const, outputFileTracingRoot: path.resolve(__dirname) } : {}),
};

export default nextConfig;
