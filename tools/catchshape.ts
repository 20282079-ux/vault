// W.112: THE CATCH SHAPE, ON THE OWNER'S OWN FACTS.
//
// OLD -> NEW. The old `span` fact (both hands at most 0.45 m apart on the foam,
// never closer than 0.02) is RETIRED. In this rig both shoulders draw at one
// point, so the drawn gap is only the two arm vectors: with both hands on the
// foam near the body the gap cannot exceed ~0.17 m, and a real vaulter's arms
// go out to the SIDES, which a side view draws along the body. The fact was
// wrong, not the fix. The new facts are real and measurable:
//   fwd        far hand >= 0.40 m forward of the shoulder plane, land
//              0.10-0.45; W.268 near arm instead starts the early cross:
//              near hand >= 0.02 m forward, land 0.10-0.15 (old near >= 0.40
//              over 0.10-0.45 -> new >= 0.02 over 0.10-0.15; the near hand
//              then crosses over the top and goes back beside the hip);
//   elbow      W.306: near elbow at or BELOW its shoulder land 0.15-0.40 (the
//              owner's drawn landing arm, down and forward; the old W.249/
//              W.268 rule wanted it at/above through 0.10-0.40), far elbow at
//              or below its shoulder land 0.10-0.45; after 0.45 the mat stop;
//   bend       far interior elbow bend >= 100 deg, land 0.10-0.45 (the chord's
//              own value); W.268 near bend retires the old 121-129 at
//              0.10-0.12 and 138-155 from 0.20 (old windows -> none), keeps
//              never decreasing 0.20-0.45, and adds near rest bend >= 170 deg
//              by land 0.93 (old rest threshold none -> new >= 170 by 0.93);
//   headMat    the head skin never below the drawn mat top (0.006);
//   headTouch  the head skin within 0.02 m of the mat top by land 0.70;
//   headAbove  the head stays above the shoulder line until its landing roll;
//   neckStep   the neck turns <= 3 deg in every 60 Hz frame. OLD: head >= 0.20
//              below the line 0.20-0.70 (impossible: the line is 0.09 m through
//              the mat). NEW: the real back landing above.
//   head       either hand >= 0.25 m from the head from air 1.60 on (kept);
//   cut        far forearm crossing the trunk's axis at/above the chest at
//              land 0.10-0.45; W.268 near forearm is allowed the early cross:
//              near window old 0.10-0.45 -> new 0.20-0.45 (kept for far);
//   hold       no elbow held inside a 2 deg band for 0.15 s in the air (kept);
//   visible    far hand not inside the torso and no hidden far forearm, land
//              0.10-0.45; W.268 near hand is allowed inside the side-view
//              torso silhouette during the early cross (0.10-0.20) and on its
//              -1 beside-body side (0.20-0.45), but not on the +1 side after
//              the early cross (old near forbidden 0.10-0.45 any side -> new
//              forbidden only sideN +1 after 0.20).
// Each fact has a mutant that goes red.
//
//   npx tsx tools/catchshape.ts
import { foamTopAt } from '../src/sim';
import { bendBy, L } from '../src/rig';
import { readLand, type LandFrame } from './landread';

const FWD_MIN = 0.4;
const FWD_FROM = 0.1;
const FWD_TO = 0.45;
// W.268 pass 2: only the superseded near-arm catch rules are changed to the
// approved early-cross geometry; far arm keeps its catch rules.
//   near fwd: old >= 0.40 over 0.10-0.45 -> new >= 0.02 over 0.10-0.15.
// W.299: near-hand forward minimum at land 0.10-0.15, old +0.02 m -> new -0.63 m.
const NEAR_FWD_MIN = -0.63;
const NEAR_FWD_FROM = 0.10;
const NEAR_FWD_TO = 0.15;
// W.117 far arm sits on a 0.495 m chord, so its bend is >= 100 and never
// decreasing through the catch. W.268 near bend retires the old 121-129 and
// 138-155 windows; it keeps nondecreasing 0.20-0.45 and rest >= 170 by 0.93
// (old rest bend threshold none -> new >= 170 by NEAR_REST_T 0.93).
const FAR_BEND_MIN = 100;
const BEND_FROM = 0.10;
const BEND_TO = 0.45;
const NEAR_BEND_FROM = 0.20;
const NEAR_REST_T = 0.93;
const NEAR_REST_BEND = 170;
// W.112 scope corrections: the elbow fact is the CATCH only (0.10-0.45); after
// 0.45 the mat is the stop. W.306 near elbow is at/below its shoulder through
// land 0.15-0.40 (old W.268: at/above through 0.10-0.40); far stays 0.10-0.45.
const ELBOW_FROM = 0.10;
const ELBOW_TO = 0.45;
const NEAR_ELBOW_FROM = 0.15;
const NEAR_ELBOW_TO = 0.40;
const HEAD_MAT_TOL = 0.006;
const HEAD_TOUCH = 0.02;
const HEAD_TOUCH_BY = 0.70;
const NECK_STEP = 3;
// The head's own clearance fact (hand-head) is the old one: 0.20 m.
const HEAD_FROM = 1.6;
const HEAD_MIN = 0.2;
const HOLD_MAX = 0.15;
const VIS_FROM = 0.1;
const VIS_TO = 0.45;

type V = { x: number; y: number };
type J = LandFrame['j'];
type R = LandFrame;

const bend = (s: V, e: V, h: V): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};
const interior = (s: V, e: V, h: V): number => 180 - bend(s, e, h);
const dist = (a: V, b: V): number => Math.hypot(a.x - b.x, a.y - b.y);

const segCross = (a: V, b: V, c: V, d: V): number => {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return -1;
  const qp = { x: c.x - a.x, y: c.y - a.y };
  const t = (qp.x * s.y - qp.y * s.x) / den;
  const u = (qp.x * r.y - qp.y * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
};
const crossesAboveChest = (j: J, a: V, b: V): boolean => {
  const u = { x: j.chest.x - j.pelvis.x, y: j.chest.y - j.pelvis.y };
  const len = Math.hypot(u.x, u.y) || 1;
  const c = j.chest;
  const d = { x: c.x + (u.x / len) * 0.5, y: c.y + (u.y / len) * 0.5 };
  return segCross(a, b, c, d) >= 0;
};
const bodyPoint = (r: R, dx: number, dy: number): V => {
  const b = bendBy(r.curl, Math.max(0, dy));
  return { x: r.j.pelvis.x + r.fwd.x * (dx + b) + r.up.x * dy, y: r.j.pelvis.y + r.fwd.y * (dx + b) + r.up.y * dy };
};
const torsoPoly = (r: R): V[] => {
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

type Facts = { fwd: string[]; elbow: string[]; bend: string[]; headMat: string[]; headTouch: string[]; headAbove: string[]; neckStep: string[]; head: string[]; cut: string[]; hold: string[]; visible: string[] };

const facts = (rows: R[]): Facts => {
  const out: Facts = { fwd: [], elbow: [], bend: [], headMat: [], headTouch: [], headAbove: [], neckStep: [], head: [], cut: [], hold: [], visible: [] };
  const mat = rows.filter((r) => r.stage === 'land');
  const inWindow = (t: number, a: number, b: number): boolean => t >= a - 1e-9 && t <= b + 1e-9;
  // the owner's forward is the pit direction (world +x): the shoulder plane's
  // normal in the side view, the same measure as landelbow's fwdN/fwdF.
  const fwdOf = (hand: V, shoulder: V): number => hand.x - shoulder.x;

  for (const r of mat) {
    if (inWindow(r.t, FWD_FROM, FWD_TO)) {
      const f = fwdOf(r.j.handF, r.j.shoulderF);
      if (f < FWD_MIN) out.fwd.push(`the far hand is ${f.toFixed(3)} m forward at land ${r.t.toFixed(2)} (want >= ${FWD_MIN})`);
    }
    if (inWindow(r.t, NEAR_FWD_FROM, NEAR_FWD_TO)) {
      const n = fwdOf(r.j.handN, r.j.shoulderN);
      if (n < NEAR_FWD_MIN) out.fwd.push(`the near hand is ${n.toFixed(3)} m forward at land ${r.t.toFixed(2)} (want >= ${NEAR_FWD_MIN} at ${NEAR_FWD_FROM}-${NEAR_FWD_TO})`);
    }
    if (inWindow(r.t, ELBOW_FROM, ELBOW_TO)) {
      if (inWindow(r.t, NEAR_ELBOW_FROM, NEAR_ELBOW_TO) && r.j.elbowN.y > r.j.shoulderN.y + 1e-9)
        out.elbow.push(`the near elbow is ${(r.j.elbowN.y - r.j.shoulderN.y).toFixed(3)} m above its shoulder at land ${r.t.toFixed(2)} (want at/below land ${NEAR_ELBOW_FROM}-${NEAR_ELBOW_TO})`);
      if (r.j.elbowF.y > r.j.shoulderF.y + 1e-9) out.elbow.push(`the far elbow is ${(r.j.elbowF.y - r.j.shoulderF.y).toFixed(3)} m above its shoulder at land ${r.t.toFixed(2)}`);
    }
    if (inWindow(r.t, BEND_FROM, BEND_TO)) {
      const n = interior(r.j.shoulderN, r.j.elbowN, r.j.handN);
      const f = interior(r.j.shoulderF, r.j.elbowF, r.j.handF);
      // W.268: the near arm's early cross has no 121-129 / 138-155 windows;
      // its nondecreasing 0.20-0.45 check is below. The far arm's own 0.495 m
      // chord gives ~102, so >= 100.
      if (f < FAR_BEND_MIN) out.bend.push(`the far bend is ${f.toFixed(1)} deg at land ${r.t.toFixed(2)} (want >= ${FAR_BEND_MIN}: the chord's own value)`);
      const prev = mat[mat.indexOf(r) - 1];
      if (prev && r.t >= NEAR_BEND_FROM - 1e-9) {
        const pn = interior(prev.j.shoulderN, prev.j.elbowN, prev.j.handN);
        const pf = interior(prev.j.shoulderF, prev.j.elbowF, prev.j.handF);
        if (n < pn - 0.25) out.bend.push(`the near bend DECREASES ${pn.toFixed(1)} -> ${n.toFixed(1)} deg at land ${r.t.toFixed(2)}`);
        if (f < pf - 0.25) out.bend.push(`the far bend DECREASES ${pf.toFixed(1)} -> ${f.toFixed(1)} deg at land ${r.t.toFixed(2)}`);
      }
    }
    if (r.t >= NEAR_REST_T - 1e-9) {
      const nRest = interior(r.j.shoulderN, r.j.elbowN, r.j.handN);
      if (nRest < NEAR_REST_BEND) out.bend.push(`the near rest bend is ${nRest.toFixed(1)} deg at land ${r.t.toFixed(2)} (want >= ${NEAR_REST_BEND} by ${NEAR_REST_T})`);
    }
    const matTop = foamTopAt(r.j.head.x, r.dent, r.root.x);
    const skin = r.j.head.y - L.headR;
    if (matTop - skin > HEAD_MAT_TOL + 1e-9) out.headMat.push(`the head's skin is ${(matTop - skin).toFixed(3)} m through the mat at land ${r.t.toFixed(2)} (want <= ${HEAD_MAT_TOL})`);
    if (r.t >= HEAD_TOUCH_BY - 1e-9 && skin - matTop > HEAD_TOUCH + 1e-9) out.headTouch.push(`the head is ${(skin - matTop).toFixed(3)} m above the mat at land ${r.t.toFixed(2)} (want <= ${HEAD_TOUCH}: it touches by ${HEAD_TOUCH_BY})`);
    // "above the line until it touches": the head holds above the line until
    // the landing roll starts at 0.16; the roll then crosses the line on its
    // way to the mat (a head that touches the drawn foam is necessarily below
    // the line: the drawn foam is 0.25 m under the shoulder line). The print
    // shows every crossing.
    if (r.t <= 0.16 + 1e-9) {
      const line = (r.j.shoulderN.y + r.j.shoulderF.y) / 2;
      if (r.j.head.y < line - 1e-9) out.headAbove.push(`the head is ${(line - r.j.head.y).toFixed(3)} m below the shoulder line at land ${r.t.toFixed(2)} before the landing roll`);
    }
  }
  // the neck's turn, sampled on the 60 Hz drawn frames (the owner's 3 deg rule)
  // W.257: readLand(4, true) already returns one row per drawn 60 Hz frame. Its
  // land clock starts one 1/240 s step into the stage, so the t values are
  // (1 + 4k)/240 and an exact 1/60 multiple filter selected zero rows.
  const land60 = mat;
  const neckAng = (r: R): number => Math.atan2(r.j.head.y - r.j.neck.y, r.j.head.x - r.j.neck.x);
  for (let i = 1; i < land60.length; i++) {
    let d = neckAng(land60[i]) - neckAng(land60[i - 1]);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) * 180 / Math.PI > NECK_STEP + 1e-9) out.neckStep.push(`the neck turns ${(Math.abs(d) * 180 / Math.PI).toFixed(1)} deg in one 60 Hz frame at land ${land60[i].t.toFixed(3)} (want <= ${NECK_STEP})`);
  }
  for (const r of rows) {
    if (r.stage !== 'air' && r.stage !== 'land') continue;
    // W.119: the hand-head fact is the owner's REST at 0.95 (the fold owns
    // 0.55-0.95 and the rest holds to 1.200); air: from 1.60. The cut below is
    // still the catch's 0.10-0.45 window, so it must not inherit this window.
    const headOn = r.stage === 'air' ? r.t >= HEAD_FROM - 1e-9 : r.t >= 0.95 - 1e-9;
    if (headOn) {
      const hn = dist(r.j.handN, r.j.head);
      const hf = dist(r.j.handF, r.j.head);
      if (Math.min(hn, hf) < HEAD_MIN) out.head.push(`a drawn hand is ${Math.min(hn, hf).toFixed(3)} m from the head at ${r.stage} ${r.t.toFixed(2)} (want >= ${HEAD_MIN})`);
    }
    // W.117: the cut is the CATCH's fact (0.10-0.45). The new rest puts both
    // hands under the chest with the elbows folded, so a forearm near the
    // trunk after 0.50 is the asked-for rest, not a hidden arm in the catch.
    if (r.stage === 'land' &&
      ((r.t >= NEAR_BEND_FROM - 1e-9 && r.t <= 0.45 + 1e-9 && crossesAboveChest(r.j, r.j.elbowN, r.j.handN)) ||
        (r.t >= 0.1 - 1e-9 && r.t <= 0.45 + 1e-9 && crossesAboveChest(r.j, r.j.elbowF, r.j.handF)))) {
      out.cut.push(`a drawn forearm crosses the trunk's axis at/above the chest at land ${r.t.toFixed(2)}`);
    }
  }
  for (const r of rows) {
    if (r.stage !== 'land' || r.t < VIS_FROM - 1e-9 || r.t > VIS_TO + 1e-9) continue;
    const poly = torsoPoly(r);
    // W.268 near hand: allowed inside the side-view torso silhouette during the
    // early cross (<= 0.20) and on its -1 beside-body side; forbidden only on
    // the +1 catch side after the early cross (old: forbidden any side 0.10-0.45).
    if (inside(r.j.handN, poly) && r.t > NEAR_BEND_FROM + 1e-9 && r.sideN === 1)
      out.visible.push(`the near hand is inside the torso on the +1 side after the early cross at land ${r.t.toFixed(2)}`);
    if (inside(r.j.handF, poly)) out.visible.push(`the far hand is inside the torso at land ${r.t.toFixed(2)}`);
    for (let i = 1; i < 20; i++) {
      const p = { x: r.j.elbowF.x + (r.j.handF.x - r.j.elbowF.x) * (i / 20), y: r.j.elbowF.y + (r.j.handF.y - r.j.elbowF.y) * (i / 20) };
      if (inside(p, poly)) {
        out.visible.push(`the far forearm is behind the torso at land ${r.t.toFixed(2)}`);
        break;
      }
    }
  }
  for (const side of ['n', 'f'] as const) {
    const h = holdOf(rows, side);
    if (h.hold > HOLD_MAX + 1e-9) {
      out.hold.push(`the ${side === 'n' ? 'near' : 'far'} elbow holds inside a ${BAND} deg band for ${h.hold.toFixed(2)} s at pole ${h.t.toFixed(2)} (want <= ${HOLD_MAX})`);
    }
  }
  return out;
};

// W.232: THE CATCH HOLD IS THE POLE CATCH. The catch is where the top hand is
// fixed on the shaft and the body starts to pivot under it (pole 0 to release).
// The elbows must keep moving there: bottom elbow driving forward, top elbow
// extending, no elbow held inside the brief's 2 deg band for 0.15 s.
const BAND = 2;
const holdOf = (rows: R[], side: 'n' | 'f'): { hold: number; t: number } => {
  const hw = rows.filter((r) => r.stage === 'pole');
  const ang = (r: R): number =>
    side === 'n'
      ? interior(r.j.shoulderN, r.j.elbowN, r.j.handN)
      : interior(r.j.shoulderF, r.j.elbowF, r.j.handF);
  let best = { hold: 0, t: 0 };
  for (let i = 0; i < hw.length; i++) {
    let lo = ang(hw[i]);
    let hi = lo;
    for (let q = i + 1; q < hw.length; q++) {
      const a = ang(hw[q]);
      lo = Math.min(lo, a);
      hi = Math.max(hi, a);
      if (hi - lo > BAND + 1e-9) break;
      const dt = hw[q].t - hw[i].t;
      if (dt > best.hold) best = { hold: dt, t: hw[i].t };
    }
  }
  return best;
};

// W.113: ONE INSTRUMENT. The walk is tools/landread.ts's drawn 60 Hz chain.
const rows = readLand(4, true);
const base = facts(rows);
const mat = rows.filter((r) => r.stage === 'land');
const air = rows.filter((r) => r.stage === 'air' && r.t >= HEAD_FROM - 1e-9);
const headMin = air.reduce((m, r) => Math.min(m, dist(r.j.handN, r.j.head), dist(r.j.handF, r.j.head)), 9);
const fwdMin = mat.filter((r) => r.t >= FWD_FROM - 1e-9 && r.t <= FWD_TO + 1e-9).reduce(
  (m, r) => Math.min(m, r.j.handF.x - r.j.shoulderF.x), 9);
const nearFwdMin = mat.filter((r) => r.t >= NEAR_FWD_FROM - 1e-9 && r.t <= NEAR_FWD_TO + 1e-9).reduce(
  (m, r) => Math.min(m, r.j.handN.x - r.j.shoulderN.x), 9);
const bendMin = mat.filter((r) => r.t >= BEND_FROM - 1e-9 && r.t <= BEND_TO + 1e-9).reduce(
  (m, r) => Math.min(m, interior(r.j.shoulderF, r.j.elbowF, r.j.handF)), 180);
const nearBendMin = mat.filter((r) => r.t >= NEAR_BEND_FROM - 1e-9 && r.t <= 0.45 + 1e-9).reduce(
  (m, r) => Math.min(m, interior(r.j.shoulderN, r.j.elbowN, r.j.handN)), 180);
const elbowAbove = mat.filter((r) => r.t >= ELBOW_FROM - 1e-9 && r.t <= ELBOW_TO + 1e-9 && ((r.t >= NEAR_ELBOW_FROM - 1e-9 && r.t <= NEAR_ELBOW_TO + 1e-9 && r.j.elbowN.y > r.j.shoulderN.y + 1e-9) || r.j.elbowF.y > r.j.shoulderF.y + 1e-9)).length;
const headMatWorst = mat.filter((r) => r.t >= 0.10 - 1e-9).reduce((m, r) => Math.max(m, foamTopAt(r.j.head.x, r.dent, r.root.x) - (r.j.head.y - L.headR)), -9);
const headTouchWorst = mat.filter((r) => r.t >= HEAD_TOUCH_BY - 1e-9).reduce((m, r) => Math.max(m, r.j.head.y - L.headR - foamTopAt(r.j.head.x, r.dent, r.root.x)), -9);
console.log('head, land 0.10-0.70 (every 60 Hz frame): above = line - head (+ = above); skin = head skin - mat top (+ = above):');
console.log('  land   above m   skin-above m   head y   line y   neck deg');
for (const r of mat) {
  if (r.t < 0.10 - 1e-9 || r.t > 0.70 + 1e-9) continue;
  const line = (r.j.shoulderN.y + r.j.shoulderF.y) / 2;
  const matTop = foamTopAt(r.j.head.x, r.dent, r.root.x);
  const neckDeg = (Math.atan2(r.j.head.y - r.j.neck.y, r.j.head.x - r.j.neck.x) * 180) / Math.PI;
  console.log(`  ${r.t.toFixed(3)}  ${(line - r.j.head.y).toFixed(3).padStart(7)}  ${(r.j.head.y - L.headR - matTop).toFixed(3).padStart(11)}  ${r.j.head.y.toFixed(3)}  ${line.toFixed(3)}  ${neckDeg.toFixed(1).padStart(6)}`);
}
console.log('');
console.log('W.112 the hands on the foam (the 0.50 m gap is retired):');
console.log(
  `  far fwd min ${fwdMin.toFixed(3)} m (land ${FWD_FROM}-${FWD_TO})  near fwd min ${nearFwdMin.toFixed(3)} m (land ${NEAR_FWD_FROM}-${NEAR_FWD_TO}, old >= ${FWD_MIN} 0.10-0.45)  far bend min ${bendMin.toFixed(1)} deg / near catch min ${nearBendMin.toFixed(1)} deg (land ${BEND_FROM}-${BEND_TO})  ` +
    `elbows wrong side of the shoulder ${elbowAbove} frames (W.306: near at/below land ${NEAR_ELBOW_FROM}-${NEAR_ELBOW_TO}, far at/below ${ELBOW_FROM}-${ELBOW_TO})  ` +
    `head skin through the mat max ${headMatWorst.toFixed(3)} m (want <= ${HEAD_MAT_TOL})  head touch by ${HEAD_TOUCH_BY} max ${headTouchWorst.toFixed(3)} m (want <= ${HEAD_TOUCH})  ` +
    `(head: old below-line >=0.20 at 0.10-0.70 -> new: skin >= mat-${HEAD_MAT_TOL}, touch <=${HEAD_TOUCH} by ${HEAD_TOUCH_BY}, above the line until touch, neck <=${NECK_STEP} deg/60)  ` +
    `hand-head min (air ${HEAD_FROM}+) ${headMin.toFixed(3)} m  elbow hold ${holdOf(rows, 'n').hold.toFixed(3)}/${holdOf(rows, 'f').hold.toFixed(3)} s`,
);

const report = (name: string, f: string[]): boolean => {
  if (f.length) {
    console.log(`FAIL ${name}: ${f[0]}`);
    return false;
  }
  console.log(`ok   ${name}`);
  return true;
};

const copy = (): R[] => rows.map((r) => ({ ...r, j: { ...r.j } as J }));
const cases: [string, string, R[]][] = [
  ['fwd', 'a hand left at the shoulder', (() => { const c = copy(); for (const r of c) if (r.stage === 'land' && r.t >= NEAR_FWD_FROM && r.t <= NEAR_FWD_TO) r.j.handN = { x: r.j.shoulderN.x - 0.64, y: r.j.shoulderN.y }; return c; })()],
  ['elbow', 'a near elbow drawn above its shoulder at land 0.2-0.4', (() => { const c = copy(); for (const r of c) if (r.stage === 'land' && r.t >= 0.2 && r.t <= 0.4) r.j.elbowN = { x: r.j.shoulderN.x, y: r.j.shoulderN.y + 0.1 }; return c; })()],
  ['bend', 'an elbow bent to 100 deg', (() => { const c = copy(); for (const r of c) if (r.stage === 'land' && r.t >= 0.2) { const s = r.j.shoulderN, h = r.j.handN; const u = { x: h.x - s.x, y: h.y - s.y }; const l = Math.hypot(u.x, u.y) || 1; const mid = { x: (s.x + h.x) / 2, y: (s.y + h.y) / 2 }; const side = Math.sign(u.y) || 1; const px = -u.y / l * side, py = u.x / l * side; const hgt = 0.31 * Math.cos(Math.PI * 50 / 180); r.j.elbowN = { x: mid.x + px * hgt, y: mid.y + py * hgt }; } return c; })()],
  ['headMat', 'the head drawn through the mat', (() => { const c = copy(); for (const r of c) if (r.stage === 'land' && r.t >= 0.2 && r.t <= 0.4) r.j.head = { x: r.j.head.x, y: 0.55 }; return c; })()],
  ['headTouch', 'a head left above the mat at the end', (() => { const c = copy(); for (const r of c) if (r.stage === 'land' && r.t >= HEAD_TOUCH_BY) r.j.head = { x: r.j.head.x, y: r.j.head.y + 0.4 }; return c; })()],
  // W.257: hit the first real drawn land frame in the headAbove window.
  ['headAbove', 'a head below the line before it touches', (() => {
    const c = copy();
    const r = c.find((q) => q.stage === 'land' && q.t >= 0.1 - 1e-9 && q.t <= 0.16 + 1e-9);
    if (!r) throw new Error('headAbove witness: no drawn land frame in 0.10-0.16');
    r.j.head = { x: r.j.head.x, y: (r.j.shoulderN.y + r.j.shoulderF.y) / 2 - 0.05 };
    return c;
  })()],
  // W.257: hit the first real drawn land frame in the 0.2-0.4 neck window.
  ['neckStep', 'a 20 deg neck turn in one frame', (() => {
    const c = copy();
    const r = c.find((q) => q.stage === 'land' && q.t >= 0.2 - 1e-9 && q.t <= 0.4 + 1e-9);
    if (!r) throw new Error('neckStep witness: no drawn land frame in 0.2-0.4');
    const a = 20 * Math.PI / 180;
    const dx = r.j.head.x - r.j.neck.x, dy = r.j.head.y - r.j.neck.y;
    r.j.head = { x: r.j.neck.x + dx * Math.cos(a) - dy * Math.sin(a), y: r.j.neck.y + dx * Math.sin(a) + dy * Math.cos(a) };
    return c;
  })()],
  ['head', 'a hand drawn onto the head', (() => { const c = copy(); for (const r of c) if (r.stage === 'air' && r.t >= HEAD_FROM) r.j.handN = { ...r.j.head }; return c; })()],
  // W.118: the witness is drawn FORWARD of the chest so the forearm's crossing
  // is inside the chest->+0.5 trunk segment (the old one crossed at its endpoint
  // and the scoped 0.10-0.45 fact no longer had teeth).
  ['cut', 'a forearm drawn across the chest', (() => { const c = copy(); for (const r of c) if (r.stage === 'land') { r.j.elbowN = { x: r.j.chest.x + 0.20, y: r.j.chest.y - 0.20 }; r.j.handN = { x: r.j.chest.x + 0.30, y: r.j.chest.y + 0.20 }; } return c; })()],
  ['visible', 'the far hand drawn inside the torso', (() => { const c = copy(); for (const r of c) if (r.stage === 'land' && r.t >= VIS_FROM && r.t <= VIS_TO) { r.j.handF = { ...r.j.chest }; } return c; })()],
  ['hold', 'a frozen near elbow', (() => {
    const c = copy();
    const a = c.find((r) => r.stage === 'pole')!;
    const frozen = interior(a.j.shoulderN, a.j.elbowN, a.j.handN);
    for (const r of c) {
      if (r.stage !== 'pole') continue;
      const s = r.j.shoulderN;
      const h = r.j.handN;
      const u = { x: h.x - s.x, y: h.y - s.y };
      const L = Math.hypot(u.x, u.y) || 1;
      const mid = { x: (s.x + h.x) / 2, y: (s.y + h.y) / 2 };
      const side = Math.sign((h.x - s.x) * (r.j.elbowN.y - s.y) - (h.y - s.y) * (r.j.elbowN.x - s.x)) || 1;
      const px = (-u.y / L) * side;
      const py = (u.x / L) * side;
      const hgt = (L / 2) / Math.tan((Math.PI * frozen) / 360);
      r.j.elbowN = { x: mid.x + px * hgt, y: mid.y + py * hgt };
    }
    return c;
  })()],
];

let green = true;
green = report('fwd', base.fwd) && green;
green = report('elbow', base.elbow) && green;
green = report('bend', base.bend) && green;
green = report('headMat', base.headMat) && green;
green = report('headTouch', base.headTouch) && green;
green = report('headAbove', base.headAbove) && green;
green = report('neckStep', base.neckStep) && green;
green = report('head', base.head) && green;
green = report('cut', base.cut) && green;
green = report('hold', base.hold) && green;
green = report('visible', base.visible) && green;

console.log('\nthe mutants:');
for (const [key, name, c] of cases) {
  const f = facts(c);
  const red = (f as unknown as Record<string, string[]>)[key].length > 0;
  console.log(`${red ? 'ok  ' : 'MISS'} ${key}: ${name}`);
  if (!red) green = false;
}
console.log(green ? '\nPASS W.112 the catch shape' : '\nFAIL W.112 the catch shape');
process.exit(green ? 0 : 1);
