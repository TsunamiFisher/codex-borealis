// GPL-3.0-only • Job-Object-safe detached process & standalone Codex Desktop launcher.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getRuntimePaths } from './config.mjs';
import { discoverCdpCandidates, isTargetCodexPage, listLocalCdpPages, parsePort } from './cdp-client.mjs';

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), '..', '..');
export const CLI_ENTRY = path.join(REPO_ROOT, 'bin', 'codex-borealis.mjs');

export function quoteWindowsArg(arg) {
  const s = String(arg ?? '');
  if (s.length > 0 && !/[\s"]/.test(s)) return s;
  let out = '"';
  let backslashes = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      backslashes += 1;
    } else if (ch === '"') {
      out += '\\'.repeat(backslashes * 2 + 1) + '"';
      backslashes = 0;
    } else {
      if (backslashes > 0) {
        out += '\\'.repeat(backslashes);
        backslashes = 0;
      }
      out += ch;
    }
  }
  if (backslashes > 0) out += '\\'.repeat(backslashes * 2);
  out += '"';
  return out;
}

export function buildWindowsCommandLine(executable, args = []) {
  const exe = String(executable ?? '').replace(/"/g, '');
  return [`"${exe}"`, ...args.map((a) => quoteWindowsArg(a))].join(' ');
}

export function spawnDetachedProcess(executable, args = [], { cwd = undefined, windowsHide = true } = {}) {
  const hasCustomEnv = Boolean(
    process.env.CODEX_BOREALIS_DATA_DIR || process.env.CODEX_BIN || process.env.CODEX_DESKTOP_BIN
  );

  if (process.platform === 'win32' && !hasCustomEnv) {
    try {
      const cmdLine = buildWindowsCommandLine(executable, args);
      const psScript = [
        '$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]$env:CB_DETACH_SHOW }',
        '$a = @{ CommandLine = $env:CB_DETACH_CMD; ProcessStartupInformation = $si }',
        'if ($env:CB_DETACH_CWD) { $a.CurrentDirectory = $env:CB_DETACH_CWD }',
        '$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments $a',
        'Write-Output "$($r.ReturnValue):$($r.ProcessId)"',
      ].join('; ');
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
        env: {
          ...process.env,
          CB_DETACH_CMD: cmdLine,
          CB_DETACH_CWD: cwd || '',
          CB_DETACH_SHOW: windowsHide ? '0' : '1',
        },
      }).trim();
      const match = out.match(/(?:^|\r?\n)0:(\d+)$/);
      if (match) {
        const pid = Number(match[1]);
        if (Number.isInteger(pid) && pid > 0) return { pid, mode: 'win32-cim' };
      }
    } catch {}
  }

  const child = spawn(executable, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide,
    ...(cwd ? { cwd } : {}),
  });
  child.unref();
  return { pid: child.pid ?? null, mode: 'spawn' };
}

export function findFreeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => {
        if (port >= 1024 && port <= 65535) resolve(port);
        else reject(new Error('Unable to allocate loopback port'));
      });
    });
  });
}

export function resolveCodexDesktopBinary() {
  if (process.env.CODEX_DESKTOP_BIN && fs.existsSync(process.env.CODEX_DESKTOP_BIN)) {
    return { exe: process.env.CODEX_DESKTOP_BIN, source: 'env' };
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
        const chatgptExe = path.join(installLoc, 'app', 'ChatGPT.exe');
        const codexExe = path.join(installLoc, 'app', 'Codex.exe');
        const exe = fs.existsSync(chatgptExe) ? chatgptExe : fs.existsSync(codexExe) ? codexExe : null;
        if (exe) return { exe, installLoc, source: 'msix' };
      }
    } catch {}

    const localPrograms = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs');
    const candidates = [
      path.join(localPrograms, 'Codex', 'Codex.exe'),
      path.join(localPrograms, 'OpenAI Codex', 'Codex.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Codex', 'Codex.exe'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return { exe: c, source: 'standalone' };
    }
    return null;
  }

  if (process.platform === 'darwin') {
    for (const c of ['/Applications/Codex.app/Contents/MacOS/Codex', '/Applications/ChatGPT.app/Contents/MacOS/ChatGPT']) {
      if (fs.existsSync(c)) return { exe: c, source: 'app-bundle' };
    }
    return null;
  }

  for (const c of ['/usr/bin/codex-desktop', '/opt/Codex/codex', '/usr/lib/codex/codex']) {
    if (fs.existsSync(c)) return { exe: c, source: 'linux' };
  }
  return null;
}

export function writeLauncherCdpState(port, pid = null) {
  const { cdpFile } = getRuntimePaths();
  const payload = { port, pid, host: '127.0.0.1', startedAt: new Date().toISOString() };
  const tmp = `${cdpFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmp, cdpFile);
}

export async function isCodexCdpReachable(port) {
  const valid = parsePort(port);
  if (!valid) return false;
  const pages = await listLocalCdpPages(valid);
  return pages.some(isTargetCodexPage);
}

export async function findActiveReachablePort(explicitPort = null) {
  for (const c of discoverCdpCandidates(explicitPort)) {
    if (await isCodexCdpReachable(c.port)) return c;
  }
  return null;
}

// Only probe registered loopback endpoints. A stale port must not add a
// separate 2.5 s timeout per launcher to the Windows sign-in deadline.
async function findLoginPort(port) {
  const candidates = discoverCdpCandidates(port);
  if (port || process.env.CODEX_BOREALIS_CDP_PORT) {
    const first = candidates.find(c => c.source === 'explicit');
    return first && await isCodexCdpReachable(first.port) ? first : null;
  }
  const ready = await Promise.all(candidates.map(c => isCodexCdpReachable(c.port)));
  return candidates.find((_, i) => ready[i]) || null;
}

// Match the desktop entry points above. The bundled CLI uses the same
// executable name in app\resources, and renderers lack the main window's flags.
export const desktopProcessQuery = String.raw`
  Get-CimInstance Win32_Process -Filter "Name='Codex.exe' OR Name='ChatGPT.exe'" |
    Where-Object {
      $_.ExecutablePath -match '\\(OpenAI\.Codex[^\\]*\\app\\(ChatGPT|Codex)|(OpenAI )?Codex\\Codex)\.exe$' -and
      $_.CommandLine -and
      $_.CommandLine -notmatch '(^|[\s"])--(type|remote-debugging-port)([=\s"]|$)'
    } | Select-Object -First 1 -ExpandProperty ProcessId
`;

export function hasRunningCodexWithoutCdp() {
  if (process.platform !== 'win32') return false;
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', desktopProcessQuery], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
    }).trim();
    return /^\d+$/.test(out);
  } catch {
    return false;
  }
}

export async function launchCodexDesktop({ port = null, signIn = false } = {}) {
  const existing = await (signIn ? findLoginPort(port) : findActiveReachablePort(port));
  if (existing) return { ok: true, reused: true, port: existing.port, source: existing.source };

  if (hasRunningCodexWithoutCdp()) {
    // The normal main process may appear before another sign-in item writes
    // its port. Never restart, close, or launch over the existing session.
    if (signIn) {
      const until = Date.now() + 20000;
      while (Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, 800));
        const ready = await findLoginPort(port);
        if (ready) return { ok: true, reused: true, port: ready.port, source: ready.source };
      }
    }
    return {
      ok: false,
      reused: false,
      code: 'codex_running_without_cdp',
      error: [
        'Codex Desktop is already running without a local debugging port (--remote-debugging-port).',
        'Please quit Codex Desktop completely (including the system tray icon) and run Start-Borealis.cmd again.',
        '检测到 Codex 桌面端已在普通模式下运行（未开启本地调试口）。请先彻底退出 Codex（包括右下角托盘图标），再重新运行 Start-Borealis.cmd。',
      ].join('\n'),
    };
  }

  const bin = resolveCodexDesktopBinary();
  if (!bin) {
    return {
      ok: false,
      reused: false,
      error: 'Codex Desktop not found. Set CODEX_DESKTOP_BIN or launch Codex with --remote-debugging-port=<port>.',
    };
  }

  // A second login item can finish starting Codex during desktop discovery.
  const sharedLogin = signIn && !port && !process.env.CODEX_BOREALIS_CDP_PORT;
  if (sharedLogin) {
    const ready = await findLoginPort();
    if (ready) return { ok: true, reused: true, port: ready.port, source: ready.source };
  }
  const chosenPort = parsePort(port) || (await findFreeLoopbackPort());
  const spawned = spawnDetachedProcess(
    bin.exe,
    [`--remote-debugging-port=${chosenPort}`, '--remote-debugging-address=127.0.0.1'],
    { windowsHide: false }
  );
  writeLauncherCdpState(chosenPort, spawned.pid);

  const deadline = Date.now() + (signIn ? 25000 : 12000);
  let polls = 0;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 400));
    if (await isCodexCdpReachable(chosenPort)) {
      return { ok: true, reused: false, port: chosenPort, pid: spawned.pid, source: bin.source, reachable: true };
    }
    // If another launcher won the single-instance race, reuse its validated
    // window. Never spawn a second time or override an explicitly chosen port.
    if (sharedLogin && ++polls % 3 === 0) {
      const ready = await findLoginPort();
      if (ready) return { ok: true, reused: true, port: ready.port, source: ready.source };
    }
  }
  return { ok: false, reachable: false, error: 'Codex did not expose an accessible window. Save work, fully quit Codex and retry Start-Borealis.cmd.' };
}
