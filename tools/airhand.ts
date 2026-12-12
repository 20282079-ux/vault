// W.152: the air's free hand against the head: the closest frame, and the
// shoulder, hand, elbow, chord and angle there.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const dt = 1 / 240;
let swingDone = false, turnDone = false;
let best = 9, at = 0, diag = '';
while (sim.time < 9.5) {
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) { swingDone = true; sim.swing(); }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) { turnDone = true; sim.turn(); }
  }
  sim.step(dt);
  const f = sim.frame();
  if (f.stage !== 'air') { if (f.stage === 'land') break; continue; }
  if (f.phaseTime > 0.85) continue;
  const r = buildRig(f) as any;
  const j = r.j;
  for (const key of ['handN', 'handF'] as const) {
    const h = j[key], head = j.head, el = j[key === 'handN' ? 'elbowN' : 'elbowF'], sh = j[key === 'handN' ? 'shoulderN' : 'shoulderF'];
    const d = Math.hypot(h.x - head.x, h.y - head.y);
    if (d < best) {
      best = d; at = f.phaseTime;
      const a1 = { x: sh.x - el.x, y: sh.y - el.y };
      const a2 = { x: h.x - el.x, y: h.y - el.y };
      const ang = Math.acos(Math.max(-1, Math.min(1, (a1.x * a2.x + a1.y * a2.y) / (Math.hypot(a1.x, a1.y) * Math.hypot(a2.x, a2.y))))) * 180 / Math.PI;
      diag = `${key} sh ${sh.x.toFixed(2)},${sh.y.toFixed(2)} hand ${h.x.toFixed(2)},${h.y.toFixed(2)} head ${head.x.toFixed(2)},${head.y.toFixed(2)} chord ${Math.hypot(h.x - sh.x, h.y - sh.y).toFixed(3)} elbow ${ang.toFixed(1)}`;
    }
  }
}
console.log(`closest centre ${best.toFixed(3)} at air ${at.toFixed(3)} (surface ${(best - 0.11).toFixed(3)})`);
console.log(diag);
