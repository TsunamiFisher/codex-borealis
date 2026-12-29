// SPDX-License-Identifier: GPL-3.0-only
// Read-only, zero-dependency Wallpaper Engine scene.pkg / TEXV0005 background extractor.
// Extracts native HD background textures (embedded JPEG/PNG/WebP/MP4 or LZ4+RGBA/DXT1/3/5)
// into a bounded local cache so scene wallpapers with tiny 192px preview.gif render razor-sharp.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';

const MAX_PKG_BYTES = 1024 * 1024 * 1024; // 1 GB cap
const MAX_HEADER_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 8192;
const MAX_JSON_ENTRY = 4 * 1024 * 1024;
const MAX_DIRECT_IMG = 32 * 1024 * 1024;
const MAX_DIRECT_MP4 = 160 * 1024 * 1024;
const MAX_DECOMP_BYTES = 64 * 1024 * 1024;
const MAX_DECODE_PIXELS = 4200000; // ~2560x1600 / 2048x2048 crisp 2K decoding cap
const MAX_CACHE_FILES = 48;
const MAX_CACHE_BYTES = 256 * 1024 * 1024;
const CACHE_FILE_RE = /^cb-we-[a-f0-9]{24}\.(?:jpg|png|webp|mp4)$/;

// Pure-JS LZ4 block decompressor with strict bounds validation.
export function decompressLz4Block(src, expectedSize) {
  if (!Buffer.isBuffer(src) || expectedSize < 1 || expectedSize > MAX_DECOMP_BYTES) return null;
  const dst = Buffer.allocUnsafe(expectedSize);
  let sp = 0;
  let dp = 0;
  const sLen = src.length;
  while (sp < sLen) {
    const token = src[sp++];
    let litLen = token >>> 4;
    if (litLen === 15) {
      let b;
      do {
        if (sp >= sLen) return null;
        b = src[sp++];
        litLen += b;
        if (litLen > expectedSize) return null;
      } while (b === 255);
    }
    if (sp + litLen > sLen || dp + litLen > expectedSize) return null;
    if (litLen > 0) {
      src.copy(dst, dp, sp, sp + litLen);
      sp += litLen;
      dp += litLen;
    }
    if (sp >= sLen) break;
    if (sp + 2 > sLen) return null;
    const offset = src[sp] | (src[sp + 1] << 8);
    sp += 2;
    if (offset === 0 || offset > dp) return null;
    let matchLen = (token & 0x0f) + 4;
    if ((token & 0x0f) === 15) {
      let b;
      do {
        if (sp >= sLen) return null;
        b = src[sp++];
        matchLen += b;
        if (dp + matchLen > expectedSize) return null;
      } while (b === 255);
    }
    if (dp + matchLen > expectedSize) return null;
    let ref = dp - offset;
    for (let i = 0; i < matchLen; i++) {
      dst[dp++] = dst[ref++];
    }
  }
  return dp === expectedSize ? dst : null;
}

function rgb565ToRgb(c, out, off) {
  const r = (c >>> 11) & 31;
  const g = (c >>> 5) & 63;
  const b = c & 31;
  out[off] = (r << 3) | (r >>> 2);
  out[off + 1] = (g << 2) | (g >>> 4);
  out[off + 2] = (b << 3) | (b >>> 2);
}

// Decode DXT1 / DXT3 / DXT5 / RGBA8888 directly into a cropped 24-bit RGB buffer (composited on dark bg).
export function decodeTexToRgb(raw, fmt, texW, texH, cropW, cropH) {
  if (!Buffer.isBuffer(raw) || texW < 1 || texH < 1 || cropW < 1 || cropH < 1) return null;
  if (cropW > texW || cropH > texH || cropW > 4096 || cropH > 4096) return null;
  const rgb = Buffer.allocUnsafe(cropW * cropH * 3);
  const bgR = 16, bgG = 18, bgB = 24;

  const putPixel = (x, y, r, g, b, a) => {
    if (x >= cropW || y >= cropH) return;
    const o = (y * cropW + x) * 3;
    if (a >= 255) {
      rgb[o] = r; rgb[o + 1] = g; rgb[o + 2] = b;
    } else if (a <= 0) {
      rgb[o] = bgR; rgb[o + 1] = bgG; rgb[o + 2] = bgB;
    } else {
      const inv = 255 - a;
      rgb[o] = (r * a + bgR * inv + 127) / 255 | 0;
      rgb[o + 1] = (g * a + bgG * inv + 127) / 255 | 0;
      rgb[o + 2] = (b * a + bgB * inv + 127) / 255 | 0;
    }
  };

  if (fmt === 0) {
    // RGBA8888
    if (raw.length < texW * texH * 4) return null;
    for (let y = 0; y < cropH; y++) {
      let sp = y * texW * 4;
      let dp = y * cropW * 3;
      for (let x = 0; x < cropW; x++) {
        const r = raw[sp], g = raw[sp + 1], b = raw[sp + 2], a = raw[sp + 3];
        sp += 4;
        if (a >= 255) {
          rgb[dp++] = r; rgb[dp++] = g; rgb[dp++] = b;
        } else {
          const inv = 255 - a;
          rgb[dp++] = (r * a + bgR * inv + 127) / 255 | 0;
          rgb[dp++] = (g * a + bgG * inv + 127) / 255 | 0;
          rgb[dp++] = (b * a + bgB * inv + 127) / 255 | 0;
        }
      }
    }
    return rgb;
  }

  if (fmt !== 4 && fmt !== 6 && fmt !== 7) return null;
  const bw = Math.max(1, (texW + 3) >>> 2);
  const bh = Math.max(1, (texH + 3) >>> 2);
  const blockSize = fmt === 7 ? 8 : 16;
  if (raw.length < bw * bh * blockSize) return null;

  const palette = new Uint8Array(12);
  const alphas = new Uint8Array(8);
  const cropBlocksY = Math.min(bh, (cropH + 3) >>> 2);
  const cropBlocksX = Math.min(bw, (cropW + 3) >>> 2);

  for (let by = 0; by < cropBlocksY; by++) {
    for (let bx = 0; bx < cropBlocksX; bx++) {
      const off = (by * bw + bx) * blockSize;
      const colorOff = fmt === 7 ? off : off + 8;

      const c0 = raw.readUInt16LE(colorOff);
      const c1 = raw.readUInt16LE(colorOff + 2);
      const idxBits = raw.readUInt32LE(colorOff + 4);
      rgb565ToRgb(c0, palette, 0);
      rgb565ToRgb(c1, palette, 3);

      const dxt1Alpha = fmt === 7 && c0 <= c1;
      if (!dxt1Alpha) {
        palette[6] = ((2 * palette[0] + palette[3] + 1) / 3) | 0;
        palette[7] = ((2 * palette[1] + palette[4] + 1) / 3) | 0;
        palette[8] = ((2 * palette[2] + palette[5] + 1) / 3) | 0;
        palette[9] = ((palette[0] + 2 * palette[3] + 1) / 3) | 0;
        palette[10] = ((palette[1] + 2 * palette[4] + 1) / 3) | 0;
        palette[11] = ((palette[2] + 2 * palette[5] + 1) / 3) | 0;
      } else {
        palette[6] = (palette[0] + palette[3]) >>> 1;
        palette[7] = (palette[1] + palette[4]) >>> 1;
        palette[8] = (palette[2] + palette[5]) >>> 1;
        palette[9] = 0; palette[10] = 0; palette[11] = 0;
      }

      let aBitsLo = 0, aBitsHi = 0;
      if (fmt === 4) {
        const a0 = raw[off], a1 = raw[off + 1];
        alphas[0] = a0; alphas[1] = a1;
        if (a0 > a1) {
          for (let k = 1; k <= 6; k++) alphas[k + 1] = (((7 - k) * a0 + k * a1 + 3) / 7) | 0;
        } else {
          for (let k = 1; k <= 4; k++) alphas[k + 1] = (((5 - k) * a0 + k * a1 + 2) / 5) | 0;
          alphas[6] = 0; alphas[7] = 255;
        }
        // 48-bit little-endian alpha indices across bytes off+2..off+7 (split into two 24-bit halves)
        aBitsLo = raw[off + 2] | (raw[off + 3] << 8) | (raw[off + 4] << 16);
        aBitsHi = raw[off + 5] | (raw[off + 6] << 8) | (raw[off + 7] << 16);
      }

      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= cropH) break;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= cropW) break;
          const pIdx = py * 4 + px;
          const ci = (idxBits >>> (pIdx * 2)) & 3;
          let a = 255;
          if (dxt1Alpha && ci === 3) {
            a = 0;
          } else if (fmt === 4) {
            const ai = pIdx < 8 ? ((aBitsLo >>> (pIdx * 3)) & 7) : ((aBitsHi >>> ((pIdx - 8) * 3)) & 7);
            a = alphas[ai];
          } else if (fmt === 6) {
            const byteVal = raw[off + (pIdx >>> 1)];
            const nib = (pIdx & 1) ? (byteVal >>> 4) : (byteVal & 0x0f);
            a = nib | (nib << 4);
          }
          const po = ci * 3;
          putPixel(x, y, palette[po], palette[po + 1], palette[po + 2], a);
        }
      }
    }
  }
  return rgb;
}

// Fast zero-dependency RGB24 PNG encoder using Node's built-in zlib.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  typeBuf.copy(out, 4);
  data.copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

export function encodeRgbPng(rgb, width, height) {
  const rowBytes = width * 3;
  const filtered = Buffer.allocUnsafe((rowBytes + 1) * height);
  // Use PNG Sub filter (type 1) for much better compression on natural artwork while staying fast.
  for (let y = 0; y < height; y++) {
    const srcOff = y * rowBytes;
    const dstOff = y * (rowBytes + 1);
    filtered[dstOff] = 1;
    filtered[dstOff + 1] = rgb[srcOff];
    filtered[dstOff + 2] = rgb[srcOff + 1];
    filtered[dstOff + 3] = rgb[srcOff + 2];
    for (let i = 3; i < rowBytes; i++) {
      filtered[dstOff + 1 + i] = (rgb[srcOff + i] - rgb[srcOff + i - 3]) & 0xff;
    }
  }
  const idat = zlib.deflateSync(filtered, { level: 3 });
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB24
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sniffDirectMedia(buf) {
  if (!buf || buf.length < 12) return null;
  const head = buf.subarray(0, 12).toString('hex');
  if (head.startsWith('ffd8ff')) return { kind: 'image', mime: 'image/jpeg', ext: '.jpg' };
  if (head.startsWith('89504e470d0a1a0a')) return { kind: 'image', mime: 'image/png', ext: '.png' };
  if (/^52494646.{8}57454250/.test(head)) return { kind: 'image', mime: 'image/webp', ext: '.webp' };
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return { kind: 'video', mime: 'video/mp4', ext: '.mp4' };
  return null;
}

function readPkgIndex(fd, fileSize) {
  const probeSize = Math.min(fileSize, 65536);
  let head = Buffer.alloc(probeSize);
  const firstRead = fs.readSync(fd, head, 0, probeSize, 0);
  if (firstRead < 16) return null;
  let loaded = firstRead;
  const vLen = head.readInt32LE(0);
  if (vLen < 4 || vLen > 32 || 4 + vLen + 4 > loaded) return null;
  const ver = head.subarray(4, 4 + vLen).toString('ascii');
  if (!/^PKGV\d{4}$/.test(ver)) return null;
  const count = head.readInt32LE(4 + vLen);
  if (count < 1 || count > MAX_ENTRIES) return null;

  const ensureBytes = (needed) => {
    if (needed <= loaded) return true;
    const nextSize = Math.min(fileSize, Math.min(MAX_HEADER_BYTES, Math.max(needed, head.length * 2)));
    if (nextSize < needed) return false;
    const grown = Buffer.alloc(nextSize);
    head.copy(grown, 0, 0, loaded);
    const got = fs.readSync(fd, grown, loaded, nextSize - loaded, loaded);
    loaded += got;
    head = grown;
    return loaded >= needed;
  };

  let pos = 4 + vLen + 4;
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (!ensureBytes(pos + 4)) return null;
    const nLen = head.readInt32LE(pos);
    pos += 4;
    if (nLen < 1 || nLen > 512 || !ensureBytes(pos + nLen + 8)) return null;
    const name = head.subarray(pos, pos + nLen).toString('utf8');
    pos += nLen;
    const offset = head.readUInt32LE(pos); pos += 4;
    const length = head.readUInt32LE(pos); pos += 4;
    entries.set(name.toLowerCase(), { name, offset, length });
  }
  const dataStart = pos;
  for (const e of entries.values()) {
    if (dataStart + e.offset + e.length > fileSize) return null;
  }
  return { dataStart, entries };
}

function readPkgEntry(fd, dataStart, entry, limit) {
  if (!entry || entry.length < 1 || entry.length > limit) return null;
  const buf = Buffer.allocUnsafe(entry.length);
  const n = fs.readSync(fd, buf, 0, entry.length, dataStart + entry.offset);
  return n === entry.length ? buf : null;
}

function pickBackgroundTex(fd, dataStart, entries) {
  const sj = entries.get('scene.json');
  if (sj && sj.length <= MAX_JSON_ENTRY) {
    try {
      const raw = readPkgEntry(fd, dataStart, sj, MAX_JSON_ENTRY);
      const scene = raw && JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''));
      const objs = Array.isArray(scene?.objects) ? scene.objects : [];
      const ortho = scene?.general?.orthogonalprojection;
      const projW = Number(ortho?.width) || 1920;
      const projH = Number(ortho?.height) || 1080;
      const candidates = [];
      const modelCache = new Map();
      const matCache = new Map();
      const limit = Math.min(objs.length, 256);
      for (let i = 0; i < limit; i++) {
        const obj = objs[i];
        if (!obj || obj.visible === false || typeof obj.image !== 'string') continue;
        const mKey = obj.image.toLowerCase();
        const mEntry = entries.get(mKey);
        if (!mEntry || mEntry.length > 512 * 1024) continue;
        try {
          let mdl = modelCache.get(mKey);
          if (mdl === undefined) {
            const mRaw = readPkgEntry(fd, dataStart, mEntry, 512 * 1024);
            mdl = mRaw ? JSON.parse(mRaw.toString('utf8').replace(/^\uFEFF/, '')) : null;
            modelCache.set(mKey, mdl);
          }
          if (typeof mdl?.material !== 'string') continue;
          const matKey = mdl.material.toLowerCase();
          const matEntry = entries.get(matKey);
          if (!matEntry || matEntry.length > 512 * 1024) continue;
          let mat = matCache.get(matKey);
          if (mat === undefined) {
            const matRaw = readPkgEntry(fd, dataStart, matEntry, 512 * 1024);
            mat = matRaw ? JSON.parse(matRaw.toString('utf8').replace(/^\uFEFF/, '')) : null;
            matCache.set(matKey, mat);
          }
          const texName = mat?.passes?.[0]?.textures?.[0];
          if (typeof texName !== 'string' || !texName) continue;
          const keyA = ('materials/' + texName + '.tex').toLowerCase();
          const keyB = (texName.endsWith('.tex') ? texName : texName + '.tex').toLowerCase();
          const texEntry = entries.get(keyA) || entries.get(keyB);
          if (!texEntry) continue;
          const sz = typeof obj.size === 'string' ? obj.size.split(/\s+/).map(Number) : [0, 0];
          const w = Number.isFinite(sz[0]) ? sz[0] : 0;
          const h = Number.isFinite(sz[1]) ? sz[1] : 0;
          const area = w * h;
          const isFull = w >= projW * 0.65 && h >= projH * 0.65;
          const isMask = /(?:mask|alpha|noise|overlay|vignette|particle|rain|snow|cloud|fog|light|glow|cursor|clock)/i.test(texName);
          candidates.push({ entry: texEntry, area, isFull, isMask });
        } catch {}
      }
      const chosen = candidates.find(c => c.isFull && !c.isMask)
        || candidates.filter(c => !c.isMask).sort((a, b) => b.area - a.area || b.entry.length - a.entry.length)[0]
        || candidates[0];
      if (chosen) return chosen.entry;
    } catch {}
  }

  // Fallback: largest non-mask .tex entry in the package.
  const allTex = [...entries.values()].filter(e => e.name.toLowerCase().endsWith('.tex'));
  const clean = allTex.filter(e => !/(?:mask|alpha|noise|particle|effect)/i.test(e.name));
  const pool = clean.length ? clean : allTex;
  pool.sort((a, b) => b.length - a.length);
  return pool[0] || null;
}

export function extractTexPayload(texBuf, { preferVideo = true } = {}) {
  if (!Buffer.isBuffer(texBuf) || texBuf.length < 76) return null;
  if (texBuf.subarray(0, 8).toString('ascii') !== 'TEXV0005') return null;
  if (texBuf.subarray(9, 17).toString('ascii') !== 'TEXI0001') return null;

  const fmt = texBuf.readInt32LE(18);
  const texW = texBuf.readInt32LE(26);
  const texH = texBuf.readInt32LE(30);
  const imgW = texBuf.readInt32LE(34);
  const imgH = texBuf.readInt32LE(38);
  const bMagic = texBuf.subarray(46, 54).toString('ascii');
  if (!/^TEXB000[1-4]$/.test(bMagic)) return null;

  let p = 55;
  if (p + 4 > texBuf.length) return null;
  const imgCount = texBuf.readInt32LE(p); p += 4;
  if (imgCount < 1 || imgCount > 64) return null;

  let freeFmt = -1;
  let isVid = 0;
  if (bMagic === 'TEXB0003' || bMagic === 'TEXB0004') {
    if (p + 4 > texBuf.length) return null;
    freeFmt = texBuf.readInt32LE(p); p += 4;
  }
  if (bMagic === 'TEXB0004') {
    if (p + 4 > texBuf.length) return null;
    isVid = texBuf.readInt32LE(p); p += 4;
    if (freeFmt === 35 && isVid === 1) {
      // TEXB0004 mp4 container format stores format 35 directly as mip0
    }
  }
  if (p + 4 > texBuf.length) return null;
  const mipCount = texBuf.readInt32LE(p); p += 4;
  if (mipCount < 1 || mipCount > 32) return null;

  const mips = [];
  for (let i = 0; i < mipCount; i++) {
    if (p + 8 > texBuf.length) break;
    const mw = texBuf.readInt32LE(p); p += 4;
    const mh = texBuf.readInt32LE(p); p += 4;
    let lz4 = 0;
    let decompLen = 0;
    if (bMagic !== 'TEXB0001') {
      if (p + 8 > texBuf.length) break;
      lz4 = texBuf.readInt32LE(p); p += 4;
      decompLen = texBuf.readInt32LE(p); p += 4;
    }
    if (p + 4 > texBuf.length) break;
    const byteLen = texBuf.readUInt32LE(p); p += 4;
    if (byteLen < 1 || p + byteLen > texBuf.length) break;
    mips.push({ mw, mh, lz4, decompLen, offset: p, byteLen });
    p += byteLen;
  }
  if (!mips.length) return null;

  // 1. Check mip 0 for directly embedded JPEG / PNG / WebP / MP4.
  const m0 = mips[0];
  if (m0.lz4 === 0) {
    const slice = texBuf.subarray(m0.offset, m0.offset + m0.byteLen);
    const direct = sniffDirectMedia(slice);
    if (direct) {
      if (direct.kind === 'video') {
        if (!preferVideo || slice.length > MAX_DIRECT_MP4) return null;
        return { kind: 'video', mime: direct.mime, ext: direct.ext, data: Buffer.from(slice) };
      }
      if (slice.length <= MAX_DIRECT_IMG) {
        return { kind: 'image', mime: direct.mime, ext: direct.ext, data: Buffer.from(slice) };
      }
    }
  }

  // 2. Decode GPU texture (RGBA8888 / DXT1 / DXT3 / DXT5), picking the highest crisp mip within decode cap.
  if (![0, 4, 6, 7].includes(fmt) || texW < 1 || texH < 1) return null;
  const effImgW = imgW > 0 && imgW <= texW ? imgW : texW;
  const effImgH = imgH > 0 && imgH <= texH ? imgH : texH;

  const withCrop = mips
    .filter(m => m.mw > 0 && m.mh > 0)
    .map(m => ({
      ...m,
      cropW: Math.max(1, Math.min(m.mw, Math.round((effImgW * m.mw) / texW))),
      cropH: Math.max(1, Math.min(m.mh, Math.round((effImgH * m.mh) / texH))),
    }));
  if (!withCrop.length) return null;

  const chosen = withCrop.find(m => m.cropW <= 4096 && m.cropH <= 4096 && m.cropW * m.cropH <= MAX_DECODE_PIXELS);
  if (!chosen) return null;

  const rawSlice = texBuf.subarray(chosen.offset, chosen.offset + chosen.byteLen);
  const pixelBytes = chosen.lz4 === 1
    ? decompressLz4Block(rawSlice, chosen.decompLen)
    : rawSlice;
  if (!pixelBytes) return null;

  // Some textures store JPEG/PNG inside an LZ4-compressed mip.
  const sniffed = sniffDirectMedia(pixelBytes);
  if (sniffed && sniffed.kind === 'image' && pixelBytes.length <= MAX_DIRECT_IMG) {
    return { kind: 'image', mime: sniffed.mime, ext: sniffed.ext, data: pixelBytes };
  }

  const rgb = decodeTexToRgb(pixelBytes, fmt, chosen.mw, chosen.mh, chosen.cropW, chosen.cropH);
  if (!rgb) return null;
  const png = encodeRgbPng(rgb, chosen.cropW, chosen.cropH);
  return { kind: 'image', mime: 'image/png', ext: '.png', data: png };
}

function safeCacheDir(cacheDir) {
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const st = fs.lstatSync(cacheDir, { throwIfNoEntry: false });
    if (!st?.isDirectory()) return null;
    const real = fs.realpathSync.native(cacheDir);
    const norm = s => (process.platform === 'win32' ? s.toLowerCase() : s);
    if (norm(real) !== norm(path.resolve(cacheDir))) return null;
    return real;
  } catch {
    return null;
  }
}

function pruneCacheDir(realCacheDir, keepName = '') {
  try {
    const entries = fs.readdirSync(realCacheDir, { withFileTypes: true })
      .filter(e => e.isFile() && CACHE_FILE_RE.test(e.name))
      .map(e => {
        const full = path.join(realCacheDir, e.name);
        try {
          const st = fs.lstatSync(full);
          if (!st.isFile() || st.nlink !== 1) return null;
          return { name: e.name, full, size: st.size, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    let totalBytes = entries.reduce((sum, x) => sum + x.size, 0);
    for (let i = entries.length - 1; i >= 0 && (entries.length > MAX_CACHE_FILES || totalBytes > MAX_CACHE_BYTES); i--) {
      const oldest = entries[i];
      if (!oldest || oldest.name === keepName) continue;
      totalBytes -= oldest.size;
      entries.splice(i, 1);
      try { fs.unlinkSync(oldest.full); } catch {}
    }
  } catch {}
}

export function extractScenePkgBackground(pkgPath, cacheDir, { preferVideo = true, rootDir = null } = {}) {
  try {
    const st = fs.lstatSync(pkgPath, { throwIfNoEntry: false });
    if (!st?.isFile() || st.nlink !== 1 || st.size < 32 || st.size > MAX_PKG_BYTES) return null;
    const realPkg = fs.realpathSync.native(pkgPath);
    const norm = s => (process.platform === 'win32' ? s.toLowerCase() : s);
    if (norm(realPkg) !== norm(path.resolve(pkgPath))) return null;
    if (rootDir) {
      const realRoot = fs.realpathSync.native(rootDir);
      const prefix = norm(realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep);
      if (!norm(realPkg).startsWith(prefix)) return null;
    }
    const realCache = safeCacheDir(cacheDir);
    if (!realCache) return null;

    const key = 'cb-we-' + createHash('sha256')
      .update(`${realPkg.toLowerCase()}:${st.size}:${Math.round(st.mtimeMs)}:${preferVideo ? 'v' : 'i'}`)
      .digest('hex')
      .slice(0, 24);

    // Return cached extraction immediately if already present.
    for (const [ext, kind, mime] of [
      ['.mp4', 'video', 'video/mp4'],
      ['.jpg', 'image', 'image/jpeg'],
      ['.png', 'image', 'image/png'],
      ['.webp', 'image', 'image/webp'],
    ]) {
      if (kind === 'video' && !preferVideo) continue;
      const hit = path.join(realCache, key + ext);
      const hst = fs.lstatSync(hit, { throwIfNoEntry: false });
      if (hst?.isFile() && hst.nlink === 1 && hst.size > 16) {
        const realHit = fs.realpathSync.native(hit);
        if (norm(realHit) === norm(path.resolve(hit))) {
          try { const now = new Date(); fs.utimesSync(realHit, now, now); } catch {}
          return { path: realHit, kind, mime };
        }
      }
    }

    const fd = fs.openSync(realPkg, 'r');
    let extracted = null;
    try {
      const fst = fs.fstatSync(fd);
      if (!fst.isFile() || fst.nlink !== 1 || fst.size !== st.size || fst.size < 32 || fst.size > MAX_PKG_BYTES) return null;
      const idx = readPkgIndex(fd, fst.size);
      if (!idx) return null;
      const texEntry = pickBackgroundTex(fd, idx.dataStart, idx.entries);
      if (!texEntry) return null;
      const texBuf = readPkgEntry(fd, idx.dataStart, texEntry, MAX_DIRECT_MP4 + 4096);
      if (!texBuf) return null;
      extracted = extractTexPayload(texBuf, { preferVideo });
    } finally {
      try { fs.closeSync(fd); } catch {}
    }

    if (!extracted?.data?.length) return null;
    const fileName = key + extracted.ext;
    const target = path.join(realCache, fileName);
    const tmp = path.join(realCache, `.${fileName}.${process.pid}.${Date.now()}.tmp`);
    try {
      fs.writeFileSync(tmp, extracted.data, { flag: 'wx' });
      fs.renameSync(tmp, target);
    } catch {
      try { fs.unlinkSync(tmp); } catch {}
      return null;
    }
    pruneCacheDir(realCache, fileName);
    return { path: fs.realpathSync.native(target), kind: extracted.kind, mime: extracted.mime };
  } catch {
    return null;
  }
}
