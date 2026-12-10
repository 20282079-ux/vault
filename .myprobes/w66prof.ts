import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; const rows: string[] = []; let prev: any = null;
while (sim.stage === 'run' && i++ < 240 * 20) {
  if (sim.stageTime > 4.47 && sim.stageTime < 4.60) {
    const f: any = sim.frame(); const j: any = buildRig(f).j;
    const d = prev ? Math.hypot(j.ankleN.x - prev.x, j.ankleN.y - prev.y) : 0;
    rows.push(`t ${sim.stageTime.toFixed(3)} ank ${j.ankleN.x.toFixed(2)} ${j.ankleN.y.toFixed(2)} d240 ${d.toFixed(3)} v ${(d*240).toFixed(1)} planted ${f.footNear.planted}`);
    prev = { x: j.ankleN.x, y: j.ankleN.y };
  }
  sim.step(1 / 240);
}
console.log(rows.join('\n'));
