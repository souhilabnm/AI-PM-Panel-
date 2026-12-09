/**
 * Where an agent's code comes from (spec §18): a local folder or a zip, read in memory. Both apply the same
 * never-read rules before a single byte of a file is opened. Server only.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export type Entry = { path: string; size: number; read: () => Buffer };
export type Skipped = { path: string; reason: SkipReason };
export type SkipReason = "secret" | "database" | "dependencies or build output" | "binary or media" | "too large" | "too many files";

export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_FILES = 4000;

const SKIP_DIRS = new Set([
  "node_modules", ".git", ".hg", ".svn", ".next", ".nuxt", "dist", "build", "out", "coverage", "target", "vendor",
  "venv", ".venv", "env", "__pycache__", ".mypy_cache", ".pytest_cache", ".tox", ".idea", ".vscode", ".turbo", ".cache",
  "site-packages", "bower_components", ".gradle", "Pods", ".terraform",
]);
/** Build folders with a suffix: .next-prod, .next-3001, dist-desktop… */
const SKIP_DIR_PATTERN = /^(\.next|\.nuxt|\.svelte-kit|\.output|\.vercel|\.netlify|dist)[-_.].+$/i;
const isSkipDir = (d: string) => SKIP_DIRS.has(d) || SKIP_DIR_PATTERN.test(d);
/** Files a bundler writes next to code: file traces, source maps, build manifests. */
const BUILD_FILE = /\.(nft\.json|map|tsbuildinfo)$|^(build-manifest|app-build-manifest|react-loadable-manifest|middleware-manifest|routes-manifest|prerender-manifest)\.json$/i;
const SECRET_FILE = /^\.env(\..*)?$|^\.?(secrets?|credentials?)(\..*)?$|\.(pem|key|p12|pfx|crt|cer|der|keystore|jks|kdbx|gpg|asc|ovpn)$|^id_(rsa|dsa|ecdsa|ed25519)|^\.(npmrc|pypirc|netrc|htpasswd|git-credentials)$|service[-_]?account.*\.json$/i;
/** Data files named like a secret (tokens.json, passwords.txt). Code files with such names are read, then redacted. */
const SECRET_WORD = /(secret|password|passwd|token|apikey|api[-_]key|private[-_]?key|credential)/i;
const CODE_FILE = /\.(py|js|mjs|cjs|ts|tsx|jsx|go|java|kt|rb|php|cs|rs|swift|dart|scala|ex|exs)$/i;
const DATABASE_FILE = /\.(db|sqlite|sqlite3|db3|db-wal|db-shm|db-journal|sql|dump|bak|parquet|feather|arrow|mdb|accdb|frm|ibd|ldb|rdb|realm|h5|hdf5|pkl|pickle|npy|npz)$/i;
const BINARY_FILE = /\.(png|jpe?g|gif|webp|bmp|ico|svg|tiff?|psd|ai|mp[34]|mov|avi|mkv|wav|flac|ogg|m4a|webm|pdf|docx?|xlsx?|pptx?|zip|tar|gz|tgz|bz2|7z|rar|xz|exe|dll|so|dylib|bin|o|a|class|jar|war|whl|egg|pyc|wasm|woff2?|ttf|otf|eot|onnx|pt|pth|safetensors|gguf|ckpt|lock)$/i;
const LOCK_FILE = /^(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Pipfile\.lock|composer\.lock|Gemfile\.lock|Cargo\.lock|go\.sum|bun\.lockb)$/i;

/** Why a path must not be read, or null when it may be. Checked on every folder and file name in the path. */
export function skipReason(relPath: string, size: number): SkipReason | null {
  const parts = relPath.split(/[\\/]/).filter(Boolean);
  const name = parts[parts.length - 1] ?? "";
  if (parts.slice(0, -1).some(isSkipDir) || BUILD_FILE.test(name)) return "dependencies or build output";
  if (SECRET_FILE.test(name)) return "secret";
  if (SECRET_WORD.test(name) && !CODE_FILE.test(name) && !/\.md$/i.test(name)) return "secret";
  if (DATABASE_FILE.test(name)) return "database";
  if (LOCK_FILE.test(name) || BINARY_FILE.test(name)) return "binary or media";
  if (size > MAX_FILE_BYTES) return "too large";
  return null;
}

export type Listing = { root: string; entries: Entry[]; skipped: Skipped[] };

/** Walks a folder. Skipped folders are not entered at all. */
export function listFolder(root: string): Listing {
  const abs = path.resolve(root);
  const stat = fs.statSync(abs, { throwIfNoEntry: false });
  if (!stat?.isDirectory()) throw new Error("This folder does not exist or is not a folder.");
  const entries: Entry[] = [];
  const skipped: Skipped[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 12) return;
    let items: fs.Dirent[];
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const it of items.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, it.name);
      const rel = path.relative(abs, full).split(path.sep).join("/");
      if (it.isSymbolicLink()) continue;
      if (it.isDirectory()) {
        if (isSkipDir(it.name)) { skipped.push({ path: rel + "/", reason: "dependencies or build output" }); continue; }
        walk(full, depth + 1);
        continue;
      }
      if (!it.isFile()) continue;
      const size = fs.statSync(full).size;
      const reason = skipReason(rel, size);
      if (reason) { skipped.push({ path: rel, reason }); continue; }
      if (entries.length >= MAX_FILES) { skipped.push({ path: rel, reason: "too many files" }); continue; }
      entries.push({ path: rel, size, read: () => fs.readFileSync(full) });
    }
  };
  walk(abs, 0);
  return { root: abs, entries, skipped };
}

/** Reads a zip's central directory and inflates only the entries that may be read. Nothing is written to disk. */
export function listZip(buf: Buffer, name = "upload.zip"): Listing {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("This is not a zip file.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries: Entry[] = [];
  const skipped: Skipped[] = [];
  // A zip of one folder ("my-agent/...") is shown without that first folder.
  const names: { rel: string; method: number; csize: number; usize: number; local: number }[] = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("The zip file is damaged.");
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const rel = buf.subarray(p + 46, p + 46 + nlen).toString("utf8").replace(/\\/g, "/");
    p += 46 + nlen + xlen + clen;
    if (rel.endsWith("/") || rel.startsWith("__MACOSX/") || rel.includes("../")) continue;
    names.push({ rel, method, csize, usize, local });
  }
  const tops = new Set(names.map((n) => n.rel.split("/")[0]));
  const strip = tops.size === 1 && names.every((n) => n.rel.includes("/")) ? [...tops][0] + "/" : "";
  for (const n of names) {
    const rel = n.rel.slice(strip.length);
    const reason = skipReason(rel, n.usize);
    if (reason) { skipped.push({ path: rel, reason }); continue; }
    if (entries.length >= MAX_FILES) { skipped.push({ path: rel, reason: "too many files" }); continue; }
    if (n.method !== 0 && n.method !== 8) { skipped.push({ path: rel, reason: "binary or media" }); continue; }
    entries.push({
      path: rel, size: n.usize,
      read: () => {
        const l = n.local;
        const start = l + 30 + buf.readUInt16LE(l + 26) + buf.readUInt16LE(l + 28);
        const data = buf.subarray(start, start + n.csize);
        return n.method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data);
      },
    });
  }
  return { root: name, entries, skipped };
}
