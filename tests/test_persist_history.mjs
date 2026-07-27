/* 键控持久化(切级别不丢计划) + 交易生命周期 + 历史统计 */
global.localStorage = { _m:{}, getItem(k){return this._m[k]??null;}, setItem(k,v){this._m[k]=String(v);}, removeItem(k){delete this._m[k];} };
const { stabilize, savePlan, restorePlan } = await import("../src/lib/stabilizer.js");
const { loadHistory, appendTrade, clearHistory, summarize } = await import("../src/lib/history.js");
let ok=0,no=0; const T=(n,c)=>{console.log((c?"✅":"❌"),n); c?ok++:no++;};
const sig=(o={})=>({dirType:"long",tier:"确认",confidence:3,rr1:1.5,rr2:3,entryLow:99,entryHigh:101,sl:96,tp1:106,tp2:112,riskPct:1,label:"做多",confluence:{total:8},conditions:null,watchDir:"long",...o});
const fr=(price,score,s)=>({price,score,signal:s});
const cx=(kind,now,tf="1h")=>({kind,now,tf,risk:"均衡"});
const t0=1700000000000;

/* 1) 开仓建账 */
let st=stabilize(fr(100,20,sig()),null,cx("seed",t0));
T("钉住即建模拟仓 (entry=100)", !!st.state.trade&&st.state.trade.entry===100&&st.state.trade.tp1Hit===false&&st.closed===null);

/* 2) 键控持久化: 1h 存, 4h flat 不覆盖 */
savePlan(st.state,"BTCUSDT","1h","均衡");
savePlan({signal:{dirType:"flat"}},"BTCUSDT","4h","均衡");
const r1h=restorePlan("BTCUSDT","1h","均衡"), r4h=restorePlan("BTCUSDT","4h","均衡");
T("切级别互不覆盖: 1h 可恢复 / 4h 无", !!r1h&&r1h.trade.entry===100&&r4h===null);

/* 3) 切回级别 → 计划延续 (pinnedAt 不变) */
let st2=stabilize(fr(101,20,sig()),r1h,cx("seed",t0+5*60e3));
T("切回后同向延续: 钉住时间不变+无平仓", st2.state.pinnedAt===r1h.pinnedAt&&st2.closed===null);

/* 4) TP1 触及 → 半仓落袋标记 */
let st3=stabilize(fr(107,20,sig()),st2.state,cx("live",t0+10*60e3));
T("TP1 触及: tp1Hit 置位且不平仓", st3.state.trade.tp1Hit===true&&st3.closed===null);

/* 5) 回落至保本 → 结算 0.5×rr1 */
let st4=stabilize(fr(99.95,20,sig()),st3.state,cx("live",t0+15*60e3));
T("保本离场: TP1后回落, pnl≈+0.75R", !!st4.closed&&/保本/.test(st4.closed.closeReason)&&Math.abs(st4.closed.pnlR-0.75)<0.04);

/* 6) 直接止损 -1R */
let sa=stabilize(fr(100,20,sig()),null,cx("seed",t0));
let sb=stabilize(fr(95.9,20,sig()),sa.state,cx("live",t0+60e3));
T("止损触发: pnl≈-1R", !!sb.closed&&/止损/.test(sb.closed.closeReason)&&Math.abs(sb.closed.pnlR+1.03)<0.03);

/* 7) TP2 达成: 0.5×rr1+0.5×exitR */
sa=stabilize(fr(100,20,sig()),null,cx("seed",t0));
sb=stabilize(fr(112.4,20,sig()),sa.state,cx("live",t0+60e3));
T("TP2 完成: pnl≈+2.3R", !!sb.closed&&/TP2/.test(sb.closed.closeReason)&&Math.abs(sb.closed.pnlR-2.3)<0.05);

/* 8) 衰减释放 */
sa=stabilize(fr(100,20,sig()),null,cx("seed",t0));
let sc=stabilize(fr(100.5,5,sig({dirType:"flat"})),sa.state,cx("seed",t0+60e3));
let sd=stabilize(fr(100.5,5,sig({dirType:"flat"})),sc.state,cx("seed",t0+120e3));
T("衰减释放产出平仓事件", (sc.closed||sd.closed)&&/衰减/.test((sc.closed||sd.closed).closeReason));

/* 9) 反向切换: 平旧开新 */
sa=stabilize(fr(100,20,sig()),null,cx("seed",t0));
sb=stabilize(fr(99,-20,sig({dirType:"short",confidence:4,watchDir:"short"})),sa.state,cx("seed",t0+60e3));
T("反向切换: 结算旧仓+新仓换向", !!sb.closed&&/反向/.test(sb.closed.closeReason)&&sb.state.trade.dir==="short");

/* 10) 预备→确认升级: 不结算, 账目升级 */
sa=stabilize(fr(100,20,sig({tier:"预备",riskPct:0.5,label:"预备做多 · 轻仓试探"})),null,cx("seed",t0));
sb=stabilize(fr(100.5,22,sig({tier:"确认",riskPct:1})),sa.state,cx("seed",t0+60e3));
T("升级不平仓: trade 换确认+全预算", sb.closed===null&&sb.state.trade.tier==="确认"&&sb.state.trade.riskPct===1);

/* 11) 历史读写 + 统计 */
clearHistory("BTCUSDT");
appendTrade({id:1,pnlR:2.3,pnlPct:2.3,dir:"long",closedAt:t0},"BTCUSDT");
appendTrade({id:2,pnlR:-1,pnlPct:-1,dir:"short",closedAt:t0+1},"BTCUSDT");
appendTrade({id:3,pnlR:0.76,pnlPct:0.38,dir:"long",closedAt:t0+2},"BTCUSDT");
appendTrade({id:4,pnlR:-1.03,pnlPct:-1.03,dir:"long",closedAt:t0+3},"BTCUSDT");
const H=loadHistory("BTCUSDT"), sm=summarize(H);
console.log("  统计:",JSON.stringify(sm));
T("历史顺序: 最新在前", H[0].id===4&&H.length===4);
T("统计: 胜率50/累计R/盈利因子", sm.winRate===50&&Math.abs(sm.sumR-1.03)<0.01&&Math.abs(sm.profitFactor-1.51)<0.03);
clearHistory("BTCUSDT");
T("清空生效", loadHistory("BTCUSDT").length===0);

console.log(`\n${ok} 通过 / ${no} 失败`); if(no) process.exit(1);
