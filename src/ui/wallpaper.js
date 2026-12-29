// SPDX-License-Identifier: GPL-3.0-only
// Home wallpaper state belongs to one mounted stage. Photo copies stay in the
// local UI origin; Wallpaper Engine assets stream via file-backed blob URLs.
function createWallpapers({ d, h, layer, p, ac, on, onWallTheme }) {
  const names = ['日落沙丘','蓝调群岛','薄荷山谷','紫藤暮色'];
  const landSeeds = {
    '0': { h: 18, chroma: 0.85, h2: 342, chroma2: 0.72 },
    '1': { h: 212, chroma: 0.82, h2: 186, chroma2: 0.74 },
    '2': { h: 158, chroma: 0.76, h2: 188, chroma2: 0.68 },
    '3': { h: 266, chroma: 0.80, h2: 318, chroma2: 0.70 },
  };
  const albumKey = 'codex-borealis:album-v1';
  const weOffsetKey = 'codex-borealis:we-offset-v1';
  const blurs = [el(d, 'div', 'cb-wall-blur'), el(d, 'div', 'cb-wall-blur')];
  const frames = [el(d,'div','cb-wall-frame'), el(d,'div','cb-wall-frame')];
  const slots = [{ video: null, urls: [], staticOnly: false }, { video: null, urls: [], staticOnly: false }];
  layer.append(...blurs, ...frames);

  // Hidden file input used by Borealis daemon's CDP DOM.setFileInputFiles bridge
  // to create disk-backed blob: URLs without copies, open ports, or CSP changes.
  const bridge = el(d, 'input', 'cb-wall-bridge');
  bridge.type = 'file';
  bridge.multiple = true;
  bridge.hidden = true;
  bridge.tabIndex = -1;
  bridge.setAttribute('aria-hidden', 'true');
  d.body.append(bridge);

  const dead = () => ac.signal.aborted;
  let current = 0, stamp = '', mode = '', interval = -1, weMode = '', weId = null, weVideo = true, weGif = false;
  let sequence = 0, timer, cancelFade, off = 0, shownIndex = 0;
  let photos = [], status = '', statusNode, engineId = '', waitResponse, loaded = false;
  let updateControls, onLibraryUpdate;

  // Wallpaper Engine library & media state (stageToken isolates sequences across stage remounts)
  const stageToken = Math.random().toString(36).slice(2, 10);
  let weLib = null;
  let weLoading = false;
  let weForceThumbs = false;
  let weItemsById = new Map();
  let weThumbs = new Map(); // id -> { url, kind, owned }
  let weThumbFailed = new Set();
  let weThumbPending = new Set();
  let weThumbBatch = [];
  let weThumbQueue = [];
  let weThumbInFlight = false;
  let weThumbSeq = 0;
  let weThumbGuard;
  let weMediaSeq = 0;
  let weActiveKey = '';
  let weRendered = null;
  let weShownId = '';
  let weRotateOff = 0;
  let weRotateIndex = 0;
  let weRotateTimer;
  let wePollTimer;
  let featuredMotion = true;

  const currentThumbSeq = () => stageToken + ':t' + weThumbSeq;
  const nextMediaSeq = () => stageToken + ':m' + (++weMediaSeq);
  const currentMediaSeq = () => stageToken + ':m' + weMediaSeq;

  try {
    const savedWeOff = Number(localStorage.getItem(weOffsetKey)) || 0;
    if (Number.isSafeInteger(savedWeOff) && Math.abs(savedWeOff) <= 10000) weRotateOff = savedWeOff;
  } catch {}

  const report = message => { status = message; if (statusNode) statusNode.textContent = message; updateControls?.(); };
  const active = () => !dead() && !document.hidden && p.wall === mode;
  const shouldPauseMedia = () =>
    dead() || document.hidden || p.paused || h.hasAttribute('data-cb-still') || h.hasAttribute('data-cb-paused');

  const slot = () => {
    if (p.rotate === 1440) return Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
    return p.rotate ? Math.floor(Date.now() / (p.rotate * 60000)) : 0;
  };
  const wrap = (value, n) => ((value % n) + n) % n;

  function safeUrl(url, kind = 'image') {
    if (typeof url !== 'string' || !url) return '';
    if (url.startsWith('blob:')) return url;
    if (kind === 'video' && /^data:video\/(mp4|webm);base64,/i.test(url)) return url;
    if (/^data:image\/(jpeg|png|gif|webp);base64,/i.test(url)) return url;
    return '';
  }

  function extractSeed(source, sw, sh) {
    try {
      if (!sw || !sh) return null;
      const sample = d.createElement('canvas');
      sample.width = sample.height = 96;
      const ctx = sample.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(source, 0, 0, 96, 96);
      return sampleWallpaperColors(ctx.getImageData(0, 0, 96, 96).data);
    } catch {
      return null;
    }
  }

  function captureBackdrop(source, sw, sh) {
    try {
      if (!sw || !sh) return '';
      const scale = Math.min(1, 960 / sw, 540 / sh);
      const cw = Math.max(1, Math.round(sw * scale));
      const ch = Math.max(1, Math.round(sh * scale));
      const c = d.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const ctx = c.getContext('2d', { alpha: false });
      if (!ctx) return '';
      ctx.fillStyle = '#18181c';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(source, 0, 0, cw, ch);
      return c.toDataURL('image/jpeg', 0.72);
    } catch {
      return '';
    }
  }

  function sampleImageTheme(url, token, canApply = null) {
    if (!url || !onWallTheme) return;
    const im = new (d.defaultView?.Image || Image)();
    im.decoding = 'async';
    im.onload = () => {
      if (dead() || token !== sequence) return;
      if (canApply && !canApply()) return;
      const sw = im.naturalWidth || im.width;
      const sh = im.naturalHeight || im.height;
      const seed = extractSeed(im, sw, sh);
      const backdropUrl = captureBackdrop(im, sw, sh);
      if (seed || backdropUrl) {
        onWallTheme({ wall: p.wall, seed, backdropUrl, land: '' });
      }
    };
    im.src = url;
  }

  // Inspect the extracted image before the crossfade so empty mattes never flash on screen.
  async function inspectLayer(url) {
    try {
      const img = new d.defaultView.Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      const seed = extractSeed(img, img.naturalWidth, img.naturalHeight);
      return { img, seed };
    } catch { return null; }
  }

  function releaseSlot(idx) {
    const frame = frames[idx];
    const blur = blurs[idx];
    const info = slots[idx];
    if (info.video) {
      const v = info.video;
      info.video = null;
      try { v.pause(); } catch {}
      try { v.removeAttribute('src'); v.load(); } catch {}
      v.remove();
    }
    if (info.urls.length) {
      for (const u of info.urls) {
        try { URL.revokeObjectURL(u); } catch {}
      }
      info.urls = [];
    }
    info.staticOnly = false;
    info.gif = null;
    delete frame.dataset.featured;
    frame.style.backgroundImage = '';
    frame.dataset.land = '';
    blur.classList.remove('is-active');
    blur.style.backgroundImage = '';
    blur.dataset.land = '';
  }

  function syncMediaPlayback() {
    const info = slots[current];
    // CSS GIFs have no pause() method. Display their already sampled still
    // while idle, paused or hidden, then put the original URL back on wake.
    if (info.gif) {
      const paused = shouldPauseMedia();
      if (paused !== info.gif.paused) {
        info.gif.paused = paused;
        const src = paused ? info.gif.still : info.gif.url;
        frames[current].style.backgroundImage = blurs[current].style.backgroundImage = 'url("' + src + '")';
      }
    }
    const v = info.video;
    if (!v) return;
    if (info.staticOnly || shouldPauseMedia()) {
      if (!v.paused) {
        try { v.pause(); } catch {}
      }
    } else if (v.readyState >= 2 && v.paused) {
      v.play().catch(() => {});
    }
  }

  function show(id, src, kind, ownedUrls = [], prepared = null) {
    if (stamp === id) {
      for (const u of ownedUrls) { try { URL.revokeObjectURL(u); } catch {} }
      return;
    }
    stamp = id;
    const oldIdx = current;
    const nextIdx = (current = 1 - current);
    clearTimeout(cancelFade);
    releaseSlot(nextIdx);
    const old = frames[oldIdx];
    const frame = frames[nextIdx];
    const oldBlur = blurs[oldIdx];
    const blur = blurs[nextIdx];
    slots[nextIdx].urls = ownedUrls;
    frame.dataset.land = kind || '';
    frame.style.backgroundImage = src ? 'url("' + src + '")' : '';
    blur.dataset.land = kind || '';
    blur.style.backgroundImage = src ? 'url("' + src + '")' : '';
    old.classList.remove('is-active');
    oldBlur.classList.remove('is-active');
    frame.classList.add('is-active');
    blur.classList.add('is-active');
    h.toggleAttribute('data-cb-photo', true);
    cancelFade = setTimeout(() => { releaseSlot(oldIdx); }, 850);
    if (kind && landSeeds[kind]) {
      onWallTheme?.({ wall: p.wall, seed: landSeeds[kind], backdropUrl: '', land: kind });
    } else if (prepared?.seed) {
      const { img, seed } = prepared;
      const backdropUrl = captureBackdrop(img, img.naturalWidth, img.naturalHeight);
      if (prepared.gif && backdropUrl) {
        slots[nextIdx].gif = { url: src, still: backdropUrl, paused: false };
        syncMediaPlayback();
      }
      onWallTheme?.({ wall: p.wall, seed, backdropUrl, land: '' });
    } else if (src) {
      sampleImageTheme(src, sequence);
    }
  }

  function showVideo(id, videoUrl, posterUrl, ownedUrls, staticOnly, onFallback) {
    if (stamp === id) {
      for (const u of ownedUrls) { try { URL.revokeObjectURL(u); } catch {} }
      syncMediaPlayback();
      return;
    }
    stamp = id;
    const oldIdx = current;
    const nextIdx = (current = 1 - current);
    clearTimeout(cancelFade);
    releaseSlot(nextIdx);
    const old = frames[oldIdx];
    const frame = frames[nextIdx];
    const oldBlur = blurs[oldIdx];
    const blur = blurs[nextIdx];
    const info = slots[nextIdx];
    info.urls = ownedUrls;
    info.staticOnly = Boolean(staticOnly);

    frame.dataset.land = '';
    frame.style.backgroundImage = posterUrl ? 'url("' + posterUrl + '")' : '';
    blur.dataset.land = '';
    blur.style.backgroundImage = posterUrl ? 'url("' + posterUrl + '")' : '';

    const video = el(d, 'video', 'cb-wall-video');
    video.muted = true;
    video.defaultMuted = true;
    video.loop = !staticOnly;
    video.playsInline = true;
    video.preload = 'auto';
    video.disablePictureInPicture = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    video.setAttribute('aria-hidden', 'true');
    if (posterUrl) video.poster = posterUrl;
    info.video = video;
    frame.append(video);

    const token = sequence;
    let videoFrameWon = false;
    if (posterUrl) sampleImageTheme(posterUrl, token, () => !videoFrameWon);

    let sampledFrame = false;
    const sampleVideoNow = () => {
      if (sampledFrame || dead() || token !== sequence || info.video !== video) return;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;
      sampledFrame = true;
      const seed = extractSeed(video, vw, vh);
      const shot = captureBackdrop(video, vw, vh);
      if (shot && !posterUrl && !blur.style.backgroundImage) {
        blur.style.backgroundImage = 'url("' + shot + '")';
      }
      // Prefer real video frame color when it isn't an almost-black fade-in frame (or when no poster exists).
      if ((!posterUrl || (seed && seed.avgL > 0.055)) && (seed || shot)) {
        videoFrameWon = true;
        onWallTheme?.({ wall: p.wall, seed, backdropUrl: shot, land: '' });
      }
    };

    const onReady = () => {
      if (dead() || token !== sequence || info.video !== video) return;
      video.classList.add('is-ready');
      sampleVideoNow();
      if (staticOnly) {
        if (Number.isFinite(video.duration) && video.duration > 1 && video.currentTime < 0.1) {
          try { video.currentTime = 0.5; } catch {}
        }
        try { video.pause(); } catch {}
      } else if (!shouldPauseMedia()) {
        video.play().catch(() => {});
      }
    };
    const onError = () => {
      if (dead() || token !== sequence || info.video !== video) return;
      info.video = null;
      try { video.removeAttribute('src'); video.load(); } catch {}
      video.remove();
      if (posterUrl) {
        onFallback();
      } else {
        clear();
        report('此视频格式暂不支持播放');
      }
    };
    video.addEventListener('loadeddata', onReady, { once: true });
    video.addEventListener('canplay', onReady, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.src = videoUrl;

    old.classList.remove('is-active');
    oldBlur.classList.remove('is-active');
    frame.classList.add('is-active');
    blur.classList.add('is-active');
    h.toggleAttribute('data-cb-photo', true);
    cancelFade = setTimeout(() => { releaseSlot(oldIdx); }, 850);
  }

  function clear(clearTheme = true) {
    clearTimeout(cancelFade);
    sequence++;
    weMediaSeq++;
    stamp = engineId = weActiveKey = '';
    weRendered = null;
    h.removeAttribute('data-cb-photo');
    for (let i = 0; i < frames.length; i++) {
      frames[i].classList.remove('is-active');
      blurs[i].classList.remove('is-active');
      releaseSlot(i);
    }
    if (clearTheme) onWallTheme?.(null);
  }

  function revokeThumbs(keepIds = null) {
    weThumbSeq++;
    clearTimeout(weThumbGuard);
    weThumbInFlight = false;
    weThumbBatch = [];
    weThumbPending.clear();
    weThumbFailed.clear();
    weThumbQueue = [];
    for (const [id, entry] of weThumbs.entries()) {
      if (keepIds && keepIds.has(id)) continue;
      if (entry?.owned && entry.url) {
        try { URL.revokeObjectURL(entry.url); } catch {}
      }
      weThumbs.delete(id);
    }
  }

  function drainBridgeFiles() {
    const files = Array.from(bridge.files || []);
    try { bridge.value = ''; } catch {}
    return files;
  }

  function album(value) {
    const writing = value !== undefined;
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(albumKey, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('photos');
      request.onerror = request.onblocked = () => reject(new Error('storage'));
      request.onsuccess = () => {
        const db = request.result;
        try {
          const tx = db.transaction('photos', writing ? 'readwrite' : 'readonly');
          const store = tx.objectStore('photos');
          const operation = writing ? (value.length ? store.put(value, 'local') : store.clear()) : store.get('local');
          tx.oncomplete = () => { db.close(); resolve(operation.result || []); };
          tx.onabort = () => { db.close(); reject(new Error('storage')); };
        } catch (err) { db.close(); reject(err); }
      };
    });
  }

  async function scaled(blob) {
    const bitmap = await createImageBitmap(blob);
    try {
      const scale = Math.min(1, 1920 / bitmap.width, 1200 / bitmap.height);
      const canvas = d.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#eee9e2'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', .84);
    } finally { bitmap.close(); }
  }
  const validImage = s => typeof s === 'string' && s.length <= 3200000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(s);

  function drawGallery() {
    if (!active() || mode !== 'gallery') return;
    clearTimeout(timer);
    const count = photos.length || names.length;
    const i = wrap(slot() + off, count);
    shownIndex = i;
    show('gallery-' + i, photos[i], photos.length ? '' : String(i));
    report((photos.length ? '本地照片' : names[i]) + '  ·  ' + (i + 1) + ' / ' + count);
    if (p.rotate) {
      const span = p.rotate * 60000;
      const now = Date.now() - (p.rotate === 1440 ? new Date().getTimezoneOffset() * 60000 : 0);
      timer = setTimeout(drawGallery, span - now % span + 250);
    }
  }

  async function loadGallery() {
    const token = ++sequence;
    if (!loaded) {
      try {
        const stored = await album();
        if (dead() || token !== sequence) return;
        photos = Array.isArray(stored) ? stored.slice(0, 8).filter(validImage) : [];
        try { off = Number(localStorage.getItem(albumKey + ':offset')) || 0; } catch {}
        if (!Number.isSafeInteger(off) || Math.abs(off) > 8) off = 0;
        loaded = true;
      } catch { if (dead() || token !== sequence) return; }
    }
    drawGallery();
  }

  function resetPosition(next, index = 0) {
    const n = photos.length || names.length;
    off = wrap(next ? off + 1 : index - slot(), n);
    try { localStorage.setItem(albumKey + ':offset', String(off)); } catch {}
    drawGallery();
  }

  async function importPhotos(files) {
    if (files.length > 8) { report('一次最多选择 8 张照片'); return; }
    if (files.some(f => !/^image\/(jpeg|webp|png)$/.test(f.type) || f.size > 20 * 1024 * 1024)) {
      report('仅支持单张 20 MB 以内的 JPG、PNG 和 WebP'); return;
    }
    const token = ++sequence;
    try {
      const next = [];
      for (const file of files) {
        report('正在处理  ' + (next.length + 1) + ' / ' + files.length);
        const image = await scaled(file);
        if (dead() || token !== sequence) return;
        if (!validImage(image)) throw new Error('size');
        next.push(image);
      }
      await album(next);
      try { localStorage.setItem(albumKey + ':revision', String(Date.now())); } catch {}
      if (dead() || token !== sequence) { loaded = false; return; }
      loaded = true; photos = next; stamp = ''; resetPosition(false);
    } catch { if (!dead() && token === sequence) report('未能保存，请检查图片格式和本地空间。'); }
  }

  // The offline pack uses a separate request type and never scans Steam.
  function requestFeatured() {
    const entry = featuredWall(mode);
    if (!entry || !active()) return;
    const id = mode;
    const seq = nextMediaSeq();
    if (!stamp) show('preview-' + id, entry.thumb, '');
    report(entry.title + ' · 正在载入');
    clearTimeout(waitResponse);
    waitResponse = setTimeout(() => {
      if (active() && mode === id && currentMediaSeq() === seq) {
        show('preview-' + id, entry.thumb, '');
        report(entry.title + ' · 暂时显示预览图');
      }
    }, 10000);
    // Persist the selected preset before the host checks allowed media.
    queueMicrotask(() => {
      if (active() && mode === id && currentMediaSeq() === seq) sendHost({ type: 'featuredWallpaper', id, seq });
    });
  }

  function receiveFeatured(snapshot, files) {
    const entry = featuredWall(mode);
    if (!entry || !active() || snapshot.id !== mode || snapshot.seq !== currentMediaSeq()) return;
    clearTimeout(waitResponse);
    if (snapshot.state !== 'ready' || !files[0] || (snapshot.video && !files[1])) {
      show('preview-' + mode, entry.thumb, '');
      report(entry.title + ' · 源文件不可用，显示预览图');
      return;
    }
    const urls = files.slice(0, snapshot.video ? 2 : 1).map(file => URL.createObjectURL(file));
    sequence++;
    if (snapshot.video) {
      showVideo('local-' + mode + '-video', urls[0], urls[1], urls, false, () => {
        report(entry.title + ' · 播放不可用，已切换为静态图');
      });
      report(entry.title + ' · 1440p 静音循环');
    } else {
      show('local-' + mode + '-image', urls[0], '', urls);
      report(entry.title + ' · ' + (entry.tag || '高清原图'));
    }
    frames[current].dataset.featured = mode;
  }

  // ---- Wallpaper Engine library, thumbnails & video/image playback ----

  function formatWeStatus(item, media) {
    const title = item?.title || 'Wallpaper Engine';
    const prefix = p.weMode === 'rotate' && weLib?.items?.length
      ? '轮换 · ' + (weRotateIndex + 1) + ' / ' + weLib.items.length + ' · '
      : p.weMode === 'follow'
        ? '跟随桌面 · '
        : '';
    const label = media.kind === 'video'
      ? (p.weVideo ? '动态视频' : '静态预览')
      : media.hd ? '高清原画（静态）'
        : media.mime === 'image/gif' ? '动态预览（GIF）'
          : item?.mediaKind === 'image' ? '静态图片' : '静态预览';
    return prefix + title + ' · ' + (media.fallback ? media.fallback + '，使用' : '') + label;
  }

  function pumpThumbQueue() {
    if (!active() || mode !== 'engine' || weThumbInFlight || !weThumbQueue.length) return;
    const batch = [];
    while (weThumbQueue.length && batch.length < 16) {
      const id = weThumbQueue.shift();
      if (!weThumbs.has(id) && !weThumbPending.has(id) && !weThumbFailed.has(id) && weItemsById.has(id)) {
        weThumbPending.add(id);
        batch.push(id);
      }
    }
    if (!batch.length) return;
    weThumbInFlight = true;
    weThumbBatch = batch;
    const seq = currentThumbSeq();
    clearTimeout(weThumbGuard);
    weThumbGuard = setTimeout(() => {
      if (seq !== currentThumbSeq()) return;
      for (const id of weThumbBatch) weThumbPending.delete(id);
      weThumbBatch = [];
      weThumbInFlight = false;
      pumpThumbQueue();
    }, 6500);
    if (!sendHost({ type: 'wallpaperThumbs', ids: batch, seq })) {
      clearTimeout(weThumbGuard);
      for (const id of weThumbBatch) weThumbPending.delete(id);
      weThumbBatch = [];
      weThumbInFlight = false;
    }
  }

  function requestThumbs(ids) {
    if (!active() || mode !== 'engine' || !Array.isArray(ids) || !ids.length) return;
    for (const id of ids) {
      if (typeof id !== 'string' || weThumbs.has(id) || weThumbPending.has(id) || weThumbFailed.has(id) || !weItemsById.has(id)) continue;
      if (!weThumbQueue.includes(id)) weThumbQueue.push(id);
    }
    pumpThumbQueue();
  }

  function requestWeLibrary(force = false) {
    if (!active() || mode !== 'engine') return;
    clearTimeout(wePollTimer);
    clearTimeout(waitResponse);
    if (force) {
      weLoading = true;
      weForceThumbs = true;
      onLibraryUpdate?.('loading');
    }
    if (!weLib && !engineId) report('正在扫描已下载的 Wallpaper Engine 壁纸…');
    const ok = sendHost({ type: 'wallpaperLibrary', force: Boolean(force) });
    if (ok) {
      if (!weLib) {
        waitResponse = setTimeout(() => {
          if (!weLib && !engineId && mode === 'engine') {
            weLoading = false;
            report('未收到壁纸库信息，请稍后刷新');
            onLibraryUpdate?.('library');
          }
        }, 12000);
      }
    } else {
      weLoading = false;
      report('尚未连接 Borealis 后台');
    }
    if (p.weMode === 'follow') {
      wePollTimer = setTimeout(() => requestWeLibrary(false), 60000);
    }
  }

  function wantsGif(item) {
    return Boolean(p.weGif && item.hasScenePkg && item.animatedPreview && item.mediaKind === 'preview');
  }

  function weItemKey(item) {
    const variant = wantsGif(item) ? 'gif' : p.weVideo ? 'v' : 's';
    return item.id + ':' + variant + ':' + (item.mtime || 0) + ':' + (item.size || 0);
  }

  function requestWeMedia(id, force = false) {
    if (!active() || mode !== 'engine' || !id) return;
    const item = weItemsById.get(id);
    if (!item) return;
    const key = weItemKey(item);
    weShownId = id;
    // Always advance media sequence, even on cache hits, so any in-flight response for another item is discarded.
    const seq = nextMediaSeq();
    if (!force && weRendered && weActiveKey === key && stamp === 'we-' + key) {
      report(formatWeStatus(item, weRendered));
      onLibraryUpdate?.('active');
      return;
    }
    report('正在加载 · ' + item.title);
    onLibraryUpdate?.('active');
    sendHost({ type: 'wallpaperMedia', id, preferVideo: Boolean(p.weVideo), preferGif: wantsGif(item), seq });
  }

  function applyWeSelection(forceMedia = false) {
    clearTimeout(weRotateTimer);
    if (!active() || mode !== 'engine') return;
    if (!weLib) {
      requestWeLibrary(false);
      return;
    }
    if (weLib.state !== 'ready' || !weLib.items.length) {
      clear();
      weShownId = '';
      report(weLib.state === 'empty'
        ? '已找到 Wallpaper Engine 目录，但暂未发现已下载壁纸'
        : '未检测到 Steam 版 Wallpaper Engine 壁纸库');
      onLibraryUpdate?.('active');
      return;
    }

    if (p.weMode === 'follow') {
      clearTimeout(wePollTimer);
      wePollTimer = setTimeout(() => requestWeLibrary(false), 60000);
      if (!weLib.running) {
        clear();
        weShownId = '';
        report('Wallpaper Engine 未运行 · 可切至「自选壁纸」直接浏览全部已下载壁纸');
        onLibraryUpdate?.('active');
        return;
      }
      if (!weLib.activeId || !weItemsById.has(weLib.activeId)) {
        clear();
        weShownId = '';
        report('未识别到当前桌面壁纸 · 可切至「自选壁纸」自由挑选');
        onLibraryUpdate?.('active');
        return;
      }
      requestWeMedia(weLib.activeId, forceMedia);
      return;
    }

    if (p.weMode === 'rotate') {
      const count = weLib.items.length;
      const idx = wrap(slot() + weRotateOff, count);
      weRotateIndex = idx;
      const chosen = weLib.items[idx];
      requestWeMedia(chosen.id, forceMedia);
      if (p.rotate) {
        const span = p.rotate * 60000;
        const now = Date.now() - (p.rotate === 1440 ? new Date().getTimezoneOffset() * 60000 : 0);
        weRotateTimer = setTimeout(() => applyWeSelection(false), span - now % span + 250);
      }
      return;
    }

    // Default: 'pick' mode — user's chosen wallpaper, falling back to active desktop or first item.
    const targetId = (p.weId && weItemsById.has(p.weId))
      ? p.weId
      : (weLib.activeId && weItemsById.has(weLib.activeId))
        ? weLib.activeId
        : weLib.items[0].id;
    requestWeMedia(targetId, forceMedia);
  }

  async function receive(snapshot) {
    const bridgeFiles = snapshot?.fromBridge ? drainBridgeFiles() : [];
    if (snapshot?.type === 'featured') { receiveFeatured(snapshot, bridgeFiles); return; }
    if (dead() || p.wall !== 'engine' || mode !== 'engine') return;

    // If a thumbnail batch arrives while hidden, still release pending state so visibility return never stalls.
    if (document.hidden) {
      if (snapshot?.type === 'thumbs' && String(snapshot.seq || '') === currentThumbSeq()) {
        clearTimeout(weThumbGuard);
        for (const id of weThumbBatch) weThumbPending.delete(id);
        weThumbBatch = [];
        weThumbInFlight = false;
      }
      return;
    }

    // 1. Library metadata snapshot
    if (snapshot?.type === 'library') {
      clearTimeout(waitResponse);
      weLoading = false;
      const items = Array.isArray(snapshot.items) ? snapshot.items : [];
      const nextIds = new Set(items.map(it => it.id));
      const dropAll = weForceThumbs;
      weForceThumbs = false;
      revokeThumbs(dropAll ? null : nextIds);
      weItemsById = new Map(items.map(it => [it.id, it]));
      weLib = {
        state: snapshot.state || (items.length ? 'ready' : 'not_found'),
        running: Boolean(snapshot.running),
        activeId: snapshot.activeId || null,
        items,
        scannedAt: snapshot.scannedAt || Date.now(),
      };
      if (dropAll) { weActiveKey = ''; stamp = ''; }
      applyWeSelection(dropAll);
      onLibraryUpdate?.('library');
      return;
    }

    // 2. Thumbnail batch response
    if (snapshot?.type === 'thumbs') {
      const expectedSeq = currentThumbSeq();
      if (snapshot.seq !== undefined && String(snapshot.seq) !== expectedSeq && Number(snapshot.seq) !== weThumbSeq) return;
      clearTimeout(weThumbGuard);
      const entries = Array.isArray(snapshot.entries) ? snapshot.entries : [];
      const returnedIds = new Set();
      const hydrated = [];
      for (let i = 0; i < entries.length; i++) {
        const meta = entries[i];
        if (!meta?.id) continue;
        returnedIds.add(meta.id);
        weThumbPending.delete(meta.id);
        let url = '';
        let owned = false;
        if (snapshot.fromBridge && bridgeFiles[i]) {
          url = URL.createObjectURL(bridgeFiles[i]);
          owned = true;
        } else if (meta.url) {
          url = safeUrl(meta.url, meta.kind);
        }
        if (url) {
          const prev = weThumbs.get(meta.id);
          if (prev?.owned && prev.url) { try { URL.revokeObjectURL(prev.url); } catch {} }
          weThumbs.set(meta.id, { url, kind: meta.kind || 'image', owned });
          hydrated.push(meta.id);
        }
      }
      for (const sentId of weThumbBatch) {
        weThumbPending.delete(sentId);
        if (!returnedIds.has(sentId)) weThumbFailed.add(sentId);
      }
      weThumbBatch = [];
      weThumbInFlight = false;
      if (hydrated.length) onLibraryUpdate?.('thumbs', hydrated);
      pumpThumbQueue();
      return;
    }

    // 3. Active wallpaper media response (video or image)
    if (snapshot?.type === 'media') {
      const expectedMedia = currentMediaSeq();
      if (snapshot.seq !== undefined && String(snapshot.seq) !== expectedMedia && Number(snapshot.seq) !== weMediaSeq) return;
      if (weShownId && snapshot.id && snapshot.id !== weShownId) return;
      clearTimeout(waitResponse);
      if (snapshot.state !== 'ready') {
        clear();
        report('此壁纸文件暂不可用，请刷新壁纸库或更换壁纸');
        return;
      }
      let mediaUrl = '';
      let posterUrl = '';
      const owned = [];
      if (snapshot.fromBridge) {
        if (bridgeFiles[0]) {
          mediaUrl = URL.createObjectURL(bridgeFiles[0]);
          owned.push(mediaUrl);
        }
        if (snapshot.hasPoster && bridgeFiles[1]) {
          posterUrl = URL.createObjectURL(bridgeFiles[1]);
          owned.push(posterUrl);
        }
      } else {
        mediaUrl = safeUrl(snapshot.url, snapshot.mediaKind);
        posterUrl = safeUrl(snapshot.posterUrl, 'image');
      }
      if (!mediaUrl) {
        for (const u of owned) { try { URL.revokeObjectURL(u); } catch {} }
        clear();
        report('未能加载此壁纸媒体');
        return;
      }
      const item = weItemsById.get(snapshot.id) || { id: snapshot.id, title: snapshot.title || 'Wallpaper Engine', mtime: 0, size: 0 };
      const key = weItemKey(item);
      const media = { kind: snapshot.mediaKind, mime: snapshot.mediaMime, hd: Boolean(snapshot.hdSource) };
      let prepared = null;
      if (media.hd && media.kind === 'image' && posterUrl) {
        prepared = await inspectLayer(mediaUrl);
        const seed = prepared?.seed;
        // Do not replace a dark photograph merely because it is dark. Require a
        // substantially brighter, non-flat project preview for near-black layers.
        if (!prepared || seed?.flat || seed?.avgL < 0.04) {
          const preview = await inspectLayer(posterUrl);
          if (preview && (!prepared || (preview.seed && !preview.seed.flat &&
              (seed.flat || preview.seed.avgL > 0.13)))) {
            mediaUrl = posterUrl;
            media.hd = false;
            media.mime = snapshot.posterMime || item.previewMime;
            media.fallback = !prepared ? '原画解码失败' : '场景图层不完整';
            prepared = preview;
          }
        }
      }
      if (media.mime === 'image/gif') {
        prepared ??= await inspectLayer(mediaUrl);
        if (prepared) prepared.gif = true;
      }
      // A click, refresh or unmount can win while either image is decoding.
      if (!active() || mode !== 'engine' || expectedMedia !== currentMediaSeq()) {
        for (const u of owned) URL.revokeObjectURL(u);
        return;
      }
      if (media.kind === 'image' && owned.length > 1) {
        for (const u of owned) if (u !== mediaUrl) URL.revokeObjectURL(u);
        owned.splice(0, owned.length, mediaUrl);
      }
      weActiveKey = key;
      weRendered = media;
      weShownId = snapshot.id;
      sequence++;
      if (media.kind === 'video') {
        showVideo('we-' + key, mediaUrl, posterUrl, owned, !p.weVideo, () => {
          if (weRendered !== media) return;
          Object.assign(media, { kind: 'image', hd: false, mime: snapshot.posterMime || item.previewMime, fallback: '视频解码失败' });
          if (weShownId === item.id) report(formatWeStatus(item, media));
        });
      } else {
        show('we-' + key, mediaUrl, '', owned, prepared);
      }
      report(formatWeStatus(item, media));
      onLibraryUpdate?.('active');
      return;
    }

    // 4. Legacy single-preview response fallback (backward compatible)
    clearTimeout(waitResponse);
    const token = ++sequence;
    if (snapshot?.state === 'unchanged' && engineId) { report('已同步  ·  每分钟检查一次'); return; }
    if (snapshot?.state !== 'ready' || !/^data:image\/(jpeg|png|gif|webp);base64,/.test(snapshot?.image || '')) {
      clear();
      report(snapshot?.state === 'offline' ? '请先启动 Wallpaper Engine' : snapshot?.state === 'ambiguous'
        ? '需要唯一的 Steam 壁纸项目，多屏请选择相同壁纸' : '未找到可用的项目预览图');
      return;
    }
    try {
      const bytes = Uint8Array.from(atob(snapshot.image.split(',')[1]), s => s.charCodeAt(0));
      const src = await scaled(new Blob([bytes], { type: snapshot.image.split(';')[0].slice(5) }));
      if (!active() || token !== sequence) return;
      engineId = snapshot.id;
      show(engineId, src, '');
      report('已同步  ·  每分钟检查一次');
    } catch { if (!dead() && token === sequence) { clear(); report('此预览格式暂不支持'); } }
  }

  function sync() {
    if (dead()) return;
    syncMediaPlayback();
    const wallChanged = mode !== p.wall;
    const rotateChanged = interval !== p.rotate;
    const motionChanged = featuredMotion !== p.featuredMotion;
    featuredMotion = p.featuredMotion;
    h.toggleAttribute('data-cb-featured-motion', Boolean(featuredWall(p.wall)) && featuredMotion);
    if (!wallChanged && motionChanged && featuredWall(mode)?.video) {
      if (slots[current].video) { slots[current].staticOnly = !featuredMotion; syncMediaPlayback(); }
      requestFeatured();
      return;
    }
    const weChanged = weMode !== p.weMode || weId !== p.weId || weVideo !== p.weVideo || weGif !== p.weGif;
    if (!wallChanged && !rotateChanged && !weChanged) return;

    const prevMode = mode;
    const prevWeMode = weMode;
    const prevWeVideo = weVideo;
    mode = p.wall;
    interval = p.rotate;
    weMode = p.weMode;
    weId = p.weId;
    weVideo = p.weVideo;
    weGif = p.weGif;

    if (wallChanged) {
      if (prevMode === 'gallery') { photos = []; loaded = false; }
      if (prevMode === 'engine') {
        revokeThumbs();
        weLib = null;
        weItemsById.clear();
        weShownId = '';
        weActiveKey = '';
        weLoading = false;
        clearTimeout(wePollTimer);
        clearTimeout(weRotateTimer);
      }
      if (!featuredWall(mode) || !featuredWall(prevMode)) clear();
      report('');
      sequence++;
      clearTimeout(timer);
      clearTimeout(waitResponse);
      if (mode === 'gallery') loadGallery();
      else if (featuredWall(mode)) requestFeatured();
      else if (mode === 'engine') queueMicrotask(() => requestWeLibrary(false));
      return;
    }

    if (mode === 'gallery' && rotateChanged) {
      sequence++;
      clearTimeout(timer);
      if (loaded) resetPosition(false, shownIndex);
      else loadGallery();
      return;
    }

    if (mode === 'engine') {
      clearTimeout(weRotateTimer);
      if (weMode !== 'follow') clearTimeout(wePollTimer);
      if (prevWeMode !== weMode && weMode === 'rotate' && weLib?.items?.length && weShownId) {
        const curIdx = weLib.items.findIndex(it => it.id === weShownId);
        if (curIdx >= 0) {
          weRotateOff = wrap(curIdx - slot(), weLib.items.length);
          try { localStorage.setItem(weOffsetKey, String(weRotateOff)); } catch {}
        }
      } else if (rotateChanged && weMode === 'rotate' && weLib?.items?.length) {
        weRotateOff = wrap(weRotateIndex - slot(), weLib.items.length);
        try { localStorage.setItem(weOffsetKey, String(weRotateOff)); } catch {}
      }
      if (prevWeMode !== weMode && weMode === 'follow') {
        requestWeLibrary(false);
      } else {
        applyWeSelection(prevWeVideo !== weVideo);
      }
    }
  }

  // Pause both scene previews and videos with the rest of the stage.
  const stateObserver = new MutationObserver(() => syncMediaPlayback());
  stateObserver.observe(h, { attributes: true, attributeFilter: ['data-cb-still', 'data-cb-paused'] });

  on(document, 'visibilitychange', () => {
    clearTimeout(timer);
    clearTimeout(waitResponse);
    clearTimeout(wePollTimer);
    clearTimeout(weRotateTimer);
    syncMediaPlayback();
    if (document.hidden) return;
    if (mode === 'gallery') loadGallery();
    else if (featuredWall(mode) && (frames[current].dataset.featured !== mode ||
        (featuredWall(mode)?.video && Boolean(slots[current].video) !== featuredMotion))) requestFeatured();
    else if (mode === 'engine') {
      if (!weLib || p.weMode === 'follow') requestWeLibrary(false);
      else applyWeSelection(false);
      pumpThumbQueue();
      onLibraryUpdate?.('visible');
    }
  });

  on(window, 'storage', event => {
    if (event.key === albumKey + ':revision') {
      loaded = false; photos = [];
      if (mode === 'gallery') { clear(); loadGallery(); }
    } else if (event.key === albumKey + ':offset' && loaded) {
      const value = Number(event.newValue);
      if (Number.isSafeInteger(value) && Math.abs(value) <= 8) {
        off = value;
        drawGallery();
      }
    } else if (event.key === weOffsetKey && mode === 'engine' && p.weMode === 'rotate') {
      const value = Number(event.newValue);
      if (Number.isSafeInteger(value) && Math.abs(value) <= 10000) {
        weRotateOff = value;
        applyWeSelection(false);
      }
    }
  });

  ac.signal.addEventListener('abort', () => {
    stateObserver.disconnect();
    clearTimeout(timer);
    clearTimeout(waitResponse);
    clearTimeout(cancelFade);
    clearTimeout(wePollTimer);
    clearTimeout(weRotateTimer);
    clearTimeout(weThumbGuard);
    clear(false);
    revokeThumbs();
    bridge.remove();
    photos = [];
    statusNode = null;
    updateControls = null;
    onLibraryUpdate = null;
  }, { once: true });

  return {
    sync,
    receive,
    refresh: () => requestWeLibrary(true),
    importPhotos,
    status(n, update) { statusNode = n; updateControls = update; report(status); },
    bindLibrary(fn) { onLibraryUpdate = fn; },
    libraryState() {
      return { lib: weLib, loading: weLoading, shownId: weShownId, thumbs: weThumbs };
    },
    debugSeq() { return { thumb: currentThumbSeq(), media: currentMediaSeq() }; },
    requestThumbs,
    pickEngine(id) {
      if (!id) return;
      p.weId = id;
      p.weMode = 'pick';
      weId = id;
      weMode = 'pick';
      applyWeSelection(false);
    },
    next() {
      if (mode === 'engine') {
        const count = weLib?.items?.length || 0;
        if (!count) return;
        weRotateOff = wrap(weRotateOff + 1, count);
        try { localStorage.setItem(weOffsetKey, String(weRotateOff)); } catch {}
        applyWeSelection(false);
      } else {
        resetPosition(true);
      }
    },
    hasPhotos() { return loaded && photos.length > 0; },
  };
}
