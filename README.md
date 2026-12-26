<div align="center">

# Codex Borealis

**A ceramic-matte 4×2 studio theme, WebGL2 living aurora orb, interactive 3D sculptures, and live quota dock for OpenAI Codex Desktop.**

[![Version](https://img.shields.io/badge/version-0.7.0--beta.2-c25e28?style=flat-square)](./package.json)
[![License: GPL-3.0-only](https://img.shields.io/badge/license-GPL--3.0--only-2b76a8?style=flat-square)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-16775f?style=flat-square)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-7552ac?style=flat-square)](./package.json)
[![Platform](https://img.shields.io/badge/platform-Windows-3159f4?style=flat-square)](#quick-start)

**English** · [简体中文](./README.zh-CN.md)

<br />

<img src="./docs/media/hero-demo.webp" alt="Codex Borealis interactive preview with sample data, 3D velvet orb, ceramic props, circular ViewTransition theme switches, 4x2 light/dark studios, and 7-day heatmap" width="920" />

</div>

> **Windows public beta** · [**Download `v0.7.0-beta.2` (.zip)**](https://github.com/TsunamiFisher/codex-borealis/releases/tag/v0.7.0-beta.2) · [Quick start](#quick-start) · [Release notes](./CHANGELOG.md)
>
> Upgrading from beta.1? Run `Stop-Borealis.cmd` in the old folder before extracting the new version to a separate folder.

---

## Highlights

- **4 × 2 Seasonal Ceramic Studios (8 Looks)** — *Terracotta*, *Lilac Mint*, *Porcelain*, and *Deep Night*, each supporting independent **Light** and **Dark** polarities with smooth circular `ViewTransition` theme wipes.
- **Living 3D Velvet Orb & Pure-Fluid Lite Mode** — Gaze-tracking WebGL2 velvet aurora orb with 4 customizable skins, plus one-click switching to the ultra-lightweight **Pure-Fluid Lite** orb mode.
- **5 Interactive 3D Ceramic Sculptures** — Includes the 4 upstream Borealis ceramic props (*Prism Star*, *Brace Sculpture*, *Torus Pair*, *⌘ Keycap*) plus a seamless single-piece procedural **ChatGPT Ceramic Blossom** (`gpt_blossom`). Click to flick-spin, drag in 360° zero-gravity, or reset all positions in one click.
- **Live Codex Quotas & Heatmaps** — The local Codex app-server supplies quota and token figures. Explore session activity by time of day over **7 days**, by day over **30 days**, or across **26 weeks**. The account total stays fixed when you change the date range.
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

### Requirements
- **Windows 10 / 11** with **OpenAI Codex Desktop** installed
- **Node.js 22+** (zero external npm dependencies required)

### One-Click Launch (Recommended)
1. Download [`Codex-Borealis-0.7.0-beta.2-Windows.zip`](https://github.com/TsunamiFisher/codex-borealis/releases/tag/v0.7.0-beta.2) and extract the entire folder. Keep `bin/`, `src/` and `vendor/` next to both scripts. You can also use a checkout of this repository.
2. **If Codex Desktop is already open in normal mode**, quit it completely first (including the system tray icon) so it can launch with a local loopback debugging port.
3. Double-click **`Start-Borealis.cmd`** to launch Codex Desktop and attach Borealis automatically.
4. To stop the daemon and immediately restore native Codex (or Codex Prism), double-click **`Stop-Borealis.cmd`**.

> If you already launch Codex via **Codex Prism**, simply run `Start-Borealis.cmd` — Borealis detects and reuses the existing local CDP port automatically.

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

| Symptom | What to try |
|---|---|
| The launcher cannot find Node.js | Run `node -v` in a new terminal. For a custom installation, set `CODEX_BOREALIS_NODE` to the full path of `node.exe`. |
| Codex is open without a debugging port | Save your work, exit Codex from the tray and launch it with `Start-Borealis.cmd`. |
| The theme is missing | Press `Alt + Shift + B` if paused. Run `node bin/codex-borealis.mjs status` in the extracted folder to check attachment. Keep the output private. |

## Privacy & Security

- Local session counts use filenames only. Quota and tokens come from the local Codex app-server. The account total is independent of the selected date range.
- The plugin runs inside Codex and checks draft content in memory for the send button. Only run trusted builds. Do not forward or share the loopback debugging port. Fully quit Codex to end a debugging session started by the launcher.
- The app icon is read locally at runtime, with a fallback graphic. No OpenAI executable is bundled.
- Run Stop-Borealis.cmd before removing the installation directory. Preferences, logs and state are stored in ~/.codex-borealis/. The UI also caches preferences in local storage. Redact personal details when reporting issues.

---

## License, Credits & Disclaimer

Codex Borealis is released under the **GNU General Public License v3.0 (`GPL-3.0-only`)**. See [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE) for full details.

- **Upstream Borealis Theme (`v0.2.3`)**: Ported from [RMvdesi/prism-borealis-console](https://github.com/RMvdesi/prism-borealis-console) (`GPL-3.0-only`). Includes vendored WebGL2 orb, fluid stage, 3D props engines, ceramic audio synthesizer, home stage modules, and base styles under `vendor/borealis/`, plus ported ambient stage, action orb, and celebrate FX adapted to Codex Desktop.
- **Typography**: *Google Sans Flex* (`SIL Open Font License 1.1`).
- **Surface Micro-Pile PBR Maps**: *ambientCG / Poly Haven* (`CC0 1.0 Universal`).
- **Standalone Windows CDP & App-Server Patterns**: Inspired by `codex-quota-capsule` (`MIT License`).

> **Disclaimer**: This is an unofficial, community-maintained open-source project and is **not** affiliated with, endorsed by, or connected to OpenAI, RMvdesi, or Google LLC.
