import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; const rows: string[] = [];
while (sim.stage === 'run' && i++ < 240 * 20) {
  if (sim.stageTime >= 2.885 && sim.stageTime <= 3.00) {
    const f: any = sim.frame(); const j: any = buildRig(f).j;
    rows.push(`${sim.stageTime.toFixed(4)} N:${f.footNear.planted?1:0} F:${f.footFar.planted?1:0} hipN ${j.hipN.x.toFixed(3)} ${j.hipN.y.toFixed(3)} ankN ${j.ankleN.x.toFixed(3)} ${j.ankleN.y.toFixed(3)} ch ${Math.hypot(j.ankleN.x-j.hipN.x,j.ankleN.y-j.hipN.y).toFixed(3)} tgt ${f.footNear.x.toFixed(3)} chF ${Math.hypot(j.ankleF.x-j.hipF.x,j.ankleF.y-j.hipF.y).toFixed(3)}`);
  }
  sim.step(1 / 240);
}
console.log(rows.join('\n'));
