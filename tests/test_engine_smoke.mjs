/* 引擎核心冒烟: 确认路径(A) + 试探路径(B2) + 输出结构 (沙箱重置后重建的关键回归) */
import { analyze } from "../src/lib/indicators.js";
let ok=0,no=0; const T=(n,c)=>{console.log((c?"✅":"❌"),n); c?ok++:no++;};
function buildCandles({greens=2,hammerRed=false}={}){
  const cs=[]; let c=55000;
  for(let i=0;i<58;i++){const o=c; c=o+68; cs.push({o,h:c+38,l:o-42,c,v:90+(i*7)%18});}
  cs.push({o:c,h:63750,l:c-40,c:63700,v:120});
  cs.push({o:63400,h:63900,l:62950,c:63050,v:640});
  let p=63050;
  const leg=(n,step,v)=>{for(let i=0;i<n;i++){const o=p; p=o-step; cs.push({o,h:o+90,l:p-60,c:p,v});}};
  const bounce=(n,step,v)=>{for(let i=0;i<n;i++){const o=p; p=o+step; cs.push({o,h:p+55,l:o-45,c:p,v});}};
  leg(6,350,150); bounce(2,600,95); leg(6,455,105); bounce(2,600,90); leg(6,435,70);
  const bot=p;
  cs.push(hammerRed?{o:bot+430,h:bot+455,l:bot+55,c:bot+370,v:85}:{o:bot+300,h:bot+460,l:bot+50,c:bot+400,v:85});
  const g0=hammerRed?bot+370:bot+400;
  if(greens>=1) cs.push({o:g0,h:g0+260,l:g0-60,c:g0+240,v:118});
  if(greens>=2) cs.push({o:g0+240,h:g0+520,l:g0+180,c:g0+490,v:150});
  if(greens>=3) cs.push({o:g0+490,h:g0+800,l:g0+430,c:g0+760,v:190});
  const lastC=cs[cs.length-1].c;
  cs.push({o:lastC,h:lastC+90,l:lastC-40,c:lastC+60,v:40});
  return cs.map((k,i)=>({t:1700000000000+i*3600e3,...k}));
}
const nd=(candles)=>{
  const px=candles[candles.length-1].c;
  const bids=Array.from({length:40},(_,i)=>[px-15*(i+1),0.5]);
  const asks=Array.from({length:40},(_,i)=>[px+15*(i+1),0.5]);
  bids.push([px-260,4e6/(px-260)]); asks.push([62700,5e6/62700]);
  return {ticker:{last:px,high:63900,low:candles.reduce((m,k)=>Math.min(m,k.l),1e9),change:-0.04,vol:9000,oi:7200,bid:px-1,ask:px+1,t:Date.now()},
    candles,book:{bids,asks},derivs:{taker:{buy:72,sell:28}},sentiment:{fearGreed:{value:10}},
    divMap:{"1h":"底背离","4h":"底背离"},trendMap:{"30m":"多头","1h":"多头","2h":"多头","4h":"多头","1D":"多头","1W":"多头"}};
};
const A=analyze(nd(buildCandles({greens:3})),"1h","均衡").signal;
console.log("A:",A.dir,"|",A.tier,"| batches:",A.batches.length,"| rr1:",A.rr1);
T("A 确认开火+3批+RR≥1.8", A.dirType==="long"&&A.tier==="确认"&&A.batches.length===3&&A.rr1>=1.8&&A.riskPct===1);
T("A 六条件+⑤⑥齐", A.conditions.length===6&&A.conditions[4].ok&&A.conditions[5].ok);
const B2=analyze(nd(buildCandles({greens:0,hammerRed:true})),"1h","均衡").signal;
console.log("B2:",B2.dir,"|",B2.tier,"|",B2.label,"| risk:",B2.riskPct);
T("B2 试探开火: 半预算+信心≤2", B2.dirType==="long"&&B2.tier==="预备"&&/试探/.test(B2.label)&&B2.riskPct===0.5&&B2.confidence<=2);
T("B2 missing 指向⑥ + 分批试探", B2.setup.missing.some(m=>m.includes("⑥"))&&/试探/.test(B2.batches[0].k));
const R=analyze(nd(buildCandles({greens:3})),"1h","均衡");
T("输出结构: patterns/theory/divTF 在位", Array.isArray(R.patterns)&&!!R.theory&&!!R.theory.agree);
T("理论共振文本存在", /\/4/.test(R.theory.agree.text));
console.log(`\n${ok} 通过 / ${no} 失败`); if(no) process.exit(1);
