// SPDX-License-Identifier: GPL-3.0-only
// Pure RGBA analysis. The host also inlines this function into the isolated UI.
export function sampleWallpaperColors(rgba) {
  if (!rgba?.length || rgba.length % 4) return null;
  const count = rgba.length / 4;
  const bins = Array.from({ length: 36 }, () => ({ weight: 0, x: 0, y: 0, color: 0, pixels: 0 }));
  let total = 0, light = 0, visible = 0;
  // Find nearly solid mattes without allocating a histogram for every RGB triplet.
  const bucket = i => rgba[i + 3] < 32 ? -1 :
    ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
  let candidate = -1, votes = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], a = rgba[i + 3];
    const key = bucket(i);
    if (!votes) candidate = key;
    votes += key === candidate ? 1 : -1;
    if (a < 128) continue;
    visible++;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const delta = max - min, l = (max + min) / 510;
    light += l;
    // Absolute channel spread retains muted skies and warm highlights. HSL
    // saturation alone overweights nearly black pixels and compression noise.
    if (delta < 6 || l < 0.035 || l > 0.97) continue;
    const hue = (max === r ? (g - b) / delta + (g < b ? 6 : 0)
      : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4) * 60;
    const bin = bins[Math.floor(hue / 10) % 36];
    const chroma = delta / 255;
    const weight = Math.sqrt(chroma) * (1 - 1.35 * Math.abs(l - 0.5)) * (a / 255);
    bin.weight += weight;
    bin.x += Math.cos(hue * Math.PI / 180) * weight;
    bin.y += Math.sin(hue * Math.PI / 180) * weight;
    bin.color += weight * chroma;
    bin.pixels++;
    total += weight;
  }
  let matches = 0;
  if (votes >= count * 0.8) {
    for (let i = 0; i < rgba.length; i += 4) {
      if (bucket(i) === candidate) matches++;
    }
  }
  const metrics = { avgL: light / Math.max(1, visible), flat: matches >= count * 0.9 || visible < count * 0.35 };
  const peaks = [];
  const score = bins.map((b, i) => b.weight + 0.5 * (bins[(i + 35) % 36].weight + bins[(i + 1) % 36].weight));
  for (let i = 0; i < bins.length; i++) {
    if (!score[i] || score[i] < score[(i + 35) % 36] || score[i] < score[(i + 1) % 36]) continue;
    let x = 0, y = 0, color = 0, weight = 0, pixels = 0;
    for (let k = -1; k <= 1; k++) {
      const bin = bins[(i + k + 36) % 36];
      x += bin.x; y += bin.y; color += bin.color;
      weight += bin.weight; pixels += bin.pixels;
    }
    // A small, distinct area can supply an accent. Isolated noise cannot.
    if (pixels < count * 0.006 || weight < Math.max(total * 0.016, count * 0.001)) continue;
    const h = (Math.round(Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
    const chroma = Math.min(1, 0.24 + 2.15 * color / weight);
    peaks.push({ h, chroma, score: score[i] });
  }
  peaks.sort((a, b) => b.score - a.score);
  if (!peaks.length) return { ...metrics, h: 0, chroma: 0, h2: 0, chroma2: 0 };
  const { h, chroma } = peaks[0];
  const second = peaks.find(p => Math.abs(p.h - h) >= 36 && Math.abs(p.h - h) <= 324);
  // Keep monochrome artwork tonal instead of inventing a neighboring hue.
  return { ...metrics, h, chroma, h2: second?.h ?? h, chroma2: second?.chroma ?? chroma * 0.62 };
}

export function buildMonetPalette(seed, pol) {
  if (!seed || !Number.isFinite(seed.h) || !Number.isFinite(seed.chroma)) return null;
  const H1 = ((Math.round(seed.h) % 360) + 360) % 360;
  const rawC1 = Math.min(1, Math.max(0, Number(seed.chroma)));
  const c1 = rawC1 > 0.02 ? Math.min(1, Math.max(0.38, rawC1 * 1.15)) : 0;
  const H2 = Number.isFinite(seed.h2) ? ((Math.round(seed.h2) % 360) + 360) % 360 : H1;
  const rawC2 = Number.isFinite(seed.chroma2) ? Math.min(1, Math.max(0, Number(seed.chroma2))) : rawC1 * 0.88;
  const c2 = rawC2 > 0.02 ? Math.min(1, Math.max(0.32, rawC2 * 1.10)) : c1 * 0.85;
  const pct = (n) => Math.round(n * 10) / 10 + '%';
  const hslLuminance = (hueDeg, satPct, lightPct) => {
    const s = satPct / 100, l = lightPct / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hueDeg / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (hueDeg < 60) { r = c; g = x; }
    else if (hueDeg < 120) { r = x; g = c; }
    else if (hueDeg < 180) { g = c; b = x; }
    else if (hueDeg < 240) { g = x; b = c; }
    else if (hueDeg < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * lin(r + m) + 0.7152 * lin(g + m) + 0.0722 * lin(b + m);
  };
  // Calculate the accent against the same stops used by the sidebar and chat.
  const dark = pol === 'dark';
  const stops = dark ? {
    bg: [H1, c1 * 50, 11.8], side: [H1, c1 * 56, 8.8], card: [H1, c1 * 36, 16.5],
    gradA: [H1, c1 * 62, 18], gradB: [H1, c1 * 48, 11.8], gradC: [H2, c2 * 58, 16],
    sideA: [H1, c1 * 64, 16.2], sideB: [H2, c2 * 54, 10.2],
  } : {
    bg: [H1, c1 * 50, 90.2], side: [H1, c1 * 56, 83.8], card: [H1, c1 * 26, 98.2],
    gradA: [H1, c1 * 62, 84.5], gradB: [H1, c1 * 46, 91.2], gradC: [H2, c2 * 56, 85.8],
    sideA: [H1, c1 * 66, 80.2], sideB: [H2, c2 * 54, 86.5],
  };
  const palette = {};
  let limit = dark ? 0 : 1;
  for (const [name, [h, s, l]] of Object.entries(stops)) {
    palette[name] = `hsl(${h} ${pct(s)} ${pct(l)})`;
    const lum = hslLuminance(h, s, l);
    limit = dark ? Math.max(limit, lum) : Math.min(limit, lum);
  }
  const acSat = c1 * (dark ? 76 : 68);
  let accentL = dark ? 70 : 40;
  while (accentL > 12 && accentL < 95) {
    const luminance = hslLuminance(H1, acSat, accentL);
    const ratio = (luminance + 0.05) / (limit + 0.05);
    if ((dark ? ratio : 1 / ratio) >= 4.75) break;
    accentL += dark ? 1.5 : -1.5;
  }
  palette.accent = `hsl(${H1} ${pct(acSat)} ${pct(accentL)})`;
  if (dark) {
    return {
      ...palette,
      soft: `hsl(${H1} ${pct(c1 * 54)} 24%)`,
      code: `hsl(${H1} ${pct(c1 * 34)} 13%)`,
      ink: `hsl(${H1} ${pct(c1 * 24)} 95%)`,
      muted: `hsl(${H1} ${pct(c1 * 22)} 74%)`,
      hi: `hsl(${H1} ${pct(c1 * 32)} 9%)`,
      wave: `hsl(${H1} ${pct(c1 * 80)} 66%)`,
      glow1: `hsla(${H1}, ${pct(c1 * 84)}, 44%, 0.34)`,
      glow2: `hsla(${H2}, ${pct(c2 * 80)}, 40%, 0.30)`,
      bubble: `linear-gradient(135deg, hsl(${H1} ${pct(c1 * 58)} 27%), hsl(${H2} ${pct(c2 * 52)} 22.5%))`,
      rim: `hsla(${H1}, ${pct(c1 * 75)}, 68%, 0.24)`,
    };
  }
  const waveL = Math.max(36, accentL + 9);
  return {
    ...palette,
    soft: `hsl(${H1} ${pct(c1 * 66)} 80.5%)`,
    code: `hsl(${H1} ${pct(c1 * 34)} 88.2%)`,
    ink: `hsl(${H1} ${pct(c1 * 30)} 14%)`,
    muted: `hsl(${H1} ${pct(c1 * 22)} 38%)`,
    hi: '#ffffff',
    wave: `hsl(${H1} ${pct(c1 * 74)} ${pct(waveL)})`,
    glow1: `hsla(${H1}, ${pct(c1 * 78)}, 72%, 0.44)`,
    glow2: `hsla(${H2}, ${pct(c2 * 74)}, 74%, 0.40)`,
    bubble: `linear-gradient(135deg, hsl(${H1} ${pct(c1 * 70)} 80%), hsl(${H2} ${pct(c2 * 62)} 84%))`,
    rim: `hsla(${H1}, ${pct(c1 * 64)}, 48%, 0.24)`,
  };
}
