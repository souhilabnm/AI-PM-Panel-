/**
 * PM Panel desktop app. Starts the panel's own server (a Next.js standalone build, shipped in
 * resources/server) with Electron's Node, on 127.0.0.1 only, and shows it in a window.
 * Data:  <user data>/data         (projects; same layout as ./data in a clone)
 * Keys:  <user data>/keys.env     (KEY=value lines; read when the panel starts, never exported)
 * Logs:  <user data>/logs/server.log
 */
const { app, BrowserWindow, Menu, dialog, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

app.setName("PM Panel");
// For testing: keep a test run's data apart from the real one.
if (process.env.PM_PANEL_USER_DIR) app.setPath("userData", path.resolve(process.env.PM_PANEL_USER_DIR));
if (!app.requestSingleInstanceLock()) app.quit();

const userDir = app.getPath("userData");
const dataDir = path.join(userDir, "data");
const keysFile = path.join(userDir, "keys.env");
const logFile = path.join(userDir, "logs", "server.log");
const serverDir = app.isPackaged ? path.join(process.resourcesPath, "server") : path.join(__dirname, "..", "desktop-build", "server");

let win = null;
let server = null;
let port = null;
let quitting = false;

const KEYS_TEMPLATE = `# PM Panel keys. One per line: NAME=value. Restart the panel after a change (File → Restart panel).
# They stay on this computer and are never put in an exported project.
# The panel never picks a provider: add only the ones you use.

# OPENAI_API_KEY=
# ANTHROPIC_API_KEY=
# GOOGLE_GENERATIVE_AI_API_KEY=

# Your chatbot's token for test runs, if it needs one (the name in endpoint.auth_env of bot.yaml):
# MY_BOT_TOKEN=
`;

function readKeys() {
  if (!fs.existsSync(keysFile)) {
    fs.mkdirSync(userDir, { recursive: true });
    fs.writeFileSync(keysFile, KEYS_TEMPLATE);
  }
  const keys = {};
  for (const line of fs.readFileSync(keysFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || !m[2]) continue;
    keys[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return keys;
}

/** Something already answers on this port (on Windows a wildcard listener does not stop a 127.0.0.1 bind). */
function answers(p, host) {
  return new Promise((resolve) => {
    const c = net.connect({ port: p, host, timeout: 500 });
    c.once("connect", () => { c.destroy(); resolve(true); });
    c.once("timeout", () => { c.destroy(); resolve(false); });
    c.once("error", () => resolve(false));
  });
}

/** 3100 when free (so the OTLP address stays the same), else any free port. */
async function freePort(preferred) {
  const tryPort = (p) => new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(null));
    s.listen(p, "127.0.0.1", () => { const got = s.address().port; s.close(() => resolve(got)); });
  });
  const taken = (await answers(preferred, "127.0.0.1")) || (await answers(preferred, "::1"));
  return (taken ? null : await tryPort(preferred)) ?? tryPort(0);
}

function waitUntilUp(p, ms) {
  const until = Date.now() + ms;
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get({ host: "127.0.0.1", port: p, path: "/", timeout: 2000 }, (res) => { res.resume(); resolve(); });
      req.on("error", retry);
      req.on("timeout", () => { req.destroy(); retry(); });
    };
    const retry = () => {
      if (!server || server.exitCode !== null) return reject(new Error("The panel's server stopped while starting."));
      if (Date.now() > until) return reject(new Error("The panel's server did not start in time."));
      setTimeout(tick, 300);
    };
    tick();
  });
}

async function startServer() {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  port = await freePort(3100);
  const log = fs.createWriteStream(logFile, { flags: "a" });
  log.write(`\n--- ${new Date().toISOString()} starting on port ${port}\n`);
  server = spawn(process.execPath, [path.join(serverDir, "server.js")], {
    cwd: serverDir,
    env: {
      ...process.env,
      ...readKeys(),
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      PM_PANEL_DATA_DIR: dataDir,
      PM_PANEL_DESKTOP: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  server.stdout.pipe(log);
  server.stderr.pipe(log);
  server.on("exit", (code) => {
    log.write(`--- server exited (${code})\n`);
    if (!quitting && win && !win.isDestroyed() && server && server.exitCode !== null) showError("The panel's server stopped.");
  });
  await waitUntilUp(port, 60000);
}

function stopServer() {
  if (server && server.exitCode === null) server.kill();
  server = null;
}

const loadingPage = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta charset="utf-8"><title>PM Panel</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;font:15px system-ui,sans-serif;color:#323559;background:#fff">
<div style="text-align:center"><div style="width:44px;height:44px;margin:0 auto 14px;border-radius:12px;background:#323559;display:grid;place-items:center">
<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#aad9c8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg></div>Starting PM Panel…</div></body>`)}`;

function showError(message) {
  const r = dialog.showMessageBoxSync(win ?? undefined, {
    type: "error",
    title: "PM Panel",
    message,
    detail: `Details are in the log:\n${logFile}`,
    buttons: ["Restart panel", "Open the log", "Quit"],
    defaultId: 0,
  });
  if (r === 0) restart();
  else if (r === 1) { shell.openPath(logFile); showError(message); }
  else { quitting = true; app.quit(); }
}

async function restart() {
  stopServer();
  if (win && !win.isDestroyed()) await win.loadURL(loadingPage);
  try {
    await startServer();
    if (win && !win.isDestroyed()) await win.loadURL(`http://127.0.0.1:${port}/`);
  } catch (e) {
    showError(e.message);
  }
}

function isPanelUrl(url) {
  try { const u = new URL(url); return u.hostname === "127.0.0.1" && u.port === String(port); } catch { return false; }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 380,
    title: "PM Panel",
    backgroundColor: "#ffffff",
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once("ready-to-show", () => win.show());
  // Links outside the panel open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isPanelUrl(url) && /^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!isPanelUrl(url)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
  win.on("closed", () => { win = null; });
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "Edit keys…", click: () => { readKeys(); shell.openPath(keysFile); } },
        { label: "Open data folder", click: () => shell.openPath(dataDir) },
        { label: "Open the log", click: () => shell.openPath(logFile) },
        { type: "separator" },
        { label: "Restart panel", accelerator: "CmdOrCtrl+Shift+R", click: () => restart() },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { type: "separator" },
        { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: `PM Panel ${app.getVersion()}`, enabled: false },
        { label: `Address: http://127.0.0.1:${port ?? "…"}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on("second-instance", () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.whenReady().then(async () => {
  createWindow();
  buildMenu();
  await win.loadURL(loadingPage);
  try {
    await startServer();
    buildMenu();
    await win.loadURL(`http://127.0.0.1:${port}/`);
  } catch (e) {
    showError(e.message);
  }
});

app.on("activate", () => {
  if (!win && port) { createWindow(); win.loadURL(`http://127.0.0.1:${port}/`); }
});
app.on("window-all-closed", () => { quitting = true; app.quit(); });
app.on("before-quit", () => { quitting = true; });
app.on("will-quit", stopServer);
process.on("exit", stopServer);
