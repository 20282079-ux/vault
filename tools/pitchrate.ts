// W.130: THE DRAWN TURN RATE, interval by interval.
// The pitch table is authored in angles; what the eye reads through the swing is
// the rate the drawn body turns. This prints that rate (deg/s) for every 0.02 of
// pole stage time, plus the peak, so a table edit is judged on the rate instead
// of on a downstream joint's step.
import { VaultSim, C } from '../src/sim';

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const dt = 1 / 240;
let swingDone = false;
let turnDone = false;
let prev: number | null = null;
let peak = 0;
let peakT = 0;
const rows: string[] = [];
let nextPrint = 0.50;

while (sim.time < 7.2) {
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) {
      swingDone = true;
      sim.swing();
    }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) {
      turnDone = true;
      sim.turn();
    }
  }
  sim.step(dt);
  const f = sim.frame();
  if (f.stage !== 'pole') continue;
  const ph = f.phaseTime;
  const att = Math.atan2(f.up.x, f.up.y) * 180 / Math.PI;
  if (prev !== null) {
    let d = att - prev;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    const rate = d / dt;
    if (Math.abs(rate) > Math.abs(peak)) {
      peak = rate;
      peakT = ph;
    }
    if (ph >= nextPrint && ph >= 0.50 && ph <= 0.92) {
      rows.push(`pole ${ph.toFixed(2)}  att ${att.toFixed(1)}  rate ${rate.toFixed(0)} deg/s`);
      nextPrint = ph + 0.02;
    }
  }
  prev = att;
}

for (const r of rows) console.log(r);
console.log(`PEAK ${peak.toFixed(0)} deg/s at pole ${peakT.toFixed(3)}`);
