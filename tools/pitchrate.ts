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
//   - with the table flattened to a constant the rate is 0 deg/s through the
//     swing but a -430 deg/s remains at pole 0.850, so one late writer is still
//     unnamed (it is not the pinTh roll at 6378: disabling that changes nothing).
// W.136: THE IDENTITY WAS TRIED AND IT MOVES THE POSE. Re-authoring the keys at
// the values the map produces (end = crossAng = 162.250 deg: 143 -> 165.13,
// 168.5 -> 169.73, 169.3 -> 169.87, 169.8 -> 169.96, 156 -> 167.48) and making
// the map the identity moved the drawn hip peak 5.6200 -> 5.6167 m and posecheck
// from 4 facts to 10, with the head-spine fact changing at the crossing. So the
// map is not a relabelling: it also carries the crossing relation (pitchEnd =
// crossAng at 2114). Reverted. The identity needs the map's *other* readers
// understood first - do not re-time the keys until then.
// Do not re-time POLE_PITCH again until 2122 is authored in crossed-angle space:
// every hand-keyed edit is doubled on its way to the screen.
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
