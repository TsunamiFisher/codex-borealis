// GPL-3.0-only • Standalone Codex app-server JSON-RPC client for live quotas & usage.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { APP_VERSION } from './config.mjs';

export function resolveCodexExecutable() {
  if (process.env.CODEX_BIN && fs.existsSync(process.env.CODEX_BIN)) {
    return process.env.CODEX_BIN;
  }

  if (process.platform === 'win32') {
    try {
      const installLoc = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "(Get-AppxPackage -Name 'OpenAI.Codex' | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty InstallLocation)",
        ],
        { encoding: 'utf8', timeout: 4000, windowsHide: true }
      ).trim();
      if (installLoc) {
        const bundled = path.join(installLoc, 'app', 'resources', 'codex.exe');
        if (fs.existsSync(bundled)) return bundled;
      }
    } catch {}

    try {
      const whereOut = execFileSync('where.exe', ['codex'], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
      });
      for (const line of whereOut.split(/\r?\n/)) {
        const p = line.trim();
        if (p && fs.existsSync(p)) return p;
      }
    } catch {}
    return null;
  }

  const candidates =
    process.platform === 'darwin'
      ? [
          '/Applications/Codex.app/Contents/Resources/codex',
          '/Applications/ChatGPT.app/Contents/Resources/codex',
          '/opt/homebrew/bin/codex',
          '/usr/local/bin/codex',
        ]
      : ['/usr/lib/codex/resources/codex', '/usr/lib/chatgpt/resources/codex', '/usr/local/bin/codex', '/usr/bin/codex'];

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  try {
    const found = execFileSync('which', ['codex'], { encoding: 'utf8', timeout: 2500 }).trim();
    if (found && fs.existsSync(found)) return found;
  } catch {}
  return null;
}

export function normalizeRateLimitsPayload(result) {
  if (!result || typeof result !== 'object') return null;
  const primaryBucket = result.rateLimits || result.rate_limits || null;
  const mapSource = result.rateLimitsByLimitId || result.rate_limits_by_limit_id || null;

  const parseWindow = (w) => {
    if (!w || typeof w !== 'object') return null;
    const usedPercent = Number(w.usedPercent ?? w.used_percent);
    if (!Number.isFinite(usedPercent)) return null;
    const clampedUsed = Math.max(0, Math.min(100, usedPercent));
    const windowMins = Number(w.windowDurationMins ?? w.window_minutes ?? w.window_duration_mins) || 0;
    if (windowMins <= 0) return null;
    const resetsRaw = w.resetsAt ?? w.resets_at ?? null;
    const resetsAtMs =
      typeof resetsRaw === 'number' && Number.isFinite(resetsRaw)
        ? resetsRaw > 1e12 ? resetsRaw : resetsRaw * 1000
        : typeof resetsRaw === 'string' && Number.isFinite(Date.parse(resetsRaw))
          ? Date.parse(resetsRaw)
          : null;
    return {
      minutes: windowMins,
      left: Math.round((100 - clampedUsed) * 10) / 10,
      reset: resetsAtMs,
    };
  };

  const buckets = [];
  const addBucket = (bucket, idHint) => {
    if (!bucket || typeof bucket !== 'object') return;
    const windows = [parseWindow(bucket.primary), parseWindow(bucket.secondary)].filter(Boolean);
    if (windows.length) {
      buckets.push({ limitId: bucket.limitId || bucket.limit_id || idHint || 'codex', windows });
    }
  };

  if (mapSource && typeof mapSource === 'object') {
    for (const [k, v] of Object.entries(mapSource)) addBucket(v, k);
  }
  if (!buckets.length && primaryBucket) addBucket(primaryBucket, 'codex');

  const main = buckets.find((b) => b.limitId === 'codex') || buckets[0] || null;
  if (!main) return null;
  return {
    windows: main.windows,
    fetchedAt: Date.now(),
  };
}

const SESSION_TS_RE = /^rollout-(\d{4}-\d{2}-\d{2})T(\d{2})-\d{2}-\d{2}-.*\.jsonl$/;

// Reads only rollout filenames (never file contents) under ~/.codex/sessions for local session cadence.
export function scanLocalSessionActivity(baseDir = path.join(os.homedir(), '.codex', 'sessions'), maxDays = 185, now = Date.now()) {
  const sessionsByDate = {};
  const slotsByDate = {};
  let totalSessions = 0;
  try {
    if (!fs.existsSync(baseDir)) return { totalSessions, sessionsByDate, slotsByDate };
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - maxDays);
    const cutoffIso = [cutoff.getFullYear(), String(cutoff.getMonth() + 1).padStart(2, '0'), String(cutoff.getDate()).padStart(2, '0')].join('-');
    const walk = (dir, depth) => {
      if (depth > 4) return;
      let ents;
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const ent of ents) {
        if (ent.isSymbolicLink?.()) continue;
        const abs = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          walk(abs, depth + 1);
        } else if (ent.isFile() && ent.name.endsWith('.jsonl')) {
          const m = SESSION_TS_RE.exec(ent.name);
          if (!m) continue;
          const iso = m[1];
          const hour = Number(m[2]);
          totalSessions += 1;
          if (iso < cutoffIso) continue;
          sessionsByDate[iso] = (sessionsByDate[iso] || 0) + 1;
          // 0: 晨间 (05-11), 1: 午后 (12-17), 2: 傍晚 (18-22), 3: 夜间 (23-04)
          const slot = hour >= 5 && hour < 12 ? 0 : hour >= 12 && hour < 18 ? 1 : hour >= 18 && hour < 23 ? 2 : 3;
          if (!slotsByDate[iso]) slotsByDate[iso] = [0, 0, 0, 0];
          slotsByDate[iso][slot] += 1;
        }
      }
    };
    walk(baseDir, 0);
  } catch {}
  return { totalSessions, sessionsByDate, slotsByDate };
}

export function normalizeUsagePayload(result) {
  if (!result || typeof result !== 'object') return null;
  const summary = result.summary || {};
  const lifetime = summary.lifetimeTokens;
  const lifetimeTokens = lifetime != null && lifetime !== '' && Number.isFinite(Number(lifetime)) && Number(lifetime) >= 0 ? Number(lifetime) : null;
  const rawBuckets = Array.isArray(result.dailyUsageBuckets) ? result.dailyUsageBuckets : [];
  const daily = rawBuckets
    .filter((b) => b && typeof b.startDate === 'string' && b.tokens != null && Number.isFinite(Number(b.tokens)) && Number(b.tokens) >= 0)
    .map((b) => ({ date: b.startDate, tokens: Number(b.tokens) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (lifetimeTokens === null && !daily.length) return null;
  return {
    lifetimeTokens,
    summary: {
      peakDailyTokens: Number(summary.peakDailyTokens) || 0,
      currentStreakDays: Number(summary.currentStreakDays) || 0,
      longestStreakDays: Number(summary.longestStreakDays) || 0,
      longestRunningTurnSec: Number(summary.longestRunningTurnSec) || 0,
    },
    daily: daily.slice(-182),
    fetchedAt: Date.now(),
  };
}

export class CodexAppServerClient extends EventEmitter {
  constructor({ log = () => {} } = {}) {
    super();
    this.log = log;
    this.codexExe = null;
    this.proc = null;
    this.ready = false;
    this.starting = null;
    this.nextId = 1;
    this.pending = new Map();
    this.stdoutBuf = '';
    this.disposed = false;
    this.lastRateLimits = null;
    this.lastUsage = null;
  }

  async ensureStarted() {
    if (this.disposed) throw new Error('AppServerClient disposed');
    if (this.proc && this.ready) return;
    if (this.starting) return this.starting;
    this.starting = this._startInternal().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  async _startInternal() {
    if (!this.codexExe) this.codexExe = resolveCodexExecutable();
    if (!this.codexExe) throw new Error('Codex executable not found');

    const proc = spawn(this.codexExe, ['app-server', '--listen', 'stdio://'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = proc;
    this.ready = false;
    this.stdoutBuf = '';

    proc.stdout.on('data', (chunk) => this._onStdout(chunk));
    proc.stderr.on('data', () => {});
    proc.on('error', (err) => {
      this.log(`[app-server] spawn error: ${err.message}`);
      this._rejectAllPending(err);
      this._cleanupProc(proc);
    });
    proc.on('exit', (code, signal) => {
      this.log(`[app-server] exited (code=${code}, signal=${signal})`);
      this._rejectAllPending(new Error(`app-server exited (${code ?? signal})`));
      this._cleanupProc(proc);
    });

    await this._rpcRaw('initialize', {
      clientInfo: { name: 'codex-borealis', version: APP_VERSION },
    }, 8000);
    this._notifyRaw('initialized', {});
    this.ready = true;
    this.log('[app-server] initialized');
  }

  _cleanupProc(proc) {
    if (this.proc === proc) {
      this.proc = null;
      this.ready = false;
    }
  }

  _rejectAllPending(err) {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }

  _onStdout(chunk) {
    this.stdoutBuf += chunk.toString('utf8');
    let nl;
    while ((nl = this.stdoutBuf.indexOf('\n')) >= 0) {
      const line = this.stdoutBuf.slice(0, nl).trim();
      this.stdoutBuf = this.stdoutBuf.slice(nl + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.id != null && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else entry.resolve(msg.result);
      } else if (msg.method === 'account/rateLimits/updated') {
        const normalized = normalizeRateLimitsPayload(msg.params);
        if (normalized) {
          this.lastRateLimits = normalized;
          this.emit('rateLimitsUpdated', normalized);
        }
      }
    }
  }

  _notifyRaw(method, params) {
    if (!this.proc?.stdin?.writable) return;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  _rpcRaw(method, params, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      if (!this.proc?.stdin?.writable) {
        reject(new Error('app-server stdin not writable'));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`RPC timeout: ${method}`));
        }
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  async readRateLimits() {
    try {
      await this.ensureStarted();
      const result = await this._rpcRaw('account/rateLimits/read', {}, 10000);
      const normalized = normalizeRateLimitsPayload(result);
      if (normalized) {
        this.lastRateLimits = normalized;
        return { ...normalized, stale: false };
      }
      throw new Error('Empty rateLimits response');
    } catch {
      return this.lastRateLimits
        ? { ...this.lastRateLimits, stale: true }
        : { windows: [], fetchedAt: null, stale: true };
    }
  }

  async readUsage() {
    try {
      await this.ensureStarted();
      const result = await this._rpcRaw('account/usage/read', {}, 10000);
      const normalized = normalizeUsagePayload(result);
      if (normalized) {
        this.lastUsage = normalized;
        return { ...normalized, stale: false };
      }
      throw new Error('Empty usage response');
    } catch {
      return this.lastUsage
        ? { ...this.lastUsage, stale: true }
        : { lifetimeTokens: null, daily: [], fetchedAt: null, stale: true };
    }
  }

  dispose() {
    this.disposed = true;
    this._rejectAllPending(new Error('AppServerClient disposed'));
    if (this.proc) {
      try { this.proc.kill(); } catch {}
      this.proc = null;
      this.ready = false;
    }
  }
}
