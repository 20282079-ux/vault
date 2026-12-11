// W.110 probe: the near/far elbow holds on the mat (fallarmcheck's own walk).
import { C, VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
type V = { x: number; y: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
const len = (a: V): number => Math.hypot(a.x, a.y);
const bendOf = (S: V, E: V, H: V): number => {
  const u = sub(S, E);
  const v = sub(H, E);
  return 180 - (Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (len(u) * len(v) || 1)))) * 180) / Math.PI;
};
const sim = new VaultSim();
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swing = false, turn = false;
const rows: { t: number; n: number; f: number }[] = [];
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(DT);
  if (sim.stage === 'done') break;
  if (sim.stage !== 'land') continue;
  const j = buildRig(sim.frame()).j;
  rows.push({ t: sim.stageTime, n: bendOf(j.shoulderN, j.elbowN, j.handN), f: bendOf(j.shoulderF, j.elbowF, j.handF) });
  if (sim.stageTime > 0.09 && sim.stageTime < 0.11) console.log(`  handF ${sim.stageTime.toFixed(4)} (${j.handF.x.toFixed(3)},${j.handF.y.toFixed(3)}) f.handFreeFar (${sim.frame().handFreeFar?.x.toFixed(3)},${sim.frame().handFreeFar?.y.toFixed(3)}) root (${sim.frame().root.x.toFixed(3)},${sim.frame().root.y.toFixed(3)})`);
}
const hold = (k: 'n' | 'f'): { dur: number; at: number; lo: number; hi: number } => {
  let best = { dur: 0, at: 0, lo: 0, hi: 0 };
  for (let i = 0; i < rows.length; i++) {
    let lo = rows[i][k], hi = rows[i][k];
    for (let j = i + 1; j < rows.length; j++) {
      lo = Math.min(lo, rows[j][k]);
      hi = Math.max(hi, rows[j][k]);
      if (hi - lo > 2) break;
      if (rows[j].t - rows[i].t > best.dur) best = { dur: rows[j].t - rows[i].t, at: rows[i].t, lo, hi };
    }
  }
  return best;
};
for (const k of ['n', 'f'] as const) {
  const h = hold(k);
  console.log(`${k}: hold ${h.dur.toFixed(3)} s from land ${h.at.toFixed(3)} (band ${h.lo.toFixed(1)}..${h.hi.toFixed(1)})`);
}
for (const r of rows) if (r.t <= 0.08) console.log(`  ${r.t.toFixed(4)} n ${r.n.toFixed(1)} f ${r.f.toFixed(1)}`);
let worst = { d: 0, t: 0, k: '' };
for (let i = 1; i < rows.length; i++) {
  for (const k of ['n', 'f'] as const) {
    const d = Math.abs(rows[i][k] - rows[i - 1][k]);
    if (d > worst.d) worst = { d, t: rows[i].t, k };
  }
}
console.log(`step ${worst.d.toFixed(2)} deg at land ${worst.t.toFixed(3)} (${worst.k})`);
