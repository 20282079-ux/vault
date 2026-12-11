// W.110 probe: the drawn arms through the land, with the surface at each joint.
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
let prev: { n: V; f: V; dn?: V; df?: V } | undefined;
const rows: { t: number; j: ReturnType<typeof buildRig>['j']; dent: number; root: V }[] = [];
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(DT);
  if (sim.stage === 'done') break;
  const fr = sim.frame();
  const j = buildRig(fr, prev).j;
  prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
  if (fr.stage === 'land') rows.push({ t: sim.landT, j, dent: fr.matDent, root: fr.root });
}
const surf = (r: (typeof rows)[0], x: number): number => C.MAT_TOP - (r.dent > 0 ? r.dent * matDentProfile(x - r.root.x) : 0);
const bendOf2 = (s: V, e: V, h: V): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};
let worst = { d: 0, t: 0, k: '' };
for (let i = 1; i < rows.length; i++) {
  const a = rows[i - 1].j, b = rows[i].j;
  for (const k of ['n', 'f'] as const) {
    const d = Math.abs(bendOf2(b[`shoulder${k === 'n' ? 'N' : 'F'}`], b[`elbow${k === 'n' ? 'N' : 'F'}`], b[`hand${k === 'n' ? 'N' : 'F'}`]) - bendOf2(a[`shoulder${k === 'n' ? 'N' : 'F'}`], a[`elbow${k === 'n' ? 'N' : 'F'}`], a[`hand${k === 'n' ? 'N' : 'F'}`]));
    if (d > worst.d) worst = { d, t: rows[i].t, k };
  }
}
console.log(`worst bend step ${worst.d.toFixed(2)} deg at land ${worst.t.toFixed(3)} (${worst.k})`);
const pick = (t: number) => rows.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), rows[0]);
const seg = (a: V, b: V, ra: number, rb: number): number => Math.min(a.y - ra, b.y - rb);
for (const t of [0.0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.62, 0.65, 0.7, 0.9]) {
  const r = pick(t); const j = r.j;
  const spanN = Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y);
  const spanF = Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y);
  const skinN = Math.min(seg(j.shoulderN, j.elbowN, 0.062, 0.048), seg(j.elbowN, j.handN, 0.045, 0.048)) - surf(r, r.root.x);
  const skinF = Math.min(seg(j.shoulderF, j.elbowF, 0.062, 0.048), seg(j.elbowF, j.handF, 0.045, 0.048)) - surf(r, r.root.x);
  const bendOf = (s: V, e: V, h: V): number => {
    const u = { x: s.x - e.x, y: s.y - e.y };
    const v = { x: h.x - e.x, y: h.y - e.y };
    const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
    return 180 - (Math.acos(c) * 180) / Math.PI;
  };
  console.log(
    `land ${r.t.toFixed(3)}  spanN ${spanN.toFixed(3)} spanF ${spanF.toFixed(3)}  skinN ${skinN.toFixed(3)} skinF ${skinF.toFixed(3)}  bendN ${bendOf(j.shoulderN, j.elbowN, j.handN).toFixed(1)} bendF ${bendOf(j.shoulderF, j.elbowF, j.handF).toFixed(1)}  head (${j.head.x.toFixed(2)},${j.head.y.toFixed(2)}) handN-head ${Math.hypot(j.handN.x - j.head.x, j.handN.y - j.head.y).toFixed(3)}`,
  );
  console.log(
    `   shN (${j.shoulderN.x.toFixed(2)},${j.shoulderN.y.toFixed(2)}) elN (${j.elbowN.x.toFixed(2)},${j.elbowN.y.toFixed(2)}) haN (${j.handN.x.toFixed(2)},${j.handN.y.toFixed(2)})  surfN ${surf(r, j.elbowN.x).toFixed(2)}/${surf(r, j.handN.x).toFixed(2)}`,
  );
  console.log(
    `   shF (${j.shoulderF.x.toFixed(2)},${j.shoulderF.y.toFixed(2)}) elF (${j.elbowF.x.toFixed(2)},${j.elbowF.y.toFixed(2)}) haF (${j.handF.x.toFixed(2)},${j.handF.y.toFixed(2)})  surfF ${surf(r, j.elbowF.x).toFixed(2)}/${surf(r, j.handF.x).toFixed(2)}`,
  );
}
