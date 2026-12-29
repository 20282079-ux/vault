import { createCanvas } from '@napi-rs/canvas';
import { VaultSim, C } from '../src/sim';
import { buildRig, resetDrawLimit, HEAD_TUNE } from '../src/rig';
import { Renderer, type SceneExtras } from '../src/render';
import { polePath, poleTop } from '../src/pole';
const DT=1/240;
export type V={x:number,y:number};
export type GeoRow={
  t:number; chest:V; pelvis:V; midS:V; shN:V; shF:V; elN:V; elF:V; haN:V; haF:V;
  hipN:V; hipF:V; knN:V; knF:V; pole:V[]|null; handX:number; trunk:number;
  solverOx:number; solverOy:number; bar:number; stage:string;
};
// W.316: the DRAWN chain rows (renderer prevJoints, 60 Hz): the chest is the
// drawn pole chest (poleChestTgt) and the arms are the drawn arms, so the
// head plan's clearance is measured where the head and the arm really are.
export const collectGeoDrawn=(bar=4.9):GeoRow[]=>{
  const W=840,H=760;
  (globalThis as any).window={devicePixelRatio:1,innerWidth:W,innerHeight:H,addEventListener(){},removeEventListener(){}};
  C.BAR_H=bar; HEAD_TUNE.auth=false; HEAD_TUNE.cap=0; resetDrawLimit();
  const canvas=createCanvas(W,H); const rend=new Renderer(canvas as any); rend.W=W; rend.H=H; rend.dpr=1;
  const extras:SceneExtras={rings:[],trail:[],flash:0,resultFade:0,intro:0,slow:0};
  const sim=new VaultSim() as any; sim.reset(); sim.runQ=1; sim.plantQ=1;
  let swung=false,turned=false,k=0; const rows:GeoRow[]=[];
  while(sim.time<18){
    if(sim.stage==='pole'){
      if(!swung&&sim.stageTime>=C.SWING_IDEAL){swung=true;sim.swing();}
      if(!turned&&sim.stageTime>=C.TURN_IDEAL){turned=true;sim.turn();}
    }
    sim.step(DT); k++;
    if(sim.stage==='air'||sim.stage==='done'||sim.stage==='land') break;
    if(k%4!==0) continue;
    const f=sim.frame();
    const pg={x:f.root.x,y:f.root.y+0.25};
    rend.draw(f,{x:pg.x-0.02,y:pg.y+0.05,scale:H/2.05,shake:0},extras);
    const j=(rend as any).prevJoints;
    if(f.stage!=='pole'&&f.stage!=='run') continue;
    const pole=(()=>{ if(!f.tip||!f.poleHand) return null; const top=poleTop(f.tip,f.poleHand,f.bend,C.POLE_ABOVE,8).filter((pp:any)=>pp.y>=f.poleHand!.y-1e-9); const arc=polePath(f.tip,f.poleHand,f.bend,48).pts; return [...arc,...(top.length?top.slice(1):[])]; })();
    rows.push({t:f.phaseTime,stage:f.stage,chest:j.chest,pelvis:j.pelvis,midS:{x:(j.shoulderN.x+j.shoulderF.x)/2,y:(j.shoulderN.y+j.shoulderF.y)/2},shN:j.shoulderN,shF:j.shoulderF,elN:j.elbowN,elF:j.elbowF,haN:j.handN,haF:j.handF,hipN:j.hipN,hipF:j.hipF,knN:j.kneeN,knF:j.kneeF,pole,handX:f.poleHand?.x??0,trunk:Math.atan2(j.chest.y-j.pelvis.y,j.chest.x-j.pelvis.x),solverOx:j.head.x-j.chest.x,solverOy:j.head.y-j.chest.y,bar});
  }
  return rows;
};
export const collectGeo=(bar=4.9):GeoRow[]=>{
  C.BAR_H=bar; HEAD_TUNE.auth=false; HEAD_TUNE.cap=0; resetDrawLimit();
  const sim=new VaultSim() as any; sim.reset(); sim.runQ=1; sim.plantQ=1;
  let swung=false,turned=false; const rows:GeoRow[]=[];
  while(sim.time<18){
    if(sim.stage==='pole'){
      if(!swung&&sim.stageTime>=C.SWING_IDEAL){swung=true;sim.swing();}
      if(!turned&&sim.stageTime>=C.TURN_IDEAL){turned=true;sim.turn();}
    }
    sim.step(DT); const f=sim.frame();
    if(sim.stage==='air'||sim.stage==='done'||sim.stage==='land') break;
    if(sim.stage!=='pole') continue;
    const rig=buildRig(f); const j=rig.j as any;
    const pole=(()=>{ if(!f.tip||!f.poleHand) return null; const top=poleTop(f.tip,f.poleHand,f.bend,C.POLE_ABOVE,8).filter((pp:any)=>pp.y>=f.poleHand!.y-1e-9); const arc=polePath(f.tip,f.poleHand,f.bend,48).pts; return [...arc,...(top.length?top.slice(1):[])]; })();
    rows.push({t:f.phaseTime,stage:'pole',chest:j.chest,pelvis:j.pelvis,midS:{x:(j.shoulderN.x+j.shoulderF.x)/2,y:(j.shoulderN.y+j.shoulderF.y)/2},shN:j.shoulderN,shF:j.shoulderF,elN:j.elbowN,elF:j.elbowF,haN:j.handN,haF:j.handF,hipN:j.hipN,hipF:j.hipF,knN:j.kneeN,knF:j.kneeF,pole,handX:f.poleHand?.x??0,trunk:Math.atan2(j.chest.y-j.pelvis.y,j.chest.x-j.pelvis.x),solverOx:j.head.x-j.chest.x,solverOy:j.head.y-j.chest.y,bar});
  }
  return rows;
};
const segD=(p:V,a:V,b:V):number=>{const vx=b.x-a.x,vy=b.y-a.y,L=vx*vx+vy*vy||1;const u=Math.max(0,Math.min(1,((p.x-a.x)*vx+(p.y-a.y)*vy)/L));return Math.hypot(p.x-(a.x+vx*u),p.y-(a.y+vy*u));};
export const cross=(pts:V[],y:number):number[]=>{const xs:number[]=[];for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];if((a.y-y)*(b.y-y)>0||Math.abs(b.y-a.y)<1e-9)continue;xs.push(a.x+((b.x-a.x)*(y-a.y))/(b.y-a.y));}return xs;};
export const nearX=(pts:V[],y:number,handX:number):number|null=>{const xs=cross(pts,y);if(!xs.length)return null;return xs.reduce((best,x)=>Math.abs(x-handX)<Math.abs(best-handX)?x:best,xs[0]);};
export const FOAM=C.MAT_TOP;
export const smc=(u:number)=>{const v=Math.max(0,Math.min(1,u));return v*v*(3-2*v)};
export const CAP=(tp:number)=>0.05+0.10*(smc((tp-0.86)/0.06)-smc((tp-0.98)/0.02));
// hard clearances; returns null if ok else reason string
export const checkOffset=(g:GeoRow,ox:number,oy:number,margin=1,armMin=0.116):{ok:boolean,reason?:string,pen?:number}=>{
  const head={x:g.chest.x+ox,y:g.chest.y+oy};
  const tp=g.t;
  const d=Math.hypot(ox,oy);
  if(d>0.401||d<0.064) return {ok:false,reason:'reach'};
  const hh=Math.min(Math.hypot(head.x-g.haN.x,head.y-g.haN.y),Math.hypot(head.x-g.haF.x,head.y-g.haF.y));
  let hhFloor=0.26;
  if(tp>=0.62-1e-9&&tp<=0.90+1e-9) hhFloor=0.08;
  if(tp>=0.90-1e-9&&tp<=1.05+1e-9) hhFloor=0.25;
  if(hh<0.16) return {ok:false,reason:'capsule'};
  if(hh<hhFloor) return {ok:false,reason:'hand'};
  const torso=Math.min(segD(head,g.pelvis,g.chest),segD(head,g.chest,g.midS));
  if(torso<0.14+0.003*margin) return {ok:false,reason:'torso'};
  const sho=Math.min(Math.hypot(head.x-g.shN.x,head.y-g.shN.y),Math.hypot(head.x-g.shF.x,head.y-g.shF.y));
  if(sho<0.06+0.003*margin) return {ok:false,reason:'shoulder'};
  // W.316: the NEAR arm floor is the drawnheadarm clearance: pen <= 0.03 m
  // with the head radius 0.112 and the arm capsule radius 0.034 -> the head
  // centre to the near-arm bone chord must be >= 0.116 m (was 0.013).
  const armN=Math.min(segD(head,g.shN,g.elN),segD(head,g.elN,g.haN));
  if(armN<armMin) return {ok:false,reason:'armN'};
  const armF=Math.min(segD(head,g.shF,g.elF),segD(head,g.elF,g.haF));
  if(armF<0.01+0.003*margin) return {ok:false,reason:'armF'};
  // invert crown: head below pelvis >=0.62 + margin in 0.6286..0.8082 (CLK=.898)
  if(tp>=0.70*0.898-1e-9&&tp<=0.90*0.898+1e-9){
    const hipMid={x:(g.hipN.x+g.hipF.x)/2,y:(g.hipN.y+g.hipF.y)/2};
    if(hipMid.y-head.y < 0.62+0.004) return {ok:false,reason:'crownUnder'};
  }
  // bodycheck reads head and neck against the pole's held branch: press
  // head <= -0.12 and neck <= -0.02; invert head <= 1.08 and neck <= 1.12.
  const RNc=0.169,RHc=0.232;
  const nd=Math.hypot(ox,oy);
  const na=(RNc*RNc-RHc*RHc+nd*nd)/(2*nd);
  const nhh=Math.sqrt(Math.max(0,RNc*RNc-na*na));
  const nbx=ox*(na/nd), nby=oy*(na/nd);
  // the same branch w281plan keys use: cross(offset, neck) >= 0
  const neck={x:g.chest.x+nbx+(-oy/nd)*nhh,y:g.chest.y+nby+(ox/nd)*nhh};
  if(tp<=0.45+1e-9&&tp>=0.32-1e-9){
    if(g.pole){
      const hx=nearX(g.pole,head.y,g.handX); if(hx!==null && head.x-hx>-0.12-0.003*margin) return {ok:false,reason:'pressPole'};
      const nx=nearX(g.pole,neck.y,g.handX); if(nx!==null && neck.x-nx>-0.02-0.003*margin) return {ok:false,reason:'pressNeck'};
    }
  }
  if(tp>=0.47-1e-9&&tp<=0.92+1e-9){
    if(g.pole){
      const hx=nearX(g.pole,head.y,g.handX); if(hx!==null && head.x-hx>1.08-0.003*margin) return {ok:false,reason:'invPole'};
      const nx=nearX(g.pole,neck.y,g.handX); if(nx!==null && neck.x-nx>1.12-0.003*margin) return {ok:false,reason:'invNeck'};
    }
  }
  // pike release band (pikecheck samples 0.96/0.98/1.00; keep every row near it clear)
  if(false && tp>=0.945-1e-9&&tp<=1.005+1e-9){
    const hipMid={x:(g.hipN.x+g.hipF.x)/2,y:(g.hipN.y+g.hipF.y)/2};
    const ang=(kn:V)=>{const a={x:head.x-hipMid.x,y:head.y-hipMid.y},b={x:kn.x-hipMid.x,y:kn.y-hipMid.y};const c=(a.x*b.x+a.y*b.y)/((Math.hypot(a.x,a.y)*Math.hypot(b.x,b.y))||1);return Math.acos(Math.max(-1,Math.min(1,c)))*180/Math.PI;};
    if(ang(g.knN)<160.2||ang(g.knF)<160.2) return {ok:false,reason:'pikeRel'};
  }
  return {ok:true};
};
if(process.argv[1]?.endsWith('w281geom.ts')){
  const rows=collectGeo();
  console.log('rows',rows.length,'t',rows[0].t.toFixed(4),rows[rows.length-1].t.toFixed(4));
  // test solver path feasibility
  let bad=0;
  for(const g of rows){const r=checkOffset(g,g.solverOx,g.solverOy,1); if(!r.ok){bad++; if(bad<20) console.log('solver infeasible',g.t.toFixed(4),r.reason);}}
  console.log('solver infeasible rows',bad);
  // for selected times print feasible radial/angular components on 4deg/0.001 grid
  const sampleT=[0.40,0.43,0.45,0.47,0.50,0.53,0.56,0.60,0.63,0.66,0.70,0.75,0.80,0.83,0.86,0.89,0.92,0.95,0.98,1.01,1.04,1.07];
  for(const st of sampleT){
    const g=rows.reduce((a,b)=>Math.abs(b.t-st)<Math.abs(a.t-st)?b:a);
    let ok=0,tot=0; let sx=0,sy=0;
    // sample polar R 0.08..0.40 step .002? angle 2 deg
    const grid:string[]=[];
    for(let ri=0;ri<20;ri++){
      const R=0.08+ri*0.016;
      let line='';
      for(let ai=0;ai<36;ai++){
        const a=-Math.PI+ai*Math.PI/18; // -180..170
        const ox=Math.cos(a)*R,oy=Math.sin(a)*R;
        const r=checkOffset(g,ox,oy,1);
        line+=r.ok?'.':(r.reason==='hand'?'h':r.reason==='capsule'?'C':r.reason==='torso'?'T':r.reason==='shoulder'?'S':r.reason==='arm'?'A':r.reason==='crownUnder'?'U':r.reason==='pressPole'?'P':r.reason==='invPole'?'I':'x');
        if(r.ok){ok++;sx+=ox;sy+=oy;}
        tot++;
      }
      grid.push('R'+R.toFixed(2)+' '+line);
    }
    console.log(`\nt=${g.t.toFixed(4)} solver offset (${g.solverOx.toFixed(3)},${g.solverOy.toFixed(3)}) feas ${ok}/${tot}`);
    if(process.argv.includes('--grid')) console.log(grid.join('\n'));
  }
}
