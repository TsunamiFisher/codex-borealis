// GPL-3.0-only • Lightweight background daemon for Codex Borealis.
// Handles auto-attach, persistent preferences via CDP binding, and live quota/usage updates.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  APP_VERSION,
  BINDING_NAME,
  RUNTIME_GLOBAL_KEY,
  getRuntimePaths,
  loadPrefs,
  savePrefs,
} from './config.mjs';
import { CdpSession, discoverCdpCandidates, isTargetCodexPage, listLocalCdpPages } from './cdp-client.mjs';
import { CodexAppServerClient, scanLocalSessionActivity } from './app-server-client.mjs';
import { buildInjectedScript } from './bundle.mjs';
import { enginePreview, revalidateMediaRecord, scanWallpaperLibrary } from './wallpaper.mjs';
import { extractScenePkgBackground } from './scene-pkg.mjs';
import { QuotaPace } from './pace.mjs';
import { featuredFiles } from './featured.mjs';
import path from 'node:path';

export class CodexBorealisDaemon {
  constructor({ port = null } = {}) {
    this.explicitPort = port;
    this.paths = getRuntimePaths();
    this.prefs = loadPrefs();
    this.appServer = new CodexAppServerClient({ log: (m) => this.log(m) });

    this.activePort = null;
    this.portSource = null;
    this.pages = new Map(); // pageId -> { id, session, visible }
    this.stats = null;
    this.rateLimits = null;
    this.quotaPace = new QuotaPace();
    this.usage = null;
    this.lastRateFetch = 0;
    this.refreshing = null;
    this.lastUsageFetch = 0;
    this.scanTimer = null;
    this.pollTimer = null;
    this.stopping = false;
    this.scanning = false;
    this.polling = false;
    this.weLib = null;
    this.weScanEpoch = 0;
    this.weScanPromise = null;
    this.weScanForced = false;
    this.weForceNext = false;

    this.appServer.on('rateLimitsUpdated', (rl) => {
      this.rateLimits = { ...rl, stale: false };
      this.lastRateFetch = Date.now();
      this._rebuildStats();
      this._pushStatsToAllPages();
    });
    this.appServer.on('accountChanged', () => {
      this.quotaPace.clear();
      this.rateLimits = this.usage = null;
      this.lastRateFetch = this.lastUsageFetch = 0;
      this._rebuildStats();
      this._pushStatsToAllPages();
      clearTimeout(this.accountTimer);
      if (this.refreshing) {
        this.forceNext = true;
        return;
      }
      this.accountTimer = setTimeout(() => {
        if (!this.stopping) this._refreshStats(true).catch(()=>{});
      }, 800);
    });
  }

  log(msg) {
    const line = `[${new Date().toISOString()}] ${msg}\n`;
    try {
      if (fs.existsSync(this.paths.logFile) && fs.statSync(this.paths.logFile).size > 512 * 1024) {
        fs.writeFileSync(this.paths.logFile, '');
      }
      fs.appendFileSync(this.paths.logFile, line, 'utf8');
    } catch {}
  }

  _writeState() {
    const snapshot = {
      version: APP_VERSION,
      pid: process.pid,
      status: this.stopping ? 'stopped' : this.pages.size > 0 ? 'attached' : 'waiting',
      port: this.activePort,
      portSource: this.portSource,
      attachedWindows: this.pages.size,
      statsUpdatedAt: this.stats?.at || null,
      updatedAt: new Date().toISOString(),
    };
    try {
      const tmp = `${this.paths.stateFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
      fs.renameSync(tmp, this.paths.stateFile);
    } catch {}
  }

  _rebuildStats(now = Date.now()) {
    if (!this.prefs?.quotaForecast) this.quotaPace?.clear();
    const estimates = this.prefs?.quotaForecast ? this.quotaPace?.sample(this.rateLimits, now) : null;
    const windows = (this.rateLimits?.windows || []).filter(
      (x) => x.minutes > 0 && Number.isFinite(x.left)
    ).map(x => estimates?.has(x.minutes) ? { ...x, forecast: estimates.get(x.minutes) } : x);
    const tokens = this.usage?.lifetimeTokens ?? null;
    const daily = Array.isArray(this.usage?.daily) ? this.usage.daily : [];
    const activity = this.sessionActivity || { totalSessions: 0, sessionsByDate: {}, slotsByDate: {} };
    const sync = data => ({ at: data?.fetchedAt || null, stale: Boolean(data?.stale) });
    this.stats = {
      at: Math.max(this.rateLimits?.fetchedAt || 0, this.usage?.fetchedAt || 0) || null,
      quotaSync: sync(this.rateLimits),
      usageSync: sync(this.usage),
      windows,
      plan: this.rateLimits?.plan ?? null,
      credits: this.rateLimits?.credits ?? null,
      resetCount: this.rateLimits?.resetCount ?? null,
      tokens,
      summary: this.usage?.summary || null,
      daily,
      sessions: activity.totalSessions || 0,
      sessionsByDate: activity.sessionsByDate || {},
      slotsByDate: activity.slotsByDate || {},
      stale: Boolean(this.rateLimits?.stale || this.usage?.stale),
    };
  }

  async _refreshStats(force = false) {
    // Share overlapping timer/visibility refreshes. Queue at most one manual full refresh.
    if (this.refreshing) {
      if (force && !this.fullRefresh) this.forceNext = true;
      return this.refreshing;
    }
    this.fullRefresh = force;
    this.refreshing = this._fetchStats(force);
    try {
      await this.refreshing;
    } finally {
      this.refreshing = null;
      if (this.forceNext && !this.stopping) {
        this.forceNext = false;
        await this._refreshStats(true);
      }
    }
  }

  async _fetchStats(force) {
    const now = Date.now();
    const epoch = this.appServer.accountEpoch;
    const jobs = [];
    if (force || now - this.lastRateFetch >= 55000) {
      jobs.push(
        this.appServer.readRateLimits().then((rl) => {
          if (epoch !== this.appServer.accountEpoch) return;
          this.rateLimits = rl;
          this.lastRateFetch = Date.now();
        })
      );
    }
    if (force || now - this.lastUsageFetch >= 180000) {
      this.sessionActivity = scanLocalSessionActivity();
      jobs.push(
        this.appServer.readUsage().then((u) => {
          if (epoch !== this.appServer.accountEpoch) return;
          this.usage = u;
          this.lastUsageFetch = Date.now();
        })
      );
    }
    if (!jobs.length) return;
    await Promise.allSettled(jobs);
    this._rebuildStats();
    this._pushStatsToAllPages();
    this._writeState();
  }

  _pushStatsToAllPages() {
    if (!this.stats) return;
    const expr = `window[${JSON.stringify(RUNTIME_GLOBAL_KEY)}]?.updateStats?.(${JSON.stringify(this.stats)})`;
    for (const p of this.pages.values()) {
      p.session.evaluate(expr, { timeoutMs: 4000 }).catch(() => {});
    }
  }

  _broadcastPrefs(exceptPageId = null) {
    const expr = `window[${JSON.stringify(RUNTIME_GLOBAL_KEY)}]?.applyPrefs?.(${JSON.stringify(this.prefs)})`;
    for (const p of this.pages.values()) {
      if (p.id === exceptPageId) continue;
      p.session.evaluate(expr, { timeoutMs: 4000 }).catch(() => {});
    }
  }

  async start() {
    fs.writeFileSync(this.paths.pidFile, String(process.pid), 'utf8');
    this.log(`Daemon starting (v${APP_VERSION}, pid=${process.pid})`);
    this._writeState();

    await this._scanAndAttach();
    if (this.stopping) return;
    this._refreshStats(true).catch(e => this.log('[initial stats] ' + e.message));

    this.scanTimer = setInterval(() => {
      this._scanAndAttach().catch((e) => this.log(`[scan] ${e.message}`));
    }, 3500);

    this.pollTimer = setInterval(() => {
      if (this.stopping || this.polling || this.pages.size === 0) return;
      const anyVisible = [...this.pages.values()].some((p) => p.visible);
      if (!anyVisible) return;
      this.polling = true;
      this._refreshStats(false)
        .catch((e) => this.log(`[poll] ${e.message}`))
        .finally(() => {
          this.polling = false;
        });
    }, 60000);
    this.pollTimer.unref?.();
  }

  async _scanAndAttach() {
    if (this.stopping || this.scanning) return;
    this.scanning = true;
    try {
      const candidates = discoverCdpCandidates(this.explicitPort);
      let foundPort = null;
      let foundSource = null;
      let targets = [];

      for (const c of candidates) {
        const list = await listLocalCdpPages(c.port);
        const matched = list.filter(isTargetCodexPage);
        if (matched.length > 0) {
          foundPort = c.port;
          foundSource = c.source;
          targets = matched;
          break;
        }
      }

      if (!foundPort) {
        this.activePort = null;
        this.portSource = null;
        this._writeState();
        return;
      }

      this.activePort = foundPort;
      this.portSource = foundSource;

      const aliveIds = new Set(targets.map((t) => t.id));
      for (const [id, entry] of this.pages.entries()) {
        if (!aliveIds.has(id) || entry.session.closed) {
          entry.session.close();
          this.pages.delete(id);
        }
      }

      for (const t of targets) {
        if (this.stopping) return;
        if (this.pages.has(t.id)) {
          const entry = this.pages.get(t.id);
          // Re-inject if page reloaded and lost our runtime global
          const alive = await entry.session
            .evaluate(`Boolean(window[${JSON.stringify(RUNTIME_GLOBAL_KEY)}])`, { timeoutMs: 3000 })
            .catch(() => null);
          if (alive === false) {
            await this._injectIntoPage(entry);
          }
          continue;
        }
        await this._attachPage(t);
      }
      this._writeState();
    } finally {
      this.scanning = false;
    }
  }

  async _attachPage(target) {
    const session = new CdpSession(target.webSocketDebuggerUrl);
    try {
      await session.connect(5000);
      await session.send('Runtime.enable', {}, 4000);
      await session.send('Runtime.addBinding', { name: BINDING_NAME }, 4000);
    } catch (err) {
      session.close();
      this.log(`[attach] failed (${target.id}): ${err.message}`);
      return;
    }

    const entry = { id: target.id, session, visible: true, fileQueue: Promise.resolve() };
    if (this.stopping) { session.close(); return; }
    this.pages.set(target.id, entry);

    session.on('Runtime.bindingCalled', (params) => {
      if (params?.name !== BINDING_NAME) return;
      this._handleBinding(entry, params.payload);
    });

    session.on('__close__', () => {
      if (this.pages.get(target.id) !== entry) return;
      this.pages.delete(target.id);
      this._writeState();
    });

    await this._injectIntoPage(entry);
    this.log(`[attach] attached to page ${target.id} via ${this.portSource}:${this.activePort}`);
  }

  async _injectIntoPage(entry) {
    try {
      const script = buildInjectedScript({
        initialPrefs: this.prefs,
        initialStats: this.stats,
      });
      const res = await entry.session.evaluate(script, { timeoutMs: 15000 });
      if (res?.error) this.log(`[inject] runtime warning: ${res.error}`);
    } catch (err) {
      this.log(`[inject] failed (${entry.id}): ${err.message}`);
    }
  }

  async _getWallpaperLibrary(force = false) {
    if (this.stopping || this.prefs.wall !== 'engine') return null;
    const fresh = this.weLib && Date.now() - this.weLib.scannedAt < 20000;
    if (!force && fresh) return this.weLib;
    if (this.weScanPromise) {
      if (force && !this.weScanForced) this.weForceNext = true;
      return this.weScanPromise;
    }
    const epoch = this.weScanEpoch;
    this.weScanForced = Boolean(force);
    const p = scanWallpaperLibrary({
      shouldAbort: () => this.stopping || this.prefs.wall !== 'engine' || epoch !== this.weScanEpoch,
    }).then((lib) => {
      if (this.stopping || this.prefs.wall !== 'engine' || epoch !== this.weScanEpoch || lib.state === 'aborted') {
        return null;
      }
      this.weLib = lib;
      return lib;
    }).finally(() => {
      if (this.weScanPromise === p) {
        this.weScanPromise = null;
        this.weScanForced = false;
      }
      if (this.weForceNext && !this.stopping && this.prefs.wall === 'engine' && epoch === this.weScanEpoch) {
        this.weForceNext = false;
        this._getWallpaperLibrary(true).catch(() => {});
      }
    });
    this.weScanPromise = p;
    return p;
  }

  _queuePageFileOp(entry, fn) {
    const next = (entry.fileQueue || Promise.resolve()).then(fn, fn);
    entry.fileQueue = next.catch(() => {});
    return next;
  }

  // Locate bridge input first, then re-validate files immediately before DOM.setFileInputFiles
  // so no async wait sits between path revalidation and CDP delivery.
  async _deliverBridgeResolved(entry, resolvePayload, wall = 'engine') {
    return this._queuePageFileOp(entry, async () => {
      if (this.stopping || entry.session.closed || this.prefs.wall !== wall) return false;
      const found = await entry.session.send('Runtime.evaluate', {
        expression: `document.querySelector('#codex-borealis-stage')?.contentDocument?.querySelector('input.cb-wall-bridge') || null`,
        returnByValue: false,
      }, 4000).catch(() => null);
      const objectId = found?.result?.objectId;
      if (!objectId) return false;
      try {
        if (this.stopping || entry.session.closed || this.prefs.wall !== wall) return false;
        const resolved = resolvePayload();
        if (!resolved) return false;
        const { files, payload } = resolved;
        if (!files || !files.length) {
          if (payload) {
            await entry.session.evaluate(
              'window[' + JSON.stringify(RUNTIME_GLOBAL_KEY) + ']?.wallpaper?.(' + JSON.stringify(payload) + ')',
              { timeoutMs: 4000 }
            ).catch(() => {});
          }
          return true;
        }
        await entry.session.send('DOM.setFileInputFiles', { objectId, files }, 8000);
        await entry.session.evaluate(
          'window[' + JSON.stringify(RUNTIME_GLOBAL_KEY) + ']?.wallpaper?.(' + JSON.stringify({ ...payload, fromBridge: true }) + ')',
          { timeoutMs: 8000 }
        );
        return true;
      } finally {
        entry.session.send('Runtime.releaseObject', { objectId }, 2000).catch(() => {});
      }
    });
  }

  async _sendFeatured(entry, id, seq) {
    if (!['dawn','sunset'].includes(id) || typeof seq !== 'string' ||
        !/^[a-z0-9]{1,12}:m[0-9]{1,10}$/.test(seq) || this.prefs.wall !== id || !entry.visible) return;
    await this._deliverBridgeResolved(entry, () => {
      const files = featuredFiles(id, this.prefs.featuredMotion);
      return { files: files || [], payload: { type: 'featured', id, seq,
        state: files ? 'ready' : 'unavailable', video: files?.length === 2 } };
    }, id);
  }

  async _sendWallpaperLibrary(entry, force = false) {
    if (this.stopping || !entry.visible || entry.session.closed || this.prefs.wall !== 'engine') return;
    const lib = await this._getWallpaperLibrary(force);
    if (!lib || this.stopping || !entry.visible || entry.session.closed || this.prefs.wall !== 'engine') return;
    const payload = {
      type: 'library',
      state: lib.state,
      running: lib.running,
      activeId: lib.activeId,
      items: lib.items,
      scannedAt: lib.scannedAt,
    };
    await entry.session.evaluate(
      'window[' + JSON.stringify(RUNTIME_GLOBAL_KEY) + ']?.wallpaper?.(' + JSON.stringify(payload) + ')',
      { timeoutMs: 6500 }
    );
  }

  async _sendWallpaperThumbs(entry, rawIds, seq) {
    if (this.stopping || !entry.visible || entry.session.closed || this.prefs.wall !== 'engine') return;
    if (!Array.isArray(rawIds) || !rawIds.length) return;
    const lib = await this._getWallpaperLibrary(false);
    if (!lib || this.stopping || !entry.visible || entry.session.closed || this.prefs.wall !== 'engine') return;
    const safeSeq = typeof seq === 'string' && seq.length <= 48 ? seq : String(Number(seq) || 0);
    const ids = [];
    const seen = new Set();
    for (const id of rawIds) {
      if (ids.length >= 24) break;
      if (typeof id !== 'string' || seen.has(id)) continue;
      seen.add(id);
      if (lib.index.has(id)) ids.push(id);
    }
    await this._deliverBridgeResolved(entry, () => {
      const files = [];
      const entries = [];
      for (const id of ids) {
        const rec = lib.index.get(id);
        if (!rec) continue;
        const checked = rec.previewPath
          ? revalidateMediaRecord(rec, 'preview')
          : revalidateMediaRecord(rec, 'media');
        if (!checked) continue;
        files.push(checked.path);
        entries.push({ id, kind: checked.kind, mime: checked.mime });
      }
      return { files, payload: { type: 'thumbs', seq: safeSeq, entries } };
    });
  }

  async _sendWallpaperMedia(entry, id, preferVideo, seq, preferGif = false) {
    if (this.stopping || !entry.visible || entry.session.closed || this.prefs.wall !== 'engine') return;
    if (typeof id !== 'string' || !id) return;
    const lib = await this._getWallpaperLibrary(false);
    if (!lib || this.stopping || !entry.visible || entry.session.closed || this.prefs.wall !== 'engine') return;
    const safeSeq = typeof seq === 'string' && seq.length <= 48 ? seq : String(Number(seq) || 0);
    const cacheDir = path.join(this.paths.dir, 'we-cache');

    // For scene wallpapers with scene.pkg, pre-extract the native HD texture (or embedded MP4)
    // outside the serialized CDP bridge queue so blurry 192px GIF previews upgrade to 2K/4K artwork.
    const preRec = lib.index.get(id);
    let extractedPkg = null;
    const useGif = preferGif && preRec?.item.animatedPreview && preRec.pkgPath &&
      preRec.item.mediaKind === 'preview' && revalidateMediaRecord(preRec, 'preview')?.mime === 'image/gif';
    if (!useGif && preRec && preRec.item.mediaKind === 'preview' && preRec.pkgPath) {
      extractedPkg = extractScenePkgBackground(preRec.pkgPath, cacheDir, { preferVideo: Boolean(preferVideo), rootDir: preRec.rootDir });
    }
    if (this.stopping || !entry.visible || entry.session.closed || this.prefs.wall !== 'engine') return;

    await this._deliverBridgeResolved(entry, () => {
      const rec = lib.index.get(id);
      if (!rec) {
        return { files: [], payload: { type: 'media', seq: safeSeq, id, state: 'unavailable' } };
      }
      const wantVideo = Boolean(preferVideo) && rec.item.mediaKind === 'video';
      let primary = null;
      let hdSource = false;
      if (extractedPkg?.path) {
        try {
          const st = fs.lstatSync(extractedPkg.path, { throwIfNoEntry: false });
          const realCache = fs.realpathSync.native(cacheDir);
          const realHit = st?.isFile() && st.nlink === 1 ? fs.realpathSync.native(extractedPkg.path) : '';
          const norm = s => (process.platform === 'win32' ? s.toLowerCase() : s);
          if (realHit && norm(realHit).startsWith(norm(realCache.endsWith(path.sep) ? realCache : realCache + path.sep))) {
            primary = { ...extractedPkg, path: realHit };
            hdSource = true;
          }
        } catch {}
      }
      if (!primary) {
        primary = wantVideo
          ? (revalidateMediaRecord(rec, 'media') || revalidateMediaRecord(rec, 'preview'))
          : (rec.item.mediaKind === 'image'
            ? (revalidateMediaRecord(rec, 'media') || revalidateMediaRecord(rec, 'preview'))
            : (revalidateMediaRecord(rec, 'preview') || revalidateMediaRecord(rec, 'media')));
      }
      // A scene's first full-size texture can be an empty background or a mask.
      // Send the project preview as a fallback, still validated against its own directory.
      const poster = (hdSource || primary?.kind === 'video') && rec.previewPath ? revalidateMediaRecord(rec, 'preview') : null;
      if (!primary) {
        return { files: [], payload: { type: 'media', seq: safeSeq, id, state: 'unavailable' } };
      }
      const files = poster ? [primary.path, poster.path] : [primary.path];
      return {
        files,
        payload: {
          type: 'media',
          seq: safeSeq,
          id: rec.item.id,
          title: rec.item.title,
          state: 'ready',
          mediaKind: primary.kind,
          mediaMime: primary.mime,
          hasPoster: Boolean(poster),
          posterMime: poster?.mime || '',
          hdSource,
        },
      };
    });
  }

  async _sendWallpaper(entry, known) {
    if (this.stopping || !entry.visible || this.prefs.wall !== 'engine') return;
    if (Date.now() - (this.lastWallCheck || 0) >= 15000 || !this.wallCheck) {
      this.lastWallCheck = Date.now();
      this.wallCheck = enginePreview();
    }
    const snapshot = await this.wallCheck;
    if (this.stopping || !entry.visible || this.prefs.wall !== 'engine' || entry.session.closed) return;
    const value = snapshot.id && snapshot.id === known ? {state:'unchanged'} : snapshot;
    await entry.session.evaluate('window['+JSON.stringify(RUNTIME_GLOBAL_KEY)+']?.wallpaper?.('+JSON.stringify(value)+')',{timeoutMs:6500});
  }

  _handleBinding(entry, rawPayload) {
    let msg;
    try {
      msg = JSON.parse(String(rawPayload || '{}'));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'savePrefs' && msg.prefs && typeof msg.prefs === 'object') {
      const wasForecasting = this.prefs.quotaForecast;
      this.prefs = savePrefs(msg.prefs);
      if (wasForecasting !== this.prefs.quotaForecast) {
        this.quotaPace.clear();
        this._rebuildStats();
        this._pushStatsToAllPages();
      }
      if (this.prefs.wall !== 'engine') {
        this.weScanEpoch++;
        this.wallCheck = null;
        this.weLib = null;
        this.weScanPromise = null;
        this.weScanForced = false;
        this.weForceNext = false;
      }
      this._broadcastPrefs(entry.id);
    } else if (msg.type === 'featuredWallpaper') {
      this._sendFeatured(entry, msg.id, msg.seq).catch(() => {});
    } else if (msg.type === 'wallpaperLibrary') {
      this._sendWallpaperLibrary(entry, Boolean(msg.force)).catch(() => {});
    } else if (msg.type === 'wallpaperThumbs') {
      this._sendWallpaperThumbs(entry, msg.ids, msg.seq).catch(() => {});
    } else if (msg.type === 'wallpaperMedia') {
      this._sendWallpaperMedia(entry, msg.id, msg.preferVideo !== false, msg.seq, msg.preferGif === true).catch(() => {});
    } else if (msg.type === 'wallpaperPreview') {
      this._sendWallpaper(entry, msg.known).catch(()=>{});
    } else if (msg.type === 'refreshStats') {
      this._refreshStats(true).catch(() => {});
    } else if (msg.type === 'showUpdateWindow' && process.platform === 'win32') {
      // This action only opens a local window. Network access requires a second, native click.
      // The page cannot supply an executable, a URL, arguments, or an installation path.
      if (this.stopping || !entry.visible || Date.now() - (this.lastUpdateWindow || 0) < 10000) return;
      const exe = fileURLToPath(new URL('../../Borealis.exe', import.meta.url));
      if (!fs.existsSync(exe)) return;
      this.lastUpdateWindow = Date.now();
      const child = spawn(exe,['--updates'],{stdio:'ignore',windowsHide:false,shell:false});
      child.on('error', () => this.log('[updates] unable to open native window'));
      child.unref();
    } else if (msg.type === 'visibility') {
      entry.visible = msg.visible !== false;
      if (entry.visible && (Date.now() - this.lastRateFetch >= 55000 || Date.now() - this.lastUsageFetch >= 180000)) {
        this._refreshStats(false).catch(() => {});
      }
    }
  }

  async stop() {
    if (this.stopping) return;
    this.stopping = true;
    clearTimeout(this.accountTimer);
    clearInterval(this.scanTimer);
    clearInterval(this.pollTimer);
    this.log('Daemon stopping, disposing injected UI...');

    const disposeExpr = `(() => { window[${JSON.stringify(RUNTIME_GLOBAL_KEY)}]?.dispose?.(); window.__codexBorealisTrial?.dispose?.(); return 'disposed'; })()`;
    await Promise.allSettled(
      [...this.pages.values()].map(async (p) => {
        try {
          await p.session.evaluate(disposeExpr, { timeoutMs: 3000 });
        } catch {}
        p.session.close();
      })
    );
    this.pages.clear();
    this.appServer.dispose();
    this._writeState();
    try {
      if (fs.existsSync(this.paths.pidFile)) {
        const stored = Number(fs.readFileSync(this.paths.pidFile, 'utf8').trim());
        if (stored === process.pid) fs.unlinkSync(this.paths.pidFile);
      }
    } catch {}
  }
}
