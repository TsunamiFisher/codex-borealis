import test from 'node:test';
import { buildUsageWindow, statsCaption } from '../src/ui/usage.mjs';
import { CodexBorealisDaemon } from '../src/host/daemon.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInjectedScript } from '../src/host/bundle.mjs';
import { DEFAULT_PREFS, loadPrefs, normalizePrefs, savePrefs } from '../src/host/config.mjs';
import { normalizeRateLimitsPayload, normalizeUsagePayload, scanLocalSessionActivity } from '../src/host/app-server-client.mjs';

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), '..');

test('license, notice, bilingual READMEs, and showcase media exist', () => {
  const lic = fs.readFileSync(path.join(REPO_ROOT, 'LICENSE'), 'utf8');
  const notice = fs.readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
  const readmeEn = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
  const readmeZh = fs.readFileSync(path.join(REPO_ROOT, 'README.zh-CN.md'), 'utf8');
  assert.match(lic, /GNU GENERAL PUBLIC LICENSE/);
  assert.match(notice, /RMvdesi\/prism-borealis-console/);
  assert.match(notice, /GPL-3\.0-only/);
  assert.match(notice, /SIL Open Font License 1\.1/);
  assert.match(notice, /CC0 1\.0/);
  assert.match(readmeEn, /hero-demo\.webp/);
  assert.match(readmeEn, /GPL-3\.0-only/);
  assert.match(readmeZh, /hero-demo\.webp/);
  assert.match(readmeZh, /Start-Borealis\.cmd/);
  for (const media of ['hero-demo.webp', 'preview-home-light.webp', 'preview-home-dark.webp', 'preview-thread-dock.webp']) {
    const p = path.join(REPO_ROOT, 'docs', 'media', media);
    assert.ok(fs.existsSync(p) && fs.statSync(p).size > 10000, `Expected non-empty showcase asset: ${media}`);
  }
});

test('bundle compiles cleanly with vendored Borealis engines & ceramic audio', () => {
  const script = buildInjectedScript({
    initialPrefs: DEFAULT_PREFS,
    initialStats: { at: Date.now(), windows: [{ minutes: 300, left: 82, reset: Date.now() + 3600000 }], tokens: 12345678, daily: [] },
    test: true,
  });
  assert.equal(typeof script, 'string');
  assert.ok(script.length > 500000, 'Expected full vendored Borealis bundle');
  assert.ok(script.includes('createCeramicAudioController'), 'Ceramic audio module should be bundled');
  assert.ok(script.includes('createLivingFx'), 'Living conversation FX controller should be bundled');
  assert.ok(script.includes('ag-br-orb-slot'), 'WebGL2 Action Orb styles and markup should be bundled');
  assert.ok(script.includes('cb-ambient-host'), 'Ambient Poisson dot-field and fluid wave should be bundled');
  assert.ok(script.includes('__codexBorealisRuntime'), 'Runtime global key should be present');
  assert.ok(script.includes('function load(window,globalThis,self,document,performance,'), 'Iframe performance clock must be forwarded into vendored engines');
  assert.ok(script.includes('gpt_blossom'), 'ChatGPT ceramic sculpture should be bundled');
  assert.ok(!script.includes('claude_spark'), 'Removed claude_spark sculpture should not appear in bundle');
});

test('preferences normalize and persist cleanly in isolated data dir', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-borealis-test-'));
  const prevEnv = process.env.CODEX_BOREALIS_DATA_DIR;
  process.env.CODEX_BOREALIS_DATA_DIR = tmpDir;
  try {
    const saved = savePrefs({
      preset: 'deep_night',
      polarity: 'light',
      orbMode: 'static',
      fps: '30',
      idlePause: true,
      sound: false,
      ambientFx: false,
      actionOrb: false,
      celebrate: false,
      hourChime: false,
      width: 9999,
    });
    assert.equal(saved.preset, 'deep_night');
    assert.equal(saved.polarity, 'light');
    assert.equal(saved.orbMode, 'static');
    assert.equal(saved.fps, '30');
    assert.equal(saved.idlePause, true);
    assert.equal(saved.sound, false);
    assert.equal(saved.ambientFx, false);
    assert.equal(saved.actionOrb, false);
    assert.equal(saved.celebrate, false);
    assert.equal(saved.hourChime, false);
    assert.equal(saved.width, 960);

    const reloaded = loadPrefs();
    assert.deepEqual(reloaded, saved);
    assert.equal(normalizePrefs({ preset: 'invalid', polarity: 'bad', orbMode: 'bad', fps: '999' }).preset, 'terracotta');
    assert.equal(normalizePrefs({ polarity: 'bad' }).polarity, 'auto');
    assert.equal(normalizePrefs({ orbMode: 'bad' }).orbMode, 'velvet3d');
    assert.equal(normalizePrefs({ preset: 'invalid', fps: '999' }).fps, 'full');
  } finally {
    if (prevEnv === undefined) delete process.env.CODEX_BOREALIS_DATA_DIR;
    else process.env.CODEX_BOREALIS_DATA_DIR = prevEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// Synthetic fixtures only. Never paste account payloads or session filenames here.
test('rate limits and usage payload normalization works dynamically', () => {
  const rl = normalizeRateLimitsPayload({
    rateLimits: {
      primary: { usedPercent: 12.5, windowDurationMins: 300, resetsAt: Date.UTC(2000, 0, 3) / 1000 },
      secondary: { usedPercent: 25.0, windowDurationMins: 10080, resetsAt: Date.UTC(2000, 0, 9) / 1000 },
    },
  });
  assert.equal(rl.windows.length, 2);
  assert.equal(rl.windows[0].left, 87.5);
  assert.equal(rl.windows[1].minutes, 10080);

  const usage = normalizeUsagePayload({
    summary: { lifetimeTokens: 3000, peakDailyTokens: 2000, currentStreakDays: 2, longestStreakDays: 2, longestRunningTurnSec: 60 },
    dailyUsageBuckets: [
      { startDate: '2000-01-01', tokens: 1000 },
      { startDate: '2000-01-02', tokens: 2000 },
    ],
  });
  assert.equal(usage.lifetimeTokens, 3000);
  assert.equal(usage.summary.currentStreakDays, 2);
  assert.equal(usage.daily.length, 2);

  // Verify local session filename cadence parser without reading file contents
  const tmpSess = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-borealis-sess-'));
  try {
    const sub = path.join(tmpSess, '2000', '01', '02');
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(path.join(sub, 'rollout-2000-01-02T08-00-00-abc.jsonl'), '');
    fs.writeFileSync(path.join(sub, 'rollout-2000-01-02T14-00-00-def.jsonl'), '');
    fs.writeFileSync(path.join(sub, 'rollout-2000-01-02T20-00-00-ghi.jsonl'), '');
    const act = scanLocalSessionActivity(tmpSess, 365, new Date(2000, 0, 2));
    assert.equal(act.totalSessions, 3);
    assert.equal(act.sessionsByDate['2000-01-02'], 3);
    assert.deepEqual(act.slotsByDate['2000-01-02'], [1, 1, 1, 0]);
  } finally {
    fs.rmSync(tmpSess, { recursive: true, force: true });
  }
});

test('repository contains no hardcoded personal paths or redistributed OpenAI icon files', () => {
  const checkPaths = (content, file) => {
    const normalized = content.replace(/[\\/]+/g, '/');
    assert.doesNotMatch(normalized, /(?:[a-z]:\/(?:users|documents and settings)|\/(?:home|users))\/[^/\s'"]+/i, 'User profile path in ' + file);
    assert.doesNotMatch(normalized, /[a-z]:\/codex[-_][\w.-]+/i, 'Machine-specific project directory in ' + file);
  };
  const checkDirs = ['bin', 'src', 'tests'];
  for (const dir of checkDirs) {
    const abs = path.join(REPO_ROOT, dir);
    const walk = (d) => {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) walk(full);
        else {
          const content = fs.readFileSync(full, 'utf8');
          checkPaths(content, full);
        }
      }
    };
    walk(abs);
  }
  const rootScripts = ['Start-Borealis.cmd', 'Stop-Borealis.cmd'];
  for (const name of rootScripts) {
    const content = fs.readFileSync(path.join(REPO_ROOT, name), 'utf8');
    checkPaths(content, name);
  }
  const vendorAssets = fs.readdirSync(path.join(REPO_ROOT, 'vendor', 'borealis', 'assets'));
  assert.ok(!vendorAssets.some((f) => f.toLowerCase().includes('square44')), 'No OpenAI app icons in vendor/');
});

// Synthetic dates only. No account or local session access.
test('30 days includes today, excludes older peaks, and returns 0 for an empty session range', () => {
  const view = buildUsageWindow({
    tokens: 10020, sessions: 12, sessionsByDate: { '2026-11-17': 12 },
    summary: { peakDailyTokens: 9000 },
    daily: [
      { date: '2026-11-17', tokens: 9000 },
      { date: '2026-11-26', tokens: 1000 },
      { date: '2026-11-27', tokens: 14 },
      { date: '2026-12-26', tokens: 6 },
    ],
  }, '30d', new Date(2026, 11, 26, 0, 1));
  assert.equal(view.cells.length, 30);
  assert.equal(new Set(view.cells.map(c => c.day.iso)).size, 30);
  assert.equal(view.cells[0].day.iso, '2026-11-27');
  assert.equal(view.cells.at(-1).day.iso, '2026-12-26');
  assert.equal(view.winTok, 20);
  assert.equal(view.peak.tokens, 14);
  assert.equal(view.winSes, 0);
  assert.equal(view.activeDays, 2);
});

test('7 days counts each date once even with four slots and across New Year', () => {
  const stats = {
    daily: [{ date: '2025-12-28', tokens: 700 }, { date: '2025-12-29', tokens: 42 }],
    sessionsByDate: { '2026-01-01': 6, '2026-01-05': 19 },
    slotsByDate: { '2026-01-01': [2, 3, 1, 0] },
  };
  const v = buildUsageWindow(stats, '7d', new Date(2026, 0, 4));
  assert.equal(v.cells.length, 28);
  assert.deepEqual([v.winTok, v.winSes, v.maxSlotSes, v.activeDays, v.peak.tokens], [42, 6, 3, 2, 42]);
  assert.deepEqual(v.cells.filter(c => c.day.iso === '2026-01-01').map(c => c.day.counts[c.slot]), [2, 3, 1, 0]);
});

test('26-week calendar aligns Monday through Sunday without counting future dates', () => {
  const v = buildUsageWindow({ daily: [{ date: '2026-12-22', tokens: 99 }] }, '26w', new Date(2026, 11, 21));
  assert.equal(v.cells.length, 182);
  assert.equal(v.cells[25].day.iso, '2026-12-21');
  assert.equal(v.cells.filter(c => !c.day).length, 6);
  assert.equal(v.winTok, 0);
  assert.equal(v.peak, null);
  assert.equal(buildUsageWindow({}, '26w', new Date(2026, 11, 27)).cells.filter(c => c.day).length, 182);
});

test('an absent account response is distinct from a real zero', () => {
  assert.equal(normalizeRateLimitsPayload({}), null);
  assert.equal(normalizeUsagePayload({}), null);
  assert.equal(normalizeUsagePayload({ summary: { lifetimeTokens: 0 } }).lifetimeTokens, 0);
  assert.equal(buildUsageWindow({tokens: null}, '7d').hasDaily, false);
  assert.equal(buildUsageWindow({tokens: 0}, '7d').hasDaily, true);
});

test('quota and account usage have independent timestamps and stale states', () => {
  const model = {
    rateLimits: { windows: [], fetchedAt: 200, stale: false },
    usage: { daily: [], lifetimeTokens: 30, fetchedAt: 100, stale: true },
  };
  CodexBorealisDaemon.prototype._rebuildStats.call(model);
  assert.equal(statsCaption(model.stats, true, String), '更新 · 200');
  assert.equal(statsCaption(model.stats, false, String), '缓存 · 100');
  model.usage = null;
  CodexBorealisDaemon.prototype._rebuildStats.call(model);
  assert.equal(statsCaption(model.stats, false, String), '等待同步');
  assert.equal(model.stats.tokens, null);
});

test('repeated refreshes share requests without dropping a pending manual usage refresh', async () => {
  const calls = [];
  const model = { async _fetchStats(force) { calls.push(force); } };
  const refresh = CodexBorealisDaemon.prototype._refreshStats.bind(model);
  model._refreshStats = refresh;
  await Promise.all([refresh(false), refresh(true), refresh(true)]);
  assert.deepEqual(calls, [false, true]);
  await Promise.all([refresh(true), refresh(true)]);
  assert.deepEqual(calls, [false, true, true]);
});
