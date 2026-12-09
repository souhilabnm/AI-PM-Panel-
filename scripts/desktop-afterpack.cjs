/**
 * electron-builder afterPack hook. electron-builder never copies node_modules folders inside
 * extraResources, so the server's own modules (Next.js, React, SQLite) are copied here.
 */
const fs = require("node:fs");
const path = require("node:path");

exports.default = async function afterPack(context) {
  const { appOutDir, electronPlatformName, packager } = context;
  const resources = electronPlatformName === "darwin"
    ? path.join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Resources")
    : path.join(appOutDir, "resources");
  const from = path.join(__dirname, "..", "desktop-build", "server", "node_modules");
  const to = path.join(resources, "server", "node_modules");
  if (!fs.existsSync(from)) throw new Error("desktop-build/server is missing: run npm run desktop:prepare first");
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, dereference: true });
  console.log(`  • copied server node_modules  to=${path.relative(process.cwd(), to)}`);
};
