// GPL-3.0-only. Kept self-contained so the UI bundle and Node tests use the same function.
export function buildUsageWindow(stats, period, nowMs = Date.now()) {
  const slots = ['晨间', '午后', '傍晚', '夜间'];
  const today = new Date(nowMs);
  today.setHours(12, 0, 0, 0);
  const weekday = (today.getDay() + 6) % 7;
  // 26 calendar columns: 25 completed Monday–Sunday weeks and the current week.
  const count = period === '26w' ? 176 + weekday : period === '7d' ? 7 : 30;
  const pad = n => String(n).padStart(2, '0');
  const clean = n => Number.isFinite(n) && n >= 0 ? n : 0;
  const byDate = new Map((stats.daily || []).map(b => [b.date, clean(b.tokens)]));
  const days = [];
  let winTok = 0, winSes = 0, activeDays = 0, peak = null, maxSlotSes = 0;
  for (let ago = count - 1; ago >= 0; ago--) {
    const dt = new Date(today);
    dt.setDate(today.getDate() - ago);
    const iso = dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate());
    const label = (dt.getMonth() + 1) + '月' + dt.getDate() + '日';
    const tokens = byDate.get(iso) || 0;
    const sessions = clean(stats.sessionsByDate?.[iso]);
    const counts = slots.map((_, i) => clean(stats.slotsByDate?.[iso]?.[i]));
    const day = { iso, label, tokens, sessions, counts };
    days.push(day);
    winTok += tokens;
    winSes += sessions;
    if (tokens || sessions) activeDays++;
    if (tokens && (!peak || tokens >= peak.tokens)) peak = day;
    maxSlotSes = Math.max(maxSlotSes, ...counts);
  }
  const [cols, rows, waveStepMs] = period === '7d' ? [7, 4, 22] : period === '26w' ? [26, 7, 7] : [10, 3, 14];
  const cells = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const index = period === '7d' ? col : period === '26w' ? col * 7 + row : row * cols + col;
      const day = days[index];
      const slot = period === '7d' ? row : -1;
      const suffix = slot >= 0 ? slots[row] : period === '26w' ? '周' + '一二三四五六日'[row] : '';
      const lbl = day ? day.label + (suffix ? ' · ' + suffix : '') : '未来日期';
      cells.push({ col, row, day, lbl, slot });
    }
  }
  return { cells, cols, rows, waveStepMs, slots, winTok, winSes, activeDays, peak, maxSlotSes,
    hasDaily: byDate.size > 0 || stats.tokens === 0 };
}

export function statsCaption(stats, quota, time) {
  const source = quota ? stats?.quotaSync : stats?.usageSync;
  const at = source ? source.at : stats?.at;
  if (!at) return '等待同步';
  return ((source ? source.stale : stats.stale) ? '缓存 · ' : '更新 · ') + time(at);
}
