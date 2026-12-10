import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; let prev: any = null; const rows: string[] = [];
while (sim.stage === 'run' && i++ < 240 * 20) {
  const f: any = sim.frame(); const j: any = buildRig(f).j;
  if (sim.stageTime > 3.7 && sim.stageTime < 4.05) {
    const a = j.ankleN;
    const d = prev ? Math.hypot(a.x - prev.x, a.y - prev.y) : 0;
    rows.push(`t ${sim.stageTime.toFixed(3)} ank ${a.x.toFixed(3)} ${a.y.toFixed(3)} d ${d.toFixed(3)} planted ${f.footNear.planted}`);
  }
  prev = { x: j.ankleN.x, y: j.ankleN.y };
  sim.step(1 / 240);
}
console.log(rows.join('\n'));
