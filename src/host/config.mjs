// GPL-3.0-only • Codex Borealis configuration & persistent local preferences.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const APP_VERSION = '0.7.0-beta.2';
export const UPSTREAM_BOREALIS_VERSION = '0.2.3';
export const RUNTIME_GLOBAL_KEY = '__codexBorealisRuntime';
export const BINDING_NAME = '__codexBorealisHostCall';

export const PRESETS = Object.freeze(['terracotta', 'lilac_mint', 'porcelain', 'deep_night']);
export const POLARITIES = Object.freeze(['auto', 'light', 'dark']);
export const ORB_MODES = Object.freeze(['velvet3d', 'static']);
export const SKINS = Object.freeze(['classic', 'lilac', 'porcelain', 'amber']);
export const WALLS = Object.freeze(['flow', 'dots', 'grid', 'plain']);
export const FPS_MODES = Object.freeze(['30', '60', 'full']);

export const DEFAULT_PREFS = Object.freeze({
  preset: 'terracotta',
  polarity: 'auto',
  orbMode: 'velvet3d',
  skin: null,
  paused: false,
  clock: true,
  greet: true,
  subtitle: true,
  props: true,
  orb: true,
  bar: true,
  swatches: true,
  width: 692,
  wall: 'flow',
  strength: 65,
  zoom: 100,
  fps: 'full',
  idlePause: false,
  sound: true,
  bubble: true,
  raised: true,
  mark: true,
  ambientFx: true,
  actionOrb: true,
  celebrate: true,
  hourChime: true,
});

export function getRuntimePaths() {
  const dir = process.env.CODEX_BOREALIS_DATA_DIR
    ? path.resolve(process.env.CODEX_BOREALIS_DATA_DIR)
    : path.join(os.homedir(), '.codex-borealis');
  fs.mkdirSync(dir, { recursive: true });
  return {
    dir,
    pidFile: path.join(dir, 'daemon.pid'),
    stateFile: path.join(dir, 'state.json'),
    prefsFile: path.join(dir, 'prefs.json'),
    cdpFile: path.join(dir, 'cdp.json'),
    logFile: path.join(dir, 'daemon.log'),
  };
}

export function getExternalCdpPaths() {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  return {
    ccvCdp: path.join(home, '.codex-context-viewer', 'cdp.json'),
    prismState: path.join(home, '.codex-prism', 'state.json'),
    codexDevToolsPorts: [
      path.join(appData, 'Codex', 'DevToolsActivePort'),
      path.join(appData, 'ChatGPT', 'DevToolsActivePort'),
      path.join(home, '.codex', 'DevToolsActivePort'),
    ],
  };
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizePrefs(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const d = DEFAULT_PREFS;
  return {
    preset: PRESETS.includes(src.preset) ? src.preset : d.preset,
    polarity: POLARITIES.includes(src.polarity) ? src.polarity : d.polarity,
    orbMode: ORB_MODES.includes(src.orbMode) ? src.orbMode : d.orbMode,
    skin: src.skin === null || src.skin === undefined ? null : (typeof src.skin === 'string' && src.skin.length <= 32 ? src.skin : d.skin),
    paused: typeof src.paused === 'boolean' ? src.paused : d.paused,
    clock: typeof src.clock === 'boolean' ? src.clock : d.clock,
    greet: typeof src.greet === 'boolean' ? src.greet : d.greet,
    subtitle: typeof src.subtitle === 'boolean' ? src.subtitle : d.subtitle,
    props: typeof src.props === 'boolean' ? src.props : d.props,
    orb: typeof src.orb === 'boolean' ? src.orb : d.orb,
    bar: typeof src.bar === 'boolean' ? src.bar : d.bar,
    swatches: typeof src.swatches === 'boolean' ? src.swatches : d.swatches,
    width: clampInt(src.width, 480, 960, d.width),
    wall: WALLS.includes(src.wall) ? src.wall : d.wall,
    strength: clampInt(src.strength, 10, 100, d.strength),
    zoom: clampInt(src.zoom, 60, 140, d.zoom),
    fps: FPS_MODES.includes(String(src.fps)) ? String(src.fps) : d.fps,
    idlePause: typeof src.idlePause === 'boolean' ? src.idlePause : d.idlePause,
    sound: typeof src.sound === 'boolean' ? src.sound : d.sound,
    bubble: typeof src.bubble === 'boolean' ? src.bubble : d.bubble,
    raised: typeof src.raised === 'boolean' ? src.raised : d.raised,
    mark: typeof src.mark === 'boolean' ? src.mark : d.mark,
    ambientFx: typeof src.ambientFx === 'boolean' ? src.ambientFx : d.ambientFx,
    actionOrb: typeof src.actionOrb === 'boolean' ? src.actionOrb : d.actionOrb,
    celebrate: typeof src.celebrate === 'boolean' ? src.celebrate : d.celebrate,
    hourChime: typeof src.hourChime === 'boolean' ? src.hourChime : d.hourChime,
  };
}

export function loadPrefs() {
  const { prefsFile } = getRuntimePaths();
  try {
    const parsed = JSON.parse(fs.readFileSync(prefsFile, 'utf8'));
    return normalizePrefs(parsed);
  } catch {
    return normalizePrefs({});
  }
}

export function savePrefs(patch) {
  const { prefsFile } = getRuntimePaths();
  const merged = normalizePrefs({ ...loadPrefs(), ...(patch || {}) });
  const tmp = `${prefsFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(merged, null, 2), 'utf8');
  fs.renameSync(tmp, prefsFile);
  return merged;
}
