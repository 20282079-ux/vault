import { C, VaultSim } from '../src/sim';
const sim = new VaultSim();
sim.reset(); sim.runQ = 1; sim.plantQ = 1; sim.onStrideCycle = null;
let swing = false, turn = false;
const DT = 1 / 240;
let prevF: any = null;
const rows: string[] = [];
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(DT);
  if (sim.stage === 'done') break;
  const fr = sim.frame() as any;
  if (fr.stage === 'air' && fr.phaseTime > 0.90 && fr.phaseTime < 1.12) {
    const f = fr.handFreeFar;
    const d = prevF ? Math.hypot(f.x - prevF.x, f.y - prevF.y) : 0;
    rows.push(`t ${fr.phaseTime.toFixed(4)} far (${f.x.toFixed(3)},${f.y.toFixed(3)}) step ${d.toFixed(3)}`);
  }
  if (fr.stage === 'air') prevF = fr.handFreeFar;
}
console.log(rows.join('\n'));
