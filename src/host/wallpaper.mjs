// SPDX-License-Identifier: GPL-3.0-only
// Opt-in, read-only Wallpaper Engine integration.
// Never launch Wallpaper Engine, run workshop HTML/scripts, or modify the desktop.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';

const run = promisify(execFile);
const maxLegacyImage = 4 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 16 * 1024 * 1024;
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const MAX_VIDEO_BYTES = 8 * 1024 * 1024 * 1024;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_VDF_BYTES = 2 * 1024 * 1024;
const MAX_CONFIG_BYTES = 16 * 1024 * 1024;
const MAX_LIBRARY_ITEMS = 1200;

const PREVIEW_CANDIDATES = ['preview.jpg', 'preview.jpeg', 'preview.png', 'preview.webp', 'preview.gif'];
const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

const local = p => typeof p === 'string' && /^[a-z]:[\\/]/i.test(p) && !p.slice(2).includes(':') && !p.includes('\0');
const eligible = /^[a-z]:\\(?:.*\\)?steamapps\\(?:workshop\\content\\431960\\\d+|common\\wallpaper_engine\\projects\\(?:defaultprojects|myprojects)\\[^\\]+)$/i;
const wsRe = /\\steamapps\\workshop\\content\\431960\\(\d+)$/i;
const builtinRe = /\\steamapps\\common\\wallpaper_engine\\projects\\(defaultprojects|myprojects)\\([^\\]+)$/i;

export function selectedFolder(settings) {
  const matches = new Set();
  for (const profile of Object.values(settings || {})) {
    const items = profile?.general?.wallpaperconfig?.selectedwallpapers;
    if (!items || typeof items !== 'object') continue;
    for (const item of Object.values(items)) {
      if (!local(item?.file)) return null;
      const dir = path.win32.dirname(path.win32.normalize(item.file));
      if (eligible.test(dir)) matches.add(dir);
      else return null;
    }
  }
  // No guessing which account or screen to show.
  return matches.size === 1 ? [...matches][0] : null;
}

export function folderToWallId(dir) {
  if (typeof dir !== 'string' || !dir) return null;
  const norm = path.win32.normalize(dir).replace(/[\\/]+$/, '');
  const ws = norm.match(wsRe);
  if (ws && ws[1].length <= 20) return 'ws:' + ws[1];
  const proj = norm.match(builtinRe);
  if (proj) {
    const seg = proj[2];
    if (seg && seg.length <= 120 && seg !== '.' && seg !== '..' && !/[\\/:*?"<>|\0\r\n]/.test(seg)) {
      return (proj[1].toLowerCase() === 'myprojects' ? 'my:' : 'def:') + seg;
    }
  }
  return null;
}

export function activeDesktopWallIds(settings) {
  const ids = [];
  const seen = new Set();
  for (const profile of Object.values(settings || {})) {
    const items = profile?.general?.wallpaperconfig?.selectedwallpapers;
    if (!items || typeof items !== 'object') continue;
    for (const item of Object.values(items)) {
      if (!local(item?.file)) continue;
      const dir = path.win32.dirname(path.win32.normalize(item.file));
      if (!eligible.test(dir)) continue;
      const id = folderToWallId(dir);
      if (id && !seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

function normCase(p) {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

function regular(file, limit) {
  try {
    const entry = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!entry?.isFile() || entry.nlink !== 1 || entry.size > limit || entry.size < 1) return false;
    return normCase(fs.realpathSync.native(file)) === normCase(path.resolve(file));
  } catch {
    return false;
  }
}

function regularDir(dir) {
  try {
    const entry = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!entry?.isDirectory()) return null;
    const real = fs.realpathSync.native(dir);
    if (normCase(real) !== normCase(path.resolve(dir))) return null;
    return real;
  } catch {
    return null;
  }
}

function safeRelative(relPath) {
  if (typeof relPath !== 'string') return null;
  const trimmed = relPath.trim();
  if (!trimmed || trimmed.length > 260 || trimmed.includes('\0') || trimmed.includes(':')) return null;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return null;
  const parts = trimmed.split(/[\\/]+/).filter(Boolean);
  if (!parts.length || parts.some(seg => seg === '.' || seg === '..' || /[*?"<>|]/.test(seg))) return null;
  return parts;
}

function containedFile(realRoot, relPath, limit) {
  try {
    const parts = safeRelative(relPath);
    if (!parts) return null;
    const full = path.resolve(realRoot, ...parts);
    const rootPrefix = normCase(realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep);
    if (!normCase(full).startsWith(rootPrefix)) return null;
    if (!regular(full, limit)) return null;
    const realFile = fs.realpathSync.native(full);
    if (!normCase(realFile).startsWith(rootPrefix)) return null;
    const stat = fs.lstatSync(realFile, { throwIfNoEntry: false });
    if (!stat?.isFile()) return null;
    return { path: realFile, size: stat.size };
  } catch {
    return null;
  }
}

function readHeaderBytes(file, len = 32) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, 0);
    return buf.subarray(0, n);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

export function pictureMime(bytes) {
  if (!bytes || bytes.length < 3) return null;
  const head = bytes.subarray(0, 12).toString('hex');
  if (head.startsWith('ffd8ff')) return 'jpeg';
  if (head.startsWith('89504e470d0a1a0a')) return 'png';
  if (/^47494638(37|39)61/.test(head)) return 'gif';
  if (/^52494646.{8}57454250/.test(head)) return 'webp';
  return null;
}

export function videoMime(bytes, filePath = '') {
  if (!bytes || bytes.length < 12) return null;
  const ext = path.extname(String(filePath || '')).toLowerCase();
  // ISO Base Media (MP4 / M4V): box type 'ftyp' at byte offset 4.
  if (bytes.subarray(4, 8).toString('ascii') === 'ftyp') {
    if (!ext || ext === '.mp4' || ext === '.m4v') return 'video/mp4';
  }
  // EBML header (WebM / Matroska): 0x1A 0x45 0xDF 0xA3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    if (!ext || ext === '.webm') return 'video/webm';
  }
  return null;
}

export function parseLibraryFoldersVdf(text) {
  if (typeof text !== 'string' || !text) return [];
  const results = [];
  const seen = new Set();
  const addPath = (raw) => {
    const cleaned = raw.replace(/\\\\/g, '\\').trim();
    if (!local(cleaned)) return;
    const norm = path.win32.normalize(cleaned).replace(/[\\/]+$/, '');
    const key = norm.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(norm);
    }
  };
  // Modern Steam VDF: "path"  "D:\\SteamLibrary"
  for (const m of text.matchAll(/"path"\s+"([^"]+)"/gi)) addPath(m[1]);
  // Legacy Steam VDF: "1"  "D:\\SteamLibrary"
  for (const m of text.matchAll(/(?:^|[\s}])"\d+"\s+"([a-z]:[^"]+)"/gi)) addPath(m[1]);
  return results;
}

async function queryWindowsEnvironment() {
  if (process.platform !== 'win32') return null;
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = [
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);',
    '$running = Get-Process -Name wallpaper64,wallpaper32 -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Path;',
    '$reg = { param($p,$n) try { (Get-ItemProperty -Path $p -Name $n -ErrorAction Stop).$n } catch { $null } };',
    '@{',
    '  runningExe = $running;',
    '  weInstall = & $reg "HKCU:\\Software\\WallpaperEngine" "installPath";',
    '  weDir = & $reg "HKCU:\\Software\\WallpaperEngine" "installDirectory";',
    '  steamCu = & $reg "HKCU:\\Software\\Valve\\Steam" "SteamPath";',
    '  steamLm64 = & $reg "HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam" "InstallPath";',
    '  steamLm32 = & $reg "HKLM:\\SOFTWARE\\Valve\\Steam" "InstallPath";',
    '} | ConvertTo-Json -Compress;',
    'exit 0',
  ].join(' ');
  try {
    const result = await run(ps, ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 6000,
      maxBuffer: 16384,
    });
    const out = result.stdout.trim();
    if (!out) return null;
    return JSON.parse(out);
  } catch {
    return null;
  }
}

function collectRootsFromEnv(env) {
  const steamCandidates = [];
  const engineCandidates = [];
  let runningEngineDir = null;

  const pushSteam = (p) => {
    if (!local(p)) return;
    steamCandidates.push(path.win32.normalize(p).replace(/[\\/]+$/, ''));
  };
  const pushEngine = (p) => {
    if (!local(p)) return;
    let norm = path.win32.normalize(p).replace(/[\\/]+$/, '');
    if (/\\wallpaper(?:32|64)\.exe$/i.test(norm)) norm = path.win32.dirname(norm);
    engineCandidates.push(norm);
    // Derive parent Steam library root if inside steamapps\common\wallpaper_engine
    const m = norm.match(/^(.+)\\steamapps\\common\\wallpaper_engine$/i);
    if (m) pushSteam(m[1]);
  };

  if (env?.runningExe && local(env.runningExe) && /\\steamapps\\common\\wallpaper_engine\\wallpaper(?:32|64)\.exe$/i.test(env.runningExe)) {
    runningEngineDir = path.win32.dirname(path.win32.normalize(env.runningExe));
    pushEngine(runningEngineDir);
  }
  if (env?.weInstall) pushEngine(env.weInstall);
  if (env?.weDir) pushEngine(env.weDir);
  if (env?.steamCu) pushSteam(env.steamCu);
  if (env?.steamLm64) pushSteam(env.steamLm64);
  if (env?.steamLm32) pushSteam(env.steamLm32);

  for (const pf of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean)) {
    pushSteam(path.win32.join(pf, 'Steam'));
  }

  return { steamCandidates, engineCandidates, runningEngineDir };
}

function dedupeDirs(dirs) {
  const out = [];
  const seen = new Set();
  for (const raw of dirs) {
    if (!raw || typeof raw !== 'string') continue;
    const real = regularDir(raw);
    if (!real) continue;
    const key = normCase(real);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(real);
    }
  }
  return out;
}

export async function discoverWallpaperSources(options = {}) {
  const hasInjected = Array.isArray(options.steamRoots) || Array.isArray(options.engineDirs);
  let steamSeeds = [];
  let engineSeeds = [];
  let runningEngineDir = options.runningEngineDir || null;

  if (hasInjected) {
    steamSeeds = [...(options.steamRoots || [])];
    engineSeeds = [...(options.engineDirs || [])];
  } else {
    const env = await queryWindowsEnvironment();
    const collected = collectRootsFromEnv(env);
    steamSeeds = collected.steamCandidates;
    engineSeeds = collected.engineCandidates;
    runningEngineDir = collected.runningEngineDir;
  }

  // Expand every Steam root via steamapps/libraryfolders.vdf
  const expandedLibraries = [...steamSeeds];
  for (const root of dedupeDirs(steamSeeds)) {
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    if (!regular(vdf, MAX_VDF_BYTES)) continue;
    try {
      const parsed = parseLibraryFoldersVdf(fs.readFileSync(vdf, 'utf8'));
      expandedLibraries.push(...parsed);
    } catch {}
  }

  const libraries = dedupeDirs(expandedLibraries);
  const workshopDirs = dedupeDirs(
    libraries.map(lib => path.join(lib, 'steamapps', 'workshop', 'content', '431960'))
  );
  const engineDirs = dedupeDirs([
    ...(runningEngineDir ? [runningEngineDir] : []),
    ...engineSeeds,
    ...libraries.map(lib => path.join(lib, 'steamapps', 'common', 'wallpaper_engine')),
  ]);

  const realRunning = runningEngineDir ? regularDir(runningEngineDir) : null;
  return {
    running: Boolean(realRunning),
    runningEngineDir: realRunning,
    libraries,
    workshopDirs,
    engineDirs,
  };
}

function inspectProjectDir(dir, id, source) {
  const realDir = regularDir(dir);
  if (!realDir) return null;

  const projectJsonPath = path.join(realDir, 'project.json');
  let meta = null;
  let mtime = 0;
  try {
    mtime = Math.round(fs.lstatSync(realDir).mtimeMs || 0);
  } catch {}

  if (regular(projectJsonPath, MAX_JSON_BYTES)) {
    try {
      meta = JSON.parse(fs.readFileSync(projectJsonPath, 'utf8').replace(/^\uFEFF/, ''));
      const st = fs.lstatSync(projectJsonPath);
      if (st.mtimeMs > mtime) mtime = Math.round(st.mtimeMs);
    } catch {
      meta = null;
    }
  }

  // Locate validated preview image (project.json preview field first, then fixed names).
  let previewPath = null;
  let previewMime = null;
  const tryPreview = (rel) => {
    const found = containedFile(realDir, rel, MAX_PREVIEW_BYTES);
    if (!found) return false;
    const mime = pictureMime(readHeaderBytes(found.path, 32));
    if (!mime) return false;
    previewPath = found.path;
    previewMime = 'image/' + mime;
    return true;
  };
  if (typeof meta?.preview === 'string') tryPreview(meta.preview);
  if (!previewPath) {
    for (const name of PREVIEW_CANDIDATES) {
      if (tryPreview(name)) break;
    }
  }

  // Locate directly playable video or image file from project.json "file".
  const rawType = typeof meta?.type === 'string' ? meta.type.trim().toLowerCase() : '';
  let mediaPath = null;
  let mediaKind = 'preview';
  let mediaMime = previewMime;
  let size = 0;

  if (typeof meta?.file === 'string') {
    const ext = path.extname(meta.file.trim()).toLowerCase();
    if (VIDEO_EXTS.has(ext)) {
      const found = containedFile(realDir, meta.file, MAX_VIDEO_BYTES);
      if (found) {
        const mime = videoMime(readHeaderBytes(found.path, 32), found.path);
        if (mime) {
          mediaPath = found.path;
          mediaKind = 'video';
          mediaMime = mime;
          size = found.size;
        }
      }
    } else if (IMAGE_EXTS.has(ext)) {
      const found = containedFile(realDir, meta.file, MAX_IMAGE_BYTES);
      if (found) {
        const mime = pictureMime(readHeaderBytes(found.path, 32));
        if (mime) {
          mediaPath = found.path;
          mediaKind = 'image';
          mediaMime = 'image/' + mime;
          size = found.size;
        }
      }
    }
  }

  const pkgFound = containedFile(realDir, 'scene.pkg', 1024 * 1024 * 1024);
  const pkgPath = pkgFound ? pkgFound.path : null;
  if (pkgFound && mediaKind === 'preview') {
    size = pkgFound.size;
    try {
      const pst = fs.lstatSync(pkgFound.path);
      if (pst.mtimeMs > mtime) mtime = Math.round(pst.mtimeMs);
    } catch {}
  }

  // Must have at least a valid preview image, playable video/image, or extractable scene.pkg.
  if (!previewPath && !mediaPath && !pkgPath) return null;

  const fallbackName = id.startsWith('ws:') ? 'Workshop #' + id.slice(3) : id.slice(id.indexOf(':') + 1);
  const rawTitle = typeof meta?.title === 'string' ? meta.title.replace(/[\r\n\t]+/g, ' ').trim() : '';
  const title = (rawTitle || fallbackName).slice(0, 120);
  const type = mediaKind === 'video'
    ? 'video'
    : (['scene', 'web', 'application', 'preset', 'image'].includes(rawType) ? rawType : (mediaKind === 'image' ? 'image' : 'scene'));

  const item = {
    id,
    title,
    type,
    source,
    mediaKind,
    previewMime,
    mediaMime,
    hasVideo: mediaKind === 'video',
    hasPreview: Boolean(previewPath),
    hasScenePkg: Boolean(pkgPath),
    animatedPreview: previewMime === 'image/gif',
    size,
    mtime,
  };

  return {
    item,
    rootDir: realDir,
    previewPath,
    mediaPath: mediaPath || previewPath,
    pkgPath,
  };
}

function readConfigActiveIds(engineDirs) {
  for (const engineDir of engineDirs) {
    const cfg = path.join(engineDir, 'config.json');
    if (!regular(cfg, MAX_CONFIG_BYTES)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(cfg, 'utf8').replace(/^\uFEFF/, ''));
      const ids = activeDesktopWallIds(parsed);
      if (ids.length) return ids;
    } catch {}
  }
  return [];
}

export async function scanWallpaperLibrary(options = {}) {
  const aborted = () => typeof options.shouldAbort === 'function' && options.shouldAbort();
  try {
    if (aborted()) return { state: 'aborted', running: false, activeId: null, activeIds: [], items: [], index: new Map(), scannedAt: Date.now() };
    const sources = await discoverWallpaperSources(options);
    if (aborted()) return { state: 'aborted', running: false, activeId: null, activeIds: [], items: [], index: new Map(), scannedAt: Date.now() };
    const hasRoot = sources.workshopDirs.length > 0 || sources.engineDirs.length > 0;
    const index = new Map();
    const records = [];

    const addFolder = (dir, id, source) => {
      if (index.has(id) || aborted()) return;
      let rec = null;
      try { rec = inspectProjectDir(dir, id, source); } catch { return; }
      if (!rec) return;
      index.set(id, rec);
      records.push(rec);
    };

    for (const wsDir of sources.workshopDirs) {
      if (aborted()) break;
      let entries;
      try { entries = fs.readdirSync(wsDir, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        if (aborted()) break;
        if (!entry.isDirectory() || !/^\d{1,20}$/.test(entry.name)) continue;
        addFolder(path.join(wsDir, entry.name), 'ws:' + entry.name, 'workshop');
      }
    }

    for (const engineDir of sources.engineDirs) {
      if (aborted()) break;
      for (const [sub, prefix, source] of [
        ['myprojects', 'my:', 'custom'],
        ['defaultprojects', 'def:', 'builtin'],
      ]) {
        if (aborted()) break;
        const base = path.join(engineDir, 'projects', sub);
        if (!regularDir(base)) continue;
        let entries;
        try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
        for (const entry of entries) {
          if (aborted()) break;
          if (!entry.isDirectory()) continue;
          if (!entry.name || entry.name.length > 120 || /[\\/:*?"<>|\0\r\n]/.test(entry.name)) continue;
          addFolder(path.join(base, entry.name), prefix + entry.name, source);
        }
      }
    }

    if (aborted()) {
      return { state: 'aborted', running: false, activeId: null, activeIds: [], items: [], index: new Map(), scannedAt: Date.now() };
    }

    // Sort: user downloaded (workshop + custom) first by newest mtime, then built-in.
    const sourceRank = s => (s === 'builtin' ? 1 : 0);
    records.sort((a, b) => {
      const sr = sourceRank(a.item.source) - sourceRank(b.item.source);
      if (sr !== 0) return sr;
      const mt = (b.item.mtime || 0) - (a.item.mtime || 0);
      if (mt !== 0) return mt;
      return a.item.id.localeCompare(b.item.id);
    });

    const capped = records.slice(0, MAX_LIBRARY_ITEMS);
    const cappedIndex = new Map(capped.map(r => [r.item.id, r]));
    const activeIds = readConfigActiveIds(
      sources.runningEngineDir
        ? [sources.runningEngineDir, ...sources.engineDirs.filter(d => d !== sources.runningEngineDir)]
        : sources.engineDirs
    ).filter(id => cappedIndex.has(id));

    return {
      state: capped.length ? 'ready' : hasRoot ? 'empty' : 'not_found',
      running: sources.running,
      activeId: activeIds[0] || null,
      activeIds,
      items: capped.map(r => r.item),
      index: cappedIndex,
      scannedAt: Date.now(),
    };
  } catch {
    return {
      state: 'not_found',
      running: false,
      activeId: null,
      activeIds: [],
      items: [],
      index: new Map(),
      scannedAt: Date.now(),
    };
  }
}

export function revalidateMediaRecord(rec, kind = 'media') {
  try {
    if (!rec || !rec.rootDir) return null;
    const target = kind === 'preview' ? rec.previewPath : rec.mediaPath;
    if (!target) return null;
    const realRoot = regularDir(rec.rootDir);
    if (!realRoot) return null;
    const isVideo = kind !== 'preview' && rec.item.mediaKind === 'video';
    const limit = isVideo ? MAX_VIDEO_BYTES : (kind === 'preview' ? MAX_PREVIEW_BYTES : MAX_IMAGE_BYTES);
    if (!regular(target, limit)) return null;
    const realFile = fs.realpathSync.native(target);
    const rootPrefix = normCase(realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep);
    if (!normCase(realFile).startsWith(rootPrefix)) return null;
    const head = readHeaderBytes(realFile, 32);
    if (isVideo) {
      const mime = videoMime(head, realFile);
      return mime ? { path: realFile, kind: 'video', mime } : null;
    }
    const img = pictureMime(head);
    return img ? { path: realFile, kind: 'image', mime: 'image/' + img } : null;
  } catch {
    return null;
  }
}

export async function enginePreview() {
  try {
    const sources = await discoverWallpaperSources();
    if (!sources.running || !sources.runningEngineDir) return { state: 'offline' };
    const config = path.join(sources.runningEngineDir, 'config.json');
    if (!regular(config, MAX_CONFIG_BYTES)) return { state: 'unavailable' };
    const dir = selectedFolder(JSON.parse(fs.readFileSync(config, 'utf8').replace(/^\uFEFF/, '')));
    if (!dir) return { state: 'ambiguous' };
    if (!regular(path.join(dir, 'project.json'), MAX_JSON_BYTES)) return { state: 'unavailable' };
    // Only these fixed names are readable for legacy base64 preview callers.
    for (const name of PREVIEW_CANDIDATES) {
      const file = path.join(dir, name);
      if (!regular(file, maxLegacyImage)) continue;
      const data = fs.readFileSync(file);
      const mime = pictureMime(data);
      if (!mime || data.length > maxLegacyImage) continue;
      return {
        state: 'ready',
        id: createHash('sha256').update(data).digest('hex'),
        image: 'data:image/' + mime + ';base64,' + data.toString('base64'),
      };
    }
  } catch { /* Return a generic status only. Keep paths out of both the UI and log. */ }
  return { state: 'unavailable' };
}
