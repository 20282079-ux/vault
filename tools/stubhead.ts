// W.149: the carried pole's butt stub against the head, frame by frame.
// The stub is the 0.25 m above the top hand (f.poleAbove), drawn back along the
// pole. The auditor measured 0.007 m at run 4.53 in W.147: inside the head's
// 0.11 m radius. This prints the nearest approach in the run and the plant.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const dt = 1 / 240;
let swingDone = false;
let turnDone = false;
let worst = 9, worstT = 0, worstStage = '';
while (sim.time < 6) {
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) { swingDone = true; sim.swing(); }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) { turnDone = true; sim.turn(); }
  }
  sim.step(dt);
  const f = sim.frame();
  const above = f.poleAbove ?? C.POLE_ABOVE;
  if (above < 0.02) continue;
  const r = buildRig(f);
  const head = (r as any).j.head;
  const h = f.poleHand;
  const dx = h.x - f.tip.x, dy = h.y - f.tip.y;
  const n = Math.hypot(dx, dy) || 1;
  const ex = h.x + (dx / n) * above, ey = h.y + (dy / n) * above;
  // distance from the head centre to the segment hand->end
  const vx = ex - h.x, vy = ey - h.y;
  const t = Math.max(0, Math.min(1, ((head.x - h.x) * vx + (head.y - h.y) * vy) / (vx * vx + vy * vy || 1)));
  const px = h.x + vx * t, py = h.y + vy * t;
  const d = Math.hypot(head.x - px, head.y - py);
  if (d < worst) {
    worst = d; worstT = sim.time; worstStage = f.stage;
    (globalThis as any).__diag = `hand ${h.x.toFixed(2)},${h.y.toFixed(2)} head ${head.x.toFixed(2)},${head.y.toFixed(2)} stubEnd ${ex.toFixed(2)},${ey.toFixed(2)} plantT ${(sim as any).plantT().toFixed(2)} pole ${Math.atan2(dy, dx) * 180 / Math.PI} deg above ${above.toFixed(2)}`;
  }
}
console.log(`stub-head nearest ${worst.toFixed(3)} m at ${worstStage} t ${worstT.toFixed(2)}`);
console.log((globalThis as any).__diag);
