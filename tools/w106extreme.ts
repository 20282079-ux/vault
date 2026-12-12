// W.106 extremes: the new gates' worst frames over the whole window.
import { C, VaultSim, matDentProfile } from '../src/sim';
import { buildRig, bendBy, L } from '../src/rig';

const DT = 1 / 240;
type V = { x: number; y: number };
type J = ReturnType<typeof buildRig>['j'];
type R = { t: number; stage: string; j: J; dent: number; root: V; up: V; fwd: V; curl: number };
const dir = (e: V, s: V): V => { const dx = e.x - s.x; const dy = e.y - s.y; const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
const bend = (s: V, e: V, h: V): number => {
  const u = { x: s.x - e.x, y: s.y - e.y }; const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};
const walk = (): R[] => {
  const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swing = false, turn = false; let prev: any; let prevStage: string | undefined;
  let prevFrame: any; let prevJoints: Record<string, V> | undefined; let seamRef: any;
  const rows: R[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
      if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
    }
    sim.step(DT);
    if (sim.stage === 'done') break;
    const fr = sim.frame();
    if (prevStage !== undefined && prevStage !== fr.stage && prevJoints && prevFrame) seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    const j = prev ? buildRig(fr, { ...prev, seam: seamRef }).j : seamRef ? buildRig(fr, { n: fr.root, f: fr.root, seam: seamRef }).j : buildRig(fr).j;
    prevJoints = j as unknown as Record<string, V>;
    prevFrame = { stage: fr.stage, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl };
    prevStage = fr.stage;
    prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
    if (fr.stage === 'air' || fr.stage === 'land') rows.push({ t: sim.stageTime, stage: fr.stage, j, dent: fr.matDent, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl });
  }
  return rows;
};
const bodyPoint = (r: R, dx: number, dy: number): V => { const b = bendBy(r.curl, Math.max(0, dy)); return { x: r.j.pelvis.x + r.fwd.x * (dx + b) + r.up.x * dy, y: r.j.pelvis.y + r.fwd.y * (dx + b) + r.up.y * dy }; };
const torso = (r: R): V[] => [r.j.hipN, bodyPoint(r, 0.092, 0.15), bodyPoint(r, 0.112, 0.34), r.j.shoulderN, bodyPoint(r, 0.048, L.neckUp + 0.02), bodyPoint(r, -0.048, L.neckUp + 0.02), r.j.shoulderF, bodyPoint(r, -0.112, 0.34), bodyPoint(r, -0.092, 0.15), r.j.hipF];
const shorts = (r: R): V[] => [bodyPoint(r, 0.1, 0.17), bodyPoint(r, 0.098, -0.16), bodyPoint(r, 0, -0.2), bodyPoint(r, -0.098, -0.16), bodyPoint(r, -0.1, 0.17)];
const inside = (p: V, poly: V[]): boolean => { let c = false; for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) { const a = poly[i], b = poly[k]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
const surfAt = (r: R, x: number): number => C.MAT_TOP - (r.dent > 0 ? r.dent * matDentProfile(x - r.root.x) : 0);

const rows = walk();
let eAir = { v: -9, at: '' }, eLand = { v: -9, at: '' }, gap = { v: 9, at: '' }, hh = { v: 9, at: '' }, holdN = { h: 0, t: 0 }, holdF = { h: 0, t: 0 };
for (const r of rows) {
  const j = r.j;
  for (const side of ['n', 'f'] as const) {
    const d = (side === 'n' ? j.elbowN.y - j.shoulderN.y : j.elbowF.y - j.shoulderF.y);
    if (r.stage === 'air' && r.t >= 1.6 && d > eAir.v) eAir = { v: d, at: `${r.t.toFixed(3)} ${side}` };
    if (r.stage === 'land' && r.t <= 0.45 && d > eLand.v) eLand = { v: d, at: `${r.t.toFixed(3)} ${side}` };
  }
  if (r.stage === 'air' && r.t >= 1.6) {
    const g = Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y);
    if (g < gap.v) gap = { v: g, at: r.t.toFixed(3) };
    const h = Math.min(Math.hypot(j.handN.x - j.head.x, j.handN.y - j.head.y), Math.hypot(j.handF.x - j.head.x, j.handF.y - j.head.y));
    if (h < hh.v) hh = { v: h, at: r.t.toFixed(3) };
  }
}
const hold = (side: 'n' | 'f'): { h: number; t: number } => {
  const hw = rows.filter((r) => r.stage === 'air' && r.t >= 1.6);
  const ang = (r: R): number => bend(side === 'n' ? r.j.shoulderN : r.j.shoulderF, side === 'n' ? r.j.elbowN : r.j.elbowF, side === 'n' ? r.j.handN : r.j.handF);
  let best = { h: 0, t: 0 };
  for (let i = 0; i < hw.length; i++) {
    let lo = ang(hw[i]), hi = lo;
    for (let q = i + 1; q < hw.length; q++) {
      lo = Math.min(lo, ang(hw[q])); hi = Math.max(hi, ang(hw[q]));
      if (hi - lo > 2) break;
      if (hw[q].t - hw[i].t > best.h) best = { h: hw[q].t - hw[i].t, t: hw[i].t };
    }
  }
  return best;
};
holdN = hold('n'); holdF = hold('f');
console.log(`air elbow max above its shoulder ${eAir.v.toFixed(3)} at ${eAir.at}`);
console.log(`land 0..0.45 elbow max above ${eLand.v.toFixed(3)} at ${eLand.at}`);
console.log(`air gap min ${gap.v.toFixed(3)} at ${gap.at}; hand-head min ${hh.v.toFixed(3)} at ${hh.at}; hold ${holdN.h.toFixed(3)}/${holdF.h.toFixed(3)} s`);

console.log('\nland catch visibility (hand outside body, far forearm visible metres):');
for (const r of rows.filter((r) => r.stage === 'land' && r.t >= 0.05 && r.t <= 0.62)) {
  const j = r.j; const poly = torso(r).concat(shorts(r));
  const inN = inside(j.handN, poly), inF = inside(j.handF, poly);
  const minX = Math.min(...poly.map((p) => p.x));
  // far forearm: the length outside the body, sampled every 5 mm from hand to elbow
  const Lf = Math.hypot(j.handF.x - j.elbowF.x, j.handF.y - j.elbowF.y);
  let vis = 0;
  for (let s = 0; s <= 100; s++) {
    const q = s / 100;
    const p = { x: j.handF.x + (j.elbowF.x - j.handF.x) * q, y: j.handF.y + (j.elbowF.y - j.handF.y) * q };
    if (!inside(p, poly)) vis += Lf / 100;
  }
  if (Math.abs(r.t * 100 - Math.round(r.t * 100)) < 0.12 && (r.t <= 0.1 || r.t >= 0.4) || Math.abs(r.t - 0.2) < 0.004 || Math.abs(r.t - 0.3) < 0.004 || Math.abs(r.t - 0.45) < 0.004) {
    console.log(`  land ${r.t.toFixed(3)} handN in ${inN ? 'YES' : 'no'} handF in ${inF ? 'YES' : 'no'} handF x ${j.handF.x.toFixed(3)} y ${j.handF.y.toFixed(3)} (pad ${surfAt(r, j.handF.x).toFixed(3)}, +${(j.handF.y - surfAt(r, j.handF.x)).toFixed(3)}) behind hip ${(minX - j.handF.x).toFixed(3)} m; far forearm visible ${vis.toFixed(3)} of ${Lf.toFixed(3)}; elbowF-shoulder ${(j.elbowF.y - j.shoulderF.y).toFixed(3)}`);
  }
}
const airRows = rows.filter((r) => r.stage === 'air');
console.log(`\nair frames ${airRows.length}, last air ${airRows[airRows.length - 1].t.toFixed(3)}, first land ${rows.find((r) => r.stage === 'land')!.t.toFixed(3)}`);
