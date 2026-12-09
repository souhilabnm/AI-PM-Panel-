import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A build next to a running dev server needs its own folder (NEXT_DIST_DIR=.next-build), or the two clash.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
