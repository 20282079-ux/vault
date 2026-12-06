// The flight's own contract, measured frame by frame on the DRAWN body.
//
// Two things the owner asked for, in his words:
//   A. INVERT AT THE BAR — "the hips are the highest point, the head is about
//      0.5 m BELOW them and back toward the runway, the arms hang from the
//      shoulders down past the head toward the runway side, and the legs are
//      folded with the feet hanging DOWN toward the pit, at or below hip
//      level." The old flight was a flat horizontal plank (up.y +0.21, head
//      level with the hips, feet folded up over the back).
//   B. ROLL ONTO THE CHEST, LAND ON THE BACK — "through the whole crossing and
//      the inversion the chest must face DOWN toward the bar and the runway
//      side ... Then as the body comes upright and tips onto the pit the chest
//      rolls up and he lands flat on his back, chest to the sky."
//
// So this tool prints, for every air frame, the signed head-above-hips height,
// the signed head-ahead-of-hips distance, the hand height relative to the head
// and the chest normal's world y (negative = chest down). It fails on any of:
//
//   inversion   up.y <= -0.55 at the release (the body comes off the pole
//               inverted), TWO zero crossings of up.y (over the top, then the
//               dive into the pad -- Pass I's head-down descent), the drawn
//               attitude turning one way only (no reversal), up.y >= 0.85 at
//               air 0.55 (the upright pass), and the body on its back at the
//               mat (up.y ~0, the head pit-side).
//   upright     Pass I: the trunk is vertical through the upright pass (up.y
//               >= 0.90 across 0.45-0.60), the hands are IN LINE with the trunk
//               at 0.45-0.55 (perpendicular distance <= 0.15 from the trunk
//               axis, not angled back toward the runway), and the folded feet
//               hang directly UNDER the hips there (|ankle.x - hip.x| <= 0.12,
//               0.30-0.50 m below them).
//   descent     Pass I: the trunk inclines head-down toward the pit through
//               0.65-0.85. The head is 0.15-0.35 m BELOW the hips at 0.80 and
//               the gap falls monotonically from 0.65 to the last air frame
//               (the head leads the shoulders down to the foam).
//   head        the head is 0.40 m+ BELOW the hips for every air frame up to
//               0.10 s, and 0.40 m+ AHEAD of them (toward the pit) at the mat.
//   chest       the chest normal's world y is <= -0.50 for every air frame up
//               to 0.30 s (chest down over the bar) and >= +0.50 on the mat
//               (chest to the sky), with no reversal in between.
//   arms        the hands hang BELOW the head while the body is inverted
//               (0.08-0.30 s; at the release itself they are still on the grip
//               above him), both arms long, and never parked at the face.
//   legs        while inverted (0.10-0.35 s) the drawn feet are at or below
//               hip level and toward the pit, with the knees folded >= 80 deg;
//               no frame in that window has a foot above a horizontal trunk.
//
// The drawn foot is one capsule from the ankle to the toe, so "feet" is the
// ankle joint (there is no separate heel joint in the rig). Run with
// `npm run -s tuckcheck`.
import { VaultSim } from '../src/sim';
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
  headX: number;
  /** lowest hand's height relative to the head (negative = hands below) */
  handHead: number;
  /** chest normal's world y: negative = chest faces down */
  chest: number;
  /** the chest normal's world facing angle, unwrapped: the roll's own clock
   *  (it only ever turns one way through a clean flight) */
  chestAng: number;
  /** the highest drawn ankle relative to its own hip: <= 0 is at/below hip level */
  ankleHip: number;
  /** the highest drawn ankle's distance toward the pit from its hip */
  ankleX: number;
  /** the least folded knee */
  knee: number;
  /** the shorter arm, shoulder to hand */
  span: number;
  /** the hand's distance to the head (the face guard) */
  handToHead: number;
  /** the hand's perpendicular distance from the trunk axis (0 = in line) */
  handAxis: number;
  /** the worst leg's ankle offset from its own hip, signed toward the pit */
  ankleDx: number;
}

const sub = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: { x: number; y: number }) => Math.hypot(a.x, a.y);

function kneeFlex(thigh: { x: number; y: number }, shin: { x: number; y: number }): number {
  const a = len(thigh) || 1;
  const b = len(shin) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (thigh.x * shin.x + thigh.y * shin.y) / (a * b)))) / D;
}

const rows: Row[] = [];
const table = new Map<number, Row>();
let mat: { chest: number; headX: number; upY: number; t: number } | null = null;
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
let prevChest: number | null = null;
let chestUnwrapped = 0;

while (sim.time < 16) {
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
    const hipMid = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
    // unwrap the drawn attitude so the turn's direction is the sign of a
    if (prevA === null) unwrapped = Math.atan2(f.up.x, f.up.y);
    else {
      const step = Math.atan2(Math.sin(Math.atan2(f.up.x, f.up.y) - prevA), Math.cos(Math.atan2(f.up.x, f.up.y) - prevA));
      unwrapped += step;
    }
    prevA = Math.atan2(f.up.x, f.up.y);
    const cny = f.front * f.fwd.y;
    const cnx = f.front * f.fwd.x;
    const chestWorld = Math.atan2(cny, cnx);
    if (prevChest === null) chestUnwrapped = chestWorld;
    else chestUnwrapped += Math.atan2(Math.sin(chestWorld - prevChest), Math.cos(chestWorld - prevChest));
    prevChest = chestWorld;
    const row: Row = {
      t: sim.airTime,
      upY: f.up.y,
      a: unwrapped,
      headHip: j.head.y - hipMid.y,
      headX: j.head.x - hipMid.x,
      handHead: Math.min(j.handN.y, j.handF.y) - j.head.y,
      chest: cny,
      chestAng: chestUnwrapped,
      ankleHip: Math.max(j.ankleN.y - j.hipN.y, j.ankleF.y - j.hipF.y),
      ankleX: Math.min(j.ankleN.x - j.hipN.x, j.ankleF.x - j.hipF.x),
      knee: Math.min(
        kneeFlex(sub(j.kneeN, j.hipN), sub(j.ankleN, j.kneeN)),
        kneeFlex(sub(j.kneeF, j.hipF), sub(j.ankleF, j.kneeF)),
      ),
      span: Math.min(len(sub(j.handN, j.shoulderN)), len(sub(j.handF, j.shoulderF))),
      handToHead: Math.min(len(sub(j.handN, j.head)), len(sub(j.handF, j.head))),
      handAxis: Math.max(
        Math.abs((j.handN.x - j.shoulderN.x) * f.up.y - (j.handN.y - j.shoulderN.y) * f.up.x),
        Math.abs((j.handF.x - j.shoulderF.x) * f.up.y - (j.handF.y - j.shoulderF.y) * f.up.x),
      ),
      ankleDx: Math.max(Math.abs(j.ankleN.x - j.hipN.x), Math.abs(j.ankleF.x - j.hipF.x)) *
        (Math.abs(j.ankleN.x - j.hipN.x) >= Math.abs(j.ankleF.x - j.hipF.x) ? Math.sign(j.ankleN.x - j.hipN.x) || 1 : Math.sign(j.ankleF.x - j.hipF.x) || 1),
    };
    rows.push(row);
    lastAir = row;
    for (let k = 0; k <= 90; k += 5) {
      const key = k / 100;
      if (!table.has(key) && row.t >= key - 1e-9 && row.t < key + 0.012) table.set(key, row);
    }
  }
  if (sim.stage === 'land' || sim.stage === 'done') {
    if (!mat) {
      const f = sim.frame();
      const j = buildRig(f).j;
      const hipMid = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
      mat = { chest: f.front * f.fwd.y, headX: j.head.x - hipMid.x, upY: f.up.y, t: sim.landT };
    }
    if (sim.landT >= 0.3) {
      const f = sim.frame();
      const j = buildRig(f).j;
      const hipMid = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
      mat = { chest: f.front * f.fwd.y, headX: j.head.x - hipMid.x, upY: f.up.y, t: sim.landT };
      break;
    }
  }
}

const y = (n: number, d = 2) => n.toFixed(d).padStart(7);


// ---- the facts --------------------------------------------------------------
function contractFaults(rs: Row[], m: { chest: number; headX: number; upY: number } | null): string[] {
  const out: string[] = [];
  if (!rs.length) return ['no air frames were drawn'];
  const inWin = (a: number, b: number) => rs.filter((r) => r.t >= a - 1e-9 && r.t <= b + 1e-9);
  const low = inWin(0.0, 0.105);
  // "while inverted" = past horizontal with the head still below the hips; at
  // the release itself the hands are still ON the grip above him, so the window
  // starts once the seam has let go (0.08 s).
  // "while inverted" is the crossing, not the whole flight: Pass I's descent
  // arrives head-down too (up.y < 0 near the mat), and its hands are folding to
  // the landing guard there, so the window stops where the overhead sweep starts.
  const inverted = rows.filter((r) => r.t >= 0.08 - 1e-9 && r.t <= 0.38 + 1e-9 && r.upY <= -0.25);
  const cross = inWin(0.0, 0.305);
  const legs = inWin(0.1, 0.355);
  // A. the inversion
  if (rs[0].upY > -0.55) out.push(`the release is not inverted (up.y ${rs[0].upY.toFixed(2)} at air 0.00; want <= -0.55, head below the hips)`);
  let zeros = 0;
  for (let i = 1; i < rs.length; i++) if ((rs[i - 1].upY <= 0) !== (rs[i].upY <= 0)) zeros++;
  if (zeros !== 2) out.push(`up.y crosses zero ${zeros} times (want exactly two: over the top, then the dive into the pad)`);
  for (let i = 1; i < rs.length; i++) {
    if (rs[i].a < rs[i - 1].a - 1e-4) {
      out.push(`the drawn attitude reverses at air ${rs[i].t.toFixed(2)} (${((rs[i].a - rs[i - 1].a) / D).toFixed(2)} deg against the turn)`);
      break;
    }
  }
  const tuck = rs.reduce((best, r) => (Math.abs(r.t - 0.55) < Math.abs(best.t - 0.55) ? r : best), rs[0]);
  if (tuck.upY < 0.85) out.push(`the upright tuck is not upright (up.y ${tuck.upY.toFixed(2)} at air ${tuck.t.toFixed(2)}; want >= 0.85)`);
  // the owner's attitude keys: the whole turn's shape, not just its ends. A
  // flight that drifted at these beats would still cross zero once and reach
  // the tuck, so each one is pinned to the contract's own number.
  const near = (t: number) => rs.reduce((best, r) => (Math.abs(r.t - t) < Math.abs(best.t - t) ? r : best), rs[0]);
  for (const [t, want] of [[0.15, -0.35], [0.30, 0.0]] as Array<[number, number]>) {
    const r = near(t);
    if (Math.abs(r.upY - want) > 0.08)
      out.push(`the trunk is up.y ${r.upY.toFixed(2)} at air ${t.toFixed(2)} (want ${want.toFixed(2)} +/- 0.08): the turn's shape drifted`);
  }
  // Pass I, the upright pass: vertical trunk, hands in line, feet under the hips.
  const upWin = inWin(0.45, 0.60);
  const notUp = upWin.filter((r) => r.upY < 0.9);
  if (notUp.length) out.push(`the trunk is only up.y ${Math.min(...notUp.map((r) => r.upY)).toFixed(2)} at air ${notUp[0].t.toFixed(2)} (want >= 0.90 through the upright pass 0.45-0.60)`);
  const handsWin = inWin(0.45, 0.55);
  const offAxis = handsWin.filter((r) => r.handAxis > 0.15);
  if (offAxis.length) out.push(`a hand is ${Math.max(...offAxis.map((r) => r.handAxis)).toFixed(2)} m off the trunk axis at air ${offAxis[0].t.toFixed(2)} (want <= 0.15: hands straight above the shoulders, in line with the trunk)`);
  const feetWin = inWin(0.45, 0.55);
  const feetOut = feetWin.filter((r) => r.ankleDx > 0.12);
  if (feetOut.length) out.push(`a foot is ${Math.max(...feetOut.map((r) => r.ankleDx)).toFixed(2)} m off its hip's line at air ${feetOut[0].t.toFixed(2)} (want |ankle.x - hip.x| <= 0.12: the folded feet under the hips)`);
  const feetDeep = feetWin.filter((r) => r.ankleHip > -0.3 || r.ankleHip < -0.5);
  if (feetDeep.length) out.push(`a foot hangs ${(-feetDeep[0].ankleHip).toFixed(2)} m below its hip at air ${feetDeep[0].t.toFixed(2)} (want 0.30-0.50 m: under the hips, not dangling)`);
  // Pass I, the descent: the head leads the shoulders down to the foam.
  const dive = near(0.8);
  if (dive.headHip > -0.15 || dive.headHip < -0.35)
    out.push(`the head is ${dive.headHip.toFixed(2)} m above/below the hips at air 0.80 (want 0.15-0.35 m BELOW: the trunk inclined head-down toward the pit)`);
  const fall = rows.filter((r) => r.t >= 0.65 - 1e-9);
  for (let i = 1; i < fall.length; i++) {
    if (fall[i].headHip > fall[i - 1].headHip + 0.01) {
      out.push(`the head rises back above the hips at air ${fall[i].t.toFixed(2)} (${fall[i].headHip.toFixed(2)} vs ${fall[i - 1].headHip.toFixed(2)}): the descent must fall monotonically from 0.65`);
      break;
    }
  }
  // the legs' route through the dive: the feet must not swing out ahead of the
  // hips on their way up. The first cut of Pass I ran the authored thigh ahead
  // of the knee's opening, so the drawn shoes swept 0.3 m pit-side and back --
  // a knot between the head and the hips in the 0.68-0.75 frames.
  // The window stops at 0.78: past that the legs are opening for the pad and the
  // shins sweep forward by design (the landing's near-straight pose), which the
  // frame-step gate below still bounds.
  const path = rows.filter((r) => r.t >= 0.55 - 1e-9 && r.t <= 0.78 + 1e-9);
  const feetLead = path.filter((r) => Math.abs(r.ankleX) > 0.26);
  if (feetLead.length)
    out.push(`a foot is ${Math.max(...feetLead.map((r) => Math.abs(r.ankleX))).toFixed(2)} m ahead of the hips at air ${feetLead[0].t.toFixed(2)} (want <= 0.26 through 0.55-0.78: the feet come up under the hips, they never lead)`);
  let stepMax = 0;
  let stepAt = 0;
  for (let i = 1; i < rs.length; i++) {
    const d = Math.abs(rs[i].ankleX - rs[i - 1].ankleX);
    if (d > stepMax) { stepMax = d; stepAt = rs[i].t; }
  }
  if (stepMax > 0.035)
    out.push(`the drawn ankle moves ${stepMax.toFixed(3)} m sideways in one frame at air ${stepAt.toFixed(2)} (want <= 0.035: the feet swing up, they don't snap)`);
  if (!m) out.push('the mat was never reached');
  else {
    if (Math.abs(m.upY) > 0.25) out.push(`the mat pose is not flat on the back (up.y ${m.upY.toFixed(2)}; want ~0)`);
    if (m.headX < 0.4) out.push(`on the mat the head is only ${m.headX.toFixed(2)} m ahead of the hips toward the pit (want >= 0.40)`);
  }
  // the head
  const headLow = low.filter((r) => r.headHip > -0.4);
  if (headLow.length) out.push(`the head is only ${Math.max(...headLow.map((r) => r.headHip)).toFixed(2)} m below the hips at air ${headLow[0].t.toFixed(2)} (want <= -0.40 through air 0.10)`);
  const headAhead = lastAir ? lastAir.headX : 0;
  if (headAhead < 0.4) out.push(`the last air frame has the head only ${headAhead.toFixed(2)} m ahead of the hips (want >= 0.40, head pit-side)`);
  // B. the chest
  const chestUp = cross.filter((r) => r.chest > -0.5);
  if (chestUp.length) out.push(`the chest is not down over the bar (chest.y ${Math.max(...chestUp.map((r) => r.chest)).toFixed(2)} at air ${chestUp[0].t.toFixed(2)}; want <= -0.50 at air 0.00-0.30)`);
  let chestFlips = 0;
  for (let i = 1; i < rs.length; i++) if (rs[i].chestAng - rs[i - 1].chestAng > 1e-3) chestFlips++;
  if (chestFlips > 0)
    out.push(`the chest rolls back on itself ${chestFlips} times (want one continuous roll onto the back, no flip)`);
  if (m && m.chest < 0.5) out.push(`on the mat the chest is not to the sky (chest.y ${m.chest.toFixed(2)}; want >= 0.50)`);
  // the arms
  const handsHigh = inverted.filter((r) => r.handHead >= 0);
  if (handsHigh.length) out.push(`a hand is ${Math.max(...handsHigh.map((r) => r.handHead)).toFixed(2)} m ABOVE the head at air ${handsHigh[0].t.toFixed(2)} while inverted (want the hands hanging below the head)`);
  const face = rs.filter((r) => r.handToHead < 0.26);
  if (face.length) out.push(`a hand is within ${Math.min(...face.map((r) => r.handToHead)).toFixed(2)} m of the head at air ${face[0].t.toFixed(2)} (want the hands off the face, >= 0.26)`);
  const shortArm = inverted.filter((r) => r.span < 0.45);
  if (shortArm.length) out.push(`an arm is only ${Math.min(...shortArm.map((r) => r.span)).toFixed(2)} m from its shoulder at air ${shortArm[0].t.toFixed(2)} (want both arms long through the inversion, >= 0.45)`);
  // the legs
  const feetHigh = legs.filter((r) => r.ankleHip > 0.02);
  if (feetHigh.length) out.push(`a foot is ${Math.max(...feetHigh.map((r) => r.ankleHip)).toFixed(2)} m ABOVE its hip at air ${feetHigh[0].t.toFixed(2)} (want the feet at or below hip level while inverted)`);
  const feetBack = legs.filter((r) => r.ankleX < 0);
  if (feetBack.length) out.push(`a foot is ${Math.min(...feetBack.map((r) => r.ankleX)).toFixed(2)} m back toward the runway at air ${feetBack[0].t.toFixed(2)} (want the feet hanging toward the pit)`);
  const kneeStraight = legs.filter((r) => r.knee < 90);
  if (kneeStraight.length) out.push(`a knee is only ${Math.min(...kneeStraight.map((r) => r.knee)).toFixed(0)} deg folded at air ${kneeStraight[0].t.toFixed(2)} (want >= 90 while inverted)`);
  return out;
}

const problems = contractFaults(rows, mat);

console.log('air s   up.y   body deg  head-hips  head-pit  hand-head  hand-axis  chest.y  ankle-hip  ankle-pit  knee  arm');
console.log('  hand-axis = hand to the shoulder\'s vertical (the trunk\'s drawn axis; the chest itself sits ~0.1 m forward of it)');
for (let k = 0; k <= 90; k += 5) {
  const r = table.get(k / 100);
  if (!r) continue;
  console.log(
    `  ${r.t.toFixed(2)}  ${y(r.upY)}  ${y(r.a / D, 1)}   ${y(r.headHip)}  ${y(r.headX)}   ${y(r.handHead)}  ${y(r.handAxis, 3)}  ${y(r.chest)}   ${y(r.ankleHip)}   ${y(r.ankleX)}   ${r.knee.toFixed(0).padStart(3)}  ${r.span.toFixed(2)}`,
  );
}
console.log(
  `\n${rows.length} air frames; release up.y ${rows[0].upY.toFixed(2)}, head ${rows[0].headHip.toFixed(2)} m below the hips; ` +
    `upright ${table.get(0.55)?.upY.toFixed(2)} at air 0.55; ` +
    `mat: up.y ${mat ? mat.upY.toFixed(2) : '—'}, chest ${mat ? mat.chest.toFixed(2) : '—'}, head ${mat ? mat.headX.toFixed(2) : '—'} m ahead`,
);

// ---- the zeroing tests: each fact must be able to fail ----------------------
{
  const good = rows.map((r) => ({ ...r }));
  const m = mat ?? { chest: 1, headX: 0.6, upY: 0.1 };
  const zeroed: [string, Row[], typeof m][] = [
    ['a flat plank release (the old pose)', good.map((r, i) => (i < 8 ? { ...r, upY: 0.21, headHip: 0.02 } : r)), m],
    ['a head level with the hips at the bar', good.map((r, i) => (i < 6 ? { ...r, headHip: -0.1 } : r)), m],
    ['a chest that never faces down', good.map((r, i) => (i < 20 ? { ...r, chest: 0.8 } : r)), m],
    ['a chest that flips back mid-flight', good.map((r, i) => (i === 30 ? { ...r, chestAng: r.chestAng + 0.5 } : r)), m],
    ['a landing on the chest', good, { ...m, chest: -0.9 }],
    ['a head-first mat arrival', good, { ...m, headX: -0.6 }],
    ['hands parked beside the face', good.map((r, i) => (i > 2 && i < 10 ? { ...r, handHead: 0.3, handToHead: 0.12 } : r)), m],
    ['the old feet-over-the-back fold', good.map((r, i) => (i > 2 && i < 30 ? { ...r, ankleHip: 0.45, ankleX: -0.2, knee: 40 } : r)), m],
    ['a turning back on itself', good.map((r, i) => (i > 40 ? { ...r, a: good[good.length - 1 - i].a } : r)), m],
    ['a can-opener trunk at the upright pass', good.map((r) => (r.t >= 0.45 && r.t <= 0.55 ? { ...r, upY: 0.6 } : r)), m],
    ['hands reaching back at the upright pass', good.map((r) => (r.t >= 0.45 && r.t <= 0.55 ? { ...r, handAxis: 0.4 } : r)), m],
    ['feet left behind the hips at the upright pass', good.map((r) => (r.t >= 0.45 && r.t <= 0.55 ? { ...r, ankleDx: 0.3 } : r)), m],
    ['feet sweeping out ahead of the hips in the dive', good.map((r) => (r.t >= 0.65 && r.t <= 0.75 ? { ...r, ankleX: 0.5 } : r)), m],
    ['a foot snapping sideways between frames', good.map((r, i) => (i === 40 ? { ...r, ankleX: r.ankleX + 0.2 } : r)), m],
    ['a descent that keeps the head level with the hips', good.map((r) => (r.t > 0.7 ? { ...r, headHip: 0.1 } : r)), m],
  ];
  for (const [label, rs, mm] of zeroed) {
    if (!contractFaults(rs, mm).length) problems.push(`the contract accepts ${label}`);
  }
  if (contractFaults(good, m).length) problems.push(`the contract rejects today's own flight (${contractFaults(good, m)[0]})`);
}

if (problems.length) {
  console.log(`\n=== FLIGHT CONTRACT PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log(
    '\nFLIGHT CONTRACT OK: inverted at the bar (head 0.4+ m below the hips), one monotone turn to a vertical upright pass (hands in line, feet under the hips) and a head-down dive to the mat, chest down over the bar and to the sky on the mat, head pit-side, hands hanging below the head while inverted.',
  );
}
