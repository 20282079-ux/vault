/* W.97: THE DRAWN CARRIER'S SHAFT VS THE DRAWN BODY.
 *
 * The run's carried pole is a DRAWN object: the renderer draws `polePath(tip,
 * hand)` plus the stub the frame hands it (`f.poleAbove`, 0 in the carry), and
 * the body it must not be drawn through is the DRAWN body: the rig's torso
 * capsule (pelvis -> neck, the segment the renderer's torso is built on) and
 * the drawn thigh capsules (hip -> knee, both sides).
 *
 * Four facts, every carry frame of the run (the game's 1/240 s sim, the rig
 * rebuilt from each frame exactly as the renderer draws it):
 *
 *   1. trunk clearance. The drawn shaft's closest distance to the drawn trunk
 *      segment (pelvis -> neck) is >= 0.10 m on every frame from the first
 *      stride to the plant, and >= 0.12 m through the last 0.40 s before the
 *      plant (where the drawn trunk's forward lean brings the chest over it).
 *   2. no crossing. No frame has the drawn shaft's two ends on opposite sides
 *      of the trunk segment with the closest point inside the segment.
 *   3. thigh clearance. >= 0.06 m to each drawn thigh (hip -> knee), every
 *      carry frame.
 *   4. carry angle. The drawn shaft's angle to the ground stays in a real
 *      carry's 10..45 deg above the horizontal at the tip and never steps more
 *      than 3 deg between frames. The ANGLE runs over the carry (run progress
 *      < 0.9); the last 10% is the plant's own aim - the shaft is driven down
 *      to the box there, which is the plant's geometry, not the carry - and
 *      the per-frame STEP is checked over the whole run, so a snap anywhere
 *      still fails.
 *
 * W.97 measured the carrier at the hip (the hand 0.06 m ahead) and found the
 * drawn shaft ON the drawn trunk: the fix carries the hand 0.15 m ahead (the
 * top hand at the waist's front), the drawn pole's top end AT the hand (no
 * stub, growing smoothly onto the plant's 0.25 m one), and a 0.16 m forward
 * bow while the hand rises over the last strides. The plant's grip, the aim
 * and the tip are untouched: at e = 1 the hand is exactly the plant's grip.
 *
 * One geometric mutant per fact, each provably breaking it:
 *   M1 the legacy carrier (the hand 0.06 m ahead of the hip) - a shaft drawn on
 *      the trunk's centre line;
 *   M2 a shaft drawn across the trunk (a real crossing);
 *   M3 a shaft drawn down a thigh;
 *   M4 a shaft at 5 deg and a 7 deg frame step.
 */

import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';
import { polePath, poleTop } from '../src/pole';

type Vec = { x: number; y: number };

const DT = 1 / 240;
const SHAFT_N = 26;

/** The drawn shaft: the box end -> the whole pole -> the stub the frame draws
 *  past the top hand (the renderer's own point lists). */
function drawnShaft(f: ReturnType<VaultSim['frame']>): Vec[] {
  const bend = Math.max(0, f.bend);
  const pts = polePath(f.tip, f.poleHand, bend, SHAFT_N).pts.slice();
  pts.push(...poleTop(f.tip, f.poleHand, bend, f.poleAbove ?? C.POLE_ABOVE, 5).slice(1));
  return pts;
}

/** The point-to-segment distance. */
function ptSeg(p: Vec, a: Vec, b: Vec): number {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2)) : 0;
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}

/** The closest distance between two segments. */
function segSeg(a1: Vec, a2: Vec, b1: Vec, b2: Vec): number {
  return Math.min(ptSeg(a1, b1, b2), ptSeg(a2, b1, b2), ptSeg(b1, a1, a2), ptSeg(b2, a1, a2));
}

/** Do the two segments cross (strictly: each has an end on either side)? */
function segCross(a1: Vec, a2: Vec, b1: Vec, b2: Vec): boolean {
  const side = (p: Vec, q: Vec, r: Vec): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = side(b1, b2, a1), d2 = side(b1, b2, a2);
  const d3 = side(a1, a2, b1), d4 = side(a1, a2, b2);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** One carry frame, as the facts need it: the drawn shaft, the drawn body and
 *  the drawn shaft's angle at the tip. */
interface Sample {
  t: number;
  rp: number;
  shaft: Vec[];
  pelvis: Vec;
  neck: Vec;
  hipN: Vec;
  kneeN: Vec;
  hipF: Vec;
  kneeF: Vec;
  ang: number;
}

function angleOf(hand: Vec, tip: Vec): number {
  return (Math.atan2(tip.y - hand.y, tip.x - hand.x) * 180) / Math.PI;
}

/** Run the approach and sample every drawn frame of the carry. */
function samples(carry?: { x0?: number; y0?: number; tilt?: number }): { rows: Sample[]; plant: number } {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  if (carry) sim.carryOverride = carry as never;
  const rows: Sample[] = [];
  let plant = 0;
  while (sim.time < 8) {
    sim.step(DT);
    const f = sim.frame();
    if (f.stage !== 'run') break;
    const j = buildRig(f).j;
    plant = f.time;
    rows.push({
      t: f.time,
      rp: sim.runProgress(),
      shaft: drawnShaft(f),
      pelvis: j.pelvis,
      neck: j.neck,
      hipN: j.hipN,
      kneeN: j.kneeN,
      hipF: j.hipF,
      kneeF: j.kneeF,
      ang: angleOf(f.poleHand, f.tip),
    });
  }
  return { rows, plant };
}

const TRUNK_CLEAR = 0.10;
const TRUNK_LATE = 0.12;
const LATE_WINDOW = 0.4;
const THIGH_CLEAR = 0.06;
const ANG_LO = 10;
const ANG_HI = 45;
const ANG_STEP = 3;
/** The carry ends here; the last 10% is the plant's own aim (see the header). */
const CARRY_RP = 0.9;

interface Numbers {
  trunk: number;
  trunkAt: string;
  late: number;
  lateAt: string;
  cross: number;
  crossAt: string;
  thighN: number;
  thighF: number;
  thighAt: string;
  angMin: number;
  angMax: number;
  angAt: string;
  step: number;
  stepAt: string;
}

function numbers(rows: Sample[], plant: number, lateFrom = plant - LATE_WINDOW): Numbers {
  let trunk = Infinity, trunkAt = '';
  let late = Infinity, lateAt = '';
  let cross = 0, crossAt = '';
  let thighN = Infinity, thighF = Infinity, thighAt = '';
  let angMin = Infinity, angMax = -Infinity, angAt = '';
  let step = 0, stepAt = '';
  let prev: number | null = null;
  for (const s of rows) {
    for (let i = 0; i + 1 < s.shaft.length; i++) {
      const a = s.shaft[i], b = s.shaft[i + 1];
      const trunkD = segSeg(a, b, s.pelvis, s.neck);
      if (trunkD < trunk) { trunk = trunkD; trunkAt = `t ${s.t.toFixed(2)}`; }
      if (s.t >= lateFrom && trunkD < late) { late = trunkD; lateAt = `t ${s.t.toFixed(2)}`; }
      if (segCross(a, b, s.pelvis, s.neck)) { cross++; if (!crossAt) crossAt = `t ${s.t.toFixed(2)}`; }
      const dn = segSeg(a, b, s.hipN, s.kneeN);
      const df = segSeg(a, b, s.hipF, s.kneeF);
      if (Math.min(dn, df) < Math.min(thighN, thighF)) thighAt = `t ${s.t.toFixed(2)}`;
      thighN = Math.min(thighN, dn);
      thighF = Math.min(thighF, df);
    }
    if (s.rp < CARRY_RP) {
      if (s.ang < angMin) angMin = s.ang;
      if (s.ang > angMax) angMax = s.ang;
      angAt = s.ang < ANG_LO || s.ang > ANG_HI ? `t ${s.t.toFixed(2)}` : angAt;
    }
    if (prev !== null) {
      const d = Math.abs(s.ang - prev);
      if (d > step) { step = d; stepAt = `t ${s.t.toFixed(2)}`; }
    }
    prev = s.ang;
  }
  return { trunk, trunkAt, late, lateAt, cross, crossAt, thighN, thighF, thighAt, angMin, angMax, angAt, step, stepAt };
}

/** The four facts as pass/fail, with the numbers in the message. */
function fails(n: Numbers, lateFrom: number, plant: number): string[] {
  const out: string[] = [];
  if (n.trunk < TRUNK_CLEAR)
    out.push(`trunk: the drawn shaft is ${n.trunk.toFixed(3)} m from the drawn trunk (${n.trunkAt}; want >= ${TRUNK_CLEAR.toFixed(2)} m)`);
  if (n.late < TRUNK_LATE)
    out.push(`trunk (last ${LATE_WINDOW.toFixed(2)} s, from t ${lateFrom.toFixed(2)} to the plant ${plant.toFixed(2)}): ${n.late.toFixed(3)} m (want >= ${TRUNK_LATE.toFixed(2)} m)`);
  if (n.cross > 0) out.push(`crossing: the drawn shaft crosses the drawn trunk on ${n.cross} frames (first ${n.crossAt}; want 0)`);
  if (n.thighN < THIGH_CLEAR) out.push(`near thigh: ${n.thighN.toFixed(3)} m (${n.thighAt}; want >= ${THIGH_CLEAR.toFixed(2)} m)`);
  if (n.thighF < THIGH_CLEAR) out.push(`far thigh: ${n.thighF.toFixed(3)} m (${n.thighAt}; want >= ${THIGH_CLEAR.toFixed(2)} m)`);
  if (n.angMin < ANG_LO || n.angMax > ANG_HI)
    out.push(`carry angle: ${n.angMin.toFixed(1)}..${n.angMax.toFixed(1)} deg (${n.angAt}; want ${ANG_LO}..${ANG_HI} deg above the horizontal at the tip)`);
  if (n.step > ANG_STEP) out.push(`carry angle step: ${n.step.toFixed(2)} deg in one 1/240 s frame (${n.stepAt}; want <= ${ANG_STEP} deg)`);
  return out;
}

const say = (ok: boolean): string => (ok ? 'PASS' : 'RED ');

const base = samples();
const lateFrom = base.plant - LATE_WINDOW;
const nums = numbers(base.rows, base.plant, lateFrom);
const bad = fails(nums, lateFrom, base.plant);

console.log('=== W.97: the drawn carrier (the run, every drawn frame) ===');
console.log(`frames ${base.rows.length}, plant at ${base.plant.toFixed(3)} s, last ${LATE_WINDOW.toFixed(2)} s from ${lateFrom.toFixed(3)} s`);
console.log(
  `  ${say(nums.trunk >= TRUNK_CLEAR)} trunk clearance   ${nums.trunk.toFixed(3)} m (${nums.trunkAt})   want >= ${TRUNK_CLEAR.toFixed(2)} m`,
);
console.log(
  `  ${say(nums.late >= TRUNK_LATE)} trunk, last ${LATE_WINDOW.toFixed(2)}s  ${nums.late.toFixed(3)} m (${nums.lateAt})   want >= ${TRUNK_LATE.toFixed(2)} m`,
);
console.log(`  ${say(nums.cross === 0)} no crossing       ${nums.cross} crossing frames${nums.crossAt ? ` (first ${nums.crossAt})` : ''}`);
console.log(
  `  ${say(nums.thighN >= THIGH_CLEAR)} near thigh        ${nums.thighN.toFixed(3)} m (${nums.thighAt})   want >= ${THIGH_CLEAR.toFixed(2)} m`,
);
console.log(
  `  ${say(nums.thighF >= THIGH_CLEAR)} far thigh         ${nums.thighF.toFixed(3)} m                want >= ${THIGH_CLEAR.toFixed(2)} m`,
);
console.log(
  `  ${say(nums.angMin >= ANG_LO && nums.angMax <= ANG_HI)} carry angle       ${nums.angMin.toFixed(1)}..${nums.angMax.toFixed(1)} deg   want ${ANG_LO}..${ANG_HI} deg`,
);
console.log(`  ${say(nums.step <= ANG_STEP)} angle step        ${nums.step.toFixed(2)} deg (${nums.stepAt})   want <= ${ANG_STEP} deg per frame`);

const problems: string[] = [...bad];

/* ---- the mutants: one per fact, each provably breaking it ------------------ */

/** The legacy carrier: the top hand at the hip (0.06 m ahead), the W.67 pose. */
{
  const legacy = samples({ x0: 0.06, y0: 0.22, tilt: 30 });
  const n = numbers(legacy.rows, legacy.plant);
  const hit = n.trunk < TRUNK_CLEAR;
  console.log(`\n  M1 legacy carrier (hand 0.06 m ahead of the hip): trunk ${n.trunk.toFixed(3)} m -> ${hit ? 'red' : 'ACCEPTED'}`);
  if (!hit) problems.push('M1 (the legacy hip carry) does not break fact 1');
}

/** A shaft drawn across the trunk: take real frames and replace the drawn
 *  shaft with a line through the trunk at its own span. */
{
  const rows = base.rows.map((s) => {
    const mid = { x: (s.pelvis.x + s.neck.x) / 2, y: (s.pelvis.y + s.neck.y) / 2 };
    const ax = s.neck.x - s.pelvis.x, ay = s.neck.y - s.pelvis.y;
    const l = Math.hypot(ax, ay) || 1;
    const n = { x: -ay / l, y: ax / l };
    return { ...s, shaft: [{ x: mid.x - n.x * 1.2, y: mid.y - n.y * 1.2 }, { x: mid.x + n.x * 1.2, y: mid.y + n.y * 1.2 }] };
  });
  const n = numbers(rows, base.plant);
  const hit = n.cross > 0;
  console.log(`  M2 shaft drawn across the trunk: ${n.cross} crossings -> ${hit ? 'red' : 'ACCEPTED'}`);
  if (!hit) problems.push('M2 (a shaft across the trunk) does not break fact 2');
}

/** A shaft drawn down the near thigh: the same frames, the shaft = the thigh. */
{
  const rows = base.rows.map((s) => {
    const dx = s.kneeN.x - s.hipN.x, dy = s.kneeN.y - s.hipN.y;
    const l = Math.hypot(dx, dy) || 1;
    const u = { x: dx / l, y: dy / l };
    return {
      ...s,
      shaft: [
        { x: s.hipN.x - u.x * 0.3, y: s.hipN.y - u.y * 0.3 },
        { x: s.hipN.x, y: s.hipN.y },
        { x: s.kneeN.x, y: s.kneeN.y },
        { x: s.kneeN.x + u.x * 0.3, y: s.kneeN.y + u.y * 0.3 },
      ],
    };
  });
  const n = numbers(rows, base.plant);
  const hit = Math.min(n.thighN, n.thighF) < THIGH_CLEAR;
  console.log(`  M3 shaft drawn down the near thigh: near ${n.thighN.toFixed(3)} m -> ${hit ? 'red' : 'ACCEPTED'}`);
  if (!hit) problems.push('M3 (a shaft down the thigh) does not break fact 3');
}

/** A level-ish shaft and a step past the limit: the shaft's last point is
 *  pushed down to a 5 deg carry, and one frame more still, a 7 deg step. */
{
  let flip = false;
  const rows = base.rows.map((s) => {
    const hand = s.shaft[s.shaft.length - 1];
    const tip = s.shaft[0];
    const reach = Math.hypot(tip.x - hand.x, tip.y - hand.y) || 1;
    const deg = s.t > base.plant * 0.4 && s.t < base.plant * 0.6 ? (flip = !flip) ? 5 : 12 : s.ang;
    const rad = (deg * Math.PI) / 180;
    return { ...s, ang: deg, shaft: [tip, { x: hand.x + Math.cos(rad) * reach, y: hand.y + Math.sin(rad) * reach }] };
  });
  const n = numbers(rows, base.plant);
  const hit = n.angMin < ANG_LO || n.step > ANG_STEP;
  console.log(`  M4 shaft at ${n.angMin.toFixed(1)} deg with a ${n.step.toFixed(1)} deg step -> ${hit ? 'red' : 'ACCEPTED'}`);
  if (!hit) problems.push('M4 (a level shaft / a step) does not break fact 4');
}

console.log('');
if (problems.length) {
  for (const p of problems) console.log(`FAIL ${p}`);
  process.exitCode = 1;
} else {
  console.log('carrycheck: 4 facts PASS, 4 mutants bite');
}
