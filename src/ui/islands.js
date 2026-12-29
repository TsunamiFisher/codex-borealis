// GPL-3.0-only • Live Codex quota & 7d/30d/26w heatmap usage cards for Borealis Home V4 islands.
function installIslands({ w, d, mods, box, getStats, getForecast, requestRefresh, label, num, compact, time, on, reduce, rq, cancel, playAudio }) {
  const node = (style, text, tag = 'div') => el(d, tag, style, text);
  const text = (style, t) => node(style, t, 'span');
  const bind = (parent, ...children) => { parent.append(...children); return parent; };
  const button = (cls, title, fn) => {
    const b = node(cls, null, 'button');
    b.type = 'button';
    b.setAttribute('aria-label', title);
    b.title = title;
    b.onclick = fn;
    return b;
  };
  const svg = (tag, attrs) => {
    const n = d.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, v] of Object.entries(attrs)) n.setAttribute(key, v);
    return n;
  };

  const PERIODS = [
    ['7d', '近 7 天'],
    ['30d', '近 30 天'],
    ['26w', '近 26 周'],
  ];

  function gauge(tone, value) {
    const root = svg('svg', { viewBox: '0 0 28 28', fill: 'none', 'stroke-width': 3, 'stroke-linecap': 'round', 'aria-hidden': true });
    const circle = { cx: 14, cy: 14, r: 10.5, pathLength: 100 };
    const line = svg('circle', { ...circle, class: 'hv4-ring-fill', 'stroke-dasharray': '100 100', transform: 'rotate(-90 14 14)' });
    line.style.setProperty('--left', String(Math.max(0, Math.min(100, 100 - value))));
    bind(root, svg('circle', { ...circle, class: 'hv4-ring-track' }), line);
    return bind(text('hv4-ring-gauge ' + tone), root);
  }

  function wave(tone, x) {
    const path = 'M0 10 Q 25 0 50 10 T 100 10 T 150 10 T 200 10';
    const ribbon = svg('svg', { viewBox: '0 0 200 20', class: 'hv4-wavy-svg', preserveAspectRatio: 'none', 'aria-hidden': true });
    bind(ribbon, svg('path', { d: path + ' V20 H0 Z', class: 'hv4-wavy-crest' }), svg('path', { d: path, class: 'hv4-wavy-sheen', fill: 'none', 'stroke-width': 1.2 }));
    const fill = bind(text('hv4-wavy-fill'), ribbon);
    fill.style.setProperty('--target', x.left + '%');
    const bar = bind(node('hv4-m3e-wavy-bar ' + tone), fill, bind(text('hv4-wavy-rem'), text('hv4-wavy-stop-dot')));
    bar.setAttribute('role', 'meter');
    bar.setAttribute('aria-label', label(x) + '剩余额度');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', x.left);
    return bar;
  }

  let latestController = null;

  mods.createHomeStatsPopoversController = (doc, { hostEl, onStateChange }) => {
    const decks = {};
    const bodies = {};
    const captions = {};
    const badges = {};
    const rolls = { quotas: [], overview: [] };
    let active = null;
    let period = '30d';
    let frame = 0;
    let dead = false;
    const bar = d.querySelector('.ag-br-home-bar');
    const trigger = (k) => bar?.querySelector('[data-panel="' + k + '"]');

    // Shared floating tooltip matching upstream hv4-island-tooltip styling.
    const tipTitle = text('hv4-island-tooltip-title', '');
    const tipSub = text('hv4-island-tooltip-sub', '');
    const tipEl = bind(node('hv4-island-tooltip'), tipTitle, tipSub);
    tipEl.setAttribute('data-visible', 'false');
    hostEl.append(tipEl);

    function showTip(titleText, subText, targetEl) {
      if (dead || !targetEl) return;
      const r = targetEl.getBoundingClientRect();
      if (!r.width && !r.height) return;
      tipTitle.textContent = titleText;
      tipSub.textContent = subText;
      const cx = Math.max(92, Math.min(w.innerWidth - 92, r.left + r.width * 0.5));
      const cy = Math.max(58, r.top - 10);
      tipEl.style.left = cx.toFixed(1) + 'px';
      tipEl.style.top = cy.toFixed(1) + 'px';
      tipEl.setAttribute('data-visible', 'true');
    }
    function hideTip() {
      tipEl.setAttribute('data-visible', 'false');
    }

    function card(cls, delay = 0) {
      const c = node('hv4-island-card ' + cls);
      c.style.setProperty('--stagger', delay + 'ms');
      return c;
    }

    function deck(k, title, delay) {
      const wrap = node('hv4-island-stack cb-stack is-' + k);
      wrap.dataset.open = 'false';
      wrap.inert = true;
      wrap.id = 'cb-' + k;
      wrap.setAttribute('role', 'dialog');
      wrap.setAttribute('aria-label', title);

      const b = trigger(k);
      b?.setAttribute('aria-controls', wrap.id);
      b?.setAttribute('aria-expanded', 'false');

      const refreshBtn = button('hv4-island-close cb-refresh-btn', '立即刷新数据', () => {
        playAudio('tap');
        refreshBtn.classList.add('is-spinning');
        setTimeout(() => refreshBtn.classList.remove('is-spinning'), 650);
        requestRefresh?.();
      });
      refreshBtn.append(
        bind(
          svg('svg', { viewBox: '0 0 20 20', width: 15, height: 15, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
          svg('path', { d: 'M15.8 10a5.8 5.8 0 1 1-1.7-4.1M15.8 4.4v3.2h-3.2' })
        )
      );

      const closeBtn = button('hv4-island-close', '关闭', () => {
        playAudio('tap');
        close(true);
      });
      closeBtn.append(
        bind(
          svg('svg', { viewBox: '0 0 20 20', width: 16, height: 16 }),
          svg('path', { d: 'M5 5L15 15M15 5L5 15', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' })
        )
      );

      const badge = svg('svg', { width: 32, height: 32, viewBox: '0 0 32 32', fill: 'none', 'aria-hidden': true });
      const points = Array.from({ length: 100 }, (_, i) => {
        const t = (i * Math.PI) / 50;
        const r = 14.6 + 1.1 * Math.cos(10 * t);
        return [16 + Math.cos(t) * r, 16 + Math.sin(t) * r].join(',');
      });
      bind(
        badge,
        svg('polygon', { points: points.join(' '), fill: 'var(--i-cb)' }),
        svg('path', {
          d: k === 'quotas' ? 'M8.5 19a7.8 7.8 0 1 1 15 0M16 17l4-5M15 20h2' : 'M10 21v-6M16 21V10M22 21v-9',
          stroke: 'var(--i-ci)',
          'stroke-width': 2.1,
          'stroke-linecap': 'round',
        })
      );

      const cap = text('hv4-island-sub-caption', '同步中...');
      captions[k] = cap;
      const headRight = bind(node('hv4-island-head-right'), cap);
      if (k === 'overview') {
        const swWrap = node('hv4-period-switch');
        for (const [pid, plabel] of PERIODS) {
          const pb = button('hv4-period-btn', plabel, () => {
            if (period === pid) return;
            period = pid;
            playAudio('tap');
            hideTip();
            for (const btnEl of swWrap.querySelectorAll('.hv4-period-btn')) {
              btnEl.setAttribute('aria-pressed', String(btnEl.dataset.period === period));
            }
            renderOverview(true);
          });
          pb.dataset.period = pid;
          pb.textContent = plabel;
          pb.setAttribute('aria-pressed', String(pid === period));
          swWrap.append(pb);
        }
        headRight.append(swWrap);
      }
      headRight.append(refreshBtn, closeBtn);
      badges[k] = text('cb-plan');
      badges[k].hidden = true;
      const head = bind(
        card('is-header', delay),
        bind(node('hv4-island-head-left'), badge, node('hv4-island-title', title, 'h2'), badges[k]),
        headRight
      );
      const body = node('cb-deck-body');
      bind(wrap, head, body);
      hostEl.append(wrap);
      decks[k] = wrap;
      bodies[k] = body;
      return wrap;
    }

    const q = deck('quotas', 'Codex 剩余额度', 66);
    const o = deck('overview', '用量总览', 88);

    function renderOverview(animateWave = false) {
      if (dead) return;
      const stats = getStats?.() || null;
      hideTip();
      const pLabel = PERIODS.find(([id]) => id === period)?.[1] || '近 30 天';

      bodies.overview.replaceChildren();
      rolls.overview = [];

      if (!Number.isFinite(stats?.tokens) && !stats?.daily?.length && !stats?.sessions) {
        const c = card('is-pool cb-empty');
        c.textContent = '暂未获取到 Token 统计，可点击右上角刷新重试。';
        bodies.overview.append(c);
        return;
      }

      const gSpec = buildUsageWindow(stats, period);
      const { winTok, winSes, activeDays, peak, maxSlotSes, hasDaily } = gSpec;
      const maxTok = peak?.tokens || 0;
      const lifetime = Number.isFinite(stats.tokens);
      const kpiRow = node('hv4-island-grid-3 cb-metrics');
      for (const [i, [name, val, sub, tip]] of [
        ['累计 Token', lifetime ? compact(stats.tokens) : '—', hasDaily ? pLabel + ' ' + compact(winTok) : '暂无每日数据', lifetime ? num(stats.tokens) + ' Token' : ''],
        ['本地会话', String(winSes), pLabel, pLabel + '共 ' + num(winSes) + ' 次本地会话'],
        ['单日峰值', hasDaily ? compact(maxTok) : '—', peak ? peak.label : pLabel, peak ? peak.iso + ' · ' + num(maxTok) + ' Token' : ''],
      ].entries()) {
        const v = text('hv4-kpi-val', val);
        if (tip) v.title = tip;
        kpiRow.append(bind(card('is-kpi', 42 + i * 14), text('hv4-kpi-label', name), v, text('hv4-kpi-delta', sub)));
      }
      bodies.overview.append(kpiRow);

      // Build upstream-faithful pixel heatmap card (7d circadian / 30d pulse / 26w calendar)
      const heatSubText = `${pLabel}活跃 ${activeDays} 天` + (winTok ? ` · ${compact(winTok)} tokens` : '') + (winSes ? ` · ${winSes} 会话` : '');
      const heatSub = text('hv4-subcard-sub', heatSubText);
      const gridWrap = node('cb-heat-wrap');
      if (period === '7d') {
        const rail = node('cb-slot-rail');
        for (const sName of gSpec.slots) rail.append(text('cb-slot-tag', sName));
        gridWrap.append(rail);
      }

      const grid = node('hv4-pixel-heat-grid');
      grid.dataset.period = period;
      grid.style.setProperty('--heat-cols', String(gSpec.cols));
      grid.style.setProperty('--heat-rows', String(gSpec.rows));

      const waveAnim = animateWave && !reduce();
      for (const sp of gSpec.cells) {
        const dot = button(waveAnim ? 'hv4-pixel-dot is-wave-in' : 'hv4-pixel-dot', sp.lbl, () => {
          showTip(sp.lbl, dot.dataset.tipSub || '', dot);
        });
        if (waveAnim) dot.style.setProperty('--wave-delay', `${(sp.col + sp.row) * gSpec.waveStepMs}ms`);
        if (sp.day) dot.dataset.date = sp.day.iso;

        let lv = 0;
        let tipSubStr = '无活动记录';
        if (!sp.day) {
          dot.setAttribute('data-future', 'true');
          dot.disabled = true;
          tipSubStr = '未来日期';
        } else {
          const { tokens: tok, sessions: ses, counts } = sp.day;
          const slotSes = counts[sp.slot] || 0;

          if (sp.slot >= 0) {
            if (slotSes > 0) {
              lv = maxSlotSes > 1 ? Math.max(1, Math.min(4, Math.ceil((slotSes / maxSlotSes) * 4))) : 2;
              tipSubStr = `${slotSes} 次会话` + (tok ? ` · 当日 ${compact(tok)} tokens` : '');
            } else if (tok > 0) {
              tipSubStr = `该时段 0 次 · 当日 ${compact(tok)} tokens`;
            }
          } else if (tok > 0 && maxTok > 0) {
            const rt = tok / maxTok;
            lv = rt > 0.72 ? 4 : rt > 0.42 ? 3 : rt > 0.16 ? 2 : 1;
            tipSubStr = (ses ? `${ses} 次会话 · ` : '') + `${num(tok)} tokens`;
          } else if (ses > 0) {
            lv = ses >= 6 ? 4 : ses >= 3 ? 3 : ses >= 2 ? 2 : 1;
            tipSubStr = `${ses} 次本地会话`;
          }
        }
        dot.setAttribute('data-lv', String(lv));
        dot.dataset.tipSub = tipSubStr;
        dot.removeAttribute('title');
        dot.setAttribute('aria-label', `${sp.lbl}：${tipSubStr}`);
        dot.onpointerenter = () => showTip(sp.lbl, tipSubStr, dot);
        dot.onpointerleave = hideTip;
        dot.onfocus = () => showTip(sp.lbl, tipSubStr, dot);
        dot.onblur = hideTip;
        grid.append(dot);
      }

      gridWrap.append(grid);
      const legend = bind(
        node('hv4-heat-legend'),
        text('', '少'),
        ...([0, 1, 2, 3, 4].map((lv) => {
          const sq = text('hv4-heat-legend-dot');
          sq.setAttribute('data-lv', String(lv));
          return sq;
        })),
        text('', '多')
      );
      bodies.overview.append(
        bind(
          card('is-heatmap'),
          bind(node('hv4-subcard-head'), text('hv4-subcard-title', `${pLabel}活跃脉搏`), heatSub),
          gridWrap,
          legend
        )
      );
    }

    function renderData() {
      if (dead) return;
      const stats = getStats?.() || null;
      const quota = stats?.windows || [];
      captions.quotas.textContent = statsCaption(stats, true, time);
      captions.overview.textContent = statsCaption(stats, false, time);
      for (const chip of Object.values(badges)) {
        const plan = stats?.plan || '';
        chip.hidden = !plan;
        chip.textContent = plan;
        chip.dataset.tier = plan.split(' ')[0].toLowerCase();
        chip.title = plan ? 'ChatGPT ' + plan + (stats?.quotaSync?.stale ? '（缓存）' : '') : '';
      }

      // Render quotas deck
      bodies.quotas.replaceChildren();
      rolls.quotas = [];
      if (!quota.length) {
        const c = card('is-pool cb-empty');
        c.textContent = stats?.credits ? '当前未提供按时间计算的额度。' : '暂未获取到 Codex 额度数据，可点击右上角刷新重试。';
        bodies.quotas.append(c);
      } else {
        const row = node('hv4-island-grid-2 cb-pools');
        for (const [i, x] of quota.entries()) {
          const tone = i ? 'is-sage' : 'is-cobalt';
          const statusWord = x.left >= 50 ? '充裕' : x.left >= 20 ? '适中' : x.left > 0 ? '偏紧' : '已用完';
          const top = bind(
            node('hv4-pool-top'),
            text('hv4-pool-name', label(x) + '额度'),
            bind(text('hv4-pool-status ' + tone), text('hv4-pool-status-dot'), text('', statusWord))
          );
          const value = text('hv4-pool-hero-pct', x.left + '%');
          rolls.quotas.push({ value, n: x.left });
          const reset = x.reset ? time(x.reset) + ' 重置' : '暂无重置时间';
          const resetPill = bind(node('hv4-pool-countdown'), gauge(tone, x.left), text('hv4-pool-reset-short', reset));
          const pool = bind(card('is-pool', i * 35), top, bind(node('hv4-pool-hero-row'), value, resetPill), wave(tone, x));
          const hint = getForecast(x);
          if (hint) {
            const line = node('cb-forecast' + (hint.warning ? ' cb-warning' : ''), hint.label);
            line.title = hint.detail;
            line.setAttribute('aria-description', hint.detail);
            pool.append(line);
          }
          row.append(pool);
        }
        bodies.quotas.append(row);
      }
      const credits = stats?.credits;
      const balance = credits?.unlimited ? '不限量' : credits?.balance != null ? credits.balance
        : credits?.available ? '可用' : null;
      if (balance !== null || stats?.resetCount != null) {
        const strip = card('cb-benefits', 50);
        const add = (name, value) => strip.append(bind(node('cb-benefit'), text('cb-benefit-name', name), text('cb-benefit-value', value)));
        if (balance !== null) add('可用积分', balance);
        if (stats?.resetCount != null) add('可重置额度', num(stats.resetCount) + ' 次');
        bodies.quotas.append(strip);
      }

      if (active === 'overview') renderOverview(false);
    }

    renderData();

    const syncPosition = () => {
      if (dead || !bar) return;
      const gap = Math.max(62, Math.ceil(w.innerHeight - bar.getBoundingClientRect().top) + 10);
      hostEl.style.setProperty('--cb-gap', gap + 'px');
    };
    const size = new ResizeObserver(syncPosition);
    if (bar) size.observe(bar);

    function roll(k) {
      const items = rolls[k];
      if (!items?.length) return;
      let t0;
      function step(t) {
        if (dead || active !== k) return;
        t0 ??= t;
        const v = reduce() ? 1 : Math.min(1, (t - t0) / 490);
        for (const { n, value } of items) value.textContent = (v === 1 ? n : Math.round(n * (1 - (1 - v) ** 3))) + '%';
        if (v < 1) frame = rq(step);
      }
      frame = rq(step);
    }

    function change(k) {
      if (dead || active === k) return;
      if (frame) cancel(frame);
      hideTip();
      const old = active;
      active = k;
      if (old && k) decks[old].dataset.switching = '1';
      if (k) delete decks[k].dataset.switching;
      for (const [id, panel] of Object.entries(decks)) {
        const show = id === k;
        panel.inert = !show;
        panel.dataset.open = String(show);
        trigger(id)?.setAttribute('aria-expanded', String(show));
      }
      // Render the selected range from the latest data when opened.
      if (k) {
        playAudio('tap');
        syncPosition();
        if (k === 'overview') renderOverview(true);
        roll(k);
      }
      box.toggleAttribute('data-cb-open', !!k);
      onStateChange?.(k);
    }

    function close(focus = false) {
      const prior = active;
      change(null);
      if (prior && focus) trigger(prior)?.focus({ preventScroll: true });
    }

    on(document, 'pointerdown', () => { if (active) close(); }, true);
    on(document, 'keydown', (e) => { if (e.key === 'Escape' && active) close(); }, true);
    on(d, 'keydown', (e) => { if (e.key === 'Escape' && active) { e.stopPropagation(); close(true); } }, true);

    latestController = {
      open: (k) => change(k === active ? null : k),
      close,
      getActive: () => active,
      refresh: syncPosition,
      syncPosition,
      renderData,
      contains: (t) => !!(active && decks[active].contains(t)),
      getTopCenterAnchor: () => {
        if (!active) return null;
        const r = decks[active].getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top };
      },
      destroy() {
        dead = true;
        hideTip();
        size.disconnect();
        if (frame) cancel(frame);
        box.removeAttribute('data-cb-open');
        q.remove();
        o.remove();
        tipEl.remove();
        if (latestController?.destroy) latestController = null;
      },
    };
    return latestController;
  };

  return {
    updateData() {
      latestController?.renderData?.();
    },
  };
}
