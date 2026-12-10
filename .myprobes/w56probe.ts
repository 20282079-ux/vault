import { C, VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; const rows: string[] = []; let t0 = 2.5;
while (sim.stage === 'run' && i++ < 240 * 20) {
  if (sim.stageTime >= t0) {
    const f = sim.frame(); const r = buildRig(f); const j: any = r.j;
    const fy = (p: any) => (typeof p?.y === 'number' ? p.y : NaN);
    rows.push([sim.stageTime.toFixed(3), fy(j.pelvis).toFixed(3), Math.min(fy(j.ankleN), fy(j.ankleF)).toFixed(3),
      fy(j.ankleN).toFixed(3), fy(j.ankleF).toFixed(3), fy(j.kneeN).toFixed(3), fy(j.kneeF).toFixed(3),
      fy(j.toeN), fy(j.toeF)].map(String).join('\t'));
    t0 += 1 / 60;
  }
  sim.step(1 / 240);
}
console.log('t\tpelvis\tanMin\tanN\tanF\tkneeN\tkneeF');
console.log(rows.join('\n'));
