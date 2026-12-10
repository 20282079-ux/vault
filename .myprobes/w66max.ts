import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; let pn: any = null, pf: any = null; let mn = 0, mf = 0, tn = 0, tf = 0;
while (sim.stage === 'run' && i++ < 240 * 20) {
  const f: any = sim.frame(); const j: any = buildRig(f).j;
  if (pn) { const d = Math.hypot(j.ankleN.x - pn.x, j.ankleN.y - pn.y); if (d > mn) { mn = d; tn = sim.stageTime; } }
  if (pf) { const d = Math.hypot(j.ankleF.x - pf.x, j.ankleF.y - pf.y); if (d > mf) { mf = d; tf = sim.stageTime; } }
  pn = { x: j.ankleN.x, y: j.ankleN.y }; pf = { x: j.ankleF.x, y: j.ankleF.y };
  sim.step(1 / 240);
}
console.log(`near max ${mn.toFixed(3)} m/frame(240Hz) at ${tn.toFixed(2)}  -> 60fps ${(mn*4).toFixed(3)}`);
console.log(`far  max ${mf.toFixed(3)} m/frame(240Hz) at ${tf.toFixed(2)}  -> 60fps ${(mf*4).toFixed(3)}`);
