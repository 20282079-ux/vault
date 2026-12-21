// PASS w277-c: THE DRAWN ARMS ON THE POLE AND OUT OF IT.
//
// The owner read the two W.277 strips: through the pole invert and the early
// air the drawn arms are folded "like chicken wings" — both hands at the chest,
// elbows flared, the arm reading ~0.2 m long — and the toes stay on the pole
// line while the hips pass the hands.
//
// This tool walks the renderer's drawn 60 Hz chain (buildRig with the previous
// drawn frame carried in) through the ideal swing and fails on:
//   arm     drawn elbow interior angle < 130 deg in the pole phase (stageTime
//           0.70..0.98), either arm (old build: near 65 deg at pole 0.70, far
//           75 deg at pole 0.70);
//   reach   drawn hand-to-same-shoulder distance < 0.50 m in the pole phase
//           (old build: 0.33 m near / 0.38 m far at pole 0.70);
//   cage    in the air from air 0.05 s, a drawn hand inside 0.18 m of the head
//           centre and not behind the head line: the head must not sit in a
//           cage of arms;
//   lead    the drawn leading toe must cross the pole line (the bar plane
//           x = BAR_X, where the pole stands at the crossing) before the hips
//           do: the feet may not stay pinned on the pole line while the hips
//           pass the hands.
// Each clause has a mutant. The pre-fix tree 2216b98 fails arm and reach
// (elbow 65/75 deg, reach 0.33/0.38 m at pole 0.70).
//
//   npx tsx tools/polearmcheck.ts
import { C, VaultSim } from '../src/sim';
import { buildRig, resetDrawLimit } from '../src/rig';

const D = 180 / Math.PI;
const POLE_LO = 0.70;
const POLE_HI = 0.98;
const AIR_LO = 0.0;
const AIR_HI = 0.30;
const AIR_FROM = 0.05;
const ELBOW_MIN = 130; // deg interior
const REACH_MIN = 0.50; // m
const HEAD_MIN = 0.18; // m from hand to head centre (or the hand is behind the head line)

type V = { x: number; y: number };
type Row = {
  stage: string;
  t: number;
  frame: number;
  elN: number;
  elF: number;
  rN: number;
  rF: number;
  hdN: number;
  hdF: number;
  behN: boolean;
  behF: boolean;
  toeN: V;
  toeF: V;
  pelvis: V;
  px: number;
};

const dirOf = (a: V, b: V): V => {
  const dx = a.x - b.x, dy = a.y - b.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d };
};
const angAt = (a: V, b: V, c: V): number => {
  const u = { x: a.x - b.x, y: a.y - b.y }, v = { x: c.x - b.x, y: c.y - b.y };
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)))) * D;
};
const dist = (a: V, b: V): number => Math.hypot(a.x - b.x, a.y - b.y);

/** One ideal vault drawn through the renderer's own chain, 60 Hz rows, from
 *  pole 0.70 to air 0.30. */
const walk = (): Row[] => {
  resetDrawLimit();
  const sim = new VaultSim() as any;
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let planted = false, swung = false, turned = false;
  let prevArms: any;
  let prevStage: string | undefined, prevFrame: any, prevJoints: any, seamRef: any;
  let tick = -1;
  const rows: Row[] = [];
  while (sim.stage !== 'done') {
    const T = (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed);
    if (sim.stage === 'run' && !planted && T < 0.23) { planted = true; sim.plantQ = 1; }
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    const f = sim.frame();
    if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
    prevStage = f.stage;
    if (prevArms) prevArms.seam = seamRef;
    const rig = buildRig(f, prevArms);
    const j: any = rig.j;
    if (!prevArms) prevArms = { n: j.elbowN, f: j.elbowF, hn: j.handN, hf: j.handF };
    else { prevArms.n = j.elbowN; prevArms.f = j.elbowF; prevArms.hn = j.handN; prevArms.hf = j.handF; }
    prevArms.dn = dirOf(j.elbowN, j.shoulderN);
    prevArms.df = dirOf(j.elbowF, j.shoulderF);
    prevJoints = j as any;
    const t = Math.floor(f.time * 60 + 1e-6);
    if (t === tick) continue;
    tick = t;
    const inPole = f.stage === 'pole' && sim.stageTime >= POLE_LO - 1e-6 && sim.stageTime <= POLE_HI + 1e-6;
    const inAir = f.stage === 'air' && f.phaseTime >= AIR_LO - 1e-6 && f.phaseTime <= AIR_HI + 1e-6;
    if (!inPole && !inAir) continue;
    const hx = j.head.x - j.chest.x, hy = j.head.y - j.chest.y;
    const hl = Math.hypot(hx, hy) || 1;
    const ux = hx / hl, uy = hy / hl;
    const behind = (p: V): boolean => (p.x - j.head.x) * ux + (p.y - j.head.y) * uy < 0;
    rows.push({
      stage: f.stage,
      t: f.stage === 'pole' ? sim.stageTime : f.phaseTime,
      frame: t,
      elN: angAt(j.shoulderN, j.elbowN, j.handN),
      elF: angAt(j.shoulderF, j.elbowF, j.handF),
      rN: dist(j.handN, j.shoulderN),
      rF: dist(j.handF, j.shoulderF),
      hdN: dist(j.handN, j.head),
      hdF: dist(j.handF, j.head),
      behN: behind(j.handN),
      behF: behind(j.handF),
      toeN: { ...j.toeN },
      toeF: { ...j.toeF },
      pelvis: { ...j.pelvis },
      px: C.BAR_X,
    });
  }
  return rows;
};

type Rep = {
  elN: number; elNt: number; elF: number; elFt: number;
  rN: number; rNt: number; rF: number; rFt: number;
  cage: number; cageAt: number; cageSide: string;
  toeFirst: number; hipFirst: number;
};
const measure = (rs: Row[]): Rep => {
  const pole = rs.filter((r) => r.stage === 'pole');
  const air = rs.filter((r) => r.stage === 'air' && r.t >= AIR_FROM - 1e-9);
  const minOf = (f: (r: Row) => number, list: Row[]): { v: number; t: number } => {
    let v = Infinity, t = 0;
    for (const r of list) if (f(r) < v) { v = f(r); t = r.frame; }
    return { v: list.length ? v : 0, t };
  };
  const n = minOf((r) => r.elN, pole), f = minOf((r) => r.elF, pole);
  const rn = minOf((r) => r.rN, pole), rf = minOf((r) => r.rF, pole);
  let cage = Infinity, cageAt = 0, cageSide = '';
  for (const r of air) {
    const badN = r.hdN < HEAD_MIN && !r.behN;
    const badF = r.hdF < HEAD_MIN && !r.behF;
    if (badN && r.hdN < cage) { cage = r.hdN; cageAt = r.frame; cageSide = 'near'; }
    if (badF && r.hdF < cage) { cage = r.hdF; cageAt = r.frame; cageSide = 'far'; }
  }
  let toeFirst = 0, hipFirst = 0;
  for (const r of rs) {
    if (!toeFirst && Math.max(r.toeN.x, r.toeF.x) > r.px) toeFirst = r.frame;
    if (!hipFirst && r.pelvis.x > r.px) hipFirst = r.frame;
  }
  return { elN: n.v, elNt: n.t, elF: f.v, elFt: f.t, rN: rn.v, rNt: rn.t, rF: rf.v, rFt: rf.t, cage, cageAt, cageSide, toeFirst, hipFirst };
};
const faults = (r: Rep): string[] => {
  const out: string[] = [];
  if (r.elN < ELBOW_MIN - 1e-9) out.push(`polearm drawn near elbow interior ${r.elN.toFixed(0)} deg at f${r.elNt} (want >= ${ELBOW_MIN} deg, pole ${POLE_LO}..${POLE_HI})`);
  if (r.elF < ELBOW_MIN - 1e-9) out.push(`polearm drawn far elbow interior ${r.elF.toFixed(0)} deg at f${r.elFt} (want >= ${ELBOW_MIN} deg, pole ${POLE_LO}..${POLE_HI})`);
  if (r.rN < REACH_MIN - 1e-9) out.push(`polearm drawn near hand-to-shoulder ${r.rN.toFixed(3)} m at f${r.rNt} (want >= ${REACH_MIN} m, pole ${POLE_LO}..${POLE_HI})`);
  if (r.rF < REACH_MIN - 1e-9) out.push(`polearm drawn far hand-to-shoulder ${r.rF.toFixed(3)} m at f${r.rFt} (want >= ${REACH_MIN} m, pole ${POLE_LO}..${POLE_HI})`);
  if (r.cage < HEAD_MIN - 1e-9) out.push(`polearm drawn ${r.cageSide} hand is ${r.cage.toFixed(3)} m from the head centre, not behind the head line, at f${r.cageAt} (want >= ${HEAD_MIN} m or behind the head line, air ${AIR_FROM}..${AIR_HI})`);
  if (!r.toeFirst || !r.hipFirst || r.toeFirst >= r.hipFirst) out.push(`polearm drawn toes do not cross the pole line first: toe f${r.toeFirst || '-'} hip f${r.hipFirst || '-'} (want the leading toe before the hips)`);
  return out;
};

const rows = walk();
const base = measure(rows);
const pole = rows.filter((r) => r.stage === 'pole');
console.log('w277-c the drawn arms on the pole and out of it (ideal swing, drawn 60 Hz chain):');
for (const r of pole) {
  console.log(`  pole ${r.t.toFixed(2)} f${r.frame}  elN ${r.elN.toFixed(0)} elF ${r.elF.toFixed(0)}  reachN ${r.rN.toFixed(2)} reachF ${r.rF.toFixed(2)}  hand-head ${r.hdN.toFixed(2)}/${r.hdF.toFixed(2)}  toe x ${Math.max(r.toeN.x, r.toeF.x).toFixed(2)} pelvis x ${r.pelvis.x.toFixed(2)} pole line ${r.px.toFixed(2)}`);
}
console.log(`  pole ${POLE_LO}..${POLE_HI}: elbow min near ${base.elN.toFixed(0)} (f${base.elNt}) far ${base.elF.toFixed(0)} (f${base.elFt}) (want >= ${ELBOW_MIN}); reach min near ${base.rN.toFixed(3)} (f${base.rNt}) far ${base.rF.toFixed(3)} (f${base.rFt}) (want >= ${REACH_MIN} m)`);
console.log(`  air ${AIR_FROM}..${AIR_HI}: head cage ${base.cage === Infinity ? 'none' : `${base.cageSide} hand ${base.cage.toFixed(3)} m at f${base.cageAt}`} (want each hand >= ${HEAD_MIN} m or behind the head line)`);
console.log(`  pole line (bar plane x = ${C.BAR_X}): leading toe crosses at f${base.toeFirst || '-'}, hips pass at f${base.hipFirst || '-'} (want toe first)`);
const bad = faults(base);
for (const s of bad) console.log(`FAIL ${s}`);

const mutants: [string, string, (rs: Row[]) => void][] = [
  ['a folded near elbow', 'near elbow interior', (rs) => { const r = rs.find((q) => q.stage === 'pole' && q.t >= 0.80); if (r) r.elN = 80; }],
  ['a folded far elbow', 'far elbow interior', (rs) => { const r = rs.find((q) => q.stage === 'pole' && q.t >= 0.80); if (r) r.elF = 80; }],
  ['a short near arm', 'near hand-to-shoulder', (rs) => { const r = rs.find((q) => q.stage === 'pole' && q.t >= 0.80); if (r) r.rN = 0.32; }],
  ['a short far arm', 'far hand-to-shoulder', (rs) => { const r = rs.find((q) => q.stage === 'pole' && q.t >= 0.80); if (r) r.rF = 0.36; }],
  ['a near hand at the head centre', 'near hand is', (rs) => { const r = rs.find((q) => q.stage === 'air' && q.t >= 0.10); if (r) { r.hdN = 0.10; r.behN = false; } }],
  ['a far hand at the head centre', 'far hand is', (rs) => { const r = rs.find((q) => q.stage === 'air' && q.t >= 0.10); if (r) { r.hdF = 0.10; r.behF = false; } }],
  ['the hips passing the pole line before the toes', 'toes do not cross', (rs) => { const r = rs[0]; if (r) r.pelvis.x = r.px + 0.5; }],
  ['the toes never crossing the pole line', 'toes do not cross', (rs) => rs.forEach((r) => { r.toeN.x = r.px - 0.5; r.toeF.x = r.px - 0.5; })],
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const [name, want, mutate] of mutants) {
  const rs = rows.map((r) => ({ ...r, toeN: { ...r.toeN }, toeF: { ...r.toeF }, pelvis: { ...r.pelvis } }));
  mutate(rs);
  const red = faults(measure(rs)).some((s) => s.includes(want));
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} ${name}`);
}
if (bad.length || failed) {
  console.log();
  console.log(`=== POLEARMCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  process.exitCode = 1;
} else {
  console.log();
  console.log(`=== POLEARMCHECK PASS: drawn pole ${POLE_LO}..${POLE_HI}: each elbow interior >= ${ELBOW_MIN} deg and hand-to-same-shoulder >= ${REACH_MIN} m; air ${AIR_FROM}..${AIR_HI}: each hand >= ${HEAD_MIN} m from head centre or behind the head line; leading toe crosses the pole line before the hips ===`);
}
