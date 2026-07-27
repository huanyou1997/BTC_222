/* ============================================================
   理论视角 — 道氏 · 波浪 · 威科夫 · 缠论 (辅助判断, 不进评分)
   全部为各理论的可计算简化实现: 确定性、可单测、结论带"疑似"
   ============================================================ */

const last = (a, n = 1) => a[a.length - n];

/* ---------- 道氏理论: 高低点序列 + 量能确认 ---------- */
export function analyzeDow(waves) {
  const done = (waves || []).filter((w) => w.done);
  const highs = done.filter((w) => w.dir === 1).map((w) => w.p1);
  const lows = done.filter((w) => w.dir === -1).map((w) => w.p1);
  if (highs.length < 2 || lows.length < 2) return { trend: "样本不足", vol: "—", note: "波段样本不足, 无法判定高低点序列", bias: 0 };
  const hh = last(highs) > last(highs, 2), hl = last(lows) > last(lows, 2);
  const lh = last(highs) < last(highs, 2), ll = last(lows) < last(lows, 2);
  let trend = "无明确趋势", bias = 0;
  if (hh && hl) { trend = "上升趋势"; bias = 2; }
  else if (lh && ll) { trend = "下降趋势"; bias = -2; }
  else if (hh || hl) { trend = "疑似转多(结构混合)"; bias = 1; }
  else if (lh || ll) { trend = "疑似转空(结构混合)"; bias = -1; }
  /* 量能确认: 趋势方向波均量 vs 逆势波均量 (各取最近2波) */
  let vol = "量能中性";
  if (bias !== 0) {
    const dir = bias > 0 ? 1 : -1;
    const withT = done.filter((w) => w.dir === dir).slice(-2).map((w) => w.vol);
    const agT = done.filter((w) => w.dir === -dir).slice(-2).map((w) => w.vol);
    if (withT.length && agT.length) {
      const r = withT.reduce((a, b) => a + b, 0) / withT.length / Math.max(1e-9, agT.reduce((a, b) => a + b, 0) / agT.length);
      if (r >= 1.15) vol = "量能确认(顺势放量)";
      else if (r <= 0.85) { vol = "量价不配合(顺势缩量, 警惕)"; bias = bias > 0 ? 1 : -1; }
    }
  }
  const seq = `${last(highs, 2) < last(highs) ? "HH" : "LH"}+${last(lows, 2) < last(lows) ? "HL" : "LL"}`;
  return { trend, vol, note: `高低点序列 ${seq} · ${vol}`, bias };
}

/* ---------- 波浪理论: 推进 1-5 计数 / A-B-C 调整 + 第5浪衰竭 ---------- */
function validImpulse(seq) {
  /* 以 seq[0].dir 为推进方向, 校验核心三规则 (适配已有浪数) */
  const d = seq[0].dir;
  const n = Math.min(seq.length, 5);
  for (let k = 1; k < n; k++) if (seq[k].dir !== (k % 2 === 0 ? d : -d)) return 0;
  if (n >= 2) { const w1 = seq[0], w2 = seq[1]; if (d === 1 ? w2.p1 <= w1.p0 : w2.p1 >= w1.p0) return 0; }
  if (n >= 4) { const w1 = seq[0], w4 = seq[3]; if (d === 1 ? w4.p1 <= w1.p1 : w4.p1 >= w1.p1) return 0; }
  if (n >= 5) { const L = (w) => w.len; if (L(seq[2]) < L(seq[0]) && L(seq[2]) < L(seq[4])) return 0; }
  return n;
}
export function analyzeElliott(waves, nat) {
  const ws = (waves || []).slice(-7);
  if (ws.length < 3) return { mode: "样本不足", position: 0, note: "波段不足", bias: 0 };
  let best = null;
  for (let s = 0; s <= ws.length - 3; s++) {
    const sub = ws.slice(s), n = validImpulse(sub);
    if (n >= 3 && (!best || n >= best.n)) best = { n, sub };
  }
  if (best) {
    const d = best.sub[0].dir, pos = Math.min(best.n, 5), dirTxt = d === 1 ? "上行" : "下行";
    const w1 = best.sub[0], w3 = best.sub[2];
    const ext = w3 && w3.len > 1.4 * w1.len ? ` · 第3浪 ${(w3.len / w1.len).toFixed(1)}×第1浪(延长)` : "";
    let bias = d * (pos === 3 ? 2 : pos === 4 ? 1 : 1), note = `疑似${dirTxt}推进第${pos}浪${ext}`;
    if (pos >= 5) {
      const exhaust = d === 1 ? (nat?.divTop?.ok || nat?.upDecay?.chain >= 3) : (nat?.divBot?.ok || nat?.downDecay?.chain >= 3);
      if (exhaust) { note = `疑似第5浪 + ${d === 1 ? "顶" : "底"}背离/量能衰竭 → 推进临近尾声`; bias = -d * 2; }
      else note = `疑似第5浪推进(留意衰竭信号)`;
    }
    return { mode: "推进结构", position: pos, note, bias };
  }
  /* 非推进 → 调整结构 */
  const c = ws.slice(-3), lab = "ABC".slice(0, c.length);
  const cd = last(c).dir;
  const rev = nat && (cd === -1 ? nat.divBot?.ok : nat.divTop?.ok);
  return { mode: "调整结构", position: c.length, note: `疑似 ${lab.split("").join("-")} 调整之${lab[c.length - 1]}浪${rev ? " + 背离 → 调整或近尾声" : ""}`, bias: rev ? -cd : 0 };
}

/* ---------- 威科夫: 区间阶段 + Spring/UT + 努力vs结果 ---------- */
export function analyzeWyckoff(candles, atrV, pos) {
  const cs = candles.slice(0, -1).slice(-60);
  if (cs.length < 30 || !(atrV > 0)) return { phase: "样本不足", event: null, note: "K线不足", bias: 0 };
  const head = cs.slice(0, -8), tail = cs.slice(-8);
  const ph = Math.max(...head.map((k) => k.h)), pl = Math.min(...head.map((k) => k.l));
  const width = (ph - pl) / atrV;
  const avgV = cs.reduce((s, k) => s + (k.v || 0), 0) / cs.length;
  let event = null, evBias = 0;
  for (let i = tail.length - 1; i >= 0; i--) {
    const k = tail[i];
    if (k.l < pl && k.c > pl) { event = `Spring@${k.l}${(k.v || 0) <= 1.15 * avgV ? " (缩量·优)" : ""}`; evBias = 2; break; }
    if (k.h > ph && k.c < ph) { event = `UT假突破@${k.h}${(k.v || 0) <= 1.15 * avgV ? " (缩量)" : ""}`; evBias = -2; break; }
  }
  /* 努力 vs 结果: 近5根放量但净进展有限 → 吸收 */
  const v5 = tail.slice(-5).reduce((s, k) => s + (k.v || 0), 0);
  const net5 = Math.abs(tail[tail.length - 1].c - tail[Math.max(0, tail.length - 5)].o);
  const absorb = v5 > 1.6 * (5 * avgV) && net5 < atrV;
  let phase, bias;
  if (width <= 5) {
    if (evBias > 0) { phase = "疑似吸筹区间 · Phase C (Spring 已现)"; bias = 2; }
    else if (evBias < 0) { phase = "疑似派发区间 · Phase C (UT 已现)"; bias = -2; }
    else if (absorb) { phase = pos <= 0.45 ? "区间低位放量滞跌 → 疑似吸筹(吸收)" : pos >= 0.55 ? "区间高位放量滞涨 → 疑似派发(吸收)" : "区间内吸收迹象"; bias = pos <= 0.45 ? 1 : pos >= 0.55 ? -1 : 0; }
    else { phase = "区间构筑中 (Phase A/B, 方向未定)"; bias = 0; }
  } else {
    const net = cs[cs.length - 1].c - cs[Math.max(0, cs.length - 20)].c;
    phase = net > 0 ? "上涨行进段 (标记区间外)" : "下跌行进段 (标记区间外)";
    bias = net > 0 ? 1 : -1;
    if (absorb) { phase += " · 出现吸收迹象(留意反转)"; }
  }
  return { phase, event, note: absorb ? "努力>结果: 大量成交但价格进展有限" : "量价努力与结果匹配", bias };
}

/* ---------- 缠论: 包含处理 → 分型 → 笔 → 中枢 → 买卖点 ---------- */
function mergeInclusion(cs) {
  const out = [];
  let dir = 1;
  for (const k of cs) {
    const p = out[out.length - 1];
    if (!p) { out.push({ h: k.h, l: k.l }); continue; }
    const inc = (k.h <= p.h && k.l >= p.l) || (k.h >= p.h && k.l <= p.l);
    if (inc) {
      if (dir === 1) { p.h = Math.max(p.h, k.h); p.l = Math.max(p.l, k.l); }
      else { p.h = Math.min(p.h, k.h); p.l = Math.min(p.l, k.l); }
    } else {
      dir = k.h > p.h ? 1 : -1;
      out.push({ h: k.h, l: k.l });
    }
  }
  return out;
}
export function analyzeChan(candles, atrV, divText) {
  const cs = candles.slice(0, -1).slice(-80);
  if (cs.length < 24) return { bi: 0, zs: null, pos: "样本不足", signal: null, note: "K线不足", bias: 0 };
  const m = mergeInclusion(cs);
  /* 分型 */
  const fx = [];
  for (let i = 1; i < m.length - 1; i++) {
    if (m[i].h > m[i - 1].h && m[i].h > m[i + 1].h && m[i].l > m[i - 1].l && m[i].l > m[i + 1].l) fx.push({ t: 1, i, p: m[i].h });
    else if (m[i].l < m[i - 1].l && m[i].l < m[i + 1].l && m[i].h < m[i - 1].h && m[i].h < m[i + 1].h) fx.push({ t: -1, i, p: m[i].l });
  }
  /* 交替 + 间隔≥4 → 笔 */
  const alt = [];
  for (const f of fx) {
    const p = alt[alt.length - 1];
    if (!p) { alt.push(f); continue; }
    if (p.t === f.t) { if ((f.t === 1 && f.p > p.p) || (f.t === -1 && f.p < p.p)) alt[alt.length - 1] = f; }
    else if (f.i - p.i >= 4) alt.push(f);
  }
  const strokes = [];
  for (let i = 1; i < alt.length; i++) strokes.push({ dir: alt[i].t === 1 ? 1 : -1, p0: alt[i - 1].p, p1: alt[i].p, hi: Math.max(alt[i - 1].p, alt[i].p), lo: Math.min(alt[i - 1].p, alt[i].p) });
  if (strokes.length < 3) return { bi: strokes.length, zs: null, pos: "笔数不足", signal: null, note: "结构尚未成笔", bias: 0 };
  /* 最近中枢: 从尾部找最近的三笔重叠 */
  let zs = null;
  for (let i = Math.max(0, strokes.length - 4); i >= 0; i--) {   // 优先取当前笔之前的三笔为中枢
    const [a, b, c] = [strokes[i], strokes[i + 1], strokes[i + 2]];
    const zg = Math.min(a.hi, b.hi, c.hi), zd = Math.max(a.lo, b.lo, c.lo);
    if (zg > zd) { zs = { zg, zd }; break; }
  }
  const px = cs[cs.length - 1].c, lastS = strokes[strokes.length - 1];
  if (!zs) return { bi: strokes.length, zs: null, pos: "无有效中枢", signal: null, note: "三笔无重叠(单边行情)", bias: lastS.dir };
  let pos, bias = 0, signal = null;
  if (px > zs.zg) {
    pos = "中枢上方";
    bias = 1;
    if (lastS.dir === -1 && lastS.p1 >= zs.zg) { signal = "疑似三买 (回踩不破中枢上沿)"; bias = 2; }
  } else if (px < zs.zd) {
    pos = "中枢下方";
    bias = -1;
    if (lastS.dir === 1 && lastS.p1 <= zs.zd) { signal = "疑似三卖 (反抽不破中枢下沿)"; bias = -2; }
  } else {
    pos = "中枢震荡";
    const newLow = lastS.dir === -1 && lastS.p1 <= Math.min(...strokes.slice(0, -1).map((s) => s.lo));
    const newHigh = lastS.dir === 1 && lastS.p1 >= Math.max(...strokes.slice(0, -1).map((s) => s.hi));
    if (newLow && /底背离/.test(divText || "")) { signal = "疑似一买 (新低+背驰)"; bias = 1; }
    else if (newHigh && /顶背离/.test(divText || "")) { signal = "疑似一卖 (新高+背驰)"; bias = -1; }
  }
  return { bi: strokes.length, zs, pos, signal, note: `${strokes.length}笔 · 中枢[${zs.zd}~${zs.zg}]`, bias };
}

/* ---------- 汇总 ---------- */
export function analyzeTheory(candles, atrV, waves, nat, extras = {}) {
  const dow = analyzeDow(waves);
  const elliott = analyzeElliott(waves, nat);
  const wyckoff = analyzeWyckoff(candles, atrV, extras.pos ?? 0.5);
  const chan = analyzeChan(candles, atrV, extras.divText || "");
  const list = [dow, elliott, wyckoff, chan];
  const bull = list.filter((x) => x.bias > 0).length, bear = list.filter((x) => x.bias < 0).length;
  const lean = bull > bear ? "看多" : bear > bull ? "看空" : "中性";
  return { dow, elliott, wyckoff, chan, agree: { bull, bear, text: `${Math.max(bull, bear)}/4 ${lean}` } };
}
