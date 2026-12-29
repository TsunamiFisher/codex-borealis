// GPL-3.0-only • Borealis full 7-tab settings drawer with persistence, FPS modes & ceramic audio.
function installSettings({ w, d, h, box, stage, on, prefs: p, ac, read, pause, wake, toggle, resetStage, onPolarityChange, onOrbModeChange, onHostPrefsChange, onWallTheme, persist, playAudio, setAudioEnabled }) {
  const N = (c, t, tag = 'div') => el(d, tag, 'cb-' + c, t);
  const add = (n, ...xs) => { n.append(...xs); return n; };

  const paths = {
    close: 'M6 6l12 12M6 18L18 6',
    check: 'M5 12l5 5 9-10',
    next: 'M9 6l6 6-6 6',
    look: 'M12 3a9 9 0 1 0 0 18c3 0 1-3 1-4 0-3 8 1 8-6 0-4-4-8-9-8ZM7 12h.4M10 8h.4M15 8h.4M17 11h.4',
    themes: 'M3 5q0-2 2-2h3q2 0 2 2v12a3.5 3.5 0 1 1-7 0ZM10 9l5-5 5 5-11 11M15 14h6v7H7M6.5 17h.1',
    walls: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 16l5-5 5 5 3-3 5 5M16 8a1 1 0 1 0 0 .1',
    desk: 'M4 4h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V5q0-1 1-1ZM9 4v16M9 10h12',
    pet: 'M3 12V5q0-2 2-1l4 3h6l4-3q2-1 2 1v8a9 7 0 0 1-18 0ZM8 12v1M16 12v1M11 16h2',
    extra: 'M4 5h16M4 12h16M4 19h16M9 3v4M15 10v4M8 17v4',
    info: 'M12 21a9 9 0 1 0-.01 0M12 11v5M12 8v.1',
    pause: 'M9 6v12M15 6v12',
    play: 'M7 4l12 8-12 8Z',
    reset: 'M12 3a9 9 0 1 1-7.4 3.9M4 3.5v4.2h4.2M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
    power: 'M12 3v8M6.6 6.6a8 8 0 1 0 10.8 0',
  };

  function icon(id, size = 18) {
    if (id === 'codex') return codexMark(d, size);
    const s = d.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const a = d.createElementNS(s.namespaceURI, 'path');
    for (const [k, v] of Object.entries({
      viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
      stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    })) s.setAttribute(k, v);
    a.setAttribute('d', paths[id]);
    return add(s, a);
  }

  const B = (c, name, fn, ...kids) => {
    const b = N(c, null, 'button');
    b.type = 'button';
    b.setAttribute('aria-label', name);
    b.onclick = fn;
    return add(b, ...(kids.length ? kids : [name]));
  };
  const tool = (id, name, fn, size) => {
    const b = B('tool', name, fn, icon(id, size));
    b.title = name;
    return b;
  };

  const tools = N('tools', null, 'nav');
  const trigger = tool('codex', 'Borealis 设置', () => { playAudio('tap'); open(); }, 23);
  trigger.classList.add('cb-trigger');
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'cb-panel');
  trigger.setAttribute('aria-expanded', 'false');

  const motion = tool('pause', '暂停动效', () => {
    pause();
    playAudio(read().paused ? 'toggle_off' : 'toggle_on');
    sync();
  });
  const resetBtn = tool('reset', '重置装饰与球体位置', () => {
    resetStage?.();
  });
  const powerBtn = tool('power', '关闭 Borealis（点顶栏开关可再开 · Alt + Shift + B）', () => {
    playAudio('toggle_off');
    toggle();
  });
  add(tools, resetBtn, motion, powerBtn, trigger);

  const scrim = N('scrim');
  scrim.setAttribute('aria-hidden', 'true');
  scrim.dataset.open = 'false';
  scrim.dataset.mode = 'wide';

  const dlg = N('drawer', null, 'dialog');
  const rail = N('rail', null, 'nav');
  const main = N('body');
  const title = N('heading', null, 'h2');
  dlg.id = 'cb-panel';
  dlg.setAttribute('aria-label', 'Borealis 设置');
  rail.setAttribute('aria-label', '设置分类');

  const closeBtn = tool('close', '关闭设置', () => { playAudio('tap'); close(); });
  const channel = META.appVersion.match(/-(rc|beta|alpha)\.(\d+)$/);
  const badge = channel ? channel[1].toUpperCase() + channel[2] : 'v' + META.appVersion;
  const header = add(N('head'), icon('codex', 23), N('brand', 'Borealis'), N('badge', badge), closeBtn);
  const shellWrap = add(N('inner'), rail, add(N('pane'), title, main));
  add(dlg, header, shellWrap);
  add(d.body, tools, scrim, dlg);

  const layer = N('texture');
  d.querySelector('.ag-br-home-stage-layer').append(layer);
  const walls = createWallpapers({ d, h, layer, p, ac, on, onWallTheme });

  const choices = (k) => [...d.querySelectorAll('.ag-br-home-bar button[data-' + k + ']')];
  const palettes = choices('preset');
  const skins = choices('skin');
  const pages = { look: '外观', themes: '主题', walls: '壁纸', desk: '工作区', pet: '桌宠', extra: '精简与扩展', info: '通用与关于' };
  const flags = ['clock', 'greet', 'subtitle', 'props', 'orb', 'bar', 'swatches'];
  const tabs = new Map();
  const updates = [];
  let current = 'look';
  let cleanupPage = null;

  const bind = (fn) => { updates.push(fn); fn(); };
  const activeSkin = () => read().skin || skins.find((b) => b.getAttribute('aria-pressed') === 'true')?.dataset.skin || skins[0]?.dataset.skin;

  function sync(save = false) {
    for (const k of flags) h.toggleAttribute('data-hide-' + k, !p[k]);
    h.dataset.wall = p.wall;
    h.dataset.wallFit = p.wallFit || 'cover';
    h.dataset.wallPos = p.wallPos || 'center';
    walls.sync();
    h.setAttribute('data-ag-br-fps', p.fps === 'full' ? 'native' : p.fps);
    h.style.setProperty('--texture', p.strength / 100);
    h.style.setProperty('--zoom', p.zoom / 100);
    box.style.setProperty('--cb-width', p.width + 'px');
    setAudioEnabled?.(p.sound);
    const name = read().paused ? '继续动效' : '暂停动效';
    if (motion.title !== name) {
      motion.setAttribute('aria-label', (motion.title = name));
      motion.replaceChildren(icon(read().paused ? 'play' : 'pause'));
    }
    wake?.();
    for (const fn of updates) fn();
    if (dlg.open) position();
    if (save) persist?.();
  }

  function position() {
    if (!dlg.open) return;
    const width = w.innerWidth;
    // Use known CSS width formula instead of dlg.offsetWidth to avoid forcing layout before @starting-style paints.
    const drawerW = Math.min(434, Math.max(260, width - 28));
    const offset = drawerW + 24;
    const wide = width - offset >= 410;
    h.toggleAttribute('data-cb-wide', wide);
    scrim.dataset.mode = wide ? 'wide' : 'narrow';
    const dx = wide ? -offset / 2 : 0;
    h.style.setProperty('--preview-x', dx + 'px');
    h.style.setProperty('--preview-scale', Math.min(1, (width - offset - 50) / Math.max(720, width * 0.75 + 55)));
    h.style.setProperty('--bar-scale', Math.min(1, (width - offset - 36) / 692));
    box.style.setProperty('--cb-dx', dx + 'px');
    box.style.setProperty('--cb-scale', wide ? Math.min(1, (width - offset - 58) / Math.max(1, box.offsetWidth)) : 0);
    box.setAttribute('data-cb-settings', wide ? 'preview' : 'hidden');
  }

  function open() {
    if (dlg.open) return;
    const panel = stage.getDebugState().activeStatsPopover;
    if (panel) stage.openStatsPopover(panel);
    show(current);
    const width = w.innerWidth;
    const wide = width - (Math.min(434, Math.max(260, width - 28)) + 24) >= 410;
    scrim.dataset.mode = wide ? 'wide' : 'narrow';
    dlg.showModal();
    h.setAttribute('data-cb-drawer', '');
    trigger.setAttribute('aria-expanded', 'true');
    sync(false);
    scrim.dataset.open = 'true';
    tabs.get(current).focus({ preventScroll: true });
  }

  function close(focus = true) {
    if (!dlg.open) return;
    scrim.dataset.open = 'false';
    dlg.close();
    h.removeAttribute('data-cb-drawer');
    h.removeAttribute('data-cb-wide');
    box.removeAttribute('data-cb-settings');
    trigger.setAttribute('aria-expanded', 'false');
    if (focus) trigger.focus({ preventScroll: true });
  }

  on(dlg, 'cancel', (e) => { e.preventDefault(); close(); });
  on(dlg, 'pointerdown', (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  });
  on(document, 'pointerdown', () => close(false), true);
  on(document, 'keydown', (e) => { if (e.key === 'Escape' && dlg.open) close(); }, true);
  on(w, 'resize', position);
  ac.signal.addEventListener('abort', () => {
    if (cleanupPage) { try { cleanupPage(); } catch {} cleanupPage = null; }
    close(false);
  }, { once: true });

  for (const [k, name] of Object.entries(pages)) {
    const b = B('tab', name, () => { playAudio('tap'); show(k); }, icon(k, 17), N('name', name, 'span'));
    b.dataset.page = k;
    tabs.set(k, b);
    rail.append(b);
  }

  function group(name, ...rows) {
    if (name) main.append(N('caption', name));
    const card = N('group');
    main.append(add(card, ...rows));
    return card;
  }

  function row(name, control, note) {
    const labelEl = N('label', name);
    if (note) labelEl.append(N('help', note));
    return add(N('row'), labelEl, control);
  }

  function sw(name, key, note) {
    const isMotion = key === 'motion';
    const b = B('switch', name, () => {
      if (isMotion) {
        pause();
        playAudio(read().paused ? 'toggle_off' : 'toggle_on');
      } else {
        p[key] = !p[key];
        if (key === 'sound') setAudioEnabled?.(p.sound);
        if (['ambientFx', 'actionOrb', 'idlePause', 'quotaForecast', 'celebrate', 'hourChime', 'bubble', 'raised', 'mark'].includes(key)) {
          onHostPrefsChange?.(key);
        }
        playAudio(p[key] ? 'toggle_on' : 'toggle_off');
      }
      sync(true);
    }, N('knob'));
    b.setAttribute('role', 'switch');
    bind(() => b.setAttribute('aria-checked', String(isMotion ? !read().paused : p[key])));
    return row(name, b, note);
  }

  function segmented(key, items, onPick) {
    const wrap = N('segments');
    for (const [i, label] of items) {
      const b = B('choice', label, () => {
        p[key] = i;
        onPick?.(i);
        playAudio('tap');
        sync(true);
      });
      wrap.append(b);
      bind(() => b.setAttribute('aria-pressed', String(p[key] === i)));
    }
    return wrap;
  }

  const fpsControl = () => segmented('fps', [['30', '省电 30帧'], ['60', '流畅 60帧'], ['full', '满血高刷']], (mode) => {
    if (mode === '30') p.idlePause = true;
    else if (mode === 'full') p.idlePause = false;
    onHostPrefsChange?.();
  });

  const polarityControl = () => segmented('polarity', [['auto', '随画室'], ['light', '浅色'], ['dark', '深色']], (mode) => {
    onPolarityChange?.(mode);
  });

  const orbModeControl = () => segmented('orbMode', [['velvet3d', '丝绒 3D'], ['static', '纯色流体']], (mode) => {
    onOrbModeChange?.(mode);
  });

  function jump(name, page) {
    return B('jump', name, () => { playAudio('tap'); show(page); tabs.get(page).focus(); }, name, icon('next', 14));
  }

  function grid(kind, items) {
    const g = N('grid');
    g.dataset.kind = kind;
    for (const [id, name, action, bg, tag] of items) {
      const art = N('art');
      art.dataset.art = id;
      if (kind === 'skin') {
        const pearl = N('pearl');
        pearl.style.background = bg;
        art.append(pearl);
      } else if (kind === 'preset') {
        add(art, N('sun'), N('hill'), N('pebble'));
      } else if (kind === 'featured') {
        art.style.backgroundImage = 'url("' + bg + '")';
        if (tag) art.append(N('wall-tag', tag, 'span'));
      } else {
        art.dataset.wall = id;
      }
      const check = add(N('tick'), icon('check', 12));
      const b = B('tile', name, () => {
        playAudio(kind === 'skin' ? 'toy' : 'tap');
        if (kind === 'preset') {
          const r = b.getBoundingClientRect();
          d.__cbClickOrigin = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
        action();
        sync(true);
      }, art, N('tileName', name), check);
      g.append(b);
      bind(() => b.setAttribute('aria-pressed', String(id === (kind === 'preset' ? read().preset : kind === 'skin' ? activeSkin() : p.wall))));
    }
    main.append(g);
  }

  const themeGrid = () => grid('preset', palettes.map((b) => [b.dataset.preset, b.title, () => b.click()]));

  function show(page) {
    current = page;
    updates.length = 0;
    walls.bindLibrary(null);
    if (cleanupPage) { try { cleanupPage(); } catch {} cleanupPage = null; }
    main.replaceChildren();
    title.textContent = pages[page];
    for (const [k, b] of tabs) b.setAttribute('aria-pressed', String(k === page));
    switch (page) {
      case 'look':
        themeGrid();
        group('昼夜模式（4 × 2 = 8 种画室）', polarityControl());
        group('首页', sw('时钟', 'clock'), sw('时段问候', 'greet'), sw('灵感短句', 'subtitle'));
        group(
          '动效、音效与性能',
          sw('首页动画', 'motion'),
          fpsControl(),
          sw('闲置自动暂停', 'idlePause', '18 秒无操作后休眠省电'),
          sw('陶瓷点击音效', 'sound', '交互与拨动小球时发出轻脆瓷声'),
          sw('整点陶瓷报时', 'hourChime', '每逢整点轻敲一声瓷响'),
          sw('立体装饰', 'props')
        );
        group(
          '对话页灵动特效',
          sw('迷你极光发送球', 'actionOrb', '输入框右下角 WebGL2 流体发送/停止球'),
          sw('对话氛围点阵与波浪', 'ambientFx', '鼠标避让点阵背景与底部流光波浪'),
          sw('完工彩纸与交互回弹', 'celebrate', 'AI 完成长任务礼花、发送弹跳与复制轻弹')
        );
        main.append(
          B('action', '重置装饰与球体位置', () => { resetStage?.(); }),
          jump('更多显示选项', 'extra')
        );
        break;
      case 'themes':
        main.append(N('caption', 'Borealis · 画室配色'));
        themeGrid();
        group('昼夜极性', polarityControl());
        main.append(N('caption', '球体材质'));
        grid('skin', skins.map((b) => [b.dataset.skin, b.title, () => b.click(), b.style.background]));
        group('极光球渲染模式', orbModeControl());
        main.append(jump('调整桌宠大小', 'pet'));
        break;
      case 'walls': {
        if (META.featured.length) {
          main.append(N('caption', '精选壁纸'));
          grid('featured', META.featured.map(item => [
            item.id, item.title, () => { p.wall = item.id; }, item.thumb, item.tag,
          ]));
          const motionCard = add(N('group cb-featured-controls'),
            sw('精选壁纸动效', 'featuredMotion', '为精选壁纸叠加轻柔环境光影，关闭后使用静态原图。'));
          main.append(motionCard);
          bind(() => { motionCard.hidden = !featuredWall(p.wall); });
        }
        main.append(N('caption', '首页背景'));
        grid('wall', [['flow', '原生流光'], ['dots', '点阵纸'], ['grid', '方格纸'], ['plain', '纯色'], ['gallery','自动轮换'], ['engine','Wallpaper Engine']].map(([id, name]) => [id, name, () => { p.wall = id; }]));
        const status=N('wall-status');
        status.setAttribute('role','status');
        const pick=N('album-input',null,'input');
        pick.type='file'; pick.multiple=true; pick.accept='image/jpeg,image/png,image/webp';pick.hidden=true;
        pick.onchange=()=>{
          const files=Array.from(pick.files);pick.value='';
          if(files.length)walls.importPhotos(files);
        };
        const next=B('wall-btn','下一张',()=>walls.next());
        const choose=B('wall-btn','选择照片',()=>pick.click());
        const reset=B('wall-btn','恢复内置',()=>{
          if(!walls.hasPhotos())return;
          if(window.confirm('清空 Borealis 保存的壁纸副本并恢复内置背景？原始照片会保留。')) walls.importPhotos([]);
        });
        const album=add(N('wall-controls'),pick,add(N('wall-actions'),choose,next,reset),
          segmented('rotate',[[0,'手动'],[5,'5 分'],[15,'15 分'],[60,'每小时'],[1440,'每天']]),
          N('note','默认轮换 4 套内置背景。选 1–8 张照片可替换相册，仅在本机保存缩小副本。'));

        // Wallpaper Engine full downloaded library picker + rotate + follow desktop
        const weModeBar = segmented('weMode', [['pick', '自选壁纸'], ['rotate', '库内轮换'], ['follow', '跟随桌面']]);
        const weRefreshBtn = B('wall-btn', '刷新壁纸库', () => { playAudio('tap'); walls.refresh(); });
        const weNextBtn = B('wall-btn', '下一张', () => { playAudio('tap'); walls.next(); });
        const weRotateBar = segmented('rotate', [[0, '手动'], [5, '5 分'], [15, '15 分'], [60, '每小时'], [1440, '每天']]);
        const weVideoCard = add(N('group cb-we-video-card'),
          sw('动态视频播放', 'weVideo', 'MP4 / WebM 视频会在暂停或闲置时休眠。'),
          sw('优先播放 GIF 预览', 'weGif', '仅影响带 GIF 的场景。开启后可看动态预览，关闭时优先使用高清背景。')
        );

        const weSearch = N('we-search', null, 'input');
        weSearch.type = 'search';
        weSearch.placeholder = '搜索已下载壁纸…';
        weSearch.setAttribute('aria-label', '搜索壁纸库');

        const weFilters = N('we-filters');
        const weCount = N('we-count', '', 'span');
        const weToolbar = add(N('we-toolbar'), weFilters, weCount);
        const weGrid = N('we-grid');
        const weEmpty = N('we-empty');
        const weMoreBtn = B('action cb-we-more', '加载更多', () => {
          playAudio('tap');
          wePageLimit += 24;
          renderWeGrid();
        });
        weMoreBtn.hidden = true;
        weEmpty.hidden = true;

        let weQuery = '';
        let weFilter = 'all';
        let wePageLimit = 24;
        const weCards = new Map();

        const filterButtons = new Map();
        for (const [fk, flabel] of [['all', '全部'], ['video', '视频'], ['other', '场景/其他']]) {
          const fb = B('we-chip', flabel, () => {
            if (weFilter === fk) return;
            weFilter = fk;
            wePageLimit = 24;
            playAudio('tap');
            renderWeGrid();
          });
          filterButtons.set(fk, fb);
          weFilters.append(fb);
        }

        function releaseThumbVideos() {
          for (const v of weGrid.querySelectorAll('video.cb-we-media')) {
            try { v.pause(); v.removeAttribute('src'); v.load(); } catch {}
          }
        }
        cleanupPage = releaseThumbVideos;

        function hydrateThumb(id, thumbEl, item, thumbsMap) {
          const entry = thumbsMap.get(id);
          if (!entry || thumbEl.dataset.thumbUrl === entry.url) return;
          thumbEl.dataset.thumbUrl = entry.url;
          const prevMedia = thumbEl.querySelector('.cb-we-media');
          if (prevMedia) {
            if (prevMedia.tagName === 'VIDEO') {
              try { prevMedia.pause(); prevMedia.removeAttribute('src'); prevMedia.load(); } catch {}
            }
            prevMedia.remove();
          }
          if (entry.kind === 'video') {
            const v = el(d, 'video', 'cb-we-media');
            v.muted = true;
            v.defaultMuted = true;
            v.playsInline = true;
            v.preload = 'metadata';
            v.setAttribute('aria-hidden', 'true');
            v.src = entry.url;
            thumbEl.prepend(v);
          } else {
            const im = el(d, 'img', 'cb-we-media');
            im.alt = '';
            im.decoding = 'async';
            im.loading = 'lazy';
            im.src = entry.url;
            thumbEl.prepend(im);
          }
        }

        function syncWeCardSelection() {
          const st = walls.libraryState();
          const activeId = st.shownId || p.weId || '';
          for (const [id, rec] of weCards.entries()) {
            rec.btn.setAttribute('aria-pressed', String(id === activeId));
          }
        }

        function renderWeGrid() {
          const st = walls.libraryState();
          const lib = st.lib;
          const items = lib?.items || [];
          const q = weQuery.trim().toLowerCase();
          const videoTotal = items.filter(it => it.hasVideo).length;
          for (const [fk, fb] of filterButtons.entries()) {
            fb.setAttribute('aria-pressed', String(weFilter === fk));
            if (fk === 'all') fb.textContent = items.length ? '全部' : '全部';
            else if (fk === 'video') fb.textContent = videoTotal ? '视频 ' + videoTotal : '视频';
          }

          const filtered = items.filter(it => {
            if (weFilter === 'video' && !it.hasVideo) return false;
            if (weFilter === 'other' && it.hasVideo) return false;
            if (q && !it.title.toLowerCase().includes(q) && !it.id.toLowerCase().includes(q)) return false;
            return true;
          });

          weCount.textContent = items.length ? ('共 ' + filtered.length + ' 项') : '';
          releaseThumbVideos();
          weCards.clear();
          weGrid.replaceChildren();

          if (st.loading && !items.length) {
            weGrid.hidden = true;
            weMoreBtn.hidden = true;
            weEmpty.hidden = false;
            weEmpty.textContent = '正在扫描本机 Steam / Wallpaper Engine 壁纸库…';
            return;
          }
          if (!items.length) {
            weGrid.hidden = true;
            weMoreBtn.hidden = true;
            weEmpty.hidden = false;
            weEmpty.textContent = lib?.state === 'empty'
              ? '已找到 Wallpaper Engine 目录，但暂未发现已下载壁纸'
              : '未检测到 Steam 版 Wallpaper Engine 已下载壁纸';
            return;
          }
          if (!filtered.length) {
            weGrid.hidden = true;
            weMoreBtn.hidden = true;
            weEmpty.hidden = false;
            weEmpty.textContent = '没有匹配的壁纸，试试换个关键词或筛选条件';
            return;
          }

          weEmpty.hidden = true;
          weGrid.hidden = false;
          const slice = filtered.slice(0, wePageLimit);
          const activeId = st.shownId || p.weId || '';
          const needThumbs = [];

          for (const item of slice) {
            const thumb = N('we-thumb');
            if (item.hasVideo) thumb.append(N('we-tag', '视频', 'span'));
            else if (item.hasScenePkg) thumb.append(N('we-tag', item.animatedPreview ? '场景 · GIF' : '场景', 'span'));
            else if (item.animatedPreview) thumb.append(N('we-tag', 'GIF', 'span'));
            if (lib?.activeId && item.id === lib.activeId) thumb.append(N('we-desk', '桌面', 'span'));
            thumb.append(add(N('tick'), icon('check', 11)));

            const nameNode = N('we-title', item.title);
            const card = B('we-card', item.title, () => {
              playAudio('tap');
              walls.pickEngine(item.id);
              sync(true);
            }, thumb, nameNode);
            card.title = item.title;
            card.dataset.weId = item.id;
            card.setAttribute('aria-pressed', String(item.id === activeId));
            weGrid.append(card);
            weCards.set(item.id, { btn: card, thumb, item });

            if (st.thumbs.has(item.id)) hydrateThumb(item.id, thumb, item, st.thumbs);
            else needThumbs.push(item.id);
          }

          const remaining = filtered.length - slice.length;
          if (remaining > 0) {
            weMoreBtn.hidden = false;
            weMoreBtn.textContent = '加载更多（剩余 ' + remaining + ' 项）';
          } else {
            weMoreBtn.hidden = true;
          }

          if (needThumbs.length) walls.requestThumbs(needThumbs);
        }

        weSearch.oninput = () => {
          weQuery = weSearch.value;
          wePageLimit = 24;
          renderWeGrid();
        };

        const wePicker = add(N('we-picker'), weSearch, weToolbar, weEmpty, weGrid, weMoreBtn);
        const engine = add(
          N('wall-controls cb-we-controls'),
          weModeBar,
          add(N('wall-actions'), weRefreshBtn, weNextBtn),
          weRotateBar,
          weVideoCard,
          wePicker,
          N('note', '只读扫描本机 Steam / Wallpaper Engine 已下载壁纸库，不启动软件、不运行网页脚本、不修改桌面壁纸。')
        );

        walls.status(status, () => { reset.disabled = !walls.hasPhotos(); });
        walls.bindLibrary((reason, hydratedIds) => {
          if (reason === 'thumbs' && Array.isArray(hydratedIds)) {
            const st = walls.libraryState();
            for (const id of hydratedIds) {
              const rec = weCards.get(id);
              if (rec) hydrateThumb(id, rec.thumb, rec.item, st.thumbs);
            }
          } else if (reason === 'active') {
            syncWeCardSelection();
          } else if (reason === 'visible') {
            const st = walls.libraryState();
            const missing = [];
            for (const id of weCards.keys()) {
              if (!st.thumbs.has(id)) missing.push(id);
            }
            if (missing.length) walls.requestThumbs(missing);
          } else {
            renderWeGrid();
          }
        });

        main.append(status, album, engine);
        bind(() => {
          album.hidden = p.wall !== 'gallery';
          engine.hidden = p.wall !== 'engine';
          status.hidden = !isMediaWall(p.wall);
          weNextBtn.hidden = p.weMode !== 'rotate';
          weRotateBar.hidden = p.weMode !== 'rotate';
          if (engine.hidden && weCards.size) {
            releaseThumbVideos();
            weCards.clear();
            weGrid.replaceChildren();
          } else if (!engine.hidden && !weCards.size) renderWeGrid();
          else if (!engine.hidden) syncWeCardSelection();
        });
        if (p.wall === 'engine') renderWeGrid();
        const fitBar = segmented('wallFit', [['cover', '铺满裁切'], ['contain', '完整柔光']], () => onHostPrefsChange?.());
        const posBar = segmented('wallPos', [['center', '居中'], ['top', '偏上'], ['bottom', '偏下']], () => onHostPrefsChange?.());
        const scopeBar = segmented('wallScope', [['tint', '随色联动'], ['extend', '延伸聊天'], ['home', '仅首页']], () => onHostPrefsChange?.());
        const stackRow = (labelText, ctrl) => add(N('stack-row'), N('label', labelText), ctrl);
        const adapt = group(
          '画面适配与全窗联动',
          stackRow('比例模式', fitBar),
          stackRow('画面对齐', posBar),
          stackRow('侧栏与聊天页', scopeBar)
        );
        const adaptNote = N('note', '「完整柔光」不裁切画面，四周用当前壁纸模糊补边；「随色联动」从壁纸取色，同步侧栏、聊天气泡与波浪；「延伸聊天」在聊天页轻雾铺底。');
        const range = N('slider', null, 'input');
        const value = N('value');
        range.type = 'range';
        range.min = 10;
        range.max = 100;
        range.value = p.strength;
        range.setAttribute('aria-label', '背景浓度');
        range.oninput = () => { p.strength = +range.value; sync(false); onHostPrefsChange?.(); };
        range.onchange = () => persist?.();
        const strength = group('背景', row('浓度', value), range);
        bind(() => {
          const useMedia = isMediaWall(p.wall);
          adapt.hidden = !useMedia;
          adaptNote.hidden = !useMedia;
          if (adapt.previousElementSibling?.classList.contains('cb-caption')) {
            adapt.previousElementSibling.hidden = !useMedia;
          }
          value.textContent = p.strength + '%';
          range.disabled = !(useMedia || ['dots','grid'].includes(p.wall));
          strength.style.opacity = range.disabled ? '.5' : '1';
        });
        main.append(adaptNote, N('note', '降低浓度可让文字更清晰。背景底色随画室配色变化。'));
        break;
      }
      case 'desk':
        group('输入框宽度', segmented('width', [[560, '紧凑'], [692, '标准'], [840, '宽幅']]));
        group('底栏', sw('额度与用量', 'bar', '隐藏时会一并收起色点'), sw('快捷色点', 'swatches'));
        main.append(N('note', '设置会自动保存。原生输入框宽度仍受窗口大小限制。'));
        break;
      case 'pet':
        group('首页伙伴', sw('显示球体', 'orb'));
        group('球体渲染模式', orbModeControl());
        group('大小', segmented('zoom', [[78, '小'], [100, '标准'], [120, '大']]));
        main.append(N('caption', '球体材质'));
        grid('skin', skins.map((b) => [b.dataset.skin, b.title, () => { p.orb = true; b.click(); }, b.style.background]));
        main.append(
          B('action', '重置所有装饰与球体位置', () => { resetStage?.(); }),
          N('note', '四芒星、ChatGPT 灵感结、花括号、双环、⌘ 键都可点击旋转或按住 360° 拖动，随时可一键重置归位。')
        );
        break;
      case 'extra':
        group('首页组件', sw('时钟', 'clock'), sw('时段问候', 'greet'), sw('灵感短句', 'subtitle'), sw('立体装饰', 'props'), sw('桌宠', 'orb'));
        group('底栏', sw('额度与用量', 'bar'), sw('快捷色点', 'swatches'));
        main.append(
          B('action', '精简首页', () => { playAudio('tap'); for (const k of ['clock', 'greet', 'subtitle', 'props', 'swatches']) p[k] = false; sync(true); }),
          B('action', '显示全部组件', () => { playAudio('tap'); for (const k of flags) p[k] = true; sync(true); })
        );
        break;
      case 'info':
        group('用量提醒', sw('额度预测', 'quotaForecast', '按本次运行最近 30 分钟的消耗估算，至少观察 5 分钟。样本仅存在内存中。'));
        group('性能与帧率', sw('首页动画', 'motion'), fpsControl(), sw('闲置自动暂停', 'idlePause', '18 秒无操作后休眠省电'), sw('陶瓷点击音效', 'sound'), row('切换主题', N('key', 'Alt + Shift + B')));
        main.append(B('action', '还原 Codex', () => { playAudio('tap'); close(false); toggle(); }));
        group('关于', row('Codex Borealis', N('value', META.appVersion)), row('Borealis 引擎', N('value', META.upstreamVersion), 'RMvdesi'), row('开源许可', N('value', 'GPL-3.0-only')));
        if (META.nativeUpdates) {
          main.append(B('action', '打开更新助手', (event) => {
            if (event.isTrusted) sendHost({type:'showUpdateWindow'});
          }), N('note','在助手中点击「检查更新」才会访问 GitHub。'));
        } else {
          const releases = N('action', '在 GitHub 查看新版本', 'a');
          releases.href = 'https://github.com/TsunamiFisher/codex-borealis/releases';
          releases.target = '_blank';
          releases.rel = 'noopener noreferrer';
          main.append(releases);
        }
        main.append(N('note', '非官方开源移植，设置自动保存至本机。开启时自动暂停旧 Prism 后台动画，关闭即恢复。'));
        break;
    }
    main.scrollTop = 0;
  }

  sync(false);
  return { sync, wallpaper:walls.receive };
}
