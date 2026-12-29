// GPL-3.0-only • Codex Borealis main host adapter (standalone + Prism coexistence).
if (!META.test && (window.top !== window || location.protocol !== 'app:' || location.host !== '-' || location.pathname !== '/index.html')) {
  return 'wrong target';
}

// Cleanly remove any older trial prototype or prior instance before mounting.
try { window.__codexBorealisTrial?.dispose?.(); } catch {}
const key = META.globalKey;
const previous = window[key]?.info?.();
try { window[key]?.dispose?.(); } catch {}

const LS_KEY = 'codex-borealis:prefs-v1';
let active = null;
let enabled = true;
let pending = 0;
let lastError = '';
let disposed = false;
let liveStats = INITIAL_STATS || null;
let hadChatSession = false;

const defaultPrefs = {
  preset: 'terracotta',
  polarity: 'auto',
  orbMode: 'velvet3d',
  skin: null,
  paused: false,
  clock: true,
  greet: true,
  subtitle: true,
  props: true,
  orb: true,
  bar: true,
  swatches: true,
  width: 692,
  wall: 'flow',
  featuredMotion: true,
  wallFit: 'cover',
  wallPos: 'center',
  wallScope: 'tint',
  rotate: 15,
  weMode: 'pick',
  weId: null,
  weVideo: true,
  weGif: false,
  strength: 65,
  zoom: 100,
  fps: '60',
  idlePause: true,
  quotaForecast: true,
  sound: true,
  bubble: true,
  raised: true,
  mark: true,
  ambientFx: true,
  actionOrb: true,
  celebrate: true,
  hourChime: false,
};

function readLocalPrefs() {
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw || raw.length > 4096) return null;
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : null;
  } catch {
    return null;
  }
}

const prefs = Object.assign(
  {},
  defaultPrefs,
  readLocalPrefs() || {},
  INITIAL_PREFS && typeof INITIAL_PREFS === 'object' ? INITIAL_PREFS : {},
  previous?.prefs && typeof previous.prefs === 'object' ? previous.prefs : {}
);

const featuredWall = id => META.featured.find(item => item.id === id);
const isMediaWall = id => id === 'engine' || id === 'gallery' || Boolean(featuredWall(id));
function checkWallChoice() {
  if (!['flow', 'dots', 'grid', 'plain', 'gallery', 'engine'].includes(prefs.wall) && !featuredWall(prefs.wall)) prefs.wall = 'flow';
}
checkWallChoice();
const ctl = new AbortController();
const homeSel = '[data-composer-placement="home"]';

function listen(target, type, fn, abort = ctl, capture = false) {
  target.addEventListener(type, fn, { signal: abort.signal, capture });
}

function el(d, t, c, txt) {
  const n = d.createElement(t);
  if (c) n.className = c;
  if (txt != null) n.textContent = txt;
  return n;
}

function sendHost(payload) {
  if (disposed) return false;
  const fn = window[META.bindingName];
  if (typeof fn !== 'function') return false;
  try {
    fn(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function persistPrefs() {
  try {
    window.localStorage.setItem(LS_KEY, JSON.stringify(prefs));
  } catch {}
  sendHost({ type: 'savePrefs', prefs: { ...prefs } });
}

// Lightweight host Web Audio fallback for Dock clicks outside the home iframe.
let hostAudioCtx = null;
function playHostAudio(kind = 'tap') {
  if (!prefs.sound || prefs.paused || document.hidden) return;
  if (active?.playAudio?.(kind)) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (typeof AC !== 'function') return;
    if (!hostAudioCtx) hostAudioCtx = new AC();
    if (hostAudioCtx.state === 'suspended') hostAudioCtx.resume().catch(() => {});
    const t0 = hostAudioCtx.currentTime;
    const osc = hostAudioCtx.createOscillator();
    const g = hostAudioCtx.createGain();
    const isOn = kind === 'toggle_on';
    const isOff = kind === 'toggle_off';
    osc.type = isOn ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(isOn ? 1760 : isOff ? 2280 : 2200, t0);
    osc.frequency.exponentialRampToValueAtTime(isOn ? 2820 : isOff ? 1520 : 1540, t0 + 0.014);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(isOn ? 0.16 : 0.12, t0 + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.015);
    osc.connect(g);
    g.connect(hostAudioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.018);
  } catch {}
}

// Animate existing Context Viewer / Usage Monitor popovers cleanly without modifying them.
const panels = [
  { host: '#ccv-toolbar-host-portal', card: '.pop', origin: '85% top', offset: '-9px', scale: '.978' },
  { host: '[data-codex-usage-ui="monitor"]', card: '.usage-popover', origin: 'bottom left', offset: '9px', scale: '1' },
];

function syncPanels(allow) {
  for (const p of panels) {
    const root = allow && document.querySelector(p.host)?.shadowRoot;
    if (root && p.style?.parentNode === root) continue;
    p.style?.remove();
    p.style = null;
    if (!root) continue;
    const c = p.card;
    p.style = el(document, 'style', '', `
      @media(prefers-reduced-motion:no-preference){
        ${c}{animation:none!important;transform-origin:${p.origin};opacity:1;translate:0 0;scale:1;
         transition:opacity .17s ease,translate .32s cubic-bezier(.18,.9,.25,1.08),scale .32s cubic-bezier(.18,.9,.25,1.08),display .32s allow-discrete}
        ${c}[hidden]{opacity:0;translate:0 ${p.offset};scale:${p.scale};pointer-events:none!important;transition-duration:.14s}
        @starting-style{${c}:not([hidden]){opacity:0;translate:0 ${p.offset};scale:${p.scale}}}
      }`);
    root.append(p.style);
  }
}

const panelObserver = new MutationObserver((ms) => {
  if (!enabled || prefs.paused) return;
  for (const m of ms) {
    for (const n of m.addedNodes) {
      if (n.nodeType === 1 && panels.some((p) => n.matches(p.host))) {
        syncPanels(true);
        return;
      }
    }
  }
});
panelObserver.observe(document.body, { childList: true });
ctl.signal.addEventListener('abort', () => { panelObserver.disconnect(); syncPanels(false); }, { once: true });
syncPanels(!prefs.paused);

function resolvePolarity() {
  if (prefs.polarity === 'light' || prefs.polarity === 'dark') return prefs.polarity;
  return prefs.preset === 'deep_night' ? 'dark' : 'light';
}

const living = createLivingFx({
  prefs,
  getPolarity: resolvePolarity,
  isEnabled: () => enabled,
  isHomeActive: () => Boolean(active),
  playHostAudio,
  onHourChime: () => active?.pulseClockHour?.(),
});

const shell = createShell({
  prefs,
  getPolarity: resolvePolarity,
  playHostAudio,
  onPresetChange(id) {
    prefs.preset = id;
    prefs.skin = null;
    persistPrefs();
    active?.syncExternalPreset?.(id);
    living.sync();
  },
  onPolarityChange(mode) {
    prefs.polarity = mode;
    persistPrefs();
    active?.syncExternalPreset?.(prefs.preset);
    living.sync();
  },
  onPrefsChange() {
    persistPrefs();
    active?.syncExternalPrefs?.();
    living.sync();
  },
});

function mount(box, container) {
  const ac = new AbortController();
  const f = document.createElement('iframe');
  const style = el(document, 'style', '', hostCSS);
  f.id = 'codex-borealis-stage';
  f.title = 'Borealis · 新聊天';
  f.tabIndex = -1;
  const tags = [];
  const mark = (n, k) => { n.setAttribute('data-cb-' + k, ''); tags.push([n, k]); };

  let stage;
  let audioCtrl;
  let islandsApi;
  let settings;
  let observer;
  let fallback;
  let idle;
  let forecastTimer;
  let raf;
  let closed = false;
  let rectTimer;
  let guard;

  const clear = () => {
    if (closed) return;
    closed = true;
    ac.abort();
    observer?.disconnect();
    clearTimeout(fallback);
    clearTimeout(forecastTimer);
    clearTimeout(idle);
    clearTimeout(rectTimer);
    clearTimeout(guard);
    cancelAnimationFrame(raf);
    try { audioCtrl?.destroy?.(); } catch {}
    try { stage?.destroy?.(); } catch {}
    f.remove();
    style.remove();
    for (const [n, k] of tags) n.removeAttribute('data-cb-' + k);
    for (const k of ['paper', 'ink', 'muted', 'accent', 'shift', 'width', 'dx', 'scale']) box.style.removeProperty('--cb-' + k);
    for (const k of ['data-cb-settings', 'data-cb-open']) box.removeAttribute(k);
  };

  try {
    document.head.append(style);
    mark(container, 'container');
    if (getComputedStyle(container).position === 'static') mark(container, 'position');
    container.append(f);

    const w = f.contentWindow;
    const d = w.document;
    const h = d.documentElement;
    const on = (target, type, fn, capture = false) => listen(target, type, fn, ac, capture);
    const mem = new Map();
    const storage = {
      setItem: (k, v) => mem.set(k, String(v)),
      getItem: (k) => mem.get(k) ?? null,
      removeItem: (k) => mem.delete(k),
    };
    const polarity = resolvePolarity;
    const attr = (name, v) => h.setAttribute('data-ag-borealis-' + name, v);

    h.setAttribute('data-ag-theme-id', 'borealis');
    h.lang = 'zh-CN';
    attr('home-active', 1);
    attr('sidebar-collapsed', 1);
    attr('motion', 'full');
    attr('preset', prefs.preset);
    attr('polarity', polarity());
    h.setAttribute('data-ag-br-fps', prefs.fps === 'full' ? 'native' : prefs.fps);

    const face = new w.FontFace('Google Sans Flex', 'url(' + textures['google-sans-flex-latin-full-normal.woff2'] + ')', { weight: '100 1000' });
    d.fonts.add(face);
    face.load().catch(() => {});
    d.head.append(el(d, 'style', '', css));

    const home = el(d, 'main', 'agy-home');
    d.body.append(home);
    const dummy = el(d, 'section');
    dummy.dataset.testid = 'agent-input-box';
    dummy.style.cssText = 'position:absolute;bottom:94px;pointer-events:none!important;visibility:hidden';
    home.append(dummy);

    // Unified rAF clock: uncapped native refresh in 'full' mode, selectable 60 / 30 fps caps.
    const rq = w.requestAnimationFrame.bind(w);
    const cancel = w.cancelAnimationFrame.bind(w);
    const queue = new Map();
    let next = 0;
    let running = false;
    let last = 0;

    function tick(t) {
      if (closed) return;
      const cap = prefs.fps === '30' ? 1000 / 30 - 1 : prefs.fps === '60' ? 1000 / 60 - 1 : 0;
      if (!cap || t - last >= cap) {
        last = t;
        const batch = Array.from(queue);
        queue.clear();
        for (const [, cb] of batch) {
          try { cb(t); } catch (e) { lastError = e.message; }
        }
      }
      if (queue.size) rq(tick);
      else running = false;
    }

    w.requestAnimationFrame = (cb) => {
      queue.set(++next, cb);
      if (!running) { running = true; rq(tick); }
      return next;
    };
    w.cancelAnimationFrame = (id) => queue.delete(id);

    w.__agPrismBorealisAssetBridge = {
      loadAssetObjectUrl: async (name) => {
        const file = name.split('/').pop();
        if (!Object.hasOwn(textures, file)) throw Error('Unknown texture: ' + file);
        return textures[file];
      },
    };

    load(
      w, w, w, d, w.performance,
      w.requestAnimationFrame, w.cancelAnimationFrame,
      w.ResizeObserver, w.CustomEvent, w.setTimeout.bind(w), w.clearTimeout.bind(w), w.navigator,
      w.Image, w.HTMLElement, w.Element, w.HTMLCanvasElement,
      storage, storage, w.location
    );

    const mods = w.__agPrismBorealisModules;
    const ht = mods.homeTheater;
    for (const k of ['createInspirationRowController', 'createHomeRailJellyController']) delete ht[k];
    ht.readCachedUsage = () => null;
    ht.writeSavedSkin = () => {};
    ht.readSavedSkin = () => prefs.skin || undefined;

    const reduce = () => prefs.paused || w.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof mods.createCeramicAudioController === 'function') {
      audioCtrl = mods.createCeramicAudioController({
        config: { soundEnabled: prefs.sound },
        isSuspended: () => closed || prefs.paused || document.hidden,
        isReducedMotion: reduce,
      });
    }
    const playAudio = (kind = 'tap', opts = null) => Boolean(audioCtrl?.play?.(kind, opts));
    const setAudioEnabled = (onFlag) => { audioCtrl?.setEnabled?.(Boolean(onFlag)); };

    const time = (t) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const num = (n) => n.toLocaleString('en-US');
    const compact = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : num(n));
    const label = ({ minutes: m }) => m === 10080 ? '每周' : m === 1440 ? '每日'
      : m % 1440 === 0 ? m / 1440 + ' 天' : m % 60 === 0 ? m / 60 + ' 小时' : m + ' 分钟';

    const origFillRuler = ht.fillRuler;
    const getForecast = x => prefs.quotaForecast && forecastHint(x, liveStats?.quotaSync);
    const renderRulerButton = (docRef, btn) => {
      const isQ = btn.dataset.panel === 'quotas';
      const quota = liveStats?.windows || [];
      const items = isQ
        ? quota.slice(0, 2).map((x, i) => ({ label: label(x), value: x.left + '%', dot: i ? 'is-sage' : 'is-cobalt', sepBefore: !!i }))
        : Number.isFinite(liveStats?.tokens)
          ? [{ label: 'Token', value: compact(liveStats.tokens), valFirst: true }]
          : [];
      const result = origFillRuler(docRef, btn, items, isQ ? '额度' : '用量总览');
      btn.title = (liveStats?.plan ? liveStats.plan + ' · ' : '') + (isQ ? '剩余额度' : '账户累计用量') + ' · ' + statsCaption(liveStats, isQ, time);
      if (isQ) {
        const warnings = [];
        btn.querySelectorAll('.ag-br-home-stat-dot').forEach((dot, i) => {
          const hint = getForecast(quota[i]);
          dot.classList.toggle('cb-warning', Boolean(hint?.warning));
          if (hint?.warning) warnings.push(label(quota[i]) + '额度' + hint.label);
        });
        if (warnings.length) {
          btn.title += '\n' + warnings.join('\n');
          btn.setAttribute('aria-description', warnings.join('，'));
        } else btn.removeAttribute('aria-description');
        clearTimeout(forecastTimer);
        if (quota.some(getForecast)) {
          const expires = Math.min(liveStats.quotaSync.at + 180000, ...quota.filter(getForecast).map(x => x.reset));
          forecastTimer = setTimeout(() => { if (!closed) updateLiveStats(); }, Math.max(1, expires - Date.now() + 1));
        }
      }
      return result;
    };
    ht.fillRuler = (docRef, btn) => renderRulerButton(docRef, btn);

    islandsApi = installIslands({
      w, d, mods, box,
      getStats: () => liveStats,
      getForecast,
      requestRefresh: () => sendHost({ type: 'refreshStats' }),
      label, num, compact, time, on, reduce, rq, cancel, playAudio,
    });

    // Circular ViewTransition radiating from the clicked swatch or settings card.
    let transition;
    let forward = false;
    let sequence = 0;
    on(d, 'click', (e) => {
      const swatch = e.target.closest?.('button[data-preset]');
      if (!swatch || forward || swatch.dataset.preset === prefs.preset || reduce() || !d.startViewTransition) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      playAudio('tap');
      const serial = ++sequence;
      transition?.skipTransition();
      const r = swatch.getBoundingClientRect();
      const origin = d.__cbClickOrigin;
      d.__cbClickOrigin = null;
      const x = origin ? origin.x : (r.width ? r.left + r.width / 2 : w.innerWidth / 2);
      const y = origin ? origin.y : (r.height ? r.top + r.height / 2 : w.innerHeight / 2);
      const radius = Math.ceil(Math.hypot(Math.max(x, w.innerWidth - x), Math.max(y, w.innerHeight - y)));
      for (const [name, v] of Object.entries({ x, y, r: radius })) h.style.setProperty('--vt-' + name, v + 'px');
      let applied = false;
      const swap = () => {
        if (applied || closed || serial !== sequence) return;
        applied = true;
        forward = true;
        try { swatch.click(); } finally { forward = false; }
      };
      try {
        w.dispatchEvent(new w.Event('ag-br:vt-pause'));
        const vt = d.startViewTransition(swap);
        transition = vt;
        vt.ready.catch(() => {});
        vt.finished.catch(swap).finally(() => {
          if (transition !== vt || closed) return;
          transition = null;
          w.dispatchEvent(new w.Event('ag-br:vt-resume'));
        });
      } catch {
        swap();
        w.dispatchEvent(new w.Event('ag-br:vt-resume'));
      }
    }, true);
    ac.signal.addEventListener('abort', () => { sequence++; transition?.skipTransition(); }, { once: true });

    function colors() {
      const spec = mods.homeHelpers.resolveStudio(prefs.preset, polarity());
      const dark = polarity() === 'dark';
      const tinted = shell.currentMonet?.();
      const vals = tinted ? {
        paper: tinted.card,
        ink: tinted.ink,
        muted: tinted.muted,
        accent: tinted.accent,
      } : {
        paper: dark ? (prefs.preset === 'terracotta' ? '#25201d' : prefs.preset === 'porcelain' ? '#1e2724' : prefs.preset === 'lilac_mint' ? '#231f2c' : '#191d2a') : '#fffefc',
        ink: dark ? '#f4f7ff' : '#28221f',
        muted: dark ? '#b4bcd1' : '#847972',
        accent: spec.accent || '#c25e28',
      };
      for (const [k, v] of Object.entries(vals)) box.style.setProperty('--cb-' + k, v);
    }

    stage = mods.homeStage.createHomeStageController(d, {
      initialSkin: prefs.skin || undefined,
      initialOrbMode: prefs.orbMode === 'static' ? 'static' : 'velvet3d',
      onPresetSelected: (id) => {
        prefs.preset = id;
        attr('polarity', polarity());
        attr('preset', id);
        stage.syncStudio(polarity(), id, { orbSkin: prefs.skin || undefined });
        colors();
        shell.sync();
        living.sync();
        settings?.sync(false);
        persistPrefs();
      },
      onSkinSelected: (id) => {
        prefs.skin = id;
        playAudio('toy');
        settings?.sync(false);
        persistPrefs();
      },
    });
    stage.syncStudio(polarity(), prefs.preset, { isInit: true, orbSkin: prefs.skin || undefined });
    if (prefs.orbMode === 'static') stage.setOrbMode('static', { persist: false });
    stage.syncVisibility();
    if (!home.querySelector('.ag-br-home-stage-layer')) throw Error('Borealis could not mount');

    fallback = setTimeout(() => {
      if (!closed && !stage.getDebugState().orb?.ready) stage.setOrbMode('static', { persist: false });
    }, 7000);

    mark(box, 'native');
    colors();
    for (let cur = box; cur && cur !== container; cur = cur.parentElement) {
      const p = cur.parentElement;
      if (p !== container) mark(p, 'path');
      for (const s of p.children) {
        if (s === cur || s === f || s.tagName === 'STYLE' || s.matches('header,nav,[role=banner],[data-app-shell-header],[data-app-shell-sidebar],[role=dialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]')) continue;
        const r = s.getBoundingClientRect();
        if (s.id === 'codex-prism-heatmap' || (r.height && r.top >= container.getBoundingClientRect().top && r.width > 80 && !(r.height < 65 && r.top < container.getBoundingClientRect().top + 8) && getComputedStyle(s).position !== 'fixed')) {
          mark(s, 'hidden');
        }
      }
    }

    const layout = () => {
      if (!box.isConnected || closed || box.hasAttribute('data-cb-settings')) return;
      const fr = f.getBoundingClientRect();
      const br = box.getBoundingClientRect();
      if (!fr.height || !br.height) return;
      const scale = fr.height / f.clientHeight || 1;
      const foot = fr.width < 530 ? 112 : Math.min(128, Math.max(94, fr.height * 0.145));
      // ResizeObserver can fire mid-transition. Remove the *rendered* offset,
      // not the previous target, or a second layout can push the editor offscreen.
      const renderedY = parseFloat(getComputedStyle(box).translate.split(' ')[1]) || 0;
      const height = box.offsetHeight;
      const bottom = br.top + (br.height + height * scale) / 2;
      const gap = foot + height;
      const shift = Math.round(renderedY + (fr.bottom - bottom - foot) / scale);
      box.style.setProperty('--cb-shift', shift + 'px');
      h.style.setProperty('--gap', gap + 'px');
      dummy.style.height = height + 'px';
      dummy.style.bottom = foot + 'px';
      const hero = d.querySelector('.ag-br-home-hero');
      if (hero) hero.style.top = Math.max(58, Math.min(fr.height * 0.335, (fr.height - gap - 28) * 0.57)) + 'px';
      const sub = d.querySelector('.ag-br-home-subtitle-wrap');
      if (sub) sub.style.visibility = fr.height - gap < 238 ? 'hidden' : 'visible';

      clearTimeout(guard);
      guard = setTimeout(() => {
        if (closed || document.hidden || !box.isConnected || !box.matches(homeSel) || box.hasAttribute('data-cb-open') || box.hasAttribute('data-cb-settings')) return;
        const ed = box.querySelector('[contenteditable=true],textarea');
        const r = ed?.getBoundingClientRect();
        if (!r || !r.width || !r.height) return;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 16));
        if (hit === f || r.bottom < fr.top || r.top > fr.bottom) {
          enabled = false;
          syncPanels(false);
          lastError = 'Native composer blocked. Original home restored.';
          schedule();
        }
      }, 450);
    };

    const scheduleLayout = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(layout); };
    layout();
    observer = new ResizeObserver(scheduleLayout);
    observer.observe(box);
    observer.observe(f);
    on(d, 'close', scheduleLayout, true);

    let background = !document.hasFocus();
    const motionQuery = w.matchMedia('(prefers-reduced-motion: reduce)');
    function wake() {
      clearTimeout(idle);
      const stop = prefs.paused || document.hidden || background || motionQuery.matches;
      h.toggleAttribute('data-cb-paused', prefs.paused);
      h.toggleAttribute('data-cb-still', stop);
      stage.setSuspended(stop);
      if (!stop && prefs.idlePause) {
        idle = setTimeout(() => {
          if (!closed && prefs.idlePause) {
            h.toggleAttribute('data-cb-still', true);
            stage.setSuspended(true);
          }
        }, 18000);
      }
    }

    function resetStage() {
      if (closed) return;
      if (prefs.paused) {
        prefs.paused = false;
        syncPanels(true);
        wake();
        persistPrefs();
      }
      playAudio('complete');
      try { d.querySelector('.ag-br-orb-reset-btn')?.click(); } catch {}
      try { stage.playReturnBloom?.(); } catch {}
      const subEl = d.querySelector('.ag-br-home-subtitle');
      if (subEl) subEl.textContent = '陶瓷摆件与极光球已全部归位';
    }

    settings = installSettings({
      w, d, h, box, stage, on, prefs, ac,
      read: () => ({ preset: prefs.preset, skin: prefs.skin, paused: prefs.paused }),
      pause: () => { prefs.paused = !prefs.paused; syncPanels(!prefs.paused); wake(); living.sync(); persistPrefs(); },
      wake,
      toggle,
      resetStage,
      onPolarityChange: () => {
        attr('polarity', polarity());
        stage.syncStudio(polarity(), prefs.preset, { orbSkin: prefs.skin || undefined });
        colors();
        shell.sync();
        living.sync();
      },
      onOrbModeChange: (mode) => {
        stage.setOrbMode(mode === 'static' ? 'static' : 'velvet3d', { persist: false });
      },
      onHostPrefsChange: (key) => {
        if (key === 'quotaForecast') { updateLiveStats(); return; }
        shell.sync();
        colors();
        living.sync();
      },
      onWallTheme: (theme) => {
        shell.setWallTheme?.(theme);
        colors();
        living.sync();
      },
      persist: persistPrefs,
      playAudio,
      setAudioEnabled,
    });

    const checkFocus = () => { background = !document.hasFocus(); wake(); };
    on(document, 'visibilitychange', checkFocus);
    on(window, 'focus', checkFocus);
    on(window, 'blur', checkFocus);
    on(w, 'focus', checkFocus);
    on(w, 'blur', checkFocus);
    on(motionQuery, 'change', wake);
    on(w, 'pointermove', wake);
    on(w, 'pointerdown', wake);
    on(w, 'keydown', wake);
    on(box, 'input', () => {
      wake();
      dummy.dispatchEvent(new w.Event('input', { bubbles: true }));
    });
    on(box, 'keydown', (e) => {
      wake();
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const ed = box.querySelector('[contenteditable=true],textarea');
        const txt = (ed?.value ?? ed?.textContent ?? '').trim();
        if (txt) w.__agBrTriggerHomeSend?.(dummy);
      }
    }, true);
    on(box, 'click', (e) => {
      const btn = e.target?.closest?.('button[type="submit"],button[data-testid*="send"]');
      if (btn && !btn.disabled) w.__agBrTriggerHomeSend?.(dummy);
    }, true);
    on(box, 'pointermove', (e) => {
      wake();
      const fr = f.getBoundingClientRect();
      const ev = new w.PointerEvent('pointermove', {
        bubbles: true,
        clientX: e.clientX - fr.left,
        clientY: e.clientY - fr.top,
        pointerId: e.pointerId || 1,
        pointerType: e.pointerType || 'mouse',
      });
      home.dispatchEvent(ev);
    });
    on(box, 'focusin', () => { wake(); dummy.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true })); });
    on(box, 'focusout', () => dummy.dispatchEvent(new w.FocusEvent('focusout', { bubbles: true })));
    // Forward Codex sidebar expand/collapse into Borealis's 3D prop tide wave & fluid push wave.
    const sideEl = document.querySelector('[data-app-shell-workspace-row] > aside:has([data-sidebar-navigation-root]), [data-sidebar-navigation-root]');
    if (sideEl) {
      let prevExpanded = sideEl.getBoundingClientRect().width > 120;
      const sideRo = new ResizeObserver(() => {
        if (closed) return;
        const expanded = sideEl.getBoundingClientRect().width > 120;
        if (expanded !== prevExpanded) {
          prevExpanded = expanded;
          w.dispatchEvent(new w.CustomEvent('ag-borealis-sidebar-toggle', { detail: { expanded } }));
        }
      });
      sideRo.observe(sideEl);
      ac.signal.addEventListener('abort', () => sideRo.disconnect(), { once: true });
    }
    on(w, 'keydown', hotkey);
    on(w, 'resize', scheduleLayout);
    if (prefs.paused) rectTimer = setTimeout(wake, 1500);
    else wake();
    hadChatSession = false;

    const updateLiveStats = () => {
      if (closed) return;
      for (const btn of d.querySelectorAll('.ag-br-home-bar [data-panel]')) {
        renderRulerButton(d, btn);
      }
      islandsApi?.updateData?.();
    };

    return {
      box,
      container,
      clear,
      playAudio,
      updateLiveStats,
      wallpaper: settings.wallpaper,
      pulseClockHour() {
        if (closed) return;
        const clk = d.querySelector('.ag-br-clock');
        if (clk) {
          clk.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(0.97)' }, { transform: 'scale(1)' }], { duration: 640, easing: 'cubic-bezier(.22,1,.36,1)' });
        }
      },
      syncExternalPreset(id) {
        if (closed) return;
        attr('polarity', polarity());
        attr('preset', id);
        stage.syncStudio(polarity(), id, { orbSkin: prefs.skin || undefined });
        stage.setOrbMode(prefs.orbMode === 'static' ? 'static' : 'velvet3d', { persist: false });
        colors();
        settings?.sync(false);
      },
      syncExternalPrefs() {
        if (closed) return;
        stage.setOrbMode(prefs.orbMode === 'static' ? 'static' : 'velvet3d', { persist: false });
        colors();
        settings?.sync(false);
      },
      info: () => {
        const s = stage.getDebugState();
        return {
          preset: s.presetId,
          polarity: polarity(),
          orbMode: s.orbMode || prefs.orbMode,
          skin: s.orb?.skinId,
          manualPause: prefs.paused,
          panel: s.activeStatsPopover,
          orb: s.orb?.engine,
          ready: s.orb?.ready,
          fluid: s.backdropEngine,
          props: s.props?.engine,
          audio: audioCtrl?.getDebugState?.() || null,
          paused: s.suspended,
          draw: s.orb?.drawCount,
        };
      },
    };
  } catch (e) {
    clear();
    throw e;
  }
}

function scan() {
  pending = 0;
  if (disposed) return;
  const box = enabled && [...document.querySelectorAll(homeSel)].find(
    (x) => x.clientWidth > 150 && x.clientHeight && x.querySelector('[contenteditable=true],textarea') &&
      !x.closest('[data-floating-chat-surface],[data-question-open],[data-app-shell-active-page=false]')
  );
  let container = box && box.closest('[data-app-shell-main-pane],main,[data-app-shell-main-surface]');
  if (container && container.clientHeight < 380) {
    container = container.parentElement?.closest('[data-app-shell-main-pane],main,[data-app-shell-main-surface]');
  }
  if (active && (active.box !== box || active.container !== container || !document.getElementById('codex-borealis-stage'))) {
    if (!box && enabled) hadChatSession = true;
    active.clear();
    active = null;
  }
  if (container && !active && container.clientHeight > 380 && container.clientWidth > 350) {
    try {
      active = mount(box, container);
      lastError = '';
    } catch (e) {
      enabled = false;
      syncPanels(false);
      lastError = String(e.stack || e.message).slice(0, 500);
      if (META.test) console.error(lastError);
    }
  }
  shell.sync();
  living.sync();
}

function schedule() {
  if (pending || disposed) return;
  if (document.hidden) {
    pending = setTimeout(scan, 16);
  } else {
    pending = requestAnimationFrame(scan);
  }
}

function toggle() {
  enabled = !enabled;
  syncPanels(enabled && !prefs.paused);
  schedule();
}

function hotkey(e) {
  if (e.code === 'KeyB' && e.altKey && e.shiftKey && !e.repeat) {
    e.preventDefault();
    toggle();
  }
}

const mo = new MutationObserver((changes) => {
  if (!enabled) return;
  if (active?.box.isConnected && active.box.matches(homeSel) && !active.box.closest('[data-app-shell-active-page=false]') && document.getElementById('codex-borealis-stage')) {
    return;
  }
  const surfaceSel = '[data-composer-placement],.messaging-root';
  const hasSurfaceNode = (nodes) => [...nodes].some((n) => n.nodeType === 1 && (n.matches?.(surfaceSel) || (n.childElementCount > 0 && n.querySelector(surfaceSel))));
  if (!active && !changes.some((c) => c.type === 'attributes' || (c.addedNodes.length && hasSurfaceNode(c.addedNodes)) || (c.removedNodes.length && hasSurfaceNode(c.removedNodes)))) {
    return;
  }
  schedule();
});
mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-composer-placement', 'data-app-shell-active-page'] });

listen(window, 'keydown', hotkey, ctl, true);
listen(window, 'resize', schedule);
listen(document, 'visibilitychange', () => sendHost({ type: 'visibility', visible: !document.hidden }));

window[key] = {
  toggle,
  wallpaper(snapshot) { active?.wallpaper?.(snapshot); },
  updateStats(nextStats) {
    if (disposed || !nextStats) return;
    liveStats = nextStats;
    active?.updateLiveStats?.();
  },
  applyPrefs(nextPrefs) {
    if (disposed || !nextPrefs || typeof nextPrefs !== 'object') return;
    const prevPreset = prefs.preset;
    const prevPolarity = prefs.polarity;
    const prevForecast = prefs.quotaForecast;
    Object.assign(prefs, nextPrefs);
    checkWallChoice();
    if (prevForecast !== prefs.quotaForecast) active?.updateLiveStats?.();
    try { window.localStorage.setItem(LS_KEY, JSON.stringify(prefs)); } catch {}
    if (prefs.preset !== prevPreset || prefs.polarity !== prevPolarity) active?.syncExternalPreset?.(prefs.preset);
    else active?.syncExternalPrefs?.();
    shell.sync();
    living.sync();
  },
  info: () => ({
    version: META.appVersion,
    ownerPid: META.ownerPid,
    enabled,
    active: !!active,
    error: lastError,
    statsAt: liveStats?.at || null,
    quotaSync: liveStats?.quotaSync,
    usageSync: liveStats?.usageSync,
    prefs: { ...prefs },
    shell: shell.info(),
    living: living.info(),
    stage: active?.info?.() || null,
  }),
  dispose() {
    disposed = true;
    mo.disconnect();
    ctl.abort();
    cancelAnimationFrame(pending);
    clearTimeout(pending);
    pending = 0;
    living.dispose();
    active?.clear();
    if (hostAudioCtx) { try { hostAudioCtx.close(); } catch {} hostAudioCtx = null; }
    delete window[key];
  },
};

scan();
return window[key].info();
