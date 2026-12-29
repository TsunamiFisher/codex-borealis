// SPDX-License-Identifier: GPL-3.0-only
// Optional local previews. Public builds ship without these files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pictureMime, videoMime } from './wallpaper.mjs';

const pack = fileURLToPath(new URL('../featured-walls/', import.meta.url));
const catalog = [
  { id: 'dawn', title: '海风晨光', tag: '光影 · 高清', still: 'dawn.webp' },
  { id: 'sunset', title: '暮海流金', tag: '光影 · 4K', still: 'sunset.webp' },
];

// Validate again immediately before passing the selected file to the UI.
function asset(root, name) {
  if (!name) return null;
  const file = path.resolve(root, name);
  const movie = name.endsWith('.mp4');
  const limit = movie ? 16000000 : name.endsWith('-thumb.webp') ? 100000 : 4000000;
  const normalize = value => process.platform === 'win32' ? value.toLowerCase() : value;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 16 || stat.size > limit ||
        normalize(fs.realpathSync.native(file)) !== normalize(file)) return null;
    const head = Buffer.alloc(16);
    const fd = fs.openSync(file, 'r');
    try { if (fs.readSync(fd, head, 0, head.length, 0) !== head.length) return null; }
    finally { fs.closeSync(fd); }
    return (movie ? videoMime(head,file)==='video/mp4' : pictureMime(head)==='webp') ? file : null;
  } catch { return null; }
}

export function featuredCatalog(root = pack) {
  const items = [];
  for (const entry of catalog) {
    const thumb = asset(root, entry.id + '-thumb.webp');
    if (!thumb || !asset(root,entry.still)) continue;
    try {
      items.push({
        id: entry.id, title: entry.title, tag: entry.tag || '', video: Boolean(asset(root,entry.movie)),
        thumb: 'data:image/webp;base64,' + fs.readFileSync(thumb).toString('base64'),
      });
    } catch {}
  }
  return items;
}

export function featuredFiles(id, motion, root = pack) {
  const entry = catalog.find(x => x.id === id);
  if (!entry) return null;
  const still = asset(root,entry.still);
  const video = motion && asset(root,entry.movie);
  if (!still) return null;
  return video ? [video, still] : [still];
}
