import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
function flex(h:any,k:any,a:any){const x=Math.atan2(k.x-h.x,-(k.y-h.y)),y=Math.atan2(a.x-k.x,-(a.y-k.y));return Math.abs(y-x)*180/Math.PI;}
const sim=new VaultSim(); sim.reset(); sim.runQ=1; sim.plantQ=1;
let i=0; const S:any[]=[];
while(sim.stage==='run'&&i++<240*20){ if(sim.stageTime>=2.40){const f=sim.frame();const r=buildRig(f);const j:any=r.j;
  S.push({t:sim.stageTime,py:j.pelvis.y,px:j.pelvis.x,toeN:j.toeN.y,anN:j.ankleN.y,toeF:j.toeF.y,anF:j.ankleF.y,
    flexN:flex(j.hipN,j.kneeN,j.ankleN),flexF:flex(j.hipF,j.kneeF,j.ankleF),
    thN:Math.atan2(j.kneeN.x-j.hipN.x,-(j.kneeN.y-j.hipN.y))*180/Math.PI,
    thF:Math.atan2(j.kneeF.x-j.hipF.x,-(j.kneeF.y-j.hipF.y))*180/Math.PI,
    hN:j.handN.x-j.pelvis.x,hF:j.handF.x-j.pelvis.x,hyN:j.handN.y,hyF:j.handF.y,
    ankNx:j.ankleN.x-j.pelvis.x,ankFx:j.ankleF.x-j.pelvis.x});}
  sim.step(1/240);}
const W=S.filter(s=>s.t>=2.55&&s.t<=3.30);
const contact=(s:any,side:'N'|'F')=> (side==='N'?Math.min(s.toeN,s.anN-0.075):Math.min(s.toeF,s.anF-0.075)) < 0.02;
let nN=0,nF=0,both=0,either=0;
for(const s of W){const a=contact(s,'N'),b=contact(s,'F'); if(a)nN++; if(b)nF++; if(a||b)either++; if(a&&b)both++;}
const pct=x=>(100*x/W.length).toFixed(1);
const pys=W.map(s=>s.py);
let vxsum=0; for(let k=1;k<W.length;k++) vxsum+=(W[k].px-W[k-1].px)/(W[k].t-W[k-1].t);
const speed=vxsum/(W.length-1);
// stride length: pelvis travel between consecutive touchdowns of same toe
const td:number[]=[];
for(let k=1;k<W.length;k++){ const p=W[k-1],s=W[k]; if(!contact(p,'N')&&contact(s,'N')) td.push(s.t);}
const cad=td.length>1?(60/((td[td.length-1]-td[0])/(td.length-1))):0;
// strike flex: knee flex at the sample where the foot just touched
const strikes:number[]=[]; const strikesF:number[]=[];
for(let k=1;k<W.length;k++){const p=W[k-1],s=W[k];
 if(!contact(p,'N')&&contact(s,'N')) strikes.push(s.flexN);
 if(!contact(p,'F')&&contact(s,'F')) strikesF.push(s.flexF);}
const mn=(a:number[])=>a.length?Math.min(...a):NaN, mx=(a:number[])=>a.length?Math.max(...a):NaN;
const handFn=(()=>{const v=W.map(s=>s.hF);return {min:mn(v),max:mx(v),range:mx(v)-mn(v)};})();
const handNn=(()=>{const v=W.map(s=>s.hN);return {min:mn(v),max:mx(v),range:mx(v)-mn(v)};})();
const chord=(s:any)=>Math.hypot(s.ankNx,s.py-(s.anN)) ; // rough
console.log(JSON.stringify({
 samples:W.length,
 dutyN:pct(nN), dutyF:pct(nF), flight:pct(W.length-either), bothDown:pct(both),
 pelvisMin:mn(pys).toFixed(3), pelvisMax:mx(pys).toFixed(3), p2p:(mx(pys)-mn(pys)).toFixed(3),
 speed:vxsum/(W.length-1)?speed.toFixed(2):'0',
 cadence:cad.toFixed(0), strideM:cad?(speed*2/cad*60).toFixed(2):'0',
 strikeFlexN:strikes.map(x=>x.toFixed(0)), strikeFlexF:strikesF.map(x=>x.toFixed(0)),
 thighAtStrikeN:W.filter((s:any)=>strikes.includes(s.flexN)).map((s:any)=>s.thN.toFixed(0)),
 handF:handFn, handN:handNn,
 lowestToe:mn(W.map((s:any)=>Math.min(s.toeN,s.toeF))).toFixed(3)
},null,1));
