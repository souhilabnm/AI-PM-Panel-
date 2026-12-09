# Installing the PM Panel desktop app

The desktop app is the same panel in its own window: no Node.js, Git or terminal needed.
The installers are **not signed yet**, so Windows and macOS warn you the first time. This page explains the warnings.

## Get the installer

Ask the person who shares the panel with you, or, if you can see the repository: **Actions → Desktop installers → the run for the latest version tag → Artifacts**. The installers are built from the `desktop` branch.

| System | File |
|---|---|
| Windows 10 / 11 (64-bit) | `PM-Panel-<version>-win-x64.exe` |
| Mac with Apple silicon (M1 and later) | `PM-Panel-<version>-mac-arm64.dmg` |
| Mac with Intel | `PM-Panel-<version>-mac-x64.dmg` |

## Windows

1. Open the `.exe`.
2. **"Windows protected your PC"** (SmartScreen) appears because the installer is unsigned: click **More info**, then **Run anyway**.
3. Choose where to install (only for you; no administrator rights needed) and finish.
4. Open **PM Panel** from the Start menu or the desktop shortcut.

To remove it: **Settings → Apps → PM Panel → Uninstall**. Your projects are kept (see "Your data" below).

## Mac

1. Open the `.dmg` and drag **PM Panel** into **Applications**.
2. The first time, **right-click** (or Control-click) PM Panel in Applications and choose **Open**, then **Open** again.
   If macOS only offers to move it to the Bin: open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to PM Panel.
3. If macOS says the app **"is damaged and can't be opened"**, that is the download quarantine on an unsigned app, not real damage. Run this once in Terminal, then open it again:
   ```bash
   xattr -cr "/Applications/PM Panel.app"
   ```

## Using it

- The panel starts in its own window. Everything stays on your computer: the panel listens only on `127.0.0.1`.
- **Keys** for the judge and the simulated customer: **File → Edit keys…** opens a text file. Add lines like `ANTHROPIC_API_KEY=…` (only the providers you use), save, then **File → Restart panel**. Keys are never put in an exported project.
- **Live traces** (OpenTelemetry): the Import page shows the exact address. It uses port 3100 when it is free, otherwise another port: check the Import page after a restart.
- **Moving from a clone:** in the clone, Settings → Export this project; in the app, projects page → Import a project.

## Your data

| | Windows | Mac |
|---|---|---|
| Projects | `%APPDATA%\PM Panel\data` | `~/Library/Application Support/PM Panel/data` |
| Keys | `%APPDATA%\PM Panel\keys.env` | `~/Library/Application Support/PM Panel/keys.env` |
| Log | `%APPDATA%\PM Panel\logs\server.log` | `~/Library/Application Support/PM Panel/logs/server.log` |

**File → Open data folder** and **File → Open the log** open them. Uninstalling the app keeps this folder; delete it yourself to remove everything.

## Updating

Install the new version over the old one. Your projects and keys stay. There is no automatic update yet.

## If it doesn't start

The app shows an error with **Restart panel** and **Open the log**. Send the log (`server.log`) to whoever shares the panel with you; it holds no keys.
