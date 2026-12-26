// GPL-3.0-only • Full-window Borealis shell, dual-mode Dock (standalone + Codex Prism coexistence).
function codexMark(doc, size) {
  const img = el(doc, 'span', 'cb-codex');
  img.setAttribute('aria-hidden', 'true');
  img.style.cssText =
    'display:inline-block;flex:none;width:' + size + 'px;height:' + size + 'px;background:currentColor;' +
    '-webkit-mask:url("' + textures.codex + '") center/contain no-repeat;' +
    'mask:url("' + textures.codex + '") center/contain no-repeat';
  return img;
}

function createShell({ prefs, getPolarity, onPresetChange, onPolarityChange, onPrefsChange, playHostAudio }) {
  const html = document.documentElement;
  const style = el(document, 'style', '', shellCSS);
  const support = el(document, 'style');
  const dockStyle = el(document, 'style', '', dockCSS);
  const original = new Map();
  let sheet = null;
  let root = null;
  let ownHost = null;
  let switchHost = null;
  let switchBtn = null;
  let open = false;
  let home = false;
  let prismPaused = false;
  let origApply = null;
  let lastHostArgs = null;
  let posTimer = 0;

  const silentPrism = {
    enabled: false, language: 'auto', themeMode: 'auto', darkPalette: 'obsidian', lightPreset: 'crystal', accent: 'follow',
    autoTint: false, liquidGlass: false, glassStrength: 0, intensity: 0, ripple: 'off', dockWidth: 424, hiddenTabs: [], keepOpen: false,
    motionLevel: 'off', smoothCaret: false, performanceMode: true, adaptiveFps: true, freezeOnScroll: true, longChat: true,
    blurSaver: true, inputPriority: true, onDemand: true, smartVideo: true, nativeExport: true, dotBackground: false,
    contextCapsule: false, hideNativeRing: false, cacheHitRate: false, cacheScope: 'session', outputTps: false,
    immersiveTitle: false, titleStyle: 'veil', deepSleep: true, highRefresh: false, taskFlow: false, taskIsland: false,
    petWorkbench: false, reduceCodexMotion: false, cornerStyle: 'balanced', bubbleStyle: 'classic', ambientGlow: false,
    uiFont: 'default', codeFont: 'default', codeLigatures: true,
    wallpaper: { enabled: false, kind: 'none', scene: '', library: [], favorites: [], recent: [], file: '', name: '', mime: '', dim: 28, blur: 3, panelAlpha: 56, bubbleAlpha: 54, convOverlay: 18, fit: 'cover', position: 'center', pauseOnBlur: true },
    mascot: { enabled: false, species: 'cat', size: 'md', sleepOnIdle: true, taskReactions: false, group: 'solo', customTeam: false, lineup: [], minis: false, winter: false, winterPets: ['cat', 'clawd', 'dragon', 'whale'], snow: false, habitat: 'auto' },
  };

  const palettes = [
    ['terracotta', '暖陶阳光', '#ef9864', '#f6efe7', '#edcca1', '#e6915c', '#1c1816', '#3f2d24'],
    ['lilac_mint', '晴空丁香', '#b399f4', '#f3eefa', '#ecc8dd', '#a98ef5', '#1a1721', '#34294a'],
    ['porcelain', '冰霜薄荷', '#6acbae', '#ecf7f2', '#eccdb8', '#5ec4a6', '#161d1b', '#233933'],
    ['deep_night', '深海极光夜', '#5ba4d6', '#edf4fa', '#c6dff3', '#3159f4', '#10182b', '#184369'],
  ];

  const n = (c, t, tag = 'div') => el(document, tag, 'br-' + c, t);
  const add = (a, ...kids) => { a.append(...kids); return a; };
  function button(cls, label, fn, ...kids) {
    const b = n(cls, null, 'button');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.onclick = fn;
    return add(b, ...(kids.length ? kids : [label]));
  }

  const trigger = button('open', 'Borealis Dock', () => { playHostAudio('tap'); popup(!open); }, codexMark(document, 20));
  trigger.title = 'Borealis · 对话外观';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'br-quick');
  trigger.setAttribute('data-cb-logo', '');

  const panel = n('quick');
  panel.id = 'br-quick';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Borealis 对话外观');

  const close = button('close', '关闭', () => { playHostAudio('tap'); popup(false, true); }, '×');
  const tagEl = n('tag', '对话外观');
  add(panel, add(n('head'), codexMark(document, 22), n('brand', 'Borealis'), tagEl, close));

  const grid = n('grid');
  panel.append(grid);
  const buttons = palettes.map(([id, label, toneL, skyL, hillL, toneD, skyD, hillD]) => {
    const art = n('art');
    const b = button('color', label, () => {
      playHostAudio('tap');
      onPresetChange?.(id);
      sync();
    }, art, n('label', label), n('tick', '✓'));
    b.dataset.choice = id;
    b._art = art;
    b._colors = { toneL, skyL, hillL, toneD, skyD, hillD };
    grid.append(b);
    return b;
  });

  const polWrap = n('seg');
  const polButtons = [
    ['auto', '随画室'],
    ['light', '浅色'],
    ['dark', '深色'],
  ].map(([mode, label]) => {
    const b = button('seg-btn', label, () => {
      playHostAudio('tap');
      prefs.polarity = mode;
      onPolarityChange?.(mode);
      sync();
    }, label);
    b.dataset.pol = mode;
    polWrap.append(b);
    return b;
  });
  panel.append(polWrap);

  const rows = n('rows');
  panel.append(rows);
  const toggles = Object.entries({
    bubble: '消息气泡配色',
    raised: '悬浮输入框阴影',
    mark: '侧栏选中标记',
    ambientFx: '对话氛围点阵与波浪',
    actionOrb: '迷你极光发送球',
    celebrate: '交互与完工微动效',
    sound: '陶瓷点击音效',
  }).map(([k, label]) => {
    const b = button('row', label, () => {
      prefs[k] = !prefs[k];
      playHostAudio(prefs[k] ? 'toggle_on' : 'toggle_off');
      onPrefsChange?.();
      sync();
    }, label, n('knob'));
    b.setAttribute('role', 'switch');
    b.dataset.option = k;
    rows.append(b);
    return b;
  });

  const restore = button('restore', '还原 Codex', () => { playHostAudio('tap'); popup(false); toggle(); }, '还原 Codex', n('keys', 'Alt + Shift + B'));
  panel.append(restore);

  function popup(show, focus = false) {
    open = show;
    panel.inert = !show;
    panel.dataset.open = String(show);
    trigger.setAttribute('aria-expanded', String(show));
    if (show) {
      const rect = trigger.getBoundingClientRect();
      panel.style.right = Math.max(8, Math.min(innerWidth - 342, innerWidth - rect.right)) + 'px';
      panel.style.top = rect.bottom + 8 + 'px';
      buttons.find((b) => b.dataset.choice === prefs.preset)?.focus({ preventScroll: true });
    } else if (focus) {
      trigger.focus({ preventScroll: true });
    }
  }
  popup(false);

  listen(document, 'pointerdown', (e) => { if (open && !e.composedPath().includes(root?.host)) popup(false); }, ctl, true);
  listen(document, 'keydown', (e) => { if (open && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); popup(false, true); } }, ctl, true);
  listen(document, 'focusin', (e) => { if (open && !e.composedPath().includes(root?.host)) popup(false); }, ctl, true);
  listen(window, 'resize', () => { if (open) popup(false); positionOwnDock(); positionSwitchHost(); });

  function pausePrismRuntime() {
    if (META.test || prismPaused || typeof window.__codexPrismApplyHostState !== 'function') return;
    origApply = window.__codexPrismApplyHostState;
    prismPaused = true;
    window.__codexPrismApplyHostState = (next, inc, eng) => {
      lastHostArgs = [next, inc, eng];
      return origApply(silentPrism, false, eng === true);
    };
    try { origApply(silentPrism, false, false); } catch {}
  }

  function resumePrismRuntime() {
    if (!prismPaused) return;
    prismPaused = false;
    if (origApply) {
      window.__codexPrismApplyHostState = origApply;
      const saved = lastHostArgs;
      lastHostArgs = null;
      const fn = origApply;
      origApply = null;
      if (saved) { try { fn(...saved); } catch {} }
    }
    try { window.__codexPrismHostCall?.(JSON.stringify({ type: 'requestSync' })); } catch {}
  }

  function isolate() {
    pausePrismRuntime();
    const prism = document.getElementById('codex-prism-styles');
    if (!prism?.sheet || sheet === prism.sheet) return;
    const src = prism.textContent;
    const cut = src.indexOf('--cp-action-end:');
    const start = src.lastIndexOf('html[data-codex-prism-enabled=', cut);
    if (!META.test && (cut < 0 || start < 0)) return;
    sheet = prism.sheet;
    original.set(sheet, sheet.disabled);
    if (sheet.disabled) return;
    support.textContent = start >= 0 ? src.slice(start) : '';
    sheet.disabled = true;
  }

  function positionOwnDock() {
    if (!ownHost?.isConnected) return;
    const wco = navigator.windowControlsOverlay;
    const cap = wco?.visible ? wco.getTitlebarAreaRect() : null;
    const bar = [...document.querySelectorAll('header[data-app-shell-titlebar="true"]')].find((node) => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.top < 24;
    });
    const r = bar?.getBoundingClientRect();
    const overlay = cap?.width > 0 && cap.height > 0;
    const right = overlay
      ? innerWidth - cap.right
      : parseFloat(getComputedStyle(bar || html).getPropertyValue('--spacing-token-safe-header-right')) || 142;
    const top = overlay ? cap.top : r ? r.top : 0;
    const height = Math.min(44, Math.max(26, overlay ? cap.height : r ? r.height : 36));
    ownHost.style.cssText =
      'position:fixed;z-index:2147483000;width:36px;pointer-events:none;right:' +
      Math.max(4, Math.round(right)) + 'px;top:' + Math.round(top) + 'px;height:' + Math.round(height) + 'px';
  }

  function attach() {
    const prismRoot = document.getElementById('codex-prism-dock-host')?.shadowRoot;
    if (prismRoot) {
      if (ownHost?.isConnected) { ownHost.remove(); ownHost = null; }
      if (root === prismRoot && trigger.isConnected) return;
      root = prismRoot;
      popup(false);
      root.append(dockStyle, trigger, panel);
      return;
    }
    // Standalone mode: mount our own titlebar host when Codex Prism is not installed.
    if (!ownHost) {
      ownHost = document.createElement('div');
      ownHost.id = 'codex-borealis-dock-host';
      ownHost.attachShadow({ mode: 'open' });
    }
    if (!ownHost.isConnected) document.body.append(ownHost);
    positionOwnDock();
    const nextRoot = ownHost.shadowRoot;
    if (root === nextRoot && trigger.isConnected) return;
    root = nextRoot;
    popup(false);
    root.append(dockStyle, trigger, panel);
  }

  function positionSwitchHost() {
    if (!switchHost?.isConnected) return;
    const prism = document.getElementById('codex-prism-dock-host');
    const pr = prism?.getBoundingClientRect();
    let right = 144;
    let top = 4;
    if (pr && pr.width > 0 && pr.height > 0 && pr.top < 24) {
      right = Math.max(8, Math.round(innerWidth - pr.left + 8));
      top = Math.max(2, Math.round(pr.top + (pr.height - 28) / 2));
    } else {
      const wco = navigator.windowControlsOverlay;
      const cap = wco?.visible ? wco.getTitlebarAreaRect() : null;
      if (cap?.width > 0) {
        right = Math.max(8, Math.round(innerWidth - cap.right + 8));
        top = Math.max(2, Math.round(cap.top + (cap.height - 28) / 2));
      }
    }
    switchHost.style.cssText =
      'position:fixed;z-index:2147483001;pointer-events:auto;-webkit-app-region:no-drag;' +
      'right:' + right + 'px;top:' + top + 'px;height:28px;display:flex;align-items:center';
  }

  function showEnableSwitch(show) {
    if (!show) {
      if (switchHost) { switchHost.remove(); switchHost = null; switchBtn = null; }
      return;
    }
    if (!switchHost) {
      switchHost = document.createElement('div');
      switchHost.id = 'codex-borealis-switch-host';
      const sr = switchHost.attachShadow({ mode: 'open' });
      const swStyle = document.createElement('style');
      swStyle.textContent = `
        :host{all:initial;display:flex;align-items:center;-webkit-app-region:no-drag}
        button{
          all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;
          height:28px;padding:0 10px 0 8px;border-radius:999px;cursor:pointer;
          font:600 12px/1 "Segoe UI","Microsoft YaHei UI",sans-serif;
          color:#7c3a1d;background:rgba(255,248,240,.92);
          border:1px solid rgba(180,83,39,.28);
          box-shadow:0 2px 8px rgba(48,24,16,.12);
          transition:transform .18s cubic-bezier(.2,.85,.25,1),background-color .16s ease,box-shadow .16s ease;
          -webkit-app-region:no-drag;user-select:none
        }
        button:hover{background:#fff8f0;box-shadow:0 4px 12px rgba(180,83,39,.22);transform:translateY(-1px)}
        button:active{transform:scale(.96)}
        button:focus-visible{outline:2px solid #c25e28;outline-offset:2px}
        .dot{width:7px;height:7px;border-radius:50%;background:#d97543;box-shadow:0 0 0 2px rgba(217,117,67,.22)}
        @media(prefers-color-scheme:dark){
          button{color:#bceeff;background:rgba(20,30,52,.92);border-color:rgba(117,215,236,.32);box-shadow:0 2px 10px rgba(0,0,0,.35)}
          button:hover{background:rgba(28,42,72,.96)}
          .dot{background:#75d7ec;box-shadow:0 0 0 2px rgba(117,215,236,.24)}
        }
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = '一键开启 Borealis 极光主题 · Alt + Shift + B';
      btn.setAttribute('aria-label', '开启 Borealis 极光主题');
      const dot = document.createElement('span');
      dot.className = 'dot';
      const lbl = document.createElement('span');
      lbl.textContent = 'Borealis';
      btn.append(codexMark(document, 15), lbl, dot);
      btn.onclick = (e) => {
        e.stopPropagation();
        playHostAudio('toggle_on');
        toggle();
      };
      sr.append(swStyle, btn);
      switchBtn = btn;
    }
    if (!switchHost.isConnected) document.body.append(switchHost);
    positionSwitchHost();
  }

  function off(keepSwitch = true) {
    popup(false);
    clearTimeout(posTimer);
    for (const s of original.keys()) s.disabled = original.get(s);
    original.clear();
    sheet = null;
    root = null;
    for (const x of [style, support, dockStyle, trigger, panel]) x.remove();
    if (ownHost) { ownHost.remove(); ownHost = null; }
    for (const k of ['palette', 'polarity', 'bubble', 'raised', 'mark']) html.removeAttribute('data-br-' + k);
    resumePrismRuntime();
    showEnableSwitch(keepSwitch && !disposed);
  }

  function sync() {
    if (!enabled) { off(true); return; }
    showEnableSwitch(false);
    isolate();
    if (!style.isConnected) document.head.append(support, style);
    const pol = getPolarity ? getPolarity() : (prefs.preset === 'deep_night' ? 'dark' : 'light');
    html.dataset.brPalette = prefs.preset;
    html.dataset.brPolarity = pol;
    tagEl.textContent = prismPaused ? '已暂停旧 Prism' : '独立模式';
    for (const b of buttons) {
      b.setAttribute('aria-pressed', String(b.dataset.choice === prefs.preset));
      const c = b._colors;
      const isDarkCard = prefs.polarity === 'dark' || (prefs.polarity === 'auto' && b.dataset.choice === 'deep_night');
      const hill = isDarkCard ? c.hillD : c.hillL;
      const tone = isDarkCard ? c.toneD : c.toneL;
      const sky = isDarkCard ? c.skyD : c.skyL;
      b._art.style.background = 'radial-gradient(ellipse at 23% 116%,' + hill + ' 0 42%,transparent 43%),radial-gradient(circle at 73% 72%,' + tone + ' 0 30%,transparent 31%),' + sky;
    }
    for (const b of polButtons) b.setAttribute('aria-pressed', String(b.dataset.pol === (prefs.polarity || 'auto')));
    for (const b of toggles) {
      const k = b.dataset.option;
      if (k === 'bubble' || k === 'raised' || k === 'mark') html.toggleAttribute('data-br-' + k, !!prefs[k]);
      b.setAttribute('aria-checked', String(!!prefs[k]));
    }
    attach();
    if (home !== !!active) { home = !!active; popup(false); }
    trigger.hidden = home;
  }

  const watch = new MutationObserver((ms) => {
    if (ms.some((m) => [...m.addedNodes].some((x) => x.id === 'codex-prism-styles' || x.id === 'codex-prism-dock-host'))) {
      if (enabled) sync();
      else positionSwitchHost();
    }
  });
  watch.observe(document.head, { childList: true });
  watch.observe(document.body, { childList: true });
  ctl.signal.addEventListener('abort', () => { watch.disconnect(); off(false); }, { once: true });

  return {
    sync,
    info: () => ({
      palette: prefs.preset,
      polarity: getPolarity ? getPolarity() : (prefs.preset === 'deep_night' ? 'dark' : 'light'),
      skinPaused: !!sheet?.disabled,
      prismStopped: prismPaused,
      standaloneDock: Boolean(ownHost?.isConnected),
      enableSwitchVisible: Boolean(switchHost?.isConnected),
      dock: trigger.isConnected,
      open,
    }),
  };
}
