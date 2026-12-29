// SPDX-License-Identifier: GPL-3.0-only
// Session-only sampling of quota percentages. No storage or additional polling.
const MIN = 60000;
const WINDOW = 30 * MIN;
const GAP = 10 * MIN;

export class QuotaPace {
  #tracks = new Map();
  #plan = null;

  clear() {
    this.#tracks.clear();
    this.#plan = null;
  }

  sample(limits, now = Date.now()) {
    const estimates = new Map();
    const at = limits?.fetchedAt;
    if (!Number.isFinite(at) || at <= 0 || at > now || now - at > 3 * MIN ||
        limits.stale || !limits.windows?.length) {
      this.clear();
      return estimates;
    }
    if (limits.plan !== this.#plan) this.clear();
    this.#plan = limits.plan;
    const active = new Set();
    for (const { minutes, left, reset } of limits.windows) {
      if (!Number.isFinite(minutes) || minutes <= 0 || !Number.isFinite(left) || left <= 0 || left > 100 ||
          !Number.isFinite(reset) || reset <= now) continue;
      // Do not mix indistinguishable windows from different buckets.
      if (active.has(minutes) || limits.windows.filter(w => w.minutes === minutes).length !== 1) continue;
      active.add(minutes);
      let track = this.#tracks.get(minutes);
      const prev = track?.points.at(-1);
      if (!prev || track.reset !== reset || at < prev.at || at - prev.at > GAP || left > prev.left) {
        track = { reset, points: [] };
        this.#tracks.set(minutes, track);
      }
      const points = track.points;
      while (points.length && at - points[0].at > WINDOW) points.shift();
      // Coalesce bursts from pushed updates and repeated manual refreshes.
      if (points.length && at - points.at(-1).start < 30000) {
        Object.assign(points.at(-1), { at, left });
      } else {
        points.push({ start: at, at, left });
      }
      const first = points[0];
      const span = at - first.at;
      const spent = first.left - left;
      if (points.length < 3 || span < 5 * MIN || spent < 1) continue;
      let firstDrop = null, lastDrop = null;
      for (let i = 1; i < points.length; i++) {
        if (points[i].left < points[i - 1].left) {
          firstDrop ??= points[i].at;
          lastDrop = points[i].at;
        }
      }
      if (lastDrop - firstDrop < MIN || at - lastDrop >= GAP) continue;
      const remaining = span * left / spent;
      // Avoid projecting a short session across a whole week.
      if (Math.min(remaining, reset - at) > 1440 * MIN) continue;
      estimates.set(minutes, {
        sampledMinutes: Math.round(span / MIN),
        untilReset: remaining >= reset - at,
        remainingMinutes: Math.max(1, Math.ceil(remaining / MIN)),
      });
    }
    for (const key of this.#tracks.keys()) if (!active.has(key)) this.#tracks.delete(key);
    return estimates;
  }
}
