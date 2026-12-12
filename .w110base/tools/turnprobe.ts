import { C, VaultSim } from '../src/sim';
const FRAME = 1 / 60;
const D = 180 / Math.PI;

const sim = new VaultSim();
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swingDone = false, turnDone = false;
let prevAng: number | null = null;
let guard = 0;
const rows: string[] = [];
while (sim.stage !== 'done' && guard++ < 6000) {
  sim.step(FRAME);
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) { swingDone = true; sim.swing(); }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) { turnDone = true; sim.turn(); }
  }
  const f = sim.frame();
  const ang = Math.atan2(f.up.x, f.up.y) * D;
  const step = prevAng === null ? 0 : ang - prevAng;
  if (sim.stage === 'pole') {
    rows.push(`${sim.stageTime.toFixed(3)} up.y ${f.up.y.toFixed(2)} ang ${ang.toFixed(1).padStart(7)} step ${step.toFixed(1).padStart(6)} front ${f.front.toFixed(2).padStart(5)} twist ${f.twist.toFixed(2).padStart(5)} sw ${swingDone ? 'Y' : 'n'} tu ${turnDone ? 'Y' : 'n'} rootY ${f.root.y.toFixed(2)}`);
  }
  prevAng = ang;
}
console.log(`SWING_IDEAL ${C.SWING_IDEAL.toFixed(3)} TURN_IDEAL ${C.TURN_IDEAL.toFixed(3)}`);
for (const r of rows) console.log(r);
