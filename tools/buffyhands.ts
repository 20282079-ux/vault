import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';
import { polePath, polePointOn } from '../src/pole';

const DT = 1 / 240;
const rows: { st: number; dN: number; dF: number; handN: any; handF: any; poleHand: any; tip: any; bend: number }[] = [];
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swung = false, turned = false;
while (sim.time < 14) {
  sim.step(DT);
  if (sim.stage !== 'pole') continue;
  if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
  if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  const f = sim.frame();
  const j = buildRig(f).j;
  const path = polePath(f.tip, f.poleHand, Math.max(0, f.bend), 96);
  const pd = (p: any) => { let b = Infinity; for (let u = 0; u <= 1.0001; u += 1 / 128) { const q = polePointOn(path, Math.min(1, u)); b = Math.min(b, Math.hypot(p.x - q.x, p.y - q.y)); } return b; };
  rows.push({ st: sim.stageTime, dN: pd(j.handN), dF: pd(j.handF), handN: j.handN, handF: j.handF, poleHand: f.poleHand, tip: f.tip, bend: f.bend });
}
console.log('GRIP_CLOSE_START', (C as any).GRIP_CLOSE_START);
for (const r of rows) {
  if (![0.60, 0.65, 0.68, 0.70, 0.74, 0.77, 0.80, 0.84, 0.90, 0.95].some((t) => Math.abs(r.st - t) < 0.003)) continue;
  console.log(`st ${r.st.toFixed(3)} near ${(r.dN * 100).toFixed(1)}cm far ${(r.dF * 100).toFixed(1)}cm  handN(${r.handN.x.toFixed(2)},${r.handN.y.toFixed(2)}) handF(${r.handF.x.toFixed(2)},${r.handF.y.toFixed(2)}) poleHand(${r.poleHand.x.toFixed(2)},${r.poleHand.y.toFixed(2)}) bend ${r.bend.toFixed(2)}`);
}
const worst = rows.reduce((a, b) => (Math.max(b.dN, b.dF) > Math.max(a.dN, a.dF) ? b : a));
console.log('worst', worst.st.toFixed(3), (worst.dN * 100).toFixed(1), (worst.dF * 100).toFixed(1));
