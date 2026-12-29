// SPDX-License-Identifier: GPL-3.0-only
// Optional Windows visual smoke test. Uses its own empty Edge profile, not the user's Codex.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { buildInjectedScript } from '../src/host/bundle.mjs';
import { CdpSession, listLocalCdpPages } from '../src/host/cdp-client.mjs';
import { APP_VERSION, DEFAULT_PREFS } from '../src/host/config.mjs';
import { CodexBorealisDaemon } from '../src/host/daemon.mjs';
import { featuredCatalog } from '../src/host/featured.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const edgePath = [process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA]
  .filter(Boolean).map(p=>path.join(p,'Microsoft','Edge','Application','msedge.exe')).find(fs.existsSync);
assert(edgePath,'Windows Edge required for this optional test');
const parent = path.join(root,'dist');
fs.mkdirSync(parent,{recursive:true});
const dir = fs.mkdtempSync(path.join(parent,'ui-test-'));
const browser = spawn(edgePath, ['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-extensions',
  '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{windowsHide:true,stdio:'ignore'});
const exited = once(browser,'exit');
let cdp;
try {
  const portFile=path.join(dir,'DevToolsActivePort');
  for(let i=0;i<150&&!fs.existsSync(portFile);i++) await wait(100);
  const port=Number(fs.readFileSync(portFile,'utf8').split('\n')[0]);
  const tab=(await listLocalCdpPages(port)).find(t=>t.type==='page'&&t.url==='about:blank');
  assert(tab,'Isolated blank tab required');
  cdp=new CdpSession(tab.webSocketDebuggerUrl);
  await cdp.connect();
  const ev = expression=>cdp.evaluate(expression,{timeoutMs:25000});
  const fixture=path.join(dir,'fixture.html');
  fs.writeFileSync(fixture,'<!doctype html><meta charset="utf-8"><title>Borealis UI fixture</title><style>body{margin:0}textarea{border:0;outline:0;background:transparent;resize:none;padding:20px;width:95%;height:55px;font:14px Segoe UI}</style><body></body>');
  await cdp.send('Page.navigate',{url:pathToFileURL(fixture).href});
  await wait(420);
  const shot=async name=>{
    if(!process.argv.includes('--showcase') && !(process.argv.includes('--forecast-preview') && name==='forecast-demo'))return;
    const {data}=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true});
    fs.writeFileSync(path.join(parent,name+'.png'),Buffer.from(data,'base64'));
  };
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:1420,height:860,deviceScaleFactor:1,mobile:false});
  await ev(`document.body.innerHTML='<main style="width:100vw;height:100vh"><section data-composer-placement="home" style="width:700px;height:120px;background:#fffdf9;border-radius:24px;box-shadow:0 6px 24px #48241212;box-sizing:border-box"><textarea style="height:38px"></textarea><div style="display:flex;align-items:center;justify-content:space-between;padding:0 18px;color:#897667;font:22px Segoe UI"><span>＋</span><span style="background:#e8ded6;color:#6a5e55;text-align:center;width:28px;border-radius:50%;font:18px/28px Segoe UI">↑</span></div></section></main>';
    window.events=[];window.hostMsgs=[];window.__codexBorealisHostCall=msg=>{const o=JSON.parse(msg);events.push(o.type);hostMsgs.push(o);};true`);
  await ev("document.querySelector('textarea').placeholder='和 Codex 一起工作';true");
  const info=await ev(buildInjectedScript({test:true,initialPrefs:{...DEFAULT_PREFS,sound:false},
    initialStats:{tokens:12800000,plan:'Pro',windows:[{minutes:300,left:82},{minutes:10080,left:65}]}}));
  assert.equal(info.version,APP_VERSION);
  assert.equal(info.error,'');
  assert.equal(info.active,true);
  assert.equal(info.prefs.fps,'60');
  assert(info.prefs.idlePause&&!info.prefs.hourChime);
  await wait(1500);
  await ev(`window.R=window.__codexBorealisRuntime; window.D=document.querySelector('iframe').contentDocument;
      D.querySelector('.cb-trigger').click();true`);
  await wait(450);
  await ev(`D.querySelector('[aria-label="通用与关于"]').click();true`);
  await wait(300);
  const native=fs.existsSync(path.join(root,'Borealis.exe'));
  const button=native?'打开更新助手':'在 GitHub 查看新版本';
  assert((await ev("D.querySelector('.cb-body').innerText")).includes(button),'Update entry missing');
  assert.equal(await ev("D.querySelector('[aria-label=额度预测]').getAttribute('aria-checked')"),'true');
  await ev("D.querySelector('[aria-label=额度预测]').click();true");
  assert.equal(await ev("R.info().prefs.quotaForecast"),false);
  await ev("D.querySelector('[aria-label=额度预测]').click();true");
  assert.equal(await ev("R.info().prefs.quotaForecast"),true);
  assert.equal(await ev("events.includes('showUpdateWindow')"),false);
  if(native) {
    const coords=await ev(`(()=>{const b=D.querySelector('[aria-label="打开更新助手"]');
      b.scrollIntoView({block:'center',behavior:'instant'});b.click();
      const r=b.getBoundingClientRect(),f=document.querySelector('iframe').getBoundingClientRect();
      return {x:f.left+r.x+r.width/2,y:f.top+r.y+r.height/2}})()`);
    assert.equal(await ev("events.includes('showUpdateWindow')"),false,'programmatic click ignored');
    for(const type of ['mousePressed','mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent',{...coords,type,button:'left',clickCount:1});
    await wait(150);
    assert.equal(await ev("events.filter(x=>x==='showUpdateWindow').length"),1,'one explicit update request');
  }
  assert.equal(await ev("events.includes('wallpaperLibrary')"),false);
  await ev("window.clickName=name=>D.querySelector('[aria-label=\"'+name+'\"]').click();clickName('壁纸');clickName('自动轮换');true");
  await wait(850);
  const wall=()=>ev("D.querySelector('.cb-wall-frame.is-active')?.dataset.land");
  const start=await wall();
  assert.match(start,/^[0-3]$/);
  await ev("clickName('下一张');true");
  assert.notEqual(await wall(),start);
  const selected=await wall();
  await ev(`window.clockBefore=Date.now;window.timeoutBefore=window.setTimeout;
    window.simNow=Math.floor(clockBefore()/300000)*300000+10000;Date.now=()=>simNow;
    window.setTimeout=(fn,ms,...args)=>{
      if(fn.name==='drawGallery'){window.rotateTimer={fn,ms};return 0}
      return timeoutBefore(fn,ms,...args)
    };clickName('5 分');true`);
  assert.equal(await wall(),selected,'changing interval keeps the chosen scene');
  assert.equal(await ev('rotateTimer.ms'),290250);
  await ev('simNow+=rotateTimer.ms;rotateTimer.fn();true');
  assert.equal(await wall(),String((Number(selected)+1)%4),'five-minute timer advances one scene');
  await ev("clickName('手动');Date.now=clockBefore;window.setTimeout=timeoutBefore;true");
  for(let i=0;i<4 && await wall()!=='0';i++)await ev("clickName('下一张');true");
  await ev("clickName('5 分');true");
  for(let i=0;i<50;i++) {
    if(await ev("Number(getComputedStyle(D.querySelector('.cb-wall-frame.is-active')).opacity)>.99"))break;
    await wait(100);
  }
  assert(await ev("(()=>{const s=getComputedStyle(D.querySelector('.cb-wall-frame.is-active'));return Number(s.opacity)>.99 && s.backgroundImage.includes('gradient')})()"),'gallery background visible');
  await wait(350);
  await shot('wallpaper-demo');
  assert.equal(await ev("R.info().prefs.rotate"),5);
  const image=await ev("(()=>{const c=document.createElement('canvas');c.width=160;c.height=90;const g=c.getContext('2d');g.fillStyle='#34565d';g.fillRect(0,0,160,90);return c.toDataURL()})()");
  const {result}=await cdp.send('Runtime.evaluate',{expression:"D.querySelector('.cb-album-input')"});
  const file=path.join(dir,'example.png');
  fs.writeFileSync(file,Buffer.from(image.split(',')[1],'base64'));
  await cdp.send('DOM.setFileInputFiles',{objectId:result.objectId,files:[file]});
  await wait(950);
  assert.match(await ev("D.querySelector('.cb-wall-status').textContent"),/本地照片/);
  assert(!JSON.stringify(await ev('R.info().prefs')).includes('data:image'));
  assert(await ev("D.querySelector('.cb-wall-frame.is-active').style.backgroundImage.includes('data:image/jpeg')"));
  // Exercise the actual host file bridge against an isolated, offline page.
  const bundled=featuredCatalog();
  assert.equal(await ev("D.querySelectorAll('[data-kind=featured] .cb-tile').length"),bundled.length);
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await ev("window.dispatchEvent(new Event('focus'));true");
  assert(await ev("document.hasFocus()"),'expected a focused test window');
  if(native) assert.equal(bundled.length,0,'public package must exclude local preview media');
  if (!bundled.length) {
    assert(!(await ev("D.querySelector('.cb-body').innerText.includes('精选壁纸')")),'empty local previews must be hidden');
    assert(!(await ev("events.includes('featuredWallpaper')")),'no local preview requests');
    assert.equal(await ev("D.querySelectorAll('[data-kind=wall] .cb-tile').length"),6);
    console.log('OK Edge: no local previews, all six standard wallpaper controls available');
  } else if (bundled.length===2) {
    const entry={session:cdp,visible:true,fileQueue:Promise.resolve()};
    const host=Object.create(CodexBorealisDaemon.prototype);
    const deliver=async (name,id)=>{
      const prior=await ev("hostMsgs.length");
      await ev("clickName("+JSON.stringify(name)+");true");
      const messages=await ev("hostMsgs.slice("+prior+")");
      const saved=messages.findIndex(m=>m.type==='savePrefs');
      const request=messages.findIndex(m=>m.type==='featuredWallpaper');
      assert(saved!==-1 && request>saved,'choice must be saved before a local file request');
      host.prefs=messages[saved].prefs;
      assert.equal(host.prefs.wall,id);
      const selection=messages[request];
      assert.equal(selection.id,id);
      await host._sendFeatured(entry,selection.id,selection.seq);
      await wait(1000);
      assert.equal(await ev("D.querySelector('.cb-wall-frame.is-active')?.dataset.featured"),id);
      assert(await ev("D.querySelector('input.cb-wall-bridge').files.length===0"));
      return selection;
    };
    const toDawn=await deliver('海风晨光','dawn');
    assert(await ev("!D.querySelector('.cb-wall-video') && D.querySelector('.cb-wall-frame.is-active').style.backgroundImage.includes('blob:')"));
    assert(await ev("D.documentElement.hasAttribute('data-cb-featured-motion')"));
    assert(await ev("getComputedStyle(D.querySelector('.cb-wall-frame.is-active'),'::before').animationName==='cb-light-rays'"));
    await ev("D.documentElement.toggleAttribute('data-cb-still',true);true");
    await wait(100);
    assert.equal(await ev("getComputedStyle(D.querySelector('.cb-wall-frame.is-active'),'::before').animationPlayState"),'paused');
    await ev("D.documentElement.toggleAttribute('data-cb-still',false);true");
    await wait(100);
    assert.equal(await ev("getComputedStyle(D.querySelector('.cb-wall-frame.is-active'),'::before').animationPlayState"),'running');
    await deliver('暮海流金','sunset');
    assert(await ev("!D.querySelector('.cb-wall-video') && D.documentElement.hasAttribute('data-cb-featured-motion')"));
    assert(await ev("getComputedStyle(D.querySelector('.cb-wall-frame.is-active'),'::before').animationName==='cb-light-rays'"));
    await ev("R.wallpaper("+JSON.stringify({...toDawn,type:'featured',state:'unavailable'})+");true");
    assert.equal(await ev("D.querySelector('.cb-wall-frame.is-active').dataset.featured"),'sunset');
    await ev("clickName('精选壁纸动效');true");
    assert(await ev("!D.documentElement.hasAttribute('data-cb-featured-motion')"));
    await ev("clickName('海风晨光');true");
    const unavailable=await ev("hostMsgs.filter(m=>m.type==='featuredWallpaper').at(-1)");
    assert.equal(unavailable.id,'dawn');
    await ev("R.wallpaper("+JSON.stringify({...unavailable,type:'featured',state:'unavailable'})+");true");
    assert(await ev("D.querySelector('.cb-wall-frame.is-active').style.backgroundImage.includes('data:image/webp;base64,')"),'a missing image replaces the previous wallpaper with its own thumbnail');
    assert.match(await ev("D.querySelector('.cb-wall-status').textContent"),/海风晨光.*预览图/);
    assert(!(await ev("events.includes('wallpaperLibrary')")),'featured choices must not scan Steam');
    await ev("clickName('精选壁纸动效');clickName('自动轮换');true");await wait(950);
    assert(await ev("D.querySelector('.cb-wall-frame.is-active').style.backgroundImage.includes('data:image/jpeg')"),'photo album survived');
    console.log('OK Edge: featured wallpapers, ambient light, idle pause, stale response and album preservation');
  }
  await ev("window.confirm=()=>false;clickName('恢复内置');true");
  await wait(100);
  assert.match(await ev("D.querySelector('.cb-wall-status').textContent"),/本地照片/);
  await ev("window.confirm=()=>true;clickName('恢复内置');true");
  await wait(500);
  assert.match(await wall(),/^[0-3]$/);
  await ev("clickName('Wallpaper Engine');true");
  await wait(130);
  assert((await ev("events.includes('wallpaperLibrary')")));
  assert(await ev("events.lastIndexOf('savePrefs')<events.indexOf('wallpaperLibrary')"),'opt-in saved before scanning wallpaper library');

  // Test full downloaded Wallpaper Engine library picker, search, filter, bridge delivery, rotate & follow
  const mockItems = [
    { id: 'ws:1001', title: 'Neon Rain 4K', type: 'video', source: 'workshop', mediaKind: 'video', previewMime: 'image/png', mediaMime: 'video/mp4', hasVideo: true, hasPreview: true, animatedPreview: false, size: 12000, mtime: 300 },
    { id: 'ws:1002', title: 'Sakura Shrine', type: 'scene', source: 'workshop', hasScenePkg: true, mediaKind: 'preview', previewMime: 'image/gif', mediaMime: 'image/png', hasVideo: false, hasPreview: true, animatedPreview: true, size: 0, mtime: 200 },
    { id: 'def:forest', title: 'Built-in Forest', type: 'scene', source: 'builtin', mediaKind: 'preview', previewMime: 'image/png', mediaMime: 'image/png', hasVideo: false, hasPreview: true, animatedPreview: false, size: 0, mtime: 100 },
  ];
  await ev("R.wallpaper({type:'library',state:'ready',running:true,activeId:'ws:1001',items:" + JSON.stringify(mockItems) + "});true");
  await wait(120);
  assert.equal(await ev("D.querySelectorAll('.cb-we-card').length"), 3, 'all 3 WE cards rendered');
  assert.ok(await ev("events.includes('wallpaperThumbs')"), 'visible thumbnails requested');
  assert.ok(await ev("events.includes('wallpaperMedia')"), 'initial active media requested');

  // Deliver thumbnail & media via real CDP DOM.setFileInputFiles bridge with matched stage-scoped seq
  const file2 = path.join(dir, 'example2.png');
  fs.writeFileSync(file2, Buffer.from(image.split(',')[1], 'base64'));
  const thumbSeq = await ev("hostMsgs.filter(m=>m.type==='wallpaperThumbs').at(-1)?.seq");
  assert.ok(typeof thumbSeq === 'string' && thumbSeq.includes(':t'), 'stage-scoped thumb seq');
  const bridgeObj = await cdp.send('Runtime.evaluate', { expression: "D.querySelector('input.cb-wall-bridge')" });
  await cdp.send('DOM.setFileInputFiles', { objectId: bridgeObj.result.objectId, files: [file, file2] });
  await ev("R.wallpaper({type:'thumbs',seq:" + JSON.stringify(thumbSeq) + ",fromBridge:true,entries:[{id:'ws:1001',kind:'image',mime:'image/png'},{id:'ws:1002',kind:'image',mime:'image/png'}]});true");
  await wait(120);
  assert.ok(await ev("D.querySelector('.cb-we-card[data-we-id=\"ws:1001\"] img.cb-we-media')?.src.startsWith('blob:')"), 'bridge hydrated blob thumbnail');

  // Test filter chips & search
  await ev("D.querySelector('.cb-we-filters button:nth-child(2)').click();true");
  assert.equal(await ev("D.querySelectorAll('.cb-we-card').length"), 1, 'video filter shows 1 item');
  await ev("D.querySelector('.cb-we-filters button:nth-child(1)').click();true");
  await ev("(()=>{const s=D.querySelector('.cb-we-search');s.value='Sakura';s.dispatchEvent(new Event('input'))})();true");
  assert.equal(await ev("D.querySelectorAll('.cb-we-card').length"), 1, 'search filters by title');
  await ev("D.querySelector('.cb-we-card[data-we-id=\"ws:1002\"]').click();true");
  await wait(100);
  assert.equal(await ev("R.info().prefs.weId"), 'ws:1002', 'picking card saves weId');
  assert.equal(await ev("R.info().prefs.weMode"), 'pick', 'picking card switches to pick mode');

  // Deliver active wallpaper image via bridge with matching seq and verify out-of-order late response cannot overwrite it
  const seqA = await ev("hostMsgs.filter(m=>m.type==='wallpaperMedia'&&m.id==='ws:1002').at(-1)?.seq");
  await cdp.send('DOM.setFileInputFiles', { objectId: bridgeObj.result.objectId, files: [file] });
  await ev("R.wallpaper({type:'media',seq:" + JSON.stringify(seqA) + ",id:'ws:1002',title:'Sakura Shrine',state:'ready',mediaKind:'image',mediaMime:'image/png',hdSource:true,fromBridge:true});true");
  await wait(250);
  assert.ok(await ev("D.querySelector('.cb-wall-frame.is-active').style.backgroundImage.includes('blob:')"), 'stage displays bridge blob image');
  assert.match(await ev("D.querySelector('.cb-wall-status').textContent"), /Sakura Shrine/);

  // A GIF thumbnail is not proof that the full-size scene is animated.
  const sceneStatus = () => ev("D.querySelector('.cb-wall-status').textContent");
  const latestMedia = () => ev("hostMsgs.filter(m=>m.type==='wallpaperMedia').at(-1)");
  const reselect = () => ev("D.querySelector('.cb-we-card[data-we-id=\"ws:1002\"]').click();true");
  await reselect();
  assert.match(await sceneStatus(), /高清原画（静态）/);
  assert.equal((await latestMedia()).seq,seqA,'a cached click makes no new media request');

  const gifFile = path.join(dir,'preview.gif');
  fs.writeFileSync(gifFile,Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64'));
  const detail = await ev("(()=>{const c=D.createElement('canvas');c.width=100;c.height=80;const g=c.getContext('2d');g.fillStyle='#4a575b';g.fillRect(0,0,100,80);g.fillStyle='#bcad9c';g.fillRect(75,0,25,80);return c.toDataURL()})()");
  const detailFile = path.join(dir,'detail.png');
  fs.writeFileSync(detailFile,Buffer.from(detail.split(',')[1],'base64'));
  const deliverScene = async (files,media) => {
    const msg = await latestMedia();
    await cdp.send('DOM.setFileInputFiles',{objectId:bridgeObj.result.objectId,files});
    const payload={type:'media',id:msg.id,seq:msg.seq,state:'ready',fromBridge:true,mediaKind:'image',...media};
    await ev('R.wallpaper('+JSON.stringify(payload)+');true');
    for(let n=0;n<80 && (await sceneStatus()).includes('正在加载');n++) await wait(40);
  };
  await ev("clickName('优先播放 GIF 预览');true");
  assert.equal((await latestMedia()).preferGif,true);
  await deliverScene([gifFile],{mediaMime:'image/gif'});
  assert.match(await sceneStatus(), /动态预览（GIF）/);
  const currentImage = () => ev("D.querySelector('.cb-wall-frame.is-active').style.backgroundImage");
  const gifUrl = await currentImage();
  await ev("R.applyPrefs({paused:true});true");
  assert.match(await currentImage(), /data:image\/jpeg/);
  await ev("R.applyPrefs({paused:false});true");
  assert.equal(await currentImage(),gifUrl,'GIF resumes on the original URL');
  await ev("clickName('优先播放 GIF 预览');true");
  assert.equal((await latestMedia()).preferGif,false);
  await deliverScene([file,detailFile],{mediaMime:'image/png',hdSource:true,hasPoster:true,posterMime:'image/png'});
  assert.match(await sceneStatus(),/图层不完整.*静态预览/);
  await reselect();
  assert.match(await sceneStatus(),/图层不完整.*静态预览/);
  await ev("clickName('优先播放 GIF 预览');true");
  await deliverScene([gifFile],{mediaMime:'image/gif'});
  await ev("clickName('优先播放 GIF 预览');true");
  await deliverScene([detailFile,gifFile],{mediaMime:'image/png',hdSource:true,hasPoster:true,posterMime:'image/gif'});
  assert.match(await sceneStatus(),/高清原画（静态）/);
  const seed = await ev("JSON.parse(localStorage.getItem('codex-borealis:wall-tint-v1'))");
  assert.notEqual(seed.h,seed.h2,'muted sky and warm highlights remain distinct');
  console.log('OK Edge: scene status, GIF preference, idle still, muted palette and empty layer recovery');

  // Test aspect-fit (contain + ambient blur), focal alignment (top), and Douyin dual-color Monet tint / home / extend scopes
  assert.equal(await ev("document.documentElement.hasAttribute('data-br-wall-tint')"), true, 'Monet tint active by default for media walls');
  assert.ok(await ev("document.documentElement.style.getPropertyValue('--br-bg').startsWith('hsl(')"), 'Monet --br-bg applied');
  assert.ok(await ev("document.documentElement.style.getPropertyValue('--br-wall-grad-a').startsWith('hsl(')"), 'Douyin dual-color gradient vars applied');
  assert.ok(await ev("document.documentElement.style.getPropertyValue('--br-wall-glow-1').startsWith('hsla(')"), 'Douyin ambient glow vars applied');
  assert.ok(await ev("document.documentElement.style.getPropertyValue('--br-wall-bubble').startsWith('linear-gradient(')"), 'Douyin dual-color bubble gradient applied');
  await ev("clickName('完整柔光');clickName('偏上');true");
  assert.equal(await ev("D.documentElement.dataset.wallFit"), 'contain', 'wallFit set to contain');
  assert.equal(await ev("D.documentElement.dataset.wallPos"), 'top', 'wallPos set to top');
  assert.ok(await ev("D.querySelector('.cb-wall-blur.is-active').style.backgroundImage.includes('blob:')"), 'ambient blur underlay hydrated');
  await ev("clickName('仅首页');true");
  assert.equal(await ev("document.documentElement.hasAttribute('data-br-wall-tint')"), false, 'home-only scope clears Monet tint');
  await ev("clickName('延伸聊天');true");
  assert.equal(await ev("document.documentElement.hasAttribute('data-br-wall-tint')"), true, 'extend scope enables Monet tint');
  assert.equal(await ev("R.info().prefs.wallScope"), 'extend');
  await ev("clickName('随色联动');clickName('铺满裁切');clickName('居中');true");

  // Simulate A -> B -> A rapid switch: stale response for B must be ignored even after A hits cache
  await ev("(()=>{const s=D.querySelector('.cb-we-search');s.value='';s.dispatchEvent(new Event('input'))})();true");
  await ev("D.querySelector('.cb-we-card[data-we-id=\"def:forest\"]').click();true");
  const seqB = await ev("hostMsgs.filter(m=>m.type==='wallpaperMedia'&&m.id==='def:forest').at(-1)?.seq");
  await ev("D.querySelector('.cb-we-card[data-we-id=\"ws:1002\"]').click();true");
  await cdp.send('DOM.setFileInputFiles', { objectId: bridgeObj.result.objectId, files: [file2] });
  await ev("R.wallpaper({type:'media',seq:" + JSON.stringify(seqB) + ",id:'def:forest',title:'Built-in Forest',state:'ready',mediaKind:'image',mediaMime:'image/png',fromBridge:true});true");
  await wait(120);
  assert.match(await ev("D.querySelector('.cb-wall-status').textContent"), /Sakura Shrine/, 'stale response B must not overwrite A');

  // Test rotate mode & next button
  await ev("clickName('库内轮换');true");
  await wait(80);
  assert.equal(await ev("R.info().prefs.weMode"), 'rotate');
  assert.equal(await ev("D.querySelector('.cb-we-controls .cb-wall-actions button:nth-child(2)').hidden"), false);

  // Test follow desktop offline vs online status & legacy fallback compatibility
  await ev("clickName('跟随桌面');true");
  await ev("R.wallpaper({type:'library',state:'ready',running:false,activeId:'ws:1001',items:" + JSON.stringify(mockItems) + "});true");
  assert.match(await ev("D.querySelector('.cb-wall-status').textContent"), /未运行/);
  await ev("R.wallpaper({state:'offline'});true");
  assert.match(await ev("D.querySelector('.cb-wall-status').textContent"),/启动/);
  await ev("R.wallpaper({state:'ready',id:'demo',image:"+JSON.stringify(image)+"});true");
  await wait(500);
  assert.match(await ev("D.querySelector('.cb-wall-status').textContent"),/已同步/);
  await ev("R.wallpaper({state:'unchanged'});true");
  assert(await ev("D.querySelector('.cb-wall-frame.is-active').style.backgroundImage.includes('data:image/jpeg')"));
  await ev("R.wallpaper({state:'ambiguous'});true");
  assert.equal(await ev("D.documentElement.hasAttribute('data-cb-photo')"),false);
  await ev("clickName('自动轮换');R.wallpaper({state:'ready',id:'late',image:"+JSON.stringify(image)+"});true");
  await wait(150);
  assert.match(await wall(),/^[0-3]$/,'late preview cannot replace gallery');
  await ev("clickName('自动轮换');clickName('手动');clickName('关闭设置');true");
  await wait(700);
  const update=async(plan,count,credits=null,resetCount=null)=>{
    const stats={ plan,tokens:12800000,windows:[{minutes:300,left:82,reset:Date.now()+5400000},{minutes:10080,left:65,reset:Date.now()+90000000}].slice(0,count),
      credits,resetCount,quotaSync:{at:Date.now()},usageSync:{at:Date.now()} };
    await ev("R.updateStats("+JSON.stringify(stats)+");true");
    assert.equal(await ev("D.querySelector('#cb-quotas .cb-plan').textContent"),plan||'');
    assert.equal(await ev("D.querySelectorAll('#cb-quotas .cb-pools .is-pool').length"),count);
  };
  await update('Pro',2,{balance:'120.50'},2);
  await ev("D.querySelector('[data-panel=quotas]').click();true");
  await wait(1000);
  assert.match(await ev("D.querySelector('#cb-quotas').innerText"),/120\.50/);
  await shot('plan-demo');
  await update('Free',1);
  await wait(720);
  assert(await ev("D.querySelector('#cb-quotas .is-pool').clientWidth>D.querySelector('#cb-quotas .cb-pools').clientWidth*0.95"));
  await shot('free-demo');
  for(const [plan,n] of [['Free',1],['Go',2],['Plus',2],['Pro Lite',1],['Pro Max',2],['Business',0],[null,0]]) {
    await update(plan,n);
    assert.equal(await ev("D.querySelectorAll('.cb-benefits').length"),0);
    assert.equal(await ev("D.querySelector('#cb-overview .cb-plan').textContent"),plan||'');
  }
  await update('Pro Max',0,{balance:'0.00'},0);
  assert.match(await ev("D.querySelector('.cb-benefits').textContent"),/0\.00.*0 次/);
  await update('Business',1,{unlimited:true},0);
  assert.match(await ev("D.querySelector('.cb-benefits').textContent"),/不限量.*0 次/);
  const forecastStats={plan:'Pro',tokens:12800000,windows:[
    {minutes:300,left:12,reset:Date.now()+90*60000,forecast:{sampledMinutes:16,remainingMinutes:25,untilReset:false}},
    {minutes:10080,left:65,reset:Date.now()+420*60000,forecast:{sampledMinutes:16,remainingMinutes:600,untilReset:true}},
  ],credits:{balance:'120.50'},resetCount:2,quotaSync:{at:Date.now()},usageSync:{at:Date.now()}};
  await ev("R.updateStats("+JSON.stringify(forecastStats)+");true");
  assert.equal(await ev("D.querySelectorAll('.cb-forecast').length"),2);
  assert.match(await ev("D.querySelector('.cb-forecast.cb-warning').textContent"),/25 分钟/);
  assert.match(await ev("D.querySelector('[data-panel=quotas]').title"),/25 分钟/);
  assert.equal(await ev("D.querySelectorAll('.ag-br-home-stat-dot.cb-warning').length"),1);
  await ev("R.applyPrefs({quotaForecast:false});true");
  assert.equal(await ev("D.querySelectorAll('.cb-forecast,.ag-br-home-stat-dot.cb-warning').length"),0);
  await ev("R.applyPrefs({quotaForecast:true});true");
  assert.equal(await ev("D.querySelectorAll('.cb-forecast').length"),2);
  await wait(850);
  await shot('forecast-demo');
  for(const width of [390,620,690,920]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await wait(350);
    assert(await ev("D.querySelector('#cb-quotas').scrollWidth<=D.querySelector('#cb-quotas').clientWidth+1"),'quota overflow '+width);
    assert(await ev("Array.from(D.querySelectorAll('.cb-forecast')).every(x=>x.clientWidth>=x.scrollWidth-1 && x.closest('.is-pool').clientHeight>=x.closest('.is-pool').scrollHeight-1)"),'clipped forecast '+width);
  }
  forecastStats.quotaSync.stale=true;
  await ev("R.updateStats("+JSON.stringify(forecastStats)+");true");
  assert.equal(await ev("D.querySelectorAll('.cb-forecast,.cb-warning').length"),0);
  console.log('OK Edge: two forecast states, warning, preference, stale data and narrow widths');
  await update('Pro Max',2);
  await ev("D.querySelector('[data-panel=overview]').click();true");
  for(const width of [390,620,920]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await wait(450);
    assert(await ev("D.querySelector('#cb-overview').scrollWidth<=D.querySelector('#cb-overview').clientWidth+1"),'overview overflow '+width);
  }
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:1420,height:860,deviceScaleFactor:1,mobile:false});
  await wait(300);
  await ev("D.querySelector('[data-panel=overview]').click();R.applyPrefs({preset:'deep_night'});true");
  console.log('OK Edge: plan badges, credits, reset counts, empty state, narrow layouts, gallery, photo import and clearing, engine responses');
  await wait(450);
  assert.equal(await ev('R.info().prefs.preset'),'deep_night');
  if (process.argv.includes('--idle')) {
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:170,y:200});
    assert.equal(await ev("D.documentElement.hasAttribute('data-cb-still')"),false);
    await wait(19100);
    assert.equal(await ev("D.documentElement.hasAttribute('data-cb-still')"),true,'18-second pause');
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:177,y:209});
    await wait(200);
    assert.equal(await ev("D.documentElement.hasAttribute('data-cb-still')"),false,'activity resumes animation');
    console.log('OK Edge: idle suspension and pointer wake');
  }
  await ev("R.dispose();true");
  assert.equal(await ev("!window.__codexBorealisRuntime && !document.querySelector('#codex-borealis-stage')"),true);
  console.log('OK Edge: home, 60 fps preference, idle pause, settings, '+button+', theme, dispose');
  await ev(`document.body.innerHTML='<main data-app-shell-main-surface style="width:100vw;height:100vh"><section data-composer-placement="thread" style="width:600px;height:110px;margin:auto;padding-top:220px"><textarea></textarea><div style="display:flex"><button id="native" type="submit" aria-label="发送">↑</button></div></section></main>';
    window.main=document.querySelector('main');window.action=document.getElementById('native');
    window.clicks=0;action.onclick=()=>{clicks++};true`);
  const thread = await ev(buildInjectedScript({test:true,initialPrefs:{...DEFAULT_PREFS,sound:false,ambientFx:true,actionOrb:true,idlePause:true}}));
  assert.equal(thread.error,'');
  await ev("window.R=window.__codexBorealisRuntime;window.phase=()=>R.info().living.orbStates[0]?.phase;window.orb=document.querySelector('.ag-br-orb-btn');true");
  const checkPhase=async expected=>{
    for(let i=0;i<30;i++) {
      if(await ev('phase()')===expected)return;
      await wait(50);
    }
    assert.equal(await ev('phase()'),expected);
  };
  await ev("action.setAttribute('aria-label','停止生成');true");
  await checkPhase('thinking');
  assert.equal(await ev("document.querySelectorAll('.cb-orb-halo i').length"),4);
  assert.equal(await ev("getComputedStyle(document.querySelector('.cb-orb-halo')).pointerEvents"),'none');
  await ev(`main.insertAdjacentHTML('beforeend','<div id="stream" data-live-response-surface><div id="archive"><button data-activity-disclosure="past" aria-labelledby="past-label">⌄</button><span id="past-label">历史命令</span></div><div id="current-label"><div role="status" aria-live="polite"><span data-activity-icon-slot></span><span data-activity-text-slot><span data-activity-title>活动状态</span></span></div></div><button id="current-tool" data-activity-disclosure="now" aria-labelledby="past-label">⌄</button></div>');true`);
  await wait(200);
  assert.equal(await ev('phase()'),'thinking','unrelated past commands must not trigger the tool ring');
  await ev("document.getElementById('current-tool').setAttribute('aria-labelledby','current-label');true");
  await checkPhase('tool');
  await ev("document.querySelector('[data-activity-text-slot]').dataset.preview='true';true");
  await checkPhase('thinking');
  await ev("document.getElementById('stream').remove();true");
  await ev(`main.insertAdjacentHTML('beforeend','<div id="activity" data-in-progress-fixed-content><button data-activity-disclosure="sample">运行命令</button></div>');true`);
  await checkPhase('tool');
  await ev(`document.querySelector('section').insertAdjacentHTML('afterbegin','<div id="request" data-codex-approval-surface="true"><button type="submit">批准</button></div>');true`);
  await checkPhase('waiting');
  assert(await ev("!document.querySelector('#request button').hasAttribute('data-cb-orb-native-hidden')"));
  assert.equal(await ev("R.info().living.ambientRunning"),false);
  await ev("action.disabled=true;true");
  await wait(220);
  assert(await ev("orb.click();orb.disabled && clicks===0"));
  await ev("action.disabled=false; document.getElementById('request').remove();document.getElementById('activity').remove();true");
  await checkPhase('thinking');
  await ev("window.dispatchEvent(new Event('blur'));true");
  await wait(160);
  const frames=await ev('R.info().living.orbDraws');
  await wait(360);
  assert.equal(await ev('R.info().living.orbDraws'),frames,'background orb should sleep');
  await ev("window.dispatchEvent(new Event('focus'));true");
  await wait(380);
  assert((await ev('R.info().living.orbDraws'))>frames,'active stream should resume');
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await wait(300);
  assert(await ev("R.info().living.motionPaused && getComputedStyle(document.querySelector('.cb-orb-halo')).animationName==='none'"));
  await cdp.send('Emulation.setEmulatedMedia',{features:[]});
  await ev("action.setAttribute('aria-label','发送');true");
  await checkPhase('done');
  await checkPhase('');
  assert.equal(await ev("clicks"),0);
  console.log('OK Edge: native controls, thinking, tool, approval, completion, background and reduced motion');
  if(process.argv.includes('--idle')){
    await ev(`document.dispatchEvent(new Event('pointermove'));window.changes=0;
      window.watch=new MutationObserver(ms=>{changes+=ms.length});
      watch.observe(document.querySelector('.cb-ambient-wave-stage'),{attributes:true,subtree:true,attributeFilter:['d']});true`);
    await wait(19100);
    assert(await ev("R.info().living.motionPaused && R.info().living.inactive && changes>0"));
    const n=await ev('changes');
    await wait(1200);
    assert.equal(await ev('changes'),n,'idle thread must stop writing SVG paths');
    await ev("action.setAttribute('aria-label','Stop response');true");
    await checkPhase('thinking');
    await wait(360);
    assert(await ev('changes>'+n+' && !R.info().living.motionPaused'),'generation must wake idle thread');
    await ev("document.dispatchEvent(new Event('pointerdown'));orb.click();true");
    assert.equal(await ev("clicks"),1);
    assert(await ev("!R.info().living.inactive"));
    await ev("watch.disconnect();true");
    console.log('OK Edge: thread idle, automatic streaming wake, input wake and native stop');
  }
  await ev("R.dispose();true");
  assert(await ev("!document.querySelector('.ag-br-orb-slot,.cb-ambient-host,[data-cb-orb-native-hidden],[data-cb-host-paused]')"));
} finally {
  if(cdp) { await cdp.send('Browser.close',{},2000).catch(()=>{}); cdp.close(); }
  if(browser.exitCode===null) await Promise.race([exited,wait(3500)]);
  if(browser.exitCode!==null && path.dirname(dir)===parent && path.basename(dir).startsWith('ui-test-') && !fs.lstatSync(dir).isSymbolicLink()) {
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});
  }
}
