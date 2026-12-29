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

const plans = new Map(Object.entries({
  free:'Free', go:'Go', plus:'Plus', pro:'Pro', prolite:'Pro Lite', promax:'Pro Max',
  team:'Team', business:'Business', self_serve_business_prolite:'Business',
  self_serve_business_usage_based:'Business', enterprise:'Enterprise', ent26:'Enterprise',
  enterprise_cbp_automation:'Enterprise', enterprise_cbp_usage_based:'Enterprise',
  edu:'Edu', edu_plus:'Edu Plus', edu_pro:'Edu Pro', sci:'Sci', sci_plus:'Sci Plus'
}));
export function planName(value) {
  return typeof value === 'string' ? plans.get(value.trim().toLowerCase()) || null : null;
}

// Only transfer display data to the window. Never include an account ID, workspace,
// email, promotional payload, or a redeemable credit ID.
function creditSummary(c) {
  if (!c || typeof c !== 'object') return null;
  if (c.unlimited === true) return { unlimited: true };
  const str = typeof c.balance === 'string' || typeof c.balance === 'number' ? String(c.balance).trim() : '';
  if (/^\d{1,14}(?:\.\d{1,12})?$/.test(str)) return { balance: str };
  if (c.hasCredits === true || c.has_credits === true) return { available: true };
  return null;
}

export function normalizeRateLimitsPayload(result) {
  if (!result || typeof result !== 'object') return null;
  const primaryBucket = result.rateLimits || result.rate_limits || null;
  const mapSource = result.rateLimitsByLimitId || result.rate_limits_by_limit_id || null;

  const parseWindow = (w) => {
    if (!w || typeof w !== 'object') return null;
    const value = w.usedPercent ?? w.used_percent;
    if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
    const usedPercent = Number(value);
    if (!Number.isFinite(usedPercent)) return null;
    const clampedUsed = Math.max(0, Math.min(100, usedPercent));
    const windowMins = Number(w.windowDurationMins ?? w.window_minutes ?? w.window_duration_mins) || 0;
    if (!Number.isSafeInteger(windowMins) || windowMins <= 0) return null;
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
      reset: resetsAtMs > 0 && resetsAtMs < 8640000000000000 ? resetsAtMs : null,
    };
  };

  const codex = b => b && typeof b === 'object' && (b.limitId ?? b.limit_id ?? 'codex') === 'codex';
  const legacy = codex(primaryBucket) ? primaryBucket : null;
  const main = codex(mapSource?.codex) ? mapSource.codex : legacy;
  const windows = [parseWindow(main?.primary), parseWindow(main?.secondary)].filter(Boolean);
  const plan = planName(main?.planType ?? main?.plan_type) || planName(legacy?.planType ?? legacy?.plan_type);
  const credits = creditSummary(main?.credits ?? legacy?.credits);
  const resets = result.rateLimitResetCredits ?? result.rate_limit_reset_credits;
  const count = resets?.availableCount ?? resets?.available_count;
  const resetCount = Number.isSafeInteger(count) && count >= 0 ? count : null;
  if (!windows.length && !plan && !credits && resetCount === null) return null;
  return {
    windows, plan, credits, resetCount,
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
  #activeAccount = null;
  #signedOut = false;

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
    this.accountEpoch = 0;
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
      } else if (msg.method === 'account/updated') {
        this._forgetAccount();
      } else if (msg.method === 'account/rateLimits/updated') {
        const normalized = normalizeRateLimitsPayload(msg.params);
        if (normalized) {
          if (normalized.plan && this.lastRateLimits?.plan && normalized.plan !== this.lastRateLimits.plan) {
            this._forgetAccount();
          }
          const last = this.lastRateLimits;
          if (!normalized.plan) normalized.plan = last?.plan || null;
          if (!normalized.credits) normalized.credits = last?.credits || null;
          if (!normalized.windows.length && last?.windows.length) {
            normalized.windows = last.windows;
            normalized.fetchedAt = last.fetchedAt;
          }
          // The single-bucket push does not carry the top-level reset summary.
          if (!Object.hasOwn(msg.params,'rateLimitResetCredits') && !Object.hasOwn(msg.params,'rate_limit_reset_credits'))
            normalized.resetCount=this.lastRateLimits?.resetCount ?? null;
          this.lastRateLimits = normalized;
          this.emit('rateLimitsUpdated', normalized);
        }
      }
    }
  }

  _forgetAccount() {
    this.accountEpoch++;
    this.#activeAccount = null;
    this.#signedOut = false;
    this.lastRateLimits = null;
    this.lastUsage = null;
    this.emit('accountChanged');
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
    const epoch = this.accountEpoch;
    try {
      await this.ensureStarted();
      const result = await this._rpcRaw('account/rateLimits/read', {}, 10000).catch(()=>null);
      if (epoch !== this.accountEpoch) throw new Error('Account changed');
      let normalized = normalizeRateLimitsPayload(result);
      if (!normalized?.plan) {
        const response = await this._rpcRaw('account/read', { refreshToken: false }, 4500).catch(()=>null);
        if (epoch !== this.accountEpoch) throw new Error('Account changed');
        const account = response?.account;
        if (response && Object.hasOwn(response, 'account') && account?.type !== 'chatgpt') {
          if (!this.#signedOut) this._forgetAccount();
          this.#signedOut = true;
          return { windows: [], fetchedAt: null, stale: false };
        }
        const plan = account?.type === 'chatgpt' ? planName(account.planType ?? account.plan_type) : null;
        if (plan) normalized = { ...normalized, plan, windows: normalized?.windows || [], fetchedAt: normalized?.fetchedAt ?? null };
      }
      // An account change can also arrive through a poll without a prior notification.
      // Only compare opaque IDs inside the client. Never attach them to stats or logs.
      const id = result?.accountId ?? result?.account_id;
      if ((id && this.#activeAccount && id !== this.#activeAccount) ||
          (normalized?.plan && this.lastRateLimits?.plan && normalized.plan !== this.lastRateLimits.plan)) {
        this._forgetAccount();
      }
      if (typeof id === 'string' && id) this.#activeAccount = id;
      if (normalized) {
        this.#signedOut = false;
        this.lastRateLimits = normalized;
        return { ...normalized, stale: !normalized.fetchedAt };
      }
      throw new Error('Empty rateLimits response');
    } catch {
      return this.lastRateLimits
        ? { ...this.lastRateLimits, stale: true }
        : { windows: [], fetchedAt: null, stale: true };
    }
  }

  async readUsage() {
    const epoch = this.accountEpoch;
    try {
      if (this.#signedOut) throw new Error('No ChatGPT account');
      await this.ensureStarted();
      const result = await this._rpcRaw('account/usage/read', {}, 10000);
      const normalized = normalizeUsagePayload(result);
      if (epoch !== this.accountEpoch) throw new Error('Account changed');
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
