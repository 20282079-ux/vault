import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim=new VaultSim(); sim.reset(); sim.runQ=1; sim.plantQ=1;
type R={t:number;px:number;py:number;fx:number;fy:number;toeY:number;ankY:number;kneeFlex:number;side:string};
const rows:R[]=[]; let i=0;
while(sim.stage==='run'&&i++<240*20){ if(sim.stageTime>=2.50){const j:any=buildRig(sim.frame()).j;
 for(const s of ['N','F'] as const){const toeY=(s==='N'?j.toeN:j.toeF).y, ankY=(s==='N'?j.ankleN:j.ankleF).y;
  const h=s==='N'?j.hipN:j.hipF,k=s==='N'?j.kneeN:j.kneeF,a=s==='N'?j.ankleN:j.ankleF;
  const f1=Math.atan2(k.x-h.x,-(k.y-h.y)), f2=Math.atan2(a.x-k.x,-(a.y-k.y));
  rows.push({t:sim.stageTime,px:j.pelvis.x,py:j.pelvis.y,fx:a.x,fy:a.y,toeY,ankY,kneeFlex:Math.abs(f2-f1)*180/Math.PI,side:s});}}
 sim.step(1/240);}
for(const s of ['N','F']){
 const rr=rows.filter(r=>r.side===s);
 const st:any[]=[]; let cur:any=null;
 for(let k=1;k<rr.length;k++){const p=rr[k-1],q=rr[k]; const down=Math.min(q.toeY,q.ankY-0.075)<0.02;
  if(down&&!cur) cur={t0:q.t,x0:q.fx,px0:q.px,flex:q.kneeFlex};
  if(!down&&cur){cur.t1=q.t;cur.x1=q.fx;cur.px1=q.px;st.push(cur);cur=null;}}
 console.log(s, st.map(c=>`t ${(c.t1-c.t0).toFixed(3)}s foot dx ${(c.x1-c.x0).toFixed(2)} body dx ${(c.px1-c.px0).toFixed(2)} slip ${((c.x1-c.x0)-(c.px1-c.px0)+ (c.px1-c.px0)).toFixed(2)} flex ${c.flex.toFixed(0)}`).join(' | '));
 // foot backward speed relative to ground during contact vs body speed
 for(const c of st){const seg=rr.filter(r=>r.t>=c.t0&&r.t<=c.t1); const fd=(seg[seg.length-1].fx-seg[0].fx)/(c.t1-c.t0); const bd=(seg[seg.length-1].px-seg[0].px)/(c.t1-c.t0);
  console.log(`  ${s} contact ${(c.t1-c.t0).toFixed(3)}s: foot ${fd.toFixed(2)} m/s, body ${bd.toFixed(2)} m/s, slip ${(fd-bd).toFixed(2)} m/s`);}
}
