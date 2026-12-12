// W.130: THE DRAWN TURN RATE, interval by interval.
// The pitch table is authored in angles; what the eye reads through the swing is
// the rate the drawn body turns. This prints that rate (deg/s) for every 0.02 of
// pole stage time, plus the peak, so a table edit is judged on the rate instead
// of on a downstream joint's step.
// W.135: THE AMPLIFIER, NAMED. src/sim.ts:2122, the `POLE_PITCH.map` in reset().
// Every key >= 127 is compressed into the 166-170 band (end = crossAng/D2R), so
// the authored 117 -> 143 (26 deg per 0.10, 263 deg/s) is drawn as 117 -> 167.5:
// 50.5 deg in 0.0987 s = 512 deg/s, which is this tool's measured peak to the
// digit. Make that remap the identity and the same segment draws 274 deg/s - the
// table's own slope. The peak is a transform of the table, not the table.
//
// Two smaller writers, measured, for the next pass:
//   - src/sim.ts:4573, the `blendFrom` seam blend, adds to the table's rate over
//     the first 0.18 s: halving its gain (STAGE_SEAM_TIME 0.18 -> 0.36) moved the
//     peak -511 -> -506 and shifted it 0.129 -> 0.246.
//   - the late writer is NAMED (W.139): with the table flat AND the pinTh roll at
//     6375 disabled the attitude reads -12.0 and the rate is 0 deg/s through pole
//     0.88-0.90; with the roll on it reads -430 deg/s at 0.850. The earlier 'pinTh
//     changes nothing' test was invalid - the seam's peak hid it.
// W.137: the map at 2122 is now the identity - POLE_PITCH is authored in
// crossing-angle space, all 18 keys including the 1.01/1.07/1.20 tail. The table's
// own slope from 0.10 to 0.56 is 263-307 deg/s, inside the 400 cap by construction.
// W.138: THE ROCK BACK AT THE PLANT WAS TRIED AND BREAKS THE PLANT'S SOLVE.
// Easing the run's lean 9.31 deg into the swing's opening over the last 40% of
// the plant blend (src/sim.ts:2751) lowers the peak to -488 at pole 0.400, but it
// also moves the plant's drawn pose: the hip peak 5.6200 -> 5.6148, the top hand
// 4.907 -> 4.899, posecheck 4 facts -> 8, gripcheck's held jump 0.0098 -> 0.0109
// and its bottom hand 0.034 -> 0.037. A gentler 3 deg rock back reads -489 at
// pole 0.129 with posecheck 7. The coupling is `this.lean`: it is read at 2801
// (the run's drawn up) and exported as the frame's lean at 6303, and the drawn
// root is cm - up*0.1, so any rock back moves the whole drawn body. plantLean()
// (2520) takes no argument and only COMPUTES a lean from the box geometry.
// What still reads -511 is NOT the table: it is the stage-seam blend at
// src/sim.ts:4573, which chases the moving target over STAGE_SEAM_TIME.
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
