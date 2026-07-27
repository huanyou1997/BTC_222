/* ============================================================
   裸K形态引擎 — 纯 OHLCV, 语境感知(波段方向), 全部确定性可测
   输出: [{ name, side: bull|bear|neutral, stars 1-3, at, desc }]
   at: 距最新已收K的根数 (0=最新已收)
   ============================================================ */
const body = (c) => Math.abs(c.c - c.o);
const range = (c) => Math.max(c.h - c.l, 1e-9);
const upper = (c) => c.h - Math.max(c.o, c.c);
const lower = (c) => Math.min(c.o, c.c) - c.l;
const isBull = (c) => c.c > c.o;
const isBear = (c) => c.c < c.o;

/* 语境: 优先取最近波段方向, 否则近8根收盘净变动 */
export function ctxOf(candles, atrV, waves) {
  if (waves && waves.length) return waves[waves.length - 1].dir === 1 ? "up" : "down";
  const n = candles.length, k = Math.min(8, n - 1);
  if (k < 3) return "flat";
  const net = candles[n - 1].c - candles[n - 1 - k].c;
  if (Math.abs(net) < 0.6 * atrV) return "flat";
  return net > 0 ? "up" : "down";
}

function avgBody(candles, i, n = 10) {
  let s = 0, m = 0;
  for (let j = Math.max(0, i - n); j < i; j++) { s += body(candles[j]); m++; }
  return m ? s / m : body(candles[i]);
}

/* --- 单K --- */
function singles(cs, i, ctx, ab) {
  const K = cs[i], out = [], b = body(K), r = range(K), up = upper(K), lo = lower(K);
  if (b <= 0.1 * r) {
    if (lo >= 0.6 * r && up <= 0.12 * r) out.push({ name: "蜻蜓十字", side: ctx === "down" ? "bull" : "neutral", stars: ctx === "down" ? 2 : 1, desc: "长下影承接, 卖压被吸收" });
    else if (up >= 0.6 * r && lo <= 0.12 * r) out.push({ name: "墓碑十字", side: ctx === "up" ? "bear" : "neutral", stars: ctx === "up" ? 2 : 1, desc: "长上影滞涨, 买力衰竭" });
    else if (up >= 0.3 * r && lo >= 0.3 * r) out.push({ name: "长腿十字", side: "neutral", stars: 1, desc: "多空激战, 变盘临近" });
  } else if (lo >= 2 * b && up <= Math.max(0.3 * b, 0.1 * r)) {
    if (ctx === "down") out.push({ name: "锤子线", side: "bull", stars: lo >= 3 * b ? 3 : 2, desc: `下影${(lo / b).toFixed(1)}×实体, 下跌末端反转信号` });
    else if (ctx === "up") out.push({ name: "上吊线", side: "bear", stars: 2, desc: "高位长下影, 需次K确认" });
  } else if (up >= 2 * b && lo <= Math.max(0.3 * b, 0.1 * r)) {
    if (ctx === "up") out.push({ name: "射击之星", side: "bear", stars: up >= 3 * b ? 3 : 2, desc: `上影${(up / b).toFixed(1)}×实体, 冲高受阻` });
    else if (ctx === "down") out.push({ name: "倒锤子", side: "bull", stars: 2, desc: "低位试探买盘, 需次K确认" });
  } else if (b >= 1.6 * ab && b >= 0.75 * r) {
    const solid = up <= 0.06 * r && lo <= 0.06 * r;
    out.push(isBull(K)
      ? { name: solid ? "光头光脚大阳" : "大阳线", side: "bull", stars: 2, desc: "单边买方主导" }
      : { name: solid ? "光头光脚大阴" : "大阴线", side: "bear", stars: 2, desc: "单边卖方主导" });
  }
  return out;
}

/* --- 双K --- */
function pairs(cs, i, ctx, ab) {
  if (i < 1) return [];
  const A = cs[i - 1], B = cs[i], out = [];
  const bA = body(A), bB = body(B), midA = (A.o + A.c) / 2;
  if (isBear(A) && isBull(B) && B.o <= A.c && B.c >= A.o && bB >= 1.05 * bA)
    out.push({ name: "看涨吞没", side: "bull", stars: ctx === "down" ? (bB >= 1.5 * bA ? 3 : 2) : 1, desc: "阳线实体完全吞没前阴" });
  else if (isBull(A) && isBear(B) && B.o >= A.c && B.c <= A.o && bB >= 1.05 * bA)
    out.push({ name: "看跌吞没", side: "bear", stars: ctx === "up" ? (bB >= 1.5 * bA ? 3 : 2) : 1, desc: "阴线实体完全吞没前阳" });
  else if (isBear(A) && isBull(B) && B.o <= A.c && B.c > midA && B.c < A.o && bA >= ab)
    out.push({ name: "刺透形态", side: "bull", stars: ctx === "down" ? 2 : 1, desc: "阳线收复前阴过半" });
  else if (isBull(A) && isBear(B) && B.o >= A.c && B.c < midA && B.c > A.o && bA >= ab)
    out.push({ name: "乌云盖顶", side: "bear", stars: ctx === "up" ? 2 : 1, desc: "阴线吞回前阳过半" });
  else if (bA >= 1.2 * ab && Math.max(B.o, B.c) <= Math.max(A.o, A.c) && Math.min(B.o, B.c) >= Math.min(A.o, A.c) && bB <= 0.6 * bA)
    out.push(isBear(A)
      ? { name: "阴孕阳" + (bB <= 0.1 * range(B) ? "(十字胎)" : ""), side: ctx === "down" ? "bull" : "neutral", stars: ctx === "down" ? 2 : 1, desc: "跌势收缩, 酝酿反转" }
      : { name: "阳孕阴" + (bB <= 0.1 * range(B) ? "(十字胎)" : ""), side: ctx === "up" ? "bear" : "neutral", stars: ctx === "up" ? 2 : 1, desc: "涨势收缩, 动能减弱" });
  return out;
}

/* --- 三K --- */
function triples(cs, i, ctx, ab, atrV) {
  if (i < 2) return [];
  const A = cs[i - 2], B = cs[i - 1], C = cs[i], out = [];
  const bA = body(A), bB = body(B), bC = body(C), midA = (A.o + A.c) / 2;
  if (isBear(A) && bA >= ab && bB <= 0.5 * bA && isBull(C) && C.c > midA)
    out.push({ name: "早晨之星", side: "bull", stars: ctx === "down" ? 3 : 2, desc: "大阴→星线→阳线收复, 经典底部反转" });
  else if (isBull(A) && bA >= ab && bB <= 0.5 * bA && isBear(C) && C.c < midA)
    out.push({ name: "黄昏之星", side: "bear", stars: ctx === "up" ? 3 : 2, desc: "大阳→星线→阴线跌破, 经典顶部反转" });
  else if (isBull(A) && isBull(B) && isBull(C) && C.c > B.c && B.c > A.c && bA >= 0.7 * ab && bB >= 0.7 * ab && bC >= 0.7 * ab && upper(B) <= 0.4 * bB && upper(C) <= 0.4 * bC)
    out.push({ name: "红三兵", side: "bull", stars: 2, desc: "三连实体阳线步步抬升" });
  else if (isBear(A) && isBear(B) && isBear(C) && C.c < B.c && B.c < A.c && bA >= 0.7 * ab && bB >= 0.7 * ab && bC >= 0.7 * ab && lower(B) <= 0.4 * bB && lower(C) <= 0.4 * bC)
    out.push({ name: "三只乌鸦", side: "bear", stars: 2, desc: "三连实体阴线节节走低" });
  /* 平头顶/底 (放在三K组末尾用 B,C 判, 避免与吞没重复计) */
  if (Math.abs(B.l - C.l) <= 0.08 * atrV && lower(B) >= bB && lower(C) >= bC && ctx === "down")
    out.push({ name: "平头底", side: "bull", stars: 2, desc: "两次精确试探同一低点" });
  else if (Math.abs(B.h - C.h) <= 0.08 * atrV && upper(B) >= bB && upper(C) >= bC && ctx === "up")
    out.push({ name: "平头顶", side: "bear", stars: 2, desc: "两次冲击同一高点未破" });
  return out;
}

/* 主入口: candles 含成形末根 → 内部剔除; 检测最近两个位置(at=0/1) */
export function detectPatterns(candles, atrV, waves = null) {
  if (!candles || candles.length < 16 || !(atrV > 0)) return [];
  const cs = candles.slice(0, -1);
  const found = [];
  for (const at of [0, 1]) {
    const i = cs.length - 1 - at;
    if (i < 2) break;
    const ctx = ctxOf(cs.slice(0, i + 1), atrV, waves && at === 0 ? waves : null);
    const ab = avgBody(cs, i);
    for (const p of [...triples(cs, i, ctx, ab, atrV), ...pairs(cs, i, ctx, ab), ...singles(cs, i, ctx, ab)])
      if (!found.some((x) => x.name === p.name)) found.push({ ...p, at });
  }
  return found.sort((a, b) => a.at - b.at || b.stars - a.stars).slice(0, 4);
}

/* 供引擎: 指定方向的最强形态 */
export function strongestPattern(list, side) {
  const hit = (list || []).filter((p) => p.side === side && p.at === 0);
  return hit.length ? hit.reduce((m, p) => (p.stars > m.stars ? p : m)) : null;
}
