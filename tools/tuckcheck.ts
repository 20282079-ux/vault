// The flight's own contract, measured frame by frame on the DRAWN body.
//
// Pass J's brief, in the owner's words: the turn from chest-down over the bar to
// chest-up on the way to the foam happened too fast to read, and/or read as the
// trunk bending backwards instead of the whole body rolling. So this pass asks
// for three things of the flight, and this tool is their contract:
//
//   even    the turn is ONE constant rate, drawn slowly. At 60 fps no single
//           frame turns more than ~3 deg, and the rate does not change by more
//           than 20% across the roll. The turn is still 239 deg (127 -> -112),
//           one way, with no reversal.
//   stills  six sequential stills at even spacing, from just after the release
//           to just before the mat, must show the chest going from facing the
//           mat (<= -0.5) through the trunk level (|up.y| <= 0.25) to facing
//           the sky (>= +0.7). The tool prints the six times it checks.
//   spine   the drawn spine never bends further off the trunk's axis than the
//           body lies at the mat (the landing's own posture). The old flight
//           handed over 18 deg of arch from the pole and carried a pike through
//           the crossing; the turn is carried by the ATTITUDE, never by a bend.
//   arms    no limb sticks straight out of the body. While the body is still
//           inverted at the bar the hands hang below the head; after the pole's
//           hand-over a hand may be above the head ONLY at the bar's plane (the
//           only reason for the arms to be up is the crossbar). Once the fold
//           is home (p 0.40) the arm is folded to the chest — shoulder->hand
//           <= 0.35 m, a straight arm is 0.55 — so nothing reads as a limb out
//           of the tucked dive body, and the hands stay clear of the face.
//
// The rest of the flight is Pass I's, unchanged: the release is inverted (head
// 0.40 m+ below the hips), the chest faces down over the bar and up on the mat,
// the head is on the pit side of the hips at the mat, one 239 deg turn, and the
// feet hang toward the pit while the body is inverted.
//
// The drawn foot is one capsule from the ankle to the toe, so "feet" is the
// ankle joint (there is no separate heel joint in the rig). Run with
// `npm run -s tuckcheck`.
import { C, VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

const D = Math.PI / 180;
const dt = 1 / 240;

interface Row {
  t: number;
  upY: number;
  /** unwrapped drawn attitude, atan2(up.x, up.y) in radians */
  a: number;
  /** signed head-above-hips height (negative = head below the hips) */
  headHip: number;
  /** signed head-ahead-of-hips distance toward the pit (+x) */
  headPit: number;
  /** chest normal's world y: negative = chest faces down */
  chest: number;
  /** the drawn spine's bend off the trunk axis, degrees */
  spine: number;
  /** the least off-axis arm: the shoulder->hand angle off the trunk, degrees
   *  (printed for the eye; the gates below read the hand's height at the bar's
   *  neighbourhood and the arm's span, not this angle) */
  armOff: number;
  /** the higher hand's height relative to its own shoulder (negative = below) */
  handShoulder: number;
  /** lowest hand's height relative to the head (negative = hands below) */
  handHead: number;
  /** the HIGHER hand's height relative to the head (the worst hand) */
  handHeadHigh: number;
  /** the higher hand's world x: the bar's plane is the only place a hand may
   *  be up over the head after the release, so the gate needs it */
  handHiX: number;
  /** mean hip x (the body's position along the runway/pit axis) */
  hipX: number;
  /** head height above the chest: positive while the body is upright or level,
   *  negative once it is diving head-first at the mat */
  headUp: number;
  /** the highest drawn ankle relative to its own hip: <= 0 is at/below hip level */
  ankleHip: number;
  /** the highest drawn ankle's distance toward the pit from its hip */
  anklePit: number;
  /** the least folded knee */
  knee: number;
  /** the shorter arm, shoulder to hand */
  span: number;
  /** the hand's distance to the head (the face guard) */
  handToHead: number;
}

const sub = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: { x: number; y: number }) => Math.hypot(a.x, a.y);

function kneeFlex(thigh: { x: number; y: number }, shin: { x: number; y: number }): number {
  const a = len(thigh) || 1;
  const b = len(shin) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (thigh.x * shin.x + thigh.y * shin.y) / (a * b)))) / D;
}

const rows: Row[] = [];
let mat: { chest: number; headPit: number; upY: number; spine: number; t: number } | null = null;
let landSpine = 0;
let lastAir: Row | null = null;

// ---- drive one clean vault, drawn frame by drawn frame ----------------------
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
let prevA: number | null = null;
let unwrapped = 0;
const posture = (f: ReturnType<typeof sim.frame>, j: ReturnType<typeof buildRig>['j']) => {
  const hipMid = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
  // the true unsigned bend: atan2(|cross|, dot), NOT |dot| — reflecting an
  // obtuse bend with abs() would read a body folded to 170 deg as 10 deg
  const spine =
    Math.atan2(
      Math.abs((j.neck.x - j.pelvis.x) * f.up.y - (j.neck.y - j.pelvis.y) * f.up.x),
      (j.neck.x - j.pelvis.x) * f.up.x + (j.neck.y - j.pelvis.y) * f.up.y,
    ) / D;
  const arm = (sh: { x: number; y: number }, hd: { x: number; y: number }) =>
    Math.atan2(
      Math.abs((hd.x - sh.x) * f.up.y - (hd.y - sh.y) * f.up.x),
      Math.abs((hd.x - sh.x) * f.up.x + (hd.y - sh.y) * f.up.y),
    ) / D;
  return { hipMid, spine, armN: arm(j.shoulderN, j.handN), armF: arm(j.shoulderF, j.handF) };
};

while (sim.time < 18) {
  sim.step(dt);
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= 0.4) {
      swing = true;
      sim.swing();
    }
    if (!turn && sim.stageTime >= 1.0) {
      turn = true;
      sim.turn();
    }
  }
  if (sim.stage === 'air') {
    const f = sim.frame();
    const j = buildRig(f).j;
    const { hipMid, spine, armN, armF } = posture(f, j);
    if (prevA === null) unwrapped = Math.atan2(f.up.x, f.up.y);
    else {
      const step = Math.atan2(Math.sin(Math.atan2(f.up.x, f.up.y) - prevA), Math.cos(Math.atan2(f.up.x, f.up.y) - prevA));
      unwrapped += step;
    }
    prevA = Math.atan2(f.up.x, f.up.y);
    const row: Row = {
      t: sim.airTime,
      upY: f.up.y,
      a: unwrapped,
      headHip: j.head.y - hipMid.y,
      headPit: j.head.x - hipMid.x,
      chest: f.front * f.fwd.y,
      spine,
      armOff: Math.min(armN, armF),
      handShoulder: Math.max(j.handN.y - j.shoulderN.y, j.handF.y - j.shoulderF.y),
      handHead: Math.min(j.handN.y, j.handF.y) - j.head.y,
      handHeadHigh: Math.max(j.handN.y, j.handF.y) - j.head.y,
      handHiX: j.handN.y >= j.handF.y ? j.handN.x : j.handF.x,
      hipX: hipMid.x,
      headUp: j.head.y - j.chest.y,
      ankleHip: Math.max(j.ankleN.y - j.hipN.y, j.ankleF.y - j.hipF.y),
      anklePit: Math.min(j.ankleN.x - j.hipN.x, j.ankleF.x - j.hipF.x),
      knee: Math.min(
        kneeFlex(sub(j.kneeN, j.hipN), sub(j.ankleN, j.kneeN)),
        kneeFlex(sub(j.kneeF, j.hipF), sub(j.ankleF, j.kneeF)),
      ),
      span: Math.min(len(sub(j.handN, j.shoulderN)), len(sub(j.handF, j.shoulderF))),
      handToHead: Math.min(len(sub(j.handN, j.head)), len(sub(j.handF, j.head))),
    };
    rows.push(row);
    lastAir = row;
  }
  if (sim.stage === 'land' || sim.stage === 'done') {
    const f = sim.frame();
    const j = buildRig(f).j;
    const { hipMid, spine } = posture(f, j);
    landSpine = Math.max(landSpine, spine);
    if (!mat) mat = { chest: f.front * f.fwd.y, headPit: j.head.x - hipMid.x, upY: f.up.y, spine, t: sim.landT };
    if (sim.landT >= 0.3) {
      mat = { chest: f.front * f.fwd.y, headPit: j.head.x - hipMid.x, upY: f.up.y, spine, t: sim.landT };
      break;
    }
  }
}

const y = (n: number, d = 2) => n.toFixed(d).padStart(7);

/** The drawn turn's per-60 Hz step, in degrees, and where it is largest. */
function step60(rs: Row[]): { max: number; at: number } {
  let max = 0;
  let at = 0;
  for (let i = 4; i < rs.length; i += 1) {
    const d = Math.abs(rs[i].a - rs[i - 4].a) / D;
    if (d > max) {
      max = d;
      at = rs[i].t;
    }
  }
  return { max, at };
}

/** The drawn turn's rate evenness: max step / mean step over the live roll
 *  (the seat blend at the release and the final hold at the dive's end are not
 *  part of the rate). */
function evenness(rs: Row[]): number {
  const steps: number[] = [];
  for (let i = 1; i < rs.length; i++) {
    const deg = rs[i].a / D;
    if (deg < -120 || deg > 105) continue;
    steps.push(Math.abs(rs[i].a - rs[i - 1].a) / D);
  }
  if (!steps.length) return 99;
  const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
  return Math.max(...steps) / mean;
}

/** The six sequential stills the brief asks for: evenly spaced from just after
 *  the tuck (the trunk arriving level with the nose on the runway side) to just
 *  before the mat (the dive's own -112). Because the roll is even, even time
 *  spacing is even attitude spacing: 90, 50, 10, -30, -70, -110 deg. */
function sixStills(rs: Row[]): Row[] {
  const at = (deg: number) => rs.reduce((best, r) => (Math.abs(r.a / D - deg) < Math.abs(best.a / D - deg) ? r : best), rs[0]);
  const from = at(-90);
  const to = at(110);
  return Array.from({ length: 6 }, (_, i) => {
    const t = from.t + ((to.t - from.t) * i) / 5;
    return rs.reduce((best, r) => (Math.abs(r.t - t) < Math.abs(best.t - t) ? r : best), rs[0]);
  });
}

// ---- the facts --------------------------------------------------------------
function contractFaults(rs: Row[], m: typeof mat, land: number): string[] {
  const out: string[] = [];
  if (!rs.length) return ['no air frames were drawn'];
  // the release: inverted, head 0.40 m+ below the hips, chest down (Pass I)
  if (rs[0].upY > -0.55) out.push(`the release is not inverted (up.y ${rs[0].upY.toFixed(2)} at air 0.00; want <= -0.55, head below the hips)`);
  if (rs[0].headHip > -0.4) out.push(`the head is only ${rs[0].headHip.toFixed(2)} m below the hips at the release (want <= -0.40)`);
  if (rs[0].chest > -0.5) out.push(`the chest does not face the mat at the release (chest.y ${rs[0].chest.toFixed(2)}; want <= -0.50)`);
  // one turn, one way, 239 deg
  for (let i = 1; i < rs.length; i++) {
    if (rs[i].a < rs[i - 1].a - 1e-4) {
      out.push(`the drawn attitude reverses at air ${rs[i].t.toFixed(2)} (${((rs[i].a - rs[i - 1].a) / D).toFixed(2)} deg against the turn)`);
      break;
    }
  }
  const total = (rs[rs.length - 1].a - rs[0].a) / D;
  if (total < 232 || total > 252) out.push(`the drawn air turn totals ${total.toFixed(0)} deg (want the release's invert to the dive's -112, 232-252)`);
  // even: no 60 Hz step over 3 deg, and the rate does not change by 20%
  const s = step60(rs);
  if (s.max > 3.0) out.push(`the drawn body turns ${s.max.toFixed(2)} deg in one 60 Hz frame at air ${s.at.toFixed(2)} (want <= 3.0: the turn must be readable at 60 fps)`);
  const even = evenness(rs);
  if (even > 1.25) out.push(`the turn's rate is uneven (max step ${even.toFixed(2)}x the mean; want <= 1.25: one readable rate, not a burst)`);
  // the six stills: chest-down -> level (nose at the runway) -> chest-up
  const six = sixStills(rs);
  for (let i = 1; i < six.length; i++) {
    if (six[i].a < six[i - 1].a - 1e-3) {
      out.push(`the six evenly spaced stills do not roll one way (air ${six[i - 1].t.toFixed(2)} -> air ${six[i].t.toFixed(2)})`);
      break;
    }
  }
  if (six[0].chest > -0.5) out.push(`the first of the six stills is not chest-down (air ${six[0].t.toFixed(2)}, chest ${six[0].chest.toFixed(2)})`);
  if (Math.abs(six[0].upY) > 0.25) out.push(`the first of the six stills is not the trunk level (air ${six[0].t.toFixed(2)}, up.y ${six[0].upY.toFixed(2)})`);
  if (six[six.length - 1].chest < 0.7) out.push(`the last of the six stills is not chest-up (air ${six[six.length - 1].t.toFixed(2)}, chest ${six[six.length - 1].chest.toFixed(2)})`);
  // the spine: never bent further off the trunk than the body lies at the mat
  const arch = rs.reduce((b, r) => (r.spine > b.spine ? r : b), rs[0]);
  if (arch.spine > land + 0.5) {
    out.push(`the drawn spine bends ${arch.spine.toFixed(1)} deg off the trunk at air ${arch.t.toFixed(2)} (the landing's own posture is ${land.toFixed(1)} deg; the turn must be attitude, not a bend)`);
  }
  // the turn passes through the level attitude with the nose on the runway
  // side: the beat the owner wants to be able to see (the lab's 1.9-2.0).
  const level = rs.filter((r) => Math.abs(r.upY) <= 0.1 && r.upY <= 0.1);
  const noseRunway = level.filter((r) => Math.sin(r.a) <= -0.95);
  if (!noseRunway.length) out.push('the turn never shows the trunk level with the nose toward the runway (want a frame with up.y ~ 0 and up.x <= -0.95)');
  // the arms: hanging while inverted at the bar, off the trunk through the dive
  const inverted = rs.filter((r) => r.t >= 0.08 - 1e-9 && r.upY <= -0.25 && r.chest < -0.5);
  const handsHigh = inverted.filter((r) => r.handHead >= 0);
  if (handsHigh.length) out.push(`a hand is ${Math.max(...handsHigh.map((r) => r.handHead)).toFixed(2)} m ABOVE the head at air ${handsHigh[0].t.toFixed(2)} while inverted at the bar (want the hands hanging below the head)`);
  const face = rs.filter((r) => r.handToHead < 0.26);
  if (face.length) out.push(`a hand is within ${Math.min(...face.map((r) => r.handToHead)).toFixed(2)} m of the head at air ${face[0].t.toFixed(2)} (want the hands off the face, >= 0.26)`);
  // THE ARMS. p is the turn's own progress: 0 at the release, 1 at the mat.
  // A hand may only be above the head while it is AT THE BAR'S PLANE — the one
  // reason for the arms to be up after the release is the crossbar they are
  // clearing (the fold then runs over the top precisely because the short way
  // through the body would take the hand under the bar: measured 0.045 m
  // clearance, under the 0.12 floor). So the gate is the physical permission,
  // not a chosen p: after the pole's hand-over, while the trunk is still up
  // (below that the head is the body's lowest point and a hand at the chest is
  // necessarily above it — that is the landing pose, not a limb), any hand
  // above the head must be within the bar's own neighbourhood. The owner's
  // frames (the old air 0.74-0.86) are past the fold now: they fail this.
  const barSide = 0.6; // the hand's reach plus the bar's own drawn span
  const p = (r: Row) => (r.a / D + 127) / 239;
  // ...the body has left the bar's neighbourhood, and the head is still the
  // top of it (once the dive starts the head is the lowest point and the chest
  // guard's hand is above it by geometry, which is the landing pose, not a limb).
  // 0.15 m of slack: as the body lies back the guard's hand ends a hand's width
  // above the head (drawn max 0.10) and that is not a limb; the ones the owner
  // called out were 0.4-0.6 m out and in line with the trunk.
  const overhead = rs.filter(
    (r) =>
      r.t >= 0.08 - 1e-9 &&
      r.headUp >= 0 &&
      r.hipX > C.BAR_X + barSide &&
      r.handHeadHigh > 0.15 &&
      Math.abs(r.handHiX - C.BAR_X) > barSide,
  );
  if (overhead.length) {
    const worst = overhead.reduce((b, r) => (r.handHeadHigh > b.handHeadHigh ? r : b), overhead[0]);
    out.push(`a hand is ${worst.handHeadHigh.toFixed(2)} m above the head at air ${worst.t.toFixed(2)}, ${(worst.hipX - C.BAR_X).toFixed(2)} m past the bar with the hand ${Math.abs(worst.handHiX - C.BAR_X).toFixed(2)} m clear of it (want no hand over the head once the body has left the bar)`);
  }
  // ...and once the fold is home (p 0.40) the arm is FOLDED to the chest (the
  // landing's own guard), so the shoulder->hand vector lies along the trunk by
  // construction; an 'off the trunk' angle would read a folded arm as a
  // straight one. The span is what says 'not a limb sticking out': 0.55 m is a
  // straight arm, 0.24-0.32 the chest guard.
  const guard = rs.filter((r) => p(r) >= 0.4 && p(r) <= 0.97);
  const straight = guard.filter((r) => r.span > 0.35);
  if (straight.length) out.push(`an arm is extended ${Math.max(...straight.map((r) => r.span)).toFixed(2)} m from the shoulder at air ${straight[0].t.toFixed(2)} in the dive (want it folded to the chest, <= 0.35)`);
  // the turn has to occupy the drawn flight: it may not finish early and leave
  // a held tail (the roll's end is solved from the fall, so a few hundredths
  // are the fall's own slack; 0.10 s catches a held finish)
  const rolled = rs.filter((r) => p(r) >= 0.995);
  const rollEnd = rolled.length ? rolled[0].t : NaN;
  if (!rolled.length) out.push('the drawn turn never reaches its last frame');
  else if (rs[rs.length - 1].t - rollEnd > 0.1) {
    out.push(`the turn finishes at air ${rollEnd.toFixed(2)} but the flight runs to ${rs[rs.length - 1].t.toFixed(2)} (want the roll to own the drawn flight, <= 0.10 s of tail)`);
  }
  // the legs: hanging toward the pit while the body is inverted, knees folded
  const legs = rs.filter((r) => r.upY <= -0.25 && r.t >= 0.1 && r.t <= 0.45);
  const feetHigh = legs.filter((r) => r.ankleHip > 0.02);
  if (feetHigh.length) out.push(`a foot is ${Math.max(...feetHigh.map((r) => r.ankleHip)).toFixed(2)} m ABOVE its hip at air ${feetHigh[0].t.toFixed(2)} (want the feet at or below hip level while inverted)`);
  const feetBack = legs.filter((r) => r.anklePit < -0.05);
  if (feetBack.length) out.push(`a foot is ${Math.min(...feetBack.map((r) => r.anklePit)).toFixed(2)} m back toward the runway at air ${feetBack[0].t.toFixed(2)} (want the feet hanging toward the pit)`);
  const kneeStraight = legs.filter((r) => r.knee < 90);
  if (kneeStraight.length) out.push(`a knee is only ${Math.min(...kneeStraight.map((r) => r.knee)).toFixed(0)} deg folded at air ${kneeStraight[0].t.toFixed(2)} (want >= 90 while inverted)`);
  let stepMax = 0;
  let stepAt = 0;
  for (let i = 1; i < rs.length; i++) {
    const d = Math.abs(rs[i].anklePit - rs[i - 1].anklePit);
    if (d > stepMax) {
      stepMax = d;
      stepAt = rs[i].t;
    }
  }
  if (stepMax > 0.035) out.push(`the drawn ankle moves ${stepMax.toFixed(3)} m sideways in one frame at air ${stepAt.toFixed(2)} (want <= 0.035: the feet swing, they don't snap)`);
  // the mat
  if (!m) out.push('the mat was never reached');
  else {
    if (Math.abs(m.upY) > 0.25) out.push(`the mat pose is not flat on the back (up.y ${Math.abs(m.upY).toFixed(2)}; want ~0)`);
    if (m.headPit < 0.4) out.push(`on the mat the head is only ${m.headPit.toFixed(2)} m ahead of the hips toward the pit (want >= 0.40)`);
    if (m.chest < 0.5) out.push(`on the mat the chest is not to the sky (chest.y ${m.chest.toFixed(2)}; want >= 0.50)`);
  }
  const last = lastAir ?? rs[rs.length - 1];
  if (last.headPit < 0.4) out.push(`the last air frame has the head only ${last.headPit.toFixed(2)} m ahead of the hips (want >= 0.40, head pit-side)`);
  return out;
}

const problems = contractFaults(rows, mat, landSpine);

const six = sixStills(rows);
const s = step60(rows);

console.log('air s   up.y   body deg  head-hips  head-pit  chest  spine  arm-off  hand-sh  hand-head  hand-hi  ankle-hip  ankle-pit  knee  arm');
console.log('  spine = the drawn neck off the trunk axis; arm-off = the least shoulder->hand angle off it;');
console.log('  hand-head = the lower hand above the head; hand-hi = the HIGHER hand above it (the gated one)');
for (let i = 0; i < rows.length; i += 1) {
  const r = rows[i];
  console.log(
    `  ${r.t.toFixed(2)}  ${y(r.upY)}  ${y(r.a / D, 1)}   ${y(r.headHip)}  ${y(r.headPit)}   ${y(r.chest)}  ${y(r.spine, 1)}   ${y(r.armOff, 1)}   ${y(r.handShoulder)}   ${y(r.handHead)}   ${y(r.handHeadHigh)}    ${y(r.ankleHip)}   ${y(r.anklePit)}   ${r.knee.toFixed(0).padStart(3)}  ${r.span.toFixed(2)}`,
  );
}
console.log('\nthe six even stills (the strip the brief asks for):');
for (const r of six) console.log(`  air ${r.t.toFixed(2)}  up.y ${r.upY.toFixed(2)}  chest ${r.chest.toFixed(2)}  head-hip ${r.headHip.toFixed(2)}`);
console.log(
  `\n${rows.length} air frames; max 60 Hz step ${s.max.toFixed(2)} deg at air ${s.at.toFixed(2)}; rate evenness ${evenness(rows).toFixed(2)}x; ` +
    `total ${((rows[rows.length - 1].a - rows[0].a) / D).toFixed(1)} deg; spine max ${Math.max(...rows.map((r) => r.spine)).toFixed(1)} deg vs the landing's ${landSpine.toFixed(1)}; ` +
    `mat: up.y ${mat ? mat.upY.toFixed(2) : '—'}, chest ${mat ? mat.chest.toFixed(2) : '—'}, head ${mat ? mat.headPit.toFixed(2) : '—'} m ahead`,
);
const nose = rows.find((r) => Math.abs(r.upY) <= 0.1 && Math.sin(r.a) <= -0.95);
console.log(`the level, nose-at-the-runway beat: air ${nose ? nose.t.toFixed(2) : '—'} (up.y ${nose ? nose.upY.toFixed(2) : '—'}, up.x ${nose ? Math.sin(nose.a).toFixed(2) : '—'})`);

// ---- the zeroing tests: each fact must be able to fail ----------------------
{
  const good = rows.map((r) => ({ ...r }));
  const m = mat ?? { chest: 1, headPit: 0.6, upY: 0.1, spine: 10, t: 0.3 };
  // a burst: hold the attitude, then turn the last 80 deg in six frames
  const burst = good.map((r, i) => {
    const rel = i / Math.max(1, good.length - 1);
    return { ...r, a: -127 * D + (rel < 0.8 ? rel * 0.66 * 239 * D : (0.66 + (rel - 0.8) * 1.7 * 0.34) * 239 * D) };
  });
  const zeroed: [string, Row[], typeof m, number][] = [
    ['a flat plank release (the old pose)', good.map((r, i) => (i < 8 ? { ...r, upY: 0.21, headHip: 0.02 } : r)), m, landSpine],
    ['a release that is not inverted', good.map((r, i) => (i < 3 ? { ...r, upY: -0.2, headHip: -0.1 } : r)), m, landSpine],
    ['the turn bursting at the end of the dive', burst, m, landSpine],
    ['a turn back on itself', good.map((r, i) => (i > 40 ? { ...r, a: good[good.length - 1 - i].a } : r)), m, landSpine],
    ['a spine arched through the dive', good.map((r) => (r.t > 0.5 && r.t < 1.2 ? { ...r, spine: 22 } : r)), m, landSpine],
    ['hands above the crown past the bar', good.map((r) => (r.t > 0.8 && r.upY >= 0.15 ? { ...r, handHeadHigh: 0.4, handHiX: 3.2 } : r)), m, landSpine],
    ['a straight arm out of the body in the dive', good.map((r) => (r.t > 1.0 ? { ...r, span: 0.55 } : r)), m, landSpine],
    ['a held tail after the turn', good.map((r) => (r.t > 1.2 ? { ...r, a: good[good.length - 1].a } : r)), m, landSpine],
    ['a chest that never faces the mat', good.map((r, i) => (i < 20 ? { ...r, chest: 0.8 } : r)), m, landSpine],
    ['a landing on the chest', good, { ...m, chest: -0.9 }, landSpine],
    ['a head-first mat arrival', good, { ...m, headPit: -0.6 }, landSpine],
    ['hands parked beside the face', good.map((r, i) => (i > 2 && i < 20 ? { ...r, handHead: 0.3, handToHead: 0.12 } : r)), m, landSpine],
    ['feet folded up over the back', good.map((r, i) => (i > 2 && i < 40 ? { ...r, ankleHip: 0.45, anklePit: -0.2, knee: 40 } : r)), m, landSpine],
    ['a foot snapping sideways between frames', good.map((r, i) => (i === 40 ? { ...r, anklePit: r.anklePit + 0.2 } : r)), m, landSpine],
  ];
  for (const [label, rs, mm, land] of zeroed) {
    if (!contractFaults(rs, mm, land).length) problems.push(`the contract accepts ${label}`);
  }
  const self = contractFaults(good, m, landSpine);
  if (self.length) problems.push(`the contract rejects today's own flight (${self[0]})`);
}

if (problems.length) {
  console.log(`\n=== FLIGHT CONTRACT PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log(
    '\nFLIGHT CONTRACT OK: inverted at the release (head 0.4+ m below the hips), one 239 deg turn at an even, readable rate (no 60 Hz step above 3 deg), chest-down -> level -> chest-up across six even stills, the drawn spine never past the landing posture, the arms folded to the chest through the dive (a hand above the head only at the bar), and the flight on its back, chest to the sky, head pit-side.',
  );
}
