// W.130: THE DRAWN TURN RATE, interval by interval.
// The pitch table is authored in angles; what the eye reads through the swing is
// the rate the drawn body turns. This prints that rate (deg/s) for every 0.02 of
// pole stage time, plus the peak, so a table edit is judged on the rate instead
// of on a downstream joint's step.
// W.134: WHAT THIS TOOL SETTLED (three diagnostics on the 263 vs 409 gap).
//  1. The table IS the writer in the swing. With every POLE_PITCH value set to
//     12 the drawn attitude reads -12.0 exactly and the rate is 0 deg/s from
//     pole 0.50 to 0.61. Nothing hidden rewrites `up` there.
//  2. The stage seam blend at src/sim.ts:4573 (`blendFrom` -> `u`, k =
//     smooth(stageTime / STAGE_SEAM_TIME)) is NOT the amplifier: halving its
//     gain (STAGE_SEAM_TIME 0.18 -> 0.36) moved the peak -511 -> -506 and only
//     shifted it, 0.129 -> 0.246.
//  3. The pinTh roll at src/sim.ts:6378 (a post-frame rotation of f.up/f.fwd,
//     settling from 0.86) is NOT it either: disabling it leaves the peak at
//     -511 at pole 0.129.
// What is left is the reader's own clock, src/sim.ts:3101: the table is read at
// t / clockK, and if clockK or the stage clock is not 1:1 with phaseTime, the
// printed phase of a rate sample is not the phase the rate belongs to. The
// 263 -> 409 gap is unresolved; do not re-time the table again until that clock
// is measured directly.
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
