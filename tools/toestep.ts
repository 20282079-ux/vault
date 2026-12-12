// W.148: the toeN frame step in the pole stage, frame by frame.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const dt = 1 / 120;
let swingDone = false;
let turnDone = false;
let prev: any = null;
let worst = 0;
let worstT = 0;
while (sim.time < 8.2) {
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) { swingDone = true; sim.swing(); }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) { turnDone = true; sim.turn(); }
  }
  sim.step(dt);
  const f = sim.frame();
  const r = buildRig(f);
  const j: any = (r as any).j;
  const p = { stage: f.stage, t: f.phaseTime, toeN: j.toeN, ankleN: j.ankleN, kneeN: j.kneeN, hipN: j.hipN, pelvis: j.pelvis };
  if (prev && f.stage === 'pole' && prev.stage === 'pole') {
    const dHip = Math.hypot(p.pelvis.x - prev.pelvis.x, p.pelvis.y - prev.pelvis.y);
    const d = Math.hypot(p.toeN.x - prev.toeN.x, p.toeN.y - prev.toeN.y);
    if (d > worst) { worst = d; worstT = p.t; }
    if (d > 0.12) console.log(`pole ${p.t.toFixed(3)} dToe ${d.toFixed(3)} toeN ${p.toeN.x.toFixed(3)},${p.toeN.y.toFixed(3)} ankN ${p.ankleN.x.toFixed(3)},${p.ankleN.y.toFixed(3)} kneeN ${p.kneeN.x.toFixed(3)},${p.kneeN.y.toFixed(3)} hip ${p.pelvis.x.toFixed(3)},${p.pelvis.y.toFixed(3)} dHip ${dHip.toFixed(3)}`);
  }
  prev = p;
  if (f.stage === 'air' && f.phaseTime > 0.1) break;
}
console.log(`worst ${worst.toFixed(3)} at pole ${worstT.toFixed(3)}`);
