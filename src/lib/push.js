/* =====================================================================
   push.js — 手机推送渠道 (ntfy / Server酱·微信 / Bark·iOS)
   信号引擎运行在浏览器页面内: 任意一台设备保持本页开启(可最小化),
   新信号/计划结束即推送到手机, 接收端无需打开本应用。
   三个渠道均为前端可直连的免费推送服务, 无需自建后端:
   · ntfy.sh    — 免注册, 手机装 ntfy App 订阅同名主题 (支持 CORS, POST)
   · Server酱  — 微信「方糖」服务号推送, sct.ftqq.com 扫码取 SendKey (no-cors GET)
   · Bark      — iPhone 专用, 装 Bark App 取 Key (no-cors GET)
   独立去重: 同一事件 12 小时内不重复推送 (localStorage)。
   ===================================================================== */

const CKEY = "push-config-v1";
const SKEY = "push-sent-v1";
const DEDUP_MS = 12 * 3600e3;

export function loadPushCfg() {
  try {
    const c = JSON.parse(localStorage.getItem(CKEY) || "{}");
    return { enabled: !!c.enabled, ntfy: c.ntfy || "", serverChan: c.serverChan || "", bark: c.bark || "" };
  } catch { return { enabled: false, ntfy: "", serverChan: "", bark: "" }; }
}
export function savePushCfg(cfg) { try { localStorage.setItem(CKEY, JSON.stringify(cfg)); } catch { /* noop */ } }
export function hasChannel(cfg) { return !!(cfg && (cfg.ntfy || cfg.serverChan || cfg.bark)); }

function sentMap() { try { return JSON.parse(localStorage.getItem(SKEY) || "{}"); } catch { return {}; } }
function markSent(key, now) {
  try {
    const m = sentMap();
    m[key] = now;
    const ks = Object.keys(m);
    if (ks.length > 80) { ks.sort((a, b) => m[a] - m[b]); for (const k of ks.slice(0, ks.length - 80)) delete m[k]; }
    localStorage.setItem(SKEY, JSON.stringify(m));
  } catch { /* noop */ }
}
export function alreadySent(key, now = Date.now()) { const t = sentMap()[key]; return !!t && now - t < DEDUP_MS; }

/* --- 渠道请求构造 (导出以便单测) --- */
export function ntfyReq(topic, title, body) {
  return { url: `https://ntfy.sh/${encodeURIComponent(topic.trim())}`, init: { method: "POST", body: `${title}\n${body}`, headers: { "X-Tags": "chart_with_upwards_trend" } } };
}
export function serverChanReq(key, title, body) {
  return { url: `https://sctapi.ftqq.com/${key.trim()}.send?title=${encodeURIComponent(title)}&desp=${encodeURIComponent(body)}`, init: { method: "GET", mode: "no-cors" } };
}
export function barkReq(keyOrUrl, title, body) {
  const base = keyOrUrl.trim().startsWith("http") ? keyOrUrl.trim().replace(/\/+$/, "") : `https://api.day.app/${keyOrUrl.trim()}`;
  return { url: `${base}/${encodeURIComponent(title)}/${encodeURIComponent(body)}?group=btc-signal`, init: { method: "GET", mode: "no-cors" } };
}

/* 并发推送到所有已配置渠道; 静默失败, 返回发起的请求数 */
export async function sendPush(cfg, title, body) {
  if (!cfg || !cfg.enabled || !hasChannel(cfg)) return 0;
  const reqs = [];
  if (cfg.ntfy) reqs.push(ntfyReq(cfg.ntfy, title, body));
  if (cfg.serverChan) reqs.push(serverChanReq(cfg.serverChan, title, body));
  if (cfg.bark) reqs.push(barkReq(cfg.bark, title, body));
  await Promise.allSettled(reqs.map((r) => fetch(r.url, r.init).catch(() => {})));
  return reqs.length;
}

/* 事件批推送 (复用 notify.diffNotifications 事件结构), 带 12h 去重 */
export async function pushEvents(cfg, events, coin = "BTC", now = Date.now()) {
  if (!cfg || !cfg.enabled || !hasChannel(cfg) || !events || !events.length) return 0;
  let n = 0;
  for (const ev of events) {
    const key = `${coin}:${ev.key}`;
    if (alreadySent(key, now)) continue;
    markSent(key, now);                    // 先标记再发送: 宁可漏一条, 不刷屏
    await sendPush(cfg, ev.title, ev.body);
    n++;
  }
  return n;
}

/* 交易结束事件 → 推送格式 */
export function tradeClosedEvent(t) {
  const s = (t.pnlR || 0) >= 0 ? "+" : "";
  return {
    key: `closed:${t.id}:${t.closedAt}`,
    title: `🧾 计划结束 · ${t.dir === "long" ? "做多" : "做空"} ${t.tf}`,
    body: `${t.closeReason} · 盈亏 ${s}${t.pnlR}R (${s}${t.pnlPct}%) · 档位 ${t.tier}`,
  };
}
