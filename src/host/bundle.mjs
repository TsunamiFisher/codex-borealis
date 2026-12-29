// GPL-3.0-only • Self-contained bundle compiler for Codex Borealis.
// Loads vendored GPL-3.0/OFL-1.1/CC0 Borealis v0.2.3 assets locally (zero Antigravity dependency).
import fs from 'node:fs';
import { buildMonetPalette, sampleWallpaperColors } from '../ui/wall-color.mjs';
import { buildUsageWindow, statsCaption, forecastHint } from '../ui/usage.mjs';
import { featuredCatalog } from './featured.mjs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { APP_VERSION, BINDING_NAME, RUNTIME_GLOBAL_KEY, UPSTREAM_BOREALIS_VERSION } from './config.mjs';

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), '..', '..');
const VENDOR_DIR = path.join(REPO_ROOT, 'vendor', 'borealis');
const UI_DIR = path.join(REPO_ROOT, 'src', 'ui');

const VENDOR_ENGINES = [
  'engines/borealis-fluid-stage.bundle.js',
  'engines/borealis-orb-v7.bundle.js',
  'engines/borealis-props-3d.bundle.js',
];

const VENDOR_MODULES = [
  'modules/borealis-icon-kit.js',
  'modules/borealis-ceramic-audio.js',
  'modules/borealis-home-popovers.js',
  'modules/borealis-home-theater.js',
  'modules/borealis-home-living.js',
  'modules/borealis-home-orb-lite.js',
  'modules/borealis-home-stage.js',
];

const VENDOR_STYLES = [
  'styles/borealis-styles-tokens.css',
  'styles/borealis-styles-islands.css',
  'styles/borealis-styles-home.css',
  'styles/borealis-styles-living.css',
  'styles/borealis-styles-motion.css',
];

const VENDOR_ASSETS = [
  'google-sans-flex-latin-full-normal.woff2',
  'velvet_micro_pile_2k.webp',
  'velvet_micro_normal_2k.webp',
];

// Clean original fallback mark (used if local Codex Desktop PNG icon cannot be read).
const FALLBACK_MARK_SVG =
  'data:image/svg+xml;base64,' +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M9.2 9.2 12 6.8l2.8 2.4v5.6L12 17.2l-2.8-2.4Z"/></svg>',
    'utf8'
  ).toString('base64');

let cachedCodexIcon = null;

// Reads the locally installed Codex icon at runtime without redistributing any OpenAI asset.
export function resolveLocalCodexIcon() {
  if (cachedCodexIcon) return cachedCodexIcon;
  if (process.platform === 'win32') {
    try {
      const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const dir = execFileSync(
        ps,
        ['-NoProfile', '-NonInteractive', '-Command', '(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],
        { encoding: 'utf8', timeout: 5000, windowsHide: true }
      ).trim();
      if (dir && path.isAbsolute(dir)) {
        const pngPath = path.join(dir, 'assets', 'Square44x44Logo.targetsize-96_altform-unplated.png');
        if (fs.existsSync(pngPath)) {
          cachedCodexIcon = 'data:image/png;base64,' + fs.readFileSync(pngPath).toString('base64');
          return cachedCodexIcon;
        }
      }
    } catch {}
  }
  cachedCodexIcon = FALLBACK_MARK_SVG;
  return cachedCodexIcon;
}

function readVendor(relPath) {
  return fs.readFileSync(path.join(VENDOR_DIR, relPath));
}

function readUi(name) {
  return fs.readFileSync(path.join(UI_DIR, name), 'utf8');
}

export function buildInjectedScript({ initialPrefs = null, initialStats = null, test = false } = {}) {
  const textures = Object.fromEntries(
    VENDOR_ASSETS.map((name) => [
      name,
      `data:${name.endsWith('.woff2') ? 'font/woff2' : 'image/webp'};base64,${readVendor(`assets/${name}`).toString('base64')}`,
    ])
  );
  textures.codex = test ? FALLBACK_MARK_SVG : resolveLocalCodexIcon();

  const stageCss = [
    ...VENDOR_STYLES.map((s) => readVendor(s).toString('utf8')),
    readUi('stage.css'),
    readUi('settings.css'),
  ].join('\n');

  const vendorCode = [...VENDOR_ENGINES, ...VENDOR_MODULES]
    .map((m) => readVendor(m).toString('utf8'))
    .join('\n;\n');

  const meta = {
    appVersion: APP_VERSION,
    ownerPid: process.pid,
    upstreamVersion: UPSTREAM_BOREALIS_VERSION,
    featured: featuredCatalog(),
    globalKey: RUNTIME_GLOBAL_KEY,
    bindingName: BINDING_NAME,
    nativeUpdates: process.platform === 'win32' && fs.existsSync(path.join(REPO_ROOT,'Borealis.exe')),
    test: Boolean(test),
  };

  const expr = [
    '(() => {',
    `const META = ${JSON.stringify(meta)};`,
    `const INITIAL_PREFS = ${JSON.stringify(initialPrefs)};`,
    `const INITIAL_STATS = ${JSON.stringify(initialStats)};`,
    `const textures = ${JSON.stringify(textures)};`,
    `const css = ${JSON.stringify(stageCss)};`,
    `const hostCSS = ${JSON.stringify(readUi('host.css'))};`,
    `const shellCSS = ${JSON.stringify(readUi('shell.css'))};`,
    `const dockCSS = ${JSON.stringify(readUi('dock.css'))};`,
    `const livingCSS = ${JSON.stringify(readUi('living.css'))};`,
    'function load(window,globalThis,self,document,performance,requestAnimationFrame,cancelAnimationFrame,ResizeObserver,CustomEvent,setTimeout,clearTimeout,navigator,Image,HTMLElement,Element,HTMLCanvasElement,localStorage,sessionStorage,location){',
    vendorCode,
    '}',
    buildUsageWindow.toString(),
    statsCaption.toString(),
    forecastHint.toString(),
    readUi('islands.js'),
    sampleWallpaperColors.toString(),
    buildMonetPalette.toString(),
    readUi('wallpaper.js'),
    readUi('settings.js'),
    readUi('living.js'),
    readUi('shell.js'),
    readUi('adapter.js'),
    '})()',
  ].join('\n');

  // Parse-only verification so invalid syntax can never reach a live Codex window.
  new Script(expr);
  return expr;
}
