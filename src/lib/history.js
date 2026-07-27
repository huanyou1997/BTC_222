/* ============================================================
   history.js — 模拟交易历史 (localStorage) + 复盘统计
   记账口径: 以初始 1R = |入场-止损| 为单位;
   TP1 触及 = 半仓在 TP1 落袋(0.5×rr1), 剩余半仓按离场价折 R。
   ============================================================ */
const HKEY = (coin) => `trade-history-${coin || "BTCUSDT"}-v1`;

export function loadHistory(coin) {
  try { const a = JSON.parse(localStorage.getItem(HKEY(coin)) || "[]"); return Array.isArray(a) ? a : []; }
  catch { return []; }
}
export function appendTrade(t, coin) {
  try {
    const a = loadHistory(coin);
    a.unshift(t);
    if (a.length > 200) a.length = 200;
    localStorage.setItem(HKEY(coin), JSON.stringify(a));
    return a;
  } catch { return loadHistory(coin); }
}
export function clearHistory(coin) { try { localStorage.removeItem(HKEY(coin)); } catch { /* noop */ } }

export function summarize(list) {
  const n = (list || []).length;
  if (!n) return { n: 0, wins: 0, losses: 0, flats: 0, winRate: 0, sumR: 0, sumPct: 0, profitFactor: 0, avgWinR: 0, avgLossR: 0, best: 0, worst: 0 };
  let wins = 0, losses = 0, flats = 0, sumR = 0, sumPct = 0, gw = 0, gl = 0, best = -1e9, worst = 1e9;
  for (const t of list) {
    const r = t.pnlR || 0;
    sumR += r; sumPct += t.pnlPct || 0;
    if (r > 0.05) { wins++; gw += r; } else if (r < -0.05) { losses++; gl += -r; } else flats++;
    if (r > best) best = r; if (r < worst) worst = r;
  }
  return {
    n, wins, losses, flats,
    winRate: +(100 * wins / Math.max(1, wins + losses)).toFixed(1),
    sumR: +sumR.toFixed(2), sumPct: +sumPct.toFixed(2),
    profitFactor: gl > 0 ? +(gw / gl).toFixed(2) : gw > 0 ? Infinity : 0,
    avgWinR: wins ? +(gw / wins).toFixed(2) : 0,
    avgLossR: losses ? +(gl / losses).toFixed(2) : 0,
    best: +best.toFixed(2), worst: +worst.toFixed(2),
  };
}
