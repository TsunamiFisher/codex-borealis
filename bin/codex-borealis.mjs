#!/usr/bin/env node
// GPL-3.0-only • Windows public beta
import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { APP_VERSION, RUNTIME_GLOBAL_KEY, getRuntimePaths, loadPrefs } from '../src/host/config.mjs';
import { CdpSession, isTargetCodexPage, listLocalCdpPages, parsePort } from '../src/host/cdp-client.mjs';
import { CodexBorealisDaemon } from '../src/host/daemon.mjs';
import { CLI_ENTRY, findActiveReachablePort, launchCodexDesktop, spawnDetachedProcess } from '../src/host/launcher.mjs';
import { listenControl, command, requestStop } from '../src/host/control.mjs';

async function queryLiveWindow(port) {
  const active = await findActiveReachablePort(port);
  if (!active) return null;
  const pages = (await listLocalCdpPages(active.port)).filter(isTargetCodexPage);
  for (const p of pages) {
    const session = new CdpSession(p.webSocketDebuggerUrl);
    try {
      await session.connect(3000);
      const info = await session.evaluate('window[' + JSON.stringify(RUNTIME_GLOBAL_KEY) + ']?.info?.() || null', { timeoutMs: 3000 });
      if (info) return { port: active.port, source: active.source, info };
    } catch {} finally { session.close(); }
  }
  return { port: active.port, source: active.source, info: null };
}

async function startDaemon(port) {
  const existing = await command();
  const target = await findActiveReachablePort(port);
  if (!target) throw new Error('No accessible Codex window. Save work, fully exit Codex and use Start-Borealis.cmd.');
  if (existing && existing.version !== APP_VERSION) throw new Error('Stop the previous Borealis version before starting this build.');
  if (!existing) {
    const old = await queryLiveWindow(target.port);
    if (old?.info) throw new Error('An earlier Borealis session is loaded. Stop it with its own Stop-Borealis.cmd first.');
  }
  const child = existing || spawnDetachedProcess(process.execPath, [CLI_ENTRY, 'daemon', '--port', String(target.port)], { windowsHide: true });
  if (!child.pid) throw new Error('Borealis could not start.');
  const deadline = Date.now() + 18000;
  let owner, live;
  do {
    await delay(350);
    owner = await command();
    if (!owner || owner.closing) continue;
    live = await queryLiveWindow(target.port);
    const info = live?.info;
    if (info?.ownerPid !== owner.pid || info.version !== APP_VERSION) continue;
    if (info.error || !info.enabled) break;
    if (info.shell?.dock || info.active) {
      return { ok: true, version: APP_VERSION, alreadyRunning: !!existing, pid: owner.pid, attached: true };
    }
  } while (Date.now() < deadline);
  if (!existing && owner?.pid === child.pid && !owner.closing) await requestStop(owner);
  throw new Error(live?.info?.error || (live?.info?.enabled === false ? 'Borealis is paused. Press Alt+Shift+B to enable.' : 'Borealis could not verify attachment to Codex.'));
}

async function main() {
  const [cmd = 'status', ...args] = process.argv.slice(2);
  const port = args.length ? parsePort(args[1]) : null;
  if (args.length && (args.length !== 2 || args[0] !== '--port' || !port)) throw new Error('Expected --port 1024..65535');
  if (cmd === 'daemon') {
    const daemon = new CodexBorealisDaemon({ port });
    const server = await listenControl(() => daemon.stop());
    server.once('close', () => process.exit(0));
    const shutdown = () => daemon.stop().finally(() => server.close());
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    try { await daemon.start(); }
    catch (err) { console.error(err.message); await daemon.stop(); process.exit(1); }
    return;
  }
  if (cmd === 'status') {
    const owner = await command();
    let state = null;
    try { state = JSON.parse(fs.readFileSync(getRuntimePaths().stateFile, 'utf8')); } catch {}
    return { version: APP_VERSION, running: !!owner, pid: owner?.pid || null, state, savedPrefs: loadPrefs(), live: await queryLiveWindow(port) };
  }
  if (cmd === 'stop' || cmd === 'restart') {
    const owner = await command();
    if (!owner && (await queryLiveWindow(port))?.info) throw new Error('Unmanaged or older Borealis session. Use the matching Stop script. No process was killed.');
    const stopped = await requestStop(owner);
    if (cmd === 'stop') return stopped;
  }
  if (cmd === 'launch') {
    const app = await launchCodexDesktop({ port });
    if (!app.ok) throw new Error(app.error);
    return startDaemon(app.port);
  }
  if (cmd === 'start' || cmd === 'restart') return startDaemon(port);
  throw new Error('Usage: codex-borealis launch|start|stop|restart|status [--port N]');
}
main().then(res => { if (res) console.log(JSON.stringify(res, null, 2)); }).catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
