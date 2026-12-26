// GPL-3.0-only. All CLI failure paths run in an isolated child with fake processes and no network.
import test from 'node:test';
import { desktopProcessQuery } from '../src/host/launcher.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { command, listenControl, requestStop } from '../src/host/control.mjs';
import { APP_VERSION } from '../src/host/config.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'borealis-cli-'));
const cli = fileURLToPath(new URL('../bin/codex-borealis.mjs', import.meta.url));
const previous = process.env.CODEX_BOREALIS_DATA_DIR;
process.env.CODEX_BOREALIS_DATA_DIR = dir;
test.after(() => {
  if (previous === undefined) delete process.env.CODEX_BOREALIS_DATA_DIR;
  else process.env.CODEX_BOREALIS_DATA_DIR = previous;
  fs.rmSync(dir, { recursive:true, force:true });
});

test('stop request must match this daemon instance, even if PID matches', async () => {
  let calls = 0;
  const server = await listenControl(async () => { calls++; });
  try {
    const owner = await command();
    assert.equal(owner.version, APP_VERSION);
    assert.equal(owner.pid, process.pid);
    const invalid = await command('stop','wrong-instance');
    assert.equal(invalid.ok,false);
    assert.equal(calls,0);
    const closed = once(server,'close');
    const result = await requestStop(owner);
    assert.equal(result.stoppedPid,process.pid);
    await closed;
    assert.equal(calls,1);
    assert.equal(await command(),null);
  } finally { if (server.listening) server.close(); }
});

function simulated(cmd) {
  const stub = path.join(dir,'isolated.mjs');
  fs.writeFileSync(stub, [
    "import cp from 'node:child_process';",
    "import { syncBuiltinESMExports } from 'node:module';",
    "cp.spawn=()=>({pid:7654321,unref(){}});",
    "cp.execFileSync=()=>{throw Error('Unexpected child')};",
    "syncBuiltinESMExports();",
    "globalThis.fetch=async()=>({ok:true,json:async()=>[]});",
    "let now=Date.now();Date.now=()=>now+=50000;",
    "process.kill=()=>{process.exit(91)};"
  ].join('\n'));
  return spawnSync(process.execPath,['--import',pathToFileURL(stub).href,cli,cmd],{
    encoding:'utf8',timeout:12000,windowsHide:true,
    env:{...process.env,HOME:dir,USERPROFILE:dir,APPDATA:dir,CODEX_DESKTOP_BIN:process.execPath}
  });
}

test('unreachable desktop and absent target fail without a success report', () => {
  for (const cmd of ['launch','start']) {
    const r = simulated(cmd);
    assert.equal(r.status,1,r.stderr);
    assert.match(r.stderr,/accessible (Codex )?window/);
    assert.doesNotMatch(r.stdout,/"ok": true/);
  }
});

test('a stale PID never triggers any process signal', () => {
  fs.writeFileSync(path.join(dir,'daemon.pid'),'7654321');
  const r = simulated('stop');
  assert.equal(r.status,0,r.stderr);
  assert.equal(JSON.parse(r.stdout).stoppedPid,null);
});

test('package version, local notices and runtime agree', () => {
  const read = name => fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
  assert.equal(JSON.parse(read('package.json')).version,APP_VERSION);
  assert.match(read('OFL-GoogleSansFlex.txt'),/SIL OPEN FONT LICENSE/);
  for (const file of ['LICENSE-Three.txt','LICENSE-ContextViewer.txt']) assert.match(read(file),/Permission is hereby granted/);
});

test('Windows launch guard ignores the app-server, renderers and debug sessions', {skip:process.platform!=='win32'}, () => {
  // Run the production filter against synthetic process rows only.
  const script = String.raw`
    $ErrorActionPreference = 'Stop'
    function Get-CimInstance {
      param($Class, $Filter)
      [pscustomobject]@{ExecutablePath=$exe; CommandLine=$cmd; ProcessId=777}
    }
    function Probe($exe,$cmd) { [bool](${desktopProcessQuery}) }
    $base = 'C:\WindowsApps\OpenAI.Codex_123\app'
    Probe "$base\resources\codex.exe" 'codex.exe app-server'
    Probe "$base\ChatGPT.exe" 'ChatGPT.exe --type=renderer'
    Probe "$base\Codex.exe" 'Codex.exe --remote-debugging-port=9222'
    Probe "$base\ChatGPT.exe" 'ChatGPT.exe --remote-debugging-port 9222'
    Probe "$base\ChatGPT.exe" 'ChatGPT.exe'
    Probe "$base\Codex.exe" 'Codex.exe'
    Probe 'C:\Apps\OpenAI Codex\Codex.exe' 'Codex.exe'
    Probe 'C:\Apps\Codex\Codex.exe' 'Codex.exe'
  `;
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\s+/),Array(4).fill('False').concat(Array(4).fill('True')));
});

test('both READMEs link to the release, a working gallery and the same version', () => {
  const read = name => fs.readFileSync(new URL('../'+name,import.meta.url));
  const media = ['hero-demo','preview-home-light','preview-home-dark','preview-thread-dock'];
  for (const name of ['README.md','README.zh-CN.md']) {
    const md = read(name).toString();
    assert.ok(md.includes('version-'+APP_VERSION.replaceAll('-','--')+'-'));
    assert.ok(md.includes('(./CHANGELOG.md)'));
    for (const file of media) assert.ok(md.includes('src="./docs/media/'+file+'.webp"'));
    for (const [,link] of md.matchAll(/(?:src="|\]\()([^")\n]+)[")]/g)) {
      if (!/^(https?:|#)/.test(link)) assert.ok(read(link.split('#')[0]).length,link);
    }
  }
  const b = read('docs/media/hero-demo.webp');
  assert.equal(b.toString('ascii',0,4),'RIFF');
  assert.equal(b.readUInt32LE(4)+8,b.length);
  assert.equal(b.toString('ascii',8,16),'WEBPVP8X');
  assert.equal(b[20] & 2,2,'animated WebP required');
  let frames=0, pos=12;
  while (pos < b.length) {
    const size=b.readUInt32LE(pos+4);
    if (b.toString('ascii',pos,pos+4)==='ANMF') frames++;
    pos+=8+size+(size%2);
  }
  assert.equal(pos,b.length);
  assert.ok(frames>1,'missing demo frames');
});
