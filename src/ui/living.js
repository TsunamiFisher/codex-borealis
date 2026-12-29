// GPL-3.0-only • Ported Borealis v0.2.3 living conversation FX for Codex Desktop:
// 1) Ambient Stage (Poisson radial capsule field + 2-layer pastel fluid wave)
// 2) WebGL2 Mini Aurora Action Orb (idle / voice / ready / readyLong / running / steer / settling)
// 3) Celebrate & Micro-Feedback FX (completion confetti, send press, bubble launch, copy pop, empty shake, hour chime)
function createLivingFx({ prefs, getPolarity, isEnabled, isHomeActive, playHostAudio, onHourChime }) {
  const doc = document;
  const html = doc.documentElement;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TAU = Math.PI * 2;
  const nowMs = () => (typeof performance?.now === 'function' ? performance.now() : Date.now());
  const styleEl = el(doc, 'style', '', livingCSS);
  let dead = false;

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const IDLE_MS = 18000;
  let lastInput = nowMs(), idleTimer = 0, inactive = false;
  const isPaused = () => !isEnabled() || prefs.paused || doc.hidden || ambLocalBlur || reducedMotion?.matches ||
    (prefs.idlePause && inactive && !ambRunning);
  function syncMotion() {
    if (dead) return;
    const paused = Boolean(isPaused());
    html.toggleAttribute('data-cb-host-paused', isEnabled() && paused);
    if (paused) {
      stopAmbDots(false);
      stopAmbWave();
      if (orbRaf) cancelAnimationFrame(orbRaf);
      orbRaf = orbLastDraw = 0;
    } else {
      syncAmbWave();
      if (dotRedraw || !dotInit || dotPDirty) scheduleDots();
      ensureOrbLoop();
    }
  }
  function checkIdle() {
    idleTimer = 0;
    if (dead || !isEnabled() || !prefs.idlePause) return;
    const remaining = lastInput + IDLE_MS - nowMs();
    if (remaining > 0) idleTimer = setTimeout(checkIdle, remaining);
    else { inactive = true; syncMotion(); }
  }
  function activity() {
    if (dead || !isEnabled()) return;
    lastInput = nowMs();
    if (!idleTimer && prefs.idlePause) idleTimer = setTimeout(checkIdle, IDLE_MS);
    if (inactive) { inactive = false; syncMotion(); }
  }
  const fpsIntervalMs = (fast) => (prefs.fps === '30' ? 32.5 : prefs.fps === '60' ? 15.5 : fast ? 7.8 : 15.5);

  // =========================================================================
  // 1. AMBIENT CONVERSATION STAGE (from upstream borealis-ambient-stage.js)
  // =========================================================================
  const DOT_MIN_DIST = 36, DOT_MAX_PTS = 1800, DOT_PAD = 18, DOT_R_FAR = 360, DOT_PUSH_MAX = 14, DOT_FAR_R = 0.95;
  const DOT_TAU_SCALE = 0.032, DOT_TAU_PUSH = 0.042, DOT_PARALLAX = 0.25;
  const WAVE_W = 1200, WAVE_H = 104, WAVE_PTS = 11, WAVE_DX = WAVE_W / (WAVE_PTS - 1);
  const WAVE_IDLE_MS = 83, WAVE_RUN_MS = 30, WAVE_TAU_UP = 0.18, WAVE_TAU_DN = 0.30;

  function mkDotLut(farRgb, c0, c1, c2, h) {
    const out = new Array(64), mixLv = [0.28, 0.54, 0.78, 1];
    for (let lv = 0; lv < 4; lv += 1) {
      const m = mixLv[lv];
      for (let i = 0; i < 16; i += 1) {
        const t = i / 15, a = t < h ? c0 : c1, b = t < h ? c1 : c2, f = t < h ? t / h : (t - h) / (1 - h);
        const nr = a[0] + (b[0] - a[0]) * f, ng = a[1] + (b[1] - a[1]) * f, nb = a[2] + (b[2] - a[2]) * f;
        out[(lv << 4) | i] = `rgb(${Math.round(farRgb[0] + (nr - farRgb[0]) * m)},${Math.round(farRgb[1] + (ng - farRgb[1]) * m)},${Math.round(farRgb[2] + (nb - farRgb[2]) * m)})`;
      }
    }
    return Object.freeze(out);
  }
  const DOT_LUT = Object.freeze({
    light: mkDotLut([60, 70, 90], [75, 126, 232], [220, 108, 108], [216, 175, 58], 0.56),
    dark: mkDotLut([186, 200, 224], [132, 152, 248], [77, 138, 245], [100, 188, 238], 0.54),
  });
  const DOT_FAR_STYLE = Object.freeze({ dark: 'rgba(186,200,224,0.085)', light: 'rgba(60,70,90,0.095)' });
  const WAVE_PALETTE = Object.freeze({
    light: { terracotta: '#D97543', porcelain: '#2CA486', lilac_mint: '#7E5CE0', deep_night: '#3B8BD6' },
    dark: { terracotta: '#FF8D7E', porcelain: '#5CE0B8', lilac_mint: '#BA98FA', deep_night: '#58C0F8' },
  });
  const smoothstep = (a, b, x) => { const u = (x - a) / (b - a); return u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u); };
  function hash2(ix, iy) {
    let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) ^ 0x5bf03635;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }
  function vNoise2(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function buildPoissonField(w, h) {
    const pad = DOT_PAD, minD = DOT_MIN_DIST, minD2 = minD * minD, x0 = -pad, y0 = -pad, sw = w + pad * 2, sh = h + pad * 2, cs = minD / Math.SQRT2;
    const cols = Math.max(1, Math.ceil(sw / cs)), rows = Math.max(1, Math.ceil(sh / cs));
    const grid = new Int32Array(cols * rows).fill(-1), xs = new Float32Array(DOT_MAX_PTS), ys = new Float32Array(DOT_MAX_PTS), active = new Int32Array(DOT_MAX_PTS);
    let seed = 0x9e3779b9 ^ (Math.round(w) << 16) ^ Math.round(h), n = 0, actN = 0;
    const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const addPt = (x, y) => {
      const gx = Math.floor((x - x0) / cs), gy = Math.floor((y - y0) / cs);
      if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return false;
      xs[n] = x; ys[n] = y; grid[gy * cols + gx] = n; active[actN++] = n; n += 1; return true;
    };
    addPt(w * 0.5, h * 0.5);
    while (actN > 0 && n < DOT_MAX_PTS) {
      const ai = (rnd() * actN) | 0, pi = active[ai], bx = xs[pi], by = ys[pi];
      let ok = false;
      for (let k = 0; k < 14; k += 1) {
        const ang = rnd() * TAU, rad = minD * (1 + rnd()), cx = bx + Math.cos(ang) * rad, cy = by + Math.sin(ang) * rad;
        if (cx < x0 || cy < y0 || cx >= x0 + sw || cy >= y0 + sh) continue;
        const gx = Math.floor((cx - x0) / cs), gy = Math.floor((cy - y0) / cs);
        const r0 = gy > 1 ? gy - 2 : 0, r1 = gy + 2 < rows ? gy + 2 : rows - 1, c0 = gx > 1 ? gx - 2 : 0, c1 = gx + 2 < cols ? gx + 2 : cols - 1;
        let hit = false;
        for (let rr = r0; rr <= r1 && !hit; rr += 1) {
          const ro = rr * cols;
          for (let cc = c0; cc <= c1; cc += 1) {
            const gi = grid[ro + cc];
            if (gi >= 0) { const dx = xs[gi] - cx, dy = ys[gi] - cy; if (dx * dx + dy * dy < minD2) { hit = true; break; } }
          }
        }
        if (!hit) { addPt(cx, cy); ok = true; break; }
      }
      if (!ok) active[ai] = active[--actN];
    }
    const px = xs.subarray(0, n), py = ys.subarray(0, n), pj = new Float32Array(n), pOrg = new Float32Array(n), pc = new Uint8Array(n);
    const ps = new Float32Array(n), pox = new Float32Array(n), poy = new Float32Array(n);
    const nearIdx = new Int32Array(n), nearSy = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      pj[i] = rnd() * 2 - 1;
      pOrg[i] = Math.sin(px[i] * 0.021 + py[i] * 0.017);
      const nv = 0.72 * vNoise2(px[i] / 250, py[i] / 250) + 0.28 * vNoise2(px[i] / 115 + 17.3, py[i] / 115 + 31.7);
      pc[i] = Math.round(smoothstep(0, 0.78, nv * nv) * 15);
    }
    return { n, px, py, pj, pOrg, pc, ps, pox, poy, nearIdx, nearSy };
  }
  const clampY = (y) => (y < 6 ? 6 : y > 98 ? 98 : y);
  function sampleFluidYs(buf, phase, energy, isFront) {
    const baseH = isFront ? 23 + 21 * energy : 38 + 26 * energy;
    const baseY = WAVE_H - baseH;
    const amp = isFront ? 7.2 + 7.2 * energy : 9.8 + 9.8 * energy;
    for (let i = 0; i < WAVE_PTS; i += 1) {
      const u = i / (WAVE_PTS - 1);
      const s = isFront
        ? 0.52 * Math.sin(u * TAU * 0.89 - phase * 0.61 + 3.22) * (0.68 + 0.32 * Math.cos(phase * 0.33 + u * 1.5))
          + 0.26 * Math.cos(u * TAU * 0.67 + phase * 0.41 + 4.52)
          + 0.15 * Math.sin(u * TAU * 1.39 - phase * 0.83 + 1.2)
          + 0.07 * Math.cos(u * TAU * 1.67 + phase * 0.67 + 4.3)
        : 0.52 * Math.sin(u * TAU * 0.78 + phase * 0.53 + 0.55) * (0.68 + 0.32 * Math.cos(phase * 0.29 - u * 1.3))
          + 0.26 * Math.cos(u * TAU * 0.63 - phase * 0.37 + 1.85)
          + 0.15 * Math.sin(u * TAU * 1.43 + phase * 0.79 + 3.1)
          + 0.07 * Math.cos(u * TAU * 1.71 - phase * 0.61 + 0.9);
      buf[i] = clampY(baseY + amp * s);
    }
    return buf;
  }
  function buildFluidPath(ys) {
    let d = `M0,${WAVE_H} L0,${ys[0].toFixed(1)}`;
    const d3 = WAVE_DX / 3;
    for (let i = 0; i < WAVE_PTS - 1; i += 1) {
      const y0 = ys[i > 0 ? i - 1 : 0], y1 = ys[i], y2 = ys[i + 1], y3 = ys[i + 2 < WAVE_PTS ? i + 2 : WAVE_PTS - 1];
      const x1 = i * WAVE_DX, x2 = x1 + WAVE_DX;
      d += ` C${(x1 + d3).toFixed(1)},${clampY(y1 + (y2 - y0) / 6).toFixed(1)} ${(x2 - d3).toFixed(1)},${clampY(y2 - (y3 - y1) / 6).toFixed(1)} ${x2},${y2.toFixed(1)}`;
    }
    return `${d} L${WAVE_W},${WAVE_H} Z`;
  }
  function mkSvgWave(cls, dStr) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', cls);
    svg.setAttribute('viewBox', `0 0 ${WAVE_W} ${WAVE_H}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const p = doc.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', dStr);
    p.setAttribute('fill', 'currentColor');
    svg.appendChild(p);
    return { svg, path: p };
  }

  let ambSurf = null, ambHost = null, ambDots = null, ambCtx = null, ambBack = null, ambFront = null;
  let ambRunning = false, ambLocalBlur = !doc.hasFocus();
  let dotRaf = 0, dotField = null, dotW = 0, dotH = 0, dotDpr = 1, dotCw = 0, dotCh = 0;
  let dotHovering = false, dotTracking = false, dotPresence = 0, dotLastTick = 0, dotInit = false, dotRedraw = false, dotActive = false;
  let dotTx = 0, dotTy = 0, dotRx = 0, dotRy = 0, dotPx = -9999, dotPy = -9999, dotPDirty = false, ambRect = null, ambRectAt = 0;
  let waveRaf = 0, wavePaceTmr = 0, waveEnergy = 0, wavePhase = 0.65, waveLastTick = 0, waveLastDraw = 0;
  const backYs = new Float64Array(WAVE_PTS), frontYs = new Float64Array(WAVE_PTS);

  function renderWave(phase, energy) {
    if (ambBack) ambBack.setAttribute('d', buildFluidPath(sampleFluidYs(backYs, phase, energy, false)));
    if (ambFront) ambFront.setAttribute('d', buildFluidPath(sampleFluidYs(frontYs, phase, energy, true)));
  }
  function stopAmbWave() {
    if (waveRaf) { cancelAnimationFrame(waveRaf); waveRaf = 0; }
    if (wavePaceTmr) { clearTimeout(wavePaceTmr); wavePaceTmr = 0; }
    waveLastTick = 0;
  }
  function stopAmbDots(clear = false) {
    if (dotRaf) { cancelAnimationFrame(dotRaf); dotRaf = 0; }
    dotLastTick = 0; dotActive = false;
    if (clear) {
      dotHovering = false; dotTracking = false; dotPresence = 0; dotInit = false;
      if (dotField) { dotField.ps.fill(0); dotField.pox.fill(0); dotField.poy.fill(0); }
      if (ambCtx && dotCw > 0 && dotCh > 0) { ambCtx.setTransform(1, 0, 0, 1, 0, 0); ambCtx.clearRect(0, 0, dotCw, dotCh); }
    }
  }
  function canRunAmb() {
    return !dead && prefs.ambientFx && !isHomeActive() && Boolean(ambHost?.isConnected) && !isPaused();
  }
  function stepWave(ts) {
    waveRaf = 0;
    if (!canRunAmb()) { waveLastTick = 0; return; }
    const now = ts || nowMs();
    const dt = waveLastTick > 0 ? Math.min(0.1, Math.max(0.001, (now - waveLastTick) / 1000)) : 0.016;
    waveLastTick = now;
    const tgt = ambRunning ? 1 : 0;
    const tau = tgt > waveEnergy ? WAVE_TAU_UP : WAVE_TAU_DN;
    waveEnergy += (tgt - waveEnergy) * (1 - Math.exp(-dt / tau));
    if (Math.abs(tgt - waveEnergy) < 0.015) waveEnergy = tgt;
    wavePhase += dt * (0.28 + 1.17 * waveEnergy) * 0.95;
    const busy = waveEnergy > 0 || tgt > 0;
    const minMs = Math.max(fpsIntervalMs(false), busy && !inactive ? WAVE_RUN_MS : 68);
    if (!waveLastDraw || now - waveLastDraw >= minMs) {
      waveLastDraw = now;
      renderWave(wavePhase, waveEnergy);
    }
    if (busy && !inactive) {
      waveRaf = requestAnimationFrame(stepWave);
    } else {
      wavePaceTmr = setTimeout(() => { wavePaceTmr = 0; if (canRunAmb()) waveRaf = requestAnimationFrame(stepWave); }, Math.max(WAVE_IDLE_MS, fpsIntervalMs(false) * 2));
    }
  }
  function syncAmbWave() {
    if (!canRunAmb()) { stopAmbWave(); return; }
    if (ambRunning && !inactive && wavePaceTmr) { clearTimeout(wavePaceTmr); wavePaceTmr = 0; }
    if (!waveRaf && !wavePaceTmr) { waveLastTick = 0; waveRaf = requestAnimationFrame(stepWave); }
  }
  function ensureDotField(w, h) {
    if (!ambDots || w <= 0 || h <= 0) return false;
    if (!ambCtx) ambCtx = ambDots.getContext?.('2d') || null;
    if (!ambCtx) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cw = Math.max(1, Math.round(w * dpr)), ch = Math.max(1, Math.round(h * dpr));
    if (cw !== dotCw || ch !== dotCh) { ambDots.width = cw; ambDots.height = ch; dotCw = cw; dotCh = ch; dotDpr = dpr; }
    if (!dotField || Math.abs(w - dotW) >= 8 || Math.abs(h - dotH) >= 8) {
      dotW = w; dotH = h; dotField = buildPoissonField(w, h);
    }
    return true;
  }
  function stepDots(ts) {
    dotRaf = 0;
    if (!canRunAmb() || !ambDots) { stopAmbDots(false); return; }
    const now = ts || nowMs();
    if (!ambRect || now - ambRectAt > 1000) { ambRect = ambSurf?.getBoundingClientRect?.() || null; ambRectAt = now; }
    if (!ambRect || ambRect.width <= 0 || ambRect.height <= 0) return;
    if (dotPDirty) { dotTx = dotPx - ambRect.left; dotTy = dotPy - ambRect.top; dotPDirty = false; }
    if (!ensureDotField(ambRect.width, ambRect.height)) return;
    const dt = dotLastTick > 0 ? Math.min(0.05, Math.max(0.004, (now - dotLastTick) / 1000)) : 0.0167;
    dotLastTick = now;

    const targetP = dotHovering ? 1 : 0;
    if (dotHovering) {
      if (!dotTracking && dotPresence < 0.25) dotPresence = 0.25;
      dotTracking = true;
    }
    const pDiff = targetP - dotPresence;
    if (Math.abs(pDiff) < 0.005) dotPresence = targetP;
    else dotPresence += pDiff * (1 - Math.exp(-dt / (dotHovering ? 0.05 : 0.14)));
    if (dotTracking) { dotRx = dotTx; dotRy = dotTy; }

    const sLerp = 1 - Math.exp(-dt / DOT_TAU_SCALE), pLerp = 1 - Math.exp(-dt / DOT_TAU_PUSH);
    const f = dotField, { n, px, py, pj, pOrg, pc, ps, pox, poy, nearIdx, nearSy } = f;
    const rFar2 = DOT_R_FAR * DOT_R_FAR;
    const hasField = dotTracking && dotPresence > 0.001;
    const isDark = getPolarity() === 'dark';
    const farStyle = isDark ? DOT_FAR_STYLE.dark : DOT_FAR_STYLE.light;
    const farA = isDark ? 0.085 : 0.095, nearA = isDark ? 0.40 : 0.38;
    const lut = isDark ? DOT_LUT.dark : DOT_LUT.light;

    ambCtx.setTransform(dotDpr, 0, 0, dotDpr, 0, 0);
    ambCtx.clearRect(0, 0, dotW, dotH);
    ambCtx.fillStyle = farStyle;
    ambCtx.globalAlpha = 1;
    ambCtx.beginPath();

    let nearN = 0, maxDelta = 0;
    for (let i = 0; i < n; i += 1) {
      const sy = py[i];
      const prevS = ps[i], prevOx = pox[i], prevOy = poy[i];
      let tgtD = 0, tox = 0, toy = 0;
      if (hasField) {
        const dx = px[i] - dotRx, dy = sy - dotRy, d2 = dx * dx + dy * dy;
        if (d2 < rFar2) {
          const dist = Math.sqrt(d2), u = 1 - dist / DOT_R_FAR;
          const baseD = u * u * (3 - 2 * u);
          const dr = dist - 155, ringB = Math.exp(-(dr * dr) / 6272);
          const cSoft = 0.62 + 0.38 * smoothstep(10, 62, dist);
          tgtD = Math.min(1, (baseD * 0.78 + ringB * 0.38) * (0.92 + 0.08 * pOrg[i])) * cSoft * dotPresence;
          if (dist > 1) {
            const push = DOT_PUSH_MAX * (ringB * 0.72 + baseD * 0.28) * cSoft * dotPresence / dist;
            tox = dx * push; toy = dy * push;
          }
        }
      }
      let ns = prevS, nox = prevOx, noy = prevOy;
      if (tgtD > 0 || prevS > 0 || prevOx !== 0 || prevOy !== 0) {
        ns = prevS + (tgtD - prevS) * sLerp;
        nox = prevOx + (tox - prevOx) * pLerp;
        noy = prevOy + (toy - prevOy) * pLerp;
        if (tgtD === 0 && ns < 0.002) ns = 0;
        if (tox === 0 && Math.abs(nox) < 0.04) nox = 0;
        if (toy === 0 && Math.abs(noy) < 0.04) noy = 0;
        ps[i] = ns; pox[i] = nox; poy[i] = noy;
        const dm = Math.max(Math.abs(ns - prevS), Math.abs(nox - prevOx) * 0.02, Math.abs(noy - prevOy) * 0.02);
        if (dm > maxDelta) maxDelta = dm;
      }
      if (ns < 0.04) {
        const fx = px[i] + nox, fy = sy + noy;
        ambCtx.moveTo(fx + DOT_FAR_R, fy);
        ambCtx.arc(fx, fy, DOT_FAR_R, 0, TAU);
      } else {
        nearIdx[nearN] = i; nearSy[nearN] = sy; nearN += 1;
      }
    }
    ambCtx.fill();

    if (nearN > 0) {
      ambCtx.lineCap = 'round';
      for (let k = 0; k < nearN; k += 1) {
        const i = nearIdx[k], d = ps[i];
        const thick = 1.15 + 0.60 * d, half = 1.525 * Math.pow(d, 1.1);
        const fx = px[i] + pox[i], fy = nearSy[k] + poy[i];
        const ang = Math.atan2(fy - dotRy, fx - dotRx) + pj[i] * 0.22;
        const ca = Math.cos(ang) * half, sa = Math.sin(ang) * half;
        const lv = d < 0.25 ? 0 : d < 0.52 ? 1 : d < 0.78 ? 2 : 3;
        ambCtx.globalAlpha = farA + (nearA - farA) * Math.pow(d, 0.92);
        ambCtx.strokeStyle = lut[(lv << 4) | pc[i]];
        ambCtx.lineWidth = thick;
        ambCtx.beginPath();
        ambCtx.moveTo(fx - ca, fy - sa);
        ambCtx.lineTo(fx + ca, fy + sa);
        ambCtx.stroke();
      }
      ambCtx.globalAlpha = 1;
    }

    dotInit = true; dotRedraw = false;
    if (Math.abs(targetP - dotPresence) < 0.005 && maxDelta < 0.0025) {
      if (!dotHovering && dotPresence === 0) dotTracking = false;
      dotLastTick = 0; dotActive = false;
      return;
    }
    dotActive = true;
    dotRaf = requestAnimationFrame(stepDots);
  }
  function scheduleDots() {
    if (!canRunAmb()) return;
    if (!dotRaf) dotRaf = requestAnimationFrame(stepDots);
  }
  const onSurfMove = (ev) => {
    if (!canRunAmb()) return;
    dotPx = ev.clientX; dotPy = ev.clientY; dotPDirty = true; dotHovering = true;
    scheduleDots();
  };
  const onSurfLeave = () => {
    dotHovering = false;
    if (dotPresence > 0 || dotTracking) scheduleDots();
  };

  function unmountAmbient() {
    stopAmbDots(true);
    stopAmbWave();
    if (ambSurf) {
      ambSurf.removeEventListener('pointermove', onSurfMove);
      ambSurf.removeEventListener('pointerleave', onSurfLeave);
      ambSurf.removeAttribute('data-cb-ambient-surface');
      ambSurf = null;
    }
    if (ambHost) { ambHost.remove(); }
  }
  function syncAmbient() {
    if (dead || !isEnabled() || !prefs.ambientFx || isHomeActive()) {
      unmountAmbient();
      return;
    }
    const threadComp = [...doc.querySelectorAll('[data-composer-placement="thread"]')].find(
      (x) => x.clientWidth > 0 && x.clientHeight > 0 && !x.closest('[data-app-shell-active-page="false"],[hidden]')
    );
    const surf = threadComp?.closest?.('[data-app-shell-main-surface]') || null;
    const hasVisibleDot = Boolean(surf && [...surf.querySelectorAll('.messaging-root')].some(
      (m) => m.clientWidth > 0 && m.clientHeight > 0 && !m.closest('[data-app-shell-active-page="false"],[hidden]')
    ));
    if (!surf || hasVisibleDot) {
      unmountAmbient();
      return;
    }
    if (ambSurf !== surf) {
      unmountAmbient();
      ambSurf = surf;
      ambSurf.setAttribute('data-cb-ambient-surface', '1');
      if (!ambHost) {
        ambHost = el(doc, 'div', 'cb-ambient-host');
        ambHost.setAttribute('aria-hidden', 'true');
        ambDots = el(doc, 'canvas', 'cb-ambient-dots-canvas');
        const waveStage = el(doc, 'div', 'cb-ambient-wave-stage');
        const b = mkSvgWave('cb-ambient-wave is-back', buildFluidPath(sampleFluidYs(backYs, wavePhase, 0, false)));
        const f = mkSvgWave('cb-ambient-wave is-front', buildFluidPath(sampleFluidYs(frontYs, wavePhase, 0, true)));
        ambBack = b.path; ambFront = f.path;
        waveStage.append(b.svg, f.svg);
        ambHost.append(ambDots, waveStage);
      }
      ambSurf.insertBefore(ambHost, ambSurf.firstChild);
      ambSurf.addEventListener('pointermove', onSurfMove, { passive: true });
      ambSurf.addEventListener('pointerleave', onSurfLeave, { passive: true });
      ambRect = null;
      dotInit = false;
    }
    const pol = getPolarity();
    const tintWave = html.style.getPropertyValue('--br-wall-wave').trim();
    const waveHex = tintWave || (WAVE_PALETTE[pol] || WAVE_PALETTE.light)[prefs.preset] || '#D97543';
    ambHost.style.setProperty('--ag-br-wave-col', waveHex);
    if (canRunAmb()) {
      if (!dotInit || dotRedraw) scheduleDots();
      syncAmbWave();
    } else {
      stopAmbDots(false);
      stopAmbWave();
    }
  }

  // =========================================================================
  // 2. WEBGL2 MINI AURORA ACTION ORB (from upstream borealis-action-orb.js)
  // =========================================================================
  const RAD = 1 / 1.28, RMAX = 1 / RAD, SETTLE_MS = 420;
  const TARGETS = {
    idle: { ax: 1, sc: 0.94, wb: 0, sp: 0.05, ch: 0.3, inn: 0, rm: 0, sk: 0, ab: 0, sh: 0, dm: 1, strk: 0, pls: 0 },
    voiceIdle: { ax: 1, sc: 0.96, wb: 0, sp: 0.08, ch: 0.32, inn: 0.06, rm: 0.14, sk: 0.1, ab: 0, sh: 0, dm: 1, strk: 0, pls: 0 },
    voiceHover: { ax: 1, sc: 1.03, wb: 0.24, sp: 0.92, ch: 1.15, inn: 0.42, rm: 1.12, sk: 0.38, ab: 0.56, sh: 0.1, dm: 0.25, strk: 0, pls: 0.12 },
    ready: { ax: 1, sc: 1.04, wb: 0.12, sp: 0.62, ch: 1.22, inn: 0.56, rm: 1.42, sk: 0.62, ab: 0.82, sh: 0.08, dm: 0, strk: 0, pls: 0 },
    readyLong: { ax: 1, sc: 1.06, wb: 0.18, sp: 0.88, ch: 1.34, inn: 0.74, rm: 1.72, sk: 0.86, ab: 0.92, sh: 0.12, dm: 0, strk: 0, pls: 0.22 },
    running: { ax: 1, sc: 1, wb: 0.82, sp: 2.15, ch: 1.32, inn: 0.48, rm: 1.24, sk: 0.36, ab: 0.88, sh: 0.26, dm: 0, strk: 0, pls: 1 },
    steer: { ax: 1.38, sc: 1.02, wb: 0.46, sp: 2.35, ch: 1.3, inn: 0.46, rm: 1.22, sk: 0.42, ab: 0.92, sh: 0.34, dm: 0, strk: 1, pls: 0.45 },
    settling: { ax: 1, sc: 0.94, wb: 0, sp: 0.12, ch: 0.42, inn: 0.12, rm: 0.24, sk: 0.28, ab: 0.08, sh: 0, dm: 0.72, strk: 0, pls: 0 },
  };
  const ORB_PAL = { light: ['#246BFD', '#FF3D7F', '#FFBD14', '#00DC9C'], dark: ['#3B8BFF', '#FF5495', '#FFD22E', '#19F0B2'] };
  const DORMANT_WS = { light: ['#DFE3EC', '#CED4E0'], dark: ['#3A3D47', '#4A4E5B'] };
  const DORMANT_HOME = {
    light: { terracotta: ['#ECDAD0', '#DFC7B8'], porcelain: ['#D7E2F4', '#C4D4EE'], lilac_mint: ['#E0D7FA', '#CBE5DC'], deep_night: ['#D4E4F4', '#B9D3EC'] },
    dark: { terracotta: ['#3E312D', '#4E3E38'], porcelain: ['#2A344B', '#374461'], lilac_mint: ['#332C4A', '#42395E'], deep_night: ['#2E3B61', '#3D4F80'] },
  };
  const ORB_VS = '#version 300 es\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}';
  const ORB_FS = '#version 300 es\nprecision highp float;precision highp int;\nuniform vec2 uR,uRc;uniform vec3 uL[4],uDL[2];\nuniform float uP,uD,uS,uAX,uW,uC,uSh,uI,uRm,uSp,uAb,uG,uSq,uRR,uRA,uStrk,uPls,uFlsh;\nout vec4 O;\nconst float TAU=6.2831853,RAD=' + RAD.toFixed(4) + ',RMAX=' + RMAX.toFixed(5) + ';\n' +
    'uint hU(uint x){x^=x>>16;x*=0x85EBCA6Bu;x^=x>>13;x*=0xC2B2AE35u;return x^(x>>16);}\n' +
    'float r2(ivec2 p){return float(hU(uint(p.x+4096)*0x9E3779B9u^uint(p.y+4096))>>8)/16777216.;}\n' +
    'float vn(vec2 p){ivec2 i=ivec2(floor(p));vec2 f=fract(p),u=f*f*(3.-2.*f);return mix(mix(r2(i),r2(i+ivec2(1,0)),u.x),mix(r2(i+ivec2(0,1)),r2(i+ivec2(1,1)),u.x),u.y);}\n' +
    'float fbm(vec2 p){float s=0.,a=.5;for(int k=0;k<3;k++){s+=a*vn(p);p*=2.03;a*=.5;}return s/.875;}\n' +
    'vec2 ff(vec2 p){float a=TAU*vn(p+11.3)+uP,m=.35+.65*vn(p+27.9);return vec2(cos(a),sin(a))*m;}\n' +
    'vec3 lr(float x){float xx=clamp(x,0.,1.)*3.;return mix(mix(mix(uL[0],uL[1],clamp(xx,0.,1.)),uL[2],clamp(xx-1.,0.,1.)),uL[3],clamp(xx-2.,0.,1.));}\n' +
    'vec3 pl(float t){vec3 b=lr(abs(fract(t)-.5)*2.);float a=TAU*(t*2.+.123);b.yz+=.17*uC*length(b.yz)*vec2(sin(a),cos(a*1.37+1.1));float c=length(b.yz);if(c>.34)b.yz*=.34/c;return b;}\n' +
    'vec3 ol(vec3 c){float l=c.x+.3963378*c.y+.2158038*c.z,m=c.x-.1055613*c.y-.0638542*c.z,s=c.x-.0894842*c.y-1.2914855*c.z;return mat3(4.0767417,-1.2684380,-.0041961,-3.3077116,2.6097574,-.7034186,.2309699,-.3413194,1.7076147)*vec3(l*l*l,m*m*m,s*s*s);}\n' +
    'vec3 ls(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));}\n' +
    'void main(){\n' +
    'vec2 uv=(gl_FragCoord.xy*2.-uR)/min(uR.x,uR.y)/RAD,uvC=uv;\n' +
    'float sq=max(uSq,.2);uv.y/=sq;uv.x*=sqrt(sq);\n' +
    'float hs=max(0.,uAX-1.);vec2 q=vec2(uv.x-clamp(uv.x,-hs,hs),uv.y);float rb=length(q),th=atan(q.y,q.x+1e-6);\n' +
    'float pMod=1.-.044*uPls*(.65*sin(uP*2.4)+.35*sin(uP*3.8+1.2));\n' +
    'float r=rb*(1.-uW*.058*(.55*sin(3.*th+uP)+.35*sin(5.*th-2.*uP)+.2*sin(7.*th+3.*uP))*smoothstep(0.,.48,rb))*pMod*uS;\n' +
    'float rl=length(uRc);if(rl>1e-5)r*=1.-rl*pow(max(0.,dot(normalize(q+1e-5),uRc/rl)),2.2)*smoothstep(.15,.85,rb);\n' +
    'vec2 pd=q/max(rb,1.);vec3 n=vec3(pd,sqrt(max(1.-dot(pd,pd),0.)));\n' +
    'vec2 p0=(pd-n.xy*.25)*.58;\n' +
    'if(uStrk>.001)p0=mix(p0,vec2(p0.x*.42-uP*.36,p0.y*2.15),uStrk*.72);\n' +
    'vec2 p1=p0+.62*ff(p0),p2=p1+.42*ff(p1*1.7+5.2);\n' +
    'float t=mix(.5,fbm(p2+3.7),1.95)+uSh,aw0=clamp(1.-uD,0.,1.),rk=aw0*1.48;\n' +
    'float ink=1.-smoothstep(max(0.,rk-.34),max(.24,rk+.26),rb*.92);\n' +
    'float aw=mix(aw0,aw0*ink,smoothstep(.02,.24,uD)*(1.-smoothstep(.64,.98,uD)));\n' +
    'vec3 dc=mix(uDL[0],uDL[1],clamp(.5+.5*sin(t*TAU*.8+pd.x*1.4-pd.y*1.1),0.,1.)),bl=mix(dc,pl(t),aw),bs;\n' +
    'if(uAb>.001){float d=uAb*.05*r*r;bs=vec3(ol(mix(dc,pl(t-d),aw)).r,ol(bl).g,ol(mix(dc,pl(t+d),aw)).b);}else bs=ol(bl);\n' +
    'bs=max(bs,0.);vec3 L=normalize(vec3(-.6,-1.,.65)),H=normalize(L+vec3(0.,0.,1.)),H2=normalize(vec3(.55,.85,.45));\n' +
    'vec2 op=pd+L.xy*.45;float pWave=uPls*(.5+.5*sin(uP*2.4-rb*2.8));\n' +
    'float sBand=uStrk>.001?uStrk*aw*pow(.5+.5*sin(uv.y*8.5+fbm(vec2(uv.x*1.1-uP*.95,uv.y*2.2))*4.8),3.):0.;\n' +
    'vec3 col=mix(bs,vec3(clamp(dot(n,L),0.,1.)),.05*aw)+(uI+pWave*.24)*aw*exp(-dot(op,op)*2.2)*bs+(pow(1.-n.z,7.)*uRm+(pow(max(dot(n,H),0.),26.)+pow(max(dot(n,H2),0.),14.)*.32)*uSp)*aw+sBand*.32*(.65+.35*bs);\n' +
    'if(uFlsh>.001)col+=uFlsh*(.48*exp(-rb*rb*2.1)+.38*pow(1.-n.z,3.))*vec3(.92,.96,1.);\n' +
    'float w=max(.005,1.5*fwidth(r)),bd=1.-smoothstep(1.-w,1.,r),eg=max(abs(uvC.x),abs(uvC.y))/RMAX;\n' +
    'float aB=clamp(bd+uG*aw*exp(-max(r-1.,0.)*20.)*(1.-smoothstep(.45,1.,eg))*(1.-bd),0.,1.);\n' +
    'vec3 oc=clamp(mix(ls(bs),ls(col),bd),0.,1.);\n' +
    'float rr=length(uvC),rp=0.;if(uRA>.0005){float rd=(rr-uRR)/max(.019,.75*fwidth(rr));rp=clamp(exp(-.5*rd*rd)*(1.-smoothstep(.955,.995,eg))*uRA,0.,1.);}\n' +
    'O=vec4(oc*aB*(1.-rp)+vec3(.38,.68,1.)*rp,aB*(1.-rp)+rp);\n}';

  function hexToOklab(hex) {
    const v = parseInt(String(hex || '#888888').slice(1), 16) || 0;
    const ch = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c8) => (c8 / 255 <= 0.04045 ? c8 / 255 / 12.92 : Math.pow((c8 / 255 + 0.055) / 1.055, 2.4)));
    const l = Math.cbrt(0.4122214708 * ch[0] + 0.5363325363 * ch[1] + 0.0514459929 * ch[2]);
    const m = Math.cbrt(0.2119034982 * ch[0] + 0.6806995451 * ch[1] + 0.1073969566 * ch[2]);
    const s = Math.cbrt(0.0883024619 * ch[0] + 0.2817188376 * ch[1] + 0.6299787005 * ch[2]);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  }
  function packHexes(list) {
    const arr = new Float32Array(list.length * 3);
    for (let i = 0; i < list.length; i += 1) {
      const lab = hexToOklab(list[i]);
      arr[i * 3] = lab[0]; arr[i * 3 + 1] = lab[1]; arr[i * 3 + 2] = lab[2];
    }
    return arr;
  }

  let sharedGl = null;
  function getSharedGl() {
    if (sharedGl) return sharedGl;
    try {
      const c = doc.createElement('canvas');
      c.width = c.height = 2;
      const gl = c.getContext?.('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: 'low-power' });
      if (!gl) return null;
      const comp = (type, src) => {
        const sh = gl.createShader(type);
        if (!sh) return null;
        gl.shaderSource(sh, src); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { gl.deleteShader(sh); return null; }
        return sh;
      };
      const vs = comp(gl.VERTEX_SHADER, ORB_VS), fs = comp(gl.FRAGMENT_SHADER, ORB_FS), prog = gl.createProgram();
      if (!vs || !fs || !prog) return null;
      gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      gl.deleteShader(vs); gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl.deleteProgram(prog); return null; }
      gl.useProgram(prog); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      if (typeof gl.createVertexArray === 'function') gl.bindVertexArray(gl.createVertexArray());
      const U = {};
      'uR,uP,uL,uDL,uD,uS,uAX,uW,uC,uSh,uI,uRm,uSp,uAb,uG,uSq,uRc,uRR,uRA,uStrk,uPls,uFlsh'.split(',').forEach((k) => { U[k] = gl.getUniformLocation(prog, k); });
      sharedGl = { c, gl, p: prog, U, lb: { light: packHexes(ORB_PAL.light), dark: packHexes(ORB_PAL.dark) } };
      return sharedGl;
    } catch { return null; }
  }
  function destroySharedGl() {
    if (!sharedGl) return;
    try { sharedGl.gl.deleteProgram?.(sharedGl.p); sharedGl.gl.getExtension?.('WEBGL_lose_context')?.loseContext?.(); } catch {}
    sharedGl = null;
  }

  const GLYPH_SPECS = [
    ['arrow', 16, '0 0 18 18', [['path', { d: 'M9 13.75V4.45', stroke: '#fff', 'stroke-width': 2.15, 'stroke-linecap': 'round' }], ['path', { d: 'M5.15 8.15L9 4.2L12.85 8.15', stroke: '#fff', 'stroke-width': 2.15, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]]],
    ['voice', 16, '0 0 18 18', [['rect', { class: 'ag-br-voice-bar ag-br-vb1', x: 3.35, y: 6.1, width: 2.35, height: 5.8, rx: 1.18, fill: '#fff' }], ['rect', { class: 'ag-br-voice-bar ag-br-vb2', x: 7.82, y: 3.6, width: 2.35, height: 10.8, rx: 1.18, fill: '#fff' }], ['rect', { class: 'ag-br-voice-bar ag-br-vb3', x: 12.3, y: 6.1, width: 2.35, height: 5.8, rx: 1.18, fill: '#fff' }]]],
    ['stop', 16, '0 0 18 18', [['rect', { x: 5, y: 5, width: 8, height: 8, rx: 2.15, fill: '#fff' }]]],
    ['steer', 21, '0 0 22 18', [['path', { d: 'M3.2 6.8H8.4', stroke: '#fff', 'stroke-width': 2.05, 'stroke-linecap': 'round' }], ['path', { d: 'M3.2 11.2H6.9', stroke: '#fff', 'stroke-width': 2.05, 'stroke-linecap': 'round' }], ['path', { d: 'M14.7 13.4V4.75', stroke: '#fff', 'stroke-width': 2.05, 'stroke-linecap': 'round' }], ['path', { d: 'M11.6 7.85L14.7 4.55L17.8 7.85', stroke: '#fff', 'stroke-width': 2.05, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]]],
    ['check', 16, '0 0 18 18', [['path', { d: 'M4.5 9.35L7.6 12.4L13.65 6.05', stroke: '#fff', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]]],
  ];
  function buildOrbGlyphs() {
    const layer = el(doc, 'span', 'ag-br-orb-glyph-layer');
    layer.setAttribute('aria-hidden', 'true');
    layer.append(el(doc, 'span', 'ag-br-orb-scrim'));
    for (const [cls, w, vb, nodes] of GLYPH_SPECS) {
      const g = doc.createElementNS(SVG_NS, 'svg');
      g.setAttribute('class', `ag-br-orb-glyph ag-br-orb-g-${cls}`);
      g.setAttribute('width', String(w)); g.setAttribute('height', '16'); g.setAttribute('viewBox', vb); g.setAttribute('fill', 'none');
      for (const [tag, attrs] of nodes) {
        const nd = doc.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs)) nd.setAttribute(k, String(v));
        g.appendChild(nd);
      }
      layer.append(g);
    }
    return layer;
  }

  const ORB_TR_MS = { wake: 360, press: 400, steer: 380, unsteer: 340, settle: 380 };
  const easeOutCubic = (u) => 1 - (1 - u) ** 3;
  const smoothTail = (u) => { const t = Math.min(1, Math.max(0, (u - 0.84) / 0.16)); return 1 - t * t * (3 - 2 * t); };
  function transKindFor(p, n) {
    if ((p === 'idle' || p === 'voice') && n === 'ready') return 'wake';
    if ((p === 'ready' || p === 'voice') && n === 'running') return 'press';
    if (p === 'running' && n === 'steer') return 'steer';
    if (p === 'steer' && n !== 'steer' && n !== 'settling') return 'unsteer';
    if ((p === 'running' || p === 'steer') && n === 'settling') return 'settle';
    return null;
  }
  function sampleTransient(kind, tMs, clickRipple, isDone) {
    const dur = kind ? ORB_TR_MS[kind] : 0;
    if (!dur || tMs < 0 || tMs >= dur) return { so: 0, ao: 0, sq: 1, rx: 0, ry: 0, rr: 0, ra: 0, on: false, fl: 0 };
    const u = tMs / dur;
    if (kind === 'wake') {
      if (tMs < 90) { const s = Math.sin((tMs / 90) * Math.PI); return { so: -0.09 * s, ao: 0, sq: 1 - 0.08 * s, rx: 0, ry: 0, rr: 0, ra: 0, on: true, fl: 0 }; }
      const u2 = (tMs - 90) / (dur - 90), rM = 0.19 * Math.sin(u2 * Math.PI) * (1 - u2 * 0.25);
      return { so: 0.1 * Math.sin(u2 * Math.PI) * Math.exp(-2.2 * u2), ao: 0, sq: 1, rx: 0.7071 * rM, ry: -0.7071 * rM, rr: 0, ra: 0, on: true, fl: 0 };
    }
    if (kind === 'press') {
      if (tMs < 110) { const s = Math.sin((tMs / 110) * Math.PI); return { so: -0.18 * s, ao: 0, sq: 1 - 0.12 * s, rx: 0, ry: 0, rr: 0, ra: 0, on: true, fl: 0 }; }
      const u2 = (tMs - 110) / (dur - 110), tl = smoothTail(u);
      return { so: 0.13 * Math.sin(u2 * Math.PI * 1.4) * Math.exp(-2.5 * u2) * tl, ao: 0, sq: 1 + 0.1 * Math.sin(u2 * Math.PI * 1.5) * Math.exp(-2.8 * u2) * tl, rx: 0, ry: 0, rr: 1.02 + 0.44 * easeOutCubic(u2), ra: 0.38 * Math.sin(u2 * Math.PI) * (1 - u2 * 0.3), on: true, fl: 0 };
    }
    if (kind === 'steer') {
      const s = Math.sin(u * Math.PI), tl = smoothTail(u), rM = 0.14 * s * Math.exp(-1.5 * u);
      return { so: 0, ao: 0.2 * Math.sin(u * Math.PI * 1.25) * Math.exp(-2.2 * u) * tl, sq: 1 - 0.14 * s * Math.exp(-1.8 * u), rx: -rM, ry: 0, rr: 0, ra: 0, on: true, fl: 0 };
    }
    if (kind === 'unsteer') {
      const s = Math.sin(u * Math.PI), tl = smoothTail(u), rM = 0.1 * s * Math.exp(-1.9 * u);
      return { so: 0, ao: -0.065 * Math.sin(u * Math.PI * 1.25) * Math.exp(-2.4 * u) * tl, sq: 1 + 0.06 * s * Math.exp(-2.0 * u), rx: rM, ry: 0, rr: 0, ra: 0, on: true, fl: 0 };
    }
    const s = Math.sin(u * Math.PI), k = 1 - u * 0.3, showRing = Boolean(clickRipple || isDone);
    const fl = isDone && tMs < 150 ? Math.sin((tMs / 150) * Math.PI) * 0.92 : (isDone ? Math.max(0, (1 - (tMs - 150) / 140)) * 0.24 : 0);
    const so = isDone && tMs < 110 ? 0.085 * Math.sin((tMs / 110) * Math.PI) : -0.095 * s * k;
    return { so, ao: 0, sq: 1, rx: 0, ry: 0, rr: showRing ? 0.92 + 0.48 * easeOutCubic(u) : 0, ra: showRing ? (isDone ? 0.3 : 0.24) * s * k : 0, on: true, fl };
  }

  const STOP_RE = /stop|abort|interrupt|停止|中断|取消生成|cancel (?:response|generation|turn)/i;
  const VOICE_RE = /voice|语音/i;
  const SEND_RE = /send|submit|发送|提交/i;
  const HIDE_ATTR = 'data-cb-orb-native-hidden';
  const REQUEST = '[data-codex-approval-surface]:not([data-codex-approval-surface="false"]),[data-codex-composer-request],[data-composer-request-card],[data-question-for-user]';
  const ACTIVITY = '[data-in-progress-fixed-content],[data-activity-inline],[data-activity-disclosure],[data-activity-row],[data-activity-title]';
  const PHASE_MARKER = REQUEST + ',' + ACTIVITY;
  const HIDDEN = '[data-app-shell-active-page="false"],[data-codex-inactive-chat-pane="true"],[hidden],[aria-hidden="true"],[inert]';
  const LIVE_STATUS = '[data-live-response-surface] [role="status"] [data-activity-title]';
  // The current Codex desktop links the command disclosure to the live
  // status through aria-labelledby. Older commands can stay mounted nearby.
  function hasLiveCommand(scope, shown) {
    for (const title of scope.querySelectorAll(LIVE_STATUS)) {
      if (!shown(title) || title.closest('[data-preview="true"]')) continue;
      const live = title.closest('[data-live-response-surface]');
      for (const button of live.querySelectorAll('[data-activity-disclosure][aria-labelledby]')) {
        if (!button.parentElement?.contains(title) || !shown(button)) continue;
        const ids = button.getAttribute('aria-labelledby').trim().split(/\s+/);
        if (ids.some(id => {
          const label = doc.getElementById(id);
          return label && (label.contains(title) || title.contains(label));
        })) return true;
      }
    }
    return false;
  }
  const TOOL_LABEL = /^(?:正在)?(?:运行命令|执行命令|执行工具|调用工具|调用了? [^ ]+ 工具|搜索文件|编辑文件|读取文件)|^(?:running (?:a )?command|executing|calling (?:a )?tool|using (?:a )?tool|reading file|editing file|searching files)\b/i;
  function workPhase(s) {
    if (s.box.dataset.composerPlacement !== 'thread') return '';
    const scope = s.box.closest('[data-app-shell-active-page="true"],[data-app-shell-main-surface],main') || s.box;
    const shown = node => !node.closest(HIDDEN) && node.getClientRects().length > 0;
    if ([...scope.querySelectorAll(REQUEST)].some(shown)) return 'waiting';
    if (s.nbKind !== 'stop') return '';
    if (hasLiveCommand(scope, shown)) return 'tool';
    // Only examine the host's active status widgets. Never infer approval or
    // tool use from message text, past commands or a different conversation.
    const live = scope.querySelectorAll('[data-in-progress-fixed-content],[data-activity-inline]:not([data-activity-inline="false"]),[data-activity-row][aria-busy="true"],[data-activity-disclosure][aria-busy="true"]');
    for (const row of live) {
      if (!shown(row)) continue;
      if (row.matches('[data-activity-disclosure]') || [...row.querySelectorAll('[data-activity-disclosure]')].some(shown)) return 'tool';
      const label = row.getAttribute('aria-label') || '';
      if (TOOL_LABEL.test(label.slice(0, 64).trim())) return 'tool';
    }
    return 'thinking';
  }
  function updatePhase(s, phase) {
    if (s.phase === phase) return;
    s.phase = phase;
    if (phase) s.sl.dataset.cbPhase = phase;
    else delete s.sl.dataset.cbPhase;
    const hint = { thinking: '正在处理', tool: '正在执行工具', waiting: '等待你的确认' }[phase];
    if (hint) s.btn.setAttribute('aria-description', hint);
    else s.btn.removeAttribute('aria-description');
  }
  const orbSlots = new Map();
  let orbRaf = 0, orbLastDraw = 0, orbDrawCount = 0;

  function getDraftText(box) {
    const ed = box?.querySelector?.('[contenteditable="true"],textarea');
    if (!ed) return '';
    return String(ed.value !== undefined ? ed.value : (ed.textContent || '')).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  }
  function findNativeActionBtn(box) {
    if (!box) return null;
    const btns = [...box.querySelectorAll('button:not([data-cb-orb-btn="1"])')].filter(b => !b.closest(REQUEST));
    const stopBtn = btns.find((b) => b.matches('[data-stop-response]:not([data-stop-response="false"])') || STOP_RE.test(b.getAttribute('aria-label') || b.title || ''));
    if (stopBtn) return { btn: stopBtn, kind: 'stop' };
    const submitBtn = btns.find((b) => b.getAttribute('type') === 'submit' || SEND_RE.test(b.getAttribute('aria-label') || b.title || ''));
    if (submitBtn) return { btn: submitBtn, kind: 'send' };
    const voiceBtn = btns.find((b) => VOICE_RE.test(b.getAttribute('aria-label') || '') && !/听写|dictat/i.test(b.getAttribute('aria-label') || ''));
    if (voiceBtn) return { btn: voiceBtn, kind: 'voice' };
    const primarySlot = btns.find((b) => b.className?.includes?.('size-token-button-composer'));
    if (primarySlot) return { btn: primarySlot, kind: 'send' };
    return null;
  }
  function targetForOrb(s) {
    if (s.st === 'voice') return s.hov ? TARGETS.voiceHover : TARGETS.voiceIdle;
    if (s.st === 'ready' && s.ld) return TARGETS.readyLong;
    return TARGETS[s.st] || TARGETS.idle;
  }

  function createOrbSlot(box) {
    const sl = el(doc, 'div', 'ag-br-orb-slot');
    sl.dataset.orbState = 'idle';
    sl.dataset.hovered = 'false';
    sl.dataset.pressed = 'false';
    const btn = el(doc, 'button', 'ag-br-orb-btn');
    btn.type = 'button';
    btn.dataset.cbOrbBtn = '1';
    btn.setAttribute('aria-label', '发送');
    const cv = el(doc, 'canvas', 'ag-br-orb-canvas');
    const c2 = cv.getContext?.('2d') || null;
    const halo = el(doc, 'span', 'cb-orb-halo');
    halo.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i++) halo.append(el(doc, 'i'));
    btn.append(cv, halo, buildOrbGlyphs());
    sl.append(btn);

    const s = {
      box, sl, btn, cv, c2,
      st: 'idle', sr: 'done', saT: 0, pAt: -9999, ph: 4.3, rAt: nowMs(),
      runStartedAt: 0, nb: null, nbKind: '',
      cur: { ...TARGETS.idle }, isH: box.dataset.composerPlacement === 'home',
      hov: false, prs: false, ld: false, rx: 0, ry: 0, tx: 0, ty: 0,
      tk: null, tAt: -9999, tCr: false, sTm: 0, pKey: '',
    };

    const wake = () => { s.rAt = nowMs(); s.pKey = ''; ensureOrbLoop(); };
    const onEn = () => { s.hov = true; sl.dataset.hovered = 'true'; wake(); };
    const onMv = (ev) => {
      if (s.st === 'idle' || isPaused()) { s.tx = s.ty = 0; return; }
      const r = btn.getBoundingClientRect();
      if (!r.width || !r.height) return;
      s.tx = Math.max(-1, Math.min(1, ((ev.clientX - r.left) / r.width) * 2 - 1)) * 0.16;
      s.ty = Math.max(-1, Math.min(1, ((ev.clientY - r.top) / r.height) * 2 - 1)) * 0.16;
      wake();
    };
    const onLv = () => { s.hov = s.prs = false; s.tx = s.ty = 0; sl.dataset.hovered = 'false'; sl.dataset.pressed = 'false'; wake(); };
    const onDn = () => { if (s.st !== 'idle') { s.prs = true; sl.dataset.pressed = 'true'; wake(); } };
    const onUp = () => { s.prs = false; sl.dataset.pressed = 'false'; wake(); };
    const onCk = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      detectOrbState(s);
      if (s.st === 'idle') {
        box.querySelector('[contenteditable="true"],textarea')?.focus?.();
        triggerCelebrate('empty_shake', sl);
        return;
      }
      const nativeBtn = s.nb;
      if (actionBlocked(nativeBtn)) return;
      s.pAt = nowMs();
      wake();
      playHostAudio?.('tap');
      if (s.st === 'running') {
        if (s.nbKind === 'stop') {
          s.sr = 'abort';
          nativeBtn.click();
          setOrbState(s, 'settling', 'abort');
        }
        return;
      }
      if (s.st === 'ready' || s.st === 'steer') {
        if (s.nbKind === 'send') {
          triggerCelebrate('send', box);
          nativeBtn.click();
        } else if (s.st === 'steer' && s.nbKind === 'stop') {
          const ed = box.querySelector('[contenteditable="true"],textarea');
          ed?.dispatchEvent?.(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        }
        return;
      }
      if (s.st === 'voice' && nativeBtn && !nativeBtn.disabled) {
        nativeBtn.click();
      }
    };

    const evs = [['pointerenter', onEn], ['pointermove', onMv], ['pointerleave', onLv], ['pointerdown', onDn], ['pointerup', onUp], ['click', onCk]];
    for (const [t, fn] of evs) btn.addEventListener(t, fn);
    s.cleanup = () => {
      if (s.sTm) clearTimeout(s.sTm);
      for (const [t, fn] of evs) btn.removeEventListener(t, fn);
      if (s.nb) s.nb.removeAttribute(HIDE_ATTR);
      sl.remove();
    };
    return s;
  }

  function setOrbState(s, nx, rsn) {
    if (rsn) s.sr = rsn;
    const pv = s.st;
    if (pv !== nx) {
      s.pKey = '';
      const now = nowMs();
      const tk = transKindFor(pv, nx);
      s.rAt = now;
      if (tk) { s.tk = tk; s.tAt = now; s.tCr = now - s.pAt < 450; }
      if ((nx === 'running' || nx === 'steer') && pv !== 'running' && pv !== 'steer') s.runStartedAt = now;
      if ((pv === 'ready' || pv === 'voice') && nx === 'running') {
        s.sl.dataset.launchOut = 'true';
        setTimeout(() => { delete s.sl.dataset.launchOut; }, 260);
      }
      s.st = nx;
      if (s.sTm) { clearTimeout(s.sTm); s.sTm = 0; }
      if (nx === 'settling') {
        updatePhase(s, s.sr === 'abort' ? 'stopped' : 'done');
        const runDur = s.runStartedAt ? now - s.runStartedAt : 0;
        s.runStartedAt = 0;
        if (s.sr === 'done' && (pv === 'running' || pv === 'steer')) {
          playHostAudio?.('complete');
          if (runDur >= 2500) triggerCelebrate('complete', s.sl);
        }
        s.saT = now;
        s.sl.dataset.settleReason = s.sr;
        s.sl.dataset.settleAnim = s.sr;
        s.sTm = setTimeout(() => {
          s.sTm = 0;
          if (!dead && s.st === 'settling') { setOrbState(s, 'idle'); detectOrbState(s); }
        }, SETTLE_MS + 20);
      } else {
        if (pv === 'settling' && (s.phase === 'done' || s.phase === 'stopped')) updatePhase(s, '');
        delete s.sl.dataset.settleAnim;
        delete s.sl.dataset.settleReason;
      }
      s.sl.dataset.orbState = nx;
      const titles = { idle: '输入消息后发送', ready: '发送消息 (Enter)', voice: '开启语音聊天', running: '停止生成', steer: '追加引导消息 (Enter)', settling: s.sr === 'abort' ? '已停止' : '已完成' };
      const lbl = titles[nx] || '发送';
      s.btn.title = lbl;
      s.btn.setAttribute('aria-label', lbl);
    }
  }

  function actionBlocked(b) {
    return !b?.isConnected || b.disabled || b.matches(':disabled') || !!b.closest('[aria-disabled="true"],[inert]');
  }

  function detectOrbState(s) {
    const found = findNativeActionBtn(s.box);
    if (s.nb && s.nb !== found?.btn) s.nb.removeAttribute(HIDE_ATTR);
    s.nb = found?.btn || null;
    s.nbKind = found?.kind || '';
    if (s.nb) {
      if (s.nb.getAttribute(HIDE_ATTR) !== '1') s.nb.setAttribute(HIDE_ATTR, '1');
      if (s.sl.parentElement !== s.nb.parentElement && s.nb.parentElement) {
        s.nb.parentElement.appendChild(s.sl);
      }
    }
    const draft = getDraftText(s.box);
    const hasDraft = draft.length > 0;
    const blocked = actionBlocked(s.nb) && (hasDraft || s.nbKind !== 'send');
    if (s.btn.disabled !== blocked) s.btn.disabled = blocked;
    s.ld = draft.length >= 150;
    s.isH = s.box.dataset.composerPlacement === 'home';

    const phase = workPhase(s);
    if (phase || s.st !== 'settling') updatePhase(s, phase);
    if (s.nbKind === 'stop') {
      setOrbState(s, hasDraft ? 'steer' : 'running');
      return;
    }
    if (phase === 'waiting') {
      setOrbState(s, hasDraft ? 'ready' : 'idle');
      return;
    }
    if (s.st === 'running' || s.st === 'steer') {
      setOrbState(s, 'settling', 'done');
      return;
    }
    if (hasDraft) {
      setOrbState(s, 'ready');
      return;
    }
    if (s.nbKind === 'voice') {
      setOrbState(s, 'voice');
      return;
    }
    if (s.st !== 'settling') setOrbState(s, 'idle');
  }

  function isOrbSettled(s, tgt, now) {
    const td = s.tk ? (ORB_TR_MS[s.tk] || 0) : 0;
    return !(td > 0 && now - s.tAt < td) && !(now - s.pAt >= 0 && now - s.pAt < 360)
      && Math.abs(s.cur.dm - tgt.dm) <= 0.008 && Math.abs(s.cur.ax - tgt.ax) <= 0.005
      && Math.abs(s.cur.sc - tgt.sc) <= 0.005 && Math.abs(s.cur.strk - tgt.strk) <= 0.008
      && Math.abs(s.cur.pls - tgt.pls) <= 0.008 && Math.abs(s.rx - s.tx) <= 0.002 && Math.abs(s.ry - s.ty) <= 0.002;
  }
  function orbMode(s, now) {
    const tgt = targetForOrb(s);
    if (s.st === 'running' || s.st === 'steer' || s.st === 'settling') return 2;
    if (!isOrbSettled(s, tgt, now)) return 2;
    if (s.st === 'ready') return (s.hov || s.prs || now - s.rAt < 1100) ? 2 : 0;
    if (s.st === 'voice') return s.hov ? 1 : 0;
    return 0;
  }
  function drawOrbSlot(s, now, dt) {
    if (s.st === 'settling' && now - s.saT >= SETTLE_MS) { setOrbState(s, 'idle'); detectOrbState(s); }
    const red = isPaused();
    const tgt = targetForOrb(s);
    const al = red || dt <= 0 ? 1 : 1 - Math.exp(-dt / 160);
    const dmAl = red || dt <= 0 ? 1 : 1 - Math.exp(-dt / (s.st === 'voice' ? 105 : 160));
    const axAl = red || dt <= 0 ? 1 : 1 - Math.exp(-dt / 115);
    const c = s.cur;
    for (const k in tgt) c[k] += (tgt[k] - c[k]) * (k === 'ax' ? axAl : k === 'dm' ? dmAl : al);
    if (!red) s.ph = (s.ph + (dt / 7200) * TAU * c.sp) % TAU;
    const tr = red ? { so: 0, ao: 0, sq: 1, rx: 0, ry: 0, rr: 0, ra: 0, on: false, fl: 0 } : sampleTransient(s.tk, now - s.tAt, s.tCr, s.sr === 'done');
    const pAge = now - s.pAt;
    const pls = (!red && !tr.on && pAge >= 0 && pAge < 280) ? -0.16 * Math.sin((pAge / 280) * Math.PI) * (1 - (pAge / 280) * 0.35) : 0;
    const br = !red && s.st === 'running' ? 0.032 * Math.sin(now * 0.0052) : (!red && s.st === 'voice' && s.hov ? 0.022 * Math.sin(now * 0.0068) : 0);
    const eSc = Math.max(0.2, c.sc + tr.so + pls + br);
    const eAx = Math.max(0.94, c.ax + tr.ao);
    const eSq = Math.max(0.7, tr.sq);
    const rA = red || dt <= 0 ? 1 : 1 - Math.exp(-dt / 110);
    s.rx += (s.tx - s.rx) * rA; s.ry += (s.ty - s.ry) * rA;
    const wv = s.st === 'steer' ? '1' : '0';
    if (s.sl.dataset.orbWide !== wv) s.sl.dataset.orbWide = wv;

    const pol = getPolarity();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const key = `${s.st}:${pol}:${prefs.preset}:${s.isH ? 1 : 0}:${s.ld ? 1 : 0}:${s.hov ? 1 : 0}:${wv}:${dpr}`;
    const staticNow = red || (orbMode(s, now) === 0 && isOrbSettled(s, tgt, now));
    if (staticNow && s.pKey === key) return;

    const cw = 52, ch = 36;
    const hm = DORMANT_HOME[pol] || DORMANT_HOME.light;
    const dp = s.isH ? (hm[prefs.preset] || hm.terracotta) : (DORMANT_WS[pol] || DORMANT_WS.light);
    const sr = getSharedGl();
    if (!sr || !s.c2) {
      if (s.c2) {
        if (s.cv.width !== cw || s.cv.height !== ch) { s.cv.width = cw; s.cv.height = ch; }
        s.c2.clearRect(0, 0, cw, ch);
        s.c2.fillStyle = c.dm > 0.7 ? dp[0] : '#246BFD';
        s.c2.beginPath(); s.c2.ellipse(cw / 2, ch / 2, 14 * eAx * eSc, 14 * eSc, 0, 0, TAU); s.c2.fill();
        s.pKey = staticNow ? key : ''; orbDrawCount += 1;
      }
      return;
    }
    const w = Math.max(2, Math.round(cw * dpr)), h = Math.max(2, Math.round(ch * dpr)), gl = sr.gl;
    if (sr.c.width < w || sr.c.height < h) { sr.c.width = Math.max(sr.c.width, w); sr.c.height = Math.max(sr.c.height, h); }
    const U = sr.U, u1 = (k, v) => gl.uniform1f(U[k], v);
    gl.useProgram(sr.p); gl.viewport(0, 0, w, h); gl.uniform2f(U.uR, w, h);
    gl.uniform3fv(U.uL, sr.lb[pol]); gl.uniform3fv(U.uDL, packHexes(dp));
    u1('uG', pol === 'dark' ? 0.18 : 0.12); u1('uD', c.dm); u1('uS', 1 / eSc); u1('uP', s.ph);
    u1('uAX', eAx); u1('uW', red ? 0 : c.wb); u1('uC', c.ch); u1('uSh', c.sh);
    u1('uI', c.inn); u1('uRm', c.rm); u1('uSp', c.sk); u1('uAb', c.ab); u1('uSq', eSq);
    u1('uStrk', red ? 0 : c.strk); u1('uPls', red ? 0 : c.pls); u1('uFlsh', red ? 0 : tr.fl);
    gl.uniform2f(U.uRc, red ? 0 : (s.rx + tr.rx), red ? 0 : (s.ry + tr.ry));
    const rip = !red && (tr.ra > 0.001 || (pAge >= 0 && pAge < 360));
    u1('uRR', tr.ra > 0.001 ? tr.rr : (rip ? 1.02 + 0.42 * (pAge / 360) : 0));
    u1('uRA', tr.ra > 0.001 ? tr.ra : (rip ? 0.34 * Math.sin((pAge / 360) * Math.PI) : 0));
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (s.cv.width !== w || s.cv.height !== h) { s.cv.width = w; s.cv.height = h; }
    s.c2.clearRect(0, 0, w, h); s.c2.drawImage(sr.c, 0, sr.c.height - h, w, h, 0, 0, w, h);
    s.pKey = staticNow ? key : '';
    orbDrawCount += 1;
  }

  function orbTick(now) {
    orbRaf = 0;
    if (dead || isPaused() || !prefs.actionOrb || !orbSlots.size) return;
    let maxM = 0;
    for (const s of orbSlots.values()) {
      const m = orbMode(s, now);
      if (m > maxM) maxM = m;
    }
    if (!maxM) return;
    const minStep = Math.max(fpsIntervalMs(maxM >= 2), inactive ? 40 : 0);
    const elapsed = orbLastDraw && now >= orbLastDraw ? now - orbLastDraw : minStep;
    if (elapsed >= minStep) {
      const dt = orbLastDraw && now >= orbLastDraw ? Math.min(100, elapsed) : 16;
      orbLastDraw = now;
      for (const s of orbSlots.values()) drawOrbSlot(s, now, dt);
    }
    if (!orbRaf && !isPaused()) orbRaf = requestAnimationFrame(orbTick);
  }
  function ensureOrbLoop() {
    if (orbRaf || dead || isPaused() || !prefs.actionOrb || !orbSlots.size) return;
    const now = nowMs();
    for (const s of orbSlots.values()) {
      if (orbMode(s, now) > 0) {
        orbLastDraw = 0;
        orbRaf = requestAnimationFrame(orbTick);
        return;
      }
    }
  }
  function syncRunningState() {
    let anyRun = false;
    for (const s of orbSlots.values()) {
      if ((s.st === 'running' || s.st === 'steer') && s.phase !== 'waiting') { anyRun = true; break; }
    }
    if (anyRun !== ambRunning) {
      ambRunning = anyRun;
      syncMotion();
    }
  }
  function clearOrbs() {
    if (orbRaf) { cancelAnimationFrame(orbRaf); orbRaf = 0; }
    for (const s of orbSlots.values()) s.cleanup();
    orbSlots.clear();
    ambRunning = false;
  }
  function syncOrbs() {
    if (dead || !isEnabled() || !prefs.actionOrb) {
      clearOrbs();
      return;
    }
    const boxes = [...doc.querySelectorAll('[data-composer-placement="home"],[data-composer-placement="thread"]')]
      .filter((b) => b.isConnected && !b.closest('[data-app-shell-active-page="false"]') && b.getBoundingClientRect().height > 0);
    const alive = new Set(boxes);
    for (const [b, s] of orbSlots.entries()) {
      if (!alive.has(b) || !b.isConnected) { s.cleanup(); orbSlots.delete(b); }
    }
    for (const b of boxes) {
      const found = findNativeActionBtn(b);
      if (!found?.btn?.parentElement) {
        orbSlots.get(b)?.cleanup();
        orbSlots.delete(b);
        continue;
      }
      let s = orbSlots.get(b);
      if (!s) { s = createOrbSlot(b); orbSlots.set(b, s); }
      detectOrbState(s);
      drawOrbSlot(s, nowMs(), 0);
    }
    syncRunningState();
    ensureOrbLoop();
  }

  // =========================================================================
  // 3. CELEBRATE & MICRO-FEEDBACK FX (from upstream borealis-celebrate-fx.js)
  // =========================================================================
  const CONFETTI_SPECS = [
    [-26, -22, -110, 'var(--br-ac,#c25e28)', 'star'],
    [25, -24, 120, '#5b9bff', 'diamond'],
    [-16, -32, -75, '#52c48a', 'pill'],
    [14, -30, 95, '#75d7ec', 'dot'],
    [-30, -8, -140, '#a98ef5', 'square'],
    [29, -10, 135, 'var(--br-ac,#c25e28)', 'petal'],
  ];
  const COPY_RE = /\bcopy\b|复制/i;
  const LIKE_RE = /thumb.?up|thumbs.?up|\blike\b|\bupvote\b|点赞|好评/i;
  const activeBursts = new Set();
  const seenBubbles = new WeakSet();
  let sendArmedAt = 0;
  let hourTimer = 0;

  function mkConfettiSvg([dx, dy, rot, tone, sh]) {
    const s = doc.createElementNS(SVG_NS, 'svg');
    s.setAttribute('class', 'ag-br-lv-confetti-bit');
    s.setAttribute('viewBox', '0 0 12 12'); s.setAttribute('width', '8'); s.setAttribute('height', '8');
    s.setAttribute('aria-hidden', 'true');
    s.style.setProperty('--dx', `${dx}px`); s.style.setProperty('--dy', `${dy}px`); s.style.setProperty('--rot', `${rot}deg`);
    let n;
    if (sh === 'star') n = doc.createElementNS(SVG_NS, 'path'), n.setAttribute('d', 'M6 .8C6 4.1 7.9 6 11.2 6 7.9 6 6 7.9 6 11.2 6 7.9 4.1 6 .8 6 4.1 6 6 4.1 6 .8Z');
    else if (sh === 'diamond') n = doc.createElementNS(SVG_NS, 'path'), n.setAttribute('d', 'M6 1L10.6 6L6 11L1.4 6Z');
    else if (sh === 'pill') n = doc.createElementNS(SVG_NS, 'rect'), n.setAttribute('x', '1.5'), n.setAttribute('y', '3.5'), n.setAttribute('width', '9'), n.setAttribute('height', '5'), n.setAttribute('rx', '2.5');
    else if (sh === 'square') n = doc.createElementNS(SVG_NS, 'rect'), n.setAttribute('x', '2.2'), n.setAttribute('y', '2.2'), n.setAttribute('width', '7.6'), n.setAttribute('height', '7.6'), n.setAttribute('rx', '2');
    else if (sh === 'petal') n = doc.createElementNS(SVG_NS, 'path'), n.setAttribute('d', 'M6 1.2C8.8 1.2 10.6 3.8 10.6 6 10.6 8.6 8.4 10.8 6 10.8 3.6 10.8 1.4 8.6 1.4 6 1.4 3.8 3.2 1.2 6 1.2Z');
    else n = doc.createElementNS(SVG_NS, 'circle'), n.setAttribute('cx', '6'), n.setAttribute('cy', '6'), n.setAttribute('r', '3.8');
    n.setAttribute('fill', tone);
    s.appendChild(n);
    return s;
  }
  function pulseClass(node, cls, ms) {
    if (!node?.classList) return;
    node.classList.remove(cls);
    requestAnimationFrame(() => { if (!dead && node.isConnected) node.classList.add(cls); });
    setTimeout(() => { try { node.classList.remove(cls); } catch {} }, ms);
  }
  function spawnConfetti(anchor) {
    if (!doc.body) return;
    const r = anchor?.getBoundingClientRect?.();
    const cx = r && r.width ? Math.round(r.left + r.width * 0.5) : Math.round(innerWidth * 0.5);
    const cy = r && r.height ? Math.round(r.top + r.height * 0.5) : Math.round(innerHeight * 0.5);
    const bx = el(doc, 'div', 'ag-br-celebrate-burst');
    bx.setAttribute('aria-hidden', 'true');
    bx.style.left = `${cx}px`; bx.style.top = `${cy}px`;
    for (const sp of CONFETTI_SPECS) bx.appendChild(mkConfettiSvg(sp));
    doc.body.appendChild(bx);
    activeBursts.add(bx);
    setTimeout(() => { activeBursts.delete(bx); bx.remove(); }, 560);
  }
  function triggerCelebrate(kind, target) {
    if (dead || !isEnabled() || !prefs.celebrate || isPaused()) return;
    if (kind === 'complete' || kind === 'like') {
      spawnConfetti(target);
      if (kind === 'like') playHostAudio?.('toy');
    } else if (kind === 'send') {
      sendArmedAt = Date.now();
      const card = target?.querySelector?.('[data-composer-surface-variant]') || target;
      pulseClass(card, 'ag-br-lv-comp-press', 290);
    } else if (kind === 'copy') {
      pulseClass(target, 'ag-br-lv-copy-check', 300);
      playHostAudio?.('tap');
    } else if (kind === 'empty_shake') {
      pulseClass(target, 'ag-br-lv-empty-shake', 310);
    }
  }
  function scheduleHourChime() {
    if (dead || hourTimer) return;
    const now = new Date();
    const waitMs = Math.max(1500, (60 - now.getMinutes()) * 60000 - now.getSeconds() * 1000 - now.getMilliseconds() + 80);
    hourTimer = setTimeout(() => {
      hourTimer = 0;
      if (dead) return;
      if (isEnabled() && prefs.sound && prefs.hourChime && !prefs.paused && !doc.hidden && new Date().getMinutes() === 0) {
        playHostAudio?.('complete');
        onHourChime?.();
      }
      scheduleHourChime();
    }, waitMs);
  }

  // Global lightweight event listeners (all auto-cleaned via AbortController)
  const lAc = new AbortController();
  const lOn = (t, ev, fn, cap = false) => t.addEventListener(ev, fn, { signal: lAc.signal, capture: cap });

  let syncPending = 0;
  function queueSync() {
    if (dead || syncPending) return;
    syncPending = requestAnimationFrame(() => { syncPending = 0; sync(); });
  }

  lOn(doc, 'input', (ev) => {
    if (!isEnabled() || !prefs.actionOrb) return;
    const box = ev.target?.closest?.('[data-composer-placement="home"],[data-composer-placement="thread"]');
    if (!box) return;
    const s = orbSlots.get(box);
    if (s) { detectOrbState(s); syncRunningState(); s.pKey = ''; ensureOrbLoop(); drawOrbSlot(s, nowMs(), 0); }
    else queueSync();
  }, true);

  lOn(doc, 'keydown', (ev) => {
    if (!isEnabled() || ev.isComposing || ev.key !== 'Enter' || ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const box = ev.target?.closest?.('[data-composer-placement="home"],[data-composer-placement="thread"]');
    if (!box) return;
    const txt = getDraftText(box);
    if (!txt) {
      const s = orbSlots.get(box);
      triggerCelebrate('empty_shake', s?.sl || box);
    } else {
      triggerCelebrate('send', box);
    }
  }, true);

  lOn(doc, 'click', (ev) => {
    if (!isEnabled() || !prefs.celebrate) return;
    const btn = ev.target?.closest?.('button');
    if (!btn || btn.dataset.cbOrbBtn === '1') return;
    const lbl = `${btn.getAttribute('aria-label') || ''} ${btn.title || ''} ${btn.textContent || ''}`.slice(0, 60);
    if (LIKE_RE.test(lbl)) triggerCelebrate('like', btn);
    else if (COPY_RE.test(lbl)) triggerCelebrate('copy', btn);
  }, true);

  for (const name of ['pointermove','pointerdown','keydown','input','wheel','touchstart']) {
    doc.addEventListener(name, activity, { capture: true, passive: true, signal: lAc.signal });
  }
  lOn(doc, 'visibilitychange', () => {
    if (doc.hidden) syncMotion();
    else { activity(); sync(); }
  });
  lOn(window, 'blur', () => { ambLocalBlur = true; syncMotion(); });
  lOn(window, 'focus', () => { ambLocalBlur = false; activity(); sync(); });
  if (reducedMotion) lOn(reducedMotion, 'change', () => { activity(); sync(); });
  lOn(window, 'resize', () => { ambRect = null; dotRedraw = true; queueSync(); });

  const syncMarker = '[data-composer-placement],' + PHASE_MARKER;
  const affectsPhase = node => node.nodeType === 1 && (node.matches(syncMarker) ||
    (node.childElementCount && node.querySelector(syncMarker)));
  const mo = new MutationObserver((ms) => {
    if (dead || !isEnabled()) return;
    let shouldSync = false;
    for (const m of ms) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.classList?.contains?.('cb-ambient-host') || node.classList?.contains?.('ag-br-orb-slot') || node.classList?.contains?.('ag-br-celebrate-burst')) continue;
        if (sendArmedAt && Date.now() - sendArmedAt < 1800) {
          const bub = node.matches?.('[data-user-message-bubble]') ? node : node.querySelector?.('[data-user-message-bubble]');
          if (bub && !seenBubbles.has(bub)) {
            seenBubbles.add(bub);
            sendArmedAt = 0;
            if (prefs.celebrate && !isPaused()) pulseClass(bub, 'ag-br-lv-msg-launch', 420);
          }
        }
        if (affectsPhase(node) || (m.target.closest?.('[data-composer-placement]') &&
            (node.matches('button') || node.querySelector('button')))) {
          shouldSync = true;
        }
      }
      if (m.removedNodes?.length && [...m.removedNodes].some(affectsPhase)) shouldSync = true;
      if (m.type === 'childList' && m.target.matches?.('[data-activity-title]')) shouldSync = true;
      if (m.removedNodes?.length && m.target?.closest?.('[data-composer-placement]') &&
          [...m.removedNodes].some(node => node.matches?.('button:not([data-cb-orb-btn])') || node.querySelector?.('button:not([data-cb-orb-btn])'))) shouldSync = true;
      if (m.type === 'attributes' && !m.target.closest?.('.ag-br-orb-slot')) {
        if (m.target.closest?.('[data-composer-placement]') || m.target.matches(PHASE_MARKER + ',[data-activity-text-slot]') ||
            /^(data-(?:codex-approval-surface|codex-composer-request|composer-request-card|activity-inline|activity-disclosure|in-progress-fixed-content|question-for-user))$/.test(m.attributeName)) shouldSync = true;
      }
    }
    if (shouldSync) queueSync();
  });
  mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: [
    'aria-label','aria-labelledby','title','disabled','aria-disabled','data-stop-response','type','aria-busy','hidden','aria-hidden','data-preview',
    'data-codex-approval-surface','data-codex-composer-request','data-composer-request-card','data-activity-inline',
    'data-activity-disclosure','data-in-progress-fixed-content','data-question-for-user',
  ] });

  scheduleHourChime();

  function sync() {
    if (dead) return;
    if (!isEnabled() || !prefs.idlePause) {
      clearTimeout(idleTimer); idleTimer = 0; inactive = false;
    } else if (!idleTimer && !inactive) activity();
    if (!isEnabled()) {
      html.removeAttribute('data-cb-host-paused');
      if (styleEl.isConnected) styleEl.remove();
      unmountAmbient();
      clearOrbs();
      return;
    }
    if (!styleEl.isConnected) doc.head.append(styleEl);
    for (const b of doc.querySelectorAll('[data-user-message-bubble]')) seenBubbles.add(b);
    dotRedraw = true;
    syncAmbient();
    syncOrbs();
    syncMotion();
  }

  return {
    sync,
    triggerCelebrate,
    info: () => ({
      ambientMounted: Boolean(ambHost?.isConnected),
      ambientDots: dotField?.n || 0,
      ambientRunning: ambRunning,
      motionPaused: Boolean(isPaused()),
      inactive,
      orbCount: orbSlots.size,
      orbStates: [...orbSlots.values()].map((s) => ({ placement: s.isH ? 'home' : 'thread', state: s.st, phase: s.phase || '' })),
      orbDraws: orbDrawCount,
      orbGlError: sharedGl?.gl ? sharedGl.gl.getError() : 0,
    }),
    dispose() {
      if (dead) return;
      dead = true;
      lAc.abort();
      mo.disconnect();
      if (syncPending) cancelAnimationFrame(syncPending);
      if (hourTimer) clearTimeout(hourTimer);
      clearTimeout(idleTimer);
      unmountAmbient();
      clearOrbs();
      destroySharedGl();
      for (const b of activeBursts) b.remove();
      activeBursts.clear();
      styleEl.remove();
      html.removeAttribute('data-cb-host-paused');
    },
  };
}
