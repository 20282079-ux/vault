// W.107/W.108 probe: the far hand's fold path, the air's 1.44-1.52 hands and
// the first land frames. Walks the renderer's own chain.
import { C, VaultSim, matDentProfile } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
type V = { x: number; y: number };

const dir = (e: V, s: V): V => {
  const dx = e.x - s.x; const dy = e.y - s.y; const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};

const sim = new VaultSim();
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swing = false, turn = false;
let prev: any;
let prevStage: string | undefined;
let prevFrame: any;
let prevJoints: Record<string, V> | undefined;
let seamRef: any;
const rows: { t: number; stage: string; j: ReturnType<typeof buildRig>['j']; far?: V; near?: V; root: V; up: V; dent: number }[] = [];
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(DT);
  if (sim.stage === 'done') break;
  const fr = sim.frame();
  if (prevStage !== undefined && prevStage !== fr.stage && prevJoints && prevFrame) {
    seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
  }
  const j = prev ? buildRig(fr, { ...prev, seam: seamRef }).j : buildRig(fr).j;
  prevJoints = j as unknown as Record<string, V>;
  prevFrame = { stage: fr.stage, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl };
  prevStage = fr.stage;
  prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
  if (fr.stage === 'air' || fr.stage === 'land') rows.push({ t: sim.stageTime, stage: fr.stage, j, far: fr.handFreeFar, near: fr.handFreeNear, root: fr.root, up: fr.up, dent: fr.matDent });
}

const pick = (stage: string, t: number) => rows.reduce((a, b) => (b.stage === stage && Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), rows[0]);
const off = (r: (typeof rows)[0], h: V): number => Math.abs((h.x - r.root.x) * r.up.y - (h.y - r.root.y) * r.up.x);
const surfAt = (r: (typeof rows)[0], x: number): number => C.MAT_TOP - (r.dent > 0 ? r.dent * matDentProfile(x - r.root.x) : 0);

console.log('--- air 1.46-1.52');
for (const t of [1.46, 1.48, 1.49, 1.50, 1.52]) {
  const r = pick('air', t); const j = r.j;
  console.log(`${r.t.toFixed(3)}  N (${j.handN.x.toFixed(2)},${j.handN.y.toFixed(2)}) shN (${j.shoulderN.x.toFixed(2)},${j.shoulderN.y.toFixed(2)}) span ${Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y).toFixed(2)} off ${off(r, j.handN).toFixed(2)}  F (${j.handF.x.toFixed(2)},${j.handF.y.toFixed(2)}) span ${Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y).toFixed(2)} off ${off(r, j.handF).toFixed(2)}  up (${r.up.x.toFixed(2)},${r.up.y.toFixed(2)})`);
}
console.log('--- air 2.24-2.26');
for (const t of [2.22, 2.24, 2.25, 2.26]) {
  const r = pick('air', t); const j = r.j;
  console.log(`${r.t.toFixed(3)}  N span ${Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y).toFixed(3)} hand (${j.handN.x.toFixed(2)},${j.handN.y.toFixed(2)})  F span ${Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y).toFixed(3)}`);
}
console.log('--- land 0.00-0.08 (spans and the pad point)');
for (let t = 0.0; t <= 0.081; t += 0.02) {
  const r = pick('land', t); const j = r.j;
  const pts: [string, number][] = [
    ['crown', j.head.y + r.up.y * 0.1], ['pelvis', j.pelvis.y], ['chest', j.chest.y],
    ['hipN', j.hipN.y], ['hipF', j.hipF.y], ['handN', j.handN.y], ['handF', j.handF.y],
    ['toeN', j.toeN.y], ['toeF', j.toeF.y], ['kneeN', j.kneeN.y], ['kneeF', j.kneeF.y],
  ];
  const lowest = pts.sort((a, b) => a[1] - b[1]);
  console.log(`${r.t.toFixed(3)}  N span ${Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y).toFixed(3)} (${j.handN.x.toFixed(2)},${j.handN.y.toFixed(2)})  F span ${Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y).toFixed(3)} (${j.handF.x.toFixed(2)},${j.handF.y.toFixed(2)})  low ${lowest[0][0]} ${lowest[0][1].toFixed(2)}  head (${j.head.x.toFixed(2)},${j.head.y.toFixed(2)})  head-hand ${Math.min(Math.hypot(j.handN.x - j.head.x, j.handN.y - j.head.y), Math.hypot(j.handF.x - j.head.x, j.handF.y - j.head.y)).toFixed(3)}`);
}
console.log('--- land 0.44-0.66 (fold)');
for (let t = 0.44; t <= 0.661; t += 0.02) {
  const r = pick('land', t); const j = r.j;
  console.log(`${r.t.toFixed(3)}  farT ${r.far ? `(${r.far.x.toFixed(2)},${r.far.y.toFixed(2)})` : '-'}  farD (${j.handF.x.toFixed(2)},${j.handF.y.toFixed(2)}) elbF (${j.elbowF.x.toFixed(2)},${j.elbowF.y.toFixed(2)})  nearD (${j.handN.x.toFixed(2)},${j.handN.y.toFixed(2)})  gap ${Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y).toFixed(3)}  handF-surf ${(j.handF.y - surfAt(r, j.handF.x)).toFixed(2)}`);
}
let stepMax = { d: 0, at: 0, k: '' };
for (let i = 4; i < rows.length; i++) {
  const r = rows[i]; const p = rows[i - 4];
  if (r.stage !== 'land' || r.t < 0.04 || r.t > 0.62) continue;
  for (const k of ['handF', 'elbowF', 'handN', 'elbowN'] as const) {
    const d = Math.hypot(r.j[k].x - p.j[k].x, r.j[k].y - p.j[k].y);
    if (d > stepMax.d) stepMax = { d, at: r.t, k };
  }
}
console.log(`worst 60 Hz step ${stepMax.d.toFixed(3)} (${stepMax.k} at ${stepMax.at.toFixed(2)})`);
