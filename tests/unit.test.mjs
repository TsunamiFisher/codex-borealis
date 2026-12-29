import test from 'node:test';
import { buildMonetPalette, sampleWallpaperColors } from '../src/ui/wall-color.mjs';
import { buildUsageWindow, statsCaption, forecastHint } from '../src/ui/usage.mjs';
import { QuotaPace } from '../src/host/pace.mjs';
import { featuredCatalog, featuredFiles } from '../src/host/featured.mjs';
import { CodexBorealisDaemon } from '../src/host/daemon.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInjectedScript } from '../src/host/bundle.mjs';
import { DEFAULT_PREFS, loadPrefs, normalizePrefs, savePrefs } from '../src/host/config.mjs';
import { CodexAppServerClient, planName, normalizeRateLimitsPayload, normalizeUsagePayload, scanLocalSessionActivity } from '../src/host/app-server-client.mjs';
import {
  activeDesktopWallIds,
  folderToWallId,
  parseLibraryFoldersVdf,
  pictureMime,
  revalidateMediaRecord,
  scanWallpaperLibrary,
  selectedFolder,
  videoMime,
} from '../src/host/wallpaper.mjs';
import {
  decodeTexToRgb,
  decompressLz4Block,
  encodeRgbPng,
  extractScenePkgBackground,
  extractTexPayload,
} from '../src/host/scene-pkg.mjs';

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
    assert.equal(normalizePrefs({ preset: 'invalid', fps: '999' }).fps, '60');
    assert.equal(normalizePrefs({}).idlePause, true);
    assert.equal(normalizePrefs({}).quotaForecast, true);
    assert.equal(normalizePrefs({quotaForecast:false}).quotaForecast, false);
    assert.equal(normalizePrefs({}).hourChime, false);
    const existing = normalizePrefs({fps:'full', idlePause:false, hourChime:true});
    assert.deepEqual([existing.fps, existing.idlePause, existing.hourChime], ['full', false, true]);
  } finally {
    if (prevEnv === undefined) delete process.env.CODEX_BOREALIS_DATA_DIR;
    else process.env.CODEX_BOREALIS_DATA_DIR = prevEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// Synthetic fixtures only. Never paste account payloads or session filenames here.
test('plan names and benefits use only known fields from the Codex bucket', () => {
  for (const [name,display] of [['free','Free'],['go','Go'],['plus','Plus'],['Pro','Pro'],
    ['prolite','Pro Lite'],['promax','Pro Max'],['self_serve_business_usage_based','Business'],
    ['edu_plus','Edu Plus'],['unknown',null],['private-name',null],[null,null]]) {
    assert.equal(planName(name),display);
  }
  const daily={windowDurationMins:1440,usedPercent:0};
  const other={limitId:'other',planType:'plus',primary:daily};
  assert.equal(normalizeRateLimitsPayload({rateLimits:other,rateLimitsByLimitId:{other}}),null);
  const clean=normalizeRateLimitsPayload({
    accountId:'private-id',rateLimits:other,rateLimitUpsell:{message:'private-message'},
    rateLimitsByLimitId:{other,codex:{planType:'free',primary:daily,credits:{hasCredits:false,balance:'0.00'}}},
    rateLimitResetCredits:{availableCount:0,resets:[{id:'private-id'}]}
  });
  assert.equal(clean.plan,'Free');
  assert.deepEqual(clean.windows,[{minutes:1440,left:100,reset:null}]);
  assert.deepEqual(clean.credits,{balance:'0.00'});
  assert.equal(clean.resetCount,0);
  assert.doesNotMatch(JSON.stringify(clean),/private/);
  const unmetered=normalizeRateLimitsPayload({rate_limits:{plan_type:'pro',credits:{unlimited:true,balance:'0'}},
    rate_limit_reset_credits:{available_count:2}});
  assert.deepEqual(unmetered.credits,{unlimited:true});
  assert.equal(unmetered.resetCount,2);
  assert.deepEqual(unmetered.windows,[]);
  const partial=normalizeRateLimitsPayload({rateLimits:{planType:'plus',primary:{used_percent:null,window_minutes:300},
    secondary:{usedPercent:52,windowDurationMins:null},credits:{hasCredits:false,balance:null}},rateLimitResetCredits:{resets:[{}]}});
  assert.deepEqual(partial.windows,[]);
  assert.equal(partial.credits,null);
  assert.equal(partial.resetCount,null);
  assert.deepEqual(normalizeRateLimitsPayload({rateLimits:{credits:{hasCredits:true}}}).credits,{available:true});
});

test('account fallback never assumes a plan and ignores a late response from a previous login', async () => {
  const client=new CodexAppServerClient();
  client.ensureStarted=async()=>{};
  const calls=[];
  client._rpcRaw=async (method,params)=>{
    calls.push([method,params]);
    if (method==='account/rateLimits/read') throw new Error('no rate limit data');
    return {account:{type:'chatgpt',planType:'free',workspaceName:'private-workspace',email:'private-email'}};
  };
  const rl=await client.readRateLimits();
  assert.equal(rl.plan,'Free');
  assert.deepEqual(rl.windows,[]);
  assert.equal(rl.fetchedAt,null);
  assert.deepEqual(calls[1],['account/read',{refreshToken:false}]);
  assert.doesNotMatch(JSON.stringify(rl),/private/);
  client.lastUsage={lifetimeTokens:1};
  let complete;
  client._rpcRaw=()=>new Promise(resolve=>{complete=resolve;});
  const pending=client.readRateLimits();
  await Promise.resolve();
  client._onStdout(JSON.stringify({method:'account/updated',params:{}})+'\n');
  complete({rateLimits:{planType:'plus',credits:{balance:'12'}}});
  assert.equal((await pending).plan,undefined);
  assert.equal(client.lastUsage,null);
  assert.equal(client.lastRateLimits,null);
  client._rpcRaw=async()=>({account:{type:'apiKey'}});
  assert.equal((await client.readRateLimits()).plan,undefined);
  const epoch=client.accountEpoch;
  await client.readRateLimits();
  assert.equal(client.accountEpoch,epoch);
  client.dispose();
});

test('rolling changes keep known metadata only for the same account',async()=>{
  const client=new CodexAppServerClient();
  client.ensureStarted=async()=>{};
  const push=rateLimits=>client._onStdout(JSON.stringify({method:'account/rateLimits/updated',params:{rateLimits}})+'\n');
  client._rpcRaw=async()=>({accountId:'private-a',rateLimits:{planType:'pro',credits:{balance:'10'}},rateLimitResetCredits:{availableCount:2}});
  await client.readRateLimits();
  push({planType:null,credits:null,primary:{windowDurationMins:300,usedPercent:100}});
  assert.equal(client.lastRateLimits.plan,'Pro');
  assert.equal(client.lastRateLimits.resetCount,2);
  assert.equal(client.lastRateLimits.credits.balance,'10');
  assert.equal(client.lastRateLimits.windows[0].left,0);
  client.lastUsage={lifetimeTokens:22};
  client._rpcRaw=async()=>({accountId:'private-b',rateLimits:{planType:'pro'}});
  const next=await client.readRateLimits();
  assert.equal(client.lastUsage,null);
  assert.equal(next.resetCount,null);
  assert.equal(next.credits,null);
  assert.doesNotMatch(JSON.stringify(next),/private/);
  client.lastUsage={lifetimeTokens:23};
  push({planType:'free'});
  assert.equal(client.lastRateLimits.plan,'Free');
  assert.equal(client.lastUsage,null);
  client.dispose();
});

test('wallpaper colors keep muted cool and warm regions without exaggerating speckles', () => {
  const sky = [74, 87, 91, 255], light = [188, 173, 156, 255];
  const sample = (rgb, accent, accents) => {
    const data = Buffer.alloc(96 * 96 * 4);
    data.fill(Buffer.from(rgb));
    data.fill(Buffer.from(accent), 0, accents * 4);
    return sampleWallpaperColors(data);
  };
  const pair = sample(sky, light, 1200);
  assert.ok(pair.h > 175 && pair.h < 215);
  assert.ok(pair.h2 > 15 && pair.h2 < 45);
  assert.ok(pair.chroma > 0 && pair.chroma2 > 0);
  assert.equal(pair.flat, false);
  const gray = sample([101,102,101,255], [255,0,0,255], 8);
  assert.equal(gray.chroma, 0);
  assert.equal(gray.chroma2, 0);
  assert.equal(gray.flat, true);
  const single = sample(sky, [255,0,0,0], 1200);
  assert.equal(single.h, single.h2);
  assert.equal(sample(sky, [10,50,100,0], 8000).flat, true);
  const red = sample([235, 25, 30, 255], [235, 30, 25, 255], 4608);
  assert.ok(red.h < 5 || red.h > 355);
  assert.equal(red.h, red.h2);
  assert.equal(sampleWallpaperColors([]), null);
});

test('wallpaper accent stays legible against the actual palette stops', () => {
  const luminance = css => {
    if (css === '#ffffff') return 1;
    const [h, s, l] = css.match(/[\d.]+/g).map(Number);
    const channel = n => {
      const k = (n + h / 30) % 12;
      const v = l / 100 - s / 100 * Math.min(l / 100, 1 - l / 100) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
  };
  for (const mode of ['light','dark']) for (let h = 0; h < 360; h++) {
    for (const chroma of [0, 0.38, 1]) {
      const p = buildMonetPalette({h, chroma, h2:(h+165)%360, chroma2:chroma}, mode);
      const a = luminance(p.accent);
      for (const surface of ['bg','hi','gradA','gradB','gradC','sideA','sideB']) {
        const b = luminance(p[surface]);
        const ratio = (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05);
        assert.ok(ratio >= 4.5, mode+' '+h+' '+surface+' '+ratio);
      }
    }
  }
});

test('wallpapers opt in and accept only one supported local Steam project',()=>{
  assert.equal(normalizePrefs({}).wall,'flow');
  for(const rotate of [0,5,15,60,1440])assert.equal(normalizePrefs({wall:'gallery',rotate}).rotate,rotate);
  assert.equal(normalizePrefs({wall:'engine',rotate:1}).rotate,15);
  assert.equal(normalizePrefs({wall:'unknown'}).wall,'flow');
  const selection=(...files)=>({profile:{general:{wallpaperconfig:{selectedwallpapers:files.map(file=>({file}))}}}});
  const stem='D:/Steam/steamapps/workshop/content/431960/';
  const project=stem+'123/scene.pkg';
  assert.equal(selectedFolder(selection(project,project)),path.win32.dirname(path.win32.normalize(project)));
  assert.ok(selectedFolder(selection('D:/steamapps/common/wallpaper_engine/projects/defaultprojects/test/scene.pkg')));
  for (const files of [[],[project,stem+'999/scene.pkg'],[project,'//server/share/example'],[stem+'../123/a.pkg'],
    ['D:/Downloads/pic.jpg'],[stem+'123/alternate:stream'],[stem+'abc/test.pkg']])
    assert.equal(selectedFolder(selection(...files)),null);
  assert.equal(pictureMime(Buffer.from('ffd8ff','hex')),'jpeg');
  assert.equal(pictureMime(Buffer.from('89504e470d0a1a0a','hex')),'png');
  assert.equal(pictureMime(Buffer.from('GIF89a')),'gif');
  assert.equal(pictureMime(Buffer.from('RIFF0000WEBP')),'webp');
  assert.equal(pictureMime(Buffer.from('<svg></svg>')),null);
  assert.equal(videoMime(Buffer.from([0,0,0,24,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d]),'clip.mp4'),'video/mp4');
  assert.equal(videoMime(Buffer.from([0x1a,0x45,0xdf,0xa3,0,0,0,0,0,0,0,0]),'clip.webm'),'video/webm');
  assert.equal(videoMime(Buffer.from([0,0,0,24,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d]),'clip.webm'),null);
  assert.equal(videoMime(Buffer.from('not-a-video-file'),'clip.mp4'),null);

  // Extended Wallpaper Engine & aspect/Monet preferences normalize safely
  assert.equal(normalizePrefs({weMode:'pick',weId:'ws:12345',weVideo:true}).weId,'ws:12345');
  assert.equal(normalizePrefs({weMode:'rotate',weId:'my:我的壁纸',weVideo:false}).weMode,'rotate');
  assert.equal(normalizePrefs({weMode:'follow',weId:'def:demo_01'}).weId,'def:demo_01');
  assert.equal(normalizePrefs({weMode:'bogus'}).weMode,'pick');
  assert.equal(normalizePrefs({weGif:'true'}).weGif,false);
  assert.equal(normalizePrefs({weGif:true}).weGif,true);
  assert.equal(normalizePrefs({wallFit:'contain',wallPos:'top',wallScope:'extend'}).wallFit,'contain');
  assert.equal(normalizePrefs({wallFit:'contain',wallPos:'bottom',wallScope:'home'}).wallPos,'bottom');
  assert.equal(normalizePrefs({wallFit:'bad',wallPos:'bad',wallScope:'bad'}).wallScope,'tint');
  assert.equal(normalizePrefs({wallFit:'bad'}).wallFit,'cover');
  assert.equal(normalizePrefs({wallPos:'bad'}).wallPos,'center');
  for (const badId of ['ws:abc','ws:','def:..','def:.','my:a/b','my:a\\b','my:a:b','../etc','C:/Windows']) {
    assert.equal(normalizePrefs({weId:badId}).weId,null,'reject invalid weId: '+badId);
  }
  assert.deepEqual(
    parseLibraryFoldersVdf('"libraryfolders"{"0"{"path" "D:\\\\Steam"}"1" "E:\\\\SteamLib" "2"{"path" "//unc/share"}}'),
    ['D:\\Steam','E:\\SteamLib']
  );
  assert.equal(folderToWallId('D:\\Steam\\steamapps\\workshop\\content\\431960\\987654'), 'ws:987654');
  assert.equal(folderToWallId('D:\\Steam\\steamapps\\common\\wallpaper_engine\\projects\\myprojects\\CustomOne'), 'my:CustomOne');
  assert.deepEqual(
    activeDesktopWallIds(selection(project, stem + '999/video.mp4')),
    ['ws:123', 'ws:999']
  );
});

test('Wallpaper Engine library scanner discovers all downloaded items safely without leaking paths', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-borealis-we-'));
  try {
    const steamA = path.join(root, 'SteamA');
    const steamB = path.join(root, 'SteamB');
    const wsA = path.join(steamA, 'steamapps', 'workshop', 'content', '431960');
    const wsB = path.join(steamB, 'steamapps', 'workshop', 'content', '431960');
    const weDir = path.join(steamA, 'steamapps', 'common', 'wallpaper_engine');
    const defDir = path.join(weDir, 'projects', 'defaultprojects', 'builtin_scene');
    const myDir = path.join(weDir, 'projects', 'myprojects', 'my_clip');

    const vidDir = path.join(wsA, '10001');
    const gifDir = path.join(wsB, '20002');
    const evilDir = path.join(wsA, '30003');
    for (const d of [vidDir, gifDir, evilDir, defDir, myDir]) fs.mkdirSync(d, { recursive: true });

    const fakeJpg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(32, 1)]);
    const fakeGif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32, 2)]);
    const fakeMp4 = Buffer.concat([Buffer.from([0,0,0,24,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d]), Buffer.alloc(48, 3)]);

    // Secondary Steam library linked via libraryfolders.vdf
    fs.writeFileSync(
      path.join(steamA, 'steamapps', 'libraryfolders.vdf'),
      `"libraryfolders"\n{\n  "0" { "path" "${steamA.replace(/\\/g, '\\\\')}" }\n  "1" { "path" "${steamB.replace(/\\/g, '\\\\')}" }\n}\n`
    );
    // Secret file outside project folder to verify traversal defense
    fs.writeFileSync(path.join(wsA, 'outside.mp4'), fakeMp4);

    // 1. Workshop video + JPG preview
    fs.writeFileSync(path.join(vidDir, 'project.json'), JSON.stringify({ title: 'Neon Rain 4K', type: 'video', file: 'rain.mp4', preview: 'preview.jpg' }));
    fs.writeFileSync(path.join(vidDir, 'rain.mp4'), fakeMp4);
    fs.writeFileSync(path.join(vidDir, 'preview.jpg'), fakeJpg);

    // 2. Workshop scene on secondary Steam library + animated GIF preview
    fs.writeFileSync(path.join(gifDir, 'project.json'), JSON.stringify({ title: 'Sakura Shrine', type: 'scene', file: 'scene.json', preview: 'preview.gif' }));
    fs.writeFileSync(path.join(gifDir, 'preview.gif'), fakeGif);

    // 3. Path traversal attempt inside project.json must be rejected
    fs.writeFileSync(path.join(evilDir, 'project.json'), JSON.stringify({ title: 'Traversal', type: 'video', file: '../outside.mp4', preview: '../outside.mp4' }));

    // 3b. Hardlinked file (nlink > 1) must be rejected
    const linkDir = path.join(wsA, '40004');
    fs.mkdirSync(linkDir, { recursive: true });
    fs.writeFileSync(path.join(linkDir, 'project.json'), JSON.stringify({ title: 'Hardlink Test', type: 'video', file: 'linked.mp4' }));
    fs.linkSync(path.join(wsA, 'outside.mp4'), path.join(linkDir, 'linked.mp4'));

    // 3c. Broken JSON project must not abort scanning valid siblings
    const brokenDir = path.join(wsA, '50005');
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.writeFileSync(path.join(brokenDir, 'project.json'), '{not-valid-json');

    // 4. Custom myprojects video without preview (and missing type)
    fs.writeFileSync(path.join(myDir, 'project.json'), JSON.stringify({ title: 'Custom Loop', file: 'loop.mp4' }));
    fs.writeFileSync(path.join(myDir, 'loop.mp4'), fakeMp4);

    // 5. Built-in defaultprojects scene
    fs.writeFileSync(path.join(defDir, 'project.json'), JSON.stringify({ title: 'Built-in Forest', type: 'scene', file: 'scene.json', preview: 'preview.jpg' }));
    fs.writeFileSync(path.join(defDir, 'preview.jpg'), fakeJpg);

    // WE config.json referencing the workshop video
    fs.writeFileSync(
      path.join(weDir, 'config.json'),
      JSON.stringify({ user: { general: { wallpaperconfig: { selectedwallpapers: { Monitor0: { file: path.join(vidDir, 'project.json') } } } } } })
    );

    const aborted = await scanWallpaperLibrary({ steamRoots: [steamA], runningEngineDir: weDir, shouldAbort: () => true });
    assert.equal(aborted.state, 'aborted');
    assert.equal(aborted.items.length, 0);

    const lib = await scanWallpaperLibrary({ steamRoots: [steamA], runningEngineDir: weDir });
    assert.equal(lib.state, 'ready');
    assert.equal(lib.running, true);
    assert.equal(lib.activeId, 'ws:10001');
    assert.equal(lib.items.length, 4);
    assert.ok(!lib.index.has('ws:30003'), 'traversal-only project must be skipped');
    assert.ok(!lib.index.has('ws:40004'), 'hardlinked media project must be skipped');
    assert.ok(!lib.index.has('ws:50005'), 'broken project without preview/media must be skipped');

    // UI-facing items must never leak filesystem paths (check normalized slashes too)
    const serialized = JSON.stringify(lib.items).replace(/\\\\/g, '/');
    assert.ok(!serialized.includes(root.replace(/\\/g, '/')), 'UI items must not contain local paths');

    // Workshop & custom items must sort before built-in items
    assert.equal(lib.items.at(-1).id, 'def:builtin_scene');

    const vItem = lib.items.find(x => x.id === 'ws:10001');
    assert.equal(vItem.hasVideo, true);
    assert.equal(vItem.mediaMime, 'video/mp4');
    assert.equal(vItem.previewMime, 'image/jpeg');

    const gItem = lib.items.find(x => x.id === 'ws:20002');
    assert.equal(gItem.hasVideo, false);
    assert.equal(gItem.animatedPreview, true);

    const myItem = lib.items.find(x => x.id === 'my:my_clip');
    assert.equal(myItem.hasVideo, true);
    assert.equal(myItem.hasPreview, false);

    // Revalidation succeeds for valid files and blocks tampered non-video bytes
    const rec = lib.index.get('ws:10001');
    assert.equal(revalidateMediaRecord(rec, 'media')?.mime, 'video/mp4');
    assert.equal(revalidateMediaRecord(rec, 'preview')?.mime, 'image/jpeg');
    fs.writeFileSync(path.join(vidDir, 'rain.mp4'), Buffer.from('corrupted-not-mp4'));
    assert.equal(revalidateMediaRecord(rec, 'media'), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scene.pkg HD extractor decodes embedded JPEG, LZ4+DXT5 textures, and respects rootDir containment', () => {
  // 1. LZ4 block decompression (literal + back-reference match) + corrupt input rejection
  const lz4Sample = Buffer.from([0x40 | 0x04, 0x41, 0x42, 0x43, 0x44, 0x04, 0x00, 0x10, 0x5a]); // "ABCD" + copy 8 ("ABCDABCD") + "Z"
  assert.equal(decompressLz4Block(lz4Sample, 13)?.toString('ascii'), 'ABCDABCDABCDZ');
  assert.equal(decompressLz4Block(Buffer.from([0x10, 0x41, 0x00, 0x00]), 10), null, 'zero offset rejected');

  // 2. DXT5 & RGBA8888 texture decoding + PNG encoding roundtrip
  const rgba = Buffer.from([
    255, 0, 0, 255,   0, 255, 0, 255,
    0, 0, 255, 255,   255, 255, 255, 128,
  ]);
  const rgb = decodeTexToRgb(rgba, 0, 2, 2, 2, 2);
  assert.equal(rgb.length, 12);
  assert.deepEqual([...rgb.subarray(0, 6)], [255, 0, 0, 0, 255, 0]);
  const png = encodeRgbPng(rgb, 2, 2);
  assert.equal(pictureMime(png), 'png');
  assert.equal(png.readUInt32BE(16), 2);
  assert.equal(png.readUInt32BE(20), 2);

  // DXT5 single 4x4 block (opaque white)
  const dxt5Block = Buffer.from([
    0xff, 0xff, 0, 0, 0, 0, 0, 0, // alpha 255
    0xff, 0xff, 0x00, 0x00, 0, 0, 0, 0, // c0=white, all indices=0
  ]);
  const dxtRgb = decodeTexToRgb(dxt5Block, 4, 4, 4, 3, 2);
  assert.equal(dxtRgb.length, 3 * 2 * 3);
  assert.deepEqual([...dxtRgb.subarray(0, 3)], [255, 255, 255]);

  // 3. Build synthetic TEXV0005/TEXB0003 with embedded JPEG and wrap into synthetic PKGV0023 scene.pkg
  const fakeJpg = Buffer.concat([Buffer.from('ffd8ffe000104a4649460001', 'hex'), Buffer.alloc(64, 0xab)]);
  const buildTex = (payload, { fmt = 0, w = 16, h = 16, lz4 = 0, decomp = 0 } = {}) => {
    const hdr = Buffer.alloc(75);
    hdr.write('TEXV0005\0TEXI0001\0', 0, 'ascii');
    hdr.writeInt32LE(fmt, 18);
    hdr.writeInt32LE(2, 22);
    hdr.writeInt32LE(w, 26); hdr.writeInt32LE(h, 30);
    hdr.writeInt32LE(w, 34); hdr.writeInt32LE(h, 38);
    hdr.write('TEXB0003\0', 46, 'ascii');
    hdr.writeInt32LE(1, 55); // imgCount
    hdr.writeInt32LE(2, 59); // freeFmt
    hdr.writeInt32LE(1, 63); // mipCount
    const mipHdr = Buffer.alloc(20);
    mipHdr.writeInt32LE(w, 0); mipHdr.writeInt32LE(h, 4);
    mipHdr.writeInt32LE(lz4, 8); mipHdr.writeInt32LE(decomp, 12);
    mipHdr.writeUInt32LE(payload.length, 16);
    return Buffer.concat([hdr.subarray(0, 67), mipHdr, payload]);
  };

  const texJpg = buildTex(fakeJpg, { w: 1920, h: 1080 });
  const parsedJpg = extractTexPayload(texJpg);
  assert.equal(parsedJpg?.mime, 'image/jpeg');
  assert.equal(parsedJpg?.data.length, fakeJpg.length);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-borealis-pkg-'));
  try {
    const projDir = path.join(root, 'proj');
    const cacheDir = path.join(root, 'cache');
    fs.mkdirSync(projDir, { recursive: true });
    const files = [
      ['scene.json', Buffer.from(JSON.stringify({ general: { orthogonalprojection: { width: 1920, height: 1080 } }, objects: [{ visible: true, image: 'models/bg.json', size: '1920 1080' }] }))],
      ['models/bg.json', Buffer.from(JSON.stringify({ material: 'materials/bg.json' }))],
      ['materials/bg.json', Buffer.from(JSON.stringify({ passes: [{ textures: ['bg'] }] }))],
      ['materials/bg.tex', texJpg],
    ];
    const verBuf = Buffer.from('PKGV0023', 'ascii');
    const headParts = [Buffer.alloc(4), verBuf, Buffer.alloc(4)];
    headParts[0].writeInt32LE(verBuf.length, 0);
    headParts[2].writeInt32LE(files.length, 0);
    let offset = 0;
    for (const [name, data] of files) {
      const nb = Buffer.from(name, 'utf8');
      const lenB = Buffer.alloc(4); lenB.writeInt32LE(nb.length, 0);
      const metaB = Buffer.alloc(8); metaB.writeUInt32LE(offset, 0); metaB.writeUInt32LE(data.length, 4);
      headParts.push(lenB, nb, metaB);
      offset += data.length;
    }
    const pkgPath = path.join(projDir, 'scene.pkg');
    fs.writeFileSync(pkgPath, Buffer.concat([...headParts, ...files.map(f => f[1])]));

    const first = extractScenePkgBackground(pkgPath, cacheDir, { rootDir: projDir });
    assert.equal(first?.mime, 'image/jpeg');
    assert.ok(fs.existsSync(first.path));
    // Second call hits cache cleanly
    const second = extractScenePkgBackground(pkgPath, cacheDir, { rootDir: projDir });
    assert.equal(second?.path, first.path);
    // Mismatched rootDir containment must refuse extraction
    assert.equal(extractScenePkgBackground(pkgPath, cacheDir, { rootDir: cacheDir }), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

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
  const checkDirs = ['bin', 'src', 'tests', 'installer'];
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

const minute=60000, base=Date.UTC(2026,11,28,4);
function paceFixture() {
  const pace=new QuotaPace();
  const sample=(offset,left,options={})=>{
    const at=base+offset*minute;
    const pool={minutes:300,left,reset:base+180*minute,...options.pool};
    return pace.sample({plan:'Free',windows:[pool],fetchedAt:at,...options.sync},at).get(300);
  };
  return {pace,sample};
}

test('optional local wallpaper catalog handles absent media and validates bounded assets',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'borealis-offline-'));
  try {
    const webp=Buffer.from('RIFF1234WEBPVP8 test');
    const mp4=Buffer.from('0000ftypisom0000');
    const put=(name,data)=>fs.writeFileSync(path.join(dir,name),data);
    assert.deepEqual(featuredCatalog(dir),[]);
    for(const name of ['dawn.webp','dawn-thumb.webp','sunset.webp','sunset-thumb.webp'])put(name,webp);
    const pack=featuredCatalog(dir);
    assert.deepEqual(pack.map(item=>item.id),['dawn','sunset']);
    assert(pack.every(item=>item.tag && item.thumb.startsWith('data:image/webp;base64,')));
    assert.equal(pack[0].video,false);
    assert(!JSON.stringify(pack).includes(dir) && pack.every(x=>x.thumb.startsWith('data:image/webp;base64,')));
    assert.equal(featuredFiles('dawn',true,dir)[0],path.join(dir,'dawn.webp'));
    assert.equal(featuredFiles('sunset',false,dir)[0],path.join(dir,'sunset.webp'));
    for(const id of ['../dawn.webp','constructor','toString','unknown','midtown',null])assert.equal(featuredFiles(id,true,dir),null);
    put('sunset-thumb.webp',Buffer.concat([webp,Buffer.alloc(100001)]));
    assert.equal(featuredCatalog(dir).length,1);
    put('dawn.webp',mp4);
    assert.equal(featuredFiles('dawn',true,dir),null);
    assert.deepEqual(featuredCatalog(dir),[]);
    assert.equal(normalizePrefs({wall:'sunset',featuredMotion:false}).featuredMotion,false);
    assert.equal(normalizePrefs({wall:'dawn'}).wall,'dawn');
    assert.equal(normalizePrefs({wall:'midtown'}).wall,'flow');
    assert.equal(normalizePrefs({featuredMotion:'no'}).featuredMotion,true);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('requests for a different, hidden, or unrecognized wallpaper cannot deliver files',async()=>{
  const model=Object.create(CodexBorealisDaemon.prototype);
  model.prefs={wall:'dawn',featuredMotion:true};
  let hits=0;
  model._deliverBridgeResolved=async(entry,get,wall)=>{assert.equal(wall,'dawn');hits++};
  await model._sendFeatured({visible:true},'sunset','wall:m1');
  await model._sendFeatured({visible:false},'dawn','wall:m1');
  await model._sendFeatured({visible:true},'dawn','../../unsafe');
  await model._sendFeatured({visible:true},'../','wall:m1');
  assert.equal(hits,0);
  await model._sendFeatured({visible:true},'dawn','wall:m1');
  assert.equal(hits,1);
});

test('quota forecast requires sustained use and distinguishes reset from depletion',()=>{
  const {sample}=paceFixture();
  assert.equal(sample(0,35),undefined);
  assert.equal(sample(2,32),undefined);
  assert.equal(sample(4,31),undefined);
  const forecast=sample(5,30);
  assert.deepEqual(forecast,{sampledMinutes:5,remainingMinutes:30,untilReset:false});
  assert.deepEqual(sample(5,30),forecast,'duplicate refresh');
  const at=base+5*minute;
  const pool={forecast,reset:base+180*minute,left:30};
  assert.equal(forecastHint(pool,{at},at).warning,true);
  assert.match(forecastHint(pool,{at},at).label,/30 分钟/);
  assert.equal(forecastHint(pool,{at,stale:true},at),null);
  assert.equal(forecastHint(pool,{at},at+3*minute),null);
  assert.equal(forecastHint({...pool,reset:at},{at},at),null);
  const reset=paceFixture().sample;
  reset(0,100);reset(3,99);
  const safe=reset(6,98);
  assert.equal(safe.untilReset,true);
  assert.equal(forecastHint({...pool,forecast:safe},{at},at).warning,false);
  assert.match(forecastHint({...pool,forecast:safe},{at},at).label,/重置/);
});

test('stale snapshots, account, plan, clock, resets and breaks invalidate a trend',()=>{
  for(const check of [
    s=>s(6,47,{sync:{stale:true}}),s=>s(6,47,{sync:{fetchedAt:base}}),
    s=>s(6,47,{sync:{plan:'Pro'}}),s=>s(6,50),s=>s(6,47,{pool:{reset:null}}),
    s=>s(6,47,{pool:{reset:base+7*minute}}),s=>s(6,47,{pool:{reset:base+4*minute}}),
    s=>s(4,47),s=>s(16,47),s=>s(15,48),s=>s(6,0),s=>s(6,NaN),
    (s,p)=>{p.clear();return s(6,46);},
  ]){
    const {pace,sample}=paceFixture();
    sample(0,50);sample(2,49);assert(sample(5,48));
    assert.equal(check(sample,pace),undefined,String(check));
  }
});

test('a single burst, duplicate snapshots and distant weekly estimates stay quiet',()=>{
  const {pace,sample}=paceFixture();
  sample(0,90);sample(1,80);
  for(let i=1;i<120;i++)assert.equal(sample(1+i/600,80-i/1000),undefined);
  assert.equal(sample(6,79.881),undefined);
  pace.clear();
  for(const i of [0,9,18]){
    const pools=[{minutes:300,left:30-i,reset:base+120*minute},
      {minutes:10080,left:100-i/18,reset:base+7000*minute}];
    const at=base+i*minute;
    const trends=pace.sample({plan:'Pro',fetchedAt:at,windows:pools},at);
    assert.equal(trends.has(300),i===18);
    assert.equal(trends.has(10080),false);
  }
});

test('daemon forecasts stay out of source snapshots and are cleared when disabled',()=>{
  const model={prefs:{quotaForecast:true},quotaPace:new QuotaPace()};
  const now=Date.now();
  for (const i of [0,3,6]){
    model.rateLimits={plan:'Plus',windows:[{minutes:300,left:25-i,reset:now+90*minute}],fetchedAt:now+(i-6)*minute};
    CodexBorealisDaemon.prototype._rebuildStats.call(model,model.rateLimits.fetchedAt);
  }
  assert(model.stats.windows[0].forecast);
  assert.equal(model.rateLimits.windows[0].forecast,undefined);
  model.prefs.quotaForecast=false;
  CodexBorealisDaemon.prototype._rebuildStats.call(model);
  assert.equal(model.stats.windows[0].forecast,undefined);
  model.prefs.quotaForecast=true;
  CodexBorealisDaemon.prototype._rebuildStats.call(model);
  assert.equal(model.stats.windows[0].forecast,undefined);
  assert.equal(JSON.stringify(model.quotaPace),'{}');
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
