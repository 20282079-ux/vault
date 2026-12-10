import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; const rows: string[] = [];
while (sim.stage === 'run' && i++ < 240 * 20) {
  if (sim.stageTime >= 2.55 && sim.stageTime <= 2.95) {
    const f = sim.frame(); const r: any = buildRig(f); const j = r.j;
    rows.push([sim.stageTime.toFixed(4),
      f.footNear?.planted ? 'N' : '-', f.footFar?.planted ? 'F' : '-',
      'ankN', j.ankleN.x.toFixed(3), j.ankleN.y.toFixed(3),
      'ankF', j.ankleF.x.toFixed(3), j.ankleF.y.toFixed(3),
      'hip', j.pelvis.x.toFixed(3), j.pelvis.y.toFixed(3),
      'tgtN', (f.footNear ? f.footNear.x.toFixed(3) : 'x'),
      'tgtF', (f.footFar ? f.footFar.x.toFixed(3) : 'x'),
    ].join(' '));
  }
  sim.step(1 / 240);
}
console.log(rows.join('\n'));
