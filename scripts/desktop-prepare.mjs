/**
 * Builds the server the desktop app runs: a Next.js standalone build, plus what it reads at run time
 * (static files, database migrations, the SQLite module with its ready-made binaries).
 * Output: desktop-build/server/ — electron-builder ships it next to the app (see package.json "build").
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dist = ".next-desktop";
const out = path.join(root, "desktop-build", "server");

fs.rmSync(path.join(root, dist), { recursive: true, force: true });
execSync("npx next build", { cwd: root, stdio: "inherit", env: { ...process.env, NEXT_DIST_DIR: dist, PM_PANEL_STANDALONE: "1", NEXT_TELEMETRY_DISABLED: "1" } });
// next build rewrites tsconfig.json's include list for the custom dist folder; keep the repo's version.
try { execSync("git checkout -- tsconfig.json", { cwd: root, stdio: "ignore" }); } catch {}

fs.rmSync(out, { recursive: true, force: true });
const copy = (from, to) => fs.cpSync(path.join(root, from), path.join(out, to), { recursive: true });
copy(`${dist}/standalone`, ".");
copy(`${dist}/static`, `${dist}/static`);
if (fs.existsSync(path.join(root, "public"))) copy("public", "public");
copy("drizzle", "drizzle");
copy("examples", "examples");
copy("claude", "claude"); // the Claude Code skills the panel installs (src/claude/skills.ts reads claude/skills)
// The tracer misses better-sqlite3's prebuilt binaries (loaded by a computed path): ship the whole package.
fs.rmSync(path.join(out, "node_modules", "better-sqlite3"), { recursive: true, force: true });
copy("node_modules/better-sqlite3", "node_modules/better-sqlite3");
for (const f of [".env", ".env.local"]) fs.rmSync(path.join(out, f), { force: true }); // never ship keys
fs.rmSync(path.join(out, "data"), { recursive: true, force: true });
console.log(`Desktop server ready in ${path.relative(root, out)}`);
