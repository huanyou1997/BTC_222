/* =====================================================================
   stabilizer.js — 信号稳定器 (滞回状态机 + 计划钉住 + 交易生命周期)
   · 开仓严阈值(引擎), 维持宽阈值(退出带 |score|≥12);
   · 计划钉住: 入场/止损/止盈锁定, 不随 tick 重推导;
   · 观望抖动/数据源掉线 → 宽限维持; 反向需连续确认; 硬性失效即时放行;
   · 预备试探→确认 单向升级阀; RR 显著改善才换计划;
   · 【交易生命周期】钉住即开仓(模拟), TP1 触及→半仓落袋+止损移保本,
     结束(止损/TP2/保本/衰减/反转/升级换仓)产出 closed 事件供历史记录;
   · 【按级别持久化】计划以 币-级别-风险 为键 → 切级别互不覆盖不丢失。
   stabilize(fresh, prev, ctx) → { state, signal, closed }
   ===================================================================== */

const EXIT_BAND = 12;
const GRACE_SEEDS = 2;
const GRACE_DEGRADED = 5;

/* --- 模拟交易记账 --- */
const mkTrade = (sig, now, ctx) =>
  sig && sig.dirType !== "flat"
    ? {
        id: now, openedAt: now, tf: ctx.tf, risk: ctx.risk,
        dir: sig.dirType, tier: sig.tier || "确认", label: sig.label || "",
        entry: +((((sig.entryLow || 0) + (sig.entryHigh || 0)) / 2) || sig.entryLow || 0).toFixed(2),
        sl: sig.sl, tp1: sig.tp1, tp2: sig.tp2,
        rr1: sig.rr1 || 0, rr2: sig.rr2 || 0, riskPct: sig.riskPct || 0,
        tp1Hit: false,
      }
    : null;

const endTrade = (trade, price, now, reason) => {
  if (!trade || !(trade.entry > 0)) return null;
  const isL = trade.dir === "long";
  const unit = Math.abs(trade.entry - trade.sl) || 1;
  const exitR = +(((isL ? price - trade.entry : trade.entry - price)) / unit).toFixed(2);
  const pnlR = +((trade.tp1Hit ? 0.5 * trade.rr1 + 0.5 * exitR : exitR)).toFixed(2);
  return { ...trade, closedAt: now, closePrice: price, closeReason: reason, exitR, pnlR, pnlPct: +(pnlR * (trade.riskPct || 0)).toFixed(2) };
};

export function stabilize(fresh, prev, ctx) {
  const raw = fresh.signal;
  const now = ctx.now || Date.now();
  const total = raw.confluence ? raw.confluence.total : 0;

  /* --- 六维条件变化追踪 (seed 轮更新, 翻转后 30 分钟标注) --- */
  let condMeta = prev && prev.condMeta ? prev.condMeta : {};
  if (ctx.kind === "seed" && raw.conditions) {
    const nm = {};
    for (const c of raw.conditions) {
      const pm = condMeta[c.id];
      nm[c.id] = !pm ? { ok: c.ok, changedAt: 0 } : pm.ok !== c.ok ? { ok: c.ok, changedAt: now } : pm;
    }
    condMeta = nm;
  }
  const condChanges = {};
  for (const id of Object.keys(condMeta)) {
    const m = condMeta[id];
    condChanges[id] = m.changedAt && now - m.changedAt < 30 * 60 * 1000 ? (m.ok ? "变强" : "变弱") : "不变";
  }
  const out = (signal, patch, state, closed = null) => ({
    state: { ...state, condMeta },
    signal: { ...signal, conditions: raw.conditions || signal.conditions || null, watchDir: raw.watchDir || signal.watchDir || null, condChanges, ...patch },
    closed,
  });

  /* --- 无历史 / 级别·风险切换 → 重置采纳 (键控存储下正常不触发切换分支) --- */
  if (!prev || prev.tf !== ctx.tf || prev.risk !== ctx.risk) {
    const pinnedAt = raw.dirType !== "flat" ? now : null;
    const state = { tf: ctx.tf, risk: ctx.risk, signal: raw, pinnedAt, confTotal: total, flatSeeds: 0, pendingFlip: null, trade: mkTrade(raw, now, ctx) };
    return out(raw, { pinnedAt, held: false, holdReason: "", pendingFlip: null }, state);
  }

  const pin = prev.signal;

  /* --- 之前无方向 --- */
  if (!pin || pin.dirType === "flat") {
    if (raw.dirType !== "flat") {
      const state = { ...prev, signal: raw, pinnedAt: now, confTotal: total, flatSeeds: 0, pendingFlip: null, trade: mkTrade(raw, now, ctx) };
      return out(raw, { pinnedAt: now, held: false, holdReason: "", pendingFlip: null }, state);
    }
    const state = { ...prev, signal: raw, pinnedAt: null, flatSeeds: 0, pendingFlip: null, confTotal: total || prev.confTotal, trade: null };
    return out(raw, { pinnedAt: null, held: false, holdReason: "", pendingFlip: null }, state);
  }

  /* ===== 已有钉住计划 ===== */
  const price = fresh.price;
  const isLong = pin.dirType === "long";
  let trade = prev.trade || mkTrade(pin, prev.pinnedAt || now, ctx);   // 旧版状态兜底

  /* --- TP1 触及: 半仓落袋 + 止损移保本 --- */
  if (trade && !trade.tp1Hit && trade.tp1 && (isLong ? price >= trade.tp1 : price <= trade.tp1)) trade = { ...trade, tp1Hit: true };
  const effSl = trade && trade.tp1Hit ? (isLong ? Math.max(pin.sl, trade.entry) : Math.min(pin.sl, trade.entry)) : pin.sl;

  /* --- 硬性失效 (任何 tick 即时) --- */
  const slHit = isLong ? price <= effSl : price >= effSl;
  const tpDone = isLong ? price >= pin.tp2 : price <= pin.tp2;
  if (slHit || tpDone) {
    const reason = tpDone ? "目标达成 · TP2 完成" : trade && trade.tp1Hit ? "保本离场 (TP1 后回落)" : "止损触发";
    const closed = endTrade(trade, price, now, reason);
    const pinnedAt = raw.dirType !== "flat" ? now : null;
    const state = { ...prev, signal: raw, pinnedAt, confTotal: total, flatSeeds: 0, pendingFlip: null, trade: mkTrade(raw, now, ctx) };
    return out(raw, { pinnedAt, held: false, holdReason: reason, pendingFlip: null }, state, closed);
  }

  /* --- 同向: 保持钉住; RR 显著改善或 预备→确认 升级换计划 --- */
  if (raw.dirType === pin.dirType) {
    let signal = pin, pinnedAt = prev.pinnedAt, closed = null, nt = trade;
    const rrUp = (raw.rr1 || 0) >= (pin.rr1 || 0) + 0.4;
    const tierUp = raw.tier === "确认" && pin.tier !== "确认";
    if (rrUp || tierUp) {
      signal = raw; pinnedAt = now;
      if (trade && trade.tp1Hit) {                                     // 已半仓落袋 → 先结算旧仓再换新计划
        closed = endTrade(trade, price, now, "计划升级 · 前段结算");
        nt = mkTrade(raw, now, ctx);
      } else if (trade) {
        const fr = mkTrade(raw, now, ctx);
        nt = { ...trade, tier: raw.tier || trade.tier, label: raw.label || trade.label, entry: fr.entry, sl: raw.sl, tp1: raw.tp1, tp2: raw.tp2, rr1: raw.rr1 || 0, rr2: raw.rr2 || 0, riskPct: raw.riskPct || trade.riskPct };
      } else nt = mkTrade(raw, now, ctx);
    }
    const state = { ...prev, signal, pinnedAt, flatSeeds: 0, pendingFlip: null, confTotal: total || prev.confTotal, trade: nt };
    return out(signal, { confluence: raw.confluence || signal.confluence, pinnedAt, held: false, holdReason: "", pendingFlip: null }, state, closed);
  }

  /* --- 反向: 需连续 seed 确认 (信心≥4 只需1轮) --- */
  if (raw.dirType !== "flat") {
    const need = raw.confidence >= 4 ? 1 : 2;
    const prevHave = prev.pendingFlip && prev.pendingFlip.dir === raw.dirType ? prev.pendingFlip.have : 0;
    const have = prevHave + (ctx.kind === "seed" ? 1 : 0);
    if (have >= need) {
      const closed = endTrade(trade, price, now, "反向信号切换");
      const state = { ...prev, signal: raw, pinnedAt: now, confTotal: total, flatSeeds: 0, pendingFlip: null, trade: mkTrade(raw, now, ctx) };
      return out(raw, { pinnedAt: now, held: false, holdReason: "", pendingFlip: null }, state, closed);
    }
    const pf = { dir: raw.dirType, have, need };
    const state = { ...prev, flatSeeds: 0, pendingFlip: pf, trade };
    return out(pin, { confluence: raw.confluence || pin.confluence, pinnedAt: prev.pinnedAt, held: true, holdReason: "反向信号确认中", pendingFlip: pf }, state);
  }

  /* --- 当前观望: 滞回维持 --- */
  const sameSign = isLong ? fresh.score >= EXIT_BAND : fresh.score <= -EXIT_BAND;
  const degraded = total > 0 && total < prev.confTotal;
  let flatSeeds = prev.flatSeeds || 0;
  if (ctx.kind === "seed") flatSeeds = sameSign ? 0 : flatSeeds + 1;
  const grace = degraded ? GRACE_DEGRADED : GRACE_SEEDS;
  if (sameSign || flatSeeds < grace) {
    const reason = sameSign ? "信号维持·动能未破退出带" : degraded ? "信号维持·数据源抖动" : "信号维持·观察窗口内";
    const state = { ...prev, flatSeeds, pendingFlip: null, trade };
    return out(pin, { confluence: raw.confluence || pin.confluence, pinnedAt: prev.pinnedAt, held: true, holdReason: reason, pendingFlip: null }, state);
  }

  /* --- 释放 --- */
  const closed = endTrade(trade, price, now, "信号衰减离场");
  const state = { ...prev, signal: raw, pinnedAt: null, flatSeeds: 0, pendingFlip: null, confTotal: total || prev.confTotal, trade: null };
  return out(raw, { pinnedAt: null, held: false, holdReason: "信号释放·动能持续衰减", pendingFlip: null }, state, closed);
}

/* --- 本地持久化: 按 币-级别-风险 键控 → 切级别互不覆盖、切回即恢复 --- */
const KEY = (coin, tf, risk) => `signal-plan-${coin || "BTCUSDT"}-${tf || "?"}-${risk || "?"}-v3`;
export function savePlan(state, coin, tf, risk) {
  try {
    const k = KEY(coin, tf, risk);
    if (!state || !state.signal || state.signal.dirType === "flat") { localStorage.removeItem(k); return; }
    localStorage.setItem(k, JSON.stringify({ ...state, savedAt: Date.now() }));
  } catch { /* 隐私模式等场景静默 */ }
}
export function restorePlan(coin, tf, risk, maxAgeMs = 8 * 3600e3) {
  try {
    const s = JSON.parse(localStorage.getItem(KEY(coin, tf, risk)) || "null");
    if (!s || s.tf !== tf || s.risk !== risk) return null;
    if (!s.savedAt || Date.now() - s.savedAt > maxAgeMs) return null;
    if (!s.signal || s.signal.dirType === "flat") return null;
    return { tf: s.tf, risk: s.risk, signal: s.signal, pinnedAt: s.pinnedAt || s.savedAt, confTotal: s.confTotal || 0, flatSeeds: 0, pendingFlip: null, trade: s.trade || null, condMeta: s.condMeta || {} };
  } catch { return null; }
}
