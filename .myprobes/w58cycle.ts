import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim=new VaultSim(); sim.reset(); sim.runQ=1; sim.plantQ=1;
const out:string[]=[]; let i=0;
while(sim.stage==='run'&&i++<240*20){ if(sim.stageTime>=2.75&&sim.stageTime<=3.20){const j:any=buildRig(sim.frame()).j;
 const p=j.pelvis;
 out.push([sim.stageTime.toFixed(3), p.x.toFixed(2), p.y.toFixed(3),
  (j.ankleN.x-p.x).toFixed(2), j.ankleN.y.toFixed(3), j.toeN.y.toFixed(3),
  (j.ankleF.x-p.x).toFixed(2), j.ankleF.y.toFixed(3), j.toeF.y.toFixed(3)].join('\t'));}
 sim.step(1/240);}
console.log('t\tbodyX\thipY\tankNx-rel\tankNy\ttoeNy\tankFx-rel\tankFy\ttoeFy');
console.log(out.join('\n'));
