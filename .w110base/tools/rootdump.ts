import { C, VaultSim } from '../src/sim';
const FRAME=1/60; const sim=new VaultSim(); sim.reset(); sim.runQ=1; sim.plantQ=1;
let sw=false,tu=false; let prev:any=null; let guard=0; const out:string[]=[];
while (sim.stage!=='done' && guard++<4000){
  sim.step(FRAME);
  if (sim.stage==='pole'){ if(!sw&&sim.stageTime>=C.SWING_IDEAL){sw=true;sim.swing();} if(!tu&&sim.stageTime>=C.TURN_IDEAL){tu=true;sim.turn();} }
  const f:any=sim.frame();
  if (sim.time>5.28 && sim.time<5.75) out.push(`${sim.time.toFixed(3)} st=${sim.stageTime.toFixed(2)} x=${f.root.x.toFixed(3)} y=${f.root.y.toFixed(3)} dx=${(f.root.x-prev.x).toFixed(3)} dy=${(f.root.y-prev.y).toFixed(3)} up=${(Math.atan2(-f.up.x,f.up.y)*180/Math.PI).toFixed(1)}`);
  prev={x:f.root.x,y:f.root.y};
}
console.log(out.join('\n'));
