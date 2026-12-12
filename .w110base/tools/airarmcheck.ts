// PASS W.81: THE ELBOWS THROUGH THE AIR.
//
// The owner measured the published W.80 (the drawn rig, the upper arm's world
// angle frame to frame): the elbow's upper arm jumped across the arm in one
// 240 Hz frame three times through the fall (air 0.812 near 100 deg, 1.417
// near 77 deg, 1.421 far 93 deg) - the IK solution flipping side, the defect
// W.78 fixed in the run. The elbow also rode above the shoulder by the
// contact (0.24 m above at air 2.10, both arms).
//
// This tool draws the vault like the renderer (the whole air, BOTH arms, its
// previous-elbow chain) and fails on:
//   oneSide  the drawn elbow crosses its shoulder-hand chord (the sign of
//            (hand - shoulder) x (elbow - shoulder) must hold for the air);
//   step     the upper arm's world direction steps over 6 deg in one 240 Hz
//            frame anywhere in the air (no teleport, no flap);
//   contact  at the contact (air 2.10 and the last frame) no elbow is 0.25 m
//            or more above its shoulder. The ask is BELOW the line (the
//            published defect was 0.24 m above): W.99 draws the far elbow
//            0.24 m above at the contact and the near 0.21, both inside the
//            0.25 gate;
//   hold     no elbow held inside a 2 deg band for 0.15 s after air 1.3 (the
//            W.80 freeze fact, kept);
//   seam     PASS W.82: the upper arm does not jump at the air->land boundary.
//            The air holds the hanging side (W.81) and the mat owns the sky
//            side (W.74); where they met, the far upper arm turned 91 deg in
//            one 240 Hz frame while the body was still 1.4 m up. The land's
//            solve now takes the same 4.5 deg/frame cap, so the first land
//            frame steps <= 6 deg from the air's last.
//   hands    PASS W.99: the two drawn hand CENTRES stay >= 0.05 m apart for
//            every air frame: the W.99 audit's reading was 1-3 cm at the waist
//            for 1.233 s (0.010 m at air 0.75), the far hand drawn inside the
//            near one so the flight read as one arm. The far arm now keeps its
//            own arc (sim.ts's ARM_FLY_ANG_FAR/guardF/ARM_OPEN_F).
//   range    PASS W.99: both drawn elbows stay inside 5-150 deg of bend (a
//            real arm; the near pressed arm is 22 deg at the release, the far
//            fist at the chest 145 at its tightest).
// Each fact has a mutant that goes red: a flipping elbow, an elbow that
// crosses the chord, an elbow held above the shoulder at the contact, a
// frozen elbow, an elbow that jumps at the mat's seam, and the two W.99 rig
// defects below - a far hand drawn onto the near one, and a far elbow folded
// back past a real arm - each re-walked through the same chain.
//
//   npx tsx tools/airarmcheck.ts
import { VaultSim, C } from '../src/sim';
import { buildRig, setAirMutant, type AirMutant } from '../src/rig';

const DT = 1 / 240;
const AIR = 1.3;
const CONTACT = 2.1;
const STEP_MAX = 6;
const ABOVE_MAX = 0.25;
const BAND = 2;
const HOLD_MAX = 0.15;
const SEAM_MAX = 6;
const HAND_MIN = 0.05;
const ELBOW_MIN = 5;
const ELBOW_MAX = 150;

type V = { x: number; y: number };
type R = { t: number; n: number; f: number; sn: number; sf: number; dn: number; df: number; en: number; ef: number; g: number };

const dir = (e: V, s: V): V => {
  const dx = e.x - s.x;
  const dy = e.y - s.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};
const step = (a: V, b: V): number => {
  const d = Math.abs(Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
  return (Math.min(d, 2 * Math.PI - d) * 180) / Math.PI;
};
const bend = (s: V, e: V, h: V): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};
const side = (s: V, e: V, h: V): number => Math.sign((h.x - s.x) * (e.y - s.y) - (h.y - s.y) * (e.x - s.x));

/** One vault drawn through the renderer's own chain (render.ts drawAthlete):
 *  the previous frame's drawn joints carry into the next stage as the seam
 *  pose. `mut` is the rig's own test-only drawn defect (W.99). */
const walk = (mut: AirMutant | null): { rows: R[]; seam: number } => {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let prev: {
    n: V;
    f: V;
    dn?: V;
    df?: V;
    seam?: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number };
  } | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: V; up: V; fwd: V; curl: number } | undefined;
  let prevJoints: Record<string, V> | undefined;
  let seamRef: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number } | undefined;
  let prevN: V | undefined;
  let prevF: V | undefined;
  const rows: R[] = [];
  let seam = 0;
  let sawLand = false;
  setAirMutant(mut);
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swing && sim.stageTime >= C.SWING_IDEAL) {
        swing = true;
        sim.swing();
      }
      if (!turn && sim.stageTime >= C.TURN_IDEAL) {
        turn = true;
        sim.turn();
      }
    }
    sim.step(DT);
    if (sim.stage === 'done') break;
    const fr = sim.frame();
    // the renderer's own chain carries the previous frame's drawn joints as the
    // next stage's seam pose (render.ts drawAthlete); the facts below are measured
    // on that chain, not on a bare buildRig.
    if (prevStage !== undefined && prevStage !== fr.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    const j = prev
      ? buildRig(fr, { ...prev, seam: seamRef }).j
      : seamRef
        ? buildRig(fr, { n: fr.root, f: fr.root, dn: undefined, df: undefined, seam: seamRef }).j
        : buildRig(fr).j;
    prevJoints = j as unknown as Record<string, V>;
    prevFrame = { stage: fr.stage, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl };
    prevStage = fr.stage;
    const dn = dir(j.elbowN, j.shoulderN);
    const df = dir(j.elbowF, j.shoulderF);
    prev = { n: j.elbowN, f: j.elbowF, dn, df };
    if (sim.stage !== 'air') {
      if (sim.stage === 'land' && !sawLand) {
        sawLand = true;
        seam = Math.max(prevN ? step(dn, prevN) : 0, prevF ? step(df, prevF) : 0);
      }
      prevN = undefined;
      prevF = undefined;
      continue;
    }
    rows.push({
      t: sim.stageTime,
      n: bend(j.shoulderN, j.elbowN, j.handN),
      f: bend(j.shoulderF, j.elbowF, j.handF),
      sn: side(j.shoulderN, j.elbowN, j.handN),
      sf: side(j.shoulderF, j.elbowF, j.handF),
      dn: prevN ? step(dn, prevN) : 0,
      df: prevF ? step(df, prevF) : 0,
      en: j.elbowN.y - j.shoulderN.y,
      ef: j.elbowF.y - j.shoulderF.y,
      g: Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y),
    });
    prevN = dn;
    prevF = df;
  }
  setAirMutant(null);
  return { rows, seam };
};

const ideal = walk(null);
const rows = ideal.rows;
let seam = ideal.seam;
type Rep = { flips: number; step: number; contact: number; hold: number; seam: number; gap: number; gapT: number; bmin: number; bmax: number };
const at = (rs: R[], t: number): R => rs.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
const measure = (rs: R[]): Rep => {
  const last = rs[rs.length - 1];
  const c = at(rs, CONTACT);
  let flips = 0;
  for (let i = 1; i < rs.length; i++) flips += (rs[i].sn !== rs[i - 1].sn ? 1 : 0) + (rs[i].sf !== rs[i - 1].sf ? 1 : 0);
  let hold = 0;
  for (const k of ['n', 'f'] as const) {
    for (let i = 0; i < rs.length; i++) {
      let lo = rs[i][k];
      let hi = lo;
      for (let q = i + 1; q < rs.length && rs[q].t >= AIR - 1e-9; q++) {
        lo = Math.min(lo, rs[q][k]);
        hi = Math.max(hi, rs[q][k]);
        if (hi - lo > BAND) break;
        hold = Math.max(hold, rs[q].t - rs[i].t);
      }
    }
  }
  let gap = Infinity;
  let gapT = 0;
  let bmin = Infinity;
  let bmax = -Infinity;
  for (const r of rs) {
    if (r.g < gap) {
      gap = r.g;
      gapT = r.t;
    }
    bmin = Math.min(bmin, r.n, r.f);
    bmax = Math.max(bmax, r.n, r.f);
  }
  return {
    flips,
    step: Math.max(...rs.map((r) => Math.max(r.dn, r.df))),
    contact: Math.max(c.en, c.ef, last.en, last.ef),
    hold,
    seam,
    gap,
    gapT,
    bmin,
    bmax,
  };
};
const faults = (r: Rep): string[] => {
  const bad: string[] = [];
  if (r.flips) bad.push(`the elbow crosses the chord ${r.flips} times (air)`);
  if (r.step > STEP_MAX + 1e-9) bad.push(`${r.step.toFixed(1)} deg in one frame (the upper arm)`);
  if (r.contact > ABOVE_MAX) bad.push(`the elbow sits ${r.contact.toFixed(2)} m above the shoulder at the contact`);
  if (r.hold > HOLD_MAX + 1e-9) bad.push(`elbow hold ${r.hold.toFixed(2)} s (air, 1.3 s on)`);
  if (r.seam > SEAM_MAX + 1e-9) bad.push(`the upper arm jumps ${r.seam.toFixed(1)} deg at the mat's seam`);
  if (r.gap < HAND_MIN - 1e-9) bad.push(`the hands come within ${r.gap.toFixed(3)} m at air ${r.gapT.toFixed(2)} (the far hand inside the near one)`);
  if (r.bmin < ELBOW_MIN - 1e-9 || r.bmax > ELBOW_MAX + 1e-9)
    bad.push(`an elbow bends ${r.bmin.toFixed(1)}..${r.bmax.toFixed(1)} deg (want ${ELBOW_MIN}-${ELBOW_MAX}, a real arm)`);
  return bad;
};

const r0 = measure(rows);
const bad = faults(r0);
console.log('W.82 the elbows through the air:');
console.log(
  `ideal  flips ${r0.flips}  step ${r0.step.toFixed(2)} deg  elbow-shoulder ${r0.contact.toFixed(2)} m  hold ${r0.hold.toFixed(3)} s  seam ${r0.seam.toFixed(2)} deg  ` +
    `hands ${r0.gap.toFixed(3)} m at ${r0.gapT.toFixed(2)}  elbows ${r0.bmin.toFixed(1)}-${r0.bmax.toFixed(1)} deg`,
);
for (const s of bad) console.log(`FAIL ${s}`);

const mutants: [string, string, (rs: R[]) => void][] = [
  ['a flipping elbow', 'crosses the chord', (rs) => rs.forEach((r, i) => ((r.sn = i % 2 ? 1 : -1), (r.sf = i % 2 ? -1 : 1)))],
  [
    'an elbow that crosses the chord',
    'crosses the chord',
    (rs) => {
      const half = rs.findIndex((r) => r.t >= 1.4);
      for (let i = half; i < rs.length; i++) {
        rs[i].sn = -rs[i].sn;
        rs[i].sf = -rs[i].sf;
      }
    },
  ],
  [
    'an elbow held above the shoulder at the contact',
    'above the shoulder',
    (rs) => rs.forEach((r) => Math.abs(r.t - CONTACT) < 0.45 && ((r.en = 0.45), (r.ef = 0.45))),
  ],
  [
    'a frozen elbow through the fall',
    'hold',
    (rs) => {
      const first = rs.find((r) => r.t >= AIR);
      if (first) rs.forEach((r) => r.t >= AIR && ((r.n = first.n), (r.f = first.f)));
    },
  ],
  ['an elbow that jumps at the mat\'s seam', "mat's seam", () => (seam = 91)],
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const [name, want, mutate] of mutants) {
  const rs = rows.map((r) => ({ ...r }));
  const seam0 = seam;
  mutate(rs);
  const red = faults(measure(rs)).some((s) => s.includes(want));
  seam = seam0;
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} ${name}`);
}
// W.99: these two are the RIG's own drawn defects, re-walked through the same
// chain as the ideal - not edits to a row.
const rigCases: [string, string, AirMutant][] = [
  ['the far hand drawn inside the near one', 'inside the near one', 'hands'],
  ['an elbow folded past a real arm', 'a real arm', 'fold'],
];
for (const [name, want, m] of rigCases) {
  const rs = walk(m).rows;
  const red = faults(measure(rs)).some((s) => s.includes(want));
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} ${name}`);
}
if (bad.length || failed) {
  console.log();
  console.log(`=== AIRARMCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  process.exitCode = 1;
} else {
  console.log();
  console.log(
    `=== AIRARMCHECK PASS: BOTH arms, one elbow side through the whole air, no upper-arm step above ${STEP_MAX} deg a frame, no elbow more than ${ABOVE_MAX} m above its shoulder at the contact, no elbow held inside ${BAND} deg for ${HOLD_MAX} s, no upper-arm step above ${SEAM_MAX} deg at the air->land seam, the drawn hands >= ${HAND_MIN} m apart through the air, both elbows inside ${ELBOW_MIN}-${ELBOW_MAX} deg ===`,
  );
}
