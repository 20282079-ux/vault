
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; const rows: string[] = []; let t0 = 2.50;
function flex(h:any,k:any,a:any){
  const x = Math.atan2(k.x-h.x, -(k.y-h.y)), y = Math.atan2(a.x-k.x, -(a.y-k.y));
  return Math.abs(y-x)*180/Math.PI;
}
while (sim.stage === 'run' && i++ < 240*20) {
  if (sim.stageTime >= t0) {
    const f = sim.frame(); const r = buildRig(f); const j: any = r.j;
    rows.push([sim.stageTime.toFixed(3),
      (j.handN.x-j.pelvis.x).toFixed(3), j.handN.y.toFixed(3),
      (j.handF.x-j.pelvis.x).toFixed(3), j.handF.y.toFixed(3),
      flex(j.shoulderN,j.elbowN,j.handN).toFixed(0), flex(j.shoulderF,j.elbowF,j.handF).toFixed(0),
      (j.shoulderN.x-j.pelvis.x).toFixed(3), (j.shoulderN.y-j.pelvis.y).toFixed(3)].join('\t'));
    t0 += 1/60;
  }
  sim.step(1/240);
}
console.log('t\thandNx-rel\thandNy\thandFx-rel\thandFy\telbowN\telbowF\tshNx-rel\tshNy-rel');
console.log(rows.slice(0,26).join('\n'));
