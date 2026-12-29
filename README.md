<div align="center">

# Codex Borealis

**A ceramic-matte 4×2 studio theme, WebGL2 living aurora orb, interactive 3D sculptures, and live quota dock for OpenAI Codex Desktop.**

[![Version](https://img.shields.io/badge/version-1.0.0-c25e28?style=flat-square)](./package.json)
[![License: GPL-3.0-only](https://img.shields.io/badge/license-GPL--3.0--only-2b76a8?style=flat-square)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-auto%20detect%2022%2B-16775f?style=flat-square)](#quick-start)
[![Dependencies](https://img.shields.io/badge/dependencies-0-7552ac?style=flat-square)](./package.json)
[![Platform](https://img.shields.io/badge/platform-Windows-3159f4?style=flat-square)](#quick-start)

**English** · [简体中文](./README.zh-CN.md)

<br />

<img src="./docs/media/hero-demo.webp" alt="Codex Borealis interactive preview with sample data, 3D velvet orb, ceramic props, circular ViewTransition theme switches, 4x2 light/dark studios, and 7-day heatmap" width="920" />

</div>

> [**Download Windows setup**](https://github.com/TsunamiFisher/codex-borealis/releases/download/v1.0.0/Codex-Borealis-1.0.0-Setup.exe) · [**Portable ZIP**](https://github.com/TsunamiFisher/codex-borealis/releases/download/v1.0.0/Codex-Borealis-1.0.0-Windows.zip) · [Checksums and release notes](https://github.com/TsunamiFisher/codex-borealis/releases/tag/v1.0.0) · [Quick start](#quick-start) · [Changelog](./CHANGELOG.md)
>
> Setup enables launch at sign-in by default. You can uncheck it. Existing managed installations can upgrade in place. Moving from a portable copy? Run `Stop-Borealis.cmd` in its original folder first.

---

## Highlights

- **4 × 2 Seasonal Ceramic Studios (8 Looks)** — *Terracotta*, *Lilac Mint*, *Porcelain*, and *Deep Night*, each supporting independent **Light** and **Dark** polarities with smooth circular `ViewTransition` theme wipes.
- **Living 3D Velvet Orb & Pure-Fluid Lite Mode** — Gaze-tracking WebGL2 velvet aurora orb with 4 customizable skins, plus one-click switching to the ultra-lightweight **Pure-Fluid Lite** orb mode.
- **5 Interactive 3D Ceramic Sculptures** — Includes the 4 upstream Borealis ceramic props (*Prism Star*, *Brace Sculpture*, *Torus Pair*, *⌘ Keycap*) plus a seamless single-piece procedural **ChatGPT Ceramic Blossom** (`gpt_blossom`). Click to flick-spin, drag in 360° zero-gravity, or reset all positions in one click.
- **Plans and quotas** — Both panels display the plan reported by Codex, including Free, Go, Plus and Pro. The quota panel shows the windows, credit balance and available resets supplied by the app-server. Unknown plans have no badge.
- **Activity heatmaps** — Explore session activity by time of day over **7 days**, by day over **30 days**, or across **26 weeks**. The account total stays fixed when you change the date range.
- **Home wallpapers** — Rotate four built-in backgrounds, add your own photos or browse your local Wallpaper Engine library. New profiles start with the flowing background.
- **Living Conversation Canvas & WebGL2 Action Orb** — Cursor-reactive Poisson dot capsules, 2-layer pastel bottom fluid waves that surge while Codex is generating, a WebGL2 mini aurora send/stop/steer orb (0 fps when idle), subtle completion confetti, real synthesized ceramic click audio, and optional hourly chimes.
- **Full-Window & `dot` Adaptation** — Cohesive matte ceramic styling across the sidebar, threads, code blocks, settings drawer, and Codex's embedded `dot` messaging view.
- **Zero-Dependency Standalone & Codex Prism Coexistence** — Runs completely standalone with zero npm packages. If you also use Codex Prism, Borealis automatically pauses Prism's background animations while active and requests a restore when you toggle Borealis off (`Alt + Shift + B` or the titlebar switch).
- **Selectable Frame-Rate & Eco Controls** — Choose **Full High-Refresh (Uncapped)**, **60 fps Smooth**, or **30 fps Eco**, with an optional 18-second idle sleep timer.

---

## Gallery

The animation and home previews use the Borealis theme in a test window with a simulated composer. Quotas, token totals and session data are fictional.

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="./docs/media/preview-home-light.webp" alt="Warm Terracotta Light Home & 7-Day Activity Pulse Heatmap" />
      <br />
      <sub><b>Warm Terracotta (Light)</b> · 5 Ceramic Sculptures &amp; 7-Day Circadian Heatmap</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="./docs/media/preview-home-dark.webp" alt="Deep Night Studio & 7-Tab Settings Drawer" />
      <br />
      <sub><b>Deep Night (Dark)</b> · 7-Tab Settings Drawer</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="./docs/media/preview-thread-dock.webp" alt="Conversation View with Ambient Canvas, WebGL2 Mini Aurora Orb, and Quick Dock" width="840" />
      <br />
      <sub><b>Conversation View</b> · Ambient Fluid Canvas, WebGL2 Mini Aurora Send Orb &amp; Quick Dock</sub>
    </td>
  </tr>
</table>

---

## Quick Start

**Windows 10 / 11** with Codex Desktop. The graphical tools use .NET Framework 4.8. Borealis checks for the Codex runtime and then system installations. A compatible Node.js 22+ with WebSocket support is required. If detected, you can skip installing Node.js. No Prism or npm packages are needed. If no runtime is found, install [Node.js](https://nodejs.org/).

The installer and launcher are unsigned. Windows may show an unknown publisher warning. Download from this repository and compare the following PowerShell output with the matching `.sha256` file on the release page. Do not run a file if the values differ.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Codex-Borealis-1.0.0-Setup.exe
```

### Recommended installation
1. Open [Releases](https://github.com/TsunamiFisher/codex-borealis/releases) and download `Codex-Borealis-1.0.0-Setup.exe`. Compare its SHA-256 checksum against the matching `.sha256` file before opening it.
2. Look for two green indicators and choose a location and shortcuts. Setup installs for the current user. On a new install, **Start Codex and Borealis at sign-in** is checked by default. Uncheck it for manual launch. Upgrades preserve your choice. Reopen the installer to change options or uninstall. Changing shortcuts or sign-in options with the same version keeps your session running.
3. If you opened Codex normally, save your work and quit it from the tray first. Select **Launch Borealis**. Next time use the **Codex Borealis** shortcut. An existing Prism connection can be reused.

<details>
<summary>Preview Windows setup</summary>

<img src="./docs/media/setup-en.png" width="540" alt="Setup with Codex and Node.js checks and sign-in options" />

</details>

### Portable edition
Extract the entire `Codex-Borealis-1.0.0-Windows.zip`. Open `Borealis.exe` or `Start-Borealis.cmd`. The portable edition creates no shortcuts and does not register a startup item. Source checkouts can use `Start-Borealis.cmd`.

### What's new in v1.0.0
- **Session quota estimates** — Open **通用与关于 → 额度预测** to control local estimates. Borealis uses up to 30 minutes of recent quota readings in memory. After at least five minutes and multiple decreases, the panel can estimate time left or coverage until reset. An amber dot flags estimates of 30 minutes or less before depletion if it precedes the reset. Estimates depend on workload. Stale readings, a reset or a change of account clear the trend.
- **Action orb activity cues** — The send orb shows a petal glow during generation, a rotating arc for recognized tool activity, amber while waiting for confirmation and a brief green ring on completion. Available cues depend on Codex Desktop. Respond to requests in the original Codex controls.
- **Smart idle suspension** — After 18 seconds without input, idle conversations pause and ongoing generation uses a reduced frame rate. Switching away suspends the effects. Windows reduced motion is respected.
- **Sign-in connection reuse** — If Codex is already open at sign-in, Borealis allows about 20 seconds for a compatible connection. If prompted, save your work, quit Codex from the tray and reopen **Codex Borealis**.

### Home wallpapers
- Open the top-right settings menu and choose **壁纸 → 自动轮换**. Switch among four built-in scenes manually or at local clock boundaries every 5 or 15 minutes, hourly, or daily. Replace the album with 1–8 JPG, PNG or WebP images up to 20 MB each. Choose just one for a fixed background.
- **Wallpaper Engine** scans downloaded Steam Workshop (`431960`), custom, and built-in projects read-only across all Steam library folders—even when Wallpaper Engine is not running. Pick any downloaded wallpaper in Settings, rotate through your library, or follow the active desktop wallpaper. MP4/WebM video wallpapers play muted and automatically pause on idle or when hidden; includes aspect-fit controls (cover or uncropped contain with ambient blur fill, top/center/bottom focal alignment) and automatic Monet color harmony across the sidebar and chat (plus optional subtle frosted chat backdrop). Borealis never launches Wallpaper Engine, runs workshop scripts/HTML, or changes your desktop wallpaper.
- **Scene wallpapers** use the local scene background or embedded video by default. Still images omit scene effects. A nearly empty layer can fall back to the project preview. Enable **优先播放 GIF 预览** for lower-resolution animated GIF previews when available. GIFs and videos pause with the stage. Muted hues contribute to the palette and single-color scenes retain their hue.

### Updates and removal
- From home settings go to **通用与关于 → 打开更新助手** or use **Borealis - Updates** in the Start menu. Only clicking **Check for updates** contacts GitHub Releases. Stable builds skip prereleases. The assistant verifies the installer size and GitHub SHA-256 digest. Opening the file and installing the update both require confirmation. Without a digest, use the release page. Portable users can also extract a new ZIP into a separate folder.
- Use `Stop-Borealis.cmd` or **Borealis - Stop** to stop this copy. Reopen the installer to change options or uninstall. Changing shortcuts or sign-in options with the same version keeps your session running. Preferences are retained. Portable users can remove their own extracted folder after stopping.
- Store personal files outside the application directory. Unexpected files, content changes or links interrupt maintenance. Setup stages updates on the same volume and attempts to restore the previous build if startup validation fails.
- New profiles start at 60 fps with an 18-second idle pause and hourly chimes off. Saved preferences take precedence.

### Building from source
Run `pwsh -NoProfile -File ./installer/build.ps1 -Test` on Windows using PowerShell 7 and the .NET Framework 4.8 compiler. Tests require Node.js 22+ on PATH. Outputs are in `dist/`. Optionally run `node tests/ui-smoke.mjs` with a local Edge installation to exercise the UI in a separate blank profile.

### CLI Commands

```bash
# Launch Codex Desktop (or reuse an existing CDP session) & enable Borealis
node bin/codex-borealis.mjs launch

# Attach background daemon to an already-running CDP-enabled Codex window
node bin/codex-borealis.mjs start

# Stop daemon and cleanly restore native Codex / Prism
node bin/codex-borealis.mjs stop

# Restart daemon after updating files
node bin/codex-borealis.mjs restart

# Inspect daemon, active window state, and saved preferences
node bin/codex-borealis.mjs status

# Run built-in unit tests
npm test
```

### Shortcuts & Controls
| Control | Action |
|---|---|
| **`Alt + Shift + B`** | Toggle Borealis on / off at any time (with persistent titlebar re-enable switch when off) |
| **Top-right Toolbar (Home)** | Reset all 3D sculptures & orb · Pause/Resume motion · Toggle off · Open 7-tab Settings |
| **Top-right Icon (Thread)** | Open Quick Dock (4×2 studios, polarity pills, bubble/ambient/orb/audio toggles) |
| **Bottom Ruler Bar (Home)** | Click quotas or Token total to expand live islands · Click swatches for circular theme wipe |

---

## Troubleshooting

Open **`Check-Borealis.cmd`** in the application folder. For installed copies, right-click the shortcut and choose **Open file location**. The local check reports Codex and Node.js availability and the connection state. It does not open chats, show paths or usage, or send a report. For a support request, share only the text in this dialog.

| Symptom | What to try |
|---|---|
| The launcher cannot find Node.js | Run `node -v` in a new terminal. For a custom installation, set `CODEX_BOREALIS_NODE` to the full path of `node.exe`. |
| Codex is open without a debugging port | Save your work, exit Codex from the tray and launch it with `Start-Borealis.cmd`. |
| The theme is missing | Press `Alt + Shift + B` if paused. Run `node bin/codex-borealis.mjs status` in the extracted folder to check attachment. Keep the output private. |

## Privacy & Security

- Resized photo copies stay in the local Codex window storage and can be visible to other accounts using that desktop profile. Clear the copies before uninstalling via **壁纸 → 自动轮换 → 恢复内置**. Originals are untouched. Wallpaper Engine previews stay out of the album. Borealis never uploads images.
- Local session counts use filenames only. Quota and tokens come from the local Codex app-server. The account total is independent of the selected date range.
- The plugin runs inside Codex and checks draft content in memory for the send button. Only run trusted builds. Do not forward or share the loopback debugging port. Fully quit Codex to end a debugging session started by the launcher.
- The app icon is read locally at runtime, with a fallback graphic. No OpenAI executable is bundled.
- Setup records the location in `%LOCALAPPDATA%\CodexBorealis\managed-path.txt`. Preferences, logs and state stay in `~/.codex-borealis/`. The UI caches preferences in local storage. Keep full diagnostics private. Update checks do not submit chats, quota, settings or local paths.

---

## License, Credits & Disclaimer

Codex Borealis is released under the **GNU General Public License v3.0 (`GPL-3.0-only`)**. See [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE) for full details.

- **Upstream Borealis Theme (`v0.2.3`)**: Ported from [RMvdesi/prism-borealis-console](https://github.com/RMvdesi/prism-borealis-console) (`GPL-3.0-only`). Includes vendored WebGL2 orb, fluid stage, 3D props engines, ceramic audio synthesizer, home stage modules, and base styles under `vendor/borealis/`, plus ported ambient stage, action orb, and celebrate FX adapted to Codex Desktop.
- **Typography**: *Google Sans Flex* (`SIL Open Font License 1.1`).
- **Surface Micro-Pile PBR Maps**: *ambientCG / Poly Haven* (`CC0 1.0 Universal`).
- **Standalone Windows CDP & App-Server Patterns**: Inspired by `codex-quota-capsule` (`MIT License`).

> **Disclaimer**: This is an unofficial, community-maintained open-source project and is **not** affiliated with, endorsed by, or connected to OpenAI, RMvdesi, or Google LLC.
