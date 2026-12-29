// GPL-3.0-only. All CLI failure paths run in an isolated child with fake processes and no network.
import test from 'node:test';
import { desktopProcessQuery } from '../src/host/launcher.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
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

test('installer maintenance stops only its own daemon, even for matching versions', async () => {
  const fake=path.join(dir,'other','src','host');
  fs.mkdirSync(fake,{recursive:true});
  for (const file of ['config.mjs','control.mjs']) {
    fs.copyFileSync(new URL('../src/host/'+file,import.meta.url),path.join(fake,file));
  }
  const other=await import(pathToFileURL(path.join(fake,'control.mjs')).href);
  let calls=0;
  const run=async () => JSON.parse((await promisify(execFile)(process.execPath,[cli,'maintenance-stop'],{
    windowsHide:true,encoding:'utf8',timeout:15000
  })).stdout);
  const foreign=await other.listenControl(async()=>{calls++;});
  try {
    assert.equal((await run()).stoppedPid,null);
    assert.equal(calls,0);
  } finally { await new Promise(resolve=>foreign.close(resolve)); }
  const own=await listenControl(async()=>{calls++;});
  try {
    assert.equal((await run()).stoppedPid,process.pid);
    assert.equal(calls,1);
  } finally { if (own.listening) own.close(); }
});

test('diagnose only prints fixed connection hints, even for stale or private state', async () => {
  const stateFile = path.join(dir,'state.json');
  const run = async () => {
    const {stdout,stderr} = await promisify(execFile)(process.execPath,[cli,'diagnose'],{
      windowsHide:true,encoding:'utf8',timeout:10000
    });
    assert.equal(stderr,'');
    return stdout.trim();
  };
  assert.equal(await run(),'stopped');
  const server = await listenControl(async()=>{ throw Error('probe must not stop the daemon'); });
  try {
    const state = {version:APP_VERSION,pid:process.pid,port:52221,private:'private-sample'};
    for (const [status,expected] of [['waiting','waiting'],['attached','attached'],['private-details','unknown']]) {
      fs.writeFileSync(stateFile,JSON.stringify({...state,status}));
      assert.equal(await run(),expected);
    }
    fs.writeFileSync(stateFile,JSON.stringify({...state,pid:0,status:'attached'}));
    assert.equal(await run(),'unknown');
    fs.writeFileSync(stateFile,'{');
    assert.equal(await run(),'unknown');
  } finally {
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(stateFile,{force:true});
  }
});

test('verification compiles the UI without starting Codex or writing preferences', () => {
  const before=fs.readdirSync(dir);
  const r=spawnSync(process.execPath,[cli,'verify'],{windowsHide:true,encoding:'utf8',timeout:10000});
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.stdout.trim(),APP_VERSION);
  assert.deepEqual(fs.readdirSync(dir),before);
});

test('unreachable desktop and absent target fail without a success report', () => {
  for (const cmd of ['launch','login','start']) {
    const r = simulated(cmd);
    assert.equal(r.status,1,r.stderr);
    assert.match(r.stderr,/accessible (Codex )?window/);
    assert.doesNotMatch(r.stdout,/"ok": true/);
  }
});

test('login reuses a late Prism window without launching Codex twice', () => {
  const launcher = new URL('../src/host/launcher.mjs',import.meta.url).href;
  const profile = path.join(dir, 'sign-in');
  const prism = path.join(profile, '.codex-prism');
  fs.mkdirSync(prism,{recursive:true});
  const source = [
    "import cp from 'node:child_process';",
    "import fs from 'node:fs';",
    "import { syncBuiltinESMExports } from 'node:module';",
    "let launches=0;",
    "cp.execFileSync=()=>{throw Error('Unexpected child')};",
    "cp.spawn=()=>{launches++;fs.writeFileSync(process.env.TEST_STATE,JSON.stringify({port:15991}));return {pid:12345,unref(){}}};",
    "syncBuiltinESMExports();",
    "const page={type:'page',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:15991/devtools/page/fixture'};",
    "globalThis.fetch=async url=>({ok:true,json:async()=>new URL(url).port==='15991'?[page]:[]});",
    "const {launchCodexDesktop}=await import("+JSON.stringify(launcher)+");",
    "const result=await launchCodexDesktop({signIn:true});",
    "console.log(JSON.stringify({launches,...result}));",
  ].join('\n');
  const result=spawnSync(process.execPath,['--input-type=module','-e',source],{
    encoding:'utf8',windowsHide:true,timeout:10000,
    env:{...process.env,HOME:profile,USERPROFILE:profile,APPDATA:profile,CODEX_DESKTOP_BIN:process.execPath,
      CODEX_BOREALIS_CDP_PORT:'',CODEX_BOREALIS_DATA_DIR:path.join(profile,'state'),TEST_STATE:path.join(prism,'state.json')}
  });
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{launches:1,ok:true,reused:true,port:15991,source:'codex-prism'});
});

test('a running desktop is left open while sign-in waits for a verified window', {skip:process.platform!=='win32'}, () => {
  const launcher = new URL('../src/host/launcher.mjs', import.meta.url).href;
  const profile = path.join(dir, 'running-desktop');
  const prism = path.join(profile, '.codex-prism');
  fs.mkdirSync(prism,{recursive:true});
  const source = [
    "import cp from 'node:child_process';",
    "import fs from 'node:fs';",
    "import {syncBuiltinESMExports} from 'node:module';",
    "cp.execFileSync=()=> '1234'; cp.spawn=process.kill=()=>process.exit(91);",
    "syncBuiltinESMExports();",
    "let now=0;Date.now=()=>now;",
    "globalThis.setTimeout=(fn,ms)=>{if(ms===800){now+=ms;queueMicrotask(fn)}return 0};",
    "const page={type:'page',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:15992/devtools/page/fixture'};",
    "globalThis.fetch=async url=>({ok:true,json:async()=>new URL(url).port==='15992' && now>=22400?[page]:[]});",
    "const {launchCodexDesktop}=await import("+JSON.stringify(launcher)+");",
    "const manual=await launchCodexDesktop();const first=now;",
    "const timeout=await launchCodexDesktop({signIn:true});const second=now;",
    "fs.writeFileSync(process.env.TEST_STATE,JSON.stringify({port:15992}));",
    "const late=await launchCodexDesktop({signIn:true});",
    "const fixed=await launchCodexDesktop({signIn:true,port:15993});",
    "console.log(JSON.stringify({manual:manual.code,first,timeout:timeout.code,second,late,fixed:fixed.code}));",
  ].join('\n');
  const result=spawnSync(process.execPath,['--input-type=module','-e',source],{
    encoding:'utf8',windowsHide:true,timeout:10000,
    env:{...process.env,HOME:profile,USERPROFILE:profile,APPDATA:profile,CODEX_BOREALIS_CDP_PORT:'',
      CODEX_BOREALIS_DATA_DIR:path.join(profile,'state'),TEST_STATE:path.join(prism,'state.json')}
  });
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{
    manual:'codex_running_without_cdp',first:0,timeout:'codex_running_without_cdp',second:20000,
    late:{ok:true,reused:true,port:15992,source:'codex-prism'},fixed:'codex_running_without_cdp'
  });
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
    for (const suffix of ['Setup.exe','Windows.zip']) {
      const asset = 'Codex-Borealis-'+APP_VERSION+'-'+suffix;
      assert.ok(md.includes('/releases/download/v'+APP_VERSION+'/'+asset+')'),asset);
    }
    assert.ok(md.includes('Check-Borealis.cmd'));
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
