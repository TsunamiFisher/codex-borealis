// GPL-3.0-only • Lightweight background daemon for Codex Borealis.
// Handles auto-attach, persistent preferences via CDP binding, and live quota/usage updates.
import fs from 'node:fs';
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
    this.usage = null;
    this.lastRateFetch = 0;
    this.refreshing = null;
    this.lastUsageFetch = 0;
    this.scanTimer = null;
    this.pollTimer = null;
    this.stopping = false;
    this.scanning = false;
    this.polling = false;

    this.appServer.on('rateLimitsUpdated', (rl) => {
      this.rateLimits = { ...rl, stale: false };
      this.lastRateFetch = Date.now();
      this._rebuildStats();
      this._pushStatsToAllPages();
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

  _rebuildStats() {
    const windows = (this.rateLimits?.windows || []).filter(
      (x) => x.minutes > 0 && Number.isFinite(x.left)
    );
    const tokens = this.usage?.lifetimeTokens ?? null;
    const daily = Array.isArray(this.usage?.daily) ? this.usage.daily : [];
    const activity = this.sessionActivity || { totalSessions: 0, sessionsByDate: {}, slotsByDate: {} };
    const sync = data => ({ at: data?.fetchedAt || null, stale: Boolean(data?.stale) });
    this.stats = {
      at: Math.max(this.rateLimits?.fetchedAt || 0, this.usage?.fetchedAt || 0) || null,
      quotaSync: sync(this.rateLimits),
      usageSync: sync(this.usage),
      windows,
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
    const jobs = [];
    if (force || now - this.lastRateFetch >= 55000) {
      jobs.push(
        this.appServer.readRateLimits().then((rl) => {
          this.rateLimits = rl;
          this.lastRateFetch = Date.now();
        })
      );
    }
    if (force || now - this.lastUsageFetch >= 180000) {
      this.sessionActivity = scanLocalSessionActivity();
      jobs.push(
        this.appServer.readUsage().then((u) => {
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

    const entry = { id: target.id, session, visible: true };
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

  _handleBinding(entry, rawPayload) {
    let msg;
    try {
      msg = JSON.parse(String(rawPayload || '{}'));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'savePrefs' && msg.prefs && typeof msg.prefs === 'object') {
      this.prefs = savePrefs(msg.prefs);
      this._broadcastPrefs(entry.id);
    } else if (msg.type === 'refreshStats') {
      this._refreshStats(true).catch(() => {});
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
