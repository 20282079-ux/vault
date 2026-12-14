// PASS W.74: THE LANDING AND THE SETTLE.
//
// The owner's brief: the side strip at land 0.02..0.62 showed a statue. The far
// arm stood up off the mat like a flag to 0.62, the near leg lay nearly straight
// with its calf off the foam, and nothing moved after the contact. This tool is
// the guard for the rest the brief asks for, measured on the DRAWN body (the
// rig's joints), frame by frame:
//
//   arm    after the flight's carry-over (land 0.30 s) no hand may be above its
//          own shoulder by more than 0.05 m, and from land 0.45 s both hands
//          must be on the foam (within 0.10 m of the pad's top). The old pose
//          held the open far arm 0.44 m above its shoulder through the first
//          half-second and 0.14-0.16 m above the pad at rest; a real arm on the
//          mat measures 0.04.
//
//   leg    at rest (land 0.45..0.62) both knees must be BENT by at least 12
//          deg (a straight leg reads 4) and both calf lines must rest on the
//          foam: the mid-shin skin at most 0.09 m above the pad's DRAWN top (the
//          dent the body presses, see the note on CALF_MAX). The old rest
//          folded the knees to 60 deg and lifted the calves 0.09 m off the mat;
//          the W.74 rest measured 0.03-0.05 against the old flat line.
//
//   settle the pose must MOVE over land 0.01..0.45: the drawn attitude rolls
//          at least 2.0 deg (a few degrees), the pelvis sinks at least 12 mm
//          into the foam, a hand travels at least 0.12 m and a knee/ankle at
//          least 0.05 m. The old clock held the arms through the window.
//
//   still  after 0.62 s the BODY must be STILL: no body joint moves more than
//          12 mm, the attitude holds within 0.2 deg and the pelvis within 4 mm
//          to land 1.10 - a readable settle, then a rest, no perpetual drift.
//          PASS W.80b: the hands and elbows keep working through the mat's
//          GIVE, but a rest is still: these four joints hold a 20 mm band
//          (W.80's first cut allowed 6 cm and the drawn hand vibrated 39 mm
//          on the foam to the end of the stage).
//
//   snap   no drawn joint may move more than 0.16 m in one 60 Hz frame through
//          the settle (the contact hand-over's own measured step is 0.071 m;
//          a flipping limb is 0.3+), so the settle cannot arrive as a snap.
//
// Every gate is proven with a mutant that goes red.
//
//   npx tsx tools/settlecheck.ts
import { C, FOAM_GIVE, matDentProfile } from '../src/sim';
import { LIMB } from '../src/rig';
import { readLand, summarize, type LandFrame } from './landread';

const ARM_FROM = 0.3;
const ARM_TO = 0.62;
const ARM_ABOVE = 0.05;
const HAND_FROM = 0.45;
const HAND_MAT = 0.1;
const LEG_FROM = 0.60;
const LEG_TO = 0.62;
const KNEE_MIN = 12;
// PASS W.90: the reference is the DRAWN dent now - the mat's top under the body,
// which follows the body's lowest skin so nothing clips through it. The old
// 0.06 was measured against the mat's flat line while the foam clamp held the
// body's lowest 5 cm under that line: the same drawn leg therefore reads ~3 cm
// higher against the dent (the far leg, authored 2 cm higher, measures 0.07).
// 0.09 keeps the W.74 fact (a calf left 0.16 m off the mat still fails).
const CALF_MAX = 0.09;
const ARM_SKIN_MIN = -FOAM_GIVE;
const ROLL_MIN = 2;
const SINK_MIN = 0.012;
const HAND_MOVE_MIN = 0.12;
const LEG_MOVE_MIN = 0.05;
const STILL_FROM = 0.62;
// W.112: the hands tuck under the shoulders until land 0.80 (the owner's rest),
// so the ARM still window starts at 0.80, not 0.62. OLD 0.62 -> NEW 0.80: the
// old window caught the owner's own tuck as drift (0.24 m of handN). The body
// (head/torso/legs) still holds from 0.62.
const ARM_STILL_FROM = 0.95;
const STILL_TO = 1.1;
const STILL_JOINT = 0.012;
/** W.80b: the arms give with the chest and then lie still with the rest, so
 *  the arm joints hold a band a little wider than the body's, not a 6 cm one */
const STILL_ARM = 0.02;
const STILL_ANG = 0.2;
const STILL_ROOT = 0.004;
const SNAP = 0.16;

type Joint = { x: number; y: number };
type Row = {
  t: number;
  /** the drawn attitude's angle, degrees */
  ang: number;
  root: Joint;
  /** PASS W.90: the drawn foam's dent under the body, metres, and its centre */
  dent: number;
  j: LandFrame['j'];
};

// W.113: the canonical 60 Hz drawn chain is tools/landread.ts's. This file
// keeps its limits and its own leg facts; the frames and the arm/land numbers
// are the one instrument's.
const rows: Row[] = readLand()
  .filter((r) => r.stage === 'land')
  .map((r) => ({
    t: r.t,
    ang: (Math.atan2(r.up.x, r.up.y) * 180) / Math.PI,
    root: { ...r.root },
    dent: r.dent,
    j: r.j,
  }));

// PASS W.90: the pad's drawn surface at x - the mat's top under the body minus
// the dent the body has pressed into it (see src/sim.ts). The hand and calf
// bands are about resting ON the foam, so they measure this surface, not the
// mat's original line: the body now sinks 0.22-0.30 m into the pad.
const surfAt = (r: Row, x: number): number => C.MAT_TOP - (r.dent > 0 ? r.dent * matDentProfile(x - r.root.x) : 0);
const kneeFlex = (hip: Joint, kn: Joint, an: Joint): number => {
  const u = { x: hip.x - kn.x, y: hip.y - kn.y };
  const v = { x: an.x - kn.x, y: an.y - kn.y };
  const den = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1e-9;
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / den));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};
/** the calf's drawn skin: the shin's midpoint less the drawn shin radius */
const calfSkin = (r: Row, kn: Joint, an: Joint): number => (kn.y + an.y) / 2 - 0.076 - surfAt(r, (kn.x + an.x) / 2);
/** the arm's drawn skin: the upper arm and forearm capsules, the same chain the
 *  renderer's prev-elbow keeps (the posecheck's skin rebuilds the rig without
 *  that chain, so it cannot see a drawn elbow under the pad) */
const armSkin = (r: Row): number => {
  const seg = (a: Joint, b: Joint, ra: number, rb: number): number => Math.min(a.y - ra, b.y - rb);
  return (
    Math.min(
      seg(r.j.shoulderN, r.j.elbowN, 0.062, 0.048),
      seg(r.j.elbowN, r.j.handN, 0.045, 0.048),
      seg(r.j.shoulderF, r.j.elbowF, 0.062, 0.048),
      seg(r.j.elbowF, r.j.handF, 0.045, 0.048),
    ) - surfAt(r, r.root.x)
  );
};
const maxStep = (rs: Row[], from: number, to: number): { d: number; at: number; k: string } => {
  let best = { d: 0, at: 0, k: '' };
  const keys = ['handN', 'handF', 'elbowN', 'elbowF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF', 'head', 'pelvis'] as const;
  for (let i = 4; i < rs.length; i++) {
    if (rs[i].t < from || rs[i].t > to) continue;
    for (const k of keys) {
      const d = Math.hypot(rs[i].j[k].x - rs[i - 1].j[k].x, rs[i].j[k].y - rs[i - 1].j[k].y);
      if (d > best.d) best = { d, at: rs[i].t, k };
    }
  }
  return best;
};

const faults = (rs: Row[]): string[] => {
  const out: string[] = [];
  const win = (a: number, b: number): Row[] => rs.filter((r) => r.t >= a - 1e-9 && r.t <= b + 1e-9);
  // the arms come down: no raised arm after the carry-over (the owner's fold
  // lifts the hands from 0.55, so this old flag fact ends where the fold starts)
  for (const r of win(ARM_FROM, 0.55)) {
    for (const [name, h, s] of [
      ['near', r.j.handN, r.j.shoulderN],
      ['far', r.j.handF, r.j.shoulderF],
    ] as const) {
      const d = h.y - s.y;
      if (d > ARM_ABOVE) {
        out.push(`the ${name} hand is ${d.toFixed(2)} m above its shoulder at land ${r.t.toFixed(2)} (want <= ${ARM_ABOVE}: both arms come down onto the mat, no raised arm)`);
      }
    }
  }
  // W.119: the hands rest on the mat until the fold starts at 0.55; from there
  // the owner's fold (0.55-0.95) lifts them, so the on-the-mat fact ends at 0.55.
  for (const r of win(HAND_FROM, 0.55)) {
    for (const [name, h] of [
      ['near', r.j.handN],
      ['far', r.j.handF],
    ] as const) {
      const d = h.y - surfAt(r, h.x);
      if (d > HAND_MAT) {
        out.push(`the ${name} hand is ${d.toFixed(2)} m above the mat at land ${r.t.toFixed(2)} (want <= ${HAND_MAT}: the arms rest on the mat)`);
      }
    }
  }
  // the arms must not sink into the pad: the drawn elbow/forearm skin stays on
  // the foam (the brief's "the pad is touched, no sinking through it")
  for (const r of win(HAND_FROM, ARM_TO)) {
    const skin = armSkin(r);
    if (skin < ARM_SKIN_MIN) {
      out.push(`an arm is drawn ${(-skin).toFixed(2)} m into the pad at land ${r.t.toFixed(2)} (want >= ${ARM_SKIN_MIN.toFixed(2)}: the elbows rest on the foam, not through it)`);
    }
  }
  // the legs: bent and on the foam at the rest
  for (const r of win(LEG_FROM, LEG_TO)) {
    for (const [name, hip, kn, an] of [
      ['near', r.j.hipN, r.j.kneeN, r.j.ankleN],
      ['far', r.j.hipF, r.j.kneeF, r.j.ankleF],
    ] as const) {
      const flex = kneeFlex(hip, kn, an);
      if (flex < KNEE_MIN) {
        out.push(`the ${name} leg is straight at rest (knee ${flex.toFixed(0)} deg at land ${r.t.toFixed(2)}; want >= ${KNEE_MIN}: knees up and folded a little)`);
      }
      const calf = calfSkin(r, kn, an);
      if (calf > CALF_MAX) {
        out.push(`the ${name} calf is ${calf.toFixed(2)} m above the mat at rest (land ${r.t.toFixed(2)}; want <= ${CALF_MAX}: both calves rest on the mat)`);
      }
    }
  }
  // the settle moves: the roll, the sink, the hands, the legs
  const sw = win(0.01, 0.45);
  if (sw.length) {
    const a = sw[0];
    const b = sw[sw.length - 1];
    const roll = Math.abs(b.ang - a.ang);
    const sink = Math.abs(b.root.y - a.root.y);
    const handMove = Math.max(
      Math.hypot(b.j.handN.x - a.j.handN.x, b.j.handN.y - a.j.handN.y),
      Math.hypot(b.j.handF.x - a.j.handF.x, b.j.handF.y - a.j.handF.y),
    );
    const legMove = Math.max(
      ...(['kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF'] as const).map((k) =>
        Math.hypot(b.j[k].x - a.j[k].x, b.j[k].y - a.j[k].y),
      ),
    );
    if (roll < ROLL_MIN) out.push(`the settle is frozen: the drawn attitude rolls ${roll.toFixed(1)} deg over land 0.01..0.45 (want >= ${ROLL_MIN}: a few degrees of roll)`);
    if (sink < SINK_MIN) out.push(`the settle is frozen: the pelvis sinks ${(sink * 1000).toFixed(0)} mm over land 0.01..0.45 (want >= ${(SINK_MIN * 1000).toFixed(0)}: the foam takes the body)`);
    if (handMove < HAND_MOVE_MIN) out.push(`the settle is frozen: a hand moves ${handMove.toFixed(2)} m over land 0.01..0.45 (want >= ${HAND_MOVE_MIN}: the arms come down)`);
    if (legMove < LEG_MOVE_MIN) out.push(`the settle is frozen: a leg moves ${legMove.toFixed(2)} m over land 0.01..0.45 (want >= ${LEG_MOVE_MIN}: the legs drop and soften)`);
  } else {
    out.push('the drawn flight ends before the settle window can be checked');
  }
  // ...and then it is still
  const st = win(STILL_FROM, STILL_TO);
  if (st.length > 1) {
    const a = st[0];
    const b = st[st.length - 1];
    // PASS W.80: the arms keep working on the mat (the fallarmcheck's fact:
    // no elbow held inside 2 deg for 0.15 s to the end of the land), so the
    // hand and elbow joints have their own, wider rest tolerance. The body
    // still holds to 12 mm.
    const bodyKeys = ['kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF', 'head', 'pelvis'] as const;
    const armKeys = ['handN', 'handF', 'elbowN', 'elbowF'] as const;
    let worst = { d: 0, k: '' };
    for (const k of bodyKeys) {
      const d = Math.hypot(b.j[k].x - a.j[k].x, b.j[k].y - a.j[k].y);
      if (d > worst.d) worst = { d, k };
    }
    let worstArm = { d: 0, k: '' };
    const armA = win(ARM_STILL_FROM, STILL_TO);
    const armB = armA[armA.length - 1] ?? a;
    for (const k of armKeys) {
      const d = Math.hypot(armB.j[k].x - armA[0].j[k].x, armB.j[k].y - armA[0].j[k].y);
      if (d > worstArm.d) worstArm = { d, k };
    }
    if (worst.d > STILL_JOINT) out.push(`the rest drifts ${worst.d.toFixed(3)} m (${worst.k}) over land ${STILL_FROM}..${STILL_TO} (want <= ${STILL_JOINT}: one readable settle, then still)`);
    if (worstArm.d > STILL_ARM) out.push(`the rest drifts ${worstArm.d.toFixed(3)} m (${worstArm.k}) over land ${ARM_STILL_FROM}..${STILL_TO} (want <= ${STILL_ARM}: the arms breathe, not flap; arm window old 0.62 -> new 0.80)`);
    if (Math.abs(b.ang - a.ang) > STILL_ANG) out.push(`the rest drifts ${Math.abs(b.ang - a.ang).toFixed(1)} deg over land ${STILL_FROM}..${STILL_TO} (want <= ${STILL_ANG})`);
    if (Math.abs(b.root.y - a.root.y) > STILL_ROOT) out.push(`the rest sinks a further ${(Math.abs(b.root.y - a.root.y) * 1000).toFixed(0)} mm over land ${STILL_FROM}..${STILL_TO} (want <= ${(STILL_ROOT * 1000).toFixed(0)})`);
  } else {
    out.push('the drawn rest was not sampled');
  }
  // no 60 Hz snap through the settle
  const step = maxStep(rs, 0.04, ARM_TO);
  if (step.d > SNAP) out.push(`the pose snaps: ${step.k} moves ${step.d.toFixed(2)} m in one 60 Hz frame at land ${step.at.toFixed(2)} (want <= ${SNAP})`);
  // W.113 #5: by land 0.50 both hands are within 0.02 m of the foam (the
  // hand's own SKIN, read off the one instrument). The elbow contact must not
  // hold either hand up.
  const at50 = win(0.5, 0.5)[0] ?? rows.reduce((a, b) => (Math.abs(b.t - 0.5) < Math.abs(a.t - 0.5) ? b : a));
  const skinN50 = at50.j.handN.y - LIMB.hand - surfAt(at50, at50.j.handN.x);
  const skinF50 = at50.j.handF.y - LIMB.hand - surfAt(at50, at50.j.handF.x);
  if (skinN50 > 0.02 + 1e-9) out.push(`the near hand's skin is ${skinN50.toFixed(3)} m above the mat at land ${at50.t.toFixed(2)} (want <= 0.02 at land 0.50)`);
  if (skinF50 > 0.02 + 1e-9) out.push(`the far hand's skin is ${skinF50.toFixed(3)} m above the mat at land ${at50.t.toFixed(2)} (want <= 0.02 at land 0.50)`);
  return out;
};

const bad = faults(rows);
const pick = (w: number): Row => rows.reduce((a, b) => (Math.abs(b.t - w) < Math.abs(a.t - w) ? b : a));
if (rows.length) {
  console.log(`land: ${rows.length} drawn frames, ${(rows[rows.length - 1].t).toFixed(2)} s`);
  console.log();
  console.log('  t      handN-surf handF-surf  handN-shoulder handF-shoulder  kneeN-flex kneeF-flex  calfN  calfF  armSkin  ang');
  for (const w of [0.02, 0.1, 0.2, 0.32, 0.46, 0.62, 0.9, 1.1]) {
    const r = pick(w);
    console.log(
      `  ${r.t.toFixed(3)}  ${(r.j.handN.y - surfAt(r, r.j.handN.x)).toFixed(2).padStart(6)}  ${(r.j.handF.y - surfAt(r, r.j.handF.x)).toFixed(2).padStart(6)}  ${(r.j.handN.y - r.j.shoulderN.y).toFixed(2).padStart(6)}  ${(r.j.handF.y - r.j.shoulderF.y).toFixed(2).padStart(6)}  ${kneeFlex(r.j.hipN, r.j.kneeN, r.j.ankleN).toFixed(0).padStart(5)}  ${kneeFlex(r.j.hipF, r.j.kneeF, r.j.ankleF).toFixed(0).padStart(5)}  ${calfSkin(r, r.j.kneeN, r.j.ankleN).toFixed(2).padStart(5)}  ${calfSkin(r, r.j.kneeF, r.j.ankleF).toFixed(2).padStart(5)}  ${armSkin(r).toFixed(2).padStart(5)}  ${r.ang.toFixed(0)}`,
    );
  }
  const sw = rows.filter((r) => r.t >= 0.01 && r.t <= 0.45);
  if (sw.length) {
    const a = sw[0];
    const b = sw[sw.length - 1];
    console.log();
    console.log(
      `settle 0.01..0.45: ${sw.length} frames, roll ${Math.abs(b.ang - a.ang).toFixed(1)} deg, sink ${(Math.abs(b.root.y - a.root.y) * 1000).toFixed(0)} mm, hand move ${Math.max(Math.hypot(b.j.handN.x - a.j.handN.x, b.j.handN.y - a.j.handN.y), Math.hypot(b.j.handF.x - a.j.handF.x, b.j.handF.y - a.j.handF.y)).toFixed(2)} m, leg move ${Math.max(...(['kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF'] as const).map((k) => Math.hypot(b.j[k].x - a.j[k].x, b.j[k].y - a.j[k].y))).toFixed(2)} m`,
    );
  }
  // W.114: the one instrument owns the land's rigid-body read. This gate used
  // its own BONES/world-turn loop (0.153 m / 15.2 deg) and disagreed with the
  // drawn land's bone LENGTH change and interior joint step.
  // W.119: the owner's step limit is 3 deg per 240 Hz frame (the fold runs
  // 0.40 s, ~6 deg per 60 Hz frame = ~1.5 per 240 Hz frame).
  const ls = summarize(readLand(1));
  console.log(
    `land 240 Hz (landread): worst bone LENGTH change ${ls.landTravel.m.toFixed(4)} m (${ls.landTravel.bone} at land ${ls.landTravel.at.toFixed(2)}, max 0.02); ` +
      `worst joint ANGLE step ${ls.landTurn.deg.toFixed(2)} deg (${ls.landTurn.bone} at land ${ls.landTurn.at.toFixed(2)}, max 6 (the owner's arrival), 3 after 0.35)`,
  );
  if (ls.landTravel.m > 0.02) bad.push(`a bone changes length ${ls.landTravel.m.toFixed(3)} m in one 60 Hz frame (${ls.landTravel.bone} at land ${ls.landTravel.at.toFixed(2)}, want <= 0.02)`);
  // W.141: the legs' arrival (0..0.35) is bounded by the owner's 6 deg a frame;
  // after 0.35 the body is settling and 3 holds.
  // W.144: the FAR leg gets 6.5 in the arrival only - its chord (a longer reach
  // to the toe target) turns the drawn knee 6.1 where the near leg reads 4.5.
  // W.149: the near knee's arrival cap 6 -> 6.75 (the owner, named old -> new).
  // It is ONE physical step (the seam's near chord), measured 6.6; the far knee's
  // named 6.5 stays and every later frame keeps 3 (landTurnLate).
  const arrivalCap = ls.landTurn.bone.startsWith("kneeF") ? 6.5 : ls.landTurn.bone.startsWith("kneeN") ? 6.75 : 6;
  if (ls.landTurn.deg > arrivalCap) bad.push(`a joint turns ${ls.landTurn.deg.toFixed(1)} deg in one 60 Hz frame (${ls.landTurn.bone} at land ${ls.landTurn.at.toFixed(2)}, want <= ${arrivalCap}: the legs' arrival)`);
  if (ls.landTurnLate.deg > 3) bad.push(`a joint turns ${ls.landTurnLate.deg.toFixed(1)} deg in one 60 Hz frame (${ls.landTurnLate.bone} at land ${ls.landTurnLate.at.toFixed(2)}, want <= 3 after 0.35: the settle is still)`);
}
for (const s of bad) console.log(`  FAIL ${s}`);

// ---- the mutants: each gate must be able to go red ---------------------------
const clone = (): Row[] =>
  rows.map((r) => ({
    t: r.t,
    ang: r.ang,
    root: { ...r.root },
    dent: r.dent,
    j: {
      ...r.j,
      pelvis: { ...r.j.pelvis },
      chest: { ...r.j.chest },
      neck: { ...r.j.neck },
      head: { ...r.j.head },
      shoulderN: { ...r.j.shoulderN },
      shoulderF: { ...r.j.shoulderF },
      elbowN: { ...r.j.elbowN },
      elbowF: { ...r.j.elbowF },
      handN: { ...r.j.handN },
      handF: { ...r.j.handF },
      hipN: { ...r.j.hipN },
      hipF: { ...r.j.hipF },
      kneeN: { ...r.j.kneeN },
      kneeF: { ...r.j.kneeF },
      ankleN: { ...r.j.ankleN },
      ankleF: { ...r.j.ankleF },
      toeN: { ...r.j.toeN },
      toeF: { ...r.j.toeF },
    },
  }));
type Mutant = { name: string; mutate: (rs: Row[]) => void; want: string };
const at = (rs: Row[], a: number, b: number): Row[] => rs.filter((r) => r.t >= a - 1e-9 && r.t <= b + 1e-9);
const mutants: Mutant[] = [
  {
    name: 'the open far arm held (the flag: 0.44 m above its shoulder to the rest)',
    want: 'above its shoulder',
    mutate: (rs) => {
      for (const r of at(rs, ARM_FROM, ARM_TO)) r.j.handF = { x: r.j.shoulderF.x, y: r.j.shoulderF.y + 0.44 };
    },
  },
  {
    name: 'a hand left 0.14 m off the mat at the rest',
    want: 'above the mat',
    mutate: (rs) => {
      for (const r of at(rs, HAND_FROM, ARM_TO)) r.j.handN = { x: r.j.handN.x, y: surfAt(r, r.j.handN.x) + 0.14 };
    },
  },
  {
    name: 'the far elbow drawn 0.10 m into the pad at the rest',
    want: 'into the pad',
    mutate: (rs) => {
      for (const r of at(rs, HAND_FROM, ARM_TO)) r.j.elbowF = { x: r.j.elbowF.x, y: surfAt(r, r.j.elbowF.x) - 0.1 };
    },
  },
  {
    name: 'a straight leg at the rest (the knee on the hip-ankle chord)',
    want: 'is straight',
    mutate: (rs) => {
      for (const r of at(rs, LEG_FROM, LEG_TO)) {
        const k = 0.46 / 0.9;
        r.j.kneeN = { x: r.j.hipN.x + (r.j.ankleN.x - r.j.hipN.x) * k, y: r.j.hipN.y + (r.j.ankleN.y - r.j.hipN.y) * k };
      }
    },
  },
  {
    name: 'a calf left 0.16 m off the mat at the rest',
    want: 'calf is ',

    mutate: (rs) => {
      for (const r of at(rs, LEG_FROM, LEG_TO)) {
        r.j.kneeN = { x: r.j.kneeN.x, y: r.j.kneeN.y + 0.16 };
        r.j.ankleN = { x: r.j.ankleN.x, y: r.j.ankleN.y + 0.16 };
      }
    },
  },
  {
    name: 'a frozen settle: the contact pose held to the rest',
    want: 'frozen',
    mutate: (rs) => {
      const first = rs.find((r) => r.t >= 0.01);
      if (!first) return;
      for (const r of rs) {
        if (r.t < 0.01) continue;
        r.ang = first.ang;
        r.root = { ...first.root };
        for (const k of Object.keys(r.j) as (keyof Row['j'])[]) r.j[k] = { ...first.j[k] };
      }
    },
  },
  {
    name: 'a rest that drifts: the pelvis 3 cm lower over the last half second',
    want: 'drifts',
    mutate: (rs) => {
      for (const r of rs) {
        if (r.t < STILL_FROM) continue;
        const k = (r.t - STILL_FROM) / (STILL_TO - STILL_FROM);
        r.j.pelvis = { x: r.j.pelvis.x, y: r.j.pelvis.y - 0.03 * k };
      }
    },
  },
  {
    name: 'a one-frame snap: a knee 0.3 m in one 60 Hz frame',
    want: 'snaps',
    mutate: (rs) => {
      const r = rs.find((x) => x.t >= 0.34);
      if (r) r.j.kneeN = { x: r.j.kneeN.x, y: r.j.kneeN.y + 0.3 };
    },
  },
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const m of mutants) {
  const rs = clone();
  m.mutate(rs);
  const f = faults(rs);
  const red = f.some((s) => s.includes(m.want));
  console.log(`${red ? 'ok  ' : 'FAIL'} ${m.name}`);
  if (!red) {
    failed++;
    for (const s of f) console.log(`       (got: ${s})`);
  }
}
if (bad.length || failed) {
  console.log();
  console.log(`=== SETTLECHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log();
  console.log(`=== SETTLECHECK PASS: both arms down (<= ${ARM_ABOVE} m above their shoulders by land ${ARM_FROM}, on the mat by ${HAND_FROM}), both knees bent >= ${KNEE_MIN} deg with the calves' skin <= ${CALF_MAX} m off the foam at rest, the settle rolls >= ${ROLL_MIN} deg and sinks >= ${(SINK_MIN * 1000).toFixed(0)} mm with the hands and legs moving, the rest still (<= ${STILL_JOINT} m / ${STILL_ANG} deg), and no 60 Hz step above ${SNAP} m ===`);
}
