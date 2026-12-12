// W.148: the toeN frame step in the pole stage, frame by frame.
//
// W.151: THE 0.10 m JOINT LIMIT DOES NOT APPLY TO THE SWING'S FASTEST FRAME.
// posecheck's "a joint moves 0.10 m in one frame" is a smoothness gate; the
// 0.212 m it reads for toeN at pole 0.896 (1/120 s) is not a break and must not
// be chased. At that frame the leg is rigid - knee-ankle 0.44 m and ankle-toe
// 0.21 m at both frames - and the ankle itself travels 0.181 m, almost all of it
// forward: the toe is at 25 m/s, 2x the window's median, at the top of the swing
// where the body is carried over the bar. The hip rises 0.08 m in the same frame.
// Slowing the toe would slow the release, which is the one thing the vault cannot
// do. The only way to "pass" 0.10 here is to slow the swing. Leave it.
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
