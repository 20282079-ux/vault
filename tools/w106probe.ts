// W.106 probe: drawn joints, torso silhouette and pad lines at the frames the
// owner asked for. Walks the renderer's own chain (catchshape's walk).
import { C, VaultSim, matDentProfile } from '../src/sim';
import { buildRig, bendBy, L, LIMB } from '../src/rig';

const DT = 1 / 240;
type V = { x: number; y: number };
type J = ReturnType<typeof buildRig>['j'];
type R = { t: number; stage: string; j: J; dent: number; root: V; up: V; fwd: V; curl: number; near?: V; far?: V };

const dir = (e: V, s: V): V => {
  const dx = e.x - s.x; const dy = e.y - s.y; const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};
const bend = (s: V, e: V, h: V): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};

const walk = (): R[] => {
  const sim = new VaultSim();
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swing = false, turn = false;
  let prev: { n: V; f: V; dn?: V; df?: V; seam?: any } | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: V; up: V; fwd: V; curl: number } | undefined;
  let prevJoints: Record<string, V> | undefined;
  let seamRef: any;
  const rows: R[] = [];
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
    const j = prev
      ? buildRig(fr, { ...prev, seam: seamRef }).j
      : seamRef
        ? buildRig(fr, { n: fr.root, f: fr.root, seam: seamRef }).j
        : buildRig(fr).j;
    prevJoints = j as unknown as Record<string, V>;
    prevFrame = { stage: fr.stage, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl };
    prevStage = fr.stage;
    prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
    if (fr.stage === 'air' || fr.stage === 'land') rows.push({ t: sim.stageTime, stage: fr.stage, j, dent: fr.matDent, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl, near: fr.handFreeNear, far: fr.handFreeFar });
  }
  return rows;
};

const bodyPoint = (r: R, dx: number, dy: number): V => {
  const b = bendBy(r.curl, Math.max(0, dy));
  return { x: r.j.pelvis.x + r.fwd.x * (dx + b) + r.up.x * dy, y: r.j.pelvis.y + r.fwd.y * (dx + b) + r.up.y * dy };
};
const torso = (r: R): V[] => {
  const j = r.j;
  return [j.hipN, bodyPoint(r, 0.092, 0.15), bodyPoint(r, 0.112, 0.34), j.shoulderN, bodyPoint(r, 0.048, L.neckUp + 0.02),
    bodyPoint(r, -0.048, L.neckUp + 0.02), j.shoulderF, bodyPoint(r, -0.112, 0.34), bodyPoint(r, -0.092, 0.15), j.hipF];
};
const inside = (p: V, poly: V[]): boolean => {
  let c = false;
  for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
    const a = poly[i], b = poly[k];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
};
const surfAt = (r: R, x: number): number => C.MAT_TOP - (r.dent > 0 ? r.dent * matDentProfile(x - r.root.x) : 0);

const rows = walk();
const pick = (stage: string, t: number): R => rows.reduce((a, b) => (b.stage === stage && Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), rows[0]);
const off = (r: R, h: V): number => Math.abs((h.x - r.root.x) * r.up.y - (h.y - r.root.y) * r.up.x);
const targets: [string, number][] = [['air', 1.6], ['air', 1.8], ['air', 2.1], ['air', 2.12], ['air', 2.16], ['air', 2.2], ['air', 2.24], ['land', 0.1], ['land', 0.2], ['land', 0.3], ['land', 0.4], ['land', 0.58]];
for (const [stage, t] of targets) {
  const r = pick(stage, t); const j = r.j; const poly = torso(r);
  const g = Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y);
  const inN = inside(j.handN, poly), inF = inside(j.handF, poly);
  const fx = poly.map((p) => p.x), fy = poly.map((p) => p.y);
  const forearmF = Math.min(...Array.from({ length: 21 }, (_, i) => (i / 20) * 100).map((q) => inside({ x: j.elbowF.x + (j.handF.x - j.elbowF.x) * (q / 100), y: j.elbowF.y + (j.handF.y - j.elbowF.y) * (q / 100) }, poly) ? 1 : 0)) ? 1 : 0;
  console.log(
    `${r.stage} ${r.t.toFixed(3)}  handN (${j.handN.x.toFixed(2)},${j.handN.y.toFixed(2)}) handF (${j.handF.x.toFixed(2)},${j.handF.y.toFixed(2)}) gap ${g.toFixed(3)}` +
      `  elbowN-shoulder ${(j.elbowN.y - j.shoulderN.y).toFixed(3)} elbowF-shoulder ${(j.elbowF.y - j.shoulderF.y).toFixed(3)}` +
      `  bend ${bend(j.shoulderN, j.elbowN, j.handN).toFixed(0)}/${bend(j.shoulderF, j.elbowF, j.handF).toFixed(0)}` +
      `  off ${off(r, j.handN).toFixed(2)}/${off(r, j.handF).toFixed(2)} targetN ${r.near ? `(${r.near.x.toFixed(2)},${r.near.y.toFixed(2)})` : '—'} targetF ${r.far ? `(${r.far.x.toFixed(2)},${r.far.y.toFixed(2)})` : '—'}`,
  );
  console.log(
    `     shN (${j.shoulderN.x.toFixed(2)},${j.shoulderN.y.toFixed(2)}) shF (${j.shoulderF.x.toFixed(2)},${j.shoulderF.y.toFixed(2)}) root (${r.root.x.toFixed(2)},${r.root.y.toFixed(2)}) up (${r.up.x.toFixed(2)},${r.up.y.toFixed(2)}) fwd (${r.fwd.x.toFixed(2)},${r.fwd.y.toFixed(2)})` +
      `  torso x ${Math.min(...fx).toFixed(2)}..${Math.max(...fx).toFixed(2)} y ${Math.min(...fy).toFixed(2)}..${Math.max(...fy).toFixed(2)}`,
  );
  console.log(
    `     handN in torso ${inN} handF in torso ${inF} far forearm in torso ${forearmF ? 'yes' : 'no'}  padN ${surfAt(r, j.handN.x).toFixed(2)} padF ${surfAt(r, j.handF.x).toFixed(2)}` +
      `  hand-head ${Math.min(Math.hypot(j.handN.x - j.head.x, j.handN.y - j.head.y), Math.hypot(j.handF.x - j.head.x, j.handF.y - j.head.y)).toFixed(3)}`,
  );
}
// nearest angles: the torso's front edge (the more +x side) at each hand's y
console.log('\nfront silhouette at hand heights, land picks:');
for (const [stage, t] of targets) {
  if (stage !== 'land') continue;
  const r = pick(stage, t); const poly = torso(r);
  const edge = (y: number): number => {
    let best = -9;
    for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
      const a = poly[i], b = poly[k];
      if ((a.y > y) !== (b.y > y)) {
        const x = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
        if (x > best) best = x;
      }
    }
    return best;
  };
  console.log(`  land ${r.t.toFixed(2)} handN y ${r.j.handN.y.toFixed(2)} torso edge ${edge(r.j.handN.y).toFixed(2)} (hand ${r.j.handN.x.toFixed(2)})  handF y ${r.j.handF.y.toFixed(2)} torso edge ${edge(r.j.handF.y).toFixed(2)} (hand ${r.j.handF.x.toFixed(2)})`);
}
console.log(`LIMB foreArm ${LIMB.foreArm[0]} hand ${LIMB.hand}`);
