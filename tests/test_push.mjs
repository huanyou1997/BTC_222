/* 推送渠道构造 / 去重 / 事件格式 + notify prev-bug 回归 */
global.localStorage = { _m:{}, getItem(k){return this._m[k]??null;}, setItem(k,v){this._m[k]=String(v);}, removeItem(k){delete this._m[k];} };
const calls=[]; global.fetch = async (url,init)=>{ calls.push({url,init}); return {ok:true}; };
const P = await import("../src/lib/push.js");
const { diffNotifications } = await import("../src/lib/notify.js");
let ok=0,no=0; const T=(n,c)=>{console.log((c?"✅":"❌"),n); c?ok++:no++;};

/* 1) notify 崩溃雷回归: prevSignal 引用 */
let ev1;
try { ev1 = diffNotifications(null, { signal:{ dirType:"long", dir:"做多", timeframe:"1小时", entryLow:100, entryHigh:102, sl:96, tp1:106, tp2:112, confidence:3, rr1:1.5, rr2:3 }, regime:"趋势" }, 101, "BTC"); } catch(e) { ev1 = e; }
T("diffNotifications 不再崩溃且产出新信号事件", Array.isArray(ev1)&&ev1.some(e=>e.key.startsWith("new:")));
const ev2 = diffNotifications({ dirType:"flat" }, { signal:{ dirType:"short", dir:"做空", timeframe:"4小时", entryLow:110, entryHigh:112, sl:118, tp1:104, tp2:98, confidence:2, rr1:2, rr2:4 } }, 111, "BTC");
T("方向变化触发新信号事件", ev2.some(e=>e.key.startsWith("new:")&&/做空/.test(e.title)));

/* 2) 渠道请求构造 */
const nr=P.ntfyReq("btc-sig-x7","🔺 新信号","入场 100–102");
T("ntfy: POST + 标题并入正文", nr.url==="https://ntfy.sh/btc-sig-x7"&&nr.init.method==="POST"&&nr.init.body.includes("🔺")&&nr.init.body.includes("入场"));
const sr=P.serverChanReq("SCT123KEY","新信号","入场 100–102");
T("Server酱: GET 编码 + no-cors", sr.url.startsWith("https://sctapi.ftqq.com/SCT123KEY.send?title=")&&sr.url.includes(encodeURIComponent("新信号"))&&sr.init.mode==="no-cors");
T("Bark: Key 与完整 URL 双分支", P.barkReq("abcKEY","t","b").url.startsWith("https://api.day.app/abcKEY/")&&P.barkReq("https://my.bark.cn/xyz/","t","b").url.startsWith("https://my.bark.cn/xyz/t/"));

/* 3) sendPush 计数 */
calls.length=0;
const cfg={enabled:true,ntfy:"a",serverChan:"b",bark:"c"};
T("三渠道并发=3次请求", await P.sendPush(cfg,"T","B")===3&&calls.length===3);
calls.length=0;
T("disabled 不发", await P.sendPush({...cfg,enabled:false},"T","B")===0&&calls.length===0);

/* 4) pushEvents 去重 (12h) */
calls.length=0;
const evs=[{key:"new:x",title:"A",body:"a"},{key:"enter:x",title:"B",body:"b"}];
const t0=1700000000000;
const n1=await P.pushEvents({enabled:true,ntfy:"a",serverChan:"",bark:""},evs,"BTC",t0);
const n2=await P.pushEvents({enabled:true,ntfy:"a",serverChan:"",bark:""},evs,"BTC",t0+3600e3);
const n3=await P.pushEvents({enabled:true,ntfy:"a",serverChan:"",bark:""},evs,"BTC",t0+13*3600e3);
T("同事件12h去重, 过期可再发", n1===2&&n2===0&&n3===2&&calls.length===4);

/* 5) 交易结束事件格式 */
const te=P.tradeClosedEvent({id:1,closedAt:2,dir:"long",tf:"1h",tier:"确认",closeReason:"保本离场 (TP1 后回落)",pnlR:0.75,pnlPct:0.75});
T("计划结束事件: 标题方向+盈亏R", /做多 1h/.test(te.title)&&/\+0.75R/.test(te.body)&&/保本/.test(te.body));

/* 6) 配置往返 */
P.savePushCfg({enabled:true,ntfy:"topic",serverChan:"",bark:""});
const lc=P.loadPushCfg();
T("配置存取往返 + hasChannel", lc.enabled===true&&lc.ntfy==="topic"&&P.hasChannel(lc)&&!P.hasChannel({ntfy:"",serverChan:"",bark:""}));

console.log(`\n${ok} 通过 / ${no} 失败`); if(no) process.exit(1);
