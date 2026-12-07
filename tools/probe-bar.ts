// Probe: the drawn body's clearance at the bar's plane, frame by frame.
// Answers "how much can the drawn pelvis move before the plane gate bites".
import { C, VaultSim, clearancePoints } from '../src/sim';

const FRAME = 1 / 60;
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swingDone = false;
let turnDone = false;
let guard = 0;
const rows: { t: number; stage: string; st: number; root: { x: number; y: number }; clear: number; key: string; x: number }[] = [];
while (sim.stage !== 'done' && guard++ < 4000) {
  sim.step(FRAME);
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) { swingDone = true; sim.swing(); }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) { turnDone = true; sim.turn(); }
  }
  const f = sim.frame();
  // the closest any drawn point comes to the bar's plane while it is within the
  // bar's own x band (the same crossing check checkBar uses)
  let best = 99;
  let key = '';
  let at = 0;
  for (const p of clearancePoints(f)) {
    if (Math.abs(p.x - C.BAR_X) < 0.12) {
      const c = p.y - p.r - C.BAR_H;
      if (c < best) { best = c; key = p.key; at = p.x; }
    }
  }
  rows.push({ t: sim.time, stage: sim.stage, st: sim.stageTime, root: { ...f.root }, clear: best, key, x: at });
}
const hit = rows.filter((r) => r.clear < 90);
console.log('frames with a drawn point at the bar plane:', hit.length);
console.log('    t      stage st    root x   root y   clear  part');
let min = 99, minRow = hit[0];
for (const r of hit) {
  if (r.clear < min) { min = r.clear; minRow = r; }
  console.log(`${r.t.toFixed(3)} ${r.stage.padEnd(5)} ${r.st.toFixed(2)} ${r.root.x.toFixed(3)} ${r.root.y.toFixed(3)} ${r.clear.toFixed(3)} ${r.key}`);
}
console.log(`\nmin clearance ${min.toFixed(3)} m at t ${minRow?.t.toFixed(3)} (${minRow?.stage} st ${minRow?.st.toFixed(2)}), part ${minRow?.key}, root y ${minRow?.root.y.toFixed(3)}`);
