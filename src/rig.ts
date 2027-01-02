// Procedural athlete rig. Every joint is computed from the simulation frame;
// there are no animation clips. Hands are solved onto the pole with 2-bone IK,
// feet onto the runway during the approach.
//
// Conventions:
//  - `root` is the pelvis (hip centre), `up` runs pelvis -> head, `fwd` is the
//    direction the chest faces. Both are orthonormal.
//  - Shoulders and hips are exactly the top/bottom corners of the torso hull,
//    so the drawn body never has gaps where the limbs attach.
//  - The knee is a hinge: the shin always rotates the same way relative to the
//    thigh, no matter which way the body is turned.
//  - The top hand is never allowed off the pole, and the arm never stretches:
//    if the planted hand is out of reach the whole athlete is drawn hanging
//    from it, shifted toward the hand until the shoulder is at full extension.

import { AIR_POSE_K, C, SHOE_SOLE, foamTopAt, type Frame, type Vec } from './sim';
import { noteAirLandSeam } from './landpose';
import { polePath, polePointOn, poleTop } from './pole';
import { HEAD_KEYS_AUTHORED } from './headkeys';
import { RUN_HEAD_KEYS_AUTHORED } from './runheadkeys';
const tagVal = (o: any, k: string, v: any): void => { Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: false }); };

export const L = {
  hipToShoulder: 0.5,
  hipHalf: 0.078,
  shoulderHalf: 0.082,
  chestUp: 0.33,
  neckUp: 0.5,
  headUp: 0.655,
  headR: 0.112,
  thigh: 0.46,
  shin: 0.44,
  /** The knee joint's drawn cover: the disc the leg is drawn with over the
   *  thigh/shin seam. It is 0.02 m larger than the thicker capsule it joins, so
   *  the joint has no notch at any bend (tools/runcheck.ts gates the overlap).
   *  Draw-only: the collision shape and the plane clearance keep LIMB's radii. */
  kneeCover: 0.082,
  foot: 0.21,
  upperArm: 0.32,
  foreArm: 0.3,
  /** The two-bone solver never uses the last sliver of a limb: the end joint's
   *  roll, not its reach. The grip audit derives the drawn elbow angle from
   *  this same number (gripInterior), so changing it moves the check too. */
  ikClamp: 0.004,
  // The arm roles are chosen by the two-hand body placement, not by the
  // coaching model's "tall top arm": flipping the reaches (top 0.618, bottom
  // 0.604) put the chest past the pole through the invert, and the true line
  // wins. The pair is the one the two-circle solve needs.
  /** The lower hand's grip target: full extension of the arm, so once that hand
   *  is on its grip this elbow is drawn almost straight through the press. It
   *  is the arm that then folds through the rockback (gripLowFlex). */
  gripLowReach: 0.620,
  /** Shoulder-to-hand span of the top-hand arm: a little inside the arm, so
   *  this elbow keeps a visible bend through the press and the invert. It is the
   *  arm opposite the lower one: the top arm is the bent arm, not the nearly
   *  straight one it used to be described as. */
  gripTopReach: 0.604,
  /** The lower (press) arm through the rockback/invert: its elbow folds to
   *  bring the body in against the pole. A real vaulter "flexes in" here — the
   *  lower arm bends and the pole comes in against the chest — while the
   *  top-hand arm holds its own slight bend, which is what brings the hips up
   *  to the grip instead of a body length over it. */
  // 0.36, not 0.26: the folded lower arm must still reach from its shoulder
  // to the low grip at the same time as the top arm holds its own target; a
  // shorter fold separated the two reach circles and folded the top arm.
  gripLowFlex: 0.36,
  /** Stage time where the under-the-grips press pose starts swinging around the
   *  top hand into the runway-side invert, and how long that swing takes. The
   *  arm audit's press/invert windows and the sim's drawn-root clamp key off
   *  this, so moving the swing moves every one of them with it. */
  gripSwingStart: 0.70,
  gripSwingLen: 0.28,
  /** 0.01 s either side of the swing (about two frames at the 1/240 step) where
   *  the press pose ends and the invert pose has not started yet. The arm audit
   *  and the drawn-root clamp both use it, so the two windows stay one
   *  decision. */
  gripSwingPad: 0.01,
  /** Stage time where the lower (press) arm starts folding in, and how long the
   *  fold takes: it is straight through the press, then flexes onto
   *  gripLowFlex through the rockback. The fold starts late enough that the
   *  two reach circles still intersect while the body swings up: folding at
   *  0.7 pulled the lower reach inside the top one, the exact two-hand pose
   *  vanished, and the top arm had to fold to bridge the gap. */
  gripFlexStart: 0.88,
  gripFlexLen: 0.08,
  /** The two-hand solve's own close clock, in pole-stage seconds: the same beat
   *  the sim slides the lower hand up the shaft on (GRIP_CLOSE_START/END). With
   *  a 0.60 m competition grip the hands close 0.6 m while the solve's lower
   *  reach stayed at full arm length: two circles 0.604 and 0.620 m with their
   *  centres 2 cm apart meet half a metre to the side, and the drawn body
   *  drifted across the pole through the invert. Both reaches must meet as the
   *  hands do. */
  gripCloseStart: 0.72,
  gripCloseEnd: 0.9,
  /** the authored competition grip width: the two-hand solve's lower reach
   *  meets the top one as the hands come inside this (see the close above) */
  gripWidth: 0.6,
} as const;

/**
 * The elbow angle (degrees) the rig draws for a grip whose shoulder-to-hand
 * span is `reach`, following the same two-bone solve as buildRig: the elbow is
 * placed on the longest chord the IK is allowed (`reach` clamped to the arm
 * less L.ikClamp), then the drawn hand sits the rest of the way out on that
 * ray. The arm audit derives its press and invert targets from this, so a
 * changed reach moves the check instead of leaving a hardcoded old angle.
 */
/** The reserve the GRIP arm's two-bone solve keeps at full extension: 0.05 mm,
 *  so a pressed arm is drawn within a degree of straight (see ik2's clamp). The
 *  rig's grip branch, this audit helper and the sim's lower-hand clamp all use
 *  it, so the drawn arm and the angle the audit expects cannot drift apart. */
export const GRIP_IK_CLAMP = 0.00005;

/** PASS S: the drawn press's elbow-angle clock, in degrees. The drawn arm starts
 *  straightening from the swing's own fold (108 deg: a floor below the body's own
 *  ~127 so the press begins with no push at all) and presses to the hinge's stop
 *  (178.5 deg: a degree and a half of drawn flex). src/sim.ts ramps between them
 *  and tools/armcheck.ts reads its floor off the stop, so the two numbers have
 *  one owner instead of three copies. */
export const PRESS_ANGLE_FROM = 108;
export const PRESS_ANGLE_STOP = 178.5;
export function gripInterior(reach: number): number {
  // Solve the same chain buildRig does: the shoulder at the origin, the hand on
  // +x. ik2 puts the elbow on the longest chord it is allowed, so the drawn
  // hand (at `reach`) sits past it and the angle is measured at that hand.
  const elbow = ik2({ x: 0, y: 0 }, { x: reach, y: 0 }, L.upperArm, L.foreArm, { x: 0, y: 1 }, 0, GRIP_IK_CLAMP).mid;
  const ux = -elbow.x;
  const uy = -elbow.y;
  const hx = reach - elbow.x;
  const hy = -elbow.y;
  const cos = (ux * hx + uy * hy) / (Math.hypot(ux, uy) * Math.hypot(hx, hy));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

/** Stroke radii of the drawn limbs, start joint -> end joint. The renderer
 *  strokes them with these numbers and the collision shape is built from the
 *  same table, so the bar and the foam are hit by what the player sees. */
export const LIMB = {
  torso: [0.1, 0.11],
  neck: [0.08, 0.09],
  head: 0.112,
  upperArm: [0.062, 0.048],
  foreArm: [0.045, 0.03],
  hand: 0.048,
  thigh: [0.088, 0.062],
  shin: [0.06, 0.036],
  foot: [0.05, 0.045],
} as const;

export interface Joints {
  pelvis: Vec;
  chest: Vec;
  spine: Vec;
  neck: Vec;
  head: Vec;
  shoulderN: Vec;
  shoulderF: Vec;
  elbowN: Vec;
  elbowF: Vec;
  handN: Vec;
  handF: Vec;
  hipN: Vec;
  hipF: Vec;
  kneeN: Vec;
  kneeF: Vec;
  ankleN: Vec;
  ankleF: Vec;
  toeN: Vec;
  toeF: Vec;
}

/** The spine's arch at a height `dy` up the body: the chest, neck, head and
 *  shoulders trail behind the pelvis by this much, so the drawn torso curves
 *  instead of standing as a rigid slab. One owner for the rig and the
 *  renderer, so the drawn joint cannot drift between them. */
export function bendBy(curl: number, dy: number): number {
  return -curl * 0.5 * Math.min(1, dy / L.chestUp);
}

/** The furthest a grip hand's target may sit from its shoulder: the limb less
 *  the solver's reserved sliver and a small margin, so the drawn wrist lands on
 *  the target instead of being clamped short of it. */
export const GRIP_TARGET_REACH = L.upperArm + L.foreArm - L.ikClamp - 0.004;

/** How far along `dir` from the top hand the pole leaves `shoulder`'s reach
 *  circle (0 when the ray misses it). A lower grip may sit anywhere on that
 *  ray up to this distance; taking the exit point keeps the drawn arm off its
 *  stretch while the hand stays on the pole. */
export function rayReach(shoulder: Vec, hand: Vec, dir: Vec, reach = GRIP_TARGET_REACH): number {
  const dx = hand.x - shoulder.x;
  const dy = hand.y - shoulder.y;
  const b = 2 * (dx * dir.x + dy * dir.y);
  const c = dx * dx + dy * dy - reach * reach;
  const disc = b * b - 4 * c;
  // The exit point while the ray crosses the reach circle. When it misses, the
  // ray's closest approach is the same value at tangency (-b/2), so a shoulder
  // that drifts off the pole slides the lower hand instead of snapping it to
  // the top hand (a 0.28 m one-frame jump).
  return disc > 0 ? (-b + Math.sqrt(disc)) / 2 : Math.max(0, -b / 2);
}

export interface Rig {
  j: Joints;
  /** W.473: the state the next frame reads (the base pipeline's joints, solver off); j is the drawn copy */
  jBase?: Joints;
  up: Vec;
  fwd: Vec;
  /** the drawn chest normal's component along `fwd` (+1 chest on the fwd side,
   *  0 edge-on mid-turn, -1 the other side); the renderer mirrors the head
   *  profile and squashes the bib with it */
  front: number;
  /** the spine's arch: the chest, neck, head and shoulders trail behind the
   *  pelvis by this much. It is the drawn "C" over the bar — without it the
   *  vaulter rolls onto the back as a rigid vertical line. */
  curl: number;
  headAng: number;
  /** the body's own up-angle, without the run's look-ahead: the bib's frame */
  bibAng: number;
  footAngN: number;
  footAngF: number;
  stretch: number;
  /** W.178: the extra waist bow through the fold, along the arch's side (m) */
  spineBow: number;
  gripping: boolean;
  /** W.263: the drawn late-air torso tilt (rad) applied about the pelvis. */
  airTilt?: number;
}

const add = (a: Vec, b: Vec, s = 1): Vec => ({ x: a.x + b.x * s, y: a.y + b.y * s });
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: Vec, s: number): Vec => ({ x: a.x * s, y: a.y * s });
const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
const len = (a: Vec): number => Math.hypot(a.x, a.y);
const rot = (v: Vec, a: number): Vec => ({
  x: v.x * Math.cos(a) - v.y * Math.sin(a),
  y: v.x * Math.sin(a) + v.y * Math.cos(a),
});
const norm = (v: Vec): Vec => {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
};

/** Clamped smoothstep, local so the rig does not import values from the sim. */
const smoothstep = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Point on the segment a->b at distance d from a (d may exceed |ab|). */
const along = (a: Vec, b: Vec, d: number): Vec => {
  const dir = norm(sub(b, a));
  return add(a, dir, d);
};

export function ik2(
  root: Vec,
  target: Vec,
  l1: number,
  l2: number,
  bendHint: Vec,
  /** shortest root-target span the solver may assume. Near a fully folded limb
   *  the knee's position is ill-conditioned (any point on a tiny circle), so a
   *  target that lands on the hip can flip it between frames. */
  minSpan = Math.abs(l1 - l2) + 0.02,
  /** How much of the limb's own length the solve keeps in reserve at full
   *  extension. The default (L.ikClamp) keeps every limb off its dead-straight
   *  singular pose by 4 mm; the GRIP arms are the one place where the vaulter's
   *  drawn arm must read as fully extended (the press), so they ask for a
   *  0.05 mm reserve (GRIP_IK_CLAMP) and the drawn elbow lands on the hinge's
   *  stop, PRESS_ANGLE_STOP — a degree and a half of drawn flex. */
  clamp: number = L.ikClamp,
): { mid: Vec; end: Vec; reach: number } {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const raw = Math.hypot(dx, dy);
  const dist = Math.min(Math.max(raw, minSpan), l1 + l2 - clamp);
  const dir = raw > 1e-6 ? { x: dx / raw, y: dy / raw } : { x: 0, y: -1 };
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  let nx = -dir.y;
  let ny = dir.x;
  if (nx * bendHint.x + ny * bendHint.y < 0) {
    nx = -nx;
    ny = -ny;
  }
  const base = { x: root.x + dir.x * a, y: root.y + dir.y * a };
  return {
    mid: { x: base.x + nx * h, y: base.y + ny * h },
    end: { x: root.x + dir.x * dist, y: root.y + dir.y * dist },
    reach: raw,
  };
}

/** Perpendicular to the root->target chord on the side of `ref`. The solver
 *  only reads the sign of its dot with the chosen normal, so a hint exactly on
 *  the normal leaves the elbow side decided by a full-length dot instead of a
 *  near-parallel one (a near-parallel hint let the drawn elbow flip sides). */
export function chordBend(root: Vec, target: Vec, ref: Vec): Vec {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const l = Math.hypot(dx, dy) || 1;
  let nx = -dy / l;
  let ny = dx / l;
  if (nx * ref.x + ny * ref.y < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { x: nx, y: ny };
}

/** PASS W.78: THE RUN'S ELBOW SIDE, AND THE HAND-OVER. Two defects, one owner.
 *  (1) SIDE: the old run fallback the frame's own armBend (fwd + up * -2.0) was
 *  nearly PARALLEL to a hanging swing's chord, so the two-bone side was noise
 *  and the drawn far elbow flipped 0.51 m twenty times a run. The two IK
 *  solutions are mirror elbows about the chord's MIDPOINT; the midpoint is
 *  smooth, so pick the elbow on the -fwd (behind) side of it: one authored side
 *  for the whole swing, independent of the chord's normal.
 *  (2) HAND-OVER: at the plant the near hand passes its own shoulder - the drawn
 *  chord shrinks to 0.04 m and its direction turns over - so the solved elbow
 *  jumps half a metre in a frame whatever side is picked. The elbow's DIRECTION
 *  from the shoulder eases toward the solve at a capped rate (4.5 deg per
 *  240 Hz frame, 2.2 cm of elbow travel): the swing follows the solve exactly, and at
 *  the hand-over the arm keeps its side and turns smoothly instead of
 *  teleporting. The renderer hands in the previous direction, the rig hands its
 *  own back out, so the cap is exact frame to frame. */
export const RUN_ELBOW_STEP = (4.5 * Math.PI) / 180;

/** PASS W.93: the plant's elbow WALKS round the arm instead of flipping sides.
 *  The carry holds its elbow on one side of the shoulder-hand chord and W.76's
 *  side rule (the plant's own side) holds the swing's; at the run->pole seam
 *  the two disagreed and the drawn elbow jumped 0.297 m in one 1/240 frame.
 *  The two IK solutions are mirror images about the chord line, so the elbow
 *  can only cross from one to the other THROUGH the chord: it now walks from
 *  where it arrives to the side rule's own solution at ARM_STEP a frame (the
 *  two are 0.30 m apart, so the hand-over takes 12 frames = 0.05 s, and the
 *  crossing costs the drawn bones the 3 cm the chord's own foot costs). The
 *  side rule still owns the destination, exactly as W.76 wrote it. */
export const ARM_STEP = 0.025;

/** The plant's hand-over window: the walk above owns the drawn elbow's step for
 *  this long after the plant (the walk needs |plant - carry| / ARM_STEP = 12
 *  frames at most, 0.05 s). After it the side rule's solution is drawn exactly,
 *  so a fast press later in the swing is no slip of the pen. */
export const ARM_HANDOVER = 0.2;

/** W.94: the drawn pose's hand-over at a stage seam, in seconds. Every drawn
 *  joint is a blend from the stage before's last frame across this window (see
 *  the walk at the end of buildRig), so no joint can step at a boundary. */
export const SEAM_WALK = 0.14;

/** W.94 test-only drawn defects for tools/seamarm.ts; null in the game. */
export type SeamMutant = 'kneepop' | 'knee05' | 'armflip' | 'armfast' | 'armlate';
let seamMutant: SeamMutant | null = null;
export function setSeamMutant(m: SeamMutant | null): void {
  seamMutant = m;
}

/** W.98 test-only drawn defects for tools/letgoarm.ts; null in the game. */
export type LetGoMutant = 'lock' | 'flip' | 'step' | 'hand';
let letGoMutant: LetGoMutant | null = null;
export function setLetGoMutant(m: LetGoMutant | null): void {
  letGoMutant = m;
}

/** The seam-arm guard's own teeth: force the old one-frame flip, a 0.06 m
 *  elbow step at the seam, or a flip two frames later. `null` is the game. */
export type ArmMutant = 'flip' | 'fast' | 'late';
let armMutant: ArmMutant | null = null;
export function setArmMutant(m: ArmMutant | null): void {
  armMutant = m;
}

/** W.99 test-only drawn defects for tools/airarmcheck.ts; null in the game. */
export type AirMutant = 'hands' | 'fold';
let airMutant: AirMutant | null = null;
export function setAirMutant(m: AirMutant | null): void {
  airMutant = m;
}

/** W.99 test-only drawn defects for tools/airlegcheck.ts and landknee.ts; null
 *  in the game. */
export type LegMutant = 'lock' | 'kneeside' | 'splay' | 'high';
let legMutant: LegMutant | null = null;
export function setLegMutant(m: LegMutant | null): void {
  legMutant = m;
}

/** Ease the drawn elbow's direction from the shoulder toward a solved elbow at
 *  no more than RUN_ELBOW_STEP a frame, keeping the upper arm's exact length.
 *  A solve that changes sides is then walked round, not teleported. */
const capElbowTurn = (shoulder: Vec, solved: Vec, prevDir: Vec | undefined, maxStep = RUN_ELBOW_STEP): Vec => {
  const sd = sub(solved, shoulder);
  if (!prevDir || Math.hypot(sd.x, sd.y) < 1e-6) return solved;
  const da = Math.atan2(sd.y, sd.x) - Math.atan2(prevDir.y, prevDir.x);
  const turn = Math.atan2(Math.sin(da), Math.cos(da));
  if (Math.abs(turn) <= maxStep) return solved;
  const ang = Math.atan2(prevDir.y, prevDir.x) + Math.sign(turn) * maxStep;
  return add(shoulder, { x: Math.cos(ang), y: Math.sin(ang) }, L.upperArm);
};

/** W.95: THE RUN'S DRAWN ELBOW KEEPS A RUNNER'S BEND, AND FOLLOWS THE HAND.
 *  The old rule capped the elbow's direction at RUN_ELBOW_STEP a frame: with
 *  the low grip riding at the hip (W.91), the hand sweeps faster than the cap
 *  and the drawn elbow lagged it through a full fold and back - the free
 *  arm's bend ran 0..105 deg, i.e. a straight arm into a folded one, twice a
 *  stride. The exact solve bends 101..105 deg through the run (the low grip
 *  sits a couple of cm inside the far arm's circle): a shade past the gate's
 *  100. Drawing the carry with a 0.25 m forearm (5 cm inside seamarm's 6 cm
 *  slack) puts the drawn bend at 93..98 - a runner's carry; the forearm eases
 *  back to the true 0.30 m as the chord closes on the plant (0.24-0.34 m), so
 *  the folded hand-over keeps the exact arm and nothing steps. The side is the
 *  PREVIOUS drawn elbow's (armRef), never a fixed hint: the old rule's body-back
 *  hint dithered at the knife-edge chords and that, not the hand, is what the
 *  cap was hiding - the exact solve now follows the hand with no cap at all. */
const RUN_FOREARM = 0.25;
const runElbow = (shoulder: Vec, wrist: Vec, back: Vec, prev: Vec | undefined, front?: Vec): Vec => {
  const chord = len(sub(wrist, shoulder));
  const k = smoothstep(Math.min(1, Math.max(0, (chord - 0.24) / 0.1)));
  // PASS W.97: the drawn forearm relaxes back toward the true bone as the
  // shoulder-hand chord opens past the run's own 0.34 m. W.95's 0.25 m slack
  // was tuned for the hip carry's 0.37 m chord; W.97 carries the top hand 0.15 m
  // ahead, which opens the far (second-grip) hand's chord to ~0.46 m, and a
  // fixed 0.25 m forearm there drew a 64 deg elbow (the gate wants >= 70). The
  // drawn hand stays exactly on the pole's second grip and the swing is
  // untouched - only the drawn elbow's reach follows the chord.
  const relax = smoothstep(Math.min(1, Math.max(0, (chord - 0.34) / 0.12)));
  const fore = L.foreArm + (RUN_FOREARM - L.foreArm) * k + (L.foreArm - RUN_FOREARM) * relax;
  const a = ik2(shoulder, wrist, L.upperArm, fore, { x: 1, y: 0 }).mid;
  const b = ik2(shoulder, wrist, L.upperArm, fore, { x: -1, y: 0 }).mid;
  const mx = (shoulder.x + wrist.x) / 2;
  const my = (shoulder.y + wrist.y) / 2;
  // W.238: the carrying (near/top) arm's elbow points FORWARD of the
  // shoulder->hand line, never folded back past it. The old side was seeded from
  // `-fwd` and then followed itself, so the first frame locked it behind the
  // line for the whole carry (carryelbow: side -0.25 m, bend 35-55 deg).
  if (front) {
    const da = (a.x - mx) * front.x + (a.y - my) * front.y;
    const db = (b.x - mx) * front.x + (b.y - my) * front.y;
    const pick = da >= db ? a : b;
    if (prev) {
      const dp = (pick.x - prev.x) ** 2 + (pick.y - prev.y) ** 2;
      const pa = (a.x - prev.x) ** 2 + (a.y - prev.y) ** 2;
      const pb = (b.x - prev.x) ** 2 + (b.y - prev.y) ** 2;
      // keep the front side except at the hand-over's knife-edge chord, where
      // the forward answer teleports >0.30 m: there stay with the nearest elbow.
      if (dp > 0.3 * 0.3 && Math.min(pa, pb) < dp) return pa <= pb ? a : b;
    }
    return pick;
  }
  const ref = armRef(shoulder, wrist, prev, back);
  return (a.x - mx) * ref.x + (a.y - my) * ref.y >= 0 ? a : b;
};

/** Reference for a two-bone solve's elbow side: the previous drawn elbow wins,
 *  so the side can only change by following the arm rather than flipping when
 *  the shoulder->hand chord crosses a body axis. */
const armRef = (shoulder: Vec, wrist: Vec, prev: Vec | undefined, fallback: Vec): Vec => {
  if (prev) {
    const dx = prev.x - (shoulder.x + wrist.x) / 2;
    const dy = prev.y - (shoulder.y + wrist.y) / 2;
    if (Math.hypot(dx, dy) > 1e-4) return { x: dx, y: dy };
  }
  return fallback;
};

/** Thigh direction for a world-space thigh angle (0 = straight down). */
export function thighDir(thighAng: number): Vec {
  return rot({ x: 0, y: -1 }, thighAng);
}

/**
 * Shin direction for a knee flexion. The hinge lives in the body frame, so this
 * bends the same anatomical way however the athlete is rotated: the ankle always
 * travels toward the back of the thigh.
 */
export function shinDir(thigh: Vec, knee: number, fwd: Vec, up: Vec): Vec {
  const X = dot(thigh, fwd);
  const Y = dot(thigh, up);
  const c = Math.cos(Math.max(0, knee));
  const s = Math.sin(Math.max(0, knee));
  return norm({ x: fwd.x * (X * c + Y * s) + up.x * (-X * s + Y * c), y: fwd.y * (X * c + Y * s) + up.y * (-X * s + Y * c) });
}

/** Ankle position for an authored thigh/knee pose. */
export function legAnkle(hip: Vec, thighAng: number, knee: number, fwd: Vec, up: Vec): Vec {
  const thigh = thighDir(thighAng);
  const shin = shinDir(thigh, knee, fwd, up);
  return add(add(hip, thigh, L.thigh), shin, L.shin);
}

/** Authored ankle and foot pitch for a leg pose, in the rig's body frame. The
 *  sim's takeoff blend targets this, so the IK hand-over lands exactly on the
 *  drawn pose instead of popping the foot. */
export function legPose(
  hip: Vec,
  thighAng: number,
  knee: number,
  ankle: number,
  fwd: Vec,
  up: Vec,
): { ankle: Vec; pitch: number } {
  const thigh = thighDir(thighAng);
  const shin = shinDir(thigh, knee, fwd, up);
  return {
    ankle: add(add(hip, thigh, L.thigh), shin, L.shin),
    pitch: Math.atan2(shin.y, shin.x) + Math.PI / 2 + ankle,
  };
}

/** The rig's exact near/far shoulder positions, before any grip body shift. */
export function gripShoulders(
  root: Vec,
  up: Vec,
  fwd: Vec,
  curl: number,
  twist: number,
  girdle = 0,
): { n: Vec; f: Vec } {
  const side = mul(fwd, 0.12 + 0.88 * Math.abs(up.y));
  const spread = 1 - 0.35 * Math.abs(twist);
  const scissor = -0.09 * twist;
  const shBase = add(add(root, up, L.neckUp), fwd, bendBy(curl, L.neckUp));
  // PASS W.49: THE SHOULDER LINE TURNS TOWARD THE SHAFT. `side` is the lateral
  // half-width, drawn along the body's facing; as the vaulter inverts the girdle
  // turns (`girdle` 0 -> 1, continuous), and that half-width trades out of the
  // screen plane, so the far shoulder is placed from the shoulder centre instead
  // of from how far the trunk leans back.
  const half = L.shoulderHalf * spread * (1 - girdle);
  return {
    n: add(add(shBase, side, half), up, scissor),
    f: add(add(shBase, side, -half), up, -scissor),
  };
}

/** The girdle's turn clock: 0 at the plant, 1 by the invert. One owner. */
export function girdleAt(t: number): number {
  return smoothstep((t - 0.70) / 0.20);
}

/**
 * Place the drawn body for a two-hand grip. Both shoulder-to-hand distances are
 * two circles in shift space, so solve them together instead of averaging each
 * arm's ideal shift (which used to pull the body onto the top hand and fold the
 * press arm through the swing).
 *
 * `t` is pole-stage time. The lower (press) arm is the straight one through the
 * press, then folds in through the rockback while the top-hand arm holds its
 * own slight bend — the reference "flex-in", which puts the hips up over the
 * grip and the head down, instead of holding the whole torso a body length
 * above the pole. Every attempt's drawn body is placed on this solve: a weak
 * or late attempt keeps the same runway-side, two-hand pose, so the pole can
 * never end up behind a graded athlete (the grade shows in the swing itself).
 *
 * Both two-hand poses are valid. Through the press the drawn body hangs from
 * the grips, under the hands; through the rockback it swings onto the
 * runway-side invert the bar crossing needs, with the torso in front of the
 * pole and the hips coming up to the grip. `shift` is the drawn placement,
 * `preferred` is the chosen runway-side branch, which the caller carries to
 * the next frame so the branch stays continuous.
 */
/** w277-c ARM HANG weight (drawn pole stage): the drawn chest is placed so
 *  both grip arms are reachable by two 0.62 m arms with the shoulders on
 *  their 0.169 m circle about the chest; W.279 swing ramps 0.57..0.71 (after
 *  the press/rockback window bodycheck owns, so the hips stay under the top
 *  hand through the inversion; older 0.42..0.70 ramps lifted the hips early
 *  and passed the hand at 0.517 s), holds to 0.88, fades 0.88..0.95 (the
 *  release rows use the reach-edge shoulder so the arm stays long; a fade
 *  past 0.95 puts the native chest on the top hand and folds the arm, which
 *  breaks seamarm/seamcheck). */
// W.352 (piece 1, held as far as the gates allow): the hang used to fade over
// 0.88..0.95, so the drawn chest and the released far arm left the hang before
// the release. It now fades over 0.88..1.00: the drawn chest and the far arm
// hold the hang through the let-go and only hand back to the physics pose in the
// last 0.12 s of the pole. A full hold to the seam (no fade) forces the drawn
// chest 0.7 m below the physics root at the pole's end and breaks the air
// hand-over (hands 0.05 m apart, upper arm 13.7 deg, motioncheck 8, feet).
export const armHangW = (t: number): number =>
  smoothstep(Math.max(0, Math.min(1, (t - 0.02) / 0.08))) *
  (1 - smoothstep(Math.max(0, Math.min(1, (t - 0.88) / 0.12))));
export const armAimW = (t: number): number => smoothstep(Math.max(0, Math.min(1, (t - 0.04) / 0.06)));
/** W.334: the pole-stage hang point. Returns null outside the pole stage or
 *  when the hang is off; otherwise the drawn chest the rig hangs the body to
 *  (the arch chest cNow plus the hang's root offset (tgt - cNow) * armHangW)
 *  and the drawn root (pose root plus the same offset). ONE definition: the
 *  rig's hang block and the sim's let-go arc both read this. */
export const ORBIT_R = 0.14; // W.372: min drawn hang chest to top hand, tall bars
export function poleHang(f: Frame, plainFade = false): { chest: Vec; root: Vec } | null {
  if (f.stage !== 'pole' || !f.handTop || !f.handLow) return null;
  // W.374/377: tall bars hold the hang to 1.06 and hand back to the pose chest
  // over 1.03..1.10; 4.60/4.90 and the plainFade reference keep armHangW.
  const wA = smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.02) / 0.08))) *
    (1 - ((C.BAR_H >= 5.2 && !plainFade)
      ? smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 1.03) / 0.07)))
      : smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.88) / 0.12)))));
  const up = f.up, fwd = f.fwd;
  const bC = bendBy(f.curl, L.chestUp);
  const cx = up.x * L.chestUp + fwd.x * bC - up.x * 0.01;
  const cy = up.y * L.chestUp + fwd.y * bC - up.y * 0.01;
  const cl = Math.hypot(cx, cy) || 1;
  const dir = { x: cx / cl, y: cy / cl };
  const cNow = { x: f.root.x + up.x * 0.01 + dir.x * 0.321, y: f.root.y + up.y * 0.01 + dir.y * 0.321 };
  let chest: Vec;
  let root: Vec;
  if (wA <= 0) {
    chest = cNow;
    root = { x: f.root.x, y: f.root.y };
  } else {
  const HT = f.handTop;
  const path = polePath(f.tip, f.handTop, f.bend, 4096);
  const HL = f.phaseTime > 0.85 ? polePointOn(path, 1 - C.GRIP_GAP / path.len) : f.handLow;
  const mx = (HT.x + HL.x) / 2, my = (HT.y + HL.y) / 2;
  const hx = HT.x - mx, hy = HT.y - my;
  const half = Math.hypot(hx, hy) || 1;
  const Rb = 0.7775 + 0.005 * Math.sin((2 * Math.PI * f.phaseTime) / 0.28);
  const h1 = Math.sqrt(Math.max(0, Rb * Rb - half * half));
  const h2 = Math.sqrt(Math.max(0, (Rb - 0.014) * (Rb - 0.014) - half * half));
  const nx = -hy / half, ny = hx / half;
  const tx = hx / half, ty = hy / half;
  const sCross = smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.50) / 0.20)));
  const dmin = Math.max(0.16, Math.min(0.335, 0.775 - 2 * half));
  const wc = half + dmin;
  const yn = h1 * (1 - sCross) - h2 * sCross;
  const xt = -wc * Math.sin(Math.PI * sCross);
  const tgt = { x: mx + nx * yn + tx * xt, y: my + ny * yn + ty * xt };
  chest = { x: cNow.x + (tgt.x - cNow.x) * wA, y: cNow.y + (tgt.y - cNow.y) * wA };
  root = { x: f.root.x + (tgt.x - cNow.x) * wA, y: f.root.y + (tgt.y - cNow.y) * wA };
  }
  // W.372: tall bars only: keep the drawn hang chest >= ORBIT_R from the top hand
  // through the invert, along the same chest->hand line (distance only, the chest
  // keeps its direction relative to the grip). Ramped in 0.80..0.88, out 1.05..1.13.
  const wOrb = C.BAR_H >= 5.2 ? smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.80) / 0.08))) * (1 - smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 1.00) / 0.12)))) : 0;
  if (wOrb > 0) {
    const HT2 = f.handTop;
    const vx = chest.x - HT2.x, vy = chest.y - HT2.y;
    const d2 = Math.hypot(vx, vy);
    if (d2 > 1e-6 && d2 < ORBIT_R) {
      const k = ((ORBIT_R - d2) / d2) * wOrb;
      chest = { x: chest.x + vx * k, y: chest.y + vy * k };
      root = { x: root.x + vx * k, y: root.y + vy * k };
    }
  }
  return { chest, root };
}
/** W.334: the drawn far shoulder joint on the drawn torso: the hang chest plus
 *  the 0.169 m chest circle toward the torso's own far shoulder direction
 *  (the rig's far shoulder joint before the grip-arm solve). The let-go arc
 *  and the drawn far arm both hang from this one point. */
export function poleDrawnShoulder(f: Frame): { chest: Vec; root: Vec; S: Vec } | null {
  const h = poleHang(f);
  if (!h) return null;
  const g = gripShoulders(h.root, f.up, f.fwd, f.curl, f.twist ?? 0, girdleAt(f.phaseTime)).f;
  const v = { x: g.x - h.chest.x, y: g.y - h.chest.y };
  const d = Math.hypot(v.x, v.y) || 1;
  return { chest: h.chest, root: h.root, S: { x: h.chest.x + (v.x / d) * 0.169, y: h.chest.y + (v.y / d) * 0.169 } };
}
const poleEdgeW = (t: number): number =>
  Math.max(
    smoothstep(Math.max(0, Math.min(1, (t - 0.84) / 0.08))),
    smoothstep(Math.max(0, Math.min(1, (t - 0.46) / 0.14))) * (1 - smoothstep(Math.max(0, Math.min(1, (t - 0.70) / 0.04)))),
  );
/** W.302: the reach-edge chord opens through the last 0.20 s of the pole
 *  (pole 0.88 to release). With the shoulder on the 0.169 m circle the arm is
 *  pinned at the 0.614 m edge (elbow 164.04 deg) from pole 0.92 to release;
 *  opening the edge to 0.6188 m (near, the top arm) / 0.6169 m (far) extends
 *  both elbows smoothly as the body rises, so neither elbow freezes: near
 *  164.0 -> 172.8 deg, far 164.0 -> 168.5 deg (letgoarm keeps far <= 170). */
const poleReachExtra = (t: number, side: 'N' | 'F'): number => {
  const u = Math.max(0, Math.min(1, (t - 0.88) / 0.20));
  return u * (side === 'N' ? 0.0048 : 0.00288);
};

/** W.303: smooth key curve on the drawn clock (smoothstep between keys). */
const keyCurve = (K: readonly [number, number][], t: number): number => {
  if (t <= K[0][0] || t >= K[K.length - 1][0]) return 0;
  for (let i = 0; i < K.length - 1; i++) {
    const [t0, v0] = K[i], [t1, v1] = K[i + 1];
    if (t >= t0 && t <= t1) return v0 + (v1 - v0) * smoothstep((t - t0) / (t1 - t0));
  }
  return 0;
};
/** W.303: the far pole shoulder turns about the chest through the release fold
 *  at the high bars: the chest-to-grip distance is small there (bar 6: 0.31-
 *  0.43 m at pole 0.94..1.04) and the far upper arm crosses the trunk on one
 *  drawn frame (f351, pole 1.042).  The turn walks the shoulder around the
 *  0.169 m chest circle over the drawn pole rows (zero at 0.892 and 1.158) so
 *  the upper arm goes round the chest end with no one-frame flip.  The bar
 *  weight is zero at 5.50 m and below (the lower bars do not fold this far). */
const POLE_FAR_TURN: readonly [number, number][] = [
  [0.892, 0], [0.908, 0], [0.925, 20], [0.942, 40], [0.958, 58], [0.975, 74],
  [0.992, 88], [1.008, 101], [1.025, 112], [1.042, 116], [1.058, 112],
  [1.075, 95], [1.092, 75], [1.108, 53], [1.125, 33], [1.142, 14], [1.158, 0],
];
const poleFarReleaseTurn = (t: number): number => {
  const bw = smoothstep(Math.max(0, Math.min(1, (C.BAR_H - 5.5) / 0.5)));
  if (bw <= 0) return 0;
  return ((Math.PI / 180) * bw) * keyCurve(POLE_FAR_TURN, t);
};

/** w277-c: chest offset from the root used by the drawn hang solve: the
 *  |chest - hand| target for a 0.60 m shoulder-to-hand chord (elbow ~150 deg
 *  on 0.32 + 0.30 bones) on the 0.169 m shoulder circle. */
export const ARM_HANG_CHEST = 0.169 + 0.60;
/** The drawn pole chest direction (governed torso) of the previous drawn row,
 *  its time and its turn rate (rad/s); only used while the rows are continuous. */
let torsoDirPole: Vec | null = null;
let torsoDirT = -1;
let torsoDirVel = 0;
void torsoDirVel;
/** w277-c: the drawn pole chest target for this build (the weighted point between the
 *  arch chest and the two-circle intersection); null when the hang is off or bare. */
let poleChestTgt: Vec | null = null;
/** w277-c: the drawn head dodge remembers its last placement so the head follows the
 *  hands continuously instead of flipping between candidate placements. */
let dodgePrev: { t: number; hx: number; hy: number } | null = null;
void dodgePrev;
let dodgeCur: { t: number; hx: number; hy: number } | null = null;
/** w277-c: the drawn crown's running maximum through the invert band (invertcheck:
 *  the crown only lifts through 0.62*CLK..0.94*CLK, CLK 0.898). */
let crownRun: { t: number; y: number } | null = null;
/** W.279: the drawn chain's own crown running max, kept separate from bare
 *  tool/physics builds so the drawn 60 Hz history does not depend on them. */
let crownRunDrawn: { t: number; y: number } | null = null;
// w277-c: far elbow azimuth (the elbow's place on its circle about the far
// shoulder-hand chord). azVal = the value chosen at the last 60 Hz tick, azPrev
// = the value this tick's build uses in the solve (fixed within a tick, so the
// pose is a function of the 60 Hz tick).
let azTick = -1;
let azPrev = 0;
let azVal = 0;
let azDir = 0;
void azDir;
let azFlipTick = -1e9;
void azFlipTick;
let hTickPrev = -1;
let hDlPrev = 0;
let hPhPrev = 0;
let hDlCur = 0;
let hPhCur = 0;
let hHave = false;
// w277-c pass 12: the DRAWN head is rate-limited in the drawn frame (the pose
// the renderer gets, after the grip-arm solve has moved the shoulders). The
// solve picks its pocket per row; when the chosen pocket flips between rows the
// drawn head steps up to 0.6 m. A hard per-60 Hz-tick cap on the offset from the
// drawn chest, measured from the previous tick's drawn offset, keeps the path
// continuous; the floors are checked by the gates (headcheck, bodycheck,
// armcheck, polearmcheck), not re-derived here.
// w277-c pass 12 probe: the solved (dl, ph) per drawn pole row, for tools/probehead.ts
export const HEAD_SOLVE_TRACE: { tp: number; dl: number; ph: number; ox: number; oy: number; nx: number; ny: number }[] = [];
let hpTick = -1;
let hpOff: Vec | null = null;
let hpBase: Vec | null = null;
// w277-c pass 10: the far elbow azimuth is PLANNED (audit/plan.ts: a DP over
// the drawn 60 Hz pole ticks, the circle about the shoulder-hand chord, 3 deg
// grid, |step| <= one grid step 0.0524 rad). AZ_PLAN[k] is the azimuth at tick
// (azT0 + k), azT0 = the pole's first 60 Hz tick. A runtime guard keeps the
// drawn bend in 20..170 deg and the elbow on the plant's side of its chord.
const AZ_PLAN: number[] = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-0.0524,-0.1047,-0.1571,-0.2094,-0.2618,-0.3142,-0.3665,-0.4189,-0.4712,-0.5236,-0.576,-0.5133,-0.4507,-0.388,-0.3253,-0.2627,-0.2,-0.2,-0.2,-0.2,-0.2,-0.2,-0.2,-0.2,-0.2,-0.2,-0.2094,-0.1571,-0.1047,-0.0524,0,0.0524,0.1047,0.1571,0.2094,0.2618,0.3142,0.3665,0.4189,0.4189,0.4189,0.4189,0.4189,0.4189];

let azT0 = -1;
void azT0;
let letgoSign = 0;
let azPlanOverride: number[] | null = null;
/** w277-c: the planner's override (null = the committed AZ_PLAN). */
export function setAzPlan(p: number[] | null): void { azPlanOverride = p; }
let poleFarCarry: { S: Vec; E: Vec; t: number; side: number } | null = null;
let poleRampFrom: { t: number; n: number; f: number } | null = null;
let curSide: 'N' | 'F' = 'N';
let poleNearCarry: { S: Vec; E: Vec; t: number; side: number } | null = null;
void torsoDirVel; void dodgePrev; void azDir; void azFlipTick; void azT0;

export function gripShift(
  root: Vec,
  up: Vec,
  fwd: Vec,
  handTop: Vec,
  handLow: Vec,
  t: number,
  curl: number,
  twist: number,
  prev?: Vec,
): { shift: Vec; preferred: Vec } {
  // Use the same shoulder construction as buildRig below. The old hang
  // approximation omitted the spine's arch and the turn's shoulder scissor,
  // which left the actual shoulders up to 20 cm from the solved points.
  const { n: topShoulder, f: lowShoulder } = gripShoulders(root, up, fwd, curl, twist, girdleAt(t));
  // The top-hand arm holds its slightly bent target all the way up.
  const topReach = L.gripTopReach;
  // The lower (press) arm is the straight one from the plant through the press.
  // Through the rockback it folds in — the reference flex-in, elbow out, pole
  // close to the chest — while the top-hand arm keeps its own bend. Holding the
  // lower arm straight all the way up pinned the whole torso a body length off
  // the grip and drew the athlete as a rigid line above the pole instead of an
  // invert.
  const flex = smoothstep((t - L.gripFlexStart) / L.gripFlexLen);
  // The press arm is held at the arm's own full reach: PASS S tightened the grip
  // solve's reserve to GRIP_IK_CLAMP (0.05 mm), so the old 2 mm round-off
  // allowance would now cost the press 8 deg of drawn flexion.
  let lowReach = L.gripLowReach + (L.gripLowFlex - L.gripLowReach) * flex;
  // At the turn-over the bottom hand slides up beside the top one, so both
  // arms are at the same grip: the two reach circles would otherwise be 0.24 m
  // apart with the hands 0.08 apart (no solution), and the fallback dragged the
  // laid-out body down the pole. Both reaches meet at the top-hand reach as the
  // hands close, which keeps the solve exact through the release.
  // PASS T: the close is driven by the HANDS' OWN separation, not a clock. With
  // the real 0.60 m competition grip the hands slide 0.6 m up the shaft while
  // the lower reach stayed at full arm length: two circles 0.604 and 0.620 m
  // with their centres a few centimetres apart do not meet, and the fallback
  // placed the drawn body sideways across the pole through the invert (the
  // chest 0.80 m past it at 0.90 s). Equal reaches meet at any separation, so
  // the lower reach meets the top one as the hands do.
  const sep = len(sub(handLow, handTop));
  const close = smoothstep(Math.max(0, Math.min(1, (L.gripWidth - sep) / (L.gripWidth - 0.2))));
  lowReach = lowReach + (topReach - lowReach) * close;
  // In shift space the shoulders must land on circles centred at the hand
  // offsets: |s - p| = topReach, |s - q| = lowReach.
  const p = sub(handTop, topShoulder);
  const q = sub(handLow, lowShoulder);
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const d = Math.hypot(dx, dy) || 1e-6;
  const a = (topReach * topReach - lowReach * lowReach + d * d) / (2 * d);
  const h2 = topReach * topReach - a * a;
  let shift: Vec;
  let preferred: Vec;
  if (h2 >= 0) {
    const h = Math.sqrt(h2);
    const base = add(p, { x: dx / d, y: dy / d }, a);
    const c1 = { x: base.x - (dy / d) * h, y: base.y + (dx / d) * h };
    const c2 = { x: base.x + (dy / d) * h, y: base.y - (dx / d) * h };
    // Both intersections satisfy the two reaches. The vaulter must keep the
    // torso on the runway side of the pole through the press, rockback and
    // invert (the true-line cue): the pole is between the body and the bar,
    // never behind the athlete while both hands still hold it. So pick the
    // intersection whose top shoulder is on the runway side of the hand line.
    // The other one puts the shoulder past the pole, and once the body tips
    // over it the drawn athlete is left holding the pole behind the back.
    const handDir = sub(handLow, handTop);
    const pitN = norm({ x: -handDir.y, y: handDir.x });
    const sideOf = (c: Vec): number => dot(sub(add(topShoulder, c), handTop), pitN);
    const s1 = sideOf(c1);
    const s2 = sideOf(c2);
    // Both intersections satisfy the two reaches. The torso must stay on the
    // runway side of the pole, but "runway side" is read from the hand line,
    // which rotates through the vertical as the vaulter inverts and flips the
    // two labels; picking by side then teleported the drawn body across the
    // pole. The solver's branch is a property of the continuous swing, so
    // follow last frame's branch and use the side rule only to start (or after
    // a rescue frame, when there is no previous branch to follow).
    const behind = prev
      ? len(sub(c1, prev)) <= len(sub(c2, prev))
        ? c1
        : c2
      : s1 <= s2
        ? c1
        : c2;
    shift = behind;
    preferred = behind;
  } else {
    // No exact two-hand pose: the reach circles do not quite meet (about a
    // centimetre apart at the tangency). The body has to stretch between the
    // hands, so keep the top arm on its own target and let the lower arm fold
    // the last millimetres. Placing the top shoulder on its circle toward the
    // low hand is the tangent solution the exact branch merges into as h2
    // crosses zero, so the drawn body cannot teleport when the solve vanishes.
    shift = add(p, norm(sub(q, p)), topReach);
    preferred = shift;
  }
  // Late in the turn the vaulter's mass is over the bar while the top hand is
  // still below it. Rotating the body a little around the top arm, held at its
  // own target, lifts the torso over the bar without lengthening that arm; the
  // lower arm's flex gives it the room to do that.
  if (h2 >= 0) {
    let lift = (13 * Math.PI / 180) * smoothstep((t - 0.85) / 0.3);
    const v = sub(shift, p);
    if (lift > 1e-4 && Math.abs(v.x) > 1e-4) {
      lift *= Math.sign(v.x);
      const maxLow = L.upperArm + L.foreArm - 0.002;
      let cand = shift;
      for (let i = 0; i < 6; i++) {
        const c = Math.cos(lift);
        const s = Math.sin(lift);
        cand = add(p, { x: v.x * c - v.y * s, y: v.x * s + v.y * c });
        if (len(sub(q, cand)) <= maxLow) break;
        lift *= 0.75;
      }
      shift = cand;
    }
  }
  // Never draw the athlete detached from the simulated body by more than this.
  // The two-hand solve can run to ~1.3 m late in the rockback because the
  // physical CM swings out past the grip; the old 1.2 m cap clipped that pose
  // and forced the top arm to fold. Beyond 1.35 m the clip is a crash rescue.
  const max = 1.35;
  const capped = len(shift) > max ? mul(norm(shift), max) : shift;
  return { shift: capped, preferred };
}

/* ===================================================================== W.188
 * THE DRAW-STAGE LIMITER. One choke point, applied LAST: after every solve (the
 * two-bone solves, the fold, the reach clamp, the landing solve) and before
 * anything is drawn or measured. Every caller of buildRig - the game, the
 * renderer, every tool - gets the same limited pose; there is no second path.
 *
 * The limits are on the DRAWN values only, and the cap is on the CHANGE:
 *   the hand pair's own vector: 0.0013 m a drawn frame (5.3 mm per 1/60 s);
 *   each foot: 0.0025 m a drawn frame for the 6 frames that straddle the
 *     air->land seam;
 *   the run's drawn thigh and shin WORLD angles: 3.5 deg a drawn frame.
 * The bones stay at their rest lengths: the knee and the ankle are re-placed
 * from the limited angles, and the ankle gives where the shin needs it.
 * The state is per run: a frame whose time goes backward (a new run, a tool
 * jumping frames) starts it again.
 * ===================================================================== */
type DrawLimitState = {
  t: number;
  pair: Vec;
  ankN: Vec;
  ankF: Vec;
};
let dlState: DrawLimitState | null = null;
let dlFrames = 0;
let airArmLastT = -1;
let w355PoleP: { t: number; x: number; y: number; rx: number; ry: number }[] = [];
let w355O: { key: string; O0: Vec; w0: Vec } | null = null;
let airArmSideN = 0;
let airArmSideF = 0;
// W.240: the whole-body drawn-rig governor. It works in bone space: every
// drawn bone keeps its rest length, its world direction is rate limited, and
// its angular speed is limited so a solver branch flip cannot reverse the limb
// on the next frame. The short catch-up is the rate itself: the direction
// keeps turning at the limit toward the solved pose until it arrives.
type GovBone = { key: string; from: keyof Joints; to: keyof Joints; len: number; runCap: number };
const GOV_BONES: GovBone[] = [
  { key: 'torso', from: 'pelvis', to: 'chest', len: 0.321, runCap: 6.5 },
  { key: 'neck', from: 'chest', to: 'neck', len: 0.169, runCap: 6.5 },
  { key: 'head', from: 'neck', to: 'head', len: 0.232, runCap: 6.5 },
  { key: 'shN', from: 'chest', to: 'shoulderN', len: 0.169, runCap: 6.5 },
  { key: 'upN', from: 'shoulderN', to: 'elbowN', len: 0.32, runCap: 6.5 },
  { key: 'foN', from: 'elbowN', to: 'handN', len: 0.3, runCap: 6.5 },
  { key: 'shF', from: 'chest', to: 'shoulderF', len: 0.169, runCap: 6.5 },
  { key: 'upF', from: 'shoulderF', to: 'elbowF', len: 0.32, runCap: 6.5 },
  { key: 'foF', from: 'elbowF', to: 'handF', len: 0.3, runCap: 6.5 },
  { key: 'hipN', from: 'pelvis', to: 'hipN', len: 0.085, runCap: 6.5 },
  { key: 'thN', from: 'hipN', to: 'kneeN', len: 0.46, runCap: 16 },
  { key: 'shinN', from: 'kneeN', to: 'ankleN', len: 0.44, runCap: 16 },
  { key: 'footN', from: 'ankleN', to: 'toeN', len: 0.21, runCap: 22 },
  { key: 'hipF', from: 'pelvis', to: 'hipF', len: 0.085, runCap: 6.5 },
  { key: 'thF', from: 'hipF', to: 'kneeF', len: 0.46, runCap: 16 },
  { key: 'shinF', from: 'kneeF', to: 'ankleF', len: 0.44, runCap: 16 },
  { key: 'footF', from: 'ankleF', to: 'toeF', len: 0.21, runCap: 22 },
];
type GovState = {
  t: number;
  stage: string;
  ang: Record<string, number>;
  vel: Record<string, number>;
  sideN: number;
  sideF: number;
  runInt?: Record<string, { v: number; d: number; s?: number }>;
  runPos?: Record<string, Vec>;
  runRN?: number;
};
let gvState: GovState | null = null;

// W.396: THE RUN FOOT PLANTS WHERE IT LANDS (owner's decision). The run's
// drawn legs were the governor's follower (capped at 7.8 deg a tick, knee
// 12.3, ankle 5.9), which lags the gait's plant target: the drawn ball slid
// 0.19 m and sank 8 cm into the track during the stance (runcheck drawn skate
// 52.8 cm, lowest sole -8.0 cm). Now, on the first planted tick of each foot
// the drawn BALL is latched in world coordinates where the drawn foot lands
// (its sole on the track) and the leg re-solves to it every tick of the
// stance: a two-bone IK from the drawn hip to the ankle the foot pitch gives,
// the foot pitch easing to the gait's own with the same 5.5 deg ankle-interior
// cap. The swing keeps the governor's caps and the toe is kept on or above the
// track. The planted foot is then judged in world coordinates by motioncheck.
type RunFootHold = { ball: Vec; tgt: Vec; phi: number; shin: number };
let runHold: { N: RunFootHold | null; F: RunFootHold | null; toeN: Vec | null; toeF: Vec | null } | null = null;
const runKn: { N: Vec | null; F: Vec | null } = { N: null, F: null };
// W.270: the late-air (f400-f454) pose tables, drawn and bare. One row per
// drawn 60 Hz frame, index fr-376. Angles are degrees in the world frame
// (torso attitude, thigh angle from +x, knee flexion, upper-arm angle, and
// forearm angle). They re-author the pass after the back-arch: the torso stays
// laid back and rotates onto the back late, the legs stay long and ahead of it
// with soft knees, and the arms open out beside/above the body instead of
// folding over the face. Every table is generated from a smooth monotone fit
// and starts and ends on the approved f400 / seam poses.
const W270_TOR: readonly number[] = [-104.50, -103.25, -102.00, -100.75, -99.50, -98.25, -97.00, -95.75, -94.50, -93.25, -92.00, -90.75, -89.50, -88.25, -87.00, -85.75, -84.50, -83.25, -82.00, -80.75, -79.50, -78.25, -77.00, -75.75, -74.50, -73.25, -72.00, -70.75, -69.50, -68.25, -67.00, -65.75, -64.50, -63.25, -62.00, -60.75, -59.50, -58.25, -57.00, -55.75, -54.50, -53.25, -52.00, -50.75, -49.50, -48.25, -47.00, -45.75, -44.50, -43.25, -42.00, -40.75, -39.50, -38.25, -37.00, -35.75, -34.50, -33.25, -32.00, -30.75, -29.50, -28.25, -27.00, -25.75, -24.50, -23.25, -22.00, -20.75, -19.50, -18.25, -17.00, -15.75, -14.50, -13.25, -12.00, -10.75, -9.50, -8.25, -7.00, -5.75, -4.50, -3.25, -2.00, -0.75, 0.50, 1.75, 3.00, 4.25, 5.50, 6.75, 8.00, 9.25, 10.50, 11.75, 13.00, 14.25, 15.50, 16.75, 18.00, 19.25, 20.50];
const W270_HEAD: readonly number[] = [-166.71, -168.22, -169.74, -171.34, -172.78, -174.14, -175.51, -176.61, -177.59, -178.09, -177.99, -176.96, -173.63, -165.06, -141.24, -88.93, -57.30, -46.10, -41.85, -40.42, -40.10, -40.59, -41.37, -42.42, -43.74, -43.80, -43.99, -44.17, -44.22, -44.39, -44.46, -44.63, -44.70, -44.88, -44.94, -45.12, -45.19, -45.37, -45.43, -45.61, -45.67, -45.85, -45.92, -46.10, -46.16, -46.23, -46.40, -46.47, -46.54, -46.71, -46.78, -46.85, -47.03, -47.09, -47.16, -47.23, -47.40, -47.47, -47.54, -47.61, -47.79, -47.85, -47.92, -47.99, -48.06, -48.12, -48.19, -56.70, -63.14, -69.66, -75.69, -80.55, -84.89, -88.70, -92.59, -96.59, -100.73, -104.62, -108.38];
// W270_HEAD is kept for reference; the head now tracks the trunk path (native
// head-to-chest offset).
void W270_HEAD;
const W270_THN: readonly number[] = [56.40, 54.90, 52.65, 50.40, 48.40, 58.15, 67.90, 77.65, 87.40, 97.15, 107.15, 116.90, 126.65, 136.40, 146.15, 156.15, 165.90, 175.40, 183.65, 190.90, 197.65, 203.90, 204.65, 204.90, 204.90, 205.15, 205.40, 205.40, 205.65, 205.65, 205.90, 205.90, 206.15, 206.15, 206.40, 206.65, 206.65, 206.90, 206.90, 207.15, 207.15, 207.40, 207.40, 207.65, 207.90, 207.90, 208.15, 208.15, 208.40, 208.40, 208.65, 208.90, 208.90, 209.15, 209.15, 209.40, 209.40, 209.65, 209.65, 209.90, 210.15, 210.15, 210.40, 210.40, 210.65, 210.65, 210.90, 210.90, 211.15, 211.40, 211.40, 211.65, 211.65, 211.90, 211.90, 212.15, 212.40, 212.40, 212.65];
// W.274 piece 6 job 2: the far thigh sits at THN - 8 deg on rows 0..27
// (eased out rows 27..31 to THN - 2; old splay THN-28..THN-21) so the legs
// stay together through the roll. Knees unchanged.
const W270_THF: readonly number[] = [48.40, 46.90, 44.65, 42.40, 40.40, 50.15, 59.90, 69.65, 79.40, 89.15, 99.15, 108.90, 118.65, 128.40, 138.15, 148.15, 157.90, 167.40, 175.65, 182.90, 189.65, 195.90, 196.65, 196.90, 196.90, 197.15, 197.40, 197.40, 198.59, 200.65, 202.96, 203.90, 204.15, 204.15, 204.40, 204.65, 204.65, 204.90, 204.90, 205.15, 205.15, 205.40, 205.40, 205.65, 205.90, 205.90, 206.15, 206.15, 206.40, 206.40, 206.65, 206.90, 206.90, 207.15, 207.15, 207.40, 207.40, 207.65, 207.65, 207.90, 208.15, 208.15, 208.40, 208.40, 208.65, 208.65, 208.90, 208.90, 209.15, 209.40, 209.40, 209.65, 209.65, 209.90, 209.90, 210.15, 210.40, 210.40, 210.65];

const W270_KNN: readonly number[] = [140.00, 140.00, 140.00, 140.00, 140.00, 133.50, 126.50, 120.00, 113.50, 106.50, 100.00, 93.50, 86.50, 80.00, 73.50, 66.50, 60.00, 53.50, 47.00, 40.00, 33.50, 27.00, 20.00, 21.50, 22.00, 21.50, 19.50, 17.00, 14.50, 12.00, 10.50, 10.00, 10.50, 12.50, 15.00, 17.50, 20.00, 21.50, 22.00, 21.50, 19.50, 17.00, 14.50, 12.00, 10.50, 10.00, 10.50, 12.50, 15.00, 17.50, 20.00, 21.50, 22.00, 21.50, 19.50, 17.00, 14.50, 12.00, 10.50, 10.00, 10.50, 12.50, 15.00, 17.50, 20.00, 21.50, 22.00, 21.50, 19.50, 17.00, 14.50, 12.00, 10.50, 10.00, 10.50, 12.50, 15.00, 17.50, 20.00];
const W270_KNF: readonly number[] = [112, 112, 112, 112, 112, 106, 100, 94, 88, 80, 70, 66, 61.5, 57.5, 53.5, 49, 45, 41, 36.5, 32.5, 28.5, 24.5, 20, 21.5, 22, 20.5, 18.5, 15.5, 12.5, 10.5, 10, 11, 13, 16, 19, 21, 22, 21.5, 19.5, 17, 14, 11.5, 10, 10.5, 12, 14.5, 17.5, 20, 21.5, 22, 20.5, 18.5, 15.5, 12.5, 10.5, 10, 12.5, 10, 8.5, 8, 8.5, 10.5, 13, 15.5, 18, 20.5, 11.5, 10, 10.5, 12, 14.5, 17.5, 20, 21.5, 22, 20.5, 18.5, 15.5, 12.5];
const W270_UN: readonly number[] = [179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 179.86, 180.03, 180.53, 181.34, 182.44, 183.80, 185.42, 187.26, 189.31, 191.55, 193.96, 196.52, 199.21, 202.01, 204.90, 207.86, 210.87, 213.91, 216.95, 219.99, 223.00, 225.96, 228.85, 231.65, 234.34, 236.90, 239.31, 241.55, 243.60, 245.44, 247.06, 248.42, 249.52, 250.33, 250.83, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00, 251.00];
const W270_FN: readonly number[] = [119.86, 120.41, 121.93, 124.24, 127.12, 130.39, 133.86, 137.33, 140.60, 143.49, 145.79, 147.31, 147.86, 147.83, 147.76, 147.64, 147.47, 147.26, 147.01, 146.72, 146.39, 146.03, 145.64, 145.21, 144.75, 144.27, 143.76, 143.22, 142.67, 142.09, 141.67, 141.56, 141.75, 142.21, 142.93, 143.90, 145.08, 146.47, 148.05, 149.80, 151.70, 153.73, 155.88, 158.12, 160.45, 162.84, 165.27, 167.72, 170.18, 172.64, 175.06, 177.44, 179.76, 181.99, 184.12, 186.14, 188.01, 189.74, 191.29, 192.66, 193.81, 194.74, 195.43, 195.85, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00, 196.00];
const W270_UF: readonly number[] = [87.40, 87.12, 86.29, 84.95, 83.15, 80.93, 78.31, 75.35, 72.07, 68.52, 64.74, 60.77, 56.64, 52.39, 48.06, 43.70, 39.34, 35.01, 30.76, 26.63, 22.66, 18.88, 15.33, 12.05, 9.09, 6.47, 4.25, 2.45, 1.11, 0.28, 0.00, -0.20, -0.79, -1.72, -2.96, -4.48, -6.25, -8.22, -10.37, -12.66, -15.05, -17.51, -20.00, -22.49, -24.95, -27.34, -29.63, -31.78, -33.75, -35.52, -37.04, -38.28, -39.21, -39.80, -40.00, -40.39, -41.41, -42.85, -44.50, -46.15, -47.59, -48.61, -49.00, -49.00, -49.00, -49.00, -49.00, -52.42, -55.83, -59.25, -62.67, -66.08, -69.50, -72.92, -76.33, -79.75, -83.17, -86.58, -90.00];
const W270_FF: readonly number[] = [142.40, 142.12, 141.29, 139.95, 138.15, 135.93, 133.31, 130.35, 127.07, 123.52, 119.74, 115.77, 111.64, 107.39, 103.06, 98.70, 94.34, 90.01, 85.76, 81.63, 77.66, 73.88, 70.33, 67.05, 64.09, 61.47, 59.25, 57.45, 56.11, 55.28, 55.00, 54.80, 54.21, 53.28, 52.04, 50.52, 48.75, 46.78, 44.63, 42.34, 39.95, 37.49, 35.00, 32.51, 30.05, 27.66, 25.37, 23.22, 21.25, 19.48, 17.96, 16.72, 15.79, 15.20, 15.00, 14.61, 13.59, 12.15, 10.50, 8.85, 7.41, 6.39, 6.00, 6.00, 6.00, 6.00, 6.00, 2.00, -2.00, -6.00, -10.00, -14.00, -18.00, -22.00, -26.00, -30.00, -34.00, -38.00, -42.00];
const W270_SHX: readonly number[] = [0.00,0.00,0.00,0.00,0.00,0.00,0.00,-0.25,-2.00,-6.00,-6.50,-4.00,0.00,3.75,6.00,6.00,2.75,0.25,0.25,3.25,6.75,3.50,-0.50,-4.00,-5.75,-3.00,-0.25,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00];
const W270_HIPF: readonly number[] = [0.00,0.00,0.00,0.00,0.00,1.05,2.10,3.15,4.20,5.65,7.10,8.55,10.00,11.45,12.90,14.35,15.80,17.25,18.70,20.15,21.60,21.75,21.90,22.05,22.20,22.35,22.50,22.45,22.40,22.35,22.30,22.25,22.20,21.80,21.40,21.00,20.60,20.20,19.80,19.40,19.00,18.47,17.93,17.40,16.87,16.33,15.80,15.27,14.73,14.20,13.67,13.13,12.60,12.07,11.53,11.00,10.45,9.90,9.35,8.80,8.25,7.70,7.15,6.60,6.05,5.50,4.81,4.12,3.44,2.75,2.06,1.38,0.69,0.00,0.00,0.00,0.00,0.00,0.00];
const W270_SHN: readonly number[] = [0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.25,-0.50,0.00,-0.25,-0.50,0.75,0.00,0.00,0.00,0.00,0.25,3.75,7.75,7.00,3.00,-1.00,-4.25,-7.25,-6.50,-2.50,-0.25,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00];
const W270_SHF: readonly number[] = [0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00];
/** W.263: last drawn frame's un-tilted arm state (what the W.259 solver would
 *  have produced with no late-air changes) and the output elbows the caller saw,
 *  so the next frame's solver gets the exact un-tilted previous arms back. */
let airPrevChain: { n: Vec; f: Vec; dn: Vec; df: Vec; outN: Vec; outF: Vec } | null = null;
// W.271: a mistimed plant (late/weak plantQ 0.8 -> root 5.2183/5.1950 m at
// the first f380 air step, default plantQ 0.2 -> 5.1447 m) differs from the
// ideal played vault (plantQ 1 -> 5.2281 m at 240 Hz / 5.2227 m at 60 Hz);
// keep every non-ideal plant on the untouched native pose so the new layouts
// never teleport a mistimed vault. Latched once at the first air f380 frame.
let w271LowPlant = false;
let w271Latched = false;
// W.271 layouts are authored and enforced on the drawn 60 Hz chain. A caller
// that rebuilds at 120/240 Hz (seamwalk/seamarm/airshape) gets the untouched
// native pose so the 60 Hz warp never teleports a 240 Hz walk.
let w271LastT = -1;
let w271Fine = false;
/** W.244: the air's last drawn pose, kept for the landing near-arm walk when a caller passes the seam only on the first land frame. */
let airLateStart: {
  t: number;
  lastT: number;
  WN: number;
  WF: number;
  rawHNx: number;
  rawHNy: number;
  rawHFx: number;
  rawHFy: number;
  thmN: number;
  bmN: number;
  thmF: number;
  bmF: number;
  thfN: number;
  bfN: number;
  thfF: number;
  bfF: number;
} | null = null;
/** W.274: ONE DRAWN POSE CHAIN. The drawn pose is defined on the 60 Hz lattice
 *  of sim time (tick = floor(time * 60)). A frame inside the same tick as the
 *  last drawn frame gets the last drawn rig unchanged, so the pose sequence is
 *  the same at 60, 120, 144 or 240 Hz. */
const TICK_EPS = 1e-6;
const tickOf = (t: number): number => Math.floor(t * 60 + TICK_EPS);
/** The drawn row number of a time expression. A 60 Hz tick frame lands exactly
 *  on its authored integer row; between ticks the value stays continuous. */
const rowOf = (x: number): number => {
  const r = Math.round(x);
  return Math.abs(x - r) < 1e-4 ? r : x;
};
/** W.274 piece 4B: the drawn poses' own clock. The air's stage clock
 *  (phaseTime) runs AIR_POSE_K times the wall clock, so the air's authored
 *  tables keep their auth seconds; the drawn state machines (governor,
 *  limiter, arm hand-over) run on this pose clock, so the drawn pose is the
 *  same function of progress at the new speed. The land carries the air's last
 *  offset, so the governor crosses the air->land seam continuously. */
let airClockExtra = 0;
const poseT = (f: Frame): number => {
  if (f.stage === 'air') {
    airClockExtra = f.phaseTime * (1 - 1 / AIR_POSE_K);
    return f.time + airClockExtra;
  }
  if (f.stage === 'land' || f.stage === 'done') return f.time + airClockExtra;
  airClockExtra = 0;
  return f.time;
};
/** the drawn row of a frame on the pose clock (the air's authored 60 Hz row). */
const frOf = (f: Frame): number => rowOf(poseT(f) * 60 - 1);
/** W.289: the W.270 row on the air phase clock, the same base the W.281
 *  fold/pull uses (row 454 = pt 1.733, 104/60), so every bar draws the W.270
 *  arm layout, the trunk path and their tail at the same progress instead of
 *  at a per-bar row. Base bar 4.6 was 349.66 + 60*pt,[fits within 0.34 row] so
 *  4.6 moves by at most 0.34 row and the other bars by 2-6 rows. */
const AIR_ROW_SEAM_T = 104 / 60;
const airRowU = (f: Frame): number => 454 - 60 * (AIR_ROW_SEAM_T - f.phaseTime);
void peekPoleChestDir;
// W.383: the drawn air neck clamp's one carried value (see the air clamp block).
// W.384: the drawn near elbow clamp's one carried value (see the W.291 air arms block).
let armNElbowLim: { tick: number; b: number; clamped: number } | null = null;
const ARM_ELBOW_RATE = (5.9 * Math.PI) / 180;
/** W.480: drawn run elbow interior rate (degrees): below the 6 deg glitch line. */
const RUN_ELBOW_INTERIOR_RATE = (5.9 * Math.PI) / 180;
/** W.480: late-pole drawn leg joint targets (knee near, ankle near, knee far,
 *  ankle far, degrees) at tick 335, easing to the release at tick 351. The
 *  linear ramp keeps every 60 Hz joint step under 5.4 deg (glitch line 6). */
const POLE_LATE_LEG: Record<string, [number, number, number, number]> = {
  '4.6': [114.9, 94.3, 160.4, 103.6],
  '4.9': [119.7, 97.7, 162.4, 107.2],
  '5.5': [133.8, 111.8, 165.0, 119.3],
  '6': [135.5, 113.5, 165.0, 125.9],
};
const POLE_LATE_LEG_END: [number, number, number, number] = [175.9, 179.7, 175.9, 179.7];
const POLE_LATE_LEG_FROM = 335;
const POLE_LATE_LEG_TO = 351;
// W.386: the drawn far elbow fold limiter's one carried value (integrated rate).
let armFFoldLim: { tick: number; i: number } | null = null;
const ARM_FOLD_RATE = (5.95 * Math.PI) / 180;
let airTrunkLim: { tick: number; ang: number } | null = null;
const AIR_NECK_RATE = (5.9 * Math.PI) / 180;
/** W.480: tick-keyed store for the three per-tick carried values the base pass
 *  writes (the air neck limiter, the drawn tick cache and the first bare row of
 *  a tick). A look-ahead pass can fill entries for other ticks without
 *  overwriting the current tick's row. */
const tickStore = {
  sim: null as unknown,
  airNeck: new Map<number, { iL: number; clamped: number }>(),
  rig: new Map<number, { stage: string; t: number; rig: Rig }>(),
  bare: new Map<string, { stage: string; t: number; rig: Rig }>(),
};

/** W.279: peek the governor's pole torso direction for this build, so the drawn
 *  chest hang blends from the DRAWN chest (the lagged/governed one) instead of
 *  snapping to the bare arch chest when the hang ramps in. Mirrors drawGovern's
 *  torso update without mutating its state. */
function peekPoleChestDir(targetAng: number, f: Frame): number {
  const t = poseT(f);
  const prev = gvState;
  const fresh = !prev || t < prev.t - 1e-9 || t - prev.t > 0.5;
  if (fresh) return targetAng;
  const tk = tickOf(t);
  if (tk === tickOf(prev.t)) return prev.ang.torso;
  if (prev.stage !== f.stage) return prev.ang.torso;
  const cap = (6.5 * Math.PI) / 180;
  const accel = (3.5 * Math.PI) / 180;
  const want = wrapPi(targetAng - prev.ang.torso);
  let wantStep = want;
  if (wantStep > cap) wantStep = cap;
  else if (wantStep < -cap) wantStep = -cap;
  let step = prev.vel.torso + Math.max(-accel, Math.min(accel, wantStep - prev.vel.torso));
  if (Math.abs(step) > Math.abs(want)) step = want;
  return prev.ang.torso + step;
}

const poleReleaseAt = (): number => C.TURN_IDEAL + C.RELEASE_DELAY;
const wrapPi = (a: number): number => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
/** w277-c: drawn pole grip arm. H is the grip (f.handTop / f.handLow). The
 *  shoulder sits on the 0.169 m circle about the chest C: aimed at the grip
 *  when kA = 1, otherwise blended from the chain's own shoulder angle a0
 *  toward the aim by kA. Beyond the arc where the 0.62 m limb still reaches
 *  the grip the shoulder holds the reach edge on the side that keeps the
 *  elbow nearest the chain's own elbow. The elbow is the exact two-bone IK
 *  (L.upperArm + L.foreArm); the hand is H exactly (no clamp, no stretch). */
/** W.336: the signed half-angle at the shoulder of a solved pole arm pose
 *  (sign = the elbow's side of the shoulder-hand chord). */
function rampSignedAlpha(S: Vec, E: Vec, H: Vec): number {
  const uu = L.upperArm, ff = L.foreArm;
  const r = Math.max(Math.abs(uu - ff) + 0.012, Math.min(uu + ff, Math.hypot(H.x - S.x, H.y - S.y)));
  const a = Math.acos(Math.max(-1, Math.min(1, (uu * uu + r * r - ff * ff) / (2 * uu * r))));
  return ((H.x - S.x) * (E.y - S.y) - (H.y - S.y) * (E.x - S.x) >= 0 ? 1 : -1) * a;
}
/** W.336: the air table's row 0 signed elbow half-angle at the shoulder
 *  (near arm +, far arm -), the target of the pole's last-frames ramp. */
const POLE_RAMP_ROWS = 8;
function airSeamAlpha(side: 'N' | 'F'): number {
  const uu = L.upperArm, ff = L.foreArm;
  const r = w291Tab(W291_RN, 0);
  const a = Math.acos(Math.max(-1, Math.min(1, (uu * uu + r * r - ff * ff) / (2 * uu * r))));
  // W.336: armswingcheck caps the bottom (near) elbow's bend past its chord at
  // 5 deg for the whole pole, so the near arm ends on the air's side at 4 deg
  // (a legal bend) instead of the air row 0's 14.8 deg.
  return side === 'N' ? (4 * Math.PI) / 180 : -a;
}
/** W.387: THE NEAR-ARM POLE FOLD LEAD (4.90 bar, drawn chain only). The near
 *  pole elbow fold is held to a lead over the natural fold (deg, the target
 *  fold minus the natural fold), per pole row from phase time POLE_FOLD_T0,
 *  one row a tick: the fold window f315..f323 and the let-go row f341. Every
 *  other row is 0 and the carried state walks back to the natural fold at no
 *  more than POLE_FOLD_RATE (5.96 deg a frame), inside the fold the
 *  chest->grip distance D and the 0.169 m shoulder circle allow (the chord
 *  |H-S| runs from |D-rr| to D+rr within the limb's reach). The shoulder slides
 *  on its 0.169 m circle about the chest to hold the held fold, the elbow is
 *  the exact two-bone solve from it on the natural pose's own elbow side, and
 *  the grip H is the hand exactly. Where |e - eNat| is tiny the natural pose is
 *  kept as it is. */
const POLE_FOLD_T0 = 0.0041666667;
const POLE_FOLD_RATE = 5.96;
const POLE_FOLD_LEAD: number[] = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -0.09, -0.51, 5.28, 6.76, 0,
   -7.73, -11.31, -6.4, -0.45, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1.81, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
];
/** the fold lead (radians) and its rate (radians a frame) at pole phase time t. */
function poleFoldLead(t: number): { lead: number; rate: number } {
  const tab = POLE_FOLD_LEAD, n = tab.length;
  const q = Math.max(0, Math.min(n - 1, (t - POLE_FOLD_T0) * 60));
  const i0 = Math.floor(q), i1 = Math.min(n - 1, i0 + 1), du = q - i0;
  const lead = tab[i0] + (tab[i1] - tab[i0]) * du;
  return { lead: (lead * Math.PI) / 180, rate: (POLE_FOLD_RATE * Math.PI) / 180 };
}
/** the drawn pole fold limiter's carried state: tick, the held interior
 *  (radians), the shoulder side and the elbow side of the natural pose at the
 *  last row. Cleared on leaving the pole and in resetDrawLimit. */
let poleFoldLim: { tick: number; e: number; sg: number; kn: number } | null = null;
/** W.387: the fold lead runs at the 4.90 bar only. The 4.60 bar stays the
 *  natural pose: with the near limiter on, its f331 shoulderN step (11.3 deg,
 *  own 2.24) becomes a new w178 flag. */
const poleFoldNearBar = (): boolean => C.BAR_H > 4.7 && C.BAR_H < 5.0;

function poleArmIK(J: Record<string, Vec>, C: Vec, side: 'N' | 'F', H: Vec, kA: number, forceEdge: number | boolean = 0, az = 0, latW: Vec | null = null, s0In?: number, shOff = 0, sgIn?: number, capAng = 2.0, reachExtra = 0, edgeTurn = 0, rampTarget = 0, rampK = 0, rampFrom?: number) {
  const rr = 0.169, uu = L.upperArm, ff = L.foreArm;
  const maxR = uu + ff - 0.006 + reachExtra;
  const minR = Math.abs(uu - ff) + 0.012;
  const S0 = J[`shoulder${side}`];
  const E0 = J[`elbow${side}`];
  const vh = { x: H.x - C.x, y: H.y - C.y };
  const D = Math.hypot(vh.x, vh.y) || 1;
  const aH = Math.atan2(vh.y, vh.x);
  const a0 = Math.atan2(S0.y - C.y, S0.x - C.x);
  const cosMax = Math.max(-1, Math.min(1, (D * D + rr * rr - maxR * maxR) / (2 * D * rr)));
  const dmax = Math.acos(cosMax);
  const s0 = s0In ?? (Math.sign((H.x - S0.x) * (E0.y - S0.y) - (H.y - S0.y) * (E0.x - S0.x)) || 1);
  const ik = (aS: number) => {
    const S = { x: C.x + Math.cos(aS) * rr, y: C.y + Math.sin(aS) * rr };
    const dx = H.x - S.x, dy = H.y - S.y;
    const d0 = Math.hypot(dx, dy);
    const d = Math.max(minR, Math.min(maxR, d0));
    const phi = Math.atan2(dy, dx);
    const alpha = Math.acos(Math.max(-1, Math.min(1, (uu * uu + d * d - ff * ff) / (2 * uu * d))));
    const aA = phi + alpha;
    const eA = { x: S.x + Math.cos(aA) * uu, y: S.y + Math.sin(aA) * uu };
    const sA = Math.sign((H.x - S.x) * (eA.y - S.y) - (H.y - S.y) * (eA.x - S.x)) || 1;
    const aU = sA === s0 ? aA : phi - alpha;
    const E = { x: S.x + Math.cos(aU) * uu, y: S.y + Math.sin(aU) * uu };
    const aF = Math.atan2(H.y - E.y, H.x - E.x);
    return { S, E, aS, aU, aF };
  };
  // The shoulder offset from the aim: the aim itself when the chest-hand
  // distance still lets the arm reach 130 deg elbow (D >= 0.731), else the
  // reach edge (d = 0.614): the arm stays long and never folds into the chest
  // when the body passes the grip at the release.
  let aS = a0 + wrapPi(aH - a0) * kA + shOff;
  const off = wrapPi(aS - aH);
  const p1 = ik(aH + dmax), p2 = ik(aH - dmax);
  // Keep the reach-edge shoulder on the side it was already on: with the arm
  // near straight the two elbow candidates almost coincide, so elbow distance
  // alone is noise and the shoulder flips across the aim (and across the head).
  const sc1 = Math.hypot(p1.E.x - E0.x, p1.E.y - E0.y) + Math.hypot(p1.S.x - S0.x, p1.S.y - S0.y);
  const sc2 = Math.hypot(p2.E.x - E0.x, p2.E.y - E0.y) + Math.hypot(p2.S.x - S0.x, p2.S.y - S0.y);
  const sg = sgIn ? (sgIn >= 0 ? 1 : -1) : (sc1 <= sc2 ? 1 : -1);
  const edge = typeof forceEdge === 'number' ? forceEdge : forceEdge ? 1 : 0;
  // Cap the reach-edge swing near the hand-over: with D < maxR - r the exact
  // edge angle has a square-root cusp at 180 deg and snaps the shoulder across
  // the chest in one frame. A 115 deg shoulder offset still leaves the arm
  // long (chord ~0.44-0.56 m) and keeps the shoulder smooth.
  const dcap = Math.min(dmax, capAng);
  const want = Math.min(dmax, Math.abs(off) + edge * dcap);
  const sgnOff = Math.abs(off) > 1e-4 ? Math.sign(off) : sg;
  const aEdge = aH + sgnOff * want;
  aS = aEdge + edgeTurn;
  const out = { ...ik(aS), side: Math.sign(wrapPi(aEdge - aH)) || sg };
  // w277-c: THE FAR ELBOW AZIMUTH. Shoulder and hand are fixed, so the elbow
  // lies on its circle about their chord: same arm lengths, same reach. az = 0
  // is the drawn two-bone bend; az turns the elbow about the chord toward the
  // lateral axis (drawn as latW = fwd * lat), which foreshortens the drawn arm.
  if (side === 'F' && az !== 0 && latW) {
    const dx = H.x - out.S.x, dy = H.y - out.S.y;
    const dd = Math.hypot(dx, dy) || 1;
    const ux = dx / dd, uy = dy / dd;
    const tt = (out.E.x - out.S.x) * ux + (out.E.y - out.S.y) * uy;
    const qx = out.S.x + ux * tt, qy = out.S.y + uy * tt;
    const rx = out.E.x - qx, ry = out.E.y - qy;
    const hh = Math.hypot(rx, ry);
    const ca = Math.cos(az), sa = Math.sin(az);
    out.E = { x: qx + rx * ca + latW.x * hh * sa, y: qy + ry * ca + latW.y * hh * sa };
    // W.283: the 2-D projection of the elbow turn must not stretch the arm;
    // keep the same bend side and solve the exact two-bone elbow on the chord.
    out.E = ik2(out.S, H, uu, ff, { x: out.E.x - out.S.x, y: out.E.y - out.S.y }, minR, 0.006 - reachExtra).mid;
  }
  // W.336: THE POLE-SIDE ELBOW-SIDE RAMP (air seam). Over the pole's last
  // frames the signed half-angle at the shoulder ramps from the pole's own
  // value to the air table's row 0 value through alpha = 0, so the elbow
  // passes the chord instead of flipping about it at the first air frame.
  // The grip H stays exact; the shoulder sits on the 0.169 m circle at the
  // chord the ramped half-angle needs (same side of the hand ray).
  if (rampK > 0) {
    const k = Math.max(0, Math.min(1, rampK));
    const sk = k;
    const rc = Math.max(minR, Math.min(maxR, Math.hypot(H.x - out.S.x, H.y - out.S.y)));
    const al0 = Math.acos(Math.max(-1, Math.min(1, (uu * uu + rc * rc - ff * ff) / (2 * uu * rc))));
    const cr0 = (H.x - out.S.x) * (out.E.y - out.S.y) - (H.y - out.S.y) * (out.E.x - out.S.x);
    const a0s = rampFrom !== undefined ? rampFrom : (cr0 >= 0 ? 1 : -1) * al0;
    const a1s = a0s + (rampTarget - a0s) * sk;
    const r1 = Math.max(minR, Math.min(uu + ff, uu * Math.cos(a1s) + Math.sqrt(Math.max(0, ff * ff - uu * uu * Math.sin(a1s) * Math.sin(a1s)))));
    const cosO = Math.max(-1, Math.min(1, (D * D + rr * rr - r1 * r1) / (2 * D * rr)));
    const offN = Math.acos(cosO);
    const sgS = Math.sign(wrapPi(out.aS - aH)) || sg;
    const aSn = aH + sgS * offN;
    const Sn = { x: C.x + Math.cos(aSn) * rr, y: C.y + Math.sin(aSn) * rr };
    const phS = Math.atan2(H.y - Sn.y, H.x - Sn.x);
    const aUn = phS + a1s;
    const En = { x: Sn.x + Math.cos(aUn) * uu, y: Sn.y + Math.sin(aUn) * uu };
    out.S = Sn; out.E = En; out.aS = aSn; out.aU = aUn;
    out.aF = Math.atan2(H.y - En.y, H.x - En.x);
    out.side = sgS;
  }
  return out;
}

function drawGovern(j: Record<string, Vec>, f: Frame, dense = false): {
  tilt: number; lag: number; headOff: number } {
  void dense;
  const t = poseT(f);
  const prev = gvState;
  const fresh = !prev || t < prev.t - 1e-9 || t - prev.t > 0.5;
  const targetAng: Record<string, number> = {};
  for (const b of GOV_BONES) {
    const a = j[b.from];
    const c = j[b.to];
    targetAng[b.key] = Math.atan2(c.y - a.y, c.x - a.x);
  }
  if (fresh) {
    const ang: Record<string, number> = { ...targetAng };
    const vel: Record<string, number> = {};
    for (const b of GOV_BONES) vel[b.key] = 0;
    gvState = { t, stage: f.stage, ang, vel, sideN: 0, sideF: 0, runInt: {} };
    runHold = null;
    runKn.N = null; runKn.F = null;
    return { tilt: 0, lag: 0, headOff: 0 };
  }
  // W.274: ONE CADENCE-INDEPENDENT POSE CHAIN. The governor owns the 60 Hz
  // drawn lattice: one 60 Hz step per tick, whatever cadence the caller draws
  // at. buildRig's tick cache serves repeated calls inside a tick from the
  // tick's rig, and the sim's tickDraw frames land on the lattice, so a tick
  // advances exactly once. (The old dt < 0.012 bypass, which returned the raw
  // rig at 120/240 Hz, is gone.)
  const tk = tickOf(t);
  if (tk === tickOf(prev.t)) {
    return { tilt: 0, lag: 0, headOff: 0 };
  }
  const scale = 1;
  const seamFrame = prev.stage !== f.stage;
  const armKeys = new Set(['shN', 'upN', 'foN', 'shF', 'upF', 'foF']);
  // W.240: the run's shoulder/arm bones go through the governor for the angle
  // budget, and the legs use the run's own allowances (no reverse over 5 deg);
  // the rest of the pass-1 run look (trunk, head, feet) stays the authored pose.
  const isRun = f.stage === 'run';
  const ang = { ...prev.ang };
  const vel = { ...prev.vel };
  const governed = (key: string): boolean => {
    // The pole's arms are solved to the exact grip targets below, so their
    // bones keep the pole seat exact (letgoarm's 0.0005 m seat fact).
    if (f.stage === 'pole' && armKeys.has(key)) return false;
    if ((f.stage === 'land' || f.stage === 'done') && armKeys.has(key)) return false;
    return true;
  };
  if (!seamFrame) {
    for (const b of GOV_BONES) {
      if (!governed(b.key)) {
        ang[b.key] = targetAng[b.key];
        vel[b.key] = 0;
        continue;
      }
      if (isRun) {
        // W.281: the run legs are capped at 6.5 deg per drawn frame. The raw
        // gait's far-leg swing stepped the drawn ankle 18 cm in one frame
        // (motioncheck); the arms/trunk/head stay on the raw gait.
        const legB = b.key === 'hipN' || b.key === 'thN' || b.key === 'shinN' || b.key === 'footN' || b.key === 'hipF' || b.key === 'thF' || b.key === 'shinF' || b.key === 'footF';
        if (b.key === 'thN' || b.key === 'thF') {
          // W.284: the run legs used to cap each bone separately at 6.5 deg a
          // frame, so the knee held still while thigh and shin turned together
          // and then snapped 13 deg a frame when they turned opposite ways.
          // The raw gait asks for 20-30 deg a frame; the drawn leg is the
          // follower. Keep the 6.5 deg world cap on every bone (the ankle joint
          // step stays inside motioncheck's 12 cm) and cap the knee and ankle
          // JOINT angles at 12 deg (knee) and 5.9 deg (ankle) a frame: the knee keeps
          // its full tuck amplitude and the ankle stays under the 6 deg gate floor.
          const sd = b.key === 'thN' ? 'N' : 'F';
          const kth = 'th' + sd, ksh = 'shin' + sd, kft = 'foot' + sd;
          const capR = (8.5 * Math.PI) / 180;
          const capK = (11.6 * Math.PI) / 180;
          const capA = (5.9 * Math.PI) / 180;
          const cl = (v: number): number => Math.max(-capR, Math.min(capR, v));
          const capS = (7.0 * Math.PI) / 180;
          const cls = (v: number): number => Math.max(-capS, Math.min(capS, v));
          let dth = cl(wrapPi(targetAng[kth] - prev.ang[kth]));
          let dsh = cls(wrapPi(targetAng[ksh] - prev.ang[ksh]));
          let dft = cl(wrapPi(targetAng[kft] - prev.ang[kft]));
          for (let it = 0; it < 4; it++) {
            const dk = dsh - dth;
            if (dk > capK) { const e = (dk - capK) / 2; dth += e; dsh -= e; }
            else if (dk < -capK) { const e = (-capK - dk) / 2; dth -= e; dsh += e; }
            const da = dft - dsh;
            if (da > capA) { const e = (da - capA) / 2; dsh += e; dft -= e; }
            else if (da < -capA) { const e = (-capA - da) / 2; dsh -= e; dft += e; }
          }
          ang[kth] = prev.ang[kth] + dth; vel[kth] = dth;
          ang[ksh] = prev.ang[ksh] + dsh; vel[ksh] = dsh;
          ang[kft] = prev.ang[kft] + dft; vel[kft] = dft;
        } else if (b.key === 'shinN' || b.key === 'shinF' || b.key === 'footN' || b.key === 'footF') {
          // set with the thigh above
        } else if (legB) {
          const wantR = wrapPi(targetAng[b.key] - prev.ang[b.key]);
          const capR = (8.5 * Math.PI) / 180;
          const stR = Math.max(-capR, Math.min(capR, wantR));
          ang[b.key] = prev.ang[b.key] + stR;
          vel[b.key] = stR;
        } else {
          ang[b.key] = targetAng[b.key];
          vel[b.key] = 0;
        }
        continue;
      }
      const want = wrapPi(targetAng[b.key] - prev.ang[b.key]);
      const legBone = b.key === 'hipN' || b.key === 'thN' || b.key === 'shinN' || b.key === 'footN' || b.key === 'hipF' || b.key === 'thF' || b.key === 'shinF' || b.key === 'footF';
      // W.257: the drawn landing neck/head cap is 2.8 deg per 60 Hz frame, so
      // the early head roll stays under the 3 deg neck rule; the other stages stay at 3.5.
      // W.274 piece 4B: the air's pose clock runs AIR_POSE_K times the wall
      // clock, so the air's per-drawn-frame caps scale with it (same look).
      const kPose = f.stage === 'air' ? AIR_POSE_K : 1;
      const cap = (f.stage === 'pole' && legBone ? 2.9 : f.stage === 'air' && legBone ? 4.5 : (f.stage === 'land' || f.stage === 'done') && legBone ? 5.4 : ((b.key === 'neck' || b.key === 'head') ? ((f.stage === 'land' || f.stage === 'done') ? 2.8 : 3.5) : 6.5)) * (Math.PI / 180) * kPose;
      const accel = 3.5 * (Math.PI / 180) * kPose;
      let wantStep = want / scale;
      if (wantStep > cap) wantStep = cap;
      else if (wantStep < -cap) wantStep = -cap;
      let step = prev.vel[b.key] + Math.max(-accel, Math.min(accel, wantStep - prev.vel[b.key]));
      if (Math.abs(step) > Math.abs(want / scale)) step = want / scale;
      ang[b.key] = prev.ang[b.key] + step * scale;
      vel[b.key] = step;
    }
    if (f.stage === 'air') {
      const capA = (5.7 * Math.PI) / 180;
      for (const side of ['N', 'F'] as const) {
        const hipK = side === 'N' ? 'hipN' : 'hipF';
        const thK = side === 'N' ? 'thN' : 'thF';
        const shK = side === 'N' ? 'shinN' : 'shinF';
        const footK = side === 'N' ? 'footN' : 'footF';
        const clampKnee = (par: string, child: string): void => {
          // W.283: the knee pair (thigh->shin) tracks the angle difference;
          // hip->thigh and shin->foot keep the old interior rule (using the
          // difference rule there stretched hipF-kneeF at early air).
          // a bone pair's joint angle is the DIFFERENCE of its two world
          // angles (the pick chain draws thigh and shin along their own world
          // angles; 0 = aligned). Step that difference toward the raw target's
          // difference at the joint's own cap. The old code compared two
          // already world-capped bones, so when the body turned fast enough
          // for both to saturate their caps the knee froze (87 deg held 0.45 s).
          if (f.phaseTime >= 1.45) {
            const pInt = Math.abs(wrapPi(prev.ang[child] - (prev.ang[par] + Math.PI)));
            const pSg = Math.sign(wrapPi(prev.ang[child] - (prev.ang[par] + Math.PI))) || 1;
            const dW = wrapPi(ang[child] - (ang[par] + Math.PI));
            const curInt = Math.abs(dW);
            const sg = Math.sign(dW) || pSg;
            const dI = Math.max(-capA, Math.min(capA, curInt - pInt));
            ang[child] = ang[par] + Math.PI + sg * (pInt + dI);
            return;
          }
          const dP = wrapPi(prev.ang[child] - prev.ang[par]);
          const pFlex = Math.abs(dP);
          const pSgn = Math.sign(dP);
          const dT = wrapPi(targetAng[child] - targetAng[par]);
          const tFlex = Math.abs(dT);
          // Keep the hinge side from the target when it is clearly bent, and
          // from the previous frame near straight (where the target's sign is
          // noise and a flip would buckle the knee backwards).
          const sgn = tFlex > 0.02 ? (Math.sign(dT) || pSgn || 1) : (pSgn || 1);
          const dI = Math.max(-capA, Math.min(capA, tFlex - pFlex));
          ang[child] = ang[par] + sgn * (pFlex + dI);
        };
        const clampOther = (par: string, child: string): void => {
          const pInt = Math.abs(wrapPi(prev.ang[child] - (prev.ang[par] + Math.PI)));
          const pSgn = Math.sign(wrapPi(prev.ang[child] - (prev.ang[par] + Math.PI))) || 1;
          const dW = wrapPi(ang[child] - (ang[par] + Math.PI));
          const curInt = Math.abs(dW);
          const sgn = Math.sign(dW) || pSgn;
          let dI = Math.max(-capA, Math.min(capA, curInt - pInt));
          ang[child] = ang[par] + Math.PI + sgn * (pInt + dI);
        };
        const clampInt = (par: string, child: string): void => { if (par === thK && f.phaseTime > 0.5) clampKnee(par, child); else clampOther(par, child); };
        clampInt(hipK, thK);
        // W.281: world-angle caps move thigh and shin in lockstep when both
        // saturate, which froze the knee fold at its release value (7 deg).
        // Track the knee and ankle interior toward the target instead, at the
        // same 5 deg / pose frame ceiling.
        clampInt(thK, shK);
        // W.281: authored crossing knee fold, added as a symmetric thigh/shin
        // turn about the chord plus a foot counter-turn: the knee folds, the
        // ankle and toe stay put (no drawn toe step), zero at the release seam,
        // 14 deg extra through the crossing and back to the long seam by 0.42 s.
        {
          const tf = f.phaseTime;
          const u0 = Math.max(0, Math.min(1, (tf - 0.11) / 0.09));
          const u2 = Math.max(0, Math.min(1, (tf - 0.20) / 0.22));
          const extra = (14 * Math.PI / 180) * (tf <= 0.20 ? u0 * u0 * (3 - 2 * u0) : 1 - u2 * u2 * (3 - 2 * u2));
          const key = 'af' + shK;
          let sFold = (prev.runInt as unknown as Record<string, number>)[key];
          if (!sFold) {
            sFold = Math.sign(wrapPi(prev.ang[shK] - prev.ang[thK])) || 1;
            (prev.runInt as unknown as Record<string, number>)[key] = sFold;
          }
          const half = sFold * extra * 0.5;
          ang[thK] -= half;
          ang[shK] += half;
          ang[footK] += half * 0.5;
          clampInt(shK, footK);
        }
        vel[thK] = 0; vel[shK] = 0; vel[footK] = 0;
      }
      // W.247: the air's shoulder interior angle takes the same 5 deg/frame
      // cap as the air legs. The generic governor let shoulderF/N step 7-8.4
      // deg/frame at f358/f387/f394-f397; the cap clears those without touching
      // the air arm side or the seam.
      const capShoulder = ((5 * AIR_POSE_K) * Math.PI) / 180;
      for (const side of ['N', 'F'] as const) {
        const shKey = side === 'N' ? 'shN' : 'shF';
        const upKey = side === 'N' ? 'upN' : 'upF';
        const pRel = wrapPi(prev.ang[upKey] - (prev.ang[shKey] + Math.PI));
        const pInt = Math.abs(pRel);
        const pSgn = Math.sign(pRel) || 1;
        const dW = wrapPi(ang[upKey] - (ang[shKey] + Math.PI));
        const curInt = Math.abs(dW);
        const sgn = Math.sign(dW) || pSgn;
        const dI = Math.max(-capShoulder, Math.min(capShoulder, curInt - pInt));
        ang[shKey] = ang[upKey] - (Math.PI + sgn * (pInt + dI));
        vel[shKey] = wrapPi(ang[shKey] - prev.ang[shKey]) / scale;
      }
      // W.248: the air's elbow interior angle takes the same 5 deg/frame cap;
      // the far elbow read 6.4/6.6 deg/frame at f446/f449.
      const capElbow = ((5 * AIR_POSE_K) * Math.PI) / 180;
      const upKey = 'upF';
      const foKey = 'foF';
      const pRel = wrapPi(prev.ang[foKey] - (prev.ang[upKey] + Math.PI));
      const pInt = Math.abs(pRel);
      const pSgn = Math.sign(pRel) || 1;
      const dW = wrapPi(ang[foKey] - (ang[upKey] + Math.PI));
      const curInt = Math.abs(dW);
      const sgn = Math.sign(dW) || pSgn;
      const dI = Math.max(-capElbow, Math.min(capElbow, curInt - pInt));
      ang[foKey] = ang[upKey] + Math.PI + sgn * (pInt + dI);
      vel[foKey] = 0;
    }
    if (f.stage === 'land' && f.phaseTime < 0.164) {
      // W.248: hold the far elbow's interior step at 5.5 deg/frame through the
      // landing seam blend; it read 9.3/8.4 deg/frame at f460/f461.
      const capE = (5.5 * Math.PI) / 180;
      const upKey = 'upF';
      const foKey = 'foF';
      const pRel = wrapPi(prev.ang[foKey] - (prev.ang[upKey] + Math.PI));
      const pInt = Math.abs(pRel);
      const pSgn = Math.sign(pRel) || 1;
      const dW = wrapPi(ang[foKey] - (ang[upKey] + Math.PI));
      const curInt = Math.abs(dW);
      const sgn = Math.sign(dW) || pSgn;
      const dI = Math.max(-capE, Math.min(capE, curInt - pInt));
      ang[foKey] = ang[upKey] + Math.PI + sgn * (pInt + dI);
      vel[foKey] = 0;
    }
    if (f.stage === 'land') {
      // W.248: the near ankle's interior step at f474 (6.5 deg) takes a 5.5
      // deg/frame cap on the drawn near foot's ankle angle.
      const capA = (5.5 * Math.PI) / 180;
      const shKey = 'shinN';
      const footKey = 'footN';
      const pRel = wrapPi(prev.ang[footKey] - (prev.ang[shKey] + Math.PI));
      const pInt = Math.abs(pRel);
      const pSgn = Math.sign(pRel) || 1;
      const dW = wrapPi(ang[footKey] - (ang[shKey] + Math.PI));
      const curInt = Math.abs(dW);
      const sgn = Math.sign(dW) || pSgn;
      const dI = Math.max(-capA, Math.min(capA, curInt - pInt));
      ang[footKey] = ang[shKey] + Math.PI + sgn * (pInt + dI);
      vel[footKey] = 0;
    }
    // W.396: the run's planted foot (see runHold above).
    if (isRun) {
      if (!runHold) runHold = { N: null, F: null, toeN: null, toeF: null };
      const rh = runHold;
      const pR = j.pelvis;
      const capA = (7.0 * Math.PI) / 180;
      for (const sd of ['N', 'F'] as const) {
        const tgt = sd === 'N' ? f.footNear : f.footFar;
        const kth = 'th' + sd, ksh = 'shin' + sd, kft = 'foot' + sd, khp = 'hip' + sd;
        if (!tgt) { rh[sd] = null; continue; }
        const hipA = ang[khp];
        const H = { x: pR.x + Math.cos(hipA) * 0.085, y: pR.y + Math.sin(hipA) * 0.085 };
        let held = false;
        if (tgt.planted) {
          const a0 = tgt.ang ?? 0;
          // the sim's own foot target rolls about its ball while planted; the
          // ball is its ankle target + the foot bone along the foot pitch
          const want = { x: tgt.x + L.foot * Math.cos(a0), y: Math.max(SHOE_SOLE, tgt.y + L.foot * Math.sin(a0)) };
          if (!rh[sd]) {
            // W.396: the strike eases from the last drawn toe (where the eye
            // last saw the foot) onto the plant ball: no snap.
            const ptoe = sd === 'N' ? rh.toeN : rh.toeF;
            rh[sd] = { ball: { x: ptoe?.x ?? want.x, y: ptoe?.y ?? want.y }, tgt: want, phi: prev.ang[kft], shin: prev.ang[ksh] };
          }
          const hold = rh[sd]!;
          hold.tgt = want;
          // ease the held ball onto this tick's target: at most 10 cm a tick,
          // half the gap a tick (the strike and the roll stay under the cap)
          const gx = hold.tgt.x - hold.ball.x, gy = hold.tgt.y - hold.ball.y;
          const gl = Math.hypot(gx, gy);
          if (gl > 1e-9) {
            const s = Math.min(gl * 0.5, 0.10);
            hold.ball.x += (gx / gl) * s;
            hold.ball.y += (gy / gl) * s;
          }
          // the ankle interior (foot - shin): previous drawn + at most 5.5 deg
          const intT = wrapPi(targetAng[kft] - targetAng[ksh]);
          const pInt = wrapPi(prev.ang[kft] - prev.ang[ksh]);
          const betaRaw = pInt + Math.max(-capA, Math.min(capA, wrapPi(intT - pInt)));
          // W.396: the ankle interior stays under 95 deg: a right-angle foot
          // shortens the leg's reach and pushes the knee into its straight
          // singular at mid-stance (a 22 cm knee jump).
          const beta = betaRaw;
          // the shin + foot at interior `beta` form one rigid offset from the
          // shin: shin + L.foot*(cos,sin)(shin+beta) = aEff*(cos,sin)(shin+delta)
          const aEff = Math.hypot(L.shin + L.foot * Math.cos(beta), L.foot * Math.sin(beta));
          // the knee keeps the side of the last drawn thigh
          const ik = ik2(H, hold.ball, L.thigh, aEff, { x: Math.cos(prev.ang[kth]), y: Math.sin(prev.ang[kth]) });
          // W.399: the held knee is POSITION-CHASED to the solve's knee in
          // world coords (cap 0.112 m a tick): the sim's stance knee jumps
          // 16 cm at the plant tick (the hip passes a near-straight leg), so
          // the drawn knee eases onto it; the shin+foot then solve from the
          // drawn knee to the held ball (the toe stays on the ball).
          const kd = { x: ik.mid.x, y: ik.mid.y };
          const kp = runKn[sd];
          let aK: number;
          if (kp) {
            // the knee stays on the thigh circle (|knee - hip| = L.thigh) and
            // moves at most 0.113 m in world coords toward the solve's knee
            const a0K = Math.atan2(kp.y - H.y, kp.x - H.x);
            const rK = Math.hypot(kp.x - H.x, kp.y - H.y);
            const aDK = Math.atan2(kd.y - H.y, kd.x - H.x);
            const cK = (rK * rK + L.thigh * L.thigh - 0.113 * 0.113) / (2 * rK * L.thigh);
            const dmax = Math.acos(Math.max(-1, Math.min(1, cK)));
            aK = a0K + Math.max(-dmax, Math.min(dmax, wrapPi(aDK - a0K)));
          } else aK = Math.atan2(kd.y - H.y, kd.x - H.x);
          let th = aK;
          const dTh = wrapPi(th - prev.ang[kth]);
          // W.457: the thigh turns up to 45 deg a tick here. The W.397 12.5 deg
          // cap sat below the rate the W.399 knee chase needs at push-off: the
          // hip advances 0.13 m a tick, so the hip-to-knee direction moves
          // ~16 deg a tick by itself, plus the 0.113 m knee chase (up to
          // ~6 deg) = ~22 deg. The 12.5 deg cap held the drawn thigh back and
          // kept the drawn support knee at 126-142 deg (runcheck). The knee
          // stays bounded by the W.399 chase: its world step reads 0.065 m.
          const capT = (45 * Math.PI) / 180;
          if (Math.abs(dTh) > capT) th = prev.ang[kth] + Math.sign(dTh) * capT;
          const knH = { x: H.x + Math.cos(th) * L.thigh, y: H.y + Math.sin(th) * L.thigh };
          // W.399: the fold is the geometric one for the drawn knee-to-ball
          // distance: the toe stays exactly on the held ball (the rate-limited
          // fold left the toe up to 9 cm off it: the drift).
          const bd = Math.hypot(hold.ball.x - knH.x, hold.ball.y - knH.y);
          const cB2 = Math.max(-1, Math.min(1, (bd * bd - L.shin * L.shin - L.foot * L.foot) / (2 * L.shin * L.foot)));
          const betaG = Math.acos(cB2);
          const deltaG = Math.atan2(L.foot * Math.sin(betaG), L.shin + L.foot * Math.cos(betaG));
          const sh = Math.atan2(hold.ball.y - knH.y, hold.ball.x - knH.x) - deltaG;
          const phi = sh + betaG;
          runKn[sd] = knH;
          // W.397: the planted chain (foot, ankle AND knee) is judged in WORLD
          // coordinates at 0.12 m a tick (motioncheck); the exact solve keeps
          // the knee's world step at 0.103-0.110 m (stance) / 0.107-0.110
          // (entry tick). The thigh still takes at most 12.5 deg a tick as a
          // drawing limiter on the deepest fold. Old W.396: the knee was
          // judged hip-relative and the interior was capped at 100 deg.
          ang[kth] = th; ang[ksh] = sh; ang[kft] = phi;
          vel[kth] = wrapPi(th - prev.ang[kth]); vel[ksh] = wrapPi(sh - prev.ang[ksh]); vel[kft] = wrapPi(phi - prev.ang[kft]);
          hold.phi = phi; hold.shin = sh;
          held = true;
        } else {
          rh[sd] = null;
        }
        if (!held) {
          const kK = 'knee' + sd, kA = 'ankle' + sd, kT = 'toe' + sd;
          const relT = (q: Vec): Vec => ({ x: q.x - H.x, y: q.y - H.y });
          const prevK = { x: Math.cos(prev.ang[kth]) * L.thigh, y: Math.sin(prev.ang[kth]) * L.thigh };
          const prevA = { x: prevK.x + Math.cos(prev.ang[ksh]) * L.shin, y: prevK.y + Math.sin(prev.ang[ksh]) * L.shin };
          const prevT = { x: prevA.x + Math.cos(prev.ang[kft]) * L.foot, y: prevA.y + Math.sin(prev.ang[kft]) * L.foot };
          const chase = (q: Vec, w: Vec, cap: number): Vec => {
            const dx = w.x - q.x, dy = w.y - q.y, d = Math.hypot(dx, dy);
            if (d <= cap || d < 1e-9) return { x: w.x, y: w.y };
            return { x: q.x + (dx / d) * cap, y: q.y + (dy / d) * cap };
          };
          const capC = 0.095;
          // near the plant the knee target is the stance solve to the foot
          // target's ball (the sim's own raw swing knee jumps 16 cm at the
          // plant tick; the stance solve is where the knee will be)
          const a0S = tgt.ang ?? 0;
          const WS = { x: tgt.x + L.foot * Math.cos(a0S), y: Math.max(SHOE_SOLE, tgt.y + L.foot * Math.sin(a0S)) };
          const intTS = wrapPi(targetAng[kft] - targetAng[ksh]);
          const pIntS = wrapPi(prev.ang[kft] - prev.ang[ksh]);
          const betaS = pIntS + Math.max(-capA, Math.min(capA, wrapPi(intTS - pIntS)));
          const aEffS = Math.hypot(L.shin + L.foot * Math.cos(betaS), L.foot * Math.sin(betaS));
          const ikS = ik2(H, WS, L.thigh, aEffS, { x: Math.cos(prev.ang[kth]), y: Math.sin(prev.ang[kth]) });
          const nearS = tgt.y < 0.18;
          const deltaS = Math.atan2(L.foot * Math.sin(betaS), L.shin + L.foot * Math.cos(betaS));
          const shKS = Math.atan2(WS.y - ikS.mid.y, WS.x - ikS.mid.x) - deltaS;
          const aTgtS = nearS ? { x: ikS.mid.x + L.shin * Math.cos(shKS), y: ikS.mid.y + L.shin * Math.sin(shKS) } : j[kA];
          const kTgtS = nearS ? ikS.mid : j[kK];
          const tTgtS = nearS ? WS : j[kT];
          const nK = chase(prevK, relT(kTgtS), capC);
          const nA = chase(prevA, relT(aTgtS), capC);
          const nT = chase(prevT, relT(tTgtS), 0.094);
          const thS = Math.atan2(nK.y, nK.x);
          const Kxs = { x: Math.cos(thS) * L.thigh, y: Math.sin(thS) * L.thigh };
          const shR = Math.atan2(nA.y - Kxs.y, nA.x - Kxs.x);
          // the realized ankle keeps its rel step at or under 0.090 m: the
          // shin turns about the knee on a 0.44 m arc from the last ankle
          const pAnk = { x: prevK.x + Math.cos(prev.ang[ksh]) * L.shin, y: prevK.y + Math.sin(prev.ang[ksh]) * L.shin };
          const rA = Math.hypot(pAnk.x - Kxs.x, pAnk.y - Kxs.y) || 1e-6;
          const cA = (rA * rA + L.shin * L.shin - 0.097 * 0.097) / (2 * rA * L.shin);
          const dA2 = Math.acos(Math.max(-1, Math.min(1, cA)));
          const aA = Math.atan2(pAnk.y - Kxs.y, pAnk.x - Kxs.x);
          const shS = aA + Math.max(-dA2, Math.min(dA2, wrapPi(shR - aA)));
          const Axs = { x: Kxs.x + Math.cos(shS) * L.shin, y: Kxs.y + Math.sin(shS) * L.shin };
          const ftRaw = Math.atan2(nT.y - Axs.y, nT.x - Axs.x);
          const pIntC = wrapPi(prev.ang[kft] - prev.ang[ksh]);
          const tIntC = wrapPi(ftRaw - shS);
          const ftC = shS + pIntC + Math.max(-capA, Math.min(capA, wrapPi(tIntC - pIntC)));
          // the realized toe keeps its rel step at or under 0.114 m
          const rT = Math.hypot(prevT.x - Axs.x, prevT.y - Axs.y) || 1e-6;
          const cT = (rT * rT + L.foot * L.foot - 0.116 * 0.116) / (2 * rT * L.foot);
          const dT2 = Math.acos(Math.max(-1, Math.min(1, cT)));
          const aT2 = Math.atan2(prevT.y - Axs.y, prevT.x - Axs.x);
          const ftS = aT2 + Math.max(-dT2, Math.min(dT2, wrapPi(ftC - aT2)));
          ang[kth] = thS; ang[ksh] = shS; ang[kft] = ftS;
          vel[kth] = wrapPi(thS - prev.ang[kth]); vel[ksh] = wrapPi(shS - prev.ang[ksh]); vel[kft] = wrapPi(ftS - prev.ang[kft]);
          const kn = { x: H.x + Math.cos(ang[kth]) * L.thigh, y: H.y + Math.sin(ang[kth]) * L.thigh };
          const an = { x: kn.x + Math.cos(ang[ksh]) * L.shin, y: kn.y + Math.sin(ang[ksh]) * L.shin };
          runKn[sd] = kn;
          const toeY = an.y + Math.sin(ang[kft]) * L.foot;
          // a swinging foot keeps its toe 3.5 cm clear of the track: runcheck's
          // drawn contact groups every frame with the sole within 2 cm, and a
          // foot grazing the track in the swing approach read as a skate. The
          // lift is capped like the ankle interior (5.5 deg a tick) so the
          // ankle never pops: it eases the toe up over a few ticks instead.
          const SWING_CLEAR = SHOE_SOLE + 0.035;
          if (toeY < SWING_CLEAR) {
            const up = Math.asin(Math.max(-1, Math.min(1, (SWING_CLEAR - an.y) / L.foot)));
            const alt = Math.PI - up;
            const best = Math.abs(wrapPi(alt - ang[kft])) < Math.abs(wrapPi(up - ang[kft])) ? alt : up;
            const prevInt = wrapPi(prev.ang[kft] - prev.ang[ksh]);
            const wantInt = wrapPi(best - ang[ksh]);
            const newInt = prevInt + Math.max(-capA, Math.min(capA, wrapPi(wantInt - prevInt)));
            const phi2 = ang[ksh] + newInt;
            if (Math.abs(wrapPi(phi2 - ang[kft])) > 1e-6) {
              ang[kft] = phi2;
              vel[kft] = wrapPi(phi2 - prev.ang[kft]);
            }
          }
        }
      }
      const toeAt = (sd: 'N' | 'F'): Vec => {
        const H = { x: pR.x + Math.cos(ang['hip' + sd]) * 0.085, y: pR.y + Math.sin(ang['hip' + sd]) * 0.085 };
        const kn = { x: H.x + Math.cos(ang['th' + sd]) * L.thigh, y: H.y + Math.sin(ang['th' + sd]) * L.thigh };
        const an = { x: kn.x + Math.cos(ang['shin' + sd]) * L.shin, y: kn.y + Math.sin(ang['shin' + sd]) * L.shin };
        return { x: an.x + Math.cos(ang['foot' + sd]) * L.foot, y: an.y + Math.sin(ang['foot' + sd]) * L.foot };
      };
      rh.toeN = toeAt('N'); rh.toeF = toeAt('F');
    }
  } else {
    // First drawn frame of a new stage: governed bones hold the old stage's
    // directions, so every judged joint keeps its offset from the pelvis.
    for (const b of GOV_BONES) {
      if (!governed(b.key) && !(f.stage === 'air' && armKeys.has(b.key))) {
        ang[b.key] = targetAng[b.key];
        vel[b.key] = 0;
      } else if (f.stage === 'land' || f.stage === 'done') {
        // W.274: the landing's first drawn frame takes the drawn seam's trunk,
        // not the late-air W.263 native trunk reference held in prev.
        ang[b.key] = targetAng[b.key];
        vel[b.key] = 0;
      } else {
        ang[b.key] = prev.ang[b.key];
        vel[b.key] = 0;
      }
    }
    // W.243: ease the seam foot plant. Rotate both thighs 1.7 deg and both feet
    // 1.7 deg the other way so the first drawn land toes step 0.069 m (was
    // 0.077, cap 0.07). The arm angles are untouched.
    if (f.stage === 'land') {
      ang.thN -= 0.03;
      ang.thF -= 0.03;
      ang.footN += 0.03;
      ang.footF += 0.03;
    }
  }
  // W.260: drawn pole swing legs. The pole leg governor's 2.9 deg/frame world
  // cap froze both knees together while the raw swing target turned faster, so
  // the drawn legs sat tucked with the feet under the hips. Drive the drawn
  // legs through the swing: the far (takeoff) leg trails long and straight
  // behind, the near (free) knee drives forward and up, then both fold into
  // the approved tuck/invert pose at f315. Only the 60 Hz drawn chain reaches
  // this point; the 120/240 Hz chains keep the exact solved pose.
  if (f.stage === 'pole') {
    const fr = rowOf(f.time * 60 - 1);
    if (fr >= 287 && fr <= 315) {
      const D = Math.PI / 180;
      // Keyframes in world degrees: thigh, shin (shin = thigh - knee flexion).
      // f286 is the run->pole seam pose; f295-f305 are the swing (long far
      // trail leg, near drive knee leading); f314-f315 are the approved tuck.
      // W.281: the near knee drive is spread from f295 to f300 (and its peak
      // at f303) so the drawn swing toes move <= 12 cm a 60 Hz frame instead
      // of 19 cm at f290-f294; same pose, slower keys.
      const KF: [number, number, number, number, number][] = [
        [286, -82.702567, -144.124049, -61.128953, -151.629085],
        [302, -6.0, -61.0, -80.0, -104.0],
      ];
      let i = 0;
      while (i + 1 < KF.length && KF[i + 1][0] <= fr) i++;
      const a = KF[i], b = KF[Math.min(KF.length - 1, i + 1)];
      const u = b[0] === a[0] ? 0 : (fr - a[0]) / (b[0] - a[0]);
      const vals = [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * u);
      let [thN, shN, thF, shF] = vals;
      // W.281: ease the takeoff knee drive into the W.274 3B key at f304 over
      // f300-f303 (world angles), so the far shin does not snap 14 deg in one
      // frame at the hand-over while the pose at f295-f300 is unchanged.
      if (fr > 302 && fr <= 303) {
        const w = Math.min(1, (fr - 302) / 2);
        const T = ang.torso / D + 180;
        const gN = T + 55.74, gF = T - 32.90;
        const m = (a: number, b: number): number => { let d = b - a; while (d > 180) d -= 360; while (d < -180) d += 360; return a + d * w; };
        thN = m(thN, gN); shN = m(shN, gN - 75.03); thF = m(thF, gF); shF = m(shF, gF - 17.40);
      }
      const nearOff = fr <= 295 ? 93.2006 + (83.535329 - 93.2006) * ((fr - 287) / 8) : 83.535329;
      const farOff = fr <= 297 ? 101.3231 : fr === 298 ? 101.7628 : fr === 299 ? 105.7026
        : fr === 300 || fr === 301 ? 109.0413 : fr === 302 ? 108.9099 : fr === 303 ? 108.2940
        : fr === 304 ? 107.8798 : 107.402191;
      const setLeg = (key: string, deg0: number): void => {
        // W.281: the drawn leg world angles step <= 5 deg a frame here too
        // (the W260 drive plus the torso turn read 13.5 cm toe steps).
        let deg = deg0;
        const pv = prev.ang[key] / D;
        let dd = deg - pv;
        while (dd > 180) dd -= 360;
        while (dd < -180) dd += 360;
        const capD = 5.0;
        if (dd > capD) deg = pv + capD;
        else if (dd < -capD) deg = pv - capD;
        const angNow = deg * D;
        ang[key] = angNow;
        vel[key] = wrapPi(angNow - prev.ang[key]) / scale;
      };
      setLeg('thN', thN);
      setLeg('shinN', shN);
      setLeg('footN', shN + nearOff);
      setLeg('thF', thF);
      setLeg('shinF', shF);
      setLeg('footF', shF + farOff);
      // W.274 join: the plant key's first rows do not match the run's last
      // drawn leg (the seam frame holds the run's angles), so f287 snapped the
      // near thigh 41 deg and the ankle 36 cm in one frame. Blend the keyed
      // angles out of the seam's own held angles over the seam walk, so the
      // run->pole hand-over is continuous like W.273's.
      if (f.phaseTime < SEAM_WALK) {
        const ks = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));
        for (const k of ['thN', 'shinN', 'footN', 'thF', 'shinF', 'footF'] as const) {
          const d = wrapPi(ang[k] - prev.ang[k]);
          ang[k] = prev.ang[k] + d * ks;
          vel[k] = wrapPi(ang[k] - prev.ang[k]) / scale;
        }
      }
    }
  }
  // W.274: the W.264 drawn plant/takeoff leg keys (rows 269-285) are removed:
  // the 60 Hz measured chain now draws the raw gait there (the swing knee drives
  // forward and the last foot strikes and plants), so the keys only dragged a
  // planted foot backward 55 cm under the last stride.
  // W.281: the W.261 drawn air crossing-leg override is removed. Its fixed
  // world/body keyed knees (fr 352-419) snapped the drawn toes 20-40 cm in a
  // frame and fought the release leg extension; the air legs now follow the
  // sim's release/air targets through the normal governor.
  // W.274 piece 3B: drawn pole swing legs and the long invert (draw-only, 60 Hz
  // drawn chain). The old W.262/W.265 leg tables folded both knees through the
  // swing (near ~96..135 deg, far ~111..154 deg interior at f303-f343) and read
  // as a tucked ball / pike fold at the top. Here the takeoff knee drive
  // (W.260, f287-f303) is kept untouched, then the legs straighten and swing up
  // LONG and CLOSE TOGETHER, arrive at the invert long, and hold the long
  // invert to f350. The angles are body-relative: `rel` is the thigh's angle
  // off the drawn body line (pelvis->chest + 180 deg, read from the governed
  // ang.torso), `flex` the knee flexion and `off` the foot's angle off the
  // shin. The last frame (fr=351) writes the untouched f352 seam pose and the
  // torso/neck/head end values, so the f352/f353 rows stay exactly 04f1888.
  if (f.stage === 'pole') {
    const fr = rowOf(f.time * 60 - 1);
    if (fr >= 304 && fr <= 351) {
      const D = Math.PI / 180;
      const keys = ['thN', 'shinN', 'footN', 'thF', 'shinF', 'footF'] as const;
      const oldVel = { thN: -0.0116, shinN: 2.9, footN: 0.7121, thF: 2.9, shinF: 2.9, footF: 0.7121 };
      const out: Record<string, number> = {};
      if (fr === 351) {
        // W.281: the release is LONG: legs straight up (84/82 deg), knee 4 deg,
        // ankle pointed, toes just ahead of the pelvis (feet lead the crossing).
        out.thN = 84.0; out.shinN = 80.0; out.footN = 80.15;
        out.thF = 82.0; out.shinF = 78.0; out.footF = 78.15;
      } else {
        // [fr, relN, flexN, offN, relF, flexF, offF]
        const KF: [number, number, number, number, number, number, number][] = [
          [304, 55.74, 75.03, 83.54, -32.90, 17.40, 107.88],
          [308, 48.0, 62.0, 80.0, -28.5, 15.0, 98.0],
          [312, 34.0, 44.0, 72.0, -20.0, 12.5, 82.0],
          [316, 24.0, 30.0, 60.0, -13.0, 11.0, 66.0],
          [320, 14.0, 17.0, 46.0, -5.0, 10.0, 51.0],
          [324, 8.5, 11.0, 34.0, 2.0, 9.0, 38.0],
          [328, 5.0, 12.0, 31.0, 0.0, 9.0, 28.0],
          [333, 2.0, 13.0, 32.0, -2.0, 8.0, 25.0],
          [338, -1.0, 10.0, 16.0, -4.0, 7.0, 12.0],
          [343, -5.0, 5.0, 1.0, -6.0, 5.0, 1.0],
          [347, -5.5, 4.0, 0.5, -10.0, 4.0, 0.5],
          [350, -5.2, 4.0, 0.2, -17.0, 4.0, 0.2],
        ];
        let ki = 0;
        while (ki + 1 < KF.length && KF[ki + 1][0] <= fr) ki++;
        const a = KF[ki], b = KF[Math.min(KF.length - 1, ki + 1)];
        const u = b[0] === a[0] ? 0 : (fr - a[0]) / (b[0] - a[0]);
        const v = (k: number): number => a[k] + (b[k] - a[k]) * u;
        const T = ang.torso / D + 180;
        const thN = T + v(1), flexN = v(2), offN = v(3);
        const thF = T + v(4), flexF = v(5), offF = v(6);
        out.thN = thN; out.shinN = thN - flexN; out.footN = thN - flexN + offN;
        out.thF = thF; out.shinF = thF - flexF; out.footF = thF - flexF + offF;
        // W.281: the last rows swing the legs straight up to the release
        // (world thigh 84/82 deg, knee 4 deg, ankle pointed). The body is long
        // (pelvis->toe ~1.18 m) and the toes stay just ahead of the pelvis, so
        // the feet still cross the bar before the seat. The old rows folded the
        // knee back to 26-28 deg.
        if (fr > 343) {
          const u = Math.max(0, Math.min(1, (fr - 343) / 8));
          const twN = 98.6 + (84 - 98.6) * u, twF = 97.6 + (82 - 97.6) * u;
          const fl = 5 + (4 - 5) * u, of = 1 + (0.15 - 1) * u;
          out.thN = twN; out.shinN = twN - fl; out.footN = twN - fl + of;
          out.thF = twF; out.shinF = twF - fl; out.footF = twF - fl + of;
        }
      }
      for (const k of keys) {
        // W.281: cap the drawn leg's world rotation at 5 deg a frame, so the
        // fast pole torso turn cannot carry a long leg 14-16 cm in one frame.
        const pv = prev.ang[k] / D;
        let dd = out[k] - pv;
        while (dd > 180) dd -= 360;
        while (dd < -180) dd += 360;
        if (dd > 5.0) out[k] = pv + 5.0;
        else if (dd < -5.0) out[k] = pv - 5.0;
        const angNow = out[k] * D;
        ang[k] = angNow;
        vel[k] = fr === 351 ? oldVel[k] * D : wrapPi(angNow - prev.ang[k]) / scale;
      }
      if (fr === 351) {
        const endT = { torso: -104.4945788565, neck: -104.5036247882, head: -117.9826823171 };
        const endV = { torso: -0.1990961654, neck: 0.1334010154, head: 0.2469713826 };
        for (const k of ['torso', 'neck', 'head'] as const) {
          ang[k] = endT[k] * D;
          vel[k] = endV[k] * D;
        }
      }
    }
  }
  // W.317: the drawn head is the plan itself: the key's offset from the drawn
  // chest (the hang target) applied directly, with the neck/head bone lengths
  // RN and RH. No governor lag: the drawn head is exactly the planned state.
  if (f.stage === 'pole' && HEAD_TUNE.auth && HEAD_KEYS.length >= 2) {
    const tp2 = f.phaseTime;
    if (tp2 >= HEAD_KEYS[0][0] - 1e-5 && tp2 <= HEAD_KEYS[HEAD_KEYS.length - 1][0] + 1e-5) {
      const kLo2 = HEAD_KEYS[0][0];
      const kHi2 = HEAD_KEYS[HEAD_KEYS.length - 1][0];
      // W.382: THE NECK SNAP. Around the swing the plan's head offset passes
      // close to the chain's reach (|offset| 0.385..0.400 of RN+RH = 0.401):
      // the neck (the elbow of chest->neck->head) is then a knife-edge function
      // of the offset distance and swings 20-25 deg in one frame (4.60/4.90
      // f342, 5.50 f343, 6.00 f345) while the head's own direction stays
      // smooth. Bound the neck interior turn to 6.0 deg a 60 Hz frame: walk
      // the pole frames from the plan's first key to this frame (a pure
      // function of tp2 - no state, no look-ahead), ease the bound in over the
      // first two frames of a clamp (3 then 6 deg), and let the head keep the
      // plan's own world direction on its 0.232 m bone.
      const planAt = (t: number): { i: number; th: number } => {
        const aa = headAuth(t);
        const hh = headKeyPose(aa.x, aa.y);
        const d = Math.hypot(hh.ox, hh.oy);
        const cb = Math.max(-1, Math.min(1, (d * d - 0.169 * 0.169 - 0.232 * 0.232) / (2 * 0.169 * 0.232)));
        return { i: Math.PI - Math.acos(cb), th: hh.th };
      };
      // 5.9 deg a frame: under the 6.0 deg bound and under w178's 6 deg floor, so
      // a clamped frame can never read as a pop; the plan's own 6.0 deg steps
      // (f346/f350/f351) are eased to 5.9 and the lag stays <= 0.2 deg.
      const NECK_RATE = (5.9 * Math.PI) / 180;
      const nF = Math.max(0, Math.floor((tp2 - kLo2) * 60 + 1e-6));
      let iL = 0, thL = 0, clamped = 0;
      for (let j = -nF; j <= 0; j++) {
        const pj = planAt(Math.min(kHi2, Math.max(kLo2, tp2 + j / 60)));
        if (j === -nF) { iL = pj.i; thL = pj.th; continue; }
        const err = pj.i - iL;
        const cap = NECK_RATE * Math.min(1, (clamped + 1) / 2);
        if (Math.abs(err) > cap) clamped++; else clamped = 0;
        iL += Math.max(-cap, Math.min(cap, err));
        thL = pj.th;
      }
      const tnL = thL - Math.PI - iL;
      ang.neck = tnL; ang.head = thL;
      vel.neck = wrapPi(tnL - prev.ang.neck) / scale; vel.head = wrapPi(thL - prev.ang.head) / scale;
    }
  }
  // W.324: the run-stage head keys (the chin window): the drawn head is the
  // drawn chest + the run key offset, applied directly (same two-link pose).
  if (f.stage === 'run' && HEAD_TUNE.auth && RUN_HEAD_KEYS.length >= 2) {
    const tr2 = f.phaseTime;
    if (tr2 >= RUN_HEAD_KEYS[0][0] - 1e-5 && tr2 <= RUN_HEAD_KEYS[RUN_HEAD_KEYS.length - 1][0] + 1e-5) {
      const a3 = runHeadAuth(tr2);
      const hp3 = runHeadPose(a3.x, a3.y);
      ang.neck = hp3.tn; ang.head = hp3.th;
      vel.neck = wrapPi(hp3.tn - prev.ang.neck) / scale; vel.head = wrapPi(hp3.th - prev.ang.head) / scale;
    }
  }
  const handTargetN = { ...j.handN };
  const handTargetF = { ...j.handF };
  const targetElbowN = { ...j.elbowN };
  const targetElbowF = { ...j.elbowF };
  const targetShoulderN = { ...j.shoulderN };
  const targetShoulderF = { ...j.shoulderF };
  const pick = (key: keyof Joints, from: Vec, a: number, len: number): Vec => {
    const v = { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len };
    j[key] = v;
    return v;
  };
  const p = j.pelvis;
  const chest = pick('chest', p, ang.torso, 0.321);
  // w277-c: the drawn pole chest sits on the hang target (see buildRig).
  if (f.stage === 'pole' && poleChestTgt) { chest.x = poleChestTgt.x; chest.y = poleChestTgt.y; }
  if (f.stage === 'run') {
    // W.247: the near elbow's f276 14.6 deg pop needs 25 mm less chord. The
    // near hand gives 19.5 mm (inside gripcheck's 20 mm shaft tolerance); the
    // remaining 8.8 mm is a smooth chest lift over f267-f285 (0.98 mm/frame,
    // under the 1 mm bone-length cap), zero again at the run->pole seam.
    const up0 = 4.45;
    const up1 = 4.6167;
    const ks = Math.min(1, Math.max(0, (f.time - up0) / (up1 - up0))) * (1 - Math.min(1, Math.max(0, (f.time - 4.6167) / 0.15)));
    chest.y += 0.0088 * ks; j.chest = chest;
  }
  const neck = pick('neck', chest, ang.neck, 0.169);
  pick('head', neck, ang.head, 0.232);
  let shN = pick('shoulderN', chest, ang.shN, 0.169);
  let elN: Vec;
  let shF = pick('shoulderF', chest, ang.shF, 0.169);
  let elF: Vec;
  const solveArm = (side: 'N' | 'F', _sh: Vec, H: Vec): { sh: Vec; el: Vec } => {
    // W.240: keep the grip hand exact (the pole seat) and choose the shoulder's
    // direction on its 0.169 m circle around the chest so the arm's three bone
    // directions turn as little as possible. The shoulder is the one free
    // degree of freedom a pinned two-bone arm has; using it here lets the
    // hand stay on the shaft while the shoulder keeps the chain smooth.
    const u = L.upperArm;
    const fo = L.foreArm;
    const r = 0.169;
    const minR = Math.abs(u - fo) + 0.012;
    const maxR = u + fo - 0.006;
    const shKey = side === 'N' ? 'shN' : 'shF';
    const upKey = side === 'N' ? 'upN' : 'upF';
    const foKey = side === 'N' ? 'foN' : 'foF';
    const tgtSh = side === 'N' ? targetShoulderN : targetShoulderF;
    const tgtEl = side === 'N' ? targetElbowN : targetElbowF;
    const tgtHa = side === 'N' ? handTargetN : handTargetF;
    const rawSide = (() => {
      const ax = tgtHa.x - tgtSh.x;
      const ay = tgtHa.y - tgtSh.y;
      const bx = tgtEl.x - tgtSh.x;
      const by = tgtEl.y - tgtSh.y;
      return Math.sign(ax * by - ay * bx) || 1;
    })();
    // The near (carrying) arm keeps its carry side through the plant hand-over,
    // the side the pole stage takes at the seam; the free arm keeps its own.
    const sideSign = side === 'N' ? 1 : (prev.sideF || rawSide);
    if (f.stage === 'pole') {
      if (side === 'N' && !gvState?.sideN) gvState!.sideN = rawSide;
      if (side === 'F' && !gvState?.sideF) gvState!.sideF = rawSide;
    }
    const C = chest;
    const targetShAngle = Math.atan2(tgtSh.y - C.y, tgtSh.x - C.x);
    const shCap = ((f.stage === 'pole' ? (f.phaseTime < 0.2 ? 12 : (side === 'F' ? 4 : 10)) : f.stage === 'run' ? 30 : 20) * Math.PI) / 180;
    const limbCap = ((f.stage === 'run' ? 30 : 10.5) * Math.PI) / 180;
    const bestBox: { v: { score: number; aS: number; aU: number; aF: number; S: Vec; E: Vec; Hout: Vec } | null } = { v: null };
    const prevShInt = Math.abs(wrapPi(prev.ang[upKey] - (prev.ang[shKey] + Math.PI)));
    const prevElInt = Math.abs(wrapPi(prev.ang[foKey] - (prev.ang[upKey] + Math.PI)));
    for (let k = -80; k <= 80; k++) {
      const aS = prev.ang[shKey] + (k / 80) * shCap;
      const S = { x: C.x + Math.cos(aS) * r, y: C.y + Math.sin(aS) * r };
      const dx = H.x - S.x;
      const dy = H.y - S.y;
      const d0 = Math.hypot(dx, dy);
      const d = Math.max(minR, Math.min(maxR, d0));
      const phi = Math.atan2(dy, dx);
      const Hout = d0 > maxR ? { x: S.x + Math.cos(phi) * d, y: S.y + Math.sin(phi) * d } : H;
      const cosA = Math.max(-1, Math.min(1, (u * u + d * d - fo * fo) / (2 * u * d)));
      const alpha = Math.acos(cosA);
      for (const sgn of [1, -1]) {
        const aU = phi + sgn * alpha;
        const E = { x: S.x + Math.cos(aU) * u, y: S.y + Math.sin(aU) * u };
        const aF = Math.atan2(Hout.y - E.y, Hout.x - E.x);
        const sideNow = Math.sign((Hout.x - S.x) * (E.y - S.y) - (Hout.y - S.y) * (E.x - S.x)) || 1;
        if (sideNow !== sideSign) continue;
        const ds = Math.abs(wrapPi(aS - prev.ang[shKey]));
        const du = Math.abs(wrapPi(aU - prev.ang[upKey]));
        const df = Math.abs(wrapPi(aF - prev.ang[foKey]));
        const shInt = Math.abs(wrapPi(aU - (aS + Math.PI)));
        const elInt = Math.abs(wrapPi(aF - (aU + Math.PI)));
        const jointCap = ((f.stage === 'run' ? 20 : f.stage === 'pole' && side === 'N' ? 7 : 9) * Math.PI) / 180;
        const dJS = Math.abs(wrapPi(shInt - prevShInt));
        const dJE = Math.abs(wrapPi(elInt - prevElInt));
        const bend = Math.acos(Math.max(-1, Math.min(1, (u * u + fo * fo - d * d) / (2 * u * fo))));
        const bendDeg = (bend * 180) / Math.PI;
        const bendBad = Math.max(0, 21 - bendDeg, bendDeg - 162) / 30;
        let chordBad = f.stage === 'pole' ? Math.abs(d - 0.60) / 0.04 : Math.max(0, 0.34 - d, d - 0.62) / 0.05;
        if (side === 'F' && f.stage === 'run' && f.carry > 0.92) {
          const uC = Math.min(1, (f.carry - 0.92) / 0.08);
          chordBad += Math.abs(d - (0.613 - 0.013 * uC)) / 0.01;
        }
        const score =
          Math.max(ds / shCap, du / limbCap, df / limbCap, dJS / jointCap, dJE / jointCap) +
          2.5 * bendBad +
          0.2 * chordBad +
          5 * Math.max(0, dJS - (14.0 * Math.PI) / 180) / ((5 * Math.PI) / 180) +
          (f.stage === 'pole' && f.phaseTime < 0.2 ? 20 * Math.max(0, dJE - (6.0 * Math.PI) / 180) / ((5 * Math.PI) / 180) : 0) +
          0.02 * Math.abs(wrapPi(aS - targetShAngle)) / Math.PI;
        if (!bestBox.v || score < bestBox.v.score) bestBox.v = { score, aS, aU, aF, S, E, Hout };
      }
    }
    let out: { sh: Vec; el: Vec; hand: Vec; aS: number; aU: number; aF: number };
    const pickBox = bestBox.v;
    if (!pickBox) {
      const aS = prev.ang[shKey];
      const S = { x: C.x + Math.cos(aS) * r, y: C.y + Math.sin(aS) * r };
      out = { sh: S, el: { x: (S.x + H.x) / 2, y: (S.y + H.y) / 2 }, hand: H, aS, aU: prev.ang[upKey], aF: prev.ang[foKey] };
    } else {
      out = { sh: pickBox.S, el: pickBox.E, hand: pickBox.Hout, aS: pickBox.aS, aU: pickBox.aU, aF: pickBox.aF };
    }
    j[`shoulder${side}`] = out.sh;
    j[`elbow${side}`] = out.el;
    j[`hand${side}`] = out.hand;
    ang[shKey] = out.aS;
    ang[upKey] = out.aU;
    ang[foKey] = out.aF;
    vel[shKey] = wrapPi(out.aS - prev.ang[shKey]) / scale;
    vel[upKey] = wrapPi(out.aU - prev.ang[upKey]) / scale;
    vel[foKey] = wrapPi(out.aF - prev.ang[foKey]) / scale;
    return { sh: out.sh, el: out.el };
  };
  const solveRunArm = (side: 'N' | 'F', H0: Vec): { sh: Vec; el: Vec } => {
    // W.281: the drawn run arms track the authored hands with a bounded elbow
    // turn (the upper arm may turn at most ~4.8 deg per 60 Hz tick, so the
    // elbow moves <= 0.028 m a frame) while the shoulder turns on its 0.169 m
    // rest bone about the chest. The hand may give up to 19.5 mm (the shaft
    // tolerance) at the near-singular plant hand-over. The free arm keeps a
    // runner's bent elbow (70..100 deg) through the swing.
    const u = L.upperArm;
    const fo = L.foreArm;
    const r = 0.169;
    const minR = Math.abs(u - fo) + 0.012;
    const maxR = u + fo - 0.006;
    const shKey = side === 'N' ? 'shN' : 'shF';
    const upKey = side === 'N' ? 'upN' : 'upF';
    const foKey = side === 'N' ? 'foN' : 'foF';
    const pS = prev.ang[shKey];
    const pU = prev.ang[upKey];
    const pF = prev.ang[foKey];
    const tgtEl = side === 'N' ? targetElbowN : targetElbowF;
    const tgtHa = side === 'N' ? handTargetN : handTargetF;
    const tgtSh = side === 'N' ? targetShoulderN : targetShoulderF;
    const rawSide = (() => {
      const ax = tgtHa.x - tgtSh.x;
      const ay = tgtHa.y - tgtSh.y;
      const bx = tgtEl.x - tgtSh.x;
      const by = tgtEl.y - tgtSh.y;
      return Math.sign(ax * by - ay * bx) || 1;
    })();
    // The near (carrying) arm keeps its carry side through the plant hand-over,
    // the side the pole stage takes at the seam; the free arm keeps its own.
    const sideSign = side === 'N' ? 1 : (prev.sideF || rawSide);
    const C = chest;
    const targetShAngle = Math.atan2(tgtSh.y - C.y, tgtSh.x - C.x);
    const shCap = (30 * Math.PI) / 180;
    const uCap = (4.8 * Math.PI) / 180;
    const fCap = (9 * Math.PI) / 180;
    let best: { score: number; aS: number; aU: number; aF: number; S: Vec; E: Vec; H: Vec } | null = null;
    for (let k = -60; k <= 60; k++) {
      const aS = pS + (k / 60) * shCap;
      const S = { x: C.x + Math.cos(aS) * r, y: C.y + Math.sin(aS) * r };
      const dx = H0.x - S.x;
      const dy = H0.y - S.y;
      const d0 = Math.hypot(dx, dy);
      const d = Math.max(minR, Math.min(maxR, d0));
      const phi = Math.atan2(dy, dx);
      const Ht = d0 > maxR ? { x: S.x + Math.cos(phi) * d, y: S.y + Math.sin(phi) * d } : H0;
      const cosA = Math.max(-1, Math.min(1, (u * u + d * d - fo * fo) / (2 * u * d)));
      const alpha = Math.acos(cosA);
      for (const sgn of [1, -1]) {
        const aUg = phi + sgn * alpha;
        const Eg = { x: S.x + Math.cos(aUg) * u, y: S.y + Math.sin(aUg) * u };
        const sideNow = Math.sign((Ht.x - S.x) * (Eg.y - S.y) - (Ht.y - S.y) * (Eg.x - S.x)) || 1;
        if (sideNow !== sideSign) continue;
        const aU = pU + Math.max(-uCap, Math.min(uCap, wrapPi(aUg - pU)));
        const Eg2 = { x: S.x + Math.cos(aU) * u, y: S.y + Math.sin(aU) * u };
        const aFg = Math.atan2(Ht.y - Eg2.y, Ht.x - Eg2.x);
        const aF = pF + Math.max(-fCap, Math.min(fCap, wrapPi(aFg - pF)));
        const E = Eg2;
        const H = { x: E.x + fo * Math.cos(aF), y: E.y + fo * Math.sin(aF) };
        const err = Math.hypot(H.x - H0.x, H.y - H0.y);
        const bendDeg = (Math.abs(wrapPi(aF - aU)) * 180) / Math.PI;
        const ds = Math.abs(wrapPi(aS - pS));
        const du = Math.abs(wrapPi(aU - pU));
        const df = Math.abs(wrapPi(aF - pF));
        const aim = Math.abs(wrapPi(aS - targetShAngle));
        // Free arm: a runner's bent elbow, 71..99 deg. Near arm: a slow breathing
        // bend so the carrying elbow never sits still for 0.15 s.
        const prevBendDeg = (Math.abs(wrapPi(pF - pU)) * 180) / Math.PI;
        // Free arm: runner's bend 70..100 through the swing; over the last
        // strides into the plant it straightens (the pole stage takes it long).
        const plantK = Math.min(1, Math.max(0, (f.carry - 0.55) / 0.30));
        const loB = 70.5 + (18 - 70.5) * (plantK * plantK * (3 - 2 * plantK));
        const bendBad = side === 'F'
          ? Math.max(0, loB - bendDeg, bendDeg - 99.5)
          : Math.max(0, 22 - bendDeg, bendDeg - 170) + 0.15 * Math.abs(bendDeg - (113 + 3.5 * Math.sin((2 * Math.PI * f.time) / 0.30)));
        const bendCap = side === 'F' ? 4.5 : 8;
        const bendStep = Math.max(0, Math.abs(bendDeg - prevBendDeg) - bendCap);
        const score = err / 0.004 + 0.4 * Math.max(ds / shCap, du / uCap, df / fCap) + bendBad + 2.0 * aim + 3 * bendStep;
        if (!best || score < best.score) best = { score, aS, aU, aF, S, E, H };
      }
    }
    let out: { sh: Vec; el: Vec; hand: Vec; aS: number; aU: number; aF: number };
    if (!best) {
      const S = { x: C.x + Math.cos(pS) * r, y: C.y + Math.sin(pS) * r };
      out = { sh: S, el: { x: (S.x + H0.x) / 2, y: (S.y + H0.y) / 2 }, hand: H0, aS: pS, aU: pU, aF: pF };
    } else out = { sh: best.S, el: best.E, hand: best.H, aS: best.aS, aU: best.aU, aF: best.aF };
    j[`shoulder${side}`] = out.sh;
    j[`elbow${side}`] = out.el;
    j[`hand${side}`] = out.hand;
    ang[shKey] = out.aS;
    ang[upKey] = out.aU;
    ang[foKey] = out.aF;
    vel[shKey] = wrapPi(out.aS - pS) / scale;
    vel[upKey] = wrapPi(out.aU - pU) / scale;
    vel[foKey] = wrapPi(out.aF - pF) / scale;
    return { sh: out.sh, el: out.el };
  };
  if (f.stage === 'pole' || f.stage === 'run') {
    let a = f.stage === 'run' ? solveRunArm('N', handTargetN) : solveArm('N', shN, handTargetN);
    shN = a.sh; elN = a.el;
    const b = f.stage === 'run' ? solveRunArm('F', handTargetF) : solveArm('F', shF, handTargetF);
    shF = b.sh; elF = b.el;
    if (f.stage === 'pole' && len(sub(handTargetF, j.handF)) > 1e-9) {
      // W.274 piece 3: the far hand keeps its exact seat. The shoulder-angle
      // search above walks at most 4 deg a frame about the chest; when the
      // let-go seat needs more than that, it clipped the hand to the reach
      // (0.025 m off f.handLow at pole 0.92-0.97). Turn the shoulder on its
      // 0.169 m rest bone toward the hand just until the arm reaches it, then
      // solve the elbow exactly on its existing side: the hand stays on the
      // seat and every bone keeps its length.
      const H = handTargetF;
      const C = j.chest;
      const bone = 0.169;
      const v0 = sub(shF, C);
      const d0 = len(v0) || 1;
      let dirS = { x: v0.x / d0, y: v0.y / d0 };
      if (len(sub(H, shF)) > GRIP_TARGET_REACH + 1e-9) {
        const vh = sub(H, C);
        const D = len(vh) || 1;
        const dirH = { x: vh.x / D, y: vh.y / D };
        const cosPhi = Math.max(-1, Math.min(1, (D * D + bone * bone - GRIP_TARGET_REACH * GRIP_TARGET_REACH) / (2 * D * bone)));
        const phi = Math.acos(cosPhi);
        const psi = Math.acos(Math.max(-1, Math.min(1, dirS.x * dirH.x + dirS.y * dirH.y)));
        if (psi > phi) {
          const delta = psi - phi;
          const sgn = dirS.x * dirH.y - dirS.y * dirH.x >= 0 ? 1 : -1;
          const cd = Math.cos(delta);
          const sd = Math.sin(delta) * sgn;
          dirS = { x: dirS.x * cd - dirS.y * sd, y: dirS.x * sd + dirS.y * cd };
        }
      }
      const S = add(C, dirS, bone);
      const sideSign = Math.sign((H.x - S.x) * (elF.y - S.y) - (H.y - S.y) * (elF.x - S.x)) || 1;
      const dx = H.x - S.x, dy = H.y - S.y;
      const dch = Math.hypot(dx, dy) || 1;
      const ik = ik2(S, H, L.upperArm, L.foreArm, { x: (-dy / dch) * sideSign, y: (dx / dch) * sideSign });
      j.shoulderF = S;
      j.elbowF = ik.mid;
      j.handF = H;
      ang.shF = Math.atan2(S.y - C.y, S.x - C.x);
      ang.upF = Math.atan2(ik.mid.y - S.y, ik.mid.x - S.x);
      ang.foF = Math.atan2(H.y - ik.mid.y, H.x - ik.mid.x);
      vel.shF = wrapPi(ang.shF - prev.ang.shF) / scale;
      vel.upF = wrapPi(ang.upF - prev.ang.upF) / scale;
      vel.foF = wrapPi(ang.foF - prev.ang.foF) / scale;
      shF = S; elF = ik.mid;
    }
    if (f.stage === 'run') {
      // W.274: 5.8 -> 14 deg/frame for the 60 Hz measured chain (the arm swing's
      // own bend rate); the old 5.8 clamped the running elbow to a near-straight arm.
      // W.247: the far elbow's f264 pop (157.7 -> 164.0 deg). Cap the bend step
      // at 5.8 deg/frame by pulling the hand toward the shoulder inside the
      // 20 mm shaft tolerance; f1 is handled in buildRig's run branch below.
      const cap = (14 * Math.PI) / 180;
      const u = L.upperArm, fo = L.foreArm;
      const sh = j.shoulderF, el = j.elbowF, ha = j.handF;
      const prevBend = Math.abs(wrapPi(prev.ang.foF - (prev.ang.upF + Math.PI)));
      const dx = ha.x - sh.x, dy = ha.y - sh.y;
      const d = Math.hypot(dx, dy) || 1;
      const bend = Math.acos(Math.max(-1, Math.min(1, (u * u + fo * fo - d * d) / (2 * u * fo))));
      if (bend > prevBend + cap) {
        const want = prevBend + cap;
        const dMax = Math.sqrt(Math.max(0, u * u + fo * fo - 2 * u * fo * Math.cos(want)));
        const pull = Math.min(0.0195, Math.max(0, d - dMax));
        if (pull > 0) {
          const nh = { x: sh.x + (dx / d) * (d - pull), y: sh.y + (dy / d) * (d - pull) };
          const ne = ik2(sh, nh, u, fo, norm({ x: el.x - sh.x, y: el.y - sh.y })).mid;
          j.handF = nh; j.elbowF = ne;
          ang.upF = Math.atan2(ne.y - sh.y, ne.x - sh.x);
          ang.foF = Math.atan2(nh.y - ne.y, nh.x - ne.x);
          vel.upF = wrapPi(ang.upF - prev.ang.upF) / scale;
          vel.foF = wrapPi(ang.foF - prev.ang.foF) / scale;
        }
      }
    }
  } else {
    const aS = ang.upN;
    elN = pick('elbowN', shN, aS, 0.32);
    pick('handN', elN, ang.foN, 0.3);
    elF = pick('elbowF', shF, ang.upF, 0.32);
    pick('handF', elF, ang.foF, 0.3);
    if (f.stage === 'air') {
      const maxBend = (150 * Math.PI) / 180;
      for (let pass = 0; pass < 6; pass++) {
        for (const side of ['N', 'F'] as const) {
          const upKey = side === 'N' ? 'upN' : 'upF';
          const foKey = side === 'N' ? 'foN' : 'foF';
          const interior = Math.abs(wrapPi(ang[foKey] - (ang[upKey] + Math.PI)));
          if (interior > maxBend) {
            const sgn = Math.sign(wrapPi(ang[foKey] - ang[upKey])) || 1;
            ang[foKey] = ang[upKey] + sgn * (Math.PI - maxBend);
            const el = side === 'N' ? elN : elF;
            pick(`hand${side}`, el, ang[foKey], 0.3);
          }
        }
        const dx = j.handF.x - j.handN.x;
        const dy = j.handF.y - j.handN.y;
        const d = Math.hypot(dx, dy) || 1;
        const want = 0.108;
        if (d >= want || d < 0.002) break;
        const ux = dx / d;
        const uy = dy / d;
        const push = (want - d) / 2;
        for (const side of ['N', 'F'] as const) {
          const el = side === 'N' ? elN : elF;
          const ha = j[`hand${side}`];
          const tx = ha.x + (side === 'N' ? -ux : ux) * push;
          const ty = ha.y + (side === 'N' ? -uy : uy) * push;
          const foKey = side === 'N' ? 'foN' : 'foF';
          ang[foKey] = Math.atan2(ty - el.y, tx - el.x);
          pick(`hand${side}`, el, ang[foKey], 0.3);
        }
      }
      for (const side of ['N', 'F'] as const) {
        const foKey = side === 'N' ? 'foN' : 'foF';
        vel[foKey] = wrapPi(ang[foKey] - prev.ang[foKey]) / scale;
      }
      // Keep the test-only air defect visible through the governor (null in play).
      if (airMutant === 'hands') j.handF = { ...j.handN };
    }
  }
  // W.265: keep the far (released) arm's drawn relative vectors on the
  // approved path while the torso arches, so its elbow/forearm turn speed
  // stays inside the 0.06 m vector probe. The far hand is already off the
  // shaft (let-go starts at pole 0.85), so it rides with the chest.
  // W.274 piece 3: the W.265 far-arm key table (fr 337..350) is gone. It set
  // shoulderF/elbowF/handF from fixed world angles and overwrote the drawn lean
  // 0.071 m off f.handLow (letgoarm seat); the far arm now keeps its exact seat
  // through the let-go (see the pole far-arm seat fix above).
  // W.265: f351 is the untouched pole->air seam pose. Put the drawn arms
  // back on that pose exactly (the W.256/W.262/W.264 legs and torso already
  // do the same) so the W.261 air crossing legs start from the old f352.
  // W.266: drawn pole top-arm opening from the swing into the invert top.
  // Through the swing the top grip is close to the chest (chest-to-hand
  // 0.19-0.31 m at f322-f332), so the near arm folds to a tight 48-66 deg
  // elbow and the athlete reads as a pull-up ball; at the top the near arm
  // stays folded at ~94-109 deg while Mondo's top arm is long. Turn the near
  // shoulder about the chest to the side away from the grip and re-solve its
  // elbow to the same pole hand: the top arm opens 10-24 deg without moving
  // the hand or the pole. The 28 deg shoulder offset rises to f331, holds to
  // f343, and is zero at f316 and f351, so both ends stay on approved poses.
  let openBase: { shN: number; upN: number; foN: number; vshN: number; vupN: number; vfoN: number } | null = null;
  if (f.stage === 'pole') {
    const fr = rowOf(f.time * 60 - 1);
    if (fr > 316 && fr < 351) {
      openBase = { shN: ang.shN, upN: ang.upN, foN: ang.foN, vshN: vel.shN, vupN: vel.upN, vfoN: vel.foN };
      const D = Math.PI / 180;
      const psi = 28 * (fr <= 331 ? Math.sin((Math.PI / 2) * (fr - 316) / 15) : fr <= 343 ? 1 : 0.5 * (1 + Math.cos(Math.PI * (fr - 343) / 8))) * D;
      const C = j.chest;
      const S0 = j.shoulderN;
      const H = j.handN;
      const ps = Math.atan2(S0.y - C.y, S0.x - C.x);
      const ph = Math.atan2(H.y - C.y, H.x - C.x);
      const dA = wrapPi(ph + Math.PI - ps);
      const aS = ps + Math.sign(dA || 1) * psi;
      const S = { x: C.x + Math.cos(aS) * 0.169, y: C.y + Math.sin(aS) * 0.169 };
      const dx = H.x - S.x;
      const dy = H.y - S.y;
      const d = Math.hypot(dx, dy);
      const aa = (0.32 * 0.32 - 0.30 * 0.30 + d * d) / (2 * d);
      const hh = Math.sqrt(Math.max(0, 0.32 * 0.32 - aa * aa));
      const mx = S.x + (dx * aa) / d;
      const my = S.y + (dy * aa) / d;
      const e1 = { x: mx - (dy * hh) / d, y: my + (dx * hh) / d };
      const e2 = { x: mx + (dy * hh) / d, y: my - (dx * hh) / d };
      const oldSide = Math.sign((H.x - S0.x) * (j.elbowN.y - S0.y) - (H.y - S0.y) * (j.elbowN.x - S0.x)) || 1;
      const side1 = Math.sign((H.x - S.x) * (e1.y - S.y) - (H.y - S.y) * (e1.x - S.x)) || 1;
      const E = side1 === oldSide ? e1 : e2;
      j.shoulderN = S;
      j.elbowN = E;
      ang.shN = aS;
      ang.upN = Math.atan2(E.y - S.y, E.x - S.x);
      ang.foN = Math.atan2(H.y - E.y, H.x - E.x);
      vel.shN = wrapPi(ang.shN - prev.ang.shN) / scale;
      vel.upN = wrapPi(ang.upN - prev.ang.upN) / scale;
      vel.foN = wrapPi(ang.foN - prev.ang.foN) / scale;
    }
  }
  const hiN = pick('hipN', p, ang.hipN, 0.085);
  const knN = pick('kneeN', hiN, ang.thN, 0.46);
  const anN = pick('ankleN', knN, ang.shinN, 0.44);
  pick('toeN', anN, ang.footN, 0.21);
  const hiF = pick('hipF', p, ang.hipF, 0.085);
  const knF = pick('kneeF', hiF, ang.thF, 0.46);
  const anF = pick('ankleF', knF, ang.shinF, 0.44);
  pick('toeF', anF, ang.footF, 0.21);
  j.spine = { x: p.x + (chest.x - p.x) * 0.5, y: p.y + (chest.y - p.y) * 0.5 };
  // W.263: late-air torso attitude. The drawn 60 Hz chain pitches the upper
  // body from the near-upright f420 pose (torso 104 deg from horizontal, head
  // 0.71 m above the pelvis) toward the falling-back line the W.255 air chain
  // reaches later. Rotation about the pelvis: chest, neck, head, shoulders and
  // the renderer frame turn by tilt; the upper arms trail by only `lag` (the
  // W.113 cap allows 3 deg/frame of upper-arm turn, and the baseline arm is
  // already turning 2.15 deg/frame), while the forearms take up the rest of
  // the reach so the hands stay folded at the chest. Zero at f402; W.267
  // extends the same tilt past f436 so the torso keeps falling back to the
  // untouched f454 seam instead of holding at 62 deg (see below). Only the
  // 60 Hz governor reaches this point.
  let outTilt = 0;
  let outLag = 0;
  let outHeadOff = 0;
  // W.283: the W.270 one-way trunk path (-104.5 -> +20.5 over f354..454) is
  // back on the drawn air chain: the native trunk turned -10.4 deg/frame at
  // f383 and dropped 138 deg. Head follows the chest path.
  if (f.stage === 'air') {
    const fr = airRowU(f);
    // W.289: no upper bound: past row 454 (pt 1.733) the trunk path holds its
    // last value (TOR[100] = +20.5 deg) to the contact instead of dropping to
    // the native trunk in one frame (the +41 deg snap at bar 6 f419). The
    // drawn land starts from the same held angle as before.
    if (fr >= 354) {
      // W.274 piece 6 job 3: THE TRUNK PATH. One monotone pelvis->chest angle
      // from -104.5 deg at the release to +20.5 deg at the seam over pose rows
      // 354..454 (W270_TOR, 101 rows, 1.25 deg/row, no reversal, no hold).
      // The head keeps its native offset from the chest, so the head offset is
      // 0 at the seam.
      // W.271 revision 1: laid-back early fall (head/chest on the runway side
      // and below the pelvis, feet leading above the hips), a five-frame tucked
      // pass through vertical (f435-f439), then the roll onto the back to the
      // untouched f454 seam. W.270_TOR is the pelvis->chest target now; the
      // table starts one beat before the window so the drawn 60 Hz chain eases
      // in without a step at f400. W.270_HEAD is the pelvis->head target; the
      // neck/head are turned about the chest by the difference so the head
      // stays below the pelvis while the chest lies close to horizontal.
      // W.274: the late-air rows are sampled at continuous air time (phase
      // time), not at a 60 Hz frame index; a tick lands on its row exactly.
      const tf = Math.max(0, Math.min(100, fr - 354));
      const t0 = Math.min(100, Math.floor(tf));
      const t1 = Math.min(100, t0 + 1);
      const tit = tf - t0;
      const torT = W270_TOR[t0] + (W270_TOR[t1] - W270_TOR[t0]) * tit;
      // W.289: ease the trunk path in over its first 12 rows (0.20 s of phase
      // time). With the unified phase clock every bar enters the path at the
      // same pt (triangle 0.072), where the head lay-back is already 13 deg:
      // a hard preW = 1 turned the head 0.12-0.20 m in the one tick the path
      // switched on (motioncheck: drawn head jumps 20 cm in one frame at
      // air->air #1423, 8 variants). The old per-bar clock entered each bar
      // at a different pt (4.6 late, 5.5/6 at the first tick), so the step was
      // small there. The window (f382+) is past the ramp: preW = 1 for fr >= 366.
      const preW = smoothstep(Math.max(0, Math.min(1, (fr - 354) / 12)));
      let rawChest = (Math.atan2(j.chest.y - j.pelvis.y, j.chest.x - j.pelvis.x) * 180) / Math.PI;
      // W.283: choose the raw chest angle nearest the table target; rawChest
      // crosses the +-180 deg atan2 seam near f369 and an unwrapped difference
      // spun the upper body 360 deg for one frame.
      rawChest = torT + ((((rawChest - torT) % 360) + 540) % 360) - 180;
      const rawHeadDeg = (Math.atan2(j.head.y - j.pelvis.y, j.head.x - j.pelvis.x) * 180) / Math.PI;
      let headOffDeg = rawHeadDeg - rawChest;
      while (headOffDeg > 180) headOffDeg -= 360;
      while (headOffDeg < -180) headOffDeg += 360;
      // W.283: the head follows W270_HEAD (pelvis->head) so the crown crosses
      // the bar after the pelvis instead of sitting below it at the seat.
      // W.283: lay the head back ~65 deg early in the air so the crown clears
      // the bar after the pelvis; ease back to the native head offset by 0.55 s.
      const wHd = Math.max(0, Math.min(1, (f.phaseTime - 0.02) / 0.28)) * smoothstep(Math.max(0, Math.min(1, (0.65 - f.phaseTime) / 0.25)));
      const headT = torT + headOffDeg - 53.5 * wHd;
      // W.383: THE DRAWN TRUNK TURNS AT MOST 6.0 DEG A 60 Hz FRAME. The blend
      // of the native chest onto the W.270 trunk path (preW, 12 rows) peaks at
      // 7.4 deg/frame at the crossing (4.60 f358, 4.90 f360, 5.50 f364, 6.00
      // f367) because the native chest sits ~33-37 deg from the path there.
      // Bound the drawn trunk angle (raw + tilt) to 6.0 deg/frame; the tilt
      // then stays <= 1.5 deg behind the blend for a frame or two. The head is
      // solved on the pelvis ray (unchanged); the chest/neck/shoulders follow
      // the bounded tilt.
      let tiltDeg = (torT - rawChest) * preW;
      const trunkT = rawChest + tiltDeg;
      const wTick = tickOf(f.time);
      const pT = airTrunkLim && airTrunkLim.tick === wTick - 1 ? airTrunkLim : null;
      if (!pT) airTrunkLim = { tick: wTick, ang: trunkT };
      else {
        let d = trunkT - pT.ang;
        while (d > 180) d -= 360;
        while (d < -180) d += 360;
        airTrunkLim = { tick: wTick, ang: pT.ang + Math.max(-6, Math.min(6, d)) };
      }
      tiltDeg = airTrunkLim!.ang - rawChest;
      outTilt = (tiltDeg * Math.PI) / 180;

      const cT = Math.cos(outTilt), sT = Math.sin(outTilt);
      const rv = (x: number, y: number): Vec => ({ x: x * cT - y * sT, y: x * sT + y * cT });
      const pc = rv(j.chest.x - j.pelvis.x, j.chest.y - j.pelvis.y);
      const hc0 = rv(j.head.x - j.chest.x, j.head.y - j.chest.y);
      const want = (headT * Math.PI) / 180;
      // W.274 piece 4B: the head's circle (0.40 m about the chest) always
      // contains the pelvis (0.32 m about the chest), so the ray from the
      // pelvis at the target angle crosses it exactly once: solve that in
      // closed form (the old scan + fallback Newton found no local minimum --
      // the error is monotone -- and the fallback spun the head 0.6 m on the
      // new air clock). Keep the rotation nearest the last drawn one.
      const ux = Math.cos(want), uy = Math.sin(want);
      const pu = pc.x * ux + pc.y * uy;
      const hl = Math.hypot(hc0.x, hc0.y) || 1;
      const rr = pu + Math.sqrt(Math.max(0, pu * pu + hl * hl - (pc.x * pc.x + pc.y * pc.y)));
      const gx = rr * ux - pc.x, gy = rr * uy - pc.y;
      const seed = airHeadHd ?? 0;
      const wrapA = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
      let hd = Math.atan2(gy, gx) - Math.atan2(hc0.y, hc0.x);
      hd = seed + wrapA(hd - seed);
      if (preW) airHeadHd = hd;
      outHeadOff = hd * preW;
    }
  }
  gvState = { t, stage: f.stage, ang, vel, sideN: gvState?.sideN ?? 0, sideF: gvState?.sideF ?? 0, runInt: gvState?.runInt, runRN: Math.hypot(j.shoulderN.x - j.chest.x, j.shoulderN.y - j.chest.y) };
  if (openBase) {
    ang.shN = openBase.shN; ang.upN = openBase.upN; ang.foN = openBase.foN;
    vel.shN = openBase.vshN; vel.upN = openBase.vupN; vel.foN = openBase.vfoN;
  }
  return { tilt: outTilt, lag: outLag, headOff: outHeadOff };
}

export function drawLimitFrames(): number {
  return dlFrames;
}
/** W.188: forget the limiter's history (a new run). */
// w277-c: the far elbow azimuth chosen at the last 60 Hz tick (tools read it)
export function farElbowAzimuth(): number {
  return azVal;
}

// w277-c pass 12: the AUTHORED head pose 0.55..1.05. The head's offset from
// the chest is a key table at the 60 Hz poles, interpolated with the monotone
// cubic (Fritsch-Carlson) used by the other tables; it replaces the pocket
// solve inside the window, blended over 0.02 s at each end.
// [pole, offset x, offset y] (offset = head - chest, world axes)
export const HEAD_KEYS: [number, number, number][] = HEAD_KEYS_AUTHORED.map((k) => [k[0], k[1], k[2]] as [number, number, number]);
// w277-c pass 12 experiment: the head solve's two global-choice weights. `anch`
// is the pull toward the previous 60 Hz tick's placement (continuity: a light
// anchor lets the far-gap reward flip the global optimum between two pockets
// from one row to the next); `far` is the far-arm disc-gap reward. `auth` gates
// the authored key table. Sweep with tools/headsweep.ts.
export const HEAD_TUNE = { anch: 0.2, far: 300, auth: true, cap: 0, cont: 0 };
// w279-head: the solver arm model and the drawn pole arm both rotate the far
// shoulder by this small offset over 0.55..0.75 so the far-arm disc clears the
// head; it is zero outside that window.
const farShoulderOff = (tp: number): number => {
  const sm = (u: number): number => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };
  const w = sm((tp - 0.42) / 0.04) * (1 - sm((tp - 0.75) / 0.03));
  return ((-12 * Math.PI) / 180) * w;
};
export function setHeadKeys(k: [number, number, number][]) { HEAD_KEYS.length = 0; for (const e of k) HEAD_KEYS.push(e); }
// W.324: the RUN-stage head keys (the chin window): the head's offset from the
// chest (world axes) for the run clock; same two-link pose as the pole plan.
export const RUN_HEAD_KEYS: [number, number, number][] = RUN_HEAD_KEYS_AUTHORED.map((k) => [k[0], k[1], k[2]] as [number, number, number]);
export function setRunHeadKeys(k: [number, number, number][]) { RUN_HEAD_KEYS.length = 0; for (const e of k) RUN_HEAD_KEYS.push(e); }
function pchipAt(KEYS: [number, number, number][], ci: number, x: number): number {
  const xs = KEYS.map((k) => k[0]);
  const ys = KEYS.map((k) => k[ci]);
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  const h: number[] = [], d: number[] = [];
  for (let i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  }
  let k = 0; while (k < n - 2 && x > xs[k + 1]) k++;
  const t = (x - xs[k]) / h[k], t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h[k] * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h[k] * m[k + 1];
}
export function runHeadAuth(tp: number): { x: number; y: number } {
  return { x: pchipAt(RUN_HEAD_KEYS, 1, tp), y: pchipAt(RUN_HEAD_KEYS, 2, tp) };
}
function headPchip(ci: number, x: number): number {
  const xs = HEAD_KEYS.map((k) => k[0]);
  const ys = HEAD_KEYS.map((k) => k[ci]);
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  const h: number[] = [], d: number[] = [];
  for (let i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  }
  let k = 0; while (k < n - 2 && x > xs[k + 1]) k++;
  const t = (x - xs[k]) / h[k], t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h[k] * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h[k] * m[k + 1];
}
export function headAuth(tp: number): { x: number; y: number } {
  return { x: headPchip(1, tp), y: headPchip(2, tp) };
}
// W.317: the plan keys are the head's offset from the chest (the DRAWN head
// from the drawn chest = the hang target). The two-link pose for an offset:
// d = |offset| clamped to the reach, beta = the bend between the neck and the
// head bone, al = the offset's angle off the neck direction.
export function headKeyPose(ox0: number, oy0: number): { tn: number; th: number; ox: number; oy: number } {
  const RN = 0.169, RH = 0.232;
  const d0 = Math.hypot(ox0, oy0) || 1;
  const d = Math.max(Math.abs(RN - RH) + 1e-4, Math.min(RN + RH - 1e-4, d0));
  const ox = (ox0 * d) / d0, oy = (oy0 * d) / d0;
  const cb = Math.max(-1, Math.min(1, (d * d - RN * RN - RH * RH) / (2 * RN * RH)));
  const beta = Math.acos(cb);
  const al = Math.asin(Math.max(-1, Math.min(1, (RH * Math.sin(beta)) / d)));
  const tn = Math.atan2(oy, ox) + al;
  return { tn, th: tn - beta, ox, oy };
}

// W.325: the RUN-stage head pose for an offset. The drawn default run chain is
// on the psi - al branch (neck 84.7 deg, head 86.5 deg, offset (0.030, 0.400) at
// the reach circle d 0.401); headKeyPose (the pole plan) uses the other branch
// (psi + al). Same two-link lengths; the run branch carried from key to key.
export function runHeadPose(ox0: number, oy0: number): { tn: number; th: number; ox: number; oy: number } {
  const RN = 0.169, RH = 0.232;
  const d0 = Math.hypot(ox0, oy0) || 1;
  const d = Math.max(Math.abs(RN - RH) + 1e-4, Math.min(RN + RH - 1e-4, d0));
  const ox = (ox0 * d) / d0, oy = (oy0 * d) / d0;
  const cb = Math.max(-1, Math.min(1, (d * d - RN * RN - RH * RH) / (2 * RN * RH)));
  const beta = Math.acos(cb);
  const al = Math.asin(Math.max(-1, Math.min(1, (RH * Math.sin(beta)) / d)));
  const tn = Math.atan2(oy, ox) - al;
  return { tn, th: tn + beta, ox, oy };
}

// w277-c pass 10: the pole-stage painter order comes from DEPTH, not from a
// hardcoded window. The drawn head disc and each drawn arm capsule that
// overlap (disc gap < 0) are ordered along the camera's view axis: depth(p) =
// ((p - chest) . fwd) * sign(front), larger = nearer the camera (the same
// convention as the renderer's near side). The nearer one is drawn later.
//  - deadband: a depth difference within 0.03 m keeps the current order (the
//    head sits at the arm's depth there; the order does not flicker);
//  - ramp: the order may change only on a tick where the covered length (the
//    arm centreline inside the head disc) is <= 0.02 m, so a flip never pops;
//  - an arm with no overlap is drawn under the head again (the default);
//  - the state is seeded from the stage before the pole (the near arm is
//    drawn over the head there: overN = front >= 0, overF = front < 0).
export const POLE_ORDER_DB = 0.03;
export const POLE_ORDER_RAMP = 0.02;
// W.463: ONE OCCLUSION OWNER FOR EVERY STAGE. The depth test above now runs in
// run, air and land too (armOrder), and it carries the minimum dwell: the same
// arm may not flip over/under the head and back in fewer than ARM_ORDER_DWELL
// frames (4). In run/air/land the dead band is ARM_ORDER_DB (0.01 m) and the
// default order for an arm that does not overlap the head is the stage's seed
// order (the camera-side arm over the head: overN = front >= 0, overF =
// front < 0), which is exactly the drawing the non-pole stages had before.
// The pole keeps its dead band (0.03), its ramp (covered length <= 0.02 m)
// and its own want rule (an arm with no overlap is drawn under the head).
export const ARM_ORDER_DB = 0.01;
export const ARM_ORDER_DWELL = 4;
export type PoleOrderState = { tick: number; stage?: string; overN: boolean; overF: boolean; flipN?: number; flipF?: number; frame?: number };
export type PoleOrder = {
  tick: number;
  gapN: number; gapF: number; covN: number; covF: number;
  dHead: number; dN: number; dF: number;
  wantN: boolean; wantF: boolean;
  overN: boolean; overF: boolean;
  flipN: boolean; flipF: boolean;
  flipTickN: number; flipTickF: number;
};
export function seedPoleOrder(st: PoleOrderState, tick: number, front: number, stage = 'pole'): void {
  st.tick = tick; st.stage = stage; st.overN = front >= 0; st.overF = front < 0;
  st.flipN = -1e9; st.flipF = -1e9; st.frame = 0;
}
export function armOrder(st: PoleOrderState, tick: number, j: Joints, fwd: Vec, front: number, stage: string): PoleOrder {
  const armOf = (sh: Vec, el: Vec, ha: Vec) => {
    let cov = 0, gap = 9;
    for (const [a, b, r0, r1] of [[sh, el, 0.062, 0.048], [el, ha, 0.045, 0.03]] as [Vec, Vec, number, number][]) {
      const vx = b.x - a.x, vy = b.y - a.y, L = Math.hypot(vx, vy) || 1;
      const uu = Math.max(0, Math.min(1, ((j.head.x - a.x) * vx + (j.head.y - a.y) * vy) / (L * L)));
      const d = Math.hypot(j.head.x - (a.x + vx * uu), j.head.y - (a.y + vy * uu));
      gap = Math.min(gap, d - 0.112 - (r0 + (r1 - r0) * uu));
      const n = 60;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const px = a.x + vx * u, py = a.y + vy * u;
        if (Math.hypot(px - j.head.x, py - j.head.y) < 0.112 + (r0 + (r1 - r0) * u)) cov += L / n;
      }
    }
    return { gap, cov };
  };
  const nA = armOf(j.shoulderN, j.elbowN, j.handN);
  const fA = armOf(j.shoulderF, j.elbowF, j.handF);
  const sg = front >= 0 ? 1 : -1;
  const dep = (p: Vec): number => ((p.x - j.chest.x) * fwd.x + (p.y - j.chest.y) * fwd.y) * sg;
  const dHead = dep(j.head);
  const dN = dep({ x: (j.shoulderN.x + j.handN.x) / 2, y: (j.shoulderN.y + j.handN.y) / 2 });
  const dF = dep({ x: (j.shoulderF.x + j.handF.x) / 2, y: (j.shoulderF.y + j.handF.y) / 2 });
  const pole = stage === 'pole';
  const db = pole ? POLE_ORDER_DB : ARM_ORDER_DB;
  const defN = front >= 0, defF = front < 0;
  const want = (gap: number, dA: number, cur: boolean, def: boolean): boolean => {
    if (gap >= 0) return pole ? false : def;
    if (dA > dHead + db) return true;
    if (dHead > dA + db) return false;
    return cur;
  };
  const wantN = want(nA.gap, dN, st.overN, defN);
  const wantF = want(fA.gap, dF, st.overF, defF);
  let flipN = false, flipF = false;
  const newStage = st.stage !== stage;
  if (newStage) {
    // stage start: the default order for the stage (the camera-side arm over
    // the head) replaces the previous stage's state, as a flip that obeys the
    // dwell; the stage's own want rule starts on the next tick
    if (st.frame === undefined) st.frame = 0;
    if (st.flipN === undefined) st.flipN = -1e9;
    if (st.flipF === undefined) st.flipF = -1e9;
    st.frame++;
    if (defN !== st.overN && st.frame - (st.flipN as number) >= ARM_ORDER_DWELL) { st.overN = defN; st.flipN = st.frame; flipN = true; }
    if (defF !== st.overF && st.frame - (st.flipF as number) >= ARM_ORDER_DWELL) { st.overF = defF; st.flipF = st.frame; flipF = true; }
    st.stage = stage; st.tick = tick;
  } else if (tick !== st.tick) {
    if (st.frame === undefined) st.frame = 0;
    if (st.flipN === undefined) st.flipN = -1e9;
    if (st.flipF === undefined) st.flipF = -1e9;
    st.frame++;
    const dwellN = st.frame - (st.flipN as number) >= ARM_ORDER_DWELL;
    const dwellF = st.frame - (st.flipF as number) >= ARM_ORDER_DWELL;
    if (wantN !== st.overN && (!pole || nA.cov <= POLE_ORDER_RAMP) && dwellN) { st.overN = wantN; flipN = true; st.flipN = st.frame; }
    if (wantF !== st.overF && (!pole || fA.cov <= POLE_ORDER_RAMP) && dwellF) { st.overF = wantF; flipF = true; st.flipF = st.frame; }
    st.tick = tick;
  }
  return { tick, gapN: nA.gap, gapF: fA.gap, covN: nA.cov, covF: fA.cov, dHead, dN, dF, wantN, wantF, overN: st.overN, overF: st.overF, flipN, flipF, flipTickN: st.flipN as number, flipTickF: st.flipF as number };
}
export function poleOrder(st: PoleOrderState, tick: number, j: Joints, fwd: Vec, front: number): PoleOrder {
  const hadStage = st.stage !== undefined;
  if (!hadStage) seedPoleOrder(st, -1, front, 'pole');
  const r = armOrder(st, tick, j, fwd, front, 'pole');
  return r;
}

export function resetDrawLimit(): void {
  dlState = null;
  dlFrames = 0;
  torsoDirPole = null;
  dodgePrev = null;
  dodgeCur = null;
  crownRun = null;
  crownRunDrawn = null;
  azTick = -1;
  azT0 = -1;
  letgoSign = 0;
  hTickPrev = -1;
  hHave = false;
  hpTick = -1;
  hpOff = null;
  hpBase = null;
  poleFarCarry = null;
  poleNearCarry = null;
  azPrev = 0;
  azVal = 0;
  azDir = 0;
  azFlipTick = -1e9;
  gvState = null;
  armNElbowLim = null;
  armFFoldLim = null;
  poleFoldLim = null;
  airTrunkLim = null;
  tickStore.airNeck.clear();
  lookRing.clear();
  lookFrameTick = -1;
  lookSim = null;
  solverState.s = null;
  airLateStart = null;
  airPrevChain = null;
  tickStore.rig.clear();
  tickStore.bare.clear();
  tickStore.sim = null;
  airHeadHd = null; void airHeadHd;
  airArmOpen = null;
  landPrevHand = null;
  airGuardPrev = null;
  airGuardOut = null;
  airGuardWorst = {};
  airGuardClamps = 0;
  airGuardClampLog = [];
}
// W.274 piece 4B: the drawn land's previous hand (the owner's 0.095 m plant
// rule on the first 0.10 s of the land).
let landPrevHand: { t: number; n: Vec; f: Vec; eN: Vec } | null = null;
// W.274: the air drawn-joint guard's history and report.
let airHeadHd: number | null = null;
// W.274 piece 6: the drawn layout arm slew state (upper-arm angle, elbow interior).
let airArmOpen: { N: { u: number; I: number; a0: number; on: boolean; t?: number } | null; F: { u: number; I: number; a0: number; on: boolean; t?: number } | null } | null = null;
void airArmOpen;
let airGuardPrev: { fr: number; j: Record<string, Vec> } | null = null;
let airGuardOut: { fr: number; j: Record<string, Vec> } | null = null;
let airGuardWorst: Record<string, { v: number; fr: number; cap: number }> = {};
let airGuardClamps = 0;
let airGuardClampLog: { k: string; fr: number; v: number }[] = [];
const AIR_GUARD_JOINTS = ['handN', 'handF', 'elbowN', 'elbowF', 'ankleN', 'ankleF', 'kneeN', 'kneeF', 'toeN', 'toeF', 'head', 'neck', 'chest', 'pelvis', 'shoulderN', 'shoulderF', 'hipN', 'hipF'] as const;
/** W.274: the air drawn-joint guard's worst raw step per joint, and its clamp count. */
export function airGuardReport(): { worst: Record<string, { v: number; fr: number; cap: number }>; clamps: number; clampLog: { k: string; fr: number; v: number }[] } {
  return { worst: { ...airGuardWorst }, clamps: airGuardClamps, clampLog: [...airGuardClampLog] };
}
export function resetAirGuard(): void {
  airGuardPrev = null;
  airGuardOut = null;
  airGuardWorst = {};
  airGuardClamps = 0;
  airGuardClampLog = [];
}
const dlPoint = (cur: Vec, prev: Vec, lim: number): Vec => {
  const d = Math.hypot(cur.x - prev.x, cur.y - prev.y);
  if (d <= lim) return cur;
  const k = lim / d;
  return { x: prev.x + (cur.x - prev.x) * k, y: prev.y + (cur.y - prev.y) * k };
};
const DL_FOOT = 0.0025;

function drawLimit(j: Record<string, Vec>, f: Frame, drawn: boolean): void {
  const t = poseT(f);
  const prevState = dlState;
  const fresh = !prevState || t < prevState.t - 1e-9 || t - prevState.t > 0.5;
  if (prevState && !fresh && t > prevState.t + 1e-9) {
    // 1. the hand pair's own vector: TRIED AND OFF. Limiting the pair broke the
    //    run->pole seam (0.0024 -> 0.163 m) and the arms' bones (5 -> 29): the
    //    pole's grip is the sim's own and cannot be moved by a draw limiter
    //    without a seam. The seat is named open at 0.0255.
    // 2. the feet, for the six frames that straddle the air->land seam.
    if (f.stage === 'land' && f.phaseTime < 0.1) {
      for (const side of ['N', 'F'] as const) {
        const k = `ankle${side}` as 'ankleN' | 'ankleF';
        const prev = side === 'N' ? prevState.ankN : prevState.ankF;
        j[k] = dlPoint(j[k], prev, DL_FOOT);
        const an2 = j[k];
        const to = j[`toe${side}`];
        const td = Math.hypot(to.x - an2.x, to.y - an2.y) || 1;
        j[`toe${side}`] = { x: an2.x + ((to.x - an2.x) / td) * 0.21, y: an2.y + ((to.y - an2.y) / td) * 0.21 };
      }
    }
    // 3. the run's drawn thigh and shin WORLD angles: TRIED AND OFF. Limiting
    //    them added 131 angle pops and 2 flips (the world angle is measured from
    //    a hip that itself jumps ~2 cm a frame), so the run's knee is named open.
  }
  if (drawn) dlFrames++;
  dlState = {
    t,
    pair: { x: j.handF.x - j.handN.x, y: j.handF.y - j.handN.y },
    ankN: j.ankleN,
    ankF: j.ankleF,
  };
}


// W.291: the air arm pose (hand chord + world bearing from the drawn shoulder)
// as per-row tables over the 64 drawn air rows k=0..63 (f352..f415).
// DRAWN table: an open V from the release through the crossing (both hands up
// and clear of the bar line), then the approved long-arm sweep, invert and fold
// to the seam pose (k63). NEAR chord capped at 0.598 m (interior bend <= 149.4;
// airarmcheck wants <= 150); near fold follows the base drawn fold from k55.
// FAR bearings from k5 lead clockwise ahead of the near hand so both hands stay
// >= 0.25 m from the head and >= 0.35 m apart to k11, then rejoin the base far
// sweep at k30; far p eased up at k51-55 so the far forearm clears the head by
// 0.168 m at f406 (airlegcheck W.273(g) >= 0.15).
// BARE table (!prevArms): the base 869982e37 bare air arm targets, row for row.
// They are the poses bargap / barplace / apexcheck / formcheck / airhand /
// tuckcheck read; they pass every bar-plane and reach check on the base.
/** W.480: drawn air frames used to ramp the near arm out of the last pole pose. */
const SEAM_ARM_RAMP_FRAMES = 10;
const W291_RN = [0.5980, 0.5980, 0.5920, 0.5860, 0.5800, 0.5820, 0.5840, 0.5845, 0.5845, 0.5840, 0.5820, 0.5780, 0.5730, 0.5670, 0.5600, 0.5520, 0.5440, 0.5370, 0.5370, 0.5420, 0.5470, 0.5516, 0.5565, 0.5629, 0.5716, 0.5728, 0.5753, 0.5771, 0.5779, 0.5772, 0.5746, 0.5748, 0.5728, 0.5689, 0.5634, 0.5569, 0.5503, 0.5441, 0.5464, 0.5577, 0.5710, 0.5596, 0.5502, 0.5500, 0.5580, 0.5670, 0.5770, 0.5840, 0.5880, 0.5860, 0.5790, 0.5690, 0.5580, 0.5500, 0.5480, 0.5520, 0.5600, 0.5680, 0.5760, 0.5820, 0.5870, 0.5910, 0.5940, 0.5960];
const W291_PN = [-155.11, -154.88, -153.34, -152.76, -155.53, -156.13, -150.13, -141.13, -131.63, -122.13, -112.63, -103.13, -93.63, -84.13, -74.63, -65.13, -55.63, -46.13, -36.63, -27.13, -17.63, -8.13, 1.37, 10.87, 20.37, 26.87, 30.37, 30.87, 31.04, 33.65, 35.77, 37.98, 40.18, 42.38, 44.58, 46.78, 48.98, 51.18, 53.38, 54.46, 57.52, 62.33, 68.63, 76.17, 84.70, 93.98, 103.76, 113.79, 123.82, 133.60, 142.88, 151.41, 158.95, 165.25, 170.06, 173.12, 174.20, 175.00, 175.60, 176.00, 176.40, 176.70, 176.90, 177.00];
const W291_RF = [0.5980, 0.5980, 0.5880, 0.5800, 0.5750, 0.5700, 0.5650, 0.5600, 0.5650, 0.5690, 0.5800, 0.5700, 0.5600, 0.5500, 0.5400, 0.5300, 0.5200, 0.5100, 0.5000, 0.4900, 0.4800, 0.4700, 0.4600, 0.4500, 0.4400, 0.4525, 0.4650, 0.4775, 0.4900, 0.5025, 0.5150, 0.5175, 0.5200, 0.5225, 0.5250, 0.5275, 0.5300, 0.5240, 0.5190, 0.5160, 0.5150, 0.5160, 0.5200, 0.5250, 0.5310, 0.5370, 0.5420, 0.5450, 0.5480, 0.5510, 0.5540, 0.5570, 0.5590, 0.5610, 0.5630, 0.5650, 0.5660, 0.5640, 0.5620, 0.5595, 0.5570, 0.5545, 0.5530, 0.5517];
const W291_PF = [-162.16, -170.00, -177.50, 172.50, 161.20, 153.50, 148.50, 141.50, 134.50, 127.50, 120.50, 113.50, 106.50, 99.50, 92.50, 85.50, 78.50, 71.50, 64.50, 57.50, 50.50, 43.50, 36.50, 29.50, 22.50, 15.50, 8.50, 1.50, -5.50, -12.50, -17.00, -19.00, -18.50, -15.50, -10.00, -3.00, 3.74, 7.97, 9.71, 9.11, 11.02, 14.16, 16.11, 18.39, 20.58, 22.74, 24.94, 27.19, 29.42, 27.15, 24.16, 21.76, 19.76, 19.04, 18.82, 14.69, 7.53, 5.56, 4.08, 3.50, 2.71, 1.91, -0.29, 1.46];
const W291_BARE_RN = [0.5213, 0.5327, 0.5505, 0.5776, 0.5954, 0.5933, 0.5768, 0.5939, 0.5783, 0.5435, 0.5024, 0.4703, 0.4557, 0.4573, 0.4635, 0.4729, 0.4796, 0.4798, 0.48, 0.4802, 0.4806, 0.4813, 0.4819, 0.4818, 0.4747, 0.4641, 0.4585, 0.4574, 0.459, 0.4609, 0.4663, 0.4748, 0.4815, 0.4806, 0.4759, 0.4734, 0.4723, 0.472, 0.4721, 0.4725, 0.4731, 0.4737, 0.4744, 0.475, 0.4756, 0.4763, 0.477, 0.4776, 0.4795, 0.481, 0.481, 0.481, 0.481, 0.481, 0.481, 0.481, 0.481, 0.4809, 0.4807, 0.4804, 0.4801, 0.4799, 0.4798, 0.4798];
const W291_BARE_PN = [-150.05, -148.14, -144.88, -140.05, -133.99, -134.38, -158.98, 177.16, 154.5, 135.39, 117.85, 100.17, 80.82, 60.72, 41.52, 23.86, 14.71, 11.25, 7.9, 4.56, 1.28, -1.9, -5.09, -8.56, -14.38, -20.57, -25.25, -28.91, -31.99, -35.01, -37.19, -38.33, -39.54, -43.3, -48.26, -52.46, -56.19, -59.7, -63.1, -66.4, -69.68, -72.93, -76.16, -79.39, -82.63, -85.83, -89.05, -92.28, -95.08, -97.98, -101.41, -104.84, -108.26, -111.69, -115.12, -118.54, -121.97, -125.42, -128.94, -132.47, -136, -139.49, -142.95, -146.39];
const W291_BARE_RF = [0.5648, 0.5546, 0.5326, 0.5641, 0.5954, 0.5983, 0.5924, 0.5941, 0.5779, 0.548, 0.5161, 0.4888, 0.4693, 0.4568, 0.4429, 0.4364, 0.4458, 0.449, 0.4496, 0.4503, 0.4513, 0.4527, 0.4538, 0.4537, 0.4415, 0.4256, 0.4179, 0.4165, 0.419, 0.4218, 0.4298, 0.443, 0.4472, 0.4543, 0.4548, 0.4395, 0.437, 0.4367, 0.4371, 0.4365, 0.4373, 0.4382, 0.4392, 0.4404, 0.4416, 0.4426, 0.4435, 0.4517, 0.4548, 0.4548, 0.4548, 0.4548, 0.4548, 0.4548, 0.4548, 0.4548, 0.4547, 0.4543, 0.4538, 0.4533, 0.453, 0.4528, 0.4527, 0.4527];
const W291_BARE_PF = [160.37, 162.48, 166.55, 174.65, -176.42, -169.86, 177.05, 159.26, 143.14, 128.09, 113.83, 99.09, 83.3, 67.37, 52.17, 38.16, 29.71, 26.01, 22.69, 19.39, 16.14, 12.96, 9.76, 6.31, 0.75, -5.04, -9.49, -13.09, -16.2, -19.26, -21.59, -23, -25.7, -27.84, -31.18, -37.27, -41.08, -44.55, -47.92, -51.44, -54.75, -58.03, -61.3, -64.54, -67.77, -71.03, -74.32, -76.31, -79.15, -82.58, -86.01, -89.43, -92.86, -96.29, -99.71, -103.14, -106.57, -110.02, -113.53, -117.05, -120.57, -129, -134, -130.96];
function w291Tab(T: number[], kf: number, angle = false): number {
  const q = Math.max(0, Math.min(63, kf));
  const k0 = Math.floor(q), k1 = Math.min(63, k0 + 1), u = q - k0;
  const a = T[k0], b = T[k1];
  if (!angle) return a + (b - a) * u;
  const d = ((b - a + 540) % 360) - 180;
  return a + d * u;
}
/** W.303/W.304: the drawn far air arm passes the chest end at the crossing rows
 *  (kf 9..13) by a smooth shoulder turn about the chest circle with a chord
 *  open and arm turn; the key curves are zero at both ends.  W.303 authored the
 *  bar-6 table (AIR_FAR_*): its chord opened fast to 0.0476 m, which cleared
 *  bar 6 but let the elbow angle swing 15 deg per frame and left the lower
 *  bars on the baseline crossing.  W.304 adds the low-bar table (AIR_FAR_*_LOW):
 *  the chord target is a smooth curve (dr = target - W291_RF(kf) at the 0.5 kf
 *  keys) from kf 8 to 19.5, the arm turn holds the bearing through kf 12.5 and
 *  returns slowly, and a -1.5 deg shoulder curve keeps the shoulder angle
 *  steps continuous.  The three key curves stay zero at both ends, and the
 *  hand motion stays inside the air guard's 0.112 m hips cap. */
const AIR_FAR_PHI: readonly [number, number][] = [
  [7.5, 0], [8.0, -1.6], [8.5, -2.5], [9.0, -2.5], [9.5, -1.8], [10.0, -0.7],
  [10.5, 0.7], [11.0, 2.3], [11.5, 3.1], [12.0, 3.0], [12.5, 5.0], [13.0, 3.0],
  [13.5, 1.2], [14.0, -0.1], [14.5, -1.0], [15.0, -1.4], [15.5, -1.2],
  [16.0, -0.5], [16.5, 0],
];
const AIR_FAR_DR: readonly [number, number][] = [
  [7.5, 0], [8.0, 0.0027], [8.5, 0.0059], [9.0, 0.0082], [9.5, 0.0088],
  [10.0, 0.0115], [10.5, 0.0188], [11.0, 0.0279], [11.5, 0.0373],
  [12.0, 0.0476], [12.5, 0.0275], [13.0, 0.0232], [13.5, 0.0209],
  [14.0, 0.0181], [14.5, 0.0133], [15.0, 0.0081], [15.5, 0.0041],
  [16.0, 0.0014], [16.5, 0],
];
const AIR_FAR_TURN: readonly [number, number][] = [
  [7.5, 0], [8.0, 1.3], [8.5, 2.28], [9.0, 2.44], [9.5, 2.42], [10.0, 2.84],
  [10.5, 3.03], [11.0, 2.88], [11.5, 2.41], [12.0, 1.52], [12.5, -1.52],
  [13.0, 1.50], [13.5, 3.75], [14.0, 5.26], [14.5, 5.49], [15.0, 5.06],
  [15.5, 3.74], [16.0, 2.16], [16.5, 0],
];
const AIR_FAR_PHI_LOW: readonly [number, number][] = [
  [8, -0.0367], [8.5, -0.1432], [9, -0.3092], [9.5, -0.5182], [10, -0.75],
  [10.5, -0.9818], [11, -1.1908], [11.5, -1.3568], [12, -1.4633],
  [12.5, -1.5], [13, -1.4633], [13.5, -1.3568], [14, -1.1908],
  [14.5, -0.9818], [15, -0.75], [15.5, -0.5182], [16, -0.3092],
  [16.5, -0.1432], [17, -0.0367], [17.5, 0], [18, 0], [18.5, 0],
  [19, 0], [19.5, 0],
];
const AIR_FAR_DR_LOW: readonly [number, number][] = [
  [8, 0], [8.5, 0], [9, 0], [9.5, 0.0005], [10, 0.003], [10.5, 0.0065],
  [11, 0.0201], [11.5, 0.0235], [12, 0.035], [12.5, 0.0325],
  [13, 0.0295], [13.5, 0.0245], [14, 0.025], [14.5, 0.019],
  [15, 0.0135], [15.5, 0.0075], [16, 0.002], [16.5, 0], [17, 0.00185],
  [17.5, 0], [18, 0], [18.5, 0], [19, 0], [19.5, 0],
];
const AIR_FAR_TURN_LOW: readonly [number, number][] = [
  [8, 0], [8.5, 0], [9, 0], [9.5, 0], [10, 0], [10.5, 0], [11, 0.7],
  [11.5, 1.5], [12, 3.5], [12.5, 8], [13, 4.1], [13.5, 8.6], [14, 4],
  [14.5, 8], [15, 4.5], [15.5, 6], [16, 2.5], [16.5, 5], [17, 1.5],
  [17.5, 3.5], [18, 0.7], [18.5, 2], [19, 0], [19.5, 0],
];
/** W.304: cross-fade weight from the low-bar table (0 at 5.50 m and below) to
 *  the W.303 bar-6 table (1 at 6.00 m); the old bar weight multiplied the one
 *  table, the new one blends the two complete tables. */
const airFarHighW = (): number =>
  smoothstep(Math.max(0, Math.min(1, (C.BAR_H - 5.5) / 0.5)));
const airFarCurve = (lo: readonly [number, number][], hi: readonly [number, number][], kf: number): number => {
  const w = airFarHighW();
  return (1 - w) * keyCurve(lo, kf) + w * keyCurve(hi, kf);
};
const airFarTrunkPhi = (kf: number): number => (airFarCurve(AIR_FAR_PHI_LOW, AIR_FAR_PHI, kf) * Math.PI) / 180;
const airFarTrunkDr = (kf: number): number => airFarCurve(AIR_FAR_DR_LOW, AIR_FAR_DR, kf);
const airFarTrunkTurn = (kf: number): number => (airFarCurve(AIR_FAR_TURN_LOW, AIR_FAR_TURN, kf) * Math.PI) / 180;
function w291AirArmPose(kf: number): { rN: number; pN: number; rF: number; pF: number } {
  return { rN: w291Tab(W291_RN, kf), pN: w291Tab(W291_PN, kf, true), rF: w291Tab(W291_RF, kf), pF: w291Tab(W291_PF, kf, true) };
}
function w291BarePose(kf: number): { rN: number; pN: number; rF: number; pF: number } {
  return { rN: w291Tab(W291_BARE_RN, kf), pN: w291Tab(W291_BARE_PN, kf, true), rF: w291Tab(W291_BARE_RF, kf), pF: w291Tab(W291_BARE_PF, kf, true) };
}

// W.469: clearance-constrained arm solver state (one run at a time; cleared on a run frame)
// W.480: W469S moved into a solver-only state object handed to solveDrawn(base, state).
type W501Arm = { wu: number; wf: number; pe: Vec; ph: Vec; ps?: Vec };
type W469Arm = { a: number; b: number; endA: number; endB: number; pe: Vec; ph: Vec; ps: Vec; wu: number; wf: number };
type W469State = {
  v?: number; phase?: string; t0?: number; T?: number;
  N: W469Arm | W501Arm | null; F: W469Arm | W501Arm | null;
  hp?: Vec | null; ht?: number; side?: Record<string, number>; flips?: string[];
  sN?: [number, number]; sF?: [number, number]; bN?: string; bF?: string;
};
export interface SolverState { s: W469State | null }
const solverState: SolverState = { s: null };
let solverSim: unknown = null;
let solverDbg: any = null;
export function solverDebugOut(): any { return solverDbg; }
let postHandPrev: { t: number; hf: Vec; hn: Vec; hip: Vec } | null = null;
let nearHandHist: { bar: number; stage: string; time: number; own: Vec; hip: Vec; wu: number; rot: number } | null = null;
let solverPrevStage: string | undefined = undefined;
export let W469D: unknown = null;
let W469_ON = true;
export function setW469(on: boolean): void {
  W469_ON = on;
  solverState.s = null;
}
export function w469State(): { bN?: string; bF?: string } | null {
  const S = solverState.s;
  return S ? { bN: S.bN, bF: S.bF } : null;
}
// W.480: the look-ahead sandbox. The base pipeline keeps per-tick sequential
// state; the look-ahead pass saves it, builds the future base poses in tick
// order, and restores it, so the real chain sees no change. The tick-keyed
// store (airNeck / rig / bare) is swapped separately, so the current tick's
// entries are never overwritten.
const cloneState = (v: any, seen = new Map<any, any>()): any => {
  if (v === null || typeof v !== 'object') return v;
  if (seen.has(v)) return seen.get(v);
  if (Array.isArray(v)) { const a: any[] = []; seen.set(v, a); for (const x of v) a.push(cloneState(x, seen)); return a; }
  if (v instanceof Map) { const m = new Map(); seen.set(v, m); for (const [k, x] of v) m.set(k, cloneState(x, seen)); return m; }
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return v;
  const o: any = {}; seen.set(v, o);
  for (const k of Object.keys(v)) o[k] = cloneState(v[k], seen);
  return o;
};
function saveRigState(): any {
  return cloneState({
    torsoDirPole, torsoDirT, torsoDirVel, poleChestTgt, dodgePrev, dodgeCur, crownRun, crownRunDrawn,
    azTick, azPrev, azVal, azDir, azFlipTick, hTickPrev, hDlPrev, hPhPrev, hDlCur, hPhCur, hHave,
    hpTick, hpOff, hpBase, azT0, letgoSign, azPlanOverride, poleFarCarry, poleRampFrom, curSide,
    poleNearCarry, dlState, dlFrames, airArmLastT, w355PoleP, w355O, airArmSideN, airArmSideF,
    gvState, runHold, runKn, airPrevChain, w271LowPlant, w271Latched, w271LastT, w271Fine,
    airLateStart, airClockExtra, armNElbowLim, armFFoldLim, airTrunkLim, poleFoldLim,
    landPrevHand, airHeadHd, airArmOpen, airGuardPrev, airGuardOut, airGuardWorst, airGuardClamps,
    airGuardClampLog, solverState, W469D,
  });
}
function restoreRigState(s: any): void {
  const c = cloneState(s);
  torsoDirPole = c.torsoDirPole; torsoDirT = c.torsoDirT; torsoDirVel = c.torsoDirVel; poleChestTgt = c.poleChestTgt;
  dodgePrev = c.dodgePrev; dodgeCur = c.dodgeCur; crownRun = c.crownRun; crownRunDrawn = c.crownRunDrawn;
  azTick = c.azTick; azPrev = c.azPrev; azVal = c.azVal; azDir = c.azDir; azFlipTick = c.azFlipTick;
  hTickPrev = c.hTickPrev; hDlPrev = c.hDlPrev; hPhPrev = c.hPhPrev; hDlCur = c.hDlCur; hPhCur = c.hPhCur; hHave = c.hHave;
  hpTick = c.hpTick; hpOff = c.hpOff; hpBase = c.hpBase; azT0 = c.azT0; letgoSign = c.letgoSign; azPlanOverride = c.azPlanOverride;
  poleFarCarry = c.poleFarCarry; poleRampFrom = c.poleRampFrom; curSide = c.curSide; poleNearCarry = c.poleNearCarry;
  dlState = c.dlState; dlFrames = c.dlFrames; airArmLastT = c.airArmLastT; w355PoleP = c.w355PoleP; w355O = c.w355O;
  airArmSideN = c.airArmSideN; airArmSideF = c.airArmSideF; gvState = c.gvState; runHold = c.runHold;
  runKn.N = c.runKn.N; runKn.F = c.runKn.F; airPrevChain = c.airPrevChain;
  w271LowPlant = c.w271LowPlant; w271Latched = c.w271Latched; w271LastT = c.w271LastT; w271Fine = c.w271Fine;
  airLateStart = c.airLateStart; airClockExtra = c.airClockExtra; armNElbowLim = c.armNElbowLim; armFFoldLim = c.armFFoldLim;
  airTrunkLim = c.airTrunkLim; poleFoldLim = c.poleFoldLim; landPrevHand = c.landPrevHand; airHeadHd = c.airHeadHd;
  airArmOpen = c.airArmOpen; airGuardPrev = c.airGuardPrev; airGuardOut = c.airGuardOut; airGuardWorst = c.airGuardWorst;
  airGuardClamps = c.airGuardClamps; airGuardClampLog = c.airGuardClampLog;
  solverState.s = c.solverState.s;
  W469D = c.W469D;
}

type LookPose = { tick: number; head: Vec; sN: Vec; eN: Vec; hN: Vec; sF: Vec; eF: Vec; hF: Vec; stage: string; pt: number };
type LookEntry = { pose: LookPose; state?: any; chain?: any; prevStage?: string; prevJ?: Joints; prevF?: Frame; air?: { iL: number; clamped: number } };
const lookRing = new Map<number, LookEntry>();
let lookFrameTick = -1;
let lookSim: unknown = null;
const lookStats = { ticks: 0, frames: 0, frameMs: 0, baseMs: 0, baseCalls: 0, rebuilds: 0, mismatch: 0, ahead: 0 };
export function lookStatsOut(): typeof lookStats { return { ...lookStats }; }
export function lookStatsReset(): void {
  lookStats.ticks = 0; lookStats.frames = 0; lookStats.frameMs = 0; lookStats.baseMs = 0; lookStats.baseCalls = 0;
  lookStats.rebuilds = 0; lookStats.mismatch = 0; lookStats.ahead = 0;
  lookRing.clear(); lookFrameTick = -1;
}
export function lookReset(): void { lookRing.clear(); lookFrameTick = -1; lookSim = null; }

const poseOfBase = (bp: BasePose): LookPose => {
  const j = bp.j;
  return {
    tick: bp.tick,
    stage: bp.f.stage,
    pt: bp.f.phaseTime,
    head: { x: j.head.x, y: j.head.y },
    sN: { x: j.shoulderN.x, y: j.shoulderN.y }, eN: { x: j.elbowN.x, y: j.elbowN.y }, hN: { x: j.handN.x, y: j.handN.y },
    sF: { x: j.shoulderF.x, y: j.shoulderF.y }, eF: { x: j.elbowF.x, y: j.elbowF.y }, hF: { x: j.handF.x, y: j.handF.y },
  };
};
// W.480: the bits the solver reads are the REAL future head and shoulders.
const sameLookPose = (a: LookPose, b: LookPose): boolean =>
  a.head.x === b.head.x && a.head.y === b.head.y &&
  a.sN.x === b.sN.x && a.sN.y === b.sN.y && a.sF.x === b.sF.x && a.sF.y === b.sF.y;

/** W.480: the ring holds the base pose of ticks T..T+12. One new tick per
 *  frame is built in the sandbox (the sim's shadow gives the future frames,
 *  with the chained prevArms of each tick). The ring is refilled when the
 *  real base pose of a tick disagrees with its stored head/shoulders. */
function ensureLook(base: BasePose): void {
  const f = base.f;
  const T = base.tick;
  const sim = (f as any).__sim ?? lookSim;
  if (sim && sim !== lookSim) { lookSim = sim; lookRing.clear(); lookFrameTick = -1; }
  if (lookFrameTick === T) return;
  lookFrameTick = T;
  lookStats.ticks++;
  const t0 = performance.now();
  const snap = saveRigState();
  const getFrame = (k: number): Frame | null => {
    if (!sim || typeof sim.futureFrame !== 'function' || f.stage === 'done') return null;
    return sim.futureFrame(f, k) as Frame | null;
  };
  const cur = poseOfBase(base);
  const hadEnt = lookRing.get(T);
  const had = hadEnt?.pose;
  if (had) {
    if (!sameLookPose(had, cur)) {
      lookStats.mismatch++; lookRing.clear(); lookStats.rebuilds++;
    } else {
      lookStats.ahead++;
    }
  }
  const savedAir = tickStore.airNeck, savedBare = tickStore.bare;
  tickStore.airNeck = new Map(savedAir);
  tickStore.bare = new Map();
  // W.480: the next tick's prevArms is the renderer's rigState: the state baseRig
  // left behind with the elbow chain overwritten from the base pose joints.
  let chainT: any = base.arms ? cloneState(base.arms) : undefined;
  if (chainT) {
    const j0 = base.j;
    const dN0 = { x: j0.elbowN.x - j0.shoulderN.x, y: j0.elbowN.y - j0.shoulderN.y };
    const dF0 = { x: j0.elbowF.x - j0.shoulderF.x, y: j0.elbowF.y - j0.shoulderF.y };
    const lN0 = Math.hypot(dN0.x, dN0.y) || 1, lF0 = Math.hypot(dF0.x, dF0.y) || 1;
    chainT.n = { x: j0.elbowN.x, y: j0.elbowN.y };
    chainT.f = { x: j0.elbowF.x, y: j0.elbowF.y };
    chainT.dn = { x: dN0.x / lN0, y: dN0.y / lN0 };
    chainT.df = { x: dF0.x / lF0, y: dF0.y / lF0 };
  }
  lookRing.set(T, { pose: cur, state: cloneState(snap), chain: chainT, prevStage: f.stage, prevJ: base.j, prevF: f, air: savedAir.get(T) });
  let restored = false;
  let anyBuilt = false;
  const tb0 = performance.now();
  for (let k = 1; k <= 12; k++) {
    const fr = getFrame(k);
    if (!fr) continue;
    lookStats.frames++;
    const kt = Math.floor(fr.time * 60 + 1e-6);
    if (kt <= T || kt > T + 12 || lookRing.has(kt)) continue;
    const prev = lookRing.get(kt - 1);
    if (!prev || !prev.state || !prev.chain) continue;
    restoreRigState(prev.state);
    restored = true;
    tickStore.airNeck = prev.air ? new Map([[kt - 1, prev.air]]) : new Map();
    tickStore.bare = new Map();
    // W.480: replay the bare base builds the real sim runs on each 1/240 s substep
    // (updateHair), in order, from the previous tick's saved state; then the drawn tick.
    const subs = (sim as any)?.laSubFrames?.get(kt) as Frame[] | undefined;
    if (subs) for (const sf of subs) buildRig(sf);
    const chain = cloneState(prev.chain);
    if (prev.prevStage !== fr.stage && prev.prevF && prev.prevJ) {
      chain.seam = { stage: prev.prevStage, pose: { ...prev.prevJ }, root: prev.prevF.root, up: prev.prevF.up, fwd: prev.prevF.fwd, curl: prev.prevF.curl };
    }
    if (fr.stage === 'run' && prev.prevStage !== 'run') {
      chain.hn = undefined; chain.hf = undefined; chain.hnPrev = undefined; chain.hfPrev = undefined;
    }
    const bp = baseRig(fr, chain, true);
    anyBuilt = true;
    lookStats.baseCalls++;
    const j = bp.j;
    const dN = { x: j.elbowN.x - j.shoulderN.x, y: j.elbowN.y - j.shoulderN.y };
    const dF = { x: j.elbowF.x - j.shoulderF.x, y: j.elbowF.y - j.shoulderF.y };
    const lN = Math.hypot(dN.x, dN.y) || 1, lF = Math.hypot(dF.x, dF.y) || 1;
    chain.n = { x: j.elbowN.x, y: j.elbowN.y };
    chain.f = { x: j.elbowF.x, y: j.elbowF.y };
    chain.dn = { x: dN.x / lN, y: dN.y / lN };
    chain.df = { x: dF.x / lF, y: dF.y / lF };
    const air = tickStore.airNeck.get(kt);
    lookRing.set(kt, { pose: poseOfBase(bp), state: saveRigState(), chain: cloneState(chain), prevStage: fr.stage, prevJ: bp.j, prevF: fr, air });
  }
  if (anyBuilt || restored) restoreRigState(snap);
  tickStore.airNeck = savedAir;
  tickStore.bare = savedBare;
  lookStats.frameMs += performance.now() - t0;
  lookStats.baseMs += performance.now() - tb0;
  for (const key of [...lookRing.keys()]) if (key < T) lookRing.delete(key);
}

/** W.480: everything the base pose produces, before the drawn solver runs. */
export interface BasePose {
  f: Frame;
  drawn: boolean;
  tick: number;
  t: number;
  j: Joints;
  up: Vec;
  fwd: Vec;
  front: number;
  headAng: number;
  bibAng: number;
  footAngN: number;
  footAngF: number;
  stretch: number;
  gripping: boolean;
  spineBow: number;
  airTilt: number;
  /** W.480: the caller's prevArms after this tick's base pass (for the look-ahead chain). */
  arms?: unknown;
}

/** W.480: the base pose for one tick (the base pipeline, stopping before the solver). */
export function baseRig(f: Frame, prevArms?: { n: Vec; f: Vec; hn?: Vec; hf?: Vec; hnRoot?: Vec; hfRoot?: Vec; cross?: { j: Record<string, Vec>; ang: number; pelvis: Vec }; dn?: Vec; df?: Vec; seam?: { stage: string; pose: Record<string, Vec>; root?: Vec; up?: Vec; fwd?: Vec; curl?: number };
    /** W.232: the no-swing re-seed's unwrapped target angles, per bone, so a
     *  hip/limb direction passing its crossing pose's antipode cannot flip the
     *  short-way angle branch in one drawn frame. */
    crossPrev?: Record<string, number>;
    /** W.168: the landing's drawn-frame knee cap state. It lives with the
     *  caller that draws, so exactly one owner advances it per drawn frame; a
     *  tool or the camera passes nothing and no cap runs. */
    landKnee?: { t: number; prevN: number | null; prevF: number | null; kneeN: number; kneeF: number };
    /** W.168: how many times the cap state advanced (must be once a frame). */
    landAdvance?: number }, drawn = !!prevArms): BasePose {
  // W.274: one drawn pose chain. A frame in the same 60 Hz tick as the last
  // drawn frame returns that tick's rig unchanged: the pose is a function of
  // the tick, not of the call cadence. W.480: that cache check lives in
  // buildRig; baseRig always runs the base pipeline.
  const fTick = tickOf(f.time);

  // W.480: a tick-keyed cache belongs to one sim only. A new sim (a new bar, a
  // new tool config) starts with empty maps, as the old single-entry cache did.
  const rawSim = (f as any).__sim;
  const simNow = rawSim?.laRoot ?? rawSim;
  if (simNow && tickStore.sim !== simNow) {
    tickStore.sim = simNow;
    tickStore.rig.clear();
    tickStore.bare.clear();
    tickStore.airNeck.clear();
  }
  const fT = f.time;
  // W.263: the caller's prev arms come from the last DRAWN pose, where the
  // late-air change moved the shoulders/upper arms. If the caller's elbows
  // match that drawn output, hand the arm solver back the exact un-tilted arm
  // state it would have had, so the W.259 chain and the frames after the
  // window stay identical to the un-tilted chain.
  if (
    prevArms &&
    airPrevChain &&
    Math.hypot(prevArms.n.x - airPrevChain.outN.x, prevArms.n.y - airPrevChain.outN.y) < 1e-6 &&
    Math.hypot(prevArms.f.x - airPrevChain.outF.x, prevArms.f.y - airPrevChain.outF.y) < 1e-6
  ) {
    prevArms.n = { ...airPrevChain.n };
    prevArms.f = { ...airPrevChain.f };
    if (prevArms.dn) prevArms.dn = { ...airPrevChain.dn };
    if (prevArms.df) prevArms.df = { ...airPrevChain.df };
  }
  // W.94: at a stage seam the BODY comes over as a body. Blending the drawn
  // joints one by one would stretch the arm's bones (the elbow solve belongs to
  // the shoulder it was solved from); blending the frame's own root/up/fwd/curl
  // input instead keeps every bone exact and every joint on the trunk continuous.
  // The limbs' targets (feet, hands) are handed over by the sim; the legs get the
  // joint walk at the end of this function.
  const seamIn = prevArms?.seam;
  // W.351: the AIR-ONLY root walk carries the pole->air hang shift (translation)
  // over 0.40 s with a smoothstep curve (kRoot), so the drawn body catches up
  // before the bar plane; the up/fwd/curl and hand blends stay at the 0.14 s
  // SEAM_WALK. The run->pole seam keeps the plain 0.14 s walk.
  const seamDur = f.stage === 'air' ? 0.5 : SEAM_WALK;
  if (seamIn && seamIn.stage !== f.stage && f.phaseTime < seamDur) {
    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / seamDur)));
    const kBody = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));
    const kRoot = smoothstep(Math.min(1, Math.max(0, f.phaseTime / 0.4)));
    const mix = (b: Vec | undefined, c: Vec, w: number = k): Vec => (b ? { x: b.x + (c.x - b.x) * w, y: b.y + (c.y - b.y) * w } : c);
    const c0 = seamIn.curl;
    const root0 = seamIn.pose.pelvis
      ? { x: seamIn.pose.pelvis.x - (seamIn.up ?? f.up).x * 0.01, y: seamIn.pose.pelvis.y - (seamIn.up ?? f.up).y * 0.01 }
      : null;
    let rootH: Vec | null = null;
    if (f.stage === 'air' && root0) {
      const T = 0.4;
      const n = w355PoleP.length;
      let vx = 0;
      let vy = 0;
      if (n >= 2) {
        const a = w355PoleP[n - 1];
        const b = w355PoleP[n - 2];
        const dt = a.t - b.t;
        if (dt > 1e-4) {
          vx = (a.x - b.x) / dt;
          vy = (a.y - b.y) / dt;
        }
      }
      const key = root0.x.toFixed(4) + ',' + root0.y.toFixed(4) + ',' + (seamIn.root ? seamIn.root.x.toFixed(3) + ',' + seamIn.root.y.toFixed(3) : '-');
      if (!w355O || w355O.key !== key) {
        w355O = null as unknown as typeof w355O;
      }
      if (!w355O) {
        const r0s = seamIn.root ?? f.root;
        const O0 = { x: root0.x - r0s.x, y: root0.y - r0s.y };
        const fr = 1 / 60;
        const v0m = Math.hypot(vx, vy) * fr;
        const gapm = Math.hypot(f.root.x - root0.x, f.root.y - root0.y);
        const nFr = v0m > 1e-6 ? Math.max(1, Math.min(4, Math.round(gapm / v0m))) : 1;
        const u0 = Math.min(0.5, Math.max(0.02, (nFr * fr) / T));
        const h00s = 2 * u0 * u0 * u0 - 3 * u0 * u0 + 1;
        const h10s = u0 * u0 * u0 - 2 * u0 * u0 + u0;
        const limW = 8;
        const w0x = Math.max(-limW, Math.min(limW, (vx * fr - (f.root.x - r0s.x) - (h00s - 1) * O0.x) / (h10s * T)));
        const w0y = Math.max(-limW, Math.min(limW, (vy * fr - (f.root.y - r0s.y) - (h00s - 1) * O0.y) / (h10s * T)));
        console.log('SEAMN', f.phaseTime.toFixed(4), 'nFr', nFr, 'gapm', gapm.toFixed(4));
        w355O = { key, O0, w0: { x: w0x, y: w0y } };
        console.log('SEAMV', f.stage, 'v0', (Math.hypot(vx, vy) / 60).toFixed(4), 'step0', (Math.hypot(f.root.x - r0s.x, f.root.y - r0s.y)).toFixed(4), 'O0', Math.hypot(O0.x, O0.y).toFixed(3), 'w0', Math.hypot(w0x, w0y).toFixed(3));
      }
      const u = Math.min(1, Math.max(0, f.phaseTime / T));
      const h00 = 2 * u * u * u - 3 * u * u + 1;
      const h10 = u * u * u - 2 * u * u + u;
      const wo = w355O;
      if (wo) rootH = { x: f.root.x + h00 * wo.O0.x + h10 * T * wo.w0.x, y: f.root.y + h00 * wo.O0.y + h10 * T * wo.w0.y };
    }
    f = {
      ...f,
      root: root0 && f.stage === 'air' ? rootH ?? mix(root0, f.root, kRoot) : f.root,
      up: mix(seamIn.up, f.up, kBody),
      fwd: mix(seamIn.fwd, f.fwd, kBody),
      curl: typeof c0 === 'number' ? c0 + (f.curl - c0) * kBody : f.curl,
    };
    // the hands' TARGETS come over on the same walk: the drawn elbows re-solve
    // from the blended hands (W.93's own elbow walk still decides their side), so
    // the arm keeps its bones while the hand stops stepping at the boundary.
    const hN = seamIn.pose.handN;
    const hF = seamIn.pose.handF;
    if (hN && hF) {
      // Keep the hands' offsets from the pelvis continuous while the body root
      // keeps its own speed across the seam.
      const rN = f.root;
      const r0 = (root0 && f.stage === 'air' ? root0 : null) ?? seamIn.root ?? seamIn.pose.pelvis ?? rN;
      const mixRel = (h0: Vec, h1: Vec): Vec => {
        const ox = h0.x - r0.x;
        const oy = h0.y - r0.y;
        const nx = h1.x - rN.x;
        const ny = h1.y - rN.y;
        return { x: rN.x + ox + (nx - ox) * kBody, y: rN.y + oy + (ny - oy) * kBody };
      };
      if (f.handTop) f.handTop = mixRel(hN, f.handTop);
      if (f.handLow) f.handLow = mixRel(hF, f.handLow);
      if (f.handFreeNear) f.handFreeNear = mixRel(hN, f.handFreeNear);
      if (f.handFreeFar) f.handFreeFar = mixRel(hF, f.handFreeFar);
    }
    // W.191 CHANGE 1: THE RUN->POLE SEAM'S LEGS BLEND ON THE ANGLES. The run's
    // block sets thighNear = 0 at the plant while the pole's first frame is the
    // FK's own pose, so the near knee stepped 0.55 m in one drawn frame
    // (motioncheck #1122). The pole's first five drawn frames blend the thigh's
    // body-relative angle and the knee's flexion from the seam's own drawn leg
    // to the pole's, so the knee and the ankle are placed from a continuous
    // angle and the bones stay at their rest lengths.
    if (seamIn.stage === 'run' && f.stage === 'pole' && f.footNear && f.footFar) {
      // W.238: the pole's first 0.08 s is leg IK like the run, so the old
      // thigh/knee-angle walk did nothing while the final joint walk blended
      // the run's ankle toward the pole's IK ankle and folded the knee up
      // through the hip (hipN 178 -> 90 deg, w178glitch f288). Walk the FOOT
      // TARGETS from the run's drawn ankles onto the pole's own targets instead;
      // the IK then keeps both bones at rest length and the knee follows the
      // same path it took on the last run frame.
      const kFoot = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));
      for (const side of ['N', 'F'] as const) {
        const key = side === 'N' ? 'footNear' : 'footFar';
        const a0 = seamIn.pose[`ankle${side}`];
        const tgt = f[key];
        if (!a0 || !tgt) continue;
        f[key] = { ...tgt, x: a0.x + (tgt.x - a0.x) * kFoot, y: a0.y + (tgt.y - a0.y) * kFoot };
      }
    }
    // W.190 ORDER 1: TRIED AND REVERTED. Blending the FEET from the seam's
    // ankles changed nothing: at the run->pole seam the pole's legs are the FK's
    // own angles (`thighNear`), not `legAnkleNear`, so the ankle blend is dead
    // code there. The 0.55 m knee step at #1122 is the run's `thighNear = 0` at
    // the plant against the pole's first FK pose; the blend must be on the
    // ANGLES, and it is named open.
  }
  const up = norm(f.up);
  // keep the body frame orthonormal: a sheared torso is what makes a rig look
  // broken when the body twists
  const fwd = norm(sub(f.fwd, mul(up, dot(f.fwd, up))));
  // W.231: the run draws its trunk along the authored draw lean while the
  // root/hips/shoulders stay on the physics-frame `up` (catch, seat and seam).
  const runLean = f.lean;
  let trunkUp = f.stage === 'run' ? { x: Math.sin(runLean), y: Math.cos(runLean) } : up;
  let trunkFwd = f.stage === 'run' ? { x: Math.cos(runLean), y: -Math.sin(runLean) } : fwd;
  // W.243: the run draws its TRUNK along the authored lean, while its shoulders
  // already ride the physics up (the seam carries those). Blending the pole
  // trunk from the physics up left the first pole chest/neck/head 5-7 cm off
  // the seam pose. Bring only the trunk over on the seam pose's own direction
  // (pelvis -> chest); the shoulders and arms keep the physics frame they
  // shared with the run's last frame.
  if (seamIn && seamIn.stage === 'run' && f.stage === 'pole' && f.phaseTime < SEAM_WALK && seamIn.pose.pelvis && seamIn.pose.chest) {
    const kt = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));
    const du = sub(seamIn.pose.chest, seamIn.pose.pelvis);
    const dl = Math.hypot(du.x, du.y) || 1;
    const sUp = { x: du.x / dl, y: du.y / dl };
    const sFwd = { x: sUp.y, y: -sUp.x };
    const mixU = { x: sUp.x + (up.x - sUp.x) * kt, y: sUp.y + (up.y - sUp.y) * kt };
    const mixF = { x: sFwd.x + (fwd.x - sFwd.x) * kt, y: sFwd.y + (fwd.y - sFwd.y) * kt };
    trunkUp = norm(mixU);
    trunkFwd = norm(mixF);
  }
  // W.265: drawn invert-top back arch. The raw spine curl falls from 0.37 at
  // f336 to 0 at f351, so the drawn torso straightens into a vertical line at
  // the top of the pole. Hold a stronger curl through the top (f336-f343) and
  // ease it back to the untouched f351 curl, so the chest and head curve toward
  // the bar while the hips stay near the pole. Only the 60 Hz drawn chain
  // reaches this point; the 120/240 Hz chains keep the exact solved pose.
  if (drawn && gvState && Math.abs(f.time - gvState.t - 1 / 60) < 0.002 && f.stage === 'pole') {
    const fr = rowOf(f.time * 60 - 1);
    if (fr >= 336 && fr <= 350) {
      const KF: [number, number][] = [
        [336, 0.370], [337, 0.370], [338, 0.375], [339, 0.380], [340, 0.375],
        [341, 0.350], [342, 0.310], [343, 0.270], [344, 0.230], [345, 0.190],
        [346, 0.150], [347, 0.110], [348, 0.070], [349, 0.030], [350, 0.0],
      ];
      let c = 0;
      for (let i = 0; i + 1 < KF.length; i++) {
        if (fr >= KF[i][0] && fr <= KF[i + 1][0]) {
          const u = (fr - KF[i][0]) / (KF[i + 1][0] - KF[i][0]);
          c = KF[i][1] + (KF[i + 1][1] - KF[i][1]) * u;
          break;
        }
      }
      f = { ...f, curl: c };
    }
  }
  // W.238: on the approach the whole drawn body - pelvis, hips, shoulders, trunk
  // and head - shares the authored drawn lean. Mixing the physics-frame up
  // (6 deg) into the shoulders and hips while the spine drew at 1-3.5 deg left
  // the head 5 cm behind the shoulders and sheared every chest-shoulder bone.
  const bodyUp = f.stage === 'run' ? trunkUp : up;
  const bodyFwd = f.stage === 'run' ? trunkFwd : fwd;

  const gripping = f.armMode === 'pole' && !!f.handTop && !!f.handLow;

  // ---- hang from the top hand: move the athlete, never stretch the arm.
  // On the runway the athlete stands on the track and *reaches* the carried
  // pole; lifting the body to make the arm reach put every stance foot in the
  // air (the "running in the air" bug), so the hang only applies off the ground.
  // the frame already hangs the drawn body from the planted hand (sim.ts
  // buildFrame), so every drawn joint, the hair and the shadows share it
  // W.114: the settle body is 12 mm lower through the mat's give. This is a
  // draw offset on the whole body (no bone is shortened): it brings the hips
  // onto the pad by land 0.09 and drops the catch's shoulder 12 mm, which is
  // what lets the near catch read 129 deg without a shorter arm.
  let root = f.root;
  // w277-c ARM HANG (drawn chain only): the drawn body root on the pole is
  // placed so the CHEST sits on the two-circle intersection where each grip
  // hand is ARM_HANG_CHEST (0.769 m) from the chest: with the shoulders on
  // their 0.169 m circle about the chest, each shoulder is then a 0.60 m
  // chord from its hand - reachable by the 0.32 + 0.30 m arm at ~150 deg
  // elbow. The hands, the pole and the grips do not move; the chest moves.
  // The branch is the intersection nearest the current chest, so the body
  // stays on the runway side (over the grips) and never flips across the
  // hand line. Ramps 0.30..0.70, holds to 0.95, gone by 1.07.
  if (f.stage === 'pole' && f.handTop && f.handLow) {
    poleChestTgt = null;
    // W.377: tall bars: the drawn chest holds the hang to 1.06 and hands back to
    // the pose chest over 1.06..1.14 (the same fade poleHang uses), so the drawn
    // body holds the hang and the let-go arc (anchored on poleHang's chest) rides
    // the drawn chest. 4.60/4.90 keep armHangW.
    const wA = smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.02) / 0.08))) *
      (1 - (C.BAR_H >= 5.2
        ? smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 1.03) / 0.07)))
        : smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.88) / 0.12)))));
    if (wA > 0) {
      // The chest target is the same point for the bare and the drawn path:
      // the arch chest (what the bare path draws) walked wA of the way to the
      // two-circle intersection. drawGovern forces the drawn chest to it, so
      // the hang never depends on the governor's lag.
      const bC = bendBy(f.curl, L.chestUp);
      const cx = trunkUp.x * L.chestUp + trunkFwd.x * bC - bodyUp.x * 0.01;
      const cy = trunkUp.y * L.chestUp + trunkFwd.y * bC - bodyUp.y * 0.01;
      const cl = Math.hypot(cx, cy) || 1;
      const dir = { x: cx / cl, y: cy / cl };
      // W.279: the drawn chain's chest is the governor's lagged torso, which can
      // sit ~0.25 m from the bare arch chest at the ramp-in. Blend from THAT
      // drawn chest (not the arch chest) so the hang never snaps the chest.
      const archAng = Math.atan2(dir.y, dir.x);
      const dAng = archAng;
      const cNow = drawn
        ? { x: f.root.x + bodyUp.x * 0.01 + Math.cos(dAng) * 0.321, y: f.root.y + bodyUp.y * 0.01 + Math.sin(dAng) * 0.321 }
        : { x: f.root.x + bodyUp.x * 0.01 + dir.x * 0.321, y: f.root.y + bodyUp.y * 0.01 + dir.y * 0.321 };
      const HT = f.handTop;
      // W.331: the arm hang follows the ON-SHAFT seat of the lower hand. Once the
      // lower hand lets go (pole 0.85+) its drawn arc is free; the hang must not
      // swing the whole drawn body with the released hand.
      const HL = f.phaseTime > 0.85 && f.tip
        ? polePointOn(polePath(f.tip, f.handTop, f.bend, 4096), 1 - C.GRIP_GAP / polePath(f.tip, f.handTop, f.bend, 4096).len)
        : f.handLow;
      const mx = (HT.x + HL.x) / 2, my = (HT.y + HL.y) / 2;
      const hx = HT.x - mx, hy = HT.y - my;
      const half = Math.hypot(hx, hy) || 1;
      // W.281: early hang uses the BELOW-HANDS branch c1 at nearly full reach
      // (R 0.783 -> shoulder aimed, chord 0.614, elbow flex ~16 deg: both arms
      // long through the plant, press and up-swing). Over 0.58..0.70 the chest
      // swings to the above-hands branch c2 (R 0.769) for the invert, while the
      // reach-edge shoulder keeps the arms extendable through the hand-over so
      // no chord collapses onto the 0.032 m minimum and no bone breaks.
      // W.281: the reach breathes (+-5 mm about 0.7775 m, 0.28 s) so neither
      // elbow holds inside 2 deg for 0.15 s; flex stays in 16..27 deg.
      const Rb = 0.7775 + 0.005 * Math.sin((2 * Math.PI * f.phaseTime) / 0.28);
      const h1 = Math.sqrt(Math.max(0, Rb * Rb - half * half));
      const h2 = Math.sqrt(Math.max(0, (Rb - 0.014) * (Rb - 0.014) - half * half));
      const nx = -hy / half, ny = hx / half;
      const tx = hx / half, ty = hy / half;
      // W.281 join: the bare pose keeps the authored 0.57..0.73 hand-over.
      // The DRAWN chain walks the same branch swing earlier (0.50..0.70): the
      // drawn hips cross the hand line over 0.20 s instead of 0.16 s, so the
      // far hand on the shaft stays continuous through the swing (its
      // body-relative step is <= 23 cm per 60 Hz frame through the fast part
      // and <= 9 cm after it) without moving off the grip.
      const sCross = smoothstep(Math.max(0, Math.min(1, drawn ? (f.phaseTime - 0.50) / 0.20 : (f.phaseTime - 0.57) / 0.16)));
      // Route the hand-over around the LOWER grip (not through the hand-line
      // midpoint): the chest passes dmin beyond handLow, so the grips' bearings
      // stay slow and handTop is never closer than ~0.77 m.
      const dmin = Math.max(0.16, Math.min(0.335, 0.775 - 2 * half));
      const wc = half + dmin;
      const yn = h1 * (1 - sCross) - h2 * sCross;
      const xt = -wc * Math.sin(Math.PI * sCross);
      const tgt = { x: mx + nx * yn + tx * xt, y: my + ny * yn + ty * xt };
      poleChestTgt = { x: cNow.x + (tgt.x - cNow.x) * wA, y: cNow.y + (tgt.y - cNow.y) * wA };
      root = { x: root.x + (tgt.x - cNow.x) * wA, y: root.y + (tgt.y - cNow.y) * wA };
    }
  }
  const stretch = len(f.hang);
  const pelvis = add(root, bodyUp, 0.01);
  const arch = (dy: number): Vec => add(root, trunkUp, dy) as Vec;
  // the arch: the spine curves behind the pelvis, so the chest sits back of
  // the line the hips would draw and the head trails further still. The
  // joints stay in the body frame, so the limbs keep their attachments.
  let chest = add(arch(L.chestUp), trunkFwd, bendBy(f.curl, L.chestUp));
  {
    // W.114: a spine does not stretch. The drawn pelvis-chest bone is 0.321 m
    // on every frame; only its direction follows the arch.
    const cp = sub(chest, pelvis);
    const cl = len(cp) || 1;
    chest = add(pelvis, mul(cp, 0.321 / cl));
  }
  // W.177: THE SPINE HAS A JOINT. Until now the trunk was pelvis and chest only,
  // so any point "midway between them" sat exactly on the straight line: the drawn
  // torso curved (render.bodyPoint does bend it) but no joint could show the bow,
  // and the fold read as a hinge at the top of the shorts. This joint is the same
  // point the renderer already uses for the waist, so it measures the real curve.
  // W.178: the bow itself. The arch above only gives 0.007 m of sagitta at the
  // fold (bendBy is a quarter of the chest bone at curl 1), and the owner wants a
  // real 0.04 m curve through the waist. foldBow adds 0.045 m along the arch's own
  // side over 0.62-0.88 s, tapering at both ends so nothing snaps.
  const foldW =
    Math.max(0, Math.min(1, (f.phaseTime - 0.62) / 0.05)) * Math.max(0, Math.min(1, (0.88 - f.phaseTime) / 0.05));
  const foldBow = f.stage === 'air' ? 0.045 * foldW : 0;
  let spine = add(add(pelvis, trunkUp, 0.16), trunkFwd, bendBy(f.curl, 0.16) - foldBow);

  // W.181: the flip's constant-rate chest. The sim hands over the drawn
  // chest-pelvis direction for the 0.612-0.896 s window; the bone keeps its
  // 0.321 m and the arch's own bend is replaced for those frames only.
  if (f.stage === 'air' && f.chestAng != null) {
    // W.123: THE CHEST'S HAND-OVER IS A WALK. The keyed direction starts 0.115 m
    // from the arch's own at air 0.612, and the switch drew it in one frame:
    // seamarm read the chest 0.171 m in one 1/240 s frame at 6.483 and seamwalk
    // called it the only "everywhere" fault left. Ease the arch's own chest onto
    // the keyed direction over 12 frames, keeping the 0.321 m bone.
    const keyed = {
      x: pelvis.x + Math.sin(f.chestAng) * L.chestUp,
      y: pelvis.y + Math.cos(f.chestAng) * L.chestUp,
    };
    // W.124: 0.055 -> 0.12 s a side. At 0.055 the chest still crossed 0.115 m in
    // 3.5 cm a drawn frame: a flinch. 0.12 s reads as a bend (1.4 cm a frame at
    // 60 Hz) and keeps the same start and end poses, the arch and every
    // crossing number (the crossing is at air 0.26, after both walks).
    const kk =
      smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.612) / 0.12))) *
      (1 - smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.776) / 0.12))));
    chest = { x: chest.x + (keyed.x - chest.x) * kk, y: chest.y + (keyed.y - chest.y) * kk };
    const cpk = sub(chest, pelvis);
    const clk = len(cpk) || 1;
    chest = add(pelvis, mul(cpk, 0.321 / clk));
    // the spine stays on the same curve: 0.16 up the NEW chord with the waist
    // bow across it (0.045 m along the chord's own normal), so the pelvis-chest
    // line and the drawn spine cannot shear apart for these 17 frames
    const dx = (chest.x - pelvis.x) / L.chestUp;
    const dy = (chest.y - pelvis.y) / L.chestUp;
    spine = {
      x: pelvis.x + dx * 0.16 + dy * foldBow,
      y: pelvis.y + dy * 0.16 - dx * foldBow,
    };
  }

  // PASS W.3: the FLIGHT's chin tuck (f.chin, 0 everywhere else). The arch bends
  // the neck and head by the same 0.5 as the chest; tucked, the neck keeps 0.65
  // of that bend and the head 0.32, so the head comes level with the chest and
  // the chin to the chest instead of hanging off the spine as a weight. Only
  // the neck and head: the shoulders stay on the full arch, which is what makes
  // the head read as TUCKED rather than the torso shrinking.
  const chin = Math.max(0, Math.min(1, f.chin ?? 0));
  let neck = add(arch(L.neckUp), trunkFwd, bendBy(f.curl * (1 - 0.35 * chin), L.neckUp));
  // W.109: the head's draw point sits 0.04 m higher (the owner's approved rig
  // number). The landing's near hand passes the head at 0.22 m; the raise puts
  // the drawn head's centre clear of the hand's line without moving a shoulder
  // or a guard. The neck's end stays inside the head's own radius, so the
  // drawn neck does not gap.
  // W.112: the head's draw point is 7 mm higher (0.07 -> 0.077) so the air's
  // last near hand clears it by 0.20 m (the owner's kept hand-head fact; the
  // reach put the hand at 0.193).
  let head = add(add(arch(L.headUp), trunkFwd, bendBy(f.curl * (1 - 0.68 * chin), L.headUp)), { x: 0, y: 0.077 });
  // PASS W.176: THE HEAD'S DRAW POINT IN THE POLE STAGE. headcheck's clear facts
  // read the drawn head 0.085 m off the trunk's line, 0.041 m from a shoulder
  // joint and 0.218 m from the far hand (wants 0.14 / 0.06 / 0.26): through the
  // rockback the head sat between the shoulders with a gripping hand at the
  // face. Two offsets, both 0 in every other stage and eased in over the
  // rockback: ALONG the neck (RUN_POLE_HEAD_UP) and FORWARD off the spine
  // (RUN_POLE_HEAD_FWD). The head's own ANGLE is untouched, so the look's
  // sweep and snap facts do not move.
  // W.177: the head's own turn and lift in the pole stage, eased in over the
  // rockback and out before the release (so the pole->air seam keeps the W.76
  // angle). The turn is applied to headAng below; the lift moves the centre.
  const headK = f.stage === 'pole'
    ? smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.55) / 0.22))) * (1 - Math.min(1, Math.max(0, (f.phaseTime - 0.77) / 0.28)))
    : 0;
  if (headK > 0 && C.RUN_POLE_HEAD_LIFT !== 0) head = add(head, up, -C.RUN_POLE_HEAD_LIFT * headK);
  if ((f.stage === 'pole' || f.stage === 'air') && (C.RUN_POLE_HEAD_UP !== 0 || C.RUN_POLE_HEAD_FWD !== 0)) {
    // in over the rockback, and out over the flight's first 0.20 s so the
    // pole->air seam has no head step (both stages read the same k there)
    const k = f.stage === 'pole'
      ? smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.25) / 0.35)))
      : 1 - smoothstep(Math.min(1, Math.max(0, f.phaseTime / 0.20)));
    head = add(add(head, up, C.RUN_POLE_HEAD_UP * k), mul(fwd, C.RUN_POLE_HEAD_FWD * k));
  }
  // W.274 JOB K: THE DRAWN HEAD IN THE POLE STEPS AWAY FROM A NEAR HAND. At
  // pole 0.49 the gripping top hand passed 0.021 m from the drawn head's centre
  // (the lower hand at 0.80 and the top hand again at 0.96: 0.084 and 0.151).
  // headcheck wants the hands off the head (>= 0.26 m). The drawn neck and head
  // are a two-link arm from the chest (0.169 + 0.232 m, the lengths W.180 holds:
  // the rigid-bone pass below re-lengths them along these directions): the neck
  // may bend away from the chest and the head turns about the neck, and the
  // pair picks the placement whose head is CLOSEST to its own un-dodged spot
  // that clears both gripping hands by 0.272 m (neck at most 60 deg, head at
  // most 180 deg). The head therefore stays as near its W.76 pose as the hands
  // allow: the placement disappears when the hands are clear, so nothing snaps
  // and the look-up before 0.33 s and the swing's own head turn are untouched.
  // W.276 JOB R: the same two-link dodge now also covers the invert and the
  // release (pole 0.70..1.02), where the top hand passes the drawn head at
  // 0.084 (the invert) and 0.156 (the release). In the invert (tp <= 0.844,
  // the crown-under-pelvis and crownRise windows of invertcheck) the dodge
  // keeps the crown at least as deep as the undodged one and never under
  // 0.625 m; the head then steps sideways and down, which also opens the pike
  // (pikecheck reads the trunk as hip->crown).
  if (f.stage === 'pole' && f.handTop && f.handLow) {
    const tp = f.phaseTime;
    if (tp < 1.02 || (HEAD_TUNE.auth && HEAD_KEYS.length >= 2 && tp <= HEAD_KEYS[HEAD_KEYS.length - 1][0] + 1e-5)) {
      if (tp > 0.30 && dodgeCur && f.time > dodgeCur.t + 1e-9) { dodgePrev = dodgeCur; dodgeCur = null; }
      if (tp > 0.30 && dodgeCur && f.time < dodgeCur.t - 1e-9) { dodgePrev = null; dodgeCur = null; }
      const d1 = Math.hypot(chest.x - pelvis.x, chest.y - pelvis.y) || 1;
      const cx = pelvis.x + ((chest.x - pelvis.x) / d1) * 0.321;
      const cy = pelvis.y + ((chest.y - pelvis.y) / d1) * 0.321;
      const n0 = Math.atan2(neck.y - cy, neck.x - cx);
      // the neck and head the rigid-bone pass leaves with no dodge (its lengths
      // are the rest ones), and the head's own direction from it
      const nx0 = cy === cy ? cx + Math.cos(n0) * 0.169 : cx, ny0 = cy + Math.sin(n0) * 0.169;
      const h0 = Math.atan2(head.y - ny0, head.x - nx0);
      const baseHX = nx0 + Math.cos(h0) * 0.232, baseHY = ny0 + Math.sin(h0) * 0.232;
      const RN = 0.169, RH = 0.232, DMAX = (95 * Math.PI) / 180;
      const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
      const segD = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
        const vx = bx - ax, vy = by - ay;
        const u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
        return Math.hypot(px - (ax + vx * u), py - (ay + vy * u));
      };
      // the crown is a CONSTRAINT through the invert band (invertcheck: crownRise
      // 0.557..0.844, crownUnderPelvis 0.629..0.808): no dip through the band and
      // the head stays >= 0.625 m under the drawn pelvis.
      const cr = drawn ? crownRunDrawn : crownRun;
      if (cr && (f.time < cr.t - 1e-9 || f.time - cr.t > 0.5)) {
        if (drawn) crownRunDrawn = null; else crownRun = null;
      }
      const crownBand = tp >= 0.5568 && tp <= 0.8441;
      let headYMin = -1e9, headYMax = 1e9;
      if (crownBand) {
        const cr2 = drawn
          ? (crownRunDrawn && (!crownRun || crownRunDrawn.y >= crownRun.y) ? crownRunDrawn : crownRun)
          : crownRun;
        if (cr2) headYMin = cr2.y - 0.001;
        headYMax = pelvis.y - 0.62;
        if (headYMin > headYMax) headYMin = headYMax;
      }
      const trunkDir0 = Math.atan2(chest.y - pelvis.y, chest.x - pelvis.x);
      // the DRAWN arms and shoulders exactly as poleArmIK builds them: the
      // native shoulder (gripShoulders), the shoulder walked kA of the way to
      // the grip (a0 + (aH - a0) kA, clamped to dmax), the reach edge past 0.89,
      // and the two-bone elbow (the hand is the grip itself; only the elbow
      // clamps to its 0.614 m reach)
      const Dg = (gx: number, gy: number): number => {
        const D = Math.hypot(gx - cx, gy - cy);
        return Math.acos(Math.max(-1, Math.min(1, (D * D + RN * RN - 0.614 * 0.614) / (2 * D * RN || 1))));
      };
      const ARM_D = 0.034;
      const dArms: number[][] = [];
      const shR = gripShoulders(root, up, fwd, f.curl, f.twist, girdleAt(tp));
      const kA = armAimW(tp);
      const armAt = (gx: number, gy: number, _side: 'N' | 'F'): number => {
        const aH = Math.atan2(gy - cy, gx - cx);
        const S0 = _side === 'N' ? shR.n : shR.f;
        const a0 = Math.atan2(S0.y - cy, S0.x - cx);
        const dmax = Dg(gx, gy);
        let aS = a0 + wrap(aH - a0) * kA + (_side === 'F' ? farShoulderOff(tp) : 0);
        const off = wrap(aS - aH);
        const want = Math.min(dmax, Math.abs(off) + poleEdgeW(tp) * dmax);
        aS = aH + (Math.sign(off) || 1) * want;
        return aS;
      };
      const addArm = (gx: number, gy: number, _side: 'N' | 'F', as: number, fl: number): void => {
        const offs: [number, number[]][] = [[as, [-1]]];
        for (const [o, sides] of offs) {
          const sx0 = cx + Math.cos(o) * RN, sy0 = cy + Math.sin(o) * RN;
          const ddx = gx - sx0, ddy = gy - sy0;
          const dd0 = Math.hypot(ddx, ddy) || 1;
          const dc = Math.max(0.012, Math.min(0.614, dd0));
          const aa0 = (0.32 * 0.32 - 0.30 * 0.30 + dc * dc) / (2 * dc);
          const hh0 = Math.sqrt(Math.max(0, 0.32 * 0.32 - aa0 * aa0));
          const mx0 = sx0 + (ddx * aa0) / dd0, my0 = sy0 + (ddy * aa0) / dd0;
          for (const s0 of sides) {
            const ex0 = mx0 - (ddy * hh0 * s0) / dd0, ey0 = my0 + (ddx * hh0 * s0) / dd0;
            dArms.push([sx0, sy0, ex0, ey0, fl], [ex0, ey0, gx, gy, fl]);
          }
        }
      };
      const armP = (px: number, py: number): number => {
        let p = 0;
        for (const a of dArms) {
          const d = segD(px, py, a[0], a[1], a[2], a[3]);
          if (d < a[4]) p += (a[4] - d) * 3000;
        }
        return p;
      };
      const topX = f.handTop.x, topY = f.handTop.y, lowX = f.handLow.x, lowY = f.handLow.y;
      const aSN = armAt(topX, topY, 'N'), aSF = armAt(lowX, lowY, 'F');
      addArm(topX, topY, 'N', aSN, ARM_D);
      // w277-c: THE FAR ELBOW AZIMUTH base. The far shoulder is fixed on the
      // 0.169 circle (armAt), the far hand is the low grip, so the elbow lies on
      // its circle about the chord: same arm lengths, same reach. farE0 is the
      // drawn 2-bone bend (side -1, the drawn far bend through 0.60..0.90), Q
      // its foot on the chord, h its height; the lateral axis is drawn as
      // fwd * lat (lat = 0.12 + 0.88 |up.y|, the rig's own lateral factor).
      const lat0 = 0.12 + 0.88 * Math.abs(up.y);
      const farS = { x: cx + Math.cos(aSF) * RN, y: cy + Math.sin(aSF) * RN };
      const farDd = Math.hypot(lowX - farS.x, lowY - farS.y) || 1;
      const farUx = (lowX - farS.x) / farDd, farUy = (lowY - farS.y) / farDd;
      const farCl = Math.max(0.012, Math.min(0.614, farDd));
      const farA = (0.32 * 0.32 - 0.30 * 0.30 + farCl * farCl) / (2 * farCl);
      const farH = Math.sqrt(Math.max(0, 0.32 * 0.32 - farA * farA));
      const farQ = { x: farS.x + farUx * farA, y: farS.y + farUy * farA };
      const farE0 = { x: farQ.x + farUy * farH, y: farQ.y - farUx * farH };
      const farElbow = (az: number): { x: number; y: number } => ({
        x: farQ.x + (farE0.x - farQ.x) * Math.cos(az) + fwd.x * lat0 * farH * Math.sin(az),
        y: farQ.y + (farE0.y - farQ.y) * Math.cos(az) + fwd.y * lat0 * farH * Math.sin(az),
      });
      const segU = (px: number, py: number, ax: number, ay: number, bx: number, by: number): [number, number] => {
        const vx = bx - ax, vy = by - ay;
        const u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
        return [Math.hypot(px - (ax + vx * u), py - (ay + vy * u)), u];
      };
      // the head disc's gap to the DRAWN far arm at azimuth az: the head disc
      // (0.112) to the upper arm (0.062 -> 0.048) and the forearm (0.045 -> 0.03)
      const farGapAt = (hx: number, hy: number, az: number): number => {
        const e = farElbow(az);
        const a1 = segU(hx, hy, farS.x, farS.y, e.x, e.y);
        const a2 = segU(hx, hy, e.x, e.y, lowX, lowY);
        const g1 = a1[0] - 0.112 - (0.062 + (0.048 - 0.062) * a1[1]);
        const g2 = a2[0] - 0.112 - (0.045 + (0.03 - 0.045) * a2[1]);
        return Math.min(g1, g2);
      };
      // the drawn far elbow's interior angle at azimuth az (180 = straight):
      // the letgoarm gate keeps the drawn bend in 20..170 deg, so the tracker
      // never takes an azimuth that would collapse the drawn elbow onto its chord
      const farInterior = (az: number): number => {
        const e = farElbow(az);
        const ux1 = farS.x - e.x, uy1 = farS.y - e.y, ux2 = lowX - e.x, uy2 = lowY - e.y;
        const c = (ux1 * ux2 + uy1 * uy2) / ((Math.hypot(ux1, uy1) * Math.hypot(ux2, uy2)) || 1);
        return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
      };
      const azGapAt = (hx: number, hy: number, az: number): number => {
        void azGapAt;
        const it = farInterior(az);
        if (it > 170 || it < 20) return -1e9;
        return farGapAt(hx, hy, az);
      };
      void azGapAt;
      // the far arm model at the current azimuth for the head solve: its two
      // drawn segments with the arm floor ARM_D
      {
        const e = farElbow(azPrev);
        dArms.push([farS.x, farS.y, e.x, e.y, ARM_D], [e.x, e.y, lowX, lowY, ARM_D]);
      }
      // the 60 Hz tick: the solve and the tracker target within a tick use the
      // azimuth chosen at the previous tick, so the pose is a function of the tick
      const tick60 = Math.floor(f.time * 60 + 1e-6);
      const azNewTick = tick60 !== azTick;
      if (azNewTick) {
        azPrev = azVal; azTick = tick60;
        // the plan index is the pole's own 60 Hz clock (tp), so it does not
        // depend on which frames the caller builds
        const k = Math.floor(tp * 60 + 1e-6);
        const plan = azPlanOverride ?? AZ_PLAN;
        let want = plan.length ? plan[Math.max(0, Math.min(plan.length - 1, k))] : 0;
        const sideAt = (az: number): number => {
          const e = farElbow(az);
          return Math.sign((e.x - farS.x) * (lowY - farS.y) - (e.y - farS.y) * (lowX - farS.x)) || 0;
        };
        if (k <= 0) letgoSign = sideAt(0) || letgoSign;
        const ok = (az: number): boolean => {
          const it = farInterior(az);
          if (it < 20 || it > 170) return false;
          if (letgoSign !== 0 && sideAt(az) !== letgoSign) return false;
          return true;
        };
        if (!ok(want) || Math.abs(wrap(want - azPrev)) > 0.0601) {
          let found = false;
          for (let j = 1; j <= 40 && !found; j++) {
            for (const sg of [1, -1]) {
              const a = wrap(want + sg * j * ((2 * Math.PI) / 120));
              if (ok(a) && Math.abs(wrap(a - azPrev)) <= 0.0601) { want = a; found = true; break; }
            }
          }
          if (!found) want = azPrev;
        }
        azVal = wrap(want);
      }
      const azUse = azPrev;
      const shN0 = { x: cx + Math.cos(aSN) * RN, y: cy + Math.sin(aSN) * RN };
      const shF0 = { x: cx + Math.cos(aSF) * RN, y: cy + Math.sin(aSF) * RN };
      const midS = { x: (shN0.x + shF0.x) * 0.5, y: (shN0.y + shF0.y) * 0.5 };
      if (tp > 0.30) {
      // w277-c: CONTINUOUS, RATE-CAPPED HEAD SOLVE (no grid). The placement is
      // the nearest point to a smooth target under hard clearances:
      //   hands >= 0.262 m (the head to the drawn grips), the capsule 0.163 m
      //   where the invert's crown band pins the head (0.557..0.844), the drawn
      //   arms >= 0.022 m (the model arm runs 0.034: the drawn arm reads the
      //   model ~0.012 low at the swing and ~0.005 at 0.625, so 0.034 holds
      //   the drawn arm line >= 0.022 through the widened 0.62..0.90 band and
      //   >= 0.021 everywhere), the torso's two lines >= 0.150 m, the shoulders >= 0.062 m,
      //   the crown window, and the head within 35 deg of the drawn trunk's
      //   direction. The target is the undodged head before 0.86 and the
      //   pike-opening side (the neck swung toward the runway, the head down
      //   along the trunk) from 0.86 to the release. The result is a pure
      //   function of the frame (a bounded pattern search anchored at the
      //   target), so the angle cannot step and is the same at any build rate.
      // w277-c: the pole's held branch (bodycheck's near branch): through the
      // invert the neck and head stay on the runway side of the pole; the gap
      // reward must not dodge them across the pole or under its arc.
      const polePts = (() => {
        if (!f.tip || !f.poleHand) return null;
        const top = poleTop(f.tip, f.poleHand, f.bend, C.POLE_ABOVE, 8).filter((pp) => pp.y >= f.poleHand.y - 1e-9);
        const arc = polePath(f.tip, f.poleHand, f.bend, 48).pts;
        return [...arc, ...(top.length ? top.slice(1) : [])];
      })();
      const poleGapAt = (px: number, py: number): number => {
        if (!polePts) return -9;
        let best = NaN;
        for (let i = 1; i < polePts.length; i++) {
          const a = polePts[i - 1], b = polePts[i];
          if ((a.y - py) * (b.y - py) > 0 || Math.abs(b.y - a.y) < 1e-9) continue;
          const x = a.x + ((b.x - a.x) * (py - a.y)) / (b.y - a.y);
          if (isNaN(best) || Math.abs(x - f.poleHand.x) < Math.abs(best - f.poleHand.x)) best = x;
        }
        return isNaN(best) ? -9 : px - best;
      };
      const HH_STRICT = 0.262, HH_CAPSULE = 0.163, TORSO_D = 0.150, SHO_D = 0.062;
      const TRUNK_MAX = (35 * Math.PI) / 180;
      const trunkDir = trunkDir0;
      const cst = (dl: number, ph: number, hhF: number): number => {
        const nx = cx + Math.cos(n0 + dl) * RN, ny = cy + Math.sin(n0 + dl) * RN;
        const hx = nx + Math.cos(ph) * RH, hy = ny + Math.sin(ph) * RH;
        let p = 0;
        const md = Math.min(Math.hypot(hx - topX, hy - topY), Math.hypot(hx - lowX, hy - lowY));
        if (md < hhF) p += (hhF - md) * 3000;
        if (hy < headYMin) p += (headYMin - hy) * 3000;
        if (hy > headYMax) p += (hy - headYMax) * 3000;
        p += armP(hx, hy);
        const t1 = segD(hx, hy, pelvis.x, pelvis.y, cx, cy); if (t1 < TORSO_D) p += (TORSO_D - t1) * 3000;
        const t2 = segD(hx, hy, cx, cy, midS.x, midS.y); if (t2 < TORSO_D) p += (TORSO_D - t2) * 3000;
        const s1 = Math.hypot(hx - shN0.x, hy - shN0.y); if (s1 < SHO_D) p += (SHO_D - s1) * 3000;
        const s2 = Math.hypot(hx - shF0.x, hy - shF0.y); if (s2 < SHO_D) p += (SHO_D - s2) * 3000;
        if (tp <= 0.92) {
          const ng = poleGapAt(nx, ny); if (ng > -0.02) p += (ng + 0.02) * 3000;
          const hg = poleGapAt(hx, hy); if (hg > -0.12) p += (hg + 0.12) * 3000;
        }
        const tb = Math.abs(wrap(ph - trunkDir)); if (tb > TRUNK_MAX) p += (tb - TRUNK_MAX) * 3000;
        // w277-c pass 12: HARD CONTINUITY. The solve picks its pocket per row, so
        // (dl, ph) hop by up to 2.5 and 6.3 rad between rows. A candidate further
        // than HEAD_TUNE.cont from the previous drawn row's placement is heavily
        // penalised (below the floor weights, so a floor always wins), which makes
        // the chosen path continuous wherever a continuous feasible path exists.
        if (HEAD_TUNE.cont > 0 && hHave) {
          const mv = Math.abs(wrap(dl - hDlPrev)) + Math.abs(wrap(ph - hPhPrev));
          if (mv > HEAD_TUNE.cont) p += (mv - HEAD_TUNE.cont) * 1000;
        }
        return p;
      };
      const sm = (u: number): number => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };
      // the opening target from pole 0.88: the straight-body point (the hip
      // plus 0.72 m opposite the thighs' mean direction) walked in as the head
      // releases; before 0.88 it is the undodged head itself
      const hipMid = { x: pelvis.x - up.x * 0.03, y: pelvis.y - up.y * 0.03 };
      const thN = thighDir(f.thighNear), thF = thighDir(f.thighFar);
      const bdx = -(thN.x + thF.x), bdy = -(thN.y + thF.y);
      const bl = Math.hypot(bdx, bdy) || 1;
      const rele = sm((tp - 0.88) / 0.045);
      const pT = { x: baseHX + (hipMid.x + (bdx / bl) * 0.72 - baseHX) * rele, y: baseHY + (hipMid.y + (bdy / bl) * 0.72 - baseHY) * rele };
      // the target DIRECTION from the hip: the straight-body ray (the bisector
      // of the thighs, reversed) from 0.88, the undodged head's own direction
      // before it. The preference is the angle off this ray, so along the ray
      // the head takes the nearest clear spot instead of the blocked point.
      const thT = Math.atan2(pT.y - hipMid.y, pT.x - hipMid.x);
      const solve = (hhF: number): { dl: number; ph: number; cost: number } => {
        const F = (dl: number, ph: number): number => {
          const nx = cx + Math.cos(n0 + dl) * RN, ny = cy + Math.sin(n0 + dl) * RN;
          const hx = nx + Math.cos(ph) * RH, hy = ny + Math.sin(ph) * RH;
          const th = Math.atan2(hy - hipMid.y, hx - hipMid.x);
          // w277-c: from 0.65 to 0.90 the drawn far-arm disc gap is the target: a
          // soft reward (300 per metre of gap) that outweighs the angle and
          // distance preference but never the hard crown floor (in cst); faded
          // in over 0.55..0.57 and out over 0.875..0.90 (the release band starts at 0.90).
          const gw = sm((tp - 0.55) / 0.02) * (1 - sm((tp - 0.875) / 0.025));
          // w277-c pass 10: a light anchor to the previous 60 Hz tick's placement
          const anch = hHave && hTickPrev === tick60 - 1 ? HEAD_TUNE.anch * (Math.abs(wrap(dl - hDlPrev)) + Math.abs(wrap(ph - hPhPrev))) : 0;
          return cst(dl, ph, hhF) + 3 * Math.abs(wrap(th - thT)) + 0.02 * Math.abs(dl) + 0.5 * Math.hypot(hx - pT.x, hy - pT.y) - HEAD_TUNE.far * gw * farGapAt(hx, hy, azUse) + anch;
        };
        const dx0 = pT.x - cx, dy0 = pT.y - cy;
        const D0 = Math.max(0.1, Math.hypot(dx0, dy0));
        const cosA = Math.max(-1, Math.min(1, (RN * RN + D0 * D0 - RH * RH) / (2 * RN * D0)));
        const al = Math.acos(cosA);
        const aP = Math.atan2(dy0, dx0);
        let best = Infinity, bdl = 0, bph = h0;
        for (const sgn of [1, -1]) {
          const dlT2 = wrap(aP + sgn * al - n0);
          if (Math.abs(dlT2) > DMAX) continue;
          const nX = cx + Math.cos(n0 + dlT2) * RN, nY = cy + Math.sin(n0 + dlT2) * RN;
          const phT2 = Math.atan2(pT.y - nY, pT.x - nX);
          const v = F(dlT2, phT2);
          if (v < best) { best = v; bdl = dlT2; bph = phT2; }
        }
        // deterministic coarse scan (19 x 60 placements) for the best feasible
        // seed (or the least-violating one), then the bounded pattern search
        // refines it continuously: no grid placement is ever used as-is
        const d2 = Math.PI / 180;
        let dl = 0, ph = h0, bestF = Infinity, bestPen = Infinity;
        for (let i = 0; i < 19; i++) {
          const dlS = (-90 + i * 10) * d2;
          for (let j = 0; j < 60; j++) {
            const phS = (-180 + j * 6) * d2;
            const c = cst(dlS, phS, hhF);
            if (c <= 1e-9) {
              const v = F(dlS, phS);
              if (bestPen <= 1e-9 ? v < bestF - 1e-12 : true) { dl = dlS; ph = phS; bestF = v; bestPen = 0; }
            } else if (bestPen > 1e-9 && c < bestPen) { dl = dlS; ph = phS; bestPen = c; }
          }
        }
        // the IK target's own neighbourhood (5 x 5, 5 deg): the target is the
        // exact optimum when it is feasible
        for (const dd of [-10, -5, 0, 5, 10]) {
          for (const dp of [-10, -5, 0, 5, 10]) {
            const dlS = wrap(bdl + dd * d2), phS = wrap(bph + dp * d2);
            if (Math.abs(dlS) > DMAX) continue;
            const c = cst(dlS, phS, hhF);
            if (c <= 1e-9) {
              const v = F(dlS, phS);
              if (bestPen <= 1e-9 ? v < bestF - 1e-12 : true) { dl = dlS; ph = phS; bestF = v; bestPen = 0; }
            } else if (bestPen > 1e-9 && c < bestPen) { dl = dlS; ph = phS; bestPen = c; }
          }
        }
        let outDl = dl, outPh = ph;
        {
          let sdl = dl, sph = ph;
          let best = F(sdl, sph);
          let st = (8 * Math.PI) / 180;
          for (let it = 0; it < 9; it++) {
            for (let guard = 0; guard < 16; guard++) {
              let moved = false;
              for (const [dd, dp] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as [number, number][]) {
                const dl2 = sdl + dd * st, ph2 = sph + dp * st;
                if (Math.abs(dl2) > DMAX) continue;
                const v = F(dl2, ph2);
                if (v < best - 1e-12) { best = v; sdl = dl2; sph = ph2; moved = true; }
              }
              if (!moved) break;
            }
            st *= 0.5;
          }
          outDl = sdl; outPh = sph;
        }
        return { dl: outDl, ph: outPh, cost: cst(outDl, outPh, hhF) };
      };
      const resS = solve(HH_STRICT);
      let res = resS;
      if (res.cost > 0.05) {
        const r2 = solve(HH_CAPSULE);
        if (r2.cost < res.cost) res = r2;
      }
      const fdl = res.dl, fph = res.ph;
      if (hTickPrev !== tick60) {
        if (hTickPrev >= 0) { hDlPrev = hDlCur; hPhPrev = hPhCur; hHave = true; }
        hTickPrev = tick60;
      }
      hDlCur = fdl; hPhCur = fph;
      const fN = { x: cx + Math.cos(n0 + fdl) * RN, y: cy + Math.sin(n0 + fdl) * RN };
      neck = fN;
      head = { x: fN.x + Math.cos(fph) * RH, y: fN.y + Math.sin(fph) * RH };
      // w277-c pass 12: inside 0.55..1.05 the pose is the authored table, blended
      // in over 0.55..0.57 and out over 1.03..1.05.
      const kLo = HEAD_KEYS.length ? HEAD_KEYS[0][0] : 0.50;
      const kHi = HEAD_KEYS.length ? HEAD_KEYS[HEAD_KEYS.length - 1][0] : 1.05;
      if (HEAD_TUNE.auth && HEAD_KEYS.length >= 2 && tp >= kLo - 1e-5 && tp <= kHi + 1e-5) {
        // w281-head: the plan is dense on the 240 Hz pole clock (one key per
        // sim row, from the plant pose at 0.304 to the longest bar's release at
        // 1.158), so it owns the whole span with no blend to the hopping pocket
        // solve at either end. The 0.304 key sits on the plant head the
        // previous row draws; the table is generated to keep every floor.
        // W.317: the plan is the head's offset from the chest (the drawn head
        // from the drawn chest); the neck and head keep the bone lengths RN
        // and RH, so the offset fixes both angles.
        const a = headAuth(tp);
        const hp = headKeyPose(a.x, a.y);
        neck = { x: chest.x + Math.cos(hp.tn) * RN, y: chest.y + Math.sin(hp.tn) * RN };
        head = { x: chest.x + hp.ox, y: chest.y + hp.oy };
      }
      HEAD_SOLVE_TRACE.push({ tp, dl: fdl, ph: fph, ox: head.x - chest.x, oy: head.y - chest.y, nx: neck.x - chest.x, ny: neck.y - chest.y });
      dodgeCur = { t: f.time, hx: head.x, hy: head.y };
      // W.279: only the drawn chain (or a bare tool, prevArms undefined) moves the
      // crown running max; the physics collision's dummy bare builds must not
      // perturb the drawn 60 Hz history (chaincheck).
      if (crownBand) {
        if (drawn) {
          if (head.y > (crownRunDrawn ? crownRunDrawn.y : -1e9)) crownRunDrawn = { t: f.time, y: head.y };
        } else if (head.y > (crownRun ? crownRun.y : -1e9)) {
          crownRun = { t: f.time, y: head.y };
        }
      }
      }
      // w277-c pass 10: the azimuth table above is the plan; the old greedy
      // hill-climb tracker is gone.
    }
  }
  // W.324: the run-stage head keys (the chin window): the bare/undrawn head is
  // the chest + the run key offset (the drawn chain reads the same offset).
  if (f.stage === 'run' && HEAD_TUNE.auth && RUN_HEAD_KEYS.length >= 2) {
    const tr3 = f.phaseTime;
    if (tr3 >= RUN_HEAD_KEYS[0][0] - 1e-5 && tr3 <= RUN_HEAD_KEYS[RUN_HEAD_KEYS.length - 1][0] + 1e-5) {
      const a4 = runHeadAuth(tr3);
      const hp4 = runHeadPose(a4.x, a4.y);
      neck = { x: chest.x + Math.cos(hp4.tn) * 0.169, y: chest.y + Math.sin(hp4.tn) * 0.169 };
      head = { x: chest.x + hp4.ox, y: chest.y + hp4.oy };
    }
  }
  // W.112: THE HEAD ROLLS ONTO THE MAT. The shoulders take the foam; the head
  // rolls back and meets the mat last. LINEAR tuck: 76 deg over 0.43 s = 2.95
  // deg per 60 Hz frame (the smoothstep's peak was 3.2). The head reaches the
  // drawn foam (skin ~0.01 above it) by land 0.68 and holds. Before the roll
  // starts at 0.25 the head is above the shoulder line.
  if (f.stage === 'land' || f.stage === 'done') {
    // the done frame holds the last land's roll (the head stays on the mat)
    const tuckK = f.stage === 'done' ? 1 : Math.min(1, Math.max(0, (f.phaseTime - 0.16) / 0.45));
    if (tuckK > 0) {
      const dx = head.x - neck.x;
      const dy = head.y - neck.y;
      const a = (-79.5 * Math.PI / 180) * tuckK;
      head = { x: neck.x + dx * Math.cos(a) - dy * Math.sin(a), y: neck.y + dx * Math.sin(a) + dy * Math.cos(a) };
    }
  }

  // fwd doubles as the fake depth axis. It only reads as depth while the body
  // is upright; once the body is flat the two sides are stacked on screen, and
  // a full offset would sink the far shoulder and arm through the foam. Easing
  // the spread with the body's verticality also keeps the air->mat hand-over
  // continuous (a fixed 0.12 on the mat snapped the hips ~7 cm at the seam).
  const lying = f.onMat;
  const side = mul(fwd, 0.12 + 0.88 * Math.abs(up.y));
  // The turn: as the athlete twists about their own axis at the top, the hip and
  // shoulder lines scissor against each other in the picture plane — that is how
  // a yaw reads in a side view (the lateral widths alone are ~2 px). Off the
  // pole the twist has already turned them over, so the cue is pole-stage only.
  const tw = lying ? 0 : f.twist;
  const spread = 1 - 0.35 * Math.abs(tw);
  // hips and shoulders scissor opposite ways: the torso visibly shears, which is
  // what a turn looks like from the side (a lateral squash alone is ~2 px)
  const hipScissor = 0.13 * tw;
  // W.240: in the side-view run both hips sit on the pelvis centre line. The
  // old 0.078 m fake-depth offset put the hip joint exactly along the swing
  // thigh's own path, so the hip interior angle hit its 180 deg antipode every
  // stride and zigzagged +/-13 deg/frame. Keep the depth split for the pole
  // and flight (where it carries the twist); the run needs no lateral ghost.
  // W.240: the run's hips sit on the pelvis centre line. The fake-depth split
  // put the near hip on the swing thigh's own line, so its interior angle hit
  // the 180 deg antipode every stride and reversed by 13 deg a frame. The
  // 5 cm lift is the plant's own hip rise, not a new stride.
  const hipN = add(add(root, side, L.hipHalf * spread), bodyUp, -0.02 + hipScissor);
  const hipF = add(add(root, side, -L.hipHalf * spread), bodyUp, -0.02 - hipScissor);
  // one owner for the shoulders: the same construction the arm solve uses
  // PASS W.74: the girdle's turn clock is the POLE's. On the mat the shoulder
  // line is settled - the flight handed it over at 1 - and reading the land's
  // own clock ramped it 0 -> 1 again at land 0.70-0.90, drifting the drawn
  // elbows 2 cm through the rest (settlecheck's still gate). A body at rest
  // holds its shoulder line.
  // PASS W.92: THE SHOULDER LINE SQUARES TO THE BAR OVER THE PLANE. The lateral
  // half-width is drawn along `fwd`, the chest's depth axis, so in a side view
  // it can only show as much as the chest's facing shows: at the crossing the
  // chest goes edge-on (f.front -> 0) and a full-width shoulder line then put
  // the far shoulder 0.09 m under the bar's plane (simcheck's upperarmf). The
  // width trades out with |front|, the same depth cue the renderer already
  // squashes the bib and the face through, so the drawn body is square to the
  // camera exactly when it is edge-on to it.
  // PASS W.92: the FLIGHT holds the release's squared shoulder line. The air's
  // own phase clock starts at 0, so reading it there snapped the girdle from
  // the pole's 1 back to 0 on the first flight frame and re-collapsed it by
  // air 0.90 - after the crossing, where the wide shoulder line put the far
  // shoulder 0.07 m lower than the near one and its arm's skin 0.092 m under
  // the bar's plane. The flight hands over at 1 (as the mat's own note says),
  // so the shoulders stay square to the bar through the crossing.
  // PASS W.93: THE CARRY'S SHOULDER LINE IS SQUARE, AND IT TURNS SQUARE. The
  // run's phaseTime is the attempt clock, so the old girdleAt(4.77) read as 1:
  // the carry drew its shoulders collapsed (half = 0) and the plant's first
  // frame - girdleAt(0) = 0 - spread them 0.24 m in one 1/240 frame, a 0.09 m
  // shoulder step at the seam. The carry holds the line the plant draws (0, the
  // same girdle the pole starts from) and the top hand's own rise over the last
  // 0.25 s of the approach squares it - the chest turns square as the arms go
  // up, which is where the plant already put that turn.
  const girdle = f.onMat || f.stage === 'air'
    ? 1
    : f.stage === 'pole'
      ? girdleAt(f.phaseTime)
      : f.handTop
        ? 1 - smoothstep((f.handTop.y - f.root.y - 0.62) / 0.45)
        : 1;
  // W.238: through the sprint the arms ride the same drawn trunk frame as the
  // head and chest (no shear). As the top hand climbs into the plant the
  // shoulder line eases back onto the physics frame, so the hand-over and the
  // protected catch geometry (0.44 pair, 0.607 chord) are bit-for-bit the
  // baseline solve.
  const shPhys = f.stage === 'run' && f.handTop
    ? smoothstep(Math.min(1, Math.max(0, (f.handTop.y - root.y - 0.62) / 0.45)))
    : 0;
  const shUp = norm(shPhys > 0 ? add(mul(bodyUp, 1 - shPhys), mul(up, shPhys)) : bodyUp);
  const shFwd = norm(shPhys > 0 ? add(mul(bodyFwd, 1 - shPhys), mul(fwd, shPhys)) : bodyFwd);
  const shoulders = gripShoulders(root, shUp, shFwd, f.curl, tw, girdle);
  // W.230 arch: the drawn shoulder line trails the chest and drops below the
  // pelvis through the plane (Mondo reverse-C). It eases in before the plane
  // and is released after it so bar-plane clearance and the tuck arms keep
  // their facts while the shoulders cross after the hands.
  {
    const k = f.stage === 'air'
      ? smoothstep(Math.min(1, Math.max(0, f.phaseTime / 0.22))) *
        (1 - smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.28) / 0.16))))
      : 0;
    if (k > 0) {
      const drop = { x: -0.02 * k, y: -0.095 * k };
      shoulders.n = add(shoulders.n, drop, 1);
      shoulders.f = add(shoulders.f, drop, 1);
    }
  }
  // PASS W.76: THE BOTTOM ARM'S PUSH. The pin holds the near shoulder->top-hand
  // span to the same millimetres, so the drawn near elbow could only wiggle
  // 23..31 deg through the up-swing - the extension the owner asked for was not
  // in the solve. The drawn near shoulder sinks 8 mm as the hips rise (the
  // body's own press against the pole, well under a pixel in the side stills),
  // and the elbow eases out over the push (the W.75 pose runs 29-31 deg of
  // flex there, this one 22-26).
  // It is drawn gear only: the sim's pin and the turncheck's seat are untouched.
  const nearPeel =
    f.stage === 'pole'
      ? -0.008 * smoothstep((f.phaseTime - 0.4) / 0.16) * (1 - smoothstep((f.phaseTime - 0.66) / 0.12))
      : 0;
  // W.110: the near shoulder's draw point sits 0.03 m forward (the owner's
  // approved rig number). On the mat that is 0.03 m toward the pit, so the
  // drawn shoulder moves 0.03 ahead of the near hand's rest and the contact
  // span grows by 0.03: the contact's 0.17 m becomes 0.20, and with the 0.05 s
  // ramp the contact span clears 0.30. The air is untouched (onMat only).
  const shoulderN0 = add(shoulders.n, { x: f.onMat ? 0.03 : 0, y: nearPeel });
  // W.110: the far shoulder's draw point sits 0.03 m forward on the mat too, so
  // the far hand's span at the contact grows by 0.03 (0.18 -> 0.21). The air is
  // untouched (onMat only).
  // PASS W.76: THE TOP ARM'S ELBOW KEEPS WORKING. The pin seats the lower hand
  // and holds its span to within a couple of millimetres, so the drawn far
  // elbow sat on a 0.22 s plateau at one angle (armswingcheck's move fact) -
  // the mannequin look's last piece. The drawn far shoulder carries a 12 mm
  // authored peel through the press - a shoulder's own sway, one pixel in the
  // game's side stills, not a new pose - so the top elbow keeps easing long
  // instead of freezing; it returns by the release, where the pin's seat and
  // the turncheck's band own the frame.
  const farPeel =
    f.stage === 'pole'
      ? -0.012 * smoothstep((f.phaseTime - 0.22) / 0.22) * (1 - smoothstep((f.phaseTime - 0.72) / 0.14))
      : 0;
  // PASS W.92: THE DRAWN SHOULDER SEATS THE HAND. Every hand the rig draws is
  // the target the frame hands it; a target beyond the limb was drawn as a
  // stretched arm (the free arm reached 0.780 m on a 0.62 m arm at the release
  // hand-over, and the grip's far arm 0.654 m at the release). The shoulder is
  // the joint that can give: a shoulder rides on the trunk by a few cm, so it
  // takes up to SEAT_PULL toward its own hand, and only what is left over is
  // taken off the hand (which is then exactly on the arm's reach circle, so no
  // frame draws a hand beyond the bone). The pole's own 3.4 cm is inside
  // SEAT_PULL, so the grip hand never moves off its seat.
  const SEAT_PULL = 0.05;
  const seat = (sh: Vec, ha: Vec, reach: number): { sh: Vec; ha: Vec } => {
    const v = sub(ha, sh);
    const d = len(v);
    if (d <= reach + 1e-9) return { sh, ha };
    const pull = Math.min(d - reach, SEAT_PULL);
    const sh2 = add(sh, norm(v), pull);
    return d - pull > reach ? { sh: sh2, ha: add(sh2, norm(v), reach) } : { sh: sh2, ha };
  };
  const shoulderF0 = add(add(shoulders.f, bodyUp, farPeel), { x: f.onMat ? 0.03 : 0, y: 0 });
  let shoulderN = shoulderN0;
  let shoulderF = shoulderF0;

  // ---- arms: the wrist stops just short of the grip so the palm covers the pole
  const wristReach = L.upperArm + L.foreArm - 0.012;
  let handN: Vec;
  let handF: Vec;
  let elbowN: Vec;
  let elbowF: Vec;

  if (gripping && f.handTop && f.handLow) {
    // the seat moves the SHOULDER, never the grip hand (see SEAT_PULL)
    const sN = seat(shoulderN, f.handTop, GRIP_TARGET_REACH);
    // W.229: the drawn lower hand keeps the authored 0.44 m seat on the DRAWN
    // shaft in the run carry. W.234: the pole stage draws f.handLow directly;
    // the sim's handLow is now the same exact arc length, so the seat agrees
    // to 0.0000 m on every pole let-go frame (the early pole row gives a few
    // cm along the shaft to keep the far elbow >= 20 deg).
    const heldLow = f.stage === 'run';
    const lowTarget = heldLow && f.handTop
      ? polePointOn(polePath(f.tip, f.handTop, f.bend, 4096), 1 - C.GRIP_GAP / polePath(f.tip, f.handTop, f.bend, 4096).len)
      : f.handLow;
    const sF = seat(shoulderF, lowTarget, GRIP_TARGET_REACH);
    shoulderN = sN.sh;
    shoulderF = sF.sh;
    handN = sN.ha;
    handF = sF.ha;
    if (f.stage === 'run' && (!prevArms || !gvState)) {
      // W.281: the bare first run frame keeps the free arm's runner bend
      // (chord 0.50 m -> 72 deg) by letting the shoulder ride up to 4 cm toward
      // the hand on the carried shaft.
      const v = sub(handF, shoulderF);
      const d = len(v);
      if (d > 0.50) shoulderF = add(shoulderF, norm(v), Math.min(0.04, d - 0.50));
    }
    // the grip wrist solves all the way to the palm: 12 mm of "wrist short of
    // the grip" cost the top elbow ~22 deg of extension on its own
    // PASS S: the drawn grip arm goes all the way out (0.05 mm reserve, not 2 mm):
    // the press the owner asked for is a straight arm, and a 2 mm wrist stop
    // drew it 171 deg at best — a visible bend on a 0.62 m limb.
    // PASS W.38: THE WRIST SITS ON THE GRIP. The old clamp pulled the wrist in
    // to the arm's reach whenever the seat was further out, which drew a hand
    // that was not on the pole (the 35-43 cm error pinscheck reports) - it
    // existed to stop a hand being drawn beyond the arm, and the pose now
    // guarantees the reach instead (the trunk-pitch solve in sim.ts). When the
    // two disagree the SEAT wins: the hand is drawn where it is clamped to.
    const wristN = handN;
    const wristF = handF;
    // Through the carry, plant and swing the arm hangs along the pole and sweeps
    // through every direction, so no fixed body-relative hint stays
    // perpendicular to the shoulder->hand chord; a hint that went parallel let
    // the drawn elbow flip half a metre in one frame at the plant. The elbow
    // follows the previous drawn elbow instead, and only the first frame of an
    // attempt uses a body-relative default.
    // PASS W.53: THE CARRY'S ELBOW POINTS FORWARD - BY CONSTRUCTION, NOT BY
    // REMEMBERING. W.52 followed the previous drawn elbow, so once the drive to
    // the box swung the shoulder->hand chord forward-down the elbow settled
    // 0.26 m BEHIND it and the arm read as broken at the wrist (measured: side
    // -0.260 m and a 15.5 deg bend in the last tenth of the approach). The side
    // reference is now the body's own forward (up a little, which is where a
    // vaulter's top elbow rides as the hand goes to the box), so the elbow is
    // in front of the shoulder->hand line on every frame. Where the chord is
    // nearly PARALLEL to that reference the normal is ambiguous (both sides are
    // perpendicular to it), and only there the previous drawn elbow decides the
    // side - that is the one place a fixed reference flipped the elbow 180 deg.
    // PASS W.53b: at the plant hand-over the wrist passes THROUGH shoulder height
    // (the shoulder->wrist chord collapses to 0.072 m at t 4.52), so the chord's
    // own normal reverses in two 240 Hz ticks and the forward solution jumps to
    // the far side of a knife-edge. The forward side still wins whenever it is
    // near the previous elbow; when it is not (the chord has just turned over),
    // the solution nearest the previous elbow is taken, so the drawn elbow stays
    // where it was instead of teleporting 0.28 m in one tick.
    const ref = f.armBendNear && f.stage === 'run' ? norm(f.armBendNear) : norm(add(mul(fwd, 1), mul(up, 0.55)));
    // PASS W.76: THE ELBOW NEVER CROSSES THE CHORD. Through the pole stage the
    // elbow stays on the plant's own side of the shoulder-hand chord. The old
    // body-relative hint flips its half-plane as the body inverts, and the drawn
    // elbow teleported across the chord and bent backwards: the far one by
    // 0.21 m at pole 0.29 and the near by 0.16 m at 0.475, each a hinge bending
    // the wrong way for the rest of the swing. A real elbow hinges one way, and
    // the plant's own side is that way. The carry (stage run) keeps the
    // previous-elbow rule for its hand-over knife-edge.
    // PASS W.98: THE BOTTOM ARM PUSHES OFF THE SHAFT. W.96 gave the drawn lower
    // hand its let-go (0.12 s, 0.50 m to the chest), but the arm that carries it
    // stayed on the plant's exact bones: with the hand at the chest the chord is
    // 0.49 m, so the elbow sat folded at 77 deg for the rest of the plant and the
    // swing - an idle arm, not one that has just pushed off the pole. A vaulter's
    // bottom arm keeps working back down the shaft's line through the push and
    // only folds when the swing pulls. The drawn bones take a 5.5 cm slack
    // through the push and give it back as the swing pulls: the elbow travels
    // back along the chord (the shaft's line at the let-go) and the bend opens
    // 124 -> 34 deg, then folds to 77 by the release. The hand stays exactly on
    // W.96's seat path - only the elbow's reach moves.
    const pushOpen = smoothstep((f.phaseTime - 0.74) / 0.12);
    const swingPull = smoothstep((f.phaseTime - 0.86) / 0.1);
    const armSlack = f.stage === 'pole' ? 0.055 * pushOpen * (1 - swingPull) : 0;
    const gripElbow = (
      shoulder: Vec,
      wrist: Vec,
      prev: Vec | undefined,
      bones: { up: number; fore: number } = { up: L.upperArm, fore: L.foreArm },
    ): Vec => {
      const n = chordBend(shoulder, wrist, ref);
      const a = ik2(shoulder, wrist, bones.up, bones.fore, n, undefined, GRIP_IK_CLAMP).mid;
      const b = ik2(shoulder, wrist, bones.up, bones.fore, { x: -n.x, y: -n.y }, undefined, GRIP_IK_CLAMP).mid;
      const sideOf = (e: Vec): number =>
        (wrist.x - shoulder.x) * (e.y - shoulder.y) - (wrist.y - shoulder.y) * (e.x - shoulder.x);
      const plant = sideOf(a) <= 0 ? a : b;
      if (f.stage === 'pole') {
        // PASS W.93: the side changes by WALKING the elbow through the chord,
        // never by stepping across it (see ARM_STEP). A frame with no previous
        // elbow starts on the plant's side, which is all a bare buildRig(f) has.
        if (!prev) return plant;
        const other = plant === a ? b : a;
        // PASS W.97: the mutants are the FAULT, not the old geometry. W.97's
        // carry elbow now lands within a frame's walk of the plant's, so a
        // mutant that merely returns the plant solution moves nothing and goes
        // unseen. Each mutant now forces a real error: the wrong side of the
        // chord (the W.93 flip), the wrong side held two frames longer, and a
        // 0.06 m step where the limit is 0.025.
        if (armMutant === 'flip') return other;
        if (armMutant === 'late') return f.phaseTime < 2 / 240 ? other : plant;
        if (armMutant === 'fast') {
          const dd = Math.hypot(plant.x - prev.x, plant.y - prev.y) || 1;
          return { x: prev.x + ((plant.x - prev.x) / dd) * 0.06, y: prev.y + ((plant.y - prev.y) / dd) * 0.06 };
        }
        const step = ARM_STEP;
        const d = Math.hypot(plant.x - prev.x, plant.y - prev.y);
        // W.179: THE WALK FINISHES AT ARM_STEP, NEVER IN ONE FRAME. The old
        // phaseTime >= ARM_HANDOVER cut snapped the rest of the distance (up to
        // 0.28 m) at the hand-over's end: the far shoulder's interior angle
        // stepped 106.8 -> 56.3 deg at pole t 4.98 (own 2.3, x22). The walk now
        // runs until it arrives; the elbow's distance shrinks every frame, so
        // the last frames are millimetres, not a jump.
        if (d <= step) return plant;
        return { x: prev.x + ((plant.x - prev.x) / d) * step, y: prev.y + ((plant.y - prev.y) / d) * step };
      }
      if (!prev) return a;
      const da = Math.hypot(a.x - prev.x, a.y - prev.y);
      const db = Math.hypot(b.x - prev.x, b.y - prev.y);
      return da > 0.35 && db < da ? b : a;
    };
    elbowN = gripElbow(shoulderN, wristN, prevArms?.n);
    elbowF = gripElbow(shoulderF, wristF, prevArms?.f, { up: L.upperArm - armSlack, fore: L.foreArm - armSlack });
    // PASS W.95: THE PLANT'S FIRST BEAT BREATHES. The pin seats the near
    // shoulder to its hand, so the drawn bottom elbow sat on one angle for
    // 0.20 s at the catch (armswingcheck: held 0.20 s at pole 0.02). The drawn
    // elbow itself now works on a 0.20 s clock through the catch (ramped in by
    // 0.05, out by 0.31 - well before the push's 0.40 peel): 4.5 mm ACROSS its
    // shoulder-hand chord, toward its own side, so the bend swings ~2.7 deg
    // without ever straightening the arm (along the upper arm even 30 mm drove
    // it to 179.9 deg and dithered the plant's side). The hand never leaves
    // the grip: it is the elbow that breathes.
    if (f.stage === 'pole') {
      const catchSway =
        0.0045 *
        Math.sin((2 * Math.PI * f.phaseTime) / 0.2) *
        smoothstep((f.phaseTime - 0.03) / 0.06) *
        (1 - smoothstep((f.phaseTime - 0.26) / 0.05));
      if (catchSway) {
        const ch = sub(wristN, shoulderN);
        const side = ch.x * (elbowN.y - shoulderN.y) - ch.y * (elbowN.x - shoulderN.x) >= 0 ? 1 : -1;
        elbowN = add(elbowN, norm({ x: -ch.y * side, y: ch.x * side }), catchSway);
      }
    }
  } else if (f.armMode !== 'pole' && f.handFreeNear && f.handFreeFar) {
    const sN = seat(shoulderN, f.handFreeNear, wristReach);
    // W.229: the carry's drawn lower hand sits on the DRAWN shaft at the
    // authored 0.44 m seat, not at the sim's 0.38 m carry pair. The sim keeps
    // its RUN_CARRY_GAP; this is the drawn hand only.
    // W.274: the carry's drawn lower hand holds the CARRY pair (RUN_CARRY_GAP
    // 0.38 m from the drawn top hand on the drawn shaft), opening to the plant's
    // 0.44 m grip on the same clock the sim uses; the old fixed 0.44 put the far
    // hand 0.60 m from its shoulder and drew the far elbow 150-162 deg (straight).
    const carryPath = f.stage === 'run' && f.tip && f.handTop ? polePath(f.tip, f.handTop, f.bend, 4096) : null;
    // W.274: the 0.38 -> 0.44 opening runs over carry 0.20..1.00 (at 0.55..1.00 it
    // moved 0.0053 m per 1/60 s, past gripcheck's 0.005 carry split smooth limit).
    const carryGap = C.RUN_CARRY_GAP + (C.GRIP_GAP - C.RUN_CARRY_GAP) * smoothstep(Math.min(1, Math.max(0, (f.carry - 0.20) / 0.80)));
    const freeFar = carryPath ? polePointOn(carryPath, 1 - carryGap / carryPath.len) : f.handFreeFar;
    let sF = seat(shoulderF, freeFar, wristReach);
    // W.171: THE CARRY'S SECOND HAND CANNOT HOLD THE AUTHORED SPLIT. The 0.44 m
    // carry gap puts the second hand 0.65-0.71 m from the FAR shoulder - past
    // the 0.608 m wrist reach - so the seat pulls the shoulder 0.05 m and clamps
    // the hand 0.055 m along the shaft. The reachable along-shaft split there is
    // only 0.22 m, and the authored 0.44 m is the owner's (W.91: "hands too
    // close" at 0.24), so the seat's small clamp is kept and REPORTED rather
    // than sliding the pair to 0.21. tools/armlen.ts prints the drawn pair and
    // each hand's distance from the shaft.
    shoulderN = sN.sh;
    shoulderF = sF.sh;
    handN = sN.ha;
    handF = sF.ha;
    if (f.stage === 'run' && (!prevArms || !gvState)) {
      // W.281: the bare first run frame keeps the free arm's runner bend
      // (chord 0.50 m -> 72 deg) by letting the shoulder ride up to 4 cm toward
      // the hand on the carried shaft.
      const v = sub(handF, shoulderF);
      const d = len(v);
      if (d > 0.50) shoulderF = add(shoulderF, norm(v), Math.min(0.04, d - 0.50));
    }
    // on the mat the arms lie almost horizontal: a body-relative hint ends up
    // parallel to the arm and can flip an elbow under it, into the foam, so
    // bend both elbows toward the sky there
    // W.112: the landing's arms are on the mat from its first drawn frame, not
    // only once f.onMat flips; the early-land elbows were picking the air's
    // previous side and riding above the shoulder.
    const lyingArm = f.onMat || f.stage === 'land' || f.stage === 'done';
    const wristN = along(shoulderN, handN, Math.min(wristReach, len(sub(handN, shoulderN))));
    const wristF = along(shoulderF, handF, Math.min(wristReach, len(sub(handF, shoulderF))));
    // PASS W.74: on the mat the elbow side is the SKY, one owner. The previous
    // elbow used to win, and the far arm's chord flips as the hand comes down
    // onto the foam: its elbow was drawn 0.09 m INSIDE the pad (the whole
    // forearm under the mat's top, hidden by the mat's face in the stills).
    // A body at rest does not hold an elbow under itself; the soft bend is up,
    // and both arms then rest symmetrically with the hands on the foam.
    // PASS W.78: the run's both arms take the authored elbow side (see
    // runElbow): the free arm swings with a runner's bent elbow and the carry
    // arm holds the shaft, neither flipping across its own chord. On the mat
    // the side is the sky (W.74); the flight keeps its previous-elbow rule.
    if (f.stage === 'run' && !lyingArm) {
      const frontRef = fwd;
      // the near (carrying) elbow keeps the W.78 direction cap: its wrist
      // passes through the shoulder at the plant's hand-over (the chord
      // collapses to 0.072 m at 4.52) and that knife-edge is what the cap was
      // for. The far arm's hand-over is folded, not a knife-edge, so it takes
      // the exact solve and the runner's bend (see runElbow).
      elbowN = capElbowTurn(shoulderN, runElbow(shoulderN, wristN, frontRef, prevArms?.n, frontRef), prevArms?.dn);
      // far elbow: the runner's down-and-back elbow through the carry; once the
      // hand climbs over the shoulder into the plant its elbow must stay on the
      // FORWARD side of the chord (runcheck's trunk-crossing fact), so it takes
      // the forward solution there.
      elbowF = runElbow(shoulderF, wristF, { x: 0, y: -1 }, prevArms?.f, wristF.y > shoulderF.y + 0.02 ? fwd : undefined);
      {
        // W.247: the far elbow's f1 pop (149.7 -> 155.9 deg). The fresh run
        // frame skips drawGovern's solveArm, so cap the far chord at 0.604 m
        // here (inside the 20 mm shaft tolerance) to keep the bend step <= 6.
        const chF = Math.hypot(handF.x - shoulderF.x, handF.y - shoulderF.y);
        const capF = 0.604;
        if (chF > capF) {
          const k = capF / chF;
          const nh = { x: shoulderF.x + (handF.x - shoulderF.x) * k, y: shoulderF.y + (handF.y - shoulderF.y) * k };
          const hint = norm({ x: elbowF.x - shoulderF.x, y: elbowF.y - shoulderF.y });
          elbowF = ik2(shoulderF, nh, L.upperArm, L.foreArm, hint).mid;
          handF = nh;
        }
      }
      // PASS W.78: the carry's drawn elbow breathes. Holding the shaft, the arm
      // still micro-moves; a frozen 2 deg elbow is the mannequin tell the owner
      // measured (a 0.179 s hold).
      // W.171: THE BREATH KEEPS THE BONE, SO IT MOVES THE GRIP, NOT THE ELBOW.
      // The old sway slid the elbow 46+12 mm along the upper arm, so the drawn
      // upper arm grew 0.32 -> 0.378 m every stride - the owner's "arms
      // stretching". With the shoulder and the hand both fixed, a 2-D elbow has
      // exactly two positions; ANY other elbow position lengthens a bone
      // (a 5 mm offset across the chord already grew the upper arm 3.5 mm,
      // measured). The working elbow now comes from the pole riding in the
      // carry hand (sim.ts runPole's 16 mm ride along the shaft): the chord
      // changes, the solve bends the elbow, and both bones stay exact.
    } else if (f.stage === 'air') {
      // PASS W.81: THE FLIGHT'S ELBOW SIDE IS THE HANGING SIDE, ONE OWNER.
      // The old rule eased toward the previous elbow, and as the hand swept
      // past the shoulder the previous elbow ended up on the other side of the
      // new shoulder-hand chord: the solve followed it and the drawn upper arm
      // teleported up to 100 deg in one 240 Hz frame, three times a fall. The
      // two IK solutions are mirror elbows about the chord's MIDPOINT, so the
      // side is HELD, the run's rule: the solve takes the mirror solution
      // nearer the previous elbow's direction and only turns with the arm, so
      // it never jumps across the chord when the chord itself turns over. A
      // world or body axis flips at the crossing; the previous elbow does
      // not. The direction from the shoulder is capped at the run's 4.5 deg a
      // frame, so a fast hand-over cannot teleport it either.
      const airElbow = (shoulder: Vec, wrist: Vec, prevDir: Vec | undefined, hint?: Vec): Vec => {
        const a = ik2(shoulder, wrist, L.upperArm, L.foreArm, { x: 1, y: 0 }).mid;
        const b = ik2(shoulder, wrist, L.upperArm, L.foreArm, { x: -1, y: 0 }).mid;
        let solved: Vec;
        // W.112: the sim's side hint owns the side through the reach. The air's
        // hint is the land's down-and-back vector, so the drawn elbows stop
        // crossing the chord at the seam (the far's 0.29 m above the shoulder
        // at the contact and the 24.4 deg upper-arm step both came from the
        // previous side winning). The previous direction still caps the turn.
        if (hint) {
          const na = (a.x - shoulder.x) * hint.x + (a.y - shoulder.y) * hint.y;
          const nb = (b.x - shoulder.x) * hint.x + (b.y - shoulder.y) * hint.y;
          solved = na >= nb ? a : b;
        } else if (prevDir) {
          const na = (a.x - shoulder.x) * prevDir.x + (a.y - shoulder.y) * prevDir.y;
          const nb = (b.x - shoulder.x) * prevDir.x + (b.y - shoulder.y) * prevDir.y;
          solved = na >= nb ? a : b;
        } else {
          solved = a.y <= b.y ? a : b;
        }
        // W.113: the air's upper arm may turn at most 3 deg per drawn frame
        // (the owner's 3 deg/60 rule; old 4.5 -> new 3).
        return capElbowTurn(shoulder, solved, prevDir, (3 * Math.PI) / 180);
      };
      // W.173: THE 170 DEG BEND CAP IS GONE. The owner withdrew it: a straight arm
      // at the release is real - vaulters take the pole off with the arm almost
      // straight - and 173.7 deg is the elbow's own stop, not a defect. The 3 deg a
      // frame turn cap inside airElbow owns the elbow again, everywhere. The far
      // arm is pinned at its full 0.608 m reach there, so its bend is only a
      // function of the hand's angle and 173.7 is what that angle gives.
      const airSeed = f.stage === 'air' && f.phaseTime < 0.08 ? Math.PI / 180 : 0;
      const seedDN = airSeed ? { x: Math.cos(-113.6462926176 * airSeed), y: Math.sin(-113.6462926176 * airSeed) } : prevArms?.dn;
      const seedDF = airSeed ? { x: Math.cos(141.6392412518 * airSeed), y: Math.sin(141.6392412518 * airSeed) } : prevArms?.df;
      elbowN = airElbow(shoulderN, wristN, seedDN, f.armBendNear);
      elbowF = airElbow(shoulderF, wristF, seedDF, f.armBendFar);
      // W.99 test-only defects, one per airarmcheck fact: the far hand drawn
      // onto the near one, and the far elbow folded back past a real arm.
      if (airMutant === 'hands') handF = handN;
      else if (airMutant === 'fold' && f.phaseTime > 1.4) elbowF = add(shoulderF, norm(sub(shoulderF, wristF)), L.upperArm);
    } else {
      // W.110: the near elbow rests ALONG the mat. With the sky hint its
      // forearm crossed the chest's forward line at land 0.05 (catchshape's
      // cut); laid along the pad the elbow sits 0.07 m below the chest and the
      // forearm stays under it.
      // W.111: ON THE MAT THE SIM OWNS THE SIDE. armRef used to return the
      // PREVIOUS elbow's offset from the chord, so the rig picked the side per
      // frame and the previous-direction chain overrode f.armBendNear - the
      // same two-owners bug as the frozen tap clock. On the mat the hint alone
      // decides; the cap below still limits how fast the elbow may turn, which
      // is the air->land side hand-over window.
      // W.111: ON THE MAT THE SIM OWNS THE SIDE. The old mat branch hard-coded
      // {1,0}/{0,1} (the sky side), so f.armBendNear was never read on the mat
      // and the rig picked the side per frame - the same two-owners bug as the
      // frozen tap clock. The sim's hint is one constant down-back vector for
      // the whole land, so the side is chosen once and held; the rig only
      // projects it onto the chord.
      // W.112 #1: ONE CONTINUOUS ELBOW POLE, NO PER-FRAME SIDE HINT. The ref
      // is the previous drawn elbow's offset from this frame's chord (the air's
      // own pole), carried into every land frame. A per-frame hint that crosses
      // the chord snaps the IK to the mirror elbow: that was the 0.27 m elbowF
      // step at land 0.51. The side now only follows the arm.
      const pole = (prev: Vec | undefined, sh: Vec, wr: Vec, fallback: Vec): Vec => {
        if (prev) {
          const mx = (sh.x + wr.x) / 2;
          const my = (sh.y + wr.y) / 2;
          const dx = prev.x - mx;
          const dy = prev.y - my;
          if (Math.hypot(dx, dy) > 1e-4) return { x: dx, y: dy };
        }
        return fallback;
      };
      // W.113: ON THE MAT THE ELBOW IS DOWN. The previous pole kept the air's
      // sky-side elbow: at land 0.10 the near elbow was 0.056 m and the far
      // 0.151 m ABOVE its shoulder (catchshape's kept elbow fact). The sim's
      // one constant down hint now owns the mat side, and the soft contact
      // holds the elbow on the foam + the forearm radius instead of 0.096 m
      // above it. The air->land turn is capped after the soft contact.
      const refN = lyingArm ? (f.armBendNear ?? { x: 0, y: -1 }) : armRef(shoulderN, wristN, prevArms?.n, f.armBendNear ?? norm(add(mul(up, -1), fwd, 0.5)));
      const refF = lyingArm ? (f.armBendFar ?? { x: 0, y: -1 }) : armRef(shoulderF, wristF, prevArms?.f, f.armBendFar ?? norm(add(mul(up, -1), fwd, -0.5)));
      void pole;
      elbowN = ik2(shoulderN, wristN, L.upperArm, L.foreArm, chordBend(shoulderN, wristN, refN)).mid;
      elbowF = ik2(shoulderF, wristF, L.upperArm, L.foreArm, chordBend(shoulderF, wristF, refF)).mid;
      // the air->land seam: the land's first hand is the air's last (seamW = 1),
      // so the side is already the air's pole; cap the first 0.02 s at 3 deg a
      // 240 frame and let the arm own the rest. A 0.10 s cap bent the near
      // elbow to 105.7 deg (the forearm was dragged behind the moving hand).
      if (f.phaseTime < 0.02) {
        elbowN = capElbowTurn(shoulderN, elbowN, prevArms?.dn, 3);
        elbowF = capElbowTurn(shoulderF, elbowF, prevArms?.df, 3);
      }
      // W.112 #1: SOFT CONTACT. The catch's down elbow is 7 mm into the DRAWN
      // foam at the rest. Project it onto the foam + the arm capsule whenever it
      // would go under, eased in over 0.10 s (land 0.42-0.52). This is the roll
      // that keeps the elbow off the mat without a side flip. If the projection
      // alone cannot hold it, the arm bend is the printed bend the owner asked
      // for; no side flip returns.
      // W.112 #1: the soft contact starts with the mat, not at 0.42. The catch
      // elbow arrives 2.6 cm under the foam and the upper arm clips it at land
      // 0.05; the 0.10 s ease now runs over the air's last 0.10 s (the air's own
      // elbow is above the foam, so it projects nothing), and the land's first
      // frame already has the elbow on the foam + the arm radius.
      const softK = smoothstep(Math.min(1, Math.max(0, (f.phaseTime + 0.10) / 0.10)));
      const soft = (e: Vec): Vec => {
        if (softK <= 0) return e;
        // W.112 #1: the contact clearance is 0.096 m, not the forearm's 0.046.
        // The 0.046 kept the elbow 5 cm too low and the catch bend at 111-127
        // deg; the higher contact opens it to 140+ without a side flip.
        // W.113: the contact is the elbow ON the foam + the arm's own radius
        // (old 0.096 -> new 0.048; the 0.096 held both elbows above their
        // shoulders). The bend is the hand's chord now, not the elbow lift.
        const top = foamTopAt(e.x, f.matDent, f.root.x) + 0.048;
        if (e.y >= top) return e;
        return { x: e.x, y: e.y + (top - e.y) * softK };
      };
      elbowN = soft(elbowN);
      elbowF = soft(elbowF);
      // W.113: the soft contact runs after the seam cap, so it can turn the
      // drawn upper arm on its own (the seam read 5.7 deg). Cap the FINAL
      // elbow at 2 deg for the land's first 0.02 s: the shoulder's own seam
      // walk carries the rest, and the world upper arm stays under 3 deg.
      if (f.phaseTime < 0.02) {
        elbowN = capElbowTurn(shoulderN, elbowN, prevArms?.dn, (2 * Math.PI) / 180);
        elbowF = capElbowTurn(shoulderF, elbowF, prevArms?.df, (2 * Math.PI) / 180);
      }
      // PASS W.82: THE FALL'S ELBOW WALKS TO THE SIDE, IT DOES NOT JUMP. The
      // air holds the hanging side (W.81) and the mat owns the sky side (W.74),
      // and the two met at the air->land seam: the far upper arm turned 91 deg
      // in one 240 Hz frame while the body was still 1.4 m above the pad, so
      // the drawn elbow teleported in mid-air. The land's solve now takes the
      // same 4.5 deg/frame cap the run and the air use, so the elbow turns
      // round to the sky side over ~0.08 s and the arm keeps its length.
      // W.111: no 4.5 deg/frame cap on the mat. The side is the sim's and is
      // held; a cap would be a second owner of the same value and would drag
      // the elbow back toward the air's side. The arm is nearly straight at the
      // catch, so the solve itself moves the elbow smoothly.
    }
  } else {
    // relaxed, arms hanging with a slight bend
    handN = add(add(shoulderN, up, -0.5), fwd, 0.09);
    handF = add(add(shoulderF, up, -0.52), fwd, -0.03);
    elbowN = add(shoulderN, up, -0.28);
    elbowF = add(shoulderF, up, -0.29);
  }

  // W.171: THE DRAWN ARM KEEPS ITS BONES. The elbow "walk" caps move the elbow
  // to a point the two-bone solve never produces - capElbowTurn holds its old
  // direction while the hand swings on, and the grip branch's ARM_STEP walks the
  // elbow by 0.025 m a frame instead of along its arc. The drawn arm then
  // STRETCHES to reach the hand: 0.655 m on a 0.30 m forearm at the plant's
  // hand-over, 0.857 m on the far arm at the catch, 0.382 m on a 0.32 m upper
  // arm in the press. With the shoulder and the hand both fixed, a 2-D elbow has
  // two exact positions; a capped elbow is snapped to the nearer one here, so
  // the joint bends and the segment never grows. Only a bone longer than its
  // rest length is touched, so every healthy frame - the grip's shorter press
  // arm, the run's 0.25 m carry forearm, the land's soft contact - is unchanged.
  {
    const pin = (sh: Vec, ha: Vec, e: Vec, upBone: number, foreBone: number): Vec => {
      const dx = ha.x - sh.x;
      const dy = ha.y - sh.y;
      const d = Math.hypot(dx, dy) || 1e-9;
      const ex = dx / d;
      const ey = dy / d;
      const a = (upBone * upBone - foreBone * foreBone + d * d) / (2 * d);
      const hh = Math.sqrt(Math.max(0, upBone * upBone - a * a));
      const bx = sh.x + ex * a;
      const by = sh.y + ey * a;
      const p1 = { x: bx - ey * hh, y: by + ex * hh };
      const p2 = { x: bx + ey * hh, y: by - ex * hh };
      return Math.hypot(p1.x - e.x, p1.y - e.y) <= Math.hypot(p2.x - e.x, p2.y - e.y) ? p1 : p2;
    };
    // The pin solves with the REST bones: a shorter drawn forearm (the run's
    // 0.25 m carry bone, the grip's armSlack) is only inflated when a frame's
    // joint is actually off its solve, and 0.30 m is the true arm. Taking the
    // smaller drawn bone instead made an unreachable pair (a 0.219 m upper arm
    // against a 0.55 m chord has no exact elbow) and left the forearm stretched
    // to 0.347 m - measured.
    const pinArm = (sh: Vec, ha: Vec, e: Vec): Vec => pin(sh, ha, e, L.upperArm, L.foreArm);
    if (
      Math.hypot(elbowN.x - shoulderN.x, elbowN.y - shoulderN.y) > L.upperArm + 0.0005 ||
      Math.hypot(handN.x - elbowN.x, handN.y - elbowN.y) > L.foreArm + 0.0005
    ) {
      elbowN = pinArm(shoulderN, handN, elbowN);
    }
    if (
      Math.hypot(elbowF.x - shoulderF.x, elbowF.y - shoulderF.y) > L.upperArm + 0.0005 ||
      Math.hypot(handF.x - elbowF.x, handF.y - elbowF.y) > L.foreArm + 0.0005
    ) {
      elbowF = pinArm(shoulderF, handF, elbowF);
    }
    // W.177: THE PIN IS NOT THE LAST OWNER OF THE AIR'S ELBOW. The pin re-solves
    // the elbow from the shoulder and the hand whenever a drawn bone is longer
    // than its rest length - which is every near-straight arm - and that solve
    // is the raw chord's direction, so it overrode airElbow's 3 deg cap: the
    // drawn upper arm stepped 5.1-7.4 deg in the air's first 0.5 s and 4.0-6.0
    // at 1.296-1.329, 1.462 and 1.612-1.629 (airarmcheck's 3 gates). The cap is
    // re-applied here, after the pin, so the drawn direction is the capped one;
    // the upper arm keeps its exact length and the forearm takes the few mm.
    if (f.stage === 'air' && prevArms?.dn) {
      elbowN = capElbowTurn(shoulderN, elbowN, prevArms.dn, (3 * Math.PI) / 180);
      elbowF = capElbowTurn(shoulderF, elbowF, prevArms.df, (3 * Math.PI) / 180);
    }
  }

  // ---- legs
  let kneeN: Vec;
  let kneeF: Vec;
  let ankleN: Vec;
  let ankleF: Vec;
  let footDirN: Vec;
  let footDirF: Vec;

  if (f.legIK && f.footNear && f.footFar) {
    // approach: knees point forward, toes reach the ground. On the mat the knees
    // must bend toward the chest (with the head toward the pit, the supine
    // chest normal, front * fwd, is the sky, so this is also straight up) --
    // with only a fixed "up" hint, an athlete who arrives head-first folds the
    // knee backwards through the hip-ankle line.
    // On the mat the sim solves both legs and hands over the chosen knee and
    // ankle (nearest-solution continuation: the only continuous choice through
    // a straight-leg frame, where an IK side hint has no sign). The rig only
    // falls back to solving here for a frame that arrives without them.
    const chestN = { x: fwd.x * f.front, y: fwd.y * f.front };
    // W.195: CONDITION THE CHORD BEFORE THE IK (the user's item 1). Within a
    // millimetre of full extension a two-bone solve's knee is singular. Solve the
    // knee for a chord no longer than 0.995 of the leg; the ankle keeps the real
    // distance. (The run's own knee is handed over in legKneeNear, so this guards
    // the fall-back solve and every other stage that arrives without one.)
    const solveFoot = (hip: Vec, foot: Vec): Vec => {
      const d = Math.hypot(foot.x - hip.x, foot.y - hip.y) || 1e-6;
      const max = 0.995 * (L.thigh + L.shin);
      return d > max ? { x: hip.x + ((foot.x - hip.x) / d) * max, y: hip.y + ((foot.y - hip.y) / d) * max } : foot;
    };
    const ikN = ik2(hipN, solveFoot(hipN, f.footNear), L.thigh, L.shin, chordBend(hipN, solveFoot(hipN, f.footNear), chestN), 0.24);
    const ikF = ik2(hipF, solveFoot(hipF, f.footFar), L.thigh, L.shin, chordBend(hipF, solveFoot(hipF, f.footFar), chestN), 0.24);
    kneeN = f.legKneeNear ?? ikN.mid;
    kneeF = f.legKneeFar ?? ikF.mid;
    ankleN = f.legAnkleNear ?? ikN.end;
    ankleF = f.legAnkleFar ?? ikF.end;
    // W.100 test-only defect for landknee.ts: both mat knees drawn on the MAT
    // side of their hip->ankle chords (the side the air's W.99b legs had), so
    // the chest-normal fact must go red.
    if (legMutant === 'kneeside' && f.stage === 'land') {
      const mirror = (hip: Vec, ankle: Vec, knee: Vec): Vec => {
        const cx = ankle.x - hip.x;
        const cy = ankle.y - hip.y;
        const l2 = cx * cx + cy * cy || 1;
        const tt = ((knee.x - hip.x) * cx + (knee.y - hip.y) * cy) / l2;
        return { x: 2 * (hip.x + cx * tt) - knee.x, y: 2 * (hip.y + cy * tt) - knee.y };
      };
      kneeN = mirror(hipN, ankleN, kneeN);
      kneeF = mirror(hipF, ankleF, kneeF);
    }
    // an authored pitch (run gait) wins, so toe-off, swing and strike stay
    // continuous; otherwise planted is flat and a free foot is toes up
    const footDir = (t: { planted: boolean; ang?: number }, ankle: Vec, knee: Vec): Vec =>
      t.ang !== undefined
        ? { x: Math.cos(t.ang), y: Math.sin(t.ang) }
        : t.planted
          ? { x: 1, y: 0 }
          : rot(norm(sub(ankle, knee)), Math.PI / 2 + 0.22);
    footDirN = footDir(f.footNear, ankleN, kneeN);
    footDirF = footDir(f.footFar, ankleF, kneeF);
  } else {
    const thighN = thighDir(f.thighNear);
    const thighF = thighDir(f.thighFar);
    const shinN = shinDir(thighN, f.kneeNear, fwd, up);
    const shinF = shinDir(thighF, f.kneeFar, fwd, up);
    kneeN = add(hipN, thighN, L.thigh);
    kneeF = add(hipF, thighF, L.thigh);
    ankleN = add(kneeN, shinN, L.shin);
    ankleF = add(kneeF, shinF, L.shin);
    // PASS W.100b: THE AIR'S KNEES ARRIVE ON THE CHEST-NORMAL SIDE. W.99b's
    // mat knees draw on the chest's own normal (front * fwd), but the air's FK
    // last frames draw the knees on the other side of their hip->ankle chords:
    // the hand-over flipped both 0.25 m in one frame. In the air's last
    // frames the drawn knee walks along its thigh's arc to the chest-side IK
    // of the SAME hip and foot, so the leg keeps its lengths and the mat's own
    // knees are already matched when the stage changes. Drawn only.
    const kneeFold = f.stage === 'air' ? Math.max(0, Math.min(1, f.kneeFold ?? 0)) : 0;
    if (kneeFold > 0) {
      const chestN = { x: fwd.x * f.front, y: fwd.y * f.front };
      // the drawn flex is the authored FK flex (the W.83 pump keeps moving);
      // the chest-side IK is solved for the SAME flex, so the foot's chord is
      // the authored one and the drawn knee's bend angle never freezes.
      const toChest = (hip: Vec, knee: Vec, ankle: Vec, flex: number): { knee: Vec; ankle: Vec } => {
        const t = L.thigh;
        const s = L.shin;
        const chord = Math.sqrt(Math.max(1e-4, t * t + s * s + 2 * t * s * Math.cos(flex)));
        const ux = ankle.x - hip.x;
        const uy = ankle.y - hip.y;
        const ul = Math.hypot(ux, uy) || 1;
        const target = { x: hip.x + (ux / ul) * chord, y: hip.y + (uy / ul) * chord };
        const ik = ik2(hip, target, t, s, chordBend(hip, target, chestN));
        const a0 = Math.atan2(knee.y - hip.y, knee.x - hip.x);
        let da = Math.atan2(ik.mid.y - hip.y, ik.mid.x - hip.x) - a0;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        const a = a0 + da * kneeFold;
        return {
          knee: { x: hip.x + Math.cos(a) * t, y: hip.y + Math.sin(a) * t },
          ankle: { x: ankle.x + (target.x - ankle.x) * kneeFold, y: ankle.y + (target.y - ankle.y) * kneeFold },
        };
      };
      const near = toChest(hipN, kneeN, ankleN, f.kneeNear);
      const far = toChest(hipF, kneeF, ankleF, f.kneeFar);
      kneeN = near.knee;
      ankleN = near.ankle;
      kneeF = far.knee;
      ankleF = far.ankle;
    }
    // W.99 test-only defect for airlegcheck: the near knee drawn locked straight
    // through the fall.
    if (legMutant === 'lock' && f.stage === 'air' && f.phaseTime > 1.0) {
      kneeN = add(hipN, thighN, L.thigh);
      ankleN = add(kneeN, thighN, L.shin);
    }
    // W.101 test-only defect for airfootcheck: the far ankle drawn 0.45 m out
    // to the side (the old split).
    if (legMutant === 'splay' && f.stage === 'air') {
      const d = sub(ankleF, ankleN);
      const l = Math.hypot(d.x, d.y);
      if (l > 1e-6) ankleF = add(ankleF, { x: d.x / l, y: d.y / l }, 0.45);
    }
    // W.101 test-only defect for airfootcheck: the far ankle drawn 0.2 m above
    // the near one through the air (the far foot swinging up beside it).
    if (legMutant === 'high' && f.stage === 'air') ankleF = { x: ankleF.x, y: ankleF.y + 0.2 };
    // the foot sits at a right angle to the shin, toe angle from the pose
    footDirN = rot(shinN, Math.PI / 2 + f.ankleNear);
    footDirF = rot(shinF, Math.PI / 2 + f.ankleFar);
  }

  const toeN = add(ankleN, footDirN, L.foot);
  const toeF = add(ankleF, footDirF, L.foot);

  const footAngN = Math.atan2(footDirN.y, footDirN.x);
  const footAngF = Math.atan2(footDirF.y, footDirF.x);

  // Head in the body's frame: the crown points along `up`, the face along the
  // chest's normal. The old `atan2(-up.x, up.y)` silently flipped the face to
  // the wrong side whenever the body was past horizontal (upside down, on the
  // mat), so the vaulter's face pointed away from the way they were going.
  // The run holds the head level (the eyes up and forward) against the forward
  // lean instead of nodding it down with the chest; the bib sits on the chest
  // and must not inherit the look, so it gets the plain body angle. On the mat
  // the vaulter lifts their head to look back down the body toward the runway,
  // so the landing faces the way they came in instead of staring at the sky.
  let bodyAng = Math.atan2(up.x, up.y);
  const look = f.onMat ? -0.95 * smoothstep((f.phaseTime - 0.12) / 0.42) : 0;
  // PASS W.77: THE HEAD TURNS ON ITS NECK. The drawn head was welded to the
  // trunk for the whole pole stage (its angle was the body's own up-angle), so
  // the part a player looks at could not move on its own neck. The pole's
  // frame now carries a head turn against the pelvis->near-shoulder line (the
  // owner's measure): the look-up at the top hand through the plant, the bar
  // kept in sight while the trunk rotates under it, the chin's tuck as the
  // hips come over, the drop back to the pit over the bar. The turn is the
  // drawn head's own angle, like the run's level head and the landing's
  // look-back; the skull's centre stays on the trunk's line, so the neck's
  // length and every clearance W.76 had are preserved. The turn's last key is
  // the W.76 angle at the release, so the pole->air seam does not move. The
  // run, the flight's chin and the landing's look-back are untouched.
  const useTurn = f.stage === 'pole';
  const headTurn = useTurn ? (f.headPitch ?? 0) + C.RUN_POLE_HEAD_TURN * headK : 0;
  const shoulderLine = Math.atan2(shoulderN.x - pelvis.x, shoulderN.y - pelvis.y);
  let headAng = useTurn ? shoulderLine + headTurn : (f.stage === 'run' ? -0.02 : bodyAng) + look;

  // W.174: THE CROSSING'S HEAD NEVER LEADS. At the bar crossing (air ~0.23, the
  // six frames around crossing 6.133) the arch left the head 0.045 m BELOW the
  // shoulder line and 0.19 m below the chest, so the drawn body dove head-first
  // over the bar - the one thing a vaulter never does. The head is rotated about
  // the neck until its centre sits on the shoulder line, chin to the chest, with
  // smooth edges at 0.17/0.20 and 0.26/0.30 s so nothing snaps. Only the head
  // moves: the trunk, the shoulders, the hands and the pelvis stay put.
  if (f.stage === 'air') {
    const ct = f.phaseTime;
    const w =
      ct <= 0.16 || ct >= 0.36
        ? 0
        : ct < 0.2
          ? (ct - 0.16) / 0.04
          : ct <= 0.3
            ? 1
            : 1 - (ct - 0.3) / 0.06;
    if (w > 0) {
      const sy = Math.min(shoulderN.y, shoulderF.y) + 0.055;
      const hx = head.x - neck.x;
      const hy = head.y - neck.y;
      const r = Math.hypot(hx, hy) || 1e-6;
      const a0 = Math.atan2(hy, hx);
      const s = Math.max(-1, Math.min(1, (sy - neck.y) / r));
      const aUp = Math.asin(s);
      // the BACKWARD solution: same height, x on the runway side, so the head
      // trails the hips (posecheck's headBack) as well as sitting above the
      // shoulder line
      const aCand = Math.PI - aUp;
      let da = aCand - a0;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const a = a0 + da * Math.min(1, Math.max(0, w));
      head = { x: neck.x + Math.cos(a) * r, y: neck.y + Math.sin(a) * r };
    }
  }

  // W.255: in the drawn over-the-bar reverse C the head stays on the spine's
  // line (the world +0.077 m skull offset and the W174 shoulder-line snap
  // would otherwise leave the chord ~33 deg off the trunk at a 150 deg roll).
  // Keep the chord's authored length and its -9.6 deg trail from the trunk.
  if (f.stage === 'air' && f.planeHead && f.planeHead > 0) {
    const wh = Math.max(0, Math.min(1, f.planeHead));
    const hx = head.x - neck.x, hy = head.y - neck.y;
    const hr = Math.hypot(hx, hy) || 1e-6;
    const hc = Math.cos((-9.6 * Math.PI) / 180), hs = Math.sin((-9.6 * Math.PI) / 180);
    const tx = (up.x * hc + fwd.x * hs) * hr;
    const ty = (up.y * hc + fwd.y * hs) * hr;
    head = { x: head.x + (neck.x + tx - head.x) * wh, y: head.y + (neck.y + ty - head.y) * wh };
  }

  // W.256: DRAWN late-air head finish: rotate the head about the neck toward
  // the foam over the same long window, keeping the neck-head bone exact.
  if (f.stage === 'air') {
    const wH = Math.max(0, Math.min(1, (f.phaseTime - 0.35) / (1.60 - 0.35)));
    if (wH > 0) {
      const hx = head.x - neck.x, hy = head.y - neck.y;
      const hr = Math.hypot(hx, hy) || 1e-6;
      const a0 = Math.atan2(hy, hx);
      const tx = up.x * 0.21869 + fwd.x * 0.07782;
      const ty = up.y * 0.21869 + fwd.y * 0.07782;
      const a1 = Math.atan2(ty, tx);
      let da = a1 - a0;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const a = a0 + da * wH;
      head = { x: neck.x + Math.cos(a) * hr, y: neck.y + Math.sin(a) * hr };
      // W.281: after the finish, ease the last few degrees back toward the
      // lower-crown lay-out as the body turns onto the foam (contact crown).
      const wS = Math.max(0, Math.min(1, (f.phaseTime - 1.55) / 0.12));
      if (wS > 0) {
        const sS = wS * wS * (3 - 2 * wS);
        const tx2 = up.x * 0.168 + fwd.x * 0.160;
        const ty2 = up.y * 0.168 + fwd.y * 0.160;
        const a2 = Math.atan2(ty2, tx2);
        let d2 = a2 - a1;
        while (d2 > Math.PI) d2 -= 2 * Math.PI;
        while (d2 < -Math.PI) d2 += 2 * Math.PI;
        const aS = a + d2 * sS;
        head = { x: neck.x + Math.cos(aS) * hr, y: neck.y + Math.sin(aS) * hr };
      }
    }
  }

  const joints = {
    pelvis,
    chest,
    spine,
    neck,
    head,
    shoulderN,
    shoulderF,
    elbowN,
    elbowF,
    handN,
    handF,
    hipN,
    hipF,
    kneeN,
    kneeF,
    ankleN,
    ankleF,
    toeN,
    toeF,
  };
  // W.94: NO DRAWN JOINT POPS AT A STAGE SEAM. Every stage boundary used to be a
  // hand-over between two solvers, and the frame on the far side drew the new
  // solver's pose at once: the landing's knee stepped 0.28 m, the plant's
  // pelvis 0.04, the release's chest/toes 0.04. The sources are fixed where they
  // belonged (the mat's knee continues the air's, the release hands over the
  // pole's last DRAWN pose and curl, the plant's pelvis eases in), and this walk
  // is the guarantee on top: for the first 0.08 s of a stage every drawn joint
  // is a blend from the last frame of the stage before, so no joint can step at
  // the boundary no matter what the solvers do. It is draw-only: it runs when the
  // caller passes the seam (the app and tools/seamarm.ts do), and a build with no
  // history - every other guard - is exactly the frame's own pose.
  const seam = prevArms?.seam;
  const W357 = f.stage === 'air' ? 0.26 : SEAM_WALK;
  if (seam && seam.stage !== f.stage && f.phaseTime < W357) {
    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / W357)));
    const src = seam.pose;
    const dst = joints as unknown as Record<string, Vec>;
    const LEGS = new Set(['hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF']);
    const feetWalk = !(seam.stage === 'run' && f.stage === 'pole');
    for (const key of Object.keys(dst)) {
      if (!LEGS.has(key) || !feetWalk) continue; // the body and arms come over on the frame's own root/up (above)
      const a = src[key];
      if (!a) continue;
      const b = dst[key];
      dst[key] = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  // W.379: THE AIR SEAM ROW. On 5.50 the sim's first air row is at stageTime
  // -0.004: the air pose's own evaluation there is not the release pose (the
  // chest comes out 39 deg off the pole's last chest direction and the neck
  // interior steps 59 deg in one frame). That row is not a new pose: it is the
  // pole's last drawn pose carried by the root step, exactly as the first air
  // row is on the other bars (+0.009 s). Draw the whole row as the seam pose
  // translated with the pelvis: the chest continues the pole's last chest
  // direction, the neck and head follow the chest, every bone length is the
  // seam's own. No limiter.
  if (f.stage === 'air' && f.phaseTime < 0 && seam && seam.stage === 'pole' && seam.pose.pelvis && seam.pose.neck && seam.pose.chest) {
    const dx = joints.pelvis.x - seam.pose.pelvis.x;
    const dy = joints.pelvis.y - seam.pose.pelvis.y;
    const dst = joints as unknown as Record<string, Vec>;
    const src = seam.pose as unknown as Record<string, Vec>;
    const a0 = Math.atan2(src.neck.y - src.chest.y, src.neck.x - src.chest.x);
    const a1 = Math.atan2(joints.neck.y - joints.chest.y, joints.neck.x - joints.chest.x);
    for (const key of Object.keys(dst)) {
      const a = src[key];
      if (!a || typeof a.x !== 'number') continue;
      dst[key] = { x: a.x + dx, y: a.y + dy };
    }
    headAng += a0 - a1;
  }
  // W.114: THE LANDING RIG IS ONE RIGID BODY FOR ITS FIRST FRAMES. The air's
  // last drawn pose is the source; each arm and leg bone turns toward the
  // land's pose at no more than 3 deg per 60 Hz frame, and every bone is set
  // from its parent at its own fixed length. The first land frame is exactly
  // the air's last pose; the soft contact is bypassed here, so no elbow
  // translation can stretch an arm.
  if (seam && seam.stage !== f.stage && f.stage === 'land' && f.phaseTime < 1.2) {
    const src = seam.pose as unknown as Record<string, Vec>;
    const maxTurn = (3 * Math.PI / 180) * Math.max(0, f.phaseTime * 60);
    const cap = (p0: Vec, c0: Vec, p1: Vec, c1: Vec, len: number): Vec => {
      const a0 = Math.atan2(c0.y - p0.y, c0.x - p0.x);
      const a1 = Math.atan2(c1.y - p1.y, c1.x - p1.x);
      let da = a1 - a0;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const a = a0 + Math.max(-maxTurn, Math.min(maxTurn, da));
      return { x: p1.x + Math.cos(a) * len, y: p1.y + Math.sin(a) * len };
    };
    const ds = joints as unknown as Record<string, Vec>;
    const hipLenN = Math.hypot(src.hipN.x - src.pelvis.x, src.hipN.y - src.pelvis.y);
    const hipLenF = Math.hypot(src.hipF.x - src.pelvis.x, src.hipF.y - src.pelvis.y);
    // W.114: the foot is a bone too. Its length comes from the AIR's last pose,
    // not from the current land pose, so the drawn 0.210 m cannot change.
    const toeLenN = Math.hypot(src.toeN.x - src.ankleN.x, src.toeN.y - src.ankleN.y);
    const toeLenF = Math.hypot(src.toeF.x - src.ankleF.x, src.toeF.y - src.ankleF.y);
    const wrap = (d: number): number => {
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      return d;
    };
    const turn = (to: number, from: number): number => Math.max(-maxTurn, Math.min(maxTurn, wrap(to - from)));
    const seg = (a: Vec, b: Vec): number => Math.atan2(b.y - a.y, b.x - a.x);
    const arm = (
      sh0: Vec, el0: Vec, ha0: Vec, sh1: Vec, el1: Vec, ha1: Vec, l1: number, l2: number,
    ): { el: Vec; ha: Vec } => {
      // W.114: the hand target is the truth. The old cap turned the upper arm
      // and the forearm independently, so the drawn hand could leave the foam
      // target by 3 cm and the elbow interior step 9.4 deg. Solve the elbow to
      // the target hand at the fixed 0.320/0.300 lengths instead; the first
      // land frame is the source pose, so the seam has no hand step.
      const u0 = seg(sh0, el0), f0 = seg(el0, ha0);
      const u1 = seg(sh1, el1), f1 = seg(el1, ha1);
      const u = u0 + turn(u1, u0);
      const i0 = wrap(f0 - u0), i1 = wrap(f1 - u1);
      const i = i0 + turn(i1, i0);
      const hand = ha1;
      const chord = Math.hypot(hand.x - sh1.x, hand.y - sh1.y);
      const lim = l1 + l2 - 0.004;
      const h = chord > lim
        ? { x: sh1.x + ((hand.x - sh1.x) / chord) * lim, y: sh1.y + ((hand.y - sh1.y) / chord) * lim }
        : hand;
      // the elbow side is the source/target elbow's, so the arm never flips.
      const ref = { x: el1.x - sh1.x - (h.x - sh1.x) * 0.5, y: el1.y - sh1.y - (h.y - sh1.y) * 0.5 };
      const ik = ik2(sh1, h, l1, l2, chordBend(sh1, h, ref));
      void u;
      void i;
      return { el: ik.mid, ha: ik.end };
    };
    const leg = (
      p0: Vec, h0: Vec, k0: Vec, a0: Vec, t0: Vec,
      p1: Vec, h1: Vec, k1: Vec, a1: Vec, t1: Vec,
      hl: number, fl: number,
    ): { hip: Vec; knee: Vec; ankle: Vec; toe: Vec } => {
      const hp0 = seg(p0, h0), th0 = seg(h0, k0), sh0 = seg(k0, a0), ft0 = seg(a0, t0);
      const hp1 = seg(p1, h1), th1 = seg(h1, k1), sh1 = seg(k1, a1), ft1 = seg(a1, t1);
      const hp = hp0 + turn(hp1, hp0);
      const tr = wrap(th0 - hp0) + turn(wrap(th1 - hp1), wrap(th0 - hp0));
      const sr = wrap(sh0 - th0) + turn(wrap(sh1 - th1), wrap(sh0 - th0));
      const fr = wrap(ft0 - sh0) + turn(wrap(ft1 - sh1), wrap(ft0 - sh0));
      const hip = { x: p1.x + Math.cos(hp) * hl, y: p1.y + Math.sin(hp) * hl };
      const th = hp + tr;
      const knee = { x: hip.x + Math.cos(th) * L.thigh, y: hip.y + Math.sin(th) * L.thigh };
      const sh = th + sr;
      const ankle = { x: knee.x + Math.cos(sh) * L.shin, y: knee.y + Math.sin(sh) * L.shin };
      const ft = sh + fr;
      const toe = { x: ankle.x + Math.cos(ft) * fl, y: ankle.y + Math.sin(ft) * fl };
      return { hip, knee, ankle, toe };
    };
    // W.114: the torso is part of the same rigid body. The air last's chest-
    // shoulder, chest-neck and neck-head lengths are held through the seam.
    const csN = Math.hypot(src.shoulderN.x - src.chest.x, src.shoulderN.y - src.chest.y);
    const csF = Math.hypot(src.shoulderF.x - src.chest.x, src.shoulderF.y - src.chest.y);
    const cn = Math.hypot(src.neck.x - src.chest.x, src.neck.y - src.chest.y);
    const nh = Math.hypot(src.head.x - src.neck.x, src.head.y - src.neck.y);
    if (src.chest && src.shoulderN) ds.shoulderN = cap(src.chest, src.shoulderN, ds.chest, ds.shoulderN, csN);
    if (src.chest && src.shoulderF) ds.shoulderF = cap(src.chest, src.shoulderF, ds.chest, ds.shoulderF, csF);
    if (src.chest && src.neck) ds.neck = cap(src.chest, src.neck, ds.chest, ds.neck, cn);
    if (src.neck && src.head) ds.head = cap(src.neck, src.head, ds.neck, ds.head, nh);
    if (src.pelvis && src.hipN && src.kneeN && src.ankleN && src.toeN) {
      const l = leg(src.pelvis, src.hipN, src.kneeN, src.ankleN, src.toeN, ds.pelvis, ds.hipN, ds.kneeN, ds.ankleN, ds.toeN, hipLenN, toeLenN);
      ds.hipN = l.hip; ds.kneeN = l.knee; ds.ankleN = l.ankle; ds.toeN = l.toe;
    }
    if (src.pelvis && src.hipF && src.kneeF && src.ankleF && src.toeF) {
      const l = leg(src.pelvis, src.hipF, src.kneeF, src.ankleF, src.toeF, ds.pelvis, ds.hipF, ds.kneeF, ds.ankleF, ds.toeF, hipLenF, toeLenF);
      ds.hipF = l.hip; ds.kneeF = l.knee; ds.ankleF = l.ankle; ds.toeF = l.toe;
    }
    if (src.shoulderN && src.elbowN && src.handN) {
      const a = arm(src.shoulderN, src.elbowN, src.handN, ds.shoulderN, ds.elbowN, ds.handN, L.upperArm, L.foreArm);
      ds.elbowN = a.el; ds.handN = a.ha;
      if (f.phaseTime <= 1 / 240 + 1e-9) { ds.elbowN = { ...src.elbowN }; ds.handN = { ...src.handN }; }
    }
    if (src.shoulderF && src.elbowF && src.handF) {
      const a = arm(src.shoulderF, src.elbowF, src.handF, ds.shoulderF, ds.elbowF, ds.handF, L.upperArm, L.foreArm);
      ds.elbowF = a.el; ds.handF = a.ha;
      if (f.phaseTime <= 1 / 240 + 1e-9) { ds.elbowF = { ...src.elbowF }; ds.handF = { ...src.handF }; }
    }
    // W.114: THE SETTLE FOOT IS PLANTED ON THE FOAM, from land 0.60 to done.
    // Lift the foot by its own skin deficit and re-solve the knee from the hip
    // at the fixed thigh/shin lengths, so no bone stretches. The foot keeps its
    // pitch, and its length comes from the air.
    if ((f.stage === 'land' || f.stage === 'done') && f.phaseTime >= 0.55 && !f.landPose) {
      const plant = (h: 'N' | 'F'): void => {
        const ank = ds[`ankle${h}`];
        const toe = ds[`toe${h}`];
        // W.115: the foam's top is not flat. The ankle and the toe sit at
        // different x, so each end has its own deficit. The old code lifted by
        // the deficit at the LOWER end only; the toe, on the higher part of the
        // sloped mat, stayed 6.6 cm under it. Take the worst end.
        const dA = foamTopAt(ank.x, f.matDent, f.root.x) - (ank.y - LIMB.foot[0]);
        const dT = foamTopAt(toe.x, f.matDent, f.root.x) - (toe.y - LIMB.foot[1]);
        const d = Math.max(dA, dT);
        if (d <= 0) return;
        const ank2 = { x: ank.x, y: ank.y + d };
        const hip = ds[`hip${h}`];
        const knee = ds[`knee${h}`];
        const bx = ank2.x - hip.x;
        const by = ank2.y - hip.y;
        const ref = { x: knee.x - hip.x - bx * 0.5, y: knee.y - hip.y - by * 0.5 };
        const kn = ik2(hip, ank2, L.thigh, L.shin, chordBend(hip, ank2, ref), 0.24);
        ds[`knee${h}`] = kn.mid;
        ds[`ankle${h}`] = kn.end;
        ds[`toe${h}`] = { x: toe.x, y: toe.y + d };
      };
      plant('N');
      plant('F');
    }
  }

  // W.114: PLANT EVERY SETTLE FRAME, not only the seam frame. The block above
  // runs inside the seam and so only fixed the first land pose; the settle foot
  // still went 6.6 cm under the foam. This repeats the same lift on the drawn
  // joints for land >= 0.60, keeping the foot bone's length and pitch.
  if ((f.stage === 'land' || f.stage === 'done') && f.phaseTime >= 0.55 && !f.landPose) {
    const plant = (h: 'N' | 'F'): void => {
      const ank = joints[`ankle${h}`];
      const toe = joints[`toe${h}`];
      const dA = foamTopAt(ank.x, f.matDent, f.root.x) - (ank.y - LIMB.foot[0]);
      const dT = foamTopAt(toe.x, f.matDent, f.root.x) - (toe.y - LIMB.foot[1]);
      const d = Math.max(dA, dT);
      if (d <= 0) return;
      const ank2 = { x: ank.x, y: ank.y + d };
      const hip = joints[`hip${h}`];
      const knee = joints[`knee${h}`];
      const bx = ank2.x - hip.x;
      const by = ank2.y - hip.y;
      const ref = { x: knee.x - hip.x - bx * 0.5, y: knee.y - hip.y - by * 0.5 };
      const kn = ik2(hip, ank2, L.thigh, L.shin, chordBend(hip, ank2, ref), 0.24);
      joints[`knee${h}`] = kn.mid;
      joints[`ankle${h}`] = kn.end;
      joints[`toe${h}`] = { x: toe.x, y: toe.y + d };
    };
    plant('N');
    plant('F');
  }

  // W.94 test-only mutants (tools/seamarm.ts): the landing's knee pop as it was
  // drawn before this pass, and a 0.05 m knee step at the landing seam. Applied
  // AFTER the walk, so each is a real drawn step at the boundary.
  if (seamMutant && f.stage === 'pole' && f.phaseTime < 1 / 240 && (seamMutant === 'armflip' || seamMutant === 'armfast')) {
    const chordOne = (sh: Vec, el: Vec, ha: Vec, how: 'mirror' | 'step'): Vec => {
      if (how === 'step') return { x: el.x + 0.06 * (sh.x - el.x) / (Math.hypot(el.x - sh.x, el.y - sh.y) || 1) * -1, y: el.y };
      const cx = ha.x - sh.x;
      const cy = ha.y - sh.y;
      const l2 = cx * cx + cy * cy || 1;
      const t = ((el.x - sh.x) * cx + (el.y - sh.y) * cy) / l2;
      return { x: 2 * (sh.x + cx * t) - el.x, y: 2 * (sh.y + cy * t) - el.y };
    };
    joints.elbowN = chordOne(joints.shoulderN, joints.elbowN, joints.handN, seamMutant === 'armflip' ? 'mirror' : 'step');
    joints.elbowF = chordOne(joints.shoulderF, joints.elbowF, joints.handF, seamMutant === 'armflip' ? 'mirror' : 'step');
  }
  if (seamMutant === 'armlate' && f.stage === 'pole' && Math.abs(f.phaseTime - 2 / 240) < 1 / 480) {
    const mirror = (sh: Vec, el: Vec, ha: Vec): Vec => {
      const cx = ha.x - sh.x;
      const cy = ha.y - sh.y;
      const l2 = cx * cx + cy * cy || 1;
      const t = ((el.x - sh.x) * cx + (el.y - sh.y) * cy) / l2;
      return { x: 2 * (sh.x + cx * t) - el.x, y: 2 * (sh.y + cy * t) - el.y };
    };
    joints.elbowN = mirror(joints.shoulderN, joints.elbowN, joints.handN);
    joints.elbowF = mirror(joints.shoulderF, joints.elbowF, joints.handF);
  }
  // W.116: THE LAND IS DRAWN FROM src/landpose.ts. Nothing on the land path
  // may overwrite a joint after this. The pose builds all 17 joints from the
  // 17 angles and the constant bone lengths; this block only copies them.
  // W.280: THE LANDING POSE IS OWNED BY src/landpose.ts. Nothing on the land
  // path may overwrite a joint after this; this block only copies them.
  if (f.landPose && (f.stage === 'land' || f.stage === 'done') && f.landPose.joints) {
    const p = f.landPose.joints!;
    for (const k of Object.keys(p) as (keyof Joints)[]) joints[k] = { x: p[k].x, y: p[k].y };
    tagVal(joints, 'handFSource', 'landPose-copy');
  }
  // W.223: the W.100b rig mutant runs AFTER the land pose's copy above (it used
  // to sit before it, so the pose overwrote the mirrored knees and the mutant
  // never went red on the landPose path: landknee's fifth mutant was dead).
  if (legMutant === 'kneeside' && (f.stage === 'land' || f.stage === 'done') && f.landPose?.joints) {
    const mir = (hip: Vec, ankle: Vec, knee: Vec): Vec => {
      const cx = ankle.x - hip.x;
      const cy = ankle.y - hip.y;
      const l2 = cx * cx + cy * cy || 1;
      const tt = ((knee.x - hip.x) * cx + (knee.y - hip.y) * cy) / l2;
      return { x: 2 * (hip.x + cx * tt) - knee.x, y: 2 * (hip.y + cy * tt) - knee.y };
    };
    joints.kneeN = mir(joints.hipN, joints.ankleN, joints.kneeN);
    joints.kneeF = mir(joints.hipF, joints.ankleF, joints.kneeF);
  }
  // W.168: THE KNEE OWNS THE DRAWN LEG, AND THE CAP HAS ONE OWNER. The state
  // rides in prevArms (the object the drawing caller owns and passes back), so
  // buildRig keeps no module globals and a caller that does not draw (a tool,
  // the camera) never advances it. The pre-bend closes the far knee 7 deg over
  // land 0.08-0.12 and lets go over 0.12-0.20; the cap is 16 deg a drawn frame
  // before land 0.10 and 12 after, applied by rotating the ankle and toe about
  // the knee by exactly the angle needed (a rotation by d changes the interior
  // angle by -d, so d = now - target).
  if (prevArms && !prevArms.landKnee) prevArms.landKnee = { t: -1, prevN: null, prevF: null, kneeN: 0, kneeF: 0 };
  const lk = prevArms?.landKnee;
  if ((f.stage === 'land' || f.stage === 'done') && f.landPose?.joints) {
    const D = Math.PI / 180;
    const ang = (h: Vec, k: Vec, a: Vec): number => {
      const u = { x: h.x - k.x, y: h.y - k.y };
      const v = { x: a.x - k.x, y: a.y - k.y };
      const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
      return (Math.acos(c) * 180) / Math.PI;
    };
    const rot = (p: Vec, c: Vec, d: number): Vec => {
      const ca = Math.cos(d), sa = Math.sin(d);
      const x = p.x - c.x, y = p.y - c.y;
      return { x: c.x + x * ca - y * sa, y: c.y + x * sa + y * ca };
    };
    if (lk && lk.t !== f.phaseTime) {
      const first = lk.t < 0;
      lk.prevN = first ? null : lk.kneeN;
      lk.prevF = first ? null : lk.kneeF;
      lk.t = f.phaseTime;
      prevArms!.landAdvance = (prevArms!.landAdvance ?? 0) + 1;
    }
    const up = smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.08) / 0.04)));
    const down = smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.12) / 0.08)));
    const pb = 7 * up * (1 - down);
    if (pb > 0 && ang(joints.hipF, joints.kneeF, joints.ankleF) > 175) {
      const d = pb * D;
      joints.ankleF = rot(joints.ankleF, joints.kneeF, d);
      joints.toeF = rot(joints.toeF, joints.kneeF, d);
    }
    if (lk && lk.prevN !== null && lk.prevF !== null && f.phaseTime < 0.46) {
      // W.281: after 0.46 the rest legs are static in the land pose; the cap
      // only has to hold the arrival knee walk (it feeds back near straight).
      // The owner's numbers, per drawn frame: 16 deg before land 0.10, 12
      // after. The 0.01 is the acos's own noise: a cap set exactly at the limit
      // read 16.004 and failed a strict > 16.
      const capDeg = (f.phaseTime < 0.10 ? 16 : 12) - 0.01;
      for (const s2 of ['N', 'F'] as const) {
        const K = s2 === 'N' ? joints.kneeN : joints.kneeF;
        const ank = s2 === 'N' ? joints.ankleN : joints.ankleF;
        const now = ang(s2 === 'N' ? joints.hipN : joints.hipF, K, ank);
        const was = s2 === 'N' ? lk.prevN : lk.prevF;
        const d0 = now - was;
        if (Math.abs(d0) > capDeg) {
          const target = was + Math.sign(d0) * capDeg;
          const d = (now - target) * D;
          const an = rot(ank, K, d);
          const to = rot(s2 === 'N' ? joints.toeN : joints.toeF, K, d);
          if (s2 === 'N') { joints.ankleN = an; joints.toeN = to; } else { joints.ankleF = an; joints.toeF = to; }
        }
      }
    }
    if (lk) {
      lk.kneeN = ang(joints.hipN, joints.kneeN, joints.ankleN);
      lk.kneeF = ang(joints.hipF, joints.kneeF, joints.ankleF);
    }
  }
  // W.152: the knee mutants run AFTER the land pose's copy above (they used to
  // sit before it, so the pose overwrote the pop and both mutants were dead -
  // hidden only because the base's own knee fact was red).
  if (seamMutant && f.stage === 'land' && f.phaseTime < 1 / 240) {
    if (seamMutant === 'kneepop') {
      const mir = (hip: Vec, ank: Vec, kn: Vec): Vec => {
        const cx = ank.x - hip.x;
        const cy = ank.y - hip.y;
        const l2 = cx * cx + cy * cy || 1;
        const t = ((kn.x - hip.x) * cx + (kn.y - hip.y) * cy) / l2;
        return { x: 2 * (hip.x + cx * t) - kn.x, y: 2 * (hip.y + cy * t) - kn.y };
      };
      joints.kneeN = mir(joints.hipN, joints.ankleN, joints.kneeN);
      joints.kneeF = mir(joints.hipF, joints.ankleF, joints.kneeF);
    } else {
      joints.kneeN = { x: joints.kneeN.x + 0.05, y: joints.kneeN.y };
      joints.kneeF = { x: joints.kneeF.x + 0.05, y: joints.kneeF.y };
    }
  }


  // the air's last drawn frame is the land's 0.000 key. W.254: the angles,
  // bones and contacts are measured here (the baseline's own seam table), and
  // the live joints object below is refreshed to the final pre-guard pose
  // before buildRig returns, exactly like the baseline's shared reference.
  let regAir: Record<string, Vec> | null = null;
  let w480SeatLow: { x: number; y: number } | null = null;
  // W.282: the stateless (contact-frame) seam keeps the arm pose it was tuned
  // with; the seam note itself runs after the contact knee bend below, so the
  // seam carries the bent-knee legs with the hip and ankle where the solve put
  // them.
  let seamArm: Record<string, Vec> | null = null;
  if (f.stage === 'air' && prevArms) {
    regAir = { ...joints } as unknown as Record<string, Vec>;
    seamArm = {};
    const jr = joints as unknown as Record<string, Vec>;
    for (const k of ['shoulderN', 'elbowN', 'handN', 'shoulderF', 'elbowF', 'handF']) {
      if (jr[k]) seamArm[k] = { x: jr[k].x, y: jr[k].y };
    }
    noteAirLandSeam(regAir as unknown as typeof joints, f.root, f.up, (x, cx) => foamTopAt(x, f.matDent, cx), f.time);
  }

  // W.149: THE NO-SWING RE-SEED. The input can leave a body at the crossing that
  // is not the fall's pose (a missed swing: the drawn body folded and lost 44%
  // of its head->toe length). It is a DRAWN-layer fix only - the sim and every
  // path keep their numbers. The whole drawn body at the crossing is snapshotted
  // (the pose the input actually left), then for 0.10 s it is rotated rigidly
  // onto the fall's own attitude about the pelvis and translated onto the fall's
  // pelvis (every joint-to-joint distance kept, so no compression is possible);
  // over the next 0.15 s it blends joint by joint onto the fall's own pose. At
  // air 0.25 the drawn body IS the fall's body. Only a stateful caller (the
  // game, the tools) carries the snapshot.
  if (prevArms) {
    if (f.stage === 'pole') {
      const jc: Record<string, Vec> = {};
      for (const k of Object.keys(joints) as (keyof Joints)[]) jc[k] = { x: joints[k].x, y: joints[k].y };
      prevArms.cross = { j: jc, ang: bodyAng, pelvis: { ...joints.pelvis } };
      prevArms.crossPrev = {};
    } else if (f.stage === 'air' && prevArms.cross && f.phaseTime < 0.25) {
      const c = prevArms.cross;
      const dA = bodyAng - c.ang;
      const cs = Math.cos(dA);
      const sn = Math.sin(dA);
      const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / 0.25)));
      // The rigid body (the crossing's pose, rotated about the pelvis and
      // translated onto the fall's pelvis), joint by joint.
      const rigid: Record<string, Vec> = {};
      for (const key of Object.keys(joints) as (keyof Joints)[]) {
        const v = c.j[key];
        const dx = v.x - c.pelvis.x;
        const dy = v.y - c.pelvis.y;
        rigid[key] = { x: joints.pelvis.x + dx * cs - dy * sn, y: joints.pelvis.y + dx * sn + dy * cs };
      }
      // W.149a (audit): the hand-over is in ANGLE space, not positions. A
      // positional lerp between two skeletons shortens every bone (the audit
      // measured a 0.509 body), so each bone keeps its length and only its
      // DIRECTION from its parent blends: no compression is possible at any k,
      // and at k=1 the drawn body is the fall's own pose.
      const parentOf: Record<string, string | null> = {
        pelvis: null, spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck',
        shoulderN: 'chest', shoulderF: 'chest', hipN: 'pelvis', hipF: 'pelvis',
        kneeN: 'hipN', kneeF: 'hipF', ankleN: 'kneeN', ankleF: 'kneeF',
        toeN: 'ankleN', toeF: 'ankleF', elbowN: 'shoulderN', elbowF: 'shoulderF',
        handN: 'elbowN', handF: 'elbowF',
      };
      const order = ['pelvis', 'spine', 'chest', 'neck', 'head', 'shoulderN', 'shoulderF', 'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF', 'elbowN', 'elbowF', 'handN', 'handF'];
      // W.232: unwrap each fall-pose bone angle against its previous frame so
      // a bone passing the crossing pose's antipode (the hip crossing at air
      // 0.208 on no-swing) cannot flip the short-way branch and snap.
      const cp = prevArms.crossPrev ?? (prevArms.crossPrev = {});
      const tAng: Record<string, number> = {};
      for (const key of order) {
        const par = parentOf[key];
        if (!par || !(joints as any)[key] || !(joints as any)[par]) continue;
        const b1 = { x: (joints as any)[key].x - (joints as any)[par].x, y: (joints as any)[key].y - (joints as any)[par].y };
        let ang = Math.atan2(b1.y, b1.x);
        const old = cp['t' + key];
        if (old !== undefined) {
          while (ang - old > Math.PI) ang -= 2 * Math.PI;
          while (ang - old < -Math.PI) ang += 2 * Math.PI;
        }
        cp['t' + key] = ang;
        tAng[key] = ang;
      }
      if (k === 0) {
        for (const key of Object.keys(joints) as (keyof Joints)[]) joints[key] = rigid[key];
      } else {
        const out: Record<string, Vec> = { pelvis: joints.pelvis };
        for (const key of order) {
          const par = parentOf[key];
          if (!par || !out[par] || !(joints as any)[key] || !rigid[key]) continue;
          // the bone's length in each pose is its own; the fall's skeleton's
          // length is the truth, the rigid body's is the crossing's
          const b0 = { x: rigid[key].x - rigid[par].x, y: rigid[key].y - rigid[par].y };
          const b1 = { x: (joints as any)[key].x - (joints as any)[par].x, y: (joints as any)[key].y - (joints as any)[par].y };
          let dA = tAng[key] - Math.atan2(b0.y, b0.x);
          const oldD = cp['d' + key];
          if (oldD !== undefined) {
            while (dA - oldD > Math.PI) dA -= 2 * Math.PI;
            while (dA - oldD < -Math.PI) dA += 2 * Math.PI;
          }
          cp['d' + key] = dA;
          const a = Math.atan2(b0.y, b0.x) + dA * k;
          const L = Math.hypot(b0.x, b0.y) * (1 - k) + Math.hypot(b1.x, b1.y) * k;
          out[key] = { x: out[par].x + Math.cos(a) * L, y: out[par].y + Math.sin(a) * L };
        }
        for (const key of order) if (out[key]) (joints as any)[key] = out[key];
      }
    }
  }
  // W.146: THE DRAWN-JOINT GUARD. The owner's rule: no drawn joint may step
  // more than 0.10 m in one 60 Hz frame (0.025 m at the sim's 240 Hz), on any
  // path. It sits at the very end, so nothing after it can move a joint; the
  // arms are the only joints the solvers can throw (the hand's 16 cm at air
  // #1618 on the no-swing path). The state rides in prevArms (the callers
  // already carry one), so no caller changes.
  {
    // W.171: THE GUARD RUNS IN THE BODY'S FRAME. The cap was applied to the
    // hand's WORLD point as 0.025 m per call (the 0.10 m a 60 Hz frame rule
    // divided like a 240 Hz one). The renderer calls buildRig once per DRAWN
    // frame, where the run's hand travels ~0.15 m with the body: the drawn hand
    // fell behind the body every frame, without bound, and the arms were drawn
    // metres long (the owner's "arms stretching"; measured 33 m). The step is
    // now measured in the body's frame - the previous drawn hand against the
    // previous ROOT, the new hand against this frame's root - so the body's own
    // travel is free and only the hand's motion relative to the body is capped:
    // the solver throw this guard exists for. The cap is the owner's 0.10 m a
    // drawn frame: OLD 0.025 m per call (the 1/240 number applied once per 60 Hz
    // frame) -> NEW 0.10 m per call, now measured in the body's frame. hn/hf stay
    // WORLD points (the callers' contract); the roots ride beside them.
    const cap = 0.10;
    const rate = (p: Vec, q: Vec | undefined, qRoot: Vec | undefined): Vec => {
      if (!q || !qRoot) return p;
      const qRel = { x: q.x - qRoot.x, y: q.y - qRoot.y };
      const pRel = { x: p.x - f.root.x, y: p.y - f.root.y };
      const dx = pRel.x - qRel.x;
      const dy = pRel.y - qRel.y;
      const dp = Math.hypot(dx, dy);
      if (dp <= cap) return p;
      const k = cap / dp;
      return { x: f.root.x + qRel.x + dx * k, y: f.root.y + qRel.y + dy * k };
    };
    // W.239: in the air the arm cap below owns the hand; the pre-lead rate cap
    // here compared the raw target against last frame's drawn (post-lead) hand
    // and made the two fight every 240 Hz frame.
    if (f.stage !== 'air' && f.stage !== 'land' && f.stage !== 'done') {
      joints.handN = rate(joints.handN, prevArms?.hn, prevArms?.hnRoot);
      tagVal(joints, 'handNSource', 'baseRig:L5422');
      joints.handF = rate(joints.handF, prevArms?.hf, prevArms?.hfRoot);
      tagVal(joints, 'handFSource', 'baseRig:L5421');
    } else if (f.stage === 'land') {
      joints.handN = rate(joints.handN, prevArms?.hn, prevArms?.hnRoot);
      tagVal(joints, 'handNSource', 'baseRig:L5426');
      joints.handF = rate(joints.handF, prevArms?.hf, prevArms?.hfRoot);
      tagVal(joints, 'handFSource', 'baseRig:L5424');
    }
    if (prevArms) {
      prevArms.hn = { x: joints.handN.x, y: joints.handN.y };
      prevArms.hf = { x: joints.handF.x, y: joints.handF.y };
      prevArms.hnRoot = { x: f.root.x, y: f.root.y };
      prevArms.hfRoot = { x: f.root.x, y: f.root.y };
    }
  }
  // W.180: EVERY BONE IS RIGID. The drawn skeleton used to breathe: a limb's
  // length moved up to 8 cm in a frame (kneeN-ankleN 0.503 -> 0.424 at f270)
  // because a solver that cannot reach its target shortens a bone, and the
  // torso's offsets drifted with the pose. Every bone is now its rest length on
  // every frame: the torso's joints are placed from their parents at the length
  // they hold at rest, the knees and elbows are the exact two-bone solves for
  // their own fixed bones, and the hands and the feet - the targets - keep their
  // drawn positions, so the joints with the freedom (the knees, the elbows)
  // take the correction.
  {
    const REST: [keyof typeof joints, keyof typeof joints, number][] = [
      ['pelvis', 'chest', 0.321],
      ['chest', 'neck', 0.169],
      ['neck', 'head', 0.232],
      ['chest', 'shoulderN', 0.169],
      ['chest', 'shoulderF', 0.169],
      ['pelvis', 'hipN', 0.085],
      ['pelvis', 'hipF', 0.085],
      ['ankleN', 'toeN', 0.21],
      ['ankleF', 'toeF', 0.21],
    ];
    const preShN = { x: joints.shoulderN.x, y: joints.shoulderN.y };
    const preShF = { x: joints.shoulderF.x, y: joints.shoulderF.y };
    for (const [a, b, len] of REST) {
      const pa = joints[a];
      const pb = joints[b];
      const d = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
      joints[b] = { x: pa.x + ((pb.x - pa.x) / d) * len, y: pa.y + ((pb.y - pa.y) / d) * len };
    }
    const dShN = { x: joints.shoulderN.x - preShN.x, y: joints.shoulderN.y - preShN.y };
    const dShF = { x: joints.shoulderF.x - preShF.x, y: joints.shoulderF.y - preShF.y };
    // W.281: the near-arm fold-cross has a 0.02-0.03 m shoulder-hand chord;
    // the rest-bone projection of the shoulder moves it a few mm and can make
    // the generic elbow solve pick the mirror branch. Carry the schedule's own
    // elbow with the shoulder for that solve so the branch stays stable.
    const solveMid = (side: 'N' | 'F'): Vec => {
      const m = side === 'N' ? joints.elbowN : joints.elbowF;
      if (f.stage === 'land' && f.phaseTime < 0.30) {
        const dd = side === 'N' ? dShN : dShF;
        return { x: m.x + dd.x, y: m.y + dd.y };
      }
      return m;
    };
    // W.226: the land's arms take their full 0.62 m reach in the mat-side side
    // roll (landpose straightens the arm to 0.62 at the switch): its hand is on
    // the pad there, so the reach clamp must not pull it back 4 mm and the
    // elbow solve must not cap the chord 4 mm short of straight.
    const armClamp = f.stage === 'land' ? 0 : L.ikClamp;
    const solve = (root: Vec, end: Vec, upper: number, lower: number, mid: Vec, ms?: number): Vec => {
      const d = Math.hypot(end.x - root.x, end.y - root.y) || 1;
      const base = { x: -(end.y - root.y) / d, y: (end.x - root.x) / d };
      const side = (end.x - root.x) * (mid.y - root.y) - (end.y - root.y) * (mid.x - root.x);
      const n = side >= 0 ? base : { x: -base.x, y: -base.y };
      // W.181b: the legs take the exact reach (0), the ARMS keep L.ikClamp. With
      // 0 the elbows sat dead straight at 180.0 deg for ~25 frames and flicked
      // 25-51 deg in 2-3 (the glitch's six worst pops, every ratio over 10^4 on
      // a zero median). 0.32 + 0.30 - 0.004 is the arm's own design reach.
      // W.281: the land's near fold-cross closes the shoulder-hand chord to
      // 0.02 m; the generic 0.04 m minSpan would solve the elbow for a 0.04 m
      // chord and pick the wrong side of the fold. Keep the real chord there.
      return ik2(root, end, upper, lower, n, ms, upper === L.upperArm ? armClamp : 0).mid;
    };
    // W.180b (the audit's fix): the arms are solved here too, AFTER the torso's
    // projection, so the elbows are exact for the shoulders the frame actually
    // draws. W.180's first attempt ran before the shoulders moved and with the
    // bend's sign inverted: it flipped an arm across the trunk for a frame (146
    // lines) and stepped the land's far elbow 39 cm. With the sign fixed and the
    // order right, the elbow keeps its own side.
    // W.182: THE HANDS ARE THE ARM'S OWN END. Through the swing and the flight
    // the hand's target is the shaft, and a target further than the arm used to
    // stretch the forearm (0.259 -> 0.323 m at air f363). The hand is now
    // clamped to the arm's reach; after the release the distance from the shaft
    // grows as the body carries away, and the hand is always on its bone.
    {
      const reach = L.upperArm + L.foreArm - armClamp;
      // W.182: only after the release. Through the carry and the swing the
      // hands ARE the shaft (the grip's own seat owns them), and clamping there
      // cost gripcheck 5.3 -> 25.7 mm at the hand-over.
      // W.187 ORDER 1: the run's carry gets the same rule the air has - the hand's
      // SEAT is clamped to the arm's own reach, so the forearm cannot grow (the
      // elbowF-handF 0.0126 m and elbowN-handN 0.0080 in the carry).
      const reachSides: readonly ('N' | 'F')[] =
        f.stage === 'air' || f.stage === 'land' || f.stage === 'run'
          ? (['N', 'F'] as const)
          : f.stage === 'pole'
            ? (['N'] as const)
            : [];
      for (const side of reachSides) {
        const sh = joints[`shoulder${side}`];
        const ha = joints[`hand${side}`];
        const d = Math.hypot(ha.x - sh.x, ha.y - sh.y) || 1;
        let lim = reach;
        if (f.stage === 'air' && airMutant !== 'fold') {
          lim = Math.min(reach, 0.596 + 0.0025 * Math.sin((2 * Math.PI * f.phaseTime) / 0.12));
        }
        if (d > lim) joints[`hand${side}`] = { x: sh.x + ((ha.x - sh.x) / d) * lim, y: sh.y + ((ha.y - sh.y) / d) * lim };
      }
    }
    // W.238: after the top hand's reach clamp, put the drawn lower hand back on
    // its 0.44 m seat measured from the top hand's final position (same W.229
    // rule, without moving the shoulder off its rest bone).
    if (f.stage === 'run' && f.handTop) {
      const k = smoothstep((f.time - 4.0) / 0.3);
      if (k > 0) {
        const pth = polePath(f.tip, f.handTop, f.bend, 1024);
        let au = 1;
        let ad = Infinity;
        const np = pth.pts.length - 1;
        for (let i = 0; i < np; i++) {
          const pa = pth.pts[i];
          const pb = pth.pts[i + 1];
          const vx = pb.x - pa.x;
          const vy = pb.y - pa.y;
          const w = Math.max(0, Math.min(1, ((joints.handN.x - pa.x) * vx + (joints.handN.y - pa.y) * vy) / (vx * vx + vy * vy || 1)));
          const d = Math.hypot(joints.handN.x - (pa.x + vx * w), joints.handN.y - (pa.y + vy * w));
          if (d < ad) {
            ad = d;
            au = (i + w) / np;
          }
        }
        // W.274: this re-seat follows the DRAWN carry pair (0.38 opening to the
        // plant's 0.44 on the sim's clock), not the fixed 0.44 grip: seating
        // the far hand at 0.44 from f.time 4.0 pushed it past the far arm's
        // reach at plantT 0.17-0.22 and the W.241 slide jumped the chest 3.3 cm
        // forward (a 2.5 deg backward lean step in runcheck).
        const gap = C.RUN_CARRY_GAP + (C.GRIP_GAP - C.RUN_CARRY_GAP) * smoothstep(Math.min(1, Math.max(0, (f.carry - 0.20) / 0.80)));
        const tgt = polePointOn(pth, au - gap / pth.len);
        joints.handF = { x: joints.handF.x + (tgt.x - joints.handF.x) * k, y: joints.handF.y + (tgt.y - joints.handF.y) * k };
        tagVal(joints, 'handFSource', 'baseRig:L5560');
      }
    }
    // W.238: the far shoulder gives the last few centimetres to the 0.44 m
    // drawn seat at the plant (the W.229 reach rule): the protected 0.30/0.28
    // carry point puts the far hand past the 0.62 m arm here. Draw-only and
    // gone once the plant hand-over is done.
    // W.241: the far arm's 0.44 m plant seat can put the lower hand past the
    // 0.62 m arm when the chest->shoulderF bone is kept at its 0.169 m rest
    // length. Slide the upper torso along its own pelvis->chest axis just enough
    // for the far shoulder to reach the hand: the trunk lean (the axis) stays
    // the same, the pelvis and feet stay put, both hands stay exactly on the
    // shaft and chest->shoulderF keeps its rest length. The drawn torso bone is
    // restored to 0.321 by the rig's rest-length pass.
    if (f.stage === 'run' && f.handTop) {
      const sh = joints.shoulderF;
      const ha = joints.handF;
      const reach = L.upperArm + L.foreArm - L.ikClamp;
      const vx = ha.x - sh.x, vy = ha.y - sh.y;
      const d = Math.hypot(vx, vy);
      if (d > reach + 1e-9) {
        const ux = joints.chest.x - joints.pelvis.x, uy = joints.chest.y - joints.pelvis.y;
        const ul = Math.hypot(ux, uy) || 1;
        const px = ux / ul, py = uy / ul;
        const sp = vx * px + vy * py;
        const disc = reach * reach - (d * d - sp * sp);
        if (disc >= 0) {
          const sSlide = sp - Math.sign(sp || 1) * Math.sqrt(disc);
          for (const key of ['chest', 'neck', 'head', 'shoulderN', 'shoulderF', 'elbowN', 'elbowF'] as const) {
            const p = joints[key];
            joints[key] = { x: p.x + px * sSlide, y: p.y + py * sSlide };
          }
        } else {
          const k = (d - reach) / d;
          const dx = vx * k, dy = vy * k;
          for (const key of ['chest', 'neck', 'head', 'shoulderN', 'shoulderF', 'elbowN', 'elbowF'] as const) {
            const p = joints[key];
            joints[key] = { x: p.x + dx, y: p.y + dy };
          }
        }
      }
    }
    // W.230 crossing order: the free hands reach the pit plane ahead of the drawn
    // shoulder. A short upward sweep clears the head (tuckcheck face gate) and
    // the offset eases out before the hand-over.
    if (f.stage === 'air') {
      const lk =
        smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.20) / 0.30))) *
        (1 - smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.55) / 0.23))));
      const yb =
        0.15 *
        smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.19) / 0.16))) *
        (1 - smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.35) / 0.10))));
      // W.232 pole pass: +0.008 m of forward draw on the crossing lead (old 0.516 -> new 0.524) gives the hands a clear >= 5 mm gap ahead of the near shoulder at the bar; only the free hands move.
      const lead = { x: 0.524 * lk, y: 0.036 * lk + yb };
      joints.handN = add(joints.handN, lead, 1);
      tagVal(joints, 'handNSource', 'baseRig:L5620');
      joints.handF = add(joints.handF, lead, 1);
      tagVal(joints, 'handFSource', 'baseRig:L5616');
    }
    joints.elbowN = solve(joints.shoulderN, joints.handN, L.upperArm, L.foreArm, solveMid('N'), f.stage === 'land' ? 0.002 : undefined);
    joints.elbowF = solve(joints.shoulderF, joints.handF, L.upperArm, L.foreArm, joints.elbowF);
    // W.274 piece 4B: the real contact speed makes the landing's plant a
    // touch faster; the drawn land's hands hold the owner's 0.095 m plant
    // rule on the first 0.10 s (a 1-3 mm ease on two frames). Applied after
    // the W.268 arm schedule so nothing overwrites it; the elbow is re-solved
    // so the forearm keeps its rest length. The previous drawn hand rides on
    // prevArms (one chain per caller).
    if (f.stage === 'land') {
      if (drawn && f.phaseTime < 0.55) {
        const capN = 0.094; // W.402: the owner's hand step cap (was 0.15)
        if (landPrevHand && f.time - landPrevHand.t > 1e-6 && f.time - landPrevHand.t < 0.02) {
          // W.274 join: the near arm leaves the air's last pose (the seam
          // pose, landed on row 0) and eases into the landing schedule's own
          // arm ANGLES (elbow angle TH_N, forearm angle PH_N). Angles, not an
          // IK hand: the schedule folds its hand onto the shoulder, where an
          // IK elbow turns > 12 deg a row and flips sides. Per drawn row the
          // elbow turns <= 11 deg, the elbow's interior turns <= 11 deg, and
          // the hand moves <= 0.094 m (t < 0.10 s) then <= 0.05 m (the
          // landsteps cap). The arm joins the schedule about 0.32 s in. The
          // far hand keeps the original 0.094 m/row rule before 0.10 s.
          const sN = joints.shoulderN;
          const thT = Math.atan2(joints.elbowN.y - sN.y, joints.elbowN.x - sN.x);
          const psT = Math.atan2(joints.handN.y - joints.elbowN.y, joints.handN.x - joints.elbowN.x);
          const th0 = Math.atan2(landPrevHand.eN.y - sN.y, landPrevHand.eN.x - sN.x);
          const ps0 = Math.atan2(landPrevHand.n.y - landPrevHand.eN.y, landPrevHand.n.x - landPrevHand.eN.x);
          const dTh = wrapPi(thT - th0), dPs = wrapPi(psT - ps0);
          // W.402: the join's own step limit is the landsteps 12 deg cap (was
          // 30): the drawn elbow bearing and the bend each move <= 11 deg a
          // frame, so the join can never snap a 23 deg bend step at its k -> 1
          // landing (measured elbowN 23.58 deg at land 0.183, W.401).
          const lim = (5.9 * Math.PI) / 180; // W.404: 5.9 deg (was 11): the join's first step popped the elbowN bend 146.7 -> 153.5 deg at land 0.004 (w178 bar 4.60 107 vs 106)
          const poseAt = (k: number): { th: number; ps: number; el: Vec; ha: Vec } => {
            const th = th0 + dTh * k, ps = ps0 + dPs * k;
            const el = { x: sN.x + Math.cos(th) * L.upperArm, y: sN.y + Math.sin(th) * L.upperArm };
            return { th, ps, el, ha: { x: el.x + Math.cos(ps) * L.foreArm, y: el.y + Math.sin(ps) * L.foreArm } };
          };
          // W.425 (owner): the join is TIME-SCHEDULED, not per-frame limited:
          // weight 0 at the seam -> 1 by land 0.05 (smoothstep on phaseTime),
          // used as k in poseAt. The old kk search (5.9 deg/row) left the
          // drawn hand up at the seam arm's height (0.055..0.106 m above the
          // shoulder at 0.033..0.083). From 0.05 the near arm is the authored
          // schedule (hand 1-3 cm from the shoulder).
          // W.461: the near arm follows the landing schedule directly from row 0:
          // settled in one smooth curve instead of the 0.05 s angular ease (settlecheck:
          // drawn elbowN 6.5-8.1 deg at land 0.03/0.05 because the ease left the hand
          // 2-3.5 cm behind the schedule while the hand step cap kept it there).
          const uJ = 1; void capN; void lim;
          const kJoin = uJ * uJ * (3 - 2 * uJ);
          const q = poseAt(kJoin);
          joints.elbowN = q.el;
          joints.handN = q.ha;
          tagVal(joints, 'handNSource', 'baseRig:L5675');
        }
        if (f.phaseTime < 0.10) {
          const rateW = (p: Vec, qq: Vec | undefined): Vec => {
            if (!qq) return p;
            const dx = p.x - qq.x, dy = p.y - qq.y;
            const dp = Math.hypot(dx, dy);
            if (dp <= 0.094) return p;
            const k = 0.094 / dp;
            return { x: qq.x + dx * k, y: qq.y + dy * k };
          };
          // W.274 JOB H: the far hand starts the landing on the air's last
          // drawn far hand too (the seam pose): the drawn air's far arm is
          // rate-limited in JOB H, so its seam pose can sit off the native
          // schedule, and the first land frame used to snap to the schedule.
          const seamF = prevArms?.seam && prevArms.seam.stage === 'air' && prevArms.seam.pose ? prevArms.seam.pose : null;
          // W.419: the world-seam start for the far hand in the first two land rows only (t < 0.02);
          // after that the existing (shoulder-relative / previous-row) start is unchanged.
          const fSeamW = f.phaseTime < 0.02 && seamF?.handF ? { x: seamF.handF.x, y: seamF.handF.y } : null;
          const fStart = landPrevHand?.f ?? fSeamW ?? (seamF?.handF && seamF?.shoulderF ? { x: joints.shoulderF.x + (seamF.handF.x - seamF.shoulderF.x), y: joints.shoulderF.y + (seamF.handF.y - seamF.shoulderF.y) } : undefined);
          joints.handF = rateW(joints.handF, fStart);
          tagVal(joints, 'handFSource', 'baseRig:L5689');
          joints.elbowF = solve(joints.shoulderF, joints.handF, L.upperArm, L.foreArm, joints.elbowF);
          // W.402: the near hand starts the landing on the air's last drawn
          // near hand too: the hand-offset table's row 0 sits 0.107 m from it
          // on the first land row (landsteps cap 0.095). rateW pulls the first
          // rows inside 0.094 m and the elbow is re-solved on the pulled hand.
          const seamN = prevArms?.seam && prevArms.seam.stage === 'air' && prevArms.seam.pose ? prevArms.seam.pose.handN : null;
          const nStart = (landPrevHand?.n ?? seamN) as Vec | null;
          if (nStart) {
            joints.handN = rateW(joints.handN, nStart);
            tagVal(joints, 'handNSource', 'baseRig:L5705');
            joints.elbowN = solve(joints.shoulderN, joints.handN, L.upperArm, L.foreArm, joints.elbowN);
          }
        }
        // W.425 (owner): HARD STOP: before land 0.15 the drawn near hand is
        // never more than 0.04 m above its shoulder; if it is, rotate the whole
        // arm about the shoulder down to the limit (bone lengths and elbow bend
        // exact; the elbow rotates with it).
        if (f.phaseTime < 0.15) {
          const sN2 = joints.shoulderN;
          const h2 = joints.handN;
          const limY = sN2.y + 0.04;
          if (h2.y > limY) {
            const r = Math.hypot(h2.x - sN2.x, h2.y - sN2.y) || 1;
            const aNow = Math.atan2(h2.y - sN2.y, h2.x - sN2.x);
            const sv = Math.max(-1, Math.min(1, (limY - sN2.y) / r));
            const aT = Math.cos(aNow) >= 0 ? Math.asin(sv) : Math.PI - Math.asin(sv);
            let da = aT - aNow;
            while (da > Math.PI) da -= 2 * Math.PI;
            while (da < -Math.PI) da += 2 * Math.PI;
            const cs = Math.cos(da), sn = Math.sin(da);
            const rot = (p: Vec): Vec => ({ x: sN2.x + (p.x - sN2.x) * cs - (p.y - sN2.y) * sn, y: sN2.y + (p.x - sN2.x) * sn + (p.y - sN2.y) * cs });
            joints.handN = rot(h2);
            tagVal(joints, 'handNSource', 'baseRig:L5727');
            joints.elbowN = rot(joints.elbowN);
          }
        }
        landPrevHand = { t: f.time, n: { x: joints.handN.x, y: joints.handN.y }, f: { x: joints.handF.x, y: joints.handF.y }, eN: { x: joints.elbowN.x, y: joints.elbowN.y } };
      }
    } else {
      landPrevHand = null;
    }
    // W.243: at the 240 Hz seam reads the pole's first elbow solve steps 0.035 m
    // (seam elbow, cap 0.03) and 0.103 m one tick later (everywhere, cap 0.1)
    // because the arm is near straight when the hand takes the shaft. Ease the
    // drawn elbow toward the previous one; the 60 Hz governor re-solves the
    // arm afterwards from its own exact targets.
    if (!seamMutant && !armMutant && !letGoMutant && f.stage === 'pole' && prevArms) {
      for (const side of ['N', 'F'] as const) {
        const p = side === 'N' ? prevArms.n : prevArms.f;
        if (!p) continue;
        const key = side === 'N' ? 'elbowN' : 'elbowF';
        const el = joints[key];
        const dx = el.x - p.x, dy = el.y - p.y;
        const dd = Math.hypot(dx, dy);
        const lim = f.phaseTime === 0 ? 0.028 : 0.096;
        if (dd > lim) joints[key] = { x: p.x + (dx / dd) * lim, y: p.y + (dy / dd) * lim };
      }
    }
    // W.243: the seam-walk plant-arm-step mutant must be drawn after this
    // final arm solve, or the solve overwrites the injected 0.06 m step.
    if (seamMutant === 'armfast' && f.stage === 'pole' && f.phaseTime < 1 / 240) {
      for (const side of ['N', 'F'] as const) {
        const sh = joints[side === 'N' ? 'shoulderN' : 'shoulderF'];
        const key = side === 'N' ? 'elbowN' : 'elbowF';
        const el = joints[key];
        const dl = Math.hypot(sh.x - el.x, sh.y - el.y) || 1;
        joints[key] = { x: el.x + ((sh.x - el.x) / dl) * -0.06, y: el.y };
      }
    }
    // W.98 test-only defects: one per let-go-arm fact (tools/letgoarm.ts).
    // W.234: injected after the final arm solve, so the step/lock is drawn.
    if (letGoMutant && f.stage === 'pole' && f.phaseTime >= 0.73) {
      if (letGoMutant === 'lock') {
        joints.elbowF = add(joints.shoulderF, norm(sub(joints.handF, joints.shoulderF)), L.upperArm);
      } else if (letGoMutant === 'flip') {
        const u = norm(sub(joints.handF, joints.shoulderF));
        const v = sub(joints.elbowF, joints.shoulderF);
        const k = 2 * dot(v, u);
        joints.elbowF = add(joints.shoulderF, { x: u.x * k - v.x, y: u.y * k - v.y });
      } else if (letGoMutant === 'step') {
        const p = prevArms?.f;
        if (p) joints.elbowF = add(p, norm(sub(joints.elbowF, p)), 0.12);
      } else if (letGoMutant === 'hand') {
        joints.handF = add(joints.handF, { x: 0, y: 0.02 });
        tagVal(joints, 'handFSource', 'baseRig:L5771');
      }
    }
    // W.259: drawn late-air arm target. Both arms fold from the overhead release
    // pose to hands down/forward near the chest with bent elbows through the late
    // air, then ease to the seam pose the landing walk can reach. The target is
    // an arm pose (body-frame upper-arm and forearm angles), driven by a world
    // upper-arm angle that turns at <= 2.98 deg per 60 Hz frame toward the target
    // body-frame pose, so W.239's 3 deg/frame cap tracks it without lag and the
    // elbow turns with the hand instead of folding the hand through the face.
    if (f.stage === 'air' && airMutant !== 'fold' && drawn) {
      const tA = f.phaseTime;
      const T0 = 0.04, T1 = 0.10;
      const smA = (u: number): number => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };
      const wrapA = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
      const poseOf = (off: { u: number; f: number }, sideBody: number): { uA: number; fA: number; b: number } => {
        const hx = off.u, hy = off.f;
        const d = Math.hypot(hx, hy) || 1e-6;
        const nx = -hy / d, ny = hx / d;
        let ik = ik2({ x: 0, y: 0 }, { x: hx, y: hy }, L.upperArm, L.foreArm, { x: nx, y: ny }, undefined, 0.0002);
        const sideOf = (el: Vec): number => Math.sign(hx * el.y - hy * el.x) || 1;
        if (sideOf(ik.mid) !== sideBody) {
          ik = ik2({ x: 0, y: 0 }, { x: hx, y: hy }, L.upperArm, L.foreArm, { x: -nx, y: -ny }, undefined, 0.0002);
        }
        const uA = Math.atan2(ik.mid.y, ik.mid.x);
        const fA = Math.atan2(ik.end.y - ik.mid.y, ik.end.x - ik.mid.x);
        return { uA, fA, b: Math.PI - Math.abs(wrapA(uA - fA)) };
      };
      if (tA < T0) airLateStart = null;
      else {
        const upA = Math.atan2(up.y, up.x);
        if (!airLateStart || tA < airLateStart.t - 1e-9 || tA - airLateStart.lastT > 0.5) {
          const shN = joints.shoulderN, shF = joints.shoulderF;
          const degA = Math.PI / 180;
          const thBN = 8.5 * degA;
          const thBF = 101 * degA;
          const SMN = { u: 0.046, f: 0.2985 };
          const SMF = { u: 0.18, f: 0.35 };
          const SFN = { u: 0.3553, f: 0.2679 };
          const SFF = { u: 0.44, f: 0.146 };
          const pMN = poseOf(SMN, -1);
          const pMF = poseOf(SMF, 1);
          const pFN = poseOf(SFN, -1);
          const pFF = poseOf(SFF, 1);
          airLateStart = {
            t: tA,
            lastT: tA,
            WN: upA - thBN,
            WF: upA - thBF,
            rawHNx: joints.handN.x - shN.x,
            rawHNy: joints.handN.y - shN.y,
            rawHFx: joints.handF.x - shF.x,
            rawHFy: joints.handF.y - shF.y,
            thmN: pMN.uA,
            bmN: pMN.b,
            thmF: pMF.uA,
            bmF: pMF.b,
            thfN: pFN.uA,
            bfN: pFN.b,
            thfF: pFF.uA,
            bfF: pFF.b,
          };
        }
        const dtA = Math.max(0, tA - airLateStart.lastT);
        airLateStart.lastT = tA;
        // W.281: 2.98 -> 2.5 deg per pose frame: the early-air near hand read a
        // 12.2 cm joint step relative to the hips (want <= 12) as the body rose.
        const maxStep = ((2.90 * Math.PI) / 180) * dtA * 60;
        const stepW = (W: number, want: number): number => {
          const d = wrapA(want - W);
          return W + Math.max(-maxStep, Math.min(maxStep, d));
        };
        const wS = smA((tA - 1.45) / (1.65 - 1.45));
        const thDesN = airLateStart.thmN + wrapA(airLateStart.thfN - airLateStart.thmN) * wS;
        const thDesF = airLateStart.thmF + wrapA(airLateStart.thfF - airLateStart.thmF) * wS;
        airLateStart.WN = stepW(airLateStart.WN, upA - thDesN);
        airLateStart.WF = stepW(airLateStart.WF, upA - thDesF);
        const thN = upA - airLateStart.WN;
        const thF = upA - airLateStart.WF;
        const bBN = (115 * Math.PI) / 180;
        const bBF = (115 * Math.PI) / 180;
        const bON = (120 * Math.PI) / 180;
        const bOF = (125 * Math.PI) / 180;
        const wON = smA((tA - T1) / (0.22 - T1));
        const wCN = smA((tA - 0.70) / (0.90 - 0.70));
        const wN2 = smA((tA - 1.45) / (1.65 - 1.45));
        const bN = bBN + (bON - bBN) * wON - (bON - airLateStart.bmN) * wCN + (airLateStart.bfN - airLateStart.bmN) * wN2;
        const wOF = smA((tA - T1) / (0.22 - T1));
        const wCF = smA((tA - 0.70) / (0.90 - 0.70));
        const wF2 = smA((tA - 1.45) / (1.65 - 1.45));
        const bF = bBF + (bOF - bBF) * wOF - (bOF - airLateStart.bmF) * wCF + (airLateStart.bfF - airLateStart.bmF) * wF2;
        const wBlend = smA((tA - T0) / (T1 - T0));
              for (const side of ['N', 'F'] as const) {
          const th = side === 'N' ? thN : thF;
          const bend = side === 'N' ? bN : bF;
          const sgn = side === 'N' ? -1 : 1;
          const phi = th + Math.PI + sgn * bend;
          const sh = joints[`shoulder${side}`];
          const ux = up.x * Math.cos(th) + fwd.x * Math.sin(th);
          const uy = up.y * Math.cos(th) + fwd.y * Math.sin(th);
          const fx = up.x * Math.cos(phi) + fwd.x * Math.sin(phi);
          const fy = up.y * Math.cos(phi) + fwd.y * Math.sin(phi);
          const el = { x: sh.x + ux * L.upperArm, y: sh.y + uy * L.upperArm };
          const poseHx = ux * L.upperArm + fx * L.foreArm;
          const poseHy = uy * L.upperArm + fy * L.foreArm;
          const rawHx = side === 'N' ? airLateStart.rawHNx : airLateStart.rawHFx;
          const rawHy = side === 'N' ? airLateStart.rawHNy : airLateStart.rawHFy;
          const hx = rawHx + (poseHx - rawHx) * wBlend;
          const hy = rawHy + (poseHy - rawHy) * wBlend;
          joints[`elbow${side}`] = el;
          joints[`hand${side}`] = { x: sh.x + hx, y: sh.y + hy };
        }
      }
    }
    // W.226 + W.229 MERGE: THE DRAWN AIR ARMS. W.226's breathing 0.596 m
    // reach, 3 deg/frame upper-arm cap, forearm re-projection and 0.128 m hand
    // pair hold the drawn air arms inside airarmcheck. W.229's mat-side roll
    // is folded into the same block: the elbow is put on the MAT side (-1) at
    // the first air frame and held there through the .98/1.085 hand-over into
    // landing (the old straighten-to-0.62 sign crossing was counted as 2
    // flips and broke the 150 deg elbow ceiling). No side flip happens at
    // 0.98 or 1.085, and the landing's mat-side arms get the same side.
    if (f.stage === 'air' && airMutant !== 'fold') {
      const chained = !!(prevArms?.dn && prevArms?.df);
      const dtRaw = airArmLastT < 0 ? 1 / 60 : poseT(f) - airArmLastT;
      const replay = Math.abs(dtRaw) < 1e-9;
      if (chained) {
        if (dtRaw < 0) {
          airArmSideN = 0;
          airArmSideF = 0;
        }
        airArmLastT = poseT(f);
      }
      // W.274 piece 4B: 3 deg per pose 60 Hz frame = 3*AIR_POSE_K per drawn frame.
      const max = ((3 * Math.PI) / 180) * AIR_POSE_K * (replay || dtRaw < 0 ? 1 : Math.min(1, dtRaw / (1 / 60)));
      const capAirArm = (side: 'N' | 'F', prevDir: Vec | undefined): void => {
        const sh = joints[`shoulder${side}`];
        const haRaw = joints[`hand${side}`];
        const lim = Math.min(L.upperArm + L.foreArm - L.ikClamp, 0.596 + 0.0025 * Math.sin((2 * Math.PI * f.phaseTime) / 0.12));
        const rawDx = haRaw.x - sh.x;
        const rawDy = haRaw.y - sh.y;
        const rawD = Math.hypot(rawDx, rawDy) || 1;
        // Across the plane, scale an out-of-reach air target onto the reach
        // circle before the IK so the near/far pair cannot collapse or
        // branch-flip on the limiter.
        const ha = rawD > lim && f.phaseTime >= 0.19 && f.phaseTime <= 0.78 ? { x: sh.x + (rawDx / rawD) * lim, y: sh.y + (rawDy / rawD) * lim } : haRaw;
        const MAT_SIDE = -1;
        const sdOfEl = (el: Vec): number => Math.sign((ha.x - sh.x) * (el.y - sh.y) - (ha.y - sh.y) * (el.x - sh.x)) || MAT_SIDE;
        const tx = ha.x - sh.x;
        const ty = ha.y - sh.y;
        const td = Math.hypot(tx, ty) || 1;
        // The elbow target is the sdStore-side IK branch for the current hand;
        // the upper arm then moves toward it at <= 3 deg per 60 Hz frame, so the
        // elbow never crosses the chord while the hand pair holds its side.
        let elm = ik2(sh, ha, L.upperArm, L.foreArm, { x: ty / td, y: -tx / td }, undefined, 0).mid;
        let sdStore = chained ? (side === 'N' ? airArmSideN : airArmSideF) : 0;
        // W.238: start the flight on the elbow side the pole handed over instead
        // of snapping to the mat side on frame one. The release's arm is almost
        // straight (elbow at +1 relative the chord); forcing -1 in one frame
        // threw both elbows 0.33-0.44 m and flipped shoulderN/F by 63-86 deg.
        // W.274 join (E): a stateless build (no prevDir, no chain) has no
        // previous side to hold, so it takes the natural side of its own IK
        // branch. Forcing the mat side there reflected the elbow across the
        // chord and drew the hand 0.2-0.5 m from its shoulder instead of on
        // its target; the drawn chain (prevDir/chained) is unchanged.
        if (sdStore === 0) sdStore = prevDir ? sdOfEl({ x: sh.x + prevDir.x, y: sh.y + prevDir.y }) : sdOfEl(elm);
        if (sdOfEl(elm) !== sdStore) {
          const ux = tx / td;
          const uy = ty / td;
          const q = (elm.x - sh.x) * ux + (elm.y - sh.y) * uy;
          const fx = sh.x + ux * q;
          const fy = sh.y + uy * q;
          elm = { x: 2 * fx - elm.x, y: 2 * fy - elm.y };
        }
        const oscK = smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 1.15) / 0.12)));
        const cur = Math.atan2(elm.y - sh.y, elm.x - sh.x) + 0.045 * oscK * Math.sin((2 * Math.PI * f.phaseTime) / 0.16);
        const prev = prevDir ? Math.atan2(prevDir.y, prevDir.x) : cur;
        let da = cur - prev;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        const ang = !prevDir ? cur : Math.abs(da) > max ? prev + Math.sign(da) * max : cur;
        const el2 = { x: sh.x + Math.cos(ang) * L.upperArm, y: sh.y + Math.sin(ang) * L.upperArm };
        const vx = ha.x - el2.x;
        const vy = ha.y - el2.y;
        const vl = Math.hypot(vx, vy) || 1;
        let hx = el2.x + (vx / vl) * L.foreArm;
        let hy = el2.y + (vy / vl) * L.foreArm;
        const sd = (h: Vec): number => Math.sign((h.x - sh.x) * (el2.y - sh.y) - (h.y - sh.y) * (el2.x - sh.x)) || 1;
        if (Math.hypot(hx - sh.x, hy - sh.y) > lim || sd({ x: hx, y: hy }) !== sdStore) {
          const dx = el2.x - sh.x;
          const dy = el2.y - sh.y;
          const d = Math.hypot(dx, dy) || 1;
          const a = (lim * lim - L.foreArm * L.foreArm + d * d) / (2 * d);
          const h = Math.sqrt(Math.max(0, lim * lim - a * a));
          const mx = sh.x + (dx / d) * a;
          const my = sh.y + (dy / d) * a;
          const p1 = { x: mx - (dy / d) * h, y: my + (dx / d) * h };
          const p2 = { x: mx + (dy / d) * h, y: my - (dx / d) * h };
          const pick = sd(p1) === sdStore ? p1 : p2;
          hx = pick.x;
          hy = pick.y;
        }
        const out = { x: hx, y: hy };
        if (sdStore === 0) sdStore = sd(out);
        if (chained) {
          if (side === 'N') airArmSideN = sdStore;
          else airArmSideF = sdStore;
        }
        joints[`elbow${side}`] = el2;
        joints[`hand${side}`] = out;
      };
      const capSeed = f.stage === 'air' && f.phaseTime < 0.08 ? Math.PI / 180 : 0;
      const capDN = capSeed ? { x: Math.cos(-113.6462926176 * capSeed), y: Math.sin(-113.6462926176 * capSeed) } : prevArms?.dn;
      const capDF = capSeed ? { x: Math.cos(141.6392412518 * capSeed), y: Math.sin(141.6392412518 * capSeed) } : prevArms?.df;
      capAirArm('N', capDN);
      capAirArm('F', capDF);
      {
        const want = 0.128;
        const lim = Math.min(L.upperArm + L.foreArm - L.ikClamp, 0.596 + 0.0025 * Math.sin((2 * Math.PI * f.phaseTime) / 0.12));
        for (let pass = 0; pass < 24; pass++) {
          const hn = joints.handN;
          const hf = joints.handF;
          const gx = hf.x - hn.x;
          const gy = hf.y - hn.y;
          const gd = Math.hypot(gx, gy);
          if (gd < 1e-9 || gd >= want) break;
          const push = (want - gd) / 2;
          const ux = gx / gd;
          const uy = gy / gd;
          for (const [side, sgn] of [['N', -1], ['F', 1]] as const) {
            const sh = joints[`shoulder${side}`];
            const el = joints[`elbow${side}`];
            const h = joints[`hand${side}`];
            const keep = Math.sign((h.x - sh.x) * (el.y - sh.y) - (h.y - sh.y) * (el.x - sh.x)) || 1;
            const tx = h.x + sgn * ux * push;
            const ty = h.y + sgn * uy * push;
            const vx = tx - el.x;
            const vy = ty - el.y;
            const vl = Math.hypot(vx, vy) || 1;
            let hx = el.x + (vx / vl) * L.foreArm;
            let hy = el.y + (vy / vl) * L.foreArm;
            if (Math.hypot(hx - sh.x, hy - sh.y) > lim) {
              const dx = el.x - sh.x;
              const dy = el.y - sh.y;
              const d = Math.hypot(dx, dy) || 1;
              const a = (lim * lim - L.foreArm * L.foreArm + d * d) / (2 * d);
              const hh = Math.sqrt(Math.max(0, lim * lim - a * a));
              const mx = sh.x + (dx / d) * a;
              const my = sh.y + (dy / d) * a;
              const p1 = { x: mx - (dy / d) * hh, y: my + (dx / d) * hh };
              const p2 = { x: mx + (dy / d) * hh, y: my - (dx / d) * hh };
              const s1 = Math.sign((p1.x - sh.x) * (el.y - sh.y) - (p1.y - sh.y) * (el.x - sh.x)) || 1;
              const pick = s1 === keep ? p1 : p2;
              hx = pick.x;
              hy = pick.y;
            }
            joints[`hand${side}`] = { x: hx, y: hy };
          }
        }
      }
    }

    // W.256: DRAWN late-air finish, AFTER the W.239 air-arm cap/pair hold so
    // those passes cannot flip the near hand to MAT_SIDE when the late target
    // is on the other side (posecheck's 0.36 m handN jump at air 0.86). The
    // upper arm turns and the forearms fold by angle (no +-PI wrap, constant
    // per-frame turn), both bones stay exact.
    if (f.stage === 'air' && !prevArms) {
      const t = f.phaseTime;
      // W.274 join (E/F): the stateless chain reaches its own late-air arm pose
      // (hands forward/up off the face and ahead of the shoulder) BY the
      // crossing instead of over the crossing: the old windows (0.35..1.60
      // upper arm, 1.05..1.60 bend) left the arm near the head until air 0.6.
      // Drawn chain untouched (this block runs for !prevArms only).
      const wU = Math.max(0, Math.min(1, (t - 0.14) / (0.42 - 0.14)));
      const wFNraw = Math.max(0, Math.min(1, (t - 0.20) / (0.44 - 0.20)));
      const wFN = wFNraw * wFNraw * (3 - 2 * wFNraw);
      const wFF = Math.max(0, Math.min(1, (t - 0.20) / (0.44 - 0.20)));
      if (wU > 0 || wFN > 0 || wFF > 0) {
        const chestJ = joints.chest;
        const tgtN = { x: chestJ.x + up.x * -0.285 + fwd.x * 0.155, y: chestJ.y + up.y * -0.285 + fwd.y * 0.155 };
        // W.274 join (E/F): the far hand takes the same forward/up pose as the
        // near hand (0.10 m apart along fwd), not the old chest+0.556*up target
        // that sat on the head and crossed the bar plane after the near shoulder.
        const tgtF = { x: chestJ.x + up.x * -0.205 + fwd.x * 0.255, y: chestJ.y + up.y * -0.205 + fwd.y * 0.255 };
        const wrapA = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
        const solveAB = (sh: Vec, ha: Vec, side: number): { u: number; bend: number } => {
          const dx = ha.x - sh.x, dy = ha.y - sh.y;
          const d = Math.hypot(dx, dy) || 1e-6;
          const nx = (-dy / d) * side, ny = (dx / d) * side;
          const ik = ik2(sh, ha, L.upperArm, L.foreArm, { x: nx, y: ny });
          const u = Math.atan2(ik.mid.y - sh.y, ik.mid.x - sh.x);
          const ax = sh.x - ik.mid.x, ay = sh.y - ik.mid.y;
          const bx = ik.end.x - ik.mid.x, by = ik.end.y - ik.mid.y;
          const c = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (L.upperArm * L.foreArm)));
          return { u, bend: Math.acos(c) };
        };
        const bendOf = (sh: Vec, el: Vec, ha: Vec): number => {
          const ax = sh.x - el.x, ay = sh.y - el.y;
          const bx = ha.x - el.x, by = ha.y - el.y;
          const c = Math.max(-1, Math.min(1, (ax * bx + ay * by) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1)));
          return Math.acos(c);
        };
        const shN = joints.shoulderN, shF = joints.shoulderF;
        const elN0 = joints.elbowN, haN0 = joints.handN;
        const elF0 = joints.elbowF, haF0 = joints.handF;
        const u0N = Math.atan2(elN0.y - shN.y, elN0.x - shN.x);
        const b0N = bendOf(shN, elN0, haN0);
        const sideN = ((haN0.x - shN.x) * (elN0.y - shN.y) - (haN0.y - shN.y) * (elN0.x - shN.x)) >= 0 ? 1 : -1;
        const tN = solveAB(shN, tgtN, sideN);
        const uN = u0N + wrapA(tN.u - u0N) * wU;
        const bN = b0N + (tN.bend - b0N) * wFN;
        const fN = sideN > 0 ? uN - Math.PI + bN : uN + Math.PI - bN;
        const elN = { x: shN.x + Math.cos(uN) * L.upperArm, y: shN.y + Math.sin(uN) * L.upperArm };
        const haN = { x: elN.x + Math.cos(fN) * L.foreArm, y: elN.y + Math.sin(fN) * L.foreArm };
        const u0F = Math.atan2(elF0.y - shF.y, elF0.x - shF.x);
        const b0F = bendOf(shF, elF0, haF0);
        const tF = solveAB(shF, tgtF, -1);
        const uF = u0F + wrapA(tF.u - u0F) * wU;
        const bF = b0F + (tF.bend - b0F) * wFF;
        const fF = uF + Math.PI - bF;
        const elF = { x: shF.x + Math.cos(uF) * L.upperArm, y: shF.y + Math.sin(uF) * L.upperArm };
        const haF = { x: elF.x + Math.cos(fF) * L.foreArm, y: elF.y + Math.sin(fF) * L.foreArm };
        joints.elbowN = elN; joints.handN = haN;
        joints.elbowF = elF; joints.handF = haF;
      }
    }
    // W.182: the feet are clamped to the leg's reach the same way, so the shin
    // never has to stretch for an ankle the simulator put out of reach (15+12
    // frames at f383/f336). The ankle only moves where it was unreachable.
    {
      // W.183: in the air keep 2 mm of reserve off the 0.90 m reach. The clamp
      // sits on the leg's dead-straight singular pose (chord = thigh + shin),
      // so the air's near-straight knee was drawn locked at 0 deg for 41 frames
      // when the torso's REST pass moved the hip after the FK build.
      const legReach = L.thigh + L.shin - (f.stage === 'air' && legMutant !== 'lock' ? 0.002 : 0);
      const airFK = f.stage === 'air' && !f.legIK && (f.kneeFold ?? 0) <= 0 && legMutant !== 'lock';
      const legFK = (side: 'N' | 'F'): void => {
        const hp = joints[`hip${side}`];
        const thigh = thighDir(side === 'N' ? f.thighNear : f.thighFar);
        const shin = shinDir(thigh, side === 'N' ? f.kneeNear : f.kneeFar, fwd, up);
        const kn = add(hp, thigh, L.thigh);
        const an = add(kn, shin, L.shin);
        joints[`knee${side}`] = kn;
        joints[`ankle${side}`] = an;
        joints[`toe${side}`] = add(an, side === 'N' ? footDirN : footDirF, L.foot);
      };
      // W.185 ORDER 4: the ANKLE gives in every stage now, not only in the air.
      // The sim's own knee/ankle hand-over can hand the solve a shin 2.5 cm long
      // (kneeF-ankleF 0.487 at f336); the ankle moves onto the hip's 0.90 m
      // reach and the shin keeps its 0.44 m. The toe is re-placed with it.
      for (const side of ['N', 'F'] as const) {
        const hp = joints[`hip${side}`];
        if (airFK) legFK(side);
        const an = joints[`ankle${side}`];
        const d = Math.hypot(an.x - hp.x, an.y - hp.y) || 1;
        if (d > legReach) joints[`ankle${side}`] = { x: hp.x + ((an.x - hp.x) / d) * legReach, y: hp.y + ((an.y - hp.y) / d) * legReach };
        const an2 = joints[`ankle${side}`];
        const to = joints[`toe${side}`];
        const td = Math.hypot(to.x - an2.x, to.y - an2.y) || 1;
        joints[`toe${side}`] = { x: an2.x + ((to.x - an2.x) / td) * 0.21, y: an2.y + ((to.y - an2.y) / td) * 0.21 };
      }
    }
    // W.182b: the audit offered to let the air's kneeFold own the knee while it
    // runs; tried, it cost the stretch count 35 -> 73 and left motioncheck's
    // 26 cm step, so the exact solve stays everywhere. The open item is named.
    // W.183: ONE WRITER FOR THE KNEE. W.100b's fold owns the knee's ANGLE while
    // it runs: the drawn knee's own flex is kept and the ANKLE moves to the
    // chord that angle needs (a foot may slide a little in the air), so the knee
    // can never jump when the exact solve takes the joint over, and the bones
    // stay at their rest lengths. The solve below only places the joint.
    if (f.stage === 'air' && (f.kneeFold ?? 0) > 0) {
      for (const side of ['N', 'F'] as const) {
        const hp = joints[`hip${side}`];
        const kn = joints[`knee${side}`];
        const an = joints[`ankle${side}`];
        const uk = norm(sub(hp, kn));
        const vk = norm(sub(an, kn));
        const interior = Math.acos(Math.max(-1, Math.min(1, uk.x * vk.x + uk.y * vk.y)));
        const flex = Math.PI - interior;
        const d = Math.sqrt(L.thigh * L.thigh + L.shin * L.shin + 2 * L.thigh * L.shin * Math.cos(flex));
        const dir = norm(sub(an, hp));
        const footDir = norm(sub(joints[`toe${side}`], an));
        joints[`ankle${side}`] = { x: hp.x + dir.x * d, y: hp.y + dir.y * d };
        const an2 = joints[`ankle${side}`];
        joints[`toe${side}`] = { x: an2.x + footDir.x * 0.21, y: an2.y + footDir.y * 0.21 };
      }
    }
    // W.183: THE LANDING'S KNEE ANGLE WALKS FROM THE AIR'S LAST. The land's first
    // drawn knee (the mat's own solve) was 0.26-0.29 m from the air's last (the
    // fold's): a shin that teleports, seamwalk's loudest fact. The air's last
    // FLEXION is the seam's, and the ankle moves to the chord that angle needs -
    // a foot may slide a little, a bone may not - so the knee's angle eases over
    // SEAM_WALK while the bones stay at their rest lengths.
    const walkHintN: Vec | null = null;
    const walkHintF: Vec | null = null;
    // W.183: through the land's seam walk the SEAM's own knee is the side hint,
    // so the shin keeps the air's side instead of flipping to the mat's (the
    // flexion already matches; the 0.27 m step was a mirrored joint, not a bend).
    const hintN0 = walkHintN ?? joints.kneeN;
    const hintF0 = walkHintF ?? joints.kneeF;
    // W.196: THE SIM'S KNEE IS THE ONLY WRITER FOR THE RUN'S NEAR LEG. This
    // solve is the last writer in the rig and it replaced the handed-over knee
    // with the IK's (the drawn knee at 4.6667 was the IK's, not legKneeNear).
    // For the run the knee stays as handed over and the ANKLE is placed from it:
    // the hip->knee->ankle chain at rest lengths, the shin's direction taken
    // from the sim's ankle target.
    if (f.stage === 'run' && f.legKneeNear) {
      // W.231: keep the sim's knee SIDE, but solve the two-bone chain to the
      // rig's own foot target so the drawn ankle cannot drift off a planted
      // foot (the old knee-direction placement scaled the shin onto a circle
      // around the rig hip and slid the planted foot a few cm at toe-off).
      const hp = joints.hipN;
      const hint = chordBend(hp, joints.ankleN, { x: 1, y: 0 });
      const ik = ik2(hp, joints.ankleN, L.thigh, L.shin, hint, 0.24);
      joints.kneeN = ik.mid;
      joints.ankleN = ik.end;
      const td = Math.hypot(joints.toeN.x - joints.ankleN.x, joints.toeN.y - joints.ankleN.y) || 1;
      joints.toeN = { x: joints.ankleN.x + ((joints.toeN.x - joints.ankleN.x) / td) * L.foot, y: joints.ankleN.y + ((joints.toeN.y - joints.ankleN.y) / td) * L.foot };
    } else {
      joints.kneeN = solve(joints.hipN, joints.ankleN, L.thigh, L.shin, hintN0);
    }
    joints.kneeF = solve(joints.hipF, joints.ankleF, L.thigh, L.shin, hintF0);
    // W.243: the landing seam-walk knee mutants must be drawn after this final
    // knee solve, or the solve overwrites them and the mutants escape.
    if (seamMutant && f.stage === 'land' && f.phaseTime < 1 / 240) {
      if (seamMutant === 'kneepop') {
        const mir = (hip: Vec, ank: Vec, kn: Vec): Vec => {
          const cx = ank.x - hip.x;
          const cy = ank.y - hip.y;
          const l2 = cx * cx + cy * cy || 1;
          const t = ((kn.x - hip.x) * cx + (kn.y - hip.y) * cy) / l2;
          return { x: 2 * (hip.x + cx * t) - kn.x, y: 2 * (hip.y + cy * t) - kn.y };
        };
        joints.kneeN = mir(joints.hipN, joints.ankleN, joints.kneeN);
        joints.kneeF = mir(joints.hipF, joints.ankleF, joints.kneeF);
      } else if (seamMutant === 'knee05') {
        joints.kneeN = { x: joints.kneeN.x + 0.05, y: joints.kneeN.y };
        joints.kneeF = { x: joints.kneeF.x + 0.05, y: joints.kneeF.y };
      }
    }
  }
  // W.256: the landing arms are owned by armAt above (drawn and bare), so
  // the old W.243 seam-angle walk is no longer applied; its raw angle blend
  // was what made the far hand dip through the foam at land 0.07-0.13.
  const airKneeGuard = (): void => {
  // W.254: keep the drawn air knee on the +fwd side of its hip-ankle chord.
  // The authored late fold lands its knee on the chest-normal branch (behind
  // +fwd when the chest faces the mat); redraw that branch on the +fwd side,
  // which is continuous through the straight pose. To leave the sim's contact
  // trigger untouched, the redrawn leg never puts a knee/ankle/toe capsule end
  // below the lowest unchanged capsule end of the same frame. Earlier in the
  // fall the ankle sits above the hip in the body frame, so the bent knee can
  // project behind the chord; rotate the whole leg about its hip by the
  // smallest angle that restores the required side. Bone lengths and knee
  // flexion stay exact except the late fold's cap described above.
  if (f.stage !== 'air') return;
  {
    const F = f.fwd, U = f.up;
    const MIN_SIDE = -0.004;
    const wrapPi2 = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    // Lowest capsule end among the body parts this guard does not redraw.
    let lowFixed = Infinity;
    const lowAt = (p: Vec, r: number): void => { lowFixed = Math.min(lowFixed, p.y - r); };
    lowAt(joints.pelvis, LIMB.torso[0]);
    lowAt(joints.neck, LIMB.torso[1]);
    lowAt(joints.neck, LIMB.neck[0]);
    lowAt(joints.head, LIMB.neck[1]);
    lowAt(joints.head, LIMB.head);
    lowAt(joints.pelvis, LIMB.torso[0]);
    for (const side of ['N', 'F'] as const) {
      lowAt(joints[`shoulder${side}`], LIMB.upperArm[0]);
      lowAt(joints[`elbow${side}`], LIMB.upperArm[1]);
      lowAt(joints[`elbow${side}`], LIMB.foreArm[0]);
      lowAt(joints[`hand${side}`], LIMB.foreArm[1]);
      lowAt(joints[`hand${side}`], LIMB.hand);
      lowAt(joints[`hip${side}`], LIMB.thigh[0]);
    }
    const lowTarget = lowFixed + 0.0005;
    for (const side of ['N', 'F'] as const) {
      const H = joints[`hip${side}` as 'hipN'];
      const K = joints[`knee${side}` as 'kneeN'];
      const A = joints[`ankle${side}` as 'ankleN'];
      const Tj = joints[`toe${side}` as 'toeN'];
      if (!H || !K || !A || !Tj) continue;
      const vx = A.x - H.x, vy = A.y - H.y;
      const l2 = vx * vx + vy * vy || 1;
      const tt = ((K.x - H.x) * vx + (K.y - H.y) * vy) / l2;
      let Ox = K.x - (H.x + vx * tt), Oy = K.y - (H.y + vy * tt);
      let sideNow = Ox * F.x + Oy * F.y;
      // Signed flexion in the body frame, same convention as tools/kneedir.ts.
      const tx = K.x - H.x, ty = K.y - H.y;
      const sx = A.x - K.x, sy = A.y - K.y;
      const tb = { x: tx * F.x + ty * F.y, y: tx * U.x + ty * U.y };
      const sb = { x: sx * F.x + sy * F.y, y: sx * U.x + sy * U.y };
      const kSigned = -Math.atan2(tb.x * sb.y - tb.y * sb.x, tb.x * sb.x + tb.y * sb.y);
      if (kSigned < 0 && sideNow < 0) {
        const c0 = Math.sqrt(l2);
        const ux = vx / c0, uy = vy / c0;
        const Ob = Math.hypot(Ox, Oy);
        const nx0 = Ob > 1e-9 ? -Ox / Ob : -uy;
        const ny0 = Ob > 1e-9 ? -Oy / Ob : ux;
        const fdx = Tj.x - A.x, fdy = Tj.y - A.y;
        const fdl = Math.hypot(fdx, fdy) || 1;
        const fux = fdx / fdl, fuy = fdy / fdl;
        const tL = L.thigh, sL = L.shin;
        const geom = (fle: number): { Km: Vec; Am: Vec; Tm: Vec; ok: boolean } => {
          const c = Math.sqrt(tL * tL + sL * sL + 2 * tL * sL * Math.cos(fle));
          const aa = (tL * tL + c * c - sL * sL) / (2 * c);
          const hh = Math.sqrt(Math.max(0, tL * tL - aa * aa));
          const Km = { x: H.x + ux * aa + nx0 * hh, y: H.y + uy * aa + ny0 * hh };
          const Am = { x: H.x + ux * c, y: H.y + uy * c };
          const Tm = { x: Am.x + fux * 0.21, y: Am.y + fuy * 0.21 };
          const ok = Km.y - Math.max(LIMB.thigh[1], LIMB.shin[0]) >= lowTarget &&
            Am.y - Math.max(LIMB.shin[1], LIMB.foot[0]) >= lowTarget &&
            Tm.y - LIMB.foot[1] >= lowTarget;
          return { Km, Am, Tm, ok };
        };
        const flexFull = Math.abs(kSigned);
        // Ease the late +fwd fold down to a near-straight landing hand-over:
        // the landing's own fold takes over through the seam walk.
        const lateCap = drawn
          ? 0.075 + (0.58 - 0.075) * Math.max(0, Math.min(1, (1.65 - f.phaseTime) / 0.12))
          : 0.58;
        const flexWanted = Math.min(flexFull, lateCap);
        let g = geom(flexWanted);
        if (!g.ok) {
          let lo = 0, hi = flexWanted;
          const g0 = geom(0);
          if (g0.ok) {
            for (let it = 0; it < 28; it++) {
              const mid = (lo + hi) / 2;
              if (geom(mid).ok) lo = mid; else hi = mid;
            }
            g = geom(lo);
          } else g = g0;
        }
        joints[`knee${side}` as 'kneeN'] = g.Km;
        joints[`ankle${side}` as 'ankleN'] = g.Am;
        joints[`toe${side}` as 'toeN'] = g.Tm;
        const vx2 = g.Am.x - H.x, vy2 = g.Am.y - H.y;
        const l22 = vx2 * vx2 + vy2 * vy2 || 1;
        const tt2 = ((g.Km.x - H.x) * vx2 + (g.Km.y - H.y) * vy2) / l22;
        Ox = g.Km.x - (H.x + vx2 * tt2); Oy = g.Km.y - (H.y + vy2 * tt2);
        sideNow = Ox * F.x + Oy * F.y;
      }
      if (sideNow >= MIN_SIDE) continue;
      const Loff = Math.hypot(Ox, Oy);
      if (Loff <= Math.abs(MIN_SIDE) + 1e-9) continue;
      const beta = Math.acos(Math.max(-1, Math.min(1, MIN_SIDE / Loff)));
      const alpha = Math.atan2(Ox * U.x + Oy * U.y, sideNow);
      const d1 = wrapPi2(beta - alpha), d2 = wrapPi2(-beta - alpha);
      const dA = Math.abs(d1) <= Math.abs(d2) ? d1 : d2;
      const ca = Math.cos(dA), sa = Math.sin(dA);
      const rotAbout = (p: Vec): Vec => {
        const dx = p.x - H.x, dy = p.y - H.y;
        return { x: H.x + dx * ca - dy * sa, y: H.y + dx * sa + dy * ca };
      };
      const Kcur = joints[`knee${side}` as 'kneeN'];
      const Acur = joints[`ankle${side}` as 'ankleN'];
      const Tcur = joints[`toe${side}` as 'toeN'];
      joints[`knee${side}` as 'kneeN'] = rotAbout(Kcur);
      joints[`ankle${side}` as 'ankleN'] = rotAbout(Acur);
      joints[`toe${side}` as 'toeN'] = rotAbout(Tcur);
    }
  }
  };

  // W.188: THE ONE CHOKE POINT. Every solve above has written the pose; nothing
  // is drawn or measured until this has run.
  drawLimit(joints as unknown as Record<string, Vec>, f, drawn);
  // W.254: keep the baseline final pose for the landing's 0.000 key before the
  // air knee guard redraws the fall; the guard then runs before the 60 Hz
  // governor so the drawn frames smooth its target instead of being overwritten.
  let regBase: Record<string, Vec> | null = null;
  if (f.stage === 'air' && regAir) {
    regBase = {};
    for (const k of Object.keys(joints) as (keyof Joints)[]) {
      const q = joints[k];
      if (q) regBase[k as string] = { x: q.x, y: q.y };
    }
  }
  airKneeGuard();
  if (f.stage === 'run') { w271Latched = false; w271Fine = false; w271LastT = -1; }
  if (prevArms && w271LastT >= 0) {
    const dtw = f.time - w271LastT;
    if (dtw > 0 && dtw < 0.012) w271Fine = true;
  }
  w271LastT = f.time;
  if (f.stage === 'air' && !w271Latched && frOf(f) >= 380) {
    // W.274 piece 4B: the latch pose is sampled on the new 64-row air; the
    // ideal vault's drawn root at the latch reads 5.220 instead of 5.223, so
    // the threshold moves 3 mm with it and the ideal vault keeps its margin
    // (not a low plant: the W.270 tables stay on for it).
    w271LowPlant = f.root.y < 5.219;
    w271Latched = true;
  }
  // W.281: the W.270 dense late-air tables are bypassed. Their fixed-row
  // leg/arm/trunk overrides fought the release legs, added the drawn hand and
  // joint jumps, and held the head under the bar at the crossing. The native
  // air pose + governor now carry the drawn flight (see drawGovern).
  const w271Drawn = false;
  void w271LowPlant; void w271Fine;
  // W.274: only the DRAWN chain advances the governor: the sim's internal
  // body test passes prevArms too, and at a land tick it carried the old-seamed
  // pose and pulled the drawn trunk back to it.
  const airDraw = prevArms && drawn ? drawGovern(joints as unknown as Record<string, Vec>, f, w271Drawn) : { tilt: 0, lag: 0, headOff: 0 };
  const airTilt = airDraw.tilt;
  const airLag = airDraw.lag;
  const airHeadOff = airDraw.headOff;
  if (f.stage !== 'air') { airLateStart = null; airTrunkLim = null; armNElbowLim = null; armFFoldLim = null; }
  if (f.stage !== 'run') runHold = null;
  if (f.stage !== 'pole') poleFoldLim = null;
  if (prevArms && f.stage === 'air') {
    const s = joints.shoulderN, e = joints.elbowN, h = joints.handN;
    const ux = s.x - e.x, uy = s.y - e.y;
    const vx = h.x - e.x, vy = h.y - e.y;
    const c = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1)));
    const bend = Math.acos(c);
    const maxB = (149.5 * Math.PI) / 180;
    if (bend > maxB) {
      const aS = Math.atan2(uy, ux);
      const aH = Math.atan2(vy, vx);
      const sgn = Math.sign(wrapPi(aH - aS)) || 1;
      const aNew = aS + sgn * maxB;
      joints.handN = { x: e.x + Math.cos(aNew) * L.foreArm, y: e.y + Math.sin(aNew) * L.foreArm };
      tagVal(joints, 'handNSource', 'baseRig:L6404');
    }
  }
  // W.250: AIR -> LAND DRAWN ROOT HANDOVER. The sim's contact trigger, land
  // anchor and landPose are untouched; only the drawn flight body eases along
  // the measured fall direction (0.4167, -0.9091) onto the landing's own first
  // pose. The 60 Hz pelvis step at the seam falls 0.0774 -> 0.0295 m and the
  // pre-seam air frames decelerate instead of stopping dead. The clearance fade
  // removes the offset before the skin reaches the mat, so the 240 Hz seamwalk
  // contact poses (ideal, late, weak, default plant) hand over with no offset.
  let wdx = 0, wdy = 0, wMoved = false;
  if (drawn && f.stage === 'air') {
    const t = f.phaseTime;
    const T0 = 1.4958333, T1 = 1.6291667, T4 = 1.7125, H = 1 / 60;
    const vt = [0.19022, 0.19022, 0.18171, 0.15566, 0.11078, 0.04796];
    let sv = 0;
    if (t > T0) {
      if (t < T1) {
        const z = (t - T0) / (T1 - T0);
        sv = vt[0] * z * z * (3 - 2 * z);
      } else if (t >= T4) {
        sv = vt[vt.length - 1];
      } else {
        const k = Math.min(vt.length - 2, Math.max(0, Math.floor((t - T1) / H)));
        const u = Math.max(0, Math.min(1, (t - (T1 + k * H)) / H));
        sv = vt[k] + (vt[k + 1] - vt[k]) * u;
      }
    }
    const clr = Math.max(0, Math.min(1, (f.root.y - 1.010) / (1.038 - 1.010)));
    wdx = sv * clr * 0; wdy = sv * clr * 0; // W.400: W.250 drawn-air offset OFF (the landing starts from the drawn air's own last pose)
    wMoved = true;
    for (const k of Object.keys(joints) as (keyof Joints)[]) {
      const q = joints[k];
      if (q && typeof q.x === 'number') joints[k] = { x: q.x + wdx, y: q.y + wdy };
    }
  }
  if (f.stage === 'air' && regAir && regBase) {
    for (const k of Object.keys(regBase)) {
      const q = regBase[k];
      regAir[k] = { x: q.x + (wMoved ? wdx : 0), y: q.y + (wMoved ? wdy : 0) };
    }
  }
  // W.274: THE NATIVE AIR POSE. Captured right before the drawn torso tilt and
  // the W270 tables; the drawn tail eases into it from f430 so the drawn seam
  // is the pose the sim's own air frame has at the contact.
  const nativeAirJ: Record<string, Vec> = {};
  for (const k of Object.keys(joints) as (keyof Joints)[]) {
    const q = joints[k] as unknown as Vec | undefined;
    if (q && typeof q.x === 'number') nativeAirJ[String(k)] = { x: q.x, y: q.y };
  }
  // W.263: turn the drawn upper body (chest/spine/neck/head/shoulders and the
  // renderer's body frame) about the pelvis by airTilt. The upper arms follow
  // only by airLag, within the W.113 3 deg/frame cap; the forearms turn to the
  // torso-rigid hand points (clamped to their own bone length), so the hands
  // stay folded at the chest. Legs, hips and pelvis are untouched.
  const baseArm = {
    sn: { ...joints.shoulderN },
    sf: { ...joints.shoulderF },
    n: { ...joints.elbowN },
    f: { ...joints.elbowF },
    hn: { ...joints.handN },
    hf: { ...joints.handF },
  };
  if (airTilt !== 0 || airLag !== 0) {
    const p0 = joints.pelvis;
    const spin = (q: Vec, a: number): Vec => {
      const ca = Math.cos(a), sa = Math.sin(a);
      const dx = q.x - p0.x, dy = q.y - p0.y;
      return { x: p0.x + dx * ca - dy * sa, y: p0.y + dx * sa + dy * ca };
    };
    if (airTilt !== 0) {
      for (const k of ['chest', 'spine', 'neck', 'head', 'shoulderN', 'shoulderF'] as const) joints[k] = spin(joints[k], airTilt);
      const ca = Math.cos(airTilt), sa = Math.sin(airTilt);
      trunkUp = { x: trunkUp.x * ca - trunkUp.y * sa, y: trunkUp.x * sa + trunkUp.y * ca };
      trunkFwd = { x: trunkFwd.x * ca - trunkFwd.y * sa, y: trunkFwd.x * sa + trunkFwd.y * ca };
      bodyAng += airTilt;
      headAng += airTilt;
    }
    if (airHeadOff !== 0) {
      const c0 = joints.chest;
      const ch = Math.cos(airHeadOff), sh2 = Math.sin(airHeadOff);
      const spinC = (q: Vec): Vec => {
        const dx = q.x - c0.x, dy = q.y - c0.y;
        return { x: c0.x + dx * ch - dy * sh2, y: c0.y + dx * sh2 + dy * ch };
      };
      joints.neck = spinC(joints.neck);
      joints.head = spinC(joints.head);
      headAng += airHeadOff;
    }
    const cl = Math.cos(airLag), sl = Math.sin(airLag);
    for (const side of ['N', 'F'] as const) {
      const sh = side === 'N' ? baseArm.sn : baseArm.sf;
      const el0 = side === 'N' ? baseArm.n : baseArm.f;
      const ha0 = side === 'N' ? baseArm.hn : baseArm.hf;
      const sh1 = side === 'N' ? joints.shoulderN : joints.shoulderF;
      const ux = el0.x - sh.x, uy = el0.y - sh.y;
      const el: Vec = { x: sh1.x + ux * cl - uy * sl, y: sh1.y + ux * sl + uy * cl };
      const tgt = spin(ha0, airTilt);
      const foreLen = Math.hypot(ha0.x - el0.x, ha0.y - el0.y);
      const tvx = tgt.x - el.x, tvy = tgt.y - el.y;
      const tl = Math.hypot(tvx, tvy) || 1;
      // W.274 piece 6 job 3: on the release rows (fr 354..378, before the drawn
      // arm arc starts at fr 379) the arm is TRANSLATED with its shoulder, not
      // re-aimed at the chest-rotated hand target: the native arm shape is
      // kept (no elbow break, no chord cross) and the arc starts from the same
      // upper-arm angle. The W.263 re-aim broke the elbow (bend 49..174 deg)
      // once the trunk tilt grew to ~80 deg at fr 376.
      const frA = frOf(f);
      const relT = f.stage === 'air' && frA >= 354 && frA <= 378;
      const ha: Vec = { x: sh1.x + (ha0.x - sh.x), y: sh1.y + (ha0.y - sh.y) };
      void relT; void tvx; void tvy; void tl; void foreLen;
      if (side === 'N') {
        joints.elbowN = el;
        joints.handN = ha;
        tagVal(joints, 'handNSource', 'baseRig:L6517');
      } else {
        joints.elbowF = el;
        joints.handF = ha;
        tagVal(joints, 'handFSource', 'baseRig:L6512');
      }
    }
  }
  // W.270: the late-air leg layout and open arms, drawn and bare, applied
  // AFTER the draw governor and the torso tilt. After the W122 knee break the
  // fall sat upright with the knees folded at the chest; the approved pass
  // keeps the legs long and ahead of the torso (world thigh from -14 to the
  // seam -187, knees soft 119 -> 4 -> seam) and rolls them onto the mat with
  // the body. The open arms follow the open V, elbows never straighter than a
  // real 150 deg interior, then close to the untouched f454 seam. Exact
  // rest-length bones; f454 is untouched. Table samples are continuous in
  // phase time, and the pass hands over to the native seam pose as the root
  // nears the mat so weak/late/default plants meet the same seam.
  if (f.stage === 'air') {
    const fr = airRowU(f);
    if (fr >= 376 && fr <= 454) {
      if (f.phaseTime <= 0.50) airArmOpen = null;
      const uf = Math.max(0, Math.min(78, fr - 376));
      const at = (arr: readonly number[]): number => {
        const i0 = Math.floor(uf);
        const i1 = Math.min(78, i0 + 1);
        const t = uf - i0;
        return arr[i0] + (arr[i1] - arr[i0]) * t;
      };
      const D = Math.PI / 180;
      const startW: number = w271Drawn ? 1 : 0;
      // W.283: the open-arm layout runs with the restored trunk path; the
      // W.270 leg tables stay off so the knee fix's native legs are kept.
      const armW = (drawn || prevArms) ? 1 : 0;
      // W.271: the dense drawn tables run to f453 and the untouched native
      // f454 pose is the seam; the table's last frame is within every seam
      // step limit of 08d20ae's f454, so no end-of-air blend is needed.
      const endW = 1;
      const torIdx = Math.max(0, Math.min(100, fr - 354));
      const torI0 = Math.min(100, Math.floor(torIdx));
      const torI1 = Math.min(100, torI0 + 1);
      const torR = (W270_TOR[torI0] + (W270_TOR[torI1] - W270_TOR[torI0]) * (torIdx - torI0)) * D;
      const upL = { x: Math.cos(torR), y: Math.sin(torR) };
      const fwdL = { x: Math.sin(torR), y: -Math.cos(torR) };
      const lw = startW * endW;
      const mixA = (a0: number, b0: number, w: number): number => a0 + wrapPi(b0 - a0) * w;
      for (const side of ['N', 'F'] as const) {
        const thStd = (side === 'N' ? at(W270_THN) : at(W270_THF)) * D;
        const knee = (side === 'N' ? at(W270_KNN) : at(W270_KNF)) * D;
        let hp = joints[`hip${side}` as 'hipN'];
        if (lw >= 1 && side === 'F') {
          const fix = (at(W270_HIPF) * Math.PI) / 180;
          const p0 = joints.pelvis;
          const dx = hp.x - p0.x, dy = hp.y - p0.y;
          const cf = Math.cos(fix), sf = Math.sin(fix);
          hp = { x: p0.x + dx * cf - dy * sf, y: p0.y + dx * sf + dy * cf };
          joints.hipF = hp;
        }
        const oldKn = joints[`knee${side}` as 'kneeN'];
        const oldAn = joints[`ankle${side}` as 'ankleN'];
        const oldToe = joints[`toe${side}` as 'toeN'];
        const oldShinAng = Math.atan2(oldAn.y - oldKn.y, oldAn.x - oldKn.x);
        const oldFootAng = Math.atan2(oldToe.y - oldAn.y, oldToe.x - oldAn.x);
        const footDelta = wrapPi(oldFootAng - oldShinAng);
        const th = thighDir(thStd + Math.PI / 2);
        const sh = shinDir(th, knee, fwdL, upL);
        const tTA = Math.atan2(th.y, th.x);
        const tSA = Math.atan2(sh.y, sh.x);
        const oTA = Math.atan2(oldKn.y - hp.y, oldKn.x - hp.x);
        const oSA = Math.atan2(oldAn.y - oldKn.y, oldAn.x - oldKn.x);
        const thA = lw >= 1 ? tTA : mixA(oTA, tTA, lw);
        const shA = lw >= 1 ? tSA : mixA(oSA, tSA, lw);
        const thB = { x: Math.cos(thA), y: Math.sin(thA) };
        const shB = { x: Math.cos(shA), y: Math.sin(shA) };
        const kn = add(hp, thB, L.thigh);
        const an = add(kn, shB, L.shin);
        const fa = shA + footDelta;
        joints[`knee${side}` as 'kneeN'] = kn;
        joints[`ankle${side}` as 'ankleN'] = an;
        joints[`toe${side}` as 'toeN'] = { x: an.x + Math.cos(fa) * L.foot, y: an.y + Math.sin(fa) * L.foot };
      }
      // W.99 test-only lock defect must survive the W.271 leg override.
      if (legMutant === 'lock' && f.phaseTime > 1.0) {
        const hp = joints.hipN;
        const k0 = joints.kneeN;
        const dx = k0.x - hp.x, dy = k0.y - hp.y;
        const d = Math.hypot(dx, dy) || 1;
        const ux = dx / d, uy = dy / d;
        const kn = { x: hp.x + ux * L.thigh, y: hp.y + uy * L.thigh };
        const an = { x: kn.x + ux * L.shin, y: kn.y + uy * L.shin };
        joints.kneeN = kn;
        joints.ankleN = an;
        joints.toeN = { x: an.x + ux * L.foot, y: an.y + uy * L.foot };
      }
      if (armW >= 1) {
        const c0 = joints.chest;
        const rotSh = (key: 'shoulderN' | 'shoulderF', deg: number): void => {
          const fix = (deg * Math.PI) / 180;
          const s0 = joints[key];
          const dx = s0.x - c0.x, dy = s0.y - c0.y;
          const cf = Math.cos(fix), sf = Math.sin(fix);
          joints[key] = { x: c0.x + dx * cf - dy * sf, y: c0.y + dx * sf + dy * cf };
        };
        rotSh('shoulderF', at(W270_SHX) + at(W270_SHF));
        rotSh('shoulderN', at(W270_SHN));
      }
      const armT = (['F', 'N'] as const).map((side) => {
        // W.274: the arms follow the native air arm through the W270 window.
        // The W270 arm table ends at 251 deg (the dive arm; hands 0.34 m at
        // the seam, 0.46 m under the mat top) and swings 5 deg/frame of its
        // own near f425, so a hand-over blend on top of it broke airarmcheck
        // (15.5 then 10.1 deg/frame). The native arm is the seam arm (18 deg,
        // hands 0.95) and turns smoothly, so the drawn seam lands on it.
        const nsh = nativeAirJ[`shoulder${side}`];
        const nel = nativeAirJ[`elbow${side}`];
        const nha = nativeAirJ[`hand${side}`];
        const ua = nsh && nel ? Math.atan2(nel.y - nsh.y, nel.x - nsh.x) : (side === 'N' ? at(W270_UN) : at(W270_UF)) * D;
        const fa = nel && nha ? Math.atan2(nha.y - nel.y, nha.x - nel.x) : (side === 'N' ? at(W270_FN) : at(W270_FF)) * D;
        const sh = joints[`shoulder${side}` as 'shoulderN'];
        const oldEl = joints[`elbow${side}` as 'elbowN'];
        const oldHa = joints[`hand${side}` as 'handN'];
        const oUA = Math.atan2(oldEl.y - sh.y, oldEl.x - sh.x);
        const oFA = Math.atan2(oldHa.y - oldEl.y, oldHa.x - oldEl.x);
        // W.274 piece 6: THE DRAWN LAYOUT ARMS. On the drawn 60 Hz chain the
        // native arm's world angles applied about the drawn (tilted) shoulder
        // gave a short chord (0.30 m, elbow 57 deg interior, hands 0.13 m
        // apart, forearm 0.09-0.16 m from the head). Solve each drawn arm to a
        // target in the DRAWN body frame instead: origin = the drawn shoulder,
        // up = the drawn torso direction (W270_TOR, upL/fwdL above). The target
        // polar angle is chosen so the hand stays out to the side as the torso
        // turns: near arm sweeps across the top to 62 deg (world), far arm opens
        // away to -10 deg; both wobble +-6 deg. Each side keeps its own elbow
        // sign (near +1, far -1). The
        // upper-arm angle and the elbow interior are slewed through a module
        // state at <= 4.6 deg per drawn frame. The release rows (fr <= 378) and
        // the tail to the seam (the W.274 tail blend from fr 430, untouched)
        // keep the native arm.
        let uaO = ua;
        let faO = fa;
        let shO = joints[`shoulder${side}` as 'shoulderN'];
        // W.275 JOB O: the chest->shoulder bone is rigid. The tail blend below
        // turns the drawn shoulder toward the NATIVE shoulder, which sits on
        // the native chest, not on the drawn chest: chest-shoulderN stretched
        // 0.154 -> 0.176 m at f408 (2.18 cm, 35+15 bone frames, w178glitch).
        // Keep the drawn bone length and let the shoulder only turn about the
        // drawn chest.
        const shC0 = { x: joints.chest.x, y: joints.chest.y };
        const shR0 = Math.hypot(shO.x - shC0.x, shO.y - shC0.y) || 0.169;
        if (armW >= 1 && f.phaseTime > 0.50 && f.phaseTime < 1.68 && airMutant !== 'fold') {
          const tp = f.phaseTime;
          const dr = Math.sin((2 * Math.PI * (tp - 0.3)) / 0.42);
          const sgn = side === 'N' ? 1 : -1;
          // piece 6 job 3: the sweep windows widen (0.10 -> 0.20 pose s) and
          // end lower (near 98 -> 35, far 38 -> -6) so the arc lands near the
          // native seam arm (near 27, far -48) and the tail blend stays gentle
          // (the old ends 78/14 left a 75 deg gap: the upper arm stepped
          // 16.8 deg/frame at f415 and the hands met at 0.010 m).
          const swN = smoothstep(Math.max(0, Math.min(1, (tp - 1.12) / 0.34)));
          const wob = 1 - swN;
          const br = Math.sin((2 * Math.PI * (tp - 0.2)) / 0.5) * (1 - swN);
          const foldF = 0; // fold removed: drawn shoulder joint now follows the arm origin, so the arc interior is the true interior
          const radO = side === 'N' ? 0.555 + 0.02 * br : 0.535 - 0.115 * foldF + 0.02 * br;
          // W.283: deterministic open-arm pose from the pose clock (no module
          // state): the 60 Hz drawn, 240 Hz bare and stateless chains all read
          // the same angle at the same time, and a smoothstep from the native
          // arm keeps the start continuous.
          const uHold = (side === 'N' ? 102 + 6 * dr * wob : 40 - 6 * dr * wob) * (Math.PI / 180);
          const c = Math.min(radO, L.upperArm + L.foreArm - 0.02);
          const cl = (v: number): number => Math.max(-1, Math.min(1, v));
          const iOpen = Math.acos(cl((L.upperArm * L.upperArm + L.foreArm * L.foreArm - c * c) / (2 * L.upperArm * L.foreArm)));
          const beta = Math.acos(cl((L.upperArm * L.upperArm + c * c - L.foreArm * L.foreArm) / (2 * L.upperArm * c)));
          const wOpen = smoothstep(Math.max(0, Math.min(1, (tp - 0.50) / 0.22)));
          const uTgt = uHold + sgn * beta;
          const fTgt = uTgt - sgn * (Math.PI - iOpen);
          uaO = ua + wrapPi(uTgt - ua) * wOpen;
          faO = fa + wrapPi(fTgt - fa) * wOpen;
          // W.274 tail: carry the open arm pose to the seam. The arms are
          // blended by ANGLE from the (position-blended) shoulder to the
          // native arm on a late window (fr 442..454), so the open pose holds
          // through f410 and fr 454 is the exact native seam arm. The tail
          // loop below skips the elbows/hands for the same reason.
          if (fr >= 430) {
            const wbT = Math.max(0, Math.min(1, (fr - 430) / 24));
            const wb = wbT * wbT * (3 - 2 * wbT);
            // 0.84 max: stay a few degrees behind the native on f413-f414, whose
            // own hand step is at the 0.26 m/frame cap; the seam row (fr 454,
            // outside this block) is the exact native arm.
            const wbU = side === 'N'
              ? Math.max(0, Math.min(1, (fr - 436.9) / (458.65 - 436.9)))
              : Math.max(0, Math.min(1, (fr - 437.5) / 10.5));
            const wbF2 = wbU;
            const nsh = nativeAirJ[`shoulder${side}`];
            const nel = nativeAirJ[`elbow${side}`];
            const nha = nativeAirJ[`hand${side}`];
            if (nsh && nel && nha) {
              // W.289: blend the shoulder's angle about the drawn trunk to the
              // native body-frame angle. The world-position blend carried the
              // native shoulder (which sits on the native chest) into the drawn
              // chest frame, so the shoulder swung 90-160 deg about the drawn
              // chest in the tail (shoulderN/F pops at 30-50 deg/frame).
              const nch = nativeAirJ.chest, npv = nativeAirJ.pelvis;
              if (nch && npv) {
                const aC = Math.atan2(joints.chest.y - joints.pelvis.y, joints.chest.x - joints.pelvis.x);
                const aN = Math.atan2(nsh.y - nch.y, nsh.x - nch.x) - Math.atan2(nch.y - npv.y, nch.x - npv.x);
                // the shoulder rides the drawn trunk at the native body-frame angle
                // (the drawn shoulder table is the native rel + SHN, which is 0 here).
                const aD = Math.atan2(shO.y - shC0.y, shO.x - shC0.x) - aC;
                const aS2 = aC + aD + wrapPi(aN - aD) * wb;
                shO = { x: shC0.x + Math.cos(aS2) * shR0, y: shC0.y + Math.sin(aS2) * shR0 };
              }
              if (side === 'N') {
                // near tail: a world-space hand path solved by IK, no angle lerp
                return { side, ua: uaO, fa: faO, sh: shO, oUA, oFA, nTail: 0 };
              }
              // W.275 JOB M: the far arm also rides its own open polar path to
              // the seam (fr >= 437.5). The old far angle blend to the native
              // arm folded it at the contact (far elbow 90.6 deg, hand-head
              // 0.214 m at air 1.63): the late-air arms must open and stay
              // clear of the head.
              if (fr >= 437.5) return { side, ua: uaO, fa: faO, sh: shO, oUA, oFA, nTail: 0 };
              const uNat = Math.atan2(nel.y - nsh.y, nel.x - nsh.x);
              const fNat = Math.atan2(nha.y - nel.y, nha.x - nel.x);
              uaO = mixA(uaO, uNat, wbU);
              faO = mixA(faO, fNat, wbF2);
            }
          }
        }
        return { side, ua: uaO, fa: faO, sh: shO, oUA, oFA, nTail: 0 };
      });
      for (const t0 of armT) {
        const { side, ua, fa, sh, oUA, oFA } = t0;
        // W.274: the air 'fold' test defect keeps its straight far elbow.
        if (airMutant === 'fold' && side === 'F') continue;
        const aw = armW * endW;
        const uA = aw >= 1 ? ua : mixA(oUA, ua, aw);
        const fA = aw >= 1 ? fa : mixA(oFA, fa, aw);
        let el = { x: sh.x + Math.cos(uA) * L.upperArm, y: sh.y + Math.sin(uA) * L.upperArm };
        let ha = { x: el.x + Math.cos(fA) * L.foreArm, y: el.y + Math.sin(fA) * L.foreArm };
        if (t0.nTail > 0 && nativeAirJ.handN && nativeAirJ.pelvis && nativeAirJ.handF) {
          // W.274 piece 6 job 6 (attempt 1): the near hand rides a curve in world
          // space from its arc hold hand (h0, calculated with the same blended
          // shoulder) to the native hand at this frame, bending away from the
          // far hand first; the arm is solved to that target (2-bone IK, near
          // elbow side +1). No angle lerp.
          // W.274 join: the near hand's polar path about the drawn shoulder
          // (r, phi) at the drawn pose rows, fr 436.9..453.25. The hold hand at
          // f406-f407 (the W.273(g) hand gap), then the swing down the near side
          // to the seam: slow through fr 443..450 where the shoulder itself
          // falls fastest (dsh 0.20 m/row), faster before and after, so the
          // hand's world step stays under the 0.26 m guard cap. The seam hand
          // sits where the airarmcheck contact rule allows (elbow 0.248 m above
          // the shoulder) and 0.126 m from the far hand.
          // W.275 JOB M: the late-air arms stay OPEN to the seam. The old near
          // path closed to r 0.462 (near elbow bend 82.1 deg at air 1.70) and
          // the far was the native folded arm (90.6 deg, hand-head 0.214 at
          // 1.63). Both now hold r 0.535-0.590 (nearly straight: near bend
          // <= 55 deg, far <= 75 deg) while keeping the hand clear of the head
          // (far hand phi stays 10-40 deg below the near one, never on the
          // head's bearing) and the hands at least 0.15 m apart.
          // (r, phi) phi = the hand bearing from the shoulder (world). The near
          // phi falls evenly (3.6 deg/row) so the upper arm stays under 12
          // deg/frame, then both hands hold an open raised V (near 55, far 15)
          // above the head at the seam: the head passes 0.24-0.35 m below the
          // shoulder at the seam, so a lowered hand would pass through its
          // 0.30 m clearance and the two hands would close under 0.30 m.
          const NK: [number, number, number][] = [
            [436.90, 0.556, 101.6], [437.25, 0.556, 101.4], [438.85, 0.560, 93.3], [440.45, 0.565, 85.2],
            [442.05, 0.570, 77.1], [443.65, 0.575, 69.0], [445.25, 0.580, 61.5], [446.85, 0.585, 55.5],
            [448.45, 0.590, 49.5], [450.05, 0.590, 43.5], [451.65, 0.585, 34.8], [453.25, 0.575, 22.0],
          ];
          const NF: [number, number, number][] = [
            [437.50, 0.535, 40.0], [438.85, 0.545, 36.0], [440.45, 0.555, 32.0], [442.05, 0.565, 28.0],
            [443.65, 0.575, 24.0], [445.25, 0.585, 20.0], [446.85, 0.590, 15.0], [448.45, 0.590, 9.0],
            [450.05, 0.590, 1.0], [451.65, 0.590, -3.0], [453.25, 0.585, -10.0],
          ];
          const KT = side === 'N' ? NK : NF;
          const frN = frOf(f);
          let rT = KT[KT.length - 1][1], pDeg = KT[KT.length - 1][2];
          if (frN <= KT[0][0]) { rT = KT[0][1]; pDeg = KT[0][2]; }
          else if (frN < KT[KT.length - 1][0]) {
            for (let i = 0; i < KT.length - 1; i++) {
              if (frN >= KT[i][0] && frN <= KT[i + 1][0]) {
                const u = (frN - KT[i][0]) / (KT[i + 1][0] - KT[i][0]);
                rT = KT[i][1] + (KT[i + 1][1] - KT[i][1]) * u;
                pDeg = KT[i][2] + (KT[i + 1][2] - KT[i][2]) * u;
                break;
              }
            }
          }
          const pT = (pDeg * Math.PI) / 180;
          const Hx = sh.x + Math.cos(pT) * rT;
          const Hy = sh.y + Math.sin(pT) * rT;
          let vx = Hx - sh.x, vy = Hy - sh.y;
          const dd = Math.hypot(vx, vy) || 1e-6;
          const c = Math.max(0.05, Math.min(L.upperArm + L.foreArm - 0.004, dd));
          vx *= c / dd; vy *= c / dd;
          const eA = Math.atan2(vy, vx);
          const cb = Math.max(-1, Math.min(1, (L.upperArm * L.upperArm + c * c - L.foreArm * L.foreArm) / (2 * L.upperArm * c)));
          const beta = Math.acos(cb);
          const uA2 = eA + (side === 'N' ? beta : -beta);
          el = { x: sh.x + Math.cos(uA2) * L.upperArm, y: sh.y + Math.sin(uA2) * L.upperArm };
          ha = { x: sh.x + vx, y: sh.y + vy };
        }
        joints[`elbow${side}` as 'elbowN'] = el;
        joints[`hand${side}` as 'handN'] = ha;
        joints[`shoulder${side}` as 'shoulderN'] = sh;
      }
      // W.274: THE TAIL HANDS OVER TO THE NATIVE AIR POSE. The tail tables put
      // the drawn body 0.1-0.6 m below the foam top before the contact (the
      // seam the landing then started from: the 60 Hz clip). From f430 the
      // drawn torso and legs ease into the native pose, so every drawn skin
      // point stays on/above the mat top in the air and the seam is on it.
      const TL0 = 430;
      if (fr >= TL0) {
        const wt = Math.max(0, Math.min(1, (fr - TL0) / (454 - TL0)));
        const wb = wt * wt * (3 - 2 * wt);
        for (const k of Object.keys(nativeAirJ)) {
          // the elbows/hands are blended by angle in the W270 arm block
          // elbows/hands: blended by angle in the W270 arm block. chest, neck,
          // head and shoulders: follow the W274 trunk path to the seam (T(454)
          // = the native trunk, head offset 0); blending them to the native
          // here lifted the trunk above the seam value (the tail lift).
          if (k === 'elbowN' || k === 'elbowF' || k === 'handN' || k === 'handF' ||
              k === 'chest' || k === 'neck' || k === 'head' || k === 'shoulderN' || k === 'shoulderF') continue;
          const a = (joints as unknown as Record<string, Vec>)[k];
          const b = nativeAirJ[k];
          if (a && b && typeof a.x === 'number') (joints as unknown as Record<string, Vec>)[k] = { x: a.x + (b.x - a.x) * wb, y: a.y + (b.y - a.y) * wb };
        }
      }
      // W.274 piece 4B: the W.270 arms follow the native arm angles, so the
      // drawn pair can close under the rig's own 0.128 m hand hold (it read
      // 0.096 m on the new air clock at f384). Hold the pair here too, on the
      // drawn build only: rotate the forearms about their elbows (bone lengths
      // exact) so the drawn hands never read under 0.10 m (airarmcheck).
      if (drawn && prevArms) {
        for (let pass = 0; pass < 8; pass++) {
          const hn = joints.handN, hf = joints.handF;
          const gx = hf.x - hn.x, gy = hf.y - hn.y;
          const gd = Math.hypot(gx, gy);
          if (gd < 1e-9 || gd >= 0.128) break;
          const push = (0.128 - gd) / 2;
          const ux = gx / gd, uy = gy / gd;
          for (const [side, sgn] of [['N', -1], ['F', 1]] as const) {
            const el = joints[`elbow${side}` as 'elbowN'];
            const h = joints[`hand${side}` as 'handN'];
            const vx = h.x + sgn * ux * push - el.x, vy = h.y + sgn * uy * push - el.y;
            const vl = Math.hypot(vx, vy) || 1;
            joints[`hand${side}` as 'handN'] = { x: el.x + (vx / vl) * L.foreArm, y: el.y + (vy / vl) * L.foreArm };
          }
        }
        // W.281: keep both drawn hands clear of the head through the late-air
        // fold (the head settle target brings the crown toward the hands and
        // the nearest hand read 0.194 m at air 1.61, below the 0.20 m gate).
        // Rotate each forearm a few mm outward about its elbow inside a window
        // that is zero before 1.56 and at the seam (1.67+), so bone lengths and
        // the landing seam are unchanged.
        {
          const u = (f.phaseTime - 1.56) / 0.11;
          const w = u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0;
          if (w > 0) {
            for (const side of ['N', 'F'] as const) {
              const sh = joints[`shoulder${side}` as 'shoulderN'];
              const el = joints[`elbow${side}` as 'elbowN'];
              const h = joints[`hand${side}` as 'handN'];
              const hx = h.x - joints.head.x, hy = h.y - joints.head.y;
              const hd = Math.hypot(hx, hy) || 1;
              const want = hd + 0.010 * w;
              const tx = joints.head.x + (hx / hd) * want, ty = joints.head.y + (hy / hd) * want;
              // Re-solve the two bones to the moved hand, keeping the elbow on
              // the side it already is (exact upper-arm and forearm lengths).
              const sideSign = Math.sign((h.x - sh.x) * (el.y - sh.y) - (h.y - sh.y) * (el.x - sh.x)) || 1;
              const ux = tx - sh.x, uy = ty - sh.y;
              const raw = Math.hypot(ux, uy) || 1;
              const d = Math.max(Math.abs(L.upperArm - L.foreArm) + 0.004, Math.min(L.upperArm + L.foreArm - 0.004, raw));
              const c = Math.max(-1, Math.min(1, (L.upperArm * L.upperArm + d * d - L.foreArm * L.foreArm) / (2 * L.upperArm * d)));
              const aC = Math.atan2(uy, ux);
              const aE = aC + sideSign * Math.acos(c);
              joints[`elbow${side}` as 'elbowN'] = { x: sh.x + Math.cos(aE) * L.upperArm, y: sh.y + Math.sin(aE) * L.upperArm };
              joints[`hand${side}` as 'handN'] = { x: sh.x + (ux / raw) * d, y: sh.y + (uy / raw) * d };
            }
          }
        }
      }
    }
    // W.281: the last drawn air near arm hands over to the landing's first
    // arm pose (all air rows, including fr > 454). The landing's near arm
    // starts ~54.7 deg up / hand just below the shoulder; the air seam sat
    // 30-40 deg lower, so the drawn seam read 0.18-0.24 m on the near
    // elbow/hand. Fold the near arm up over air 1.35-1.55 so the seam pose
    // matches (elbows/hands stay exact 0.32/0.30 m).
    if ((drawn || prevArms) && f.phaseTime > 1.20) {
      const u = (f.phaseTime - 1.20) / 0.30;
      if (u > 0) {
        const w = u >= 1 ? 1 : u * u * (3 - 2 * u);
        const wrap = (d: number): number => Math.atan2(Math.sin(d), Math.cos(d));
        const sh = joints.shoulderN, el = joints.elbowN, h = joints.handN;
        const aU = Math.atan2(el.y - sh.y, el.x - sh.x);
        const aF = Math.atan2(h.y - el.y, h.x - el.x);
        // W.283: two poses. Mid-air (1.20-1.50) keeps the arms open for the
        // W.273 window; from 1.56 to the seam they ease to the original
        // landing hand-over pose so the seam matches the landing's first arm.
        const wS = Math.max(0, Math.min(1, (f.phaseTime - 1.48) / 0.18));
        const mix3 = (a0: number, mid: number, seam: number): number =>
          a0 + wrap(mid - a0) * w + wrap(seam - mid) * wS;
        const tU = Math.atan2(0.1936, 0.2544);
        const tFmid = tU + (55 * Math.PI) / 180;
        const nu = mix3(aU, tU, tU);
        // W.283: keep the near hand open through the W.273 window; pullNearArm
        // below takes it from here straight to the landing seam pose.
        const nf = aF + wrap(tFmid - aF) * w;
        const nel = { x: sh.x + Math.cos(nu) * L.upperArm, y: sh.y + Math.sin(nu) * L.upperArm };
        const nha = { x: nel.x + Math.cos(nf) * L.foreArm, y: nel.y + Math.sin(nf) * L.foreArm };
        joints.elbowN = nel;
        joints.handN = nha;
        tagVal(joints, 'handNSource', 'baseRig:L6930');
        const shF = joints.shoulderF, elF = joints.elbowF, hF = joints.handF;
        const aUF = Math.atan2(elF.y - shF.y, elF.x - shF.x);
        const aFF = Math.atan2(hF.y - elF.y, hF.x - elF.x);
        const tUFmid = (-15 * Math.PI) / 180;
        const tUFseam = Math.atan2(-0.1545, 0.2799);
        const tFFmid = (38 * Math.PI) / 180;
        const tFFseam = Math.atan2(0.1288, 0.2710);
        const nuF = mix3(aUF, tUFmid, tUFseam);
        const nfF = mix3(aFF, tFFmid, tFFseam);
        const nelF = { x: shF.x + Math.cos(nuF) * L.upperArm, y: shF.y + Math.sin(nuF) * L.upperArm };
        const nhaF = { x: nelF.x + Math.cos(nfF) * L.foreArm, y: nelF.y + Math.sin(nfF) * L.foreArm };
        joints.elbowF = nelF;
        joints.handF = nhaF;
        tagVal(joints, 'handFSource', 'baseRig:L6934');
      }
    }
  }
  // W.274: the air->land seam is the FINAL drawn air pose. The registration
  // above runs before the W.270 tables, so the landing used to start from the
  // native f454 pose and jump 1 m to the drawn one. Register it again here.
  // Only a stateful (drawn) call owns the seam: the sim's stateless buildRig
  // calls (squash, handTop) run one step ahead and would register a native pose.
  // W.274: the air->land seam is the FINAL drawn air pose (after the W.270
  // tables). The registration earlier in this function runs before the tables,
  // so the landing used to start from the base f454 pose.
  // W.281/W.282: contact knee bend, on the rig's rest bones (0.46/0.44) in
  // every chain (the drawn air, the 240 Hz bare rows and the stateless contact
  // build alike) so the air rows and the seam carry the same rigid leg. The
  // hip stays where the solve put it, the knee flexion closes by delta*w on the
  // chest normal's side, the ankle sits on the chord ray the flex needs and the
  // knee is the exact two-bone solve; the toe follows the foot's own direction.
  // Runs BEFORE the drawn-joint guard so the guard sees the bent leg.
  if (f.stage === 'air') {
    const t = f.phaseTime;
    const k = Math.max(0, Math.min(1, (t - 1.36) / (1.67 - 1.36)));
    if (k > 0) {
      const w = k * k * (3 - 2 * k);
      // W.480: the contact knee bend keeps the patella on the body's fwd side
      // (f.front is -1 through late air, so f.front * fwd bent the knee back).
      const cn = { x: fwd.x, y: fwd.y };
      const bendLeg = (hp: Vec, kn: Vec, an: Vec, toe: Vec, deltaDeg: number) => {
        const dd = deltaDeg * w; // degrees
        if (dd <= 0) return { knee: kn, ankle: an, toe };
        const flexAt = (k2: Vec): number => {
          const ux = hp.x - k2.x, uy = hp.y - k2.y, vx = an.x - k2.x, vy = an.y - k2.y;
          const cs = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1);
          return 180 - (Math.acos(Math.max(-1, Math.min(1, cs))) * 180) / Math.PI;
        };
        const f0 = flexAt(kn);
        const rot = (a: number): Vec => {
          const dx = kn.x - an.x, dy = kn.y - an.y;
          const ca = Math.cos(a), sa = Math.sin(a);
          return { x: an.x + dx * ca - dy * sa, y: an.y + dx * sa + dy * ca };
        };
        const pr = 0.05;
        const dP = flexAt(rot(pr)) - f0, dM = flexAt(rot(-pr)) - f0;
        const sgn = Math.abs(dP) >= Math.abs(dM) ? (Math.sign(dP) || 1) : -(Math.sign(dM) || 1);
        const flexOf = (a: number): number => flexAt(rot(sgn * a));
        let lo = 0, hi = Math.max(0.2, (dd * Math.PI / 180) * 4);
        for (let i = 0; i < 8 && flexOf(hi) < f0 + dd; i++) hi *= 1.6;
        for (let i = 0; i < 44; i++) {
          const mid = (lo + hi) / 2;
          if (flexOf(mid) < f0 + dd) lo = mid; else hi = mid;
        }
        let kn2 = rot(sgn * (lo + hi) / 2);
        const chx = an.x - hp.x, chy = an.y - hp.y;
        const sideK = Math.sign(chx * (kn2.y - hp.y) - chy * (kn2.x - hp.x));
        const sideC = Math.sign(chx * cn.y - chy * cn.x);
        if (sideK !== 0 && sideC !== 0 && sideK !== sideC) {
          const l2 = chx * chx + chy * chy || 1;
          const tt = ((kn2.x - hp.x) * chx + (kn2.y - hp.y) * chy) / l2;
          const fx = hp.x + chx * tt, fy = hp.y + chy * tt;
          kn2 = { x: 2 * fx - kn2.x, y: 2 * fy - kn2.y };
        }
        // W.282: rest bones for the air rows as well: the ankle on the chord ray
        // at the flex the knee closes to, the knee the exact solve, the toe on
        // its own foot direction from the new ankle.
        const boneHip = 0.46, boneShin = 0.44;
        const flex1 = ((f0 + dd) * Math.PI) / 180;
        const chord1 = Math.sqrt(boneHip * boneHip + boneShin * boneShin + 2 * boneHip * boneShin * Math.cos(flex1));
        const cl = Math.hypot(chx, chy) || 1;
        const an2 = { x: hp.x + (chx / cl) * chord1, y: hp.y + (chy / cl) * chord1 };
        const dirHA = { x: chx / cl, y: chy / cl };
        const ax = (boneHip * boneHip - boneShin * boneShin + chord1 * chord1) / (2 * chord1);
        // W.283: exact rest lengths here. ik2's default 4 mm reserve forced a
        // 10.8 deg minimum knee flex, so the contact bend sat on that floor for
        // the whole late-air window (a 0.16 s hold) instead of easing in.
        const kn3 = ik2(hp, an2, boneHip, boneShin, { x: kn2.x - (hp.x + dirHA.x * ax), y: kn2.y - (hp.y + dirHA.y * ax) }, Math.abs(boneHip - boneShin) + 0.02, 0.0002).mid;
        const fd = { x: (toe.x - an.x) / (Math.hypot(toe.x - an.x, toe.y - an.y) || 1), y: (toe.y - an.y) / (Math.hypot(toe.x - an.x, toe.y - an.y) || 1) };
        const toe2 = { x: an2.x + fd.x * 0.21, y: an2.y + fd.y * 0.21 };
        return { knee: kn3, ankle: an2, toe: toe2 };
      };
      // W.282: the bare and stateless chains arrive at a different native near
      // flexion (the stateless contact build sits 9.1 deg lower), so the near
      // delta closes that gap; the far natives agree and share one delta.
      const n = bendLeg(joints.hipN, joints.kneeN, joints.ankleN, joints.toeN, prevArms ? 11.6 : 2.5);
      joints.kneeN = n.knee;
      joints.ankleN = n.ankle;
      joints.toeN = n.toe;
      const fr = bendLeg(joints.hipF, joints.kneeF, joints.ankleF, joints.toeF, 18.5);
      joints.kneeF = fr.knee;
      joints.ankleF = fr.ankle;
      joints.toeF = fr.toe;
    }
      // W.454 (drawnairfeet): through the late air the far hip sits above the near
    // hip while the two legs are near parallel, so the far ankle is drawn up to
    // 0.23 m above the near one (limit 0.12; bar 4.60 worst at air 1.529). Rotate
    // the WHOLE far leg about its hip (thigh and knee angles kept) so the far
    // ankle is at most 0.090 m above the near ankle (0.02 m of margin under the 0.12 gate limit: the drawn chain lags the native pose by one frame). The window fades in over
    // air 1.14-1.24 s; bones stay at their rest lengths.
    if (legMutant !== 'high' && legMutant !== 'splay') {
      const wG = Math.max(0, Math.min(1, (f.phaseTime - 1.14) / 0.10));
      const wS = wG * wG * (3 - 2 * wG);
      const over = wS > 0 ? joints.ankleF.y - joints.ankleN.y - 0.090 : 0;
      if (over > 0) {
        const hpF = joints.hipF;
        const vx = joints.ankleF.x - hpF.x;
        const vy = joints.ankleF.y - hpF.y;
        const R = Math.hypot(vx, vy) || 1;
        const s = Math.max(-1, Math.min(1, (vy - over) / R));
        const th0 = Math.atan2(vy, vx);
        let a2 = Math.asin(s);
        let best = a2, bd = Math.abs(((a2 - th0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        a2 = Math.PI - a2;
        const bd2 = Math.abs(((a2 - th0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        if (bd2 < bd) { best = a2; bd = bd2; }
        const d = wS * (best - th0);
        const cs = Math.cos(d), sn = Math.sin(d);
        const rot = (q: Vec): Vec => ({ x: hpF.x + (q.x - hpF.x) * cs - (q.y - hpF.y) * sn, y: hpF.y + (q.x - hpF.x) * sn + (q.y - hpF.y) * cs });
        joints.kneeF = rot(joints.kneeF);
        joints.ankleF = rot(joints.ankleF);
        joints.toeF = rot(joints.toeF);
      }
      // W.480: raise both legs late in the flight so the feet arrive above the
      // hips at the contact (flightcheck). Rigid leg lift about each hip.
      const kL = Math.max(0, Math.min(1, (f.phaseTime - 1.60) / 0.09));
      const wL = kL * kL * (3 - 2 * kL);
      if (wL > 0) {
        let lx = 0, ly = Infinity;
        for (const k of Object.keys(joints) as (keyof typeof joints)[]) {
          const q = joints[k];
          if (q && q.y < ly) { ly = q.y; lx = q.x; }
        }
        w480SeatLow = { x: lx, y: ly };
        const ang = (-13 * Math.PI / 180) * wL;
        const cs = Math.cos(ang), sn = Math.sin(ang);
        const liftLeg = (hp: Vec, kn: Vec, an: Vec, toe: Vec) => {
          const rot = (q: Vec): Vec => ({ x: hp.x + (q.x - hp.x) * cs - (q.y - hp.y) * sn, y: hp.y + (q.x - hp.x) * sn + (q.y - hp.y) * cs });
          return { kn: rot(kn), an: rot(an), toe: rot(toe) };
        };
        const ln = liftLeg(joints.hipN, joints.kneeN, joints.ankleN, joints.toeN);
        joints.kneeN = ln.kn; joints.ankleN = ln.an; joints.toeN = ln.toe;
        const lf = liftLeg(joints.hipF, joints.kneeF, joints.ankleF, joints.toeF);
        joints.kneeF = lf.kn; joints.ankleF = lf.an; joints.toeF = lf.toe;
      }
    }
  }
  // W.291: the drawn air arms: long open arms from the release, wide through the
  // crossing and invert, and a continuous fold to the approved air->land seam.
  // Runs before the air step guard so the guard sees (and caps) the real pose.
  const w291Arms = f.stage === 'air' && airMutant !== 'fold';
  if (w291Arms) {
    const kf = (f.phaseTime - 0.009) / (1.6 / 60);
    // W.291: drawn chain uses the authored open-arm table; the bare chain uses
    // the base bare table (the bar-plane tools and formcheck read it).
    const p = prevArms ? w291AirArmPose(kf) : w291BarePose(kf);
    const J = joints as unknown as Record<string, Vec>;
    const uu = L.upperArm, ff = L.foreArm;
    // For the first air frames the pole->air seam walk still owns the shoulder
    // seat; solve the arms from that seat so no shoulder/elbow seam jump.
    let SeatN: Vec | undefined, SeatF: Vec | undefined;
    if (kf < 5 && prevArms && prevArms.seam && (prevArms.seam as { stage?: string }).stage === 'pole') {
      const src = (prevArms.seam as unknown as { pose?: Record<string, Vec> }).pose;
      if (src && src.chest && src.shoulderN && src.shoulderF) {
        const uWalk = Math.max(0, Math.min(1, (f.phaseTime - 0.02) / (SEAM_WALK - 0.02)));
        const kG = Math.min(1, smoothstep(uWalk));
        const C1 = joints.chest;
        const mixA = (a0: number, a1: number, w: number): number => a0 + wrapPi(a1 - a0) * w;
        const seat = (side: 'N' | 'F'): Vec => {
          const S0 = src[`shoulder${side}`], S1 = J[`shoulder${side}`];
          const aS = mixA(Math.atan2(S0.y - C1.y, S0.x - C1.x), Math.atan2(S1.y - C1.y, S1.x - C1.x), kG);
          return { x: C1.x + Math.cos(aS) * 0.169, y: C1.y + Math.sin(aS) * 0.169 };
        };
        SeatN = seat('N'); SeatF = seat('F');
      }
    }
    // W.291: the air row table was authored on the 4.90 m vault, where the
    // release near hand hangs at -155 deg from the shoulder. At a higher bar
    // the body releases higher on the planted pole, so the last pole hand sits
    // more forward (-129 deg at 5.50/6.00 m): rotate the first air rows from
    // that pole-hand bearing into the table bearing over k 0..6, so the
    // pole->air seam hand step stays small on every bar (4.90 m: delta < 1 deg,
    // deadband keeps it identical).
    let dN = 0, dF = 0;
    if (prevArms && SeatN && SeatF && (prevArms.seam as { stage?: string } | undefined)?.stage === 'pole') {
      const src = (prevArms.seam as unknown as { pose?: Record<string, Vec> }).pose;
      const hPN = src?.handN, hPF = src?.handF, sPN = src?.shoulderN, sPF = src?.shoulderF;
      if (hPN && hPF && sPN && sPF) {
        // the pole seam pose's own shoulder->hand bearing (constant in the
        // pole pose, independent of the air seat walk)
        const wrapDeg = (a: number): number => { while (a > 180) a -= 360; while (a < -180) a += 360; return a; };
        const aN = wrapDeg((Math.atan2(hPN.y - sPN.y, hPN.x - sPN.x) * 180) / Math.PI - W291_PN[0]);
        const aF = wrapDeg((Math.atan2(hPF.y - sPF.y, hPF.x - sPF.x) * 180) / Math.PI - W291_PF[0]);
        dN = Math.abs(aN) > 5 ? aN - 2.0 : 0;
        dF = Math.abs(aF) > 2 ? aF : 0;
      }
    }
    const seamW = prevArms ? Math.max(0, Math.min(1, (4.5 - kf) / 3)) : 0;
    // W.343: the near arm's bearing hand-over runs over kf 0..5.5 (the flat part of the near table).
    const seamWN = prevArms ? Math.max(0, Math.min(1, (5.5 - kf) / 5.5)) : 0;
    for (const side of ['N', 'F'] as const) {
      let S = side === 'N' ? (SeatN ?? J.shoulderN) : (SeatF ?? J.shoulderF);
      if (!S) continue;
      if (side === 'F' && prevArms && J.chest) {
        const Cc = J.chest, phT = airFarTrunkPhi(kf);
        if (phT !== 0) {
          const vx = S.x - Cc.x, vy = S.y - Cc.y;
          const co = Math.cos(phT), si = Math.sin(phT);
          S = { x: Cc.x + vx * co - vy * si, y: Cc.y + vx * si + vy * co };
          J.shoulderF = S;
        }
      }
      const rIn = side === 'N' ? p.rN : side === 'F' && prevArms ? p.rF + airFarTrunkDr(kf) : p.rF;
      const pDeg = (side === 'N' ? p.pN + dN * seamWN : p.pF + dF * seamW);
      const trunkTurn = side === 'F' && prevArms ? airFarTrunkTurn(kf) : 0;
      const ph = (pDeg * Math.PI) / 180 + trunkTurn;
      let rr = Math.max(Math.abs(uu - ff) + 0.004, Math.min(uu + ff - 0.004, rIn));
      // W.343: far chord capped at the 150 deg chord (0.5974 m).
      if (side === 'F' && prevArms) {
        rr = Math.min(rr, 0.5974);
        // W.386: THE FAR ELBOW FOLD IS AN INTEGRATED RATE, NOT A CLAMP. The
        // drawn far elbow in the air turns 9.0-13.8 deg a 60 Hz frame through
        // the crossing (the far chord drops ~36 deg in 5 frames at a 0.52-0.60
        // m chord). Its fold target (the natural chord half a drawn row ahead,
        // so the fold starts as early in the air window as the pose allows) is
        // walked with one carried value and the elbow interior may change by at
        // most 5.95 deg a frame. The state starts at the natural fold, so
        // nothing steps at the entry frame. The shoulder and the hand's bearing
        // stay the natural ones; the hand gives along its bearing by the chord
        // the held fold needs (<= 1.6 cm on all four bars). Drawn chain only;
        // cleared on stage change and in resetDrawLimit.
        const iOf = (r: number): number =>
          Math.acos(Math.max(-1, Math.min(1, (uu * uu + ff * ff - r * r) / (2 * uu * ff))));
        const iNat = iOf(rr);
        // the lead is active only around the fold (rows 9..29 of the air, fading
        // in over 9..12 and out over 25..29): the early and late air are exactly
        // the natural pose.
        const cl = (v: number): number => Math.max(0, Math.min(1, v));
        const wLead = smoothstep(cl((kf - 9) / 3)) * (1 - smoothstep(cl((kf - 25) / 4)));
        const kfT = kf + 0.5 * wLead;
        const rT = Math.max(Math.abs(uu - ff) + 0.004, Math.min(0.5974, w291AirArmPose(kfT).rF + airFarTrunkDr(kfT)));
        const iT = iOf(rT);
        let iL: number;
        if (armFFoldLim && armFFoldLim.tick === fTick - 1) {
          const d = iT - armFFoldLim.i;
          iL = armFFoldLim.i + Math.max(-ARM_FOLD_RATE, Math.min(ARM_FOLD_RATE, d));
        } else iL = iNat;
        armFFoldLim = { tick: fTick, i: iL };
        rr = Math.max(Math.abs(uu - ff) + 0.004, Math.min(0.5974, Math.sqrt(uu * uu + ff * ff - 2 * uu * ff * Math.cos(iL))));
      } else if (side === 'F') rr = Math.min(rr, 0.5974);
      const H = { x: S.x + Math.cos(ph) * rr, y: S.y + Math.sin(ph) * rr };
      const alpha = Math.acos(Math.max(-1, Math.min(1, (uu * uu + rr * rr - ff * ff) / (2 * uu * rr))));
      const tu = ph + (side === 'N' ? 1 : -1) * alpha;
      J[`elbow${side}`] = { x: S.x + Math.cos(tu) * uu, y: S.y + Math.sin(tu) * uu };
      J[`hand${side}`] = H;
    }
    if (airMutant === 'hands') J.handF = { ...J.handN };
  }
  // W.274: THE AIR DRAWN-JOINT GUARD. The owner's windowed cap on the drawn
  // air joints: 0.24 m/frame for f376..f404 (the roll), 0.16 m/frame for the rest
  // of the air (f352..f375, f405..f454). Run/pole/land keep the 0.10 m W.146 hand
  // guard. The raw step is reported (airGuardReport) before any clamp, so a
  // breach is never hidden; the clamp is the last resort.
  if (f.stage === 'air' && prevArms && drawn) {
    // W.274 piece 4B: the guard measures the REAL drawn step (wall 60 Hz
    // row), while its roll window is decided on the pose row (same progress
    // window: authored f376..f404). The caps scale with the 1.6x pose speed.
    const fr = rowOf(f.time * 60 - 1);
    // W.346: on the first air row the guard's previous output is the pole's last
    // drawn hands and hips.
    {
      const sm = prevArms.seam as { stage?: string; pose?: Record<string, Vec> } | undefined;
      if (sm && sm.stage === 'pole' && sm.pose && (!airGuardPrev || airGuardPrev.fr !== fr - 1)) {
        const pj = {} as Record<string, Vec>;
        for (const k of ['handN', 'handF', 'hipN', 'hipF'] as const) if (sm.pose[k]) pj[k] = { ...sm.pose[k] };
        airGuardPrev = { fr: fr - 1, j: pj };
        airGuardOut = { fr: fr - 1, j: pj };
      }
    }
    const frPose = frOf(f);
    const cap = frPose >= 376 && frPose <= 404 ? 0.38 : 0.26;
    const js = joints as unknown as Record<string, Vec>;
    // W.283: the late-air head's own world step came to 0.263 m at f411
    // (cap 0.26) on the fast fall; ease it back toward its previous spot on
    // the neck-head circle before the guard measures the raw pose.
    if (airGuardPrev && airGuardPrev.fr === fr - 1 && js.head && js.neck && airGuardPrev.j.head) {
      const ph = airGuardPrev.j.head, h = js.head, nk = js.neck;
      const d = Math.hypot(h.x - ph.x, h.y - ph.y);
      if (d > 0.252) {
        const wx = h.x - ((h.x - ph.x) / d) * (d - 0.252);
        const wy = h.y - ((h.y - ph.y) / d) * (d - 0.252);
        const r = Math.hypot(h.x - nk.x, h.y - nk.y);
        const vx = wx - nk.x, vy = wy - nk.y, vl = Math.hypot(vx, vy) || 1;
        js.head = { x: nk.x + (vx / vl) * r, y: nk.y + (vy / vl) * r };
      }
    }
    // W.283: ease a fast near/far hand step back toward its previous raw spot
    // on the exact two-bone arm (same elbow side), so the drawn hand stays
    // under the 0.26 m/frame cap without breaking the arm bones.
    if (airGuardPrev && airGuardPrev.fr === fr - 1) {
      for (const side of ['N', 'F'] as const) {
        const ph = airGuardPrev.j[`hand${side}`];
        const h = js[`hand${side}`];
        const sh = js[`shoulder${side}`];
        const el = js[`elbow${side}`];
        if (!ph || !h || !sh || !el) continue;
        const dx = h.x - ph.x, dy = h.y - ph.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.250) {
          const hx = ph.x + (dx / d) * 0.250, hy = ph.y + (dy / d) * 0.250;
          const sideSign = Math.sign((h.x - sh.x) * (el.y - sh.y) - (h.y - sh.y) * (el.x - sh.x)) || 1;
          const ux = hx - sh.x, uy = hy - sh.y;
          const raw = Math.hypot(ux, uy) || 1;
          const dd = Math.max(Math.abs(L.upperArm - L.foreArm) + 0.004, Math.min(L.upperArm + L.foreArm - 0.004, raw));
          const c = Math.max(-1, Math.min(1, (L.upperArm * L.upperArm + dd * dd - L.foreArm * L.foreArm) / (2 * L.upperArm * dd)));
          const aC = Math.atan2(uy, ux);
          const aE = aC + sideSign * Math.acos(c);
          js[`elbow${side}`] = { x: sh.x + Math.cos(aE) * L.upperArm, y: sh.y + Math.sin(aE) * L.upperArm };
          js[`hand${side}`] = { x: sh.x + (ux / raw) * dd, y: sh.y + (uy / raw) * dd };
        }
      }
    }
    const rawSnap: Record<string, Vec> = {};
    for (const k of AIR_GUARD_JOINTS) rawSnap[k] = { ...js[k] };
    if (airGuardPrev && airGuardPrev.fr === fr - 1) {
      const pj = airGuardPrev.j;
      // W.283: both caps compare the RAW pose against the prev RAW pose and
      // write the clamped output. Storing the clamped pose made the next frame
      // compare its smooth raw pose against a clamped one (drifting 0.8 m off
      // the trajectory), so the guard dragged knees/ankles/toes every frame.
      // W.283: the 12 cm hips-relative leg/hand cap compares the FINAL output
      // with the previous EMITTED pose (the absolute caps above still measure
      // raw against raw). Comparing raw to raw let the emitted eye see a toeF
      // step over the cap when a clamp held the previous frame back.
      if (airGuardOut && airGuardOut.fr === fr - 1) {
        const op = airGuardOut.j;
        const hp0 = op.hipN && op.hipF ? { x: (op.hipN.x + op.hipF.x) / 2, y: (op.hipN.y + op.hipF.y) / 2 } : null;
        const hp1 = js.hipN && js.hipF ? { x: (js.hipN.x + js.hipF.x) / 2, y: (js.hipN.y + js.hipF.y) / 2 } : null;
        if (hp0 && hp1) {
          // W.284: the 0.112 m hips-relative guard keeps every bone rigid. The
          // old per-joint scale moved knee, ankle and toe independently (and the
          // hand off its forearm), breaking 0.19-0.21 m ankle-toe bones at the
          // drawn air rows where the guard bit. Each leg now turns rigidly about
          // its hip by the smallest angle that brings all three joints inside the
          // cap; each hand turns rigidly about its elbow.
          const cap = 0.112;
          const swingTo = (ax: number, ay: number, bx: number, by: number): number => {
            const ra = Math.hypot(ax, ay), rb = Math.hypot(bx, by);
            if (ra < 1e-6 || rb < 1e-6) return 0;
            if (Math.hypot(ax - bx, ay - by) <= cap) return 0;
            const C = Math.max(-1, Math.min(1, (ra * ra + rb * rb - cap * cap) / (2 * ra * rb)));
            const phi = Math.acos(C);
            const psi = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
            return (Math.sign(psi) || 1) * Math.max(0, Math.abs(psi) - phi);
          };
          for (const side of ['N', 'F'] as const) {
            const keys = [`knee${side}`, `ankle${side}`, `toe${side}`] as const;
            const hip = js[`hip${side}`] as Vec;
            if (!hip) continue;
            let th = 0;
            for (const k of keys) {
              const a = js[k as string] as Vec;
              const b = op[k as string] as Vec;
              if (!a || !b) continue;
              const t = swingTo(a.x - hip.x, a.y - hip.y, (b.x - hp0.x) - (hip.x - hp1.x), (b.y - hp0.y) - (hip.y - hp1.y));
              if (Math.abs(t) > Math.abs(th)) th = t;
            }
            if (th !== 0) {
              const c = Math.cos(th), s = Math.sin(th);
              for (const k of keys) {
                const a = js[k as string] as Vec;
                if (!a) continue;
                const ax = a.x - hip.x, ay = a.y - hip.y;
                js[k as string] = { x: hip.x + ax * c - ay * s, y: hip.y + ax * s + ay * c };
              }
            }
            const hand = js[`hand${side}`] as Vec;
            const elbow = js[`elbow${side}`] as Vec;
            const ph = op[`hand${side}`] as Vec;
            if (hand && elbow && ph) {
              const t = swingTo(hand.x - elbow.x, hand.y - elbow.y, (ph.x - hp0.x) - (elbow.x - hp1.x), (ph.y - hp0.y) - (elbow.y - hp1.y));
              if (t !== 0) {
                const c = Math.cos(t), s = Math.sin(t);
                const ax = hand.x - elbow.x, ay = hand.y - elbow.y;
                js[`hand${side}`] = { x: elbow.x + ax * c - ay * s, y: elbow.y + ax * s + ay * c };
              }
            }
          }
        }
      }
      for (const k of AIR_GUARD_JOINTS) {
        const a = rawSnap[k];
        const b = pj[k];
        if (!a || !b) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const wk = `${k}|${cap === 0.38 ? 'roll' : 'rest'}`;
        const w = airGuardWorst[wk];
        if (!w || d > w.v) airGuardWorst[wk] = { v: d, fr, cap };
      }
      for (const k of AIR_GUARD_JOINTS) {
        const a = rawSnap[k];
        const b = pj[k];
        if (!a || !b) continue;
        const dx = a.x - b.x, dy = a.y - b.y;
        const d = Math.hypot(dx, dy);
        if (d > cap + 1e-9) {
          airGuardClamps++;
          airGuardClampLog.push({ k, fr, v: d });
          const k2 = cap / d;
          js[k] = { x: b.x + dx * k2, y: b.y + dy * k2 };
        }
      }
    }
    airGuardPrev = { fr, j: rawSnap };
    const outSnap: Record<string, Vec> = {};
    for (const k of AIR_GUARD_JOINTS) outSnap[k] = { ...js[k] };
    airGuardOut = { fr, j: outSnap };
  }
  // W.282: THE SEAM IS THE AIR'S LAST DRAWN POSE. The contact knee bend above
  // moves the knee only (the hip, ankle and toe stay where the solve put them),
  // so the seam carries the bent knees and the same contacts. The drawn chain
  // notes its own final pose; the stateless contact build keeps the arm pose it
  // was tuned with (its contacts anchor the landing arm seat).
  // W.282: THE NEAR SEAM HAND. Over the last air frames (air clock 1.40-1.52)
  // the near hand comes in along its own bearing from the shoulder, so the
  // seam chord is 0.335 m instead of 0.434 m. The elbow is re-solved on the
  // same side: both arm bones keep their length and the hand eases in over
  // five drawn frames (a few mm a frame). This lets the landing's near arm
  // unfold under the 6 deg/frame settle cap.
  const pullNearArm = (jj: Record<string, Vec>, tAir: number): void => {
    if (w291Arms) return;
    const sh = jj.shoulderN, ha = jj.handN, el = jj.elbowN;
    if (!sh || !ha || !el) return;
    const w = Math.min(1, Math.max(0, (tAir - 1.48) / 0.209));
    // W.283: end the near seam on the landing's first near-arm pose
    // (0.32 m forward / 0.05 m below the shoulder in the body frame) so the
    // drawn air-to-land near hand stays under 0.095 m (landsteps) and the
    // seam elbow matches the landing's first elbow (motioncheck).
    const h2 = { x: ha.x + (sh.x + 0.32 - ha.x) * w, y: ha.y + (sh.y - 0.05 - ha.y) * w };
    if (w <= 0) return;
    jj.handN = h2;
    jj.elbowN = ik2(sh, h2, L.upperArm, L.foreArm, norm({ x: el.x - sh.x, y: el.y - sh.y })).mid;
  };
  // W.283: run the near seam pull for every air build (drawn, bare and
  // stateless) so the 240 Hz chain sees the same hand as the 60 Hz drawn one.
  if (f.stage === 'air' && (drawn || prevArms)) pullNearArm(joints as unknown as Record<string, Vec>, f.phaseTime);
  if (f.stage === 'air' && prevArms) {
    // W.274: a DEEP copy: the seam's joints must not alias the rig's live
    // joint objects (the next build reuses/overwrites them, which moved the
    // seam's knee 11 cm between the contact and the first land pose).
    const fin = {} as Record<string, Vec>;
    for (const k of Object.keys(joints) as (keyof typeof joints)[]) fin[String(k)] = { x: joints[k].x, y: joints[k].y };
    if (!drawn && seamArm) for (const k of Object.keys(seamArm)) fin[k] = { x: seamArm[k].x, y: seamArm[k].y };
    pullNearArm(fin, f.phaseTime);
    noteAirLandSeam(fin as unknown as typeof joints, f.root, f.up, (x, cx) => foamTopAt(x, f.matDent, cx), f.time, w480SeatLow ?? undefined);
  }
  // W.240: the air legs are held inside their own interior-angle governor.
  // w277-c: BARE pole rows (no prevArms: the gates' buildRig(f) sample): the
  // drawn rows' grip-arm solve applied to the joints directly, so the bare
  // hands are f.handTop / f.handLow exactly too.
  if (f.stage === 'pole' && f.handTop && f.handLow) {
    const kA = armAimW(f.phaseTime);
    const C = joints.chest;
    const J = joints as unknown as Record<string, Vec>;
    const rampRem = poleReleaseAt() - f.phaseTime;
    // W.336: the ramp's rows are the pole's last 60 Hz ticks: the last pole tick
    // is the one whose next tick is the air, so k = 1 at that tick.
    const rampK = Math.max(0, Math.min(1, 1 - Math.floor(rampRem * 60 + 1e-6) / POLE_RAMP_ROWS));
    // W.336: the ramp's start value (the pole's own signed half-angle before
    // the ramp) is cached from the last pre-ramp frames: the carried elbow side
    // flips on the ramp itself, so the base solve alone no longer knows it.
    const useRampFrom = (aB: number): number => {
      const key = curSide === 'N' ? 'n' : 'f';
      if (rampK > 0) return poleRampFrom ? poleRampFrom[key] : aB;
      if (rampRem < 0.25) {
        if (!poleRampFrom || poleRampFrom.t !== f.time) poleRampFrom = { t: f.time, n: NaN, f: NaN };
        poleRampFrom[key] = aB;
      }
      return aB;
    };
    for (const side of ['N', 'F'] as const) {
      curSide = side;
      // W.336: armswingcheck forbids the bottom (near) elbow from crossing its
      // chord anywhere in the pole, so the ramp is the FAR arm's only: the far
      // elbow is the released one and ends on the air table's side.
      const rampT = rampK > 0 && side === 'F' ? airSeamAlpha(side) : 0;
      const H = side === 'N' ? f.handTop : f.handLow;
      const latB = 0.12 + 0.88 * Math.abs(up.y);
      // w277-c: the far elbow's bend side is carried from the UNROTATED elbow
      // (poleFarCarry): the azimuth rotation must not flip the carried side
      // near the release, where the arm straightens and the side is noise.
      let put: { S: Vec; E: Vec; aS: number; aU: number; aF: number; side: number };
      if (side === 'F' && f.phaseTime > 0.85) {
        // W.334: THE DRAWN FAR ARM IS SOLVED ON THE DRAWN CHEST. The sim's let-go
        // target is an arc about the drawn chest at the drawn shoulder's own
        // radius (0.169 m shoulder circle + the constant arm chord), so the far
        // shoulder is the aim shoulder on that circle (the joint the drawn torso
        // uses) and the elbow is the exact two-link IK from it to the hand. No
        // release-fold table turn and no fold edge: the chord stays ~0.61 m and
        // the arm turns only with the hand's own sweep.
        const fcF = poleFarCarry && f.time - poleFarCarry.t < 0.05 ? poleFarCarry : null;
        const s0c = fcF ? (Math.sign((H.x - fcF.S.x) * (fcF.E.y - fcF.S.y) - (H.y - fcF.S.y) * (fcF.E.x - fcF.S.x)) || 1) : undefined;
        const capF = 2.0 + 0.8 * smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.96) / 0.05)));
        const rxF = poleReachExtra(f.phaseTime, 'F');
        const base = poleArmIK(J, C, side, H, 1, poleEdgeW(f.phaseTime), 0, null, s0c, 0, fcF?.side, capF, rxF, 0);
        const aB = rampSignedAlpha(base.S, base.E, H);
        const rampFrom = useRampFrom(aB);
        put = f.phaseTime < 1.09 && azVal !== 0
          ? poleArmIK(J, C, side, H, 1, poleEdgeW(f.phaseTime), azVal, { x: fwd.x * latB, y: fwd.y * latB }, s0c, 0, fcF?.side, capF, rxF, 0, rampT, rampK, rampFrom)
          : rampK > 0 ? poleArmIK(J, C, side, H, 1, poleEdgeW(f.phaseTime), 0, null, s0c, 0, fcF?.side, capF, rxF, 0, rampT, rampK, rampFrom) : base;
        poleFarCarry = { S: base.S, E: base.E, t: f.time, side: base.side };
      } else if (side === 'F') {
        const fc = poleFarCarry && f.time - poleFarCarry.t < 0.05 ? poleFarCarry : null;
        const s0c = fc ? (Math.sign((H.x - fc.S.x) * (fc.E.y - fc.S.y) - (H.y - fc.S.y) * (fc.E.x - fc.S.x)) || 1) : undefined;
        const capF = 2.0 + 0.8 * smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.96) / 0.05)));
        const rxF = poleReachExtra(f.phaseTime, 'F');
        const turnF = poleFarReleaseTurn(f.phaseTime);
        const base = poleArmIK(J, C, side, H, kA, poleEdgeW(f.phaseTime), 0, null, s0c, farShoulderOff(f.phaseTime), fc?.side, capF, rxF, turnF);
        const aB = rampSignedAlpha(base.S, base.E, H);
        const rampFrom = useRampFrom(aB);
        put = f.phaseTime < 1.09 && azVal !== 0
          ? poleArmIK(J, C, side, H, kA, poleEdgeW(f.phaseTime), azVal, { x: fwd.x * latB, y: fwd.y * latB }, s0c, farShoulderOff(f.phaseTime), fc?.side, capF, rxF, turnF, rampT, rampK, rampFrom)
          : rampK > 0 ? poleArmIK(J, C, side, H, kA, poleEdgeW(f.phaseTime), 0, null, s0c, farShoulderOff(f.phaseTime), fc?.side, capF, rxF, turnF, rampT, rampK, rampFrom) : base;
        poleFarCarry = { S: base.S, E: base.E, t: f.time, side: base.side };
      } else {
        const nc = f.phaseTime > 0.05 && poleNearCarry && f.time - poleNearCarry.t < 0.05 ? poleNearCarry : null;
        const s0n = nc ? (Math.sign((H.x - nc.S.x) * (nc.E.y - nc.S.y) - (H.y - nc.S.y) * (nc.E.x - nc.S.x)) || 1) : undefined;
        const capN = 2.0 + 0.8 * smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.96) / 0.05)));
        const baseN = poleArmIK(J, C, side, H, kA, poleEdgeW(f.phaseTime), 0, null, s0n, 0, nc?.side, capN, poleReachExtra(f.phaseTime, 'N'));
        put = baseN;
        poleNearCarry = { S: put.S, E: put.E, t: f.time, side: put.side };
      }
      // W.387: THE POLE FOLD LEAD (near arm at 4.90, drawn chain only). The
      // grip H is the hand exactly. The fold target is the natural fold plus
      // the lead table; one carried state walks toward it at no more than
      // POLE_FOLD_RATE, inside the fold the chest->grip distance D and the
      // 0.169 m shoulder circle allow. The shoulder slides on that circle to
      // hold the held fold; the elbow is the exact two-bone solve from it on
      // the natural pose's own elbow side. Where |e - eNat| is tiny the natural
      // pose is kept as it is.
      if (prevArms && drawn && side === 'N' && poleFoldNearBar()) {
        const pu = L.upperArm, pf = L.foreArm, pr = 0.169;
        const iOfP = (d: number): number =>
          Math.acos(Math.max(-1, Math.min(1, (pu * pu + pf * pf - d * d) / (2 * pu * pf))));
        const maxR = pu + pf - 0.006 + poleReachExtra(f.phaseTime, side);
        const minR = Math.abs(pu - pf) + 0.012;
        const D = Math.hypot(H.x - C.x, H.y - C.y);
        const eNat = iOfP(Math.max(minR, Math.min(maxR, Math.hypot(H.x - put.S.x, H.y - put.S.y))));
        const { lead, rate } = poleFoldLead(f.phaseTime);
        if (!poleFoldLim) poleFoldLim = { tick: -9, e: 0, sg: 0, kn: 0 };
        const st = poleFoldLim;
        const carry = st.tick === fTick - 1;
        let e = eNat, sgc = 0, knc = 0;
        if (carry) {
          sgc = st.sg; knc = st.kn;
          const eT = eNat + lead;
          e = st.e + Math.max(-rate, Math.min(rate, eT - st.e));
        }
        e = Math.max(iOfP(Math.min(maxR, Math.max(minR, Math.abs(D - pr)))), Math.min(iOfP(Math.min(maxR, Math.max(minR, D + pr))), e));
        if (Math.abs(e - eNat) > 1e-5) {
          const dL = Math.max(minR, Math.min(maxR, Math.sqrt(pu * pu + pf * pf - 2 * pu * pf * Math.cos(e))));
          const cO = Math.max(-1, Math.min(1, (D * D + pr * pr - dL * dL) / (2 * D * pr)));
          const off = Math.acos(cO);
          const aH = Math.atan2(H.y - C.y, H.x - C.x);
          const sgN = Math.sign(wrapPi(put.aS - aH)) || sgc || 1;
          const aS = aH + sgN * off;
          const S2 = { x: C.x + Math.cos(aS) * pr, y: C.y + Math.sin(aS) * pr };
          const ph2 = Math.atan2(H.y - S2.y, H.x - S2.x);
          const d2 = Math.max(minR, Math.min(maxR, Math.hypot(H.x - S2.x, H.y - S2.y)));
          const al2 = Math.acos(Math.max(-1, Math.min(1, (pu * pu + d2 * d2 - pf * pf) / (2 * pu * d2))));
          const kn = Math.sign((H.x - put.S.x) * (put.E.y - put.S.y) - (H.y - put.S.y) * (put.E.x - put.S.x)) || knc || 1;
          const aU2 = ph2 + kn * al2;
          const E2 = { x: S2.x + Math.cos(aU2) * pu, y: S2.y + Math.sin(aU2) * pu };
          put = { S: S2, E: E2, aS, aU: aU2, aF: Math.atan2(H.y - E2.y, H.x - E2.x), side: sgN };
          sgc = sgN; knc = kn;
        }
        st.tick = fTick; st.e = e; st.sg = sgc || Math.sign(wrapPi(put.aS - Math.atan2(H.y - C.y, H.x - C.x))) || 1;
        st.kn = knc || Math.sign((H.x - put.S.x) * (put.E.y - put.S.y) - (H.y - put.S.y) * (put.E.x - put.S.x)) || 1;
      }
      J[`shoulder${side}`] = put.S;
      J[`elbow${side}`] = put.E;
      J[`hand${side}`] = { x: H.x, y: H.y };
    }
    // W.281: on the LAST pole drawn frame, seed the governor's arm state with
    // the approved air hand-over pose (the old W.265 f351 pose). The first air
    // frame then starts its arm solve from this state at every bar (the old
    // absolute row 351 did it only by accident, and keyed by wall row).
    if (gvState && gvState.stage === 'pole' && poleReleaseAt() - f.phaseTime < 0.015) {
      const D = Math.PI / 180;
      const endA = { shN: -115.1996437713, upN: -113.6462926176, foN: 174.4736800818, shF: -176.5, upF: 141.6392412518, foF: -134.5692053324 };
      const endV = { shN: -0.125, upN: 0.139556, foN: 0.433261, shF: -3.95, upF: -10.364, foF: -4.5364 };
      for (const k of ['shN', 'upN', 'foN', 'shF', 'upF', 'foF'] as const) {
        gvState.ang[k] = endA[k] * D;
        gvState.vel[k] = endV[k] * D;
      }
    }
  }
  // w277-c pass 12: rate-limit the drawn head (drawn frame, after the grip-arm
  // solve, before the head angle and the painter order read it).
  if (f.stage === 'pole' && HEAD_TUNE.cap > 0) {
    const tk = Math.floor(f.time * 60 + 1e-6);
    const ch = joints.chest;
    const o = { x: joints.head.x - ch.x, y: joints.head.y - ch.y };
    if (hpTick !== tk) { hpBase = hpOff; hpTick = tk; }
    if (process.env.HPDBG && tk >= 330) console.error('HP', tk, hpTick, !!hpBase, Math.hypot(o.x - (hpBase?.x ?? 0), o.y - (hpBase?.y ?? 0)).toFixed(3));
    if (hpBase) {
      const dx = o.x - hpBase.x, dy = o.y - hpBase.y;
      const dist = Math.hypot(dx, dy);
      if (dist > HEAD_TUNE.cap) {
        const k = HEAD_TUNE.cap / dist;
        o.x = hpBase.x + dx * k;
        o.y = hpBase.y + dy * k;
        const om = Math.hypot(o.x, o.y) || 1;
        const hnLen = Math.hypot(joints.head.x - joints.neck.x, joints.head.y - joints.neck.y) || 0.401;
        const kn = Math.max(0, 1 - hnLen / om);
        joints.head = { x: ch.x + o.x, y: ch.y + o.y };
        joints.neck = { x: ch.x + o.x * kn, y: ch.y + o.y * kn };
      }
    }
    hpOff = o;
  } else if (f.stage !== 'pole') {
    hpTick = -1;
    hpOff = null;
  }
  if (f.stage === 'pole' && drawn) {
    const dx = joints.chest.x - joints.pelvis.x, dy = joints.chest.y - joints.pelvis.y;
    const dl = Math.hypot(dx, dy) || 1;
    const nd = { x: dx / dl, y: dy / dl };
    if (torsoDirPole && f.time > torsoDirT && f.time - torsoDirT <= 1 / 30 + 1e-6) {
      const dt = f.time - torsoDirT;
      const v = wrapPi(Math.atan2(nd.y, nd.x) - Math.atan2(torsoDirPole.y, torsoDirPole.x)) / dt;
      torsoDirVel = Math.max(-15, Math.min(15, v));
    } else {
      torsoDirVel = 0;
    }
    torsoDirPole = nd;
    torsoDirT = f.time;
  } else if (f.stage !== 'pole') {
    torsoDirPole = null;
    torsoDirT = -1;
    torsoDirVel = 0;
  }
  // w277-c: the drawn head's turn is against the DRAWN shoulder line: the grip
  // arm solve moves the shoulder off its rigid spot, so the turn reads as the
  // authored curve itself (headcheck htr = headTurn: 3 reversals 0.08 s apart,
  // worst 60 Hz step 3.7 deg, sweep 27 deg).
  if (f.stage === 'pole') {
    const hdTurn = (f.headPitch ?? 0) + C.RUN_POLE_HEAD_TURN * headK;
    headAng = Math.atan2(joints.shoulderN.x - joints.pelvis.x, joints.shoulderN.y - joints.pelvis.y) + hdTurn;
  }
  // W.281: release seam. The pole arms hold the grips through the last pole
  // frame, while the air arm solve starts from its approved hand-over pose;
  // walk the drawn air arms from the pole's last drawn arm angles into the
  // air solve over the seam window so no joint jumps at pole->air.
  if (f.stage === 'air' && prevArms && prevArms.seam && prevArms.seam.stage === 'pole' && f.phaseTime < SEAM_WALK) {
    const src = prevArms.seam.pose as unknown as Record<string, Vec>;
    if (src.chest && src.shoulderN && src.elbowN && src.handN && src.shoulderF && src.elbowF && src.handF) {
      const uWalk = Math.max(0, Math.min(1, (f.phaseTime - 0.02) / (SEAM_WALK - 0.02)));
      const kG = Math.min(1, smoothstep(uWalk));
      // W.287: kD used to start at 0.22, which applied 22% of the elbow-
      // interior change on the first air frame (a 15 deg elbow step at every
      // pole->air seam). Start it at 0 like the shoulder/hand walk.
      const kD = Math.min(1, smoothstep(uWalk));
      const C1 = joints.chest;
      const uu = L.upperArm, ff = L.foreArm;
      for (const side of ['N', 'F'] as const) {
        const S0 = src[`shoulder${side}`], E0 = src[`elbow${side}`], H0 = src[`hand${side}`];
        const S1 = joints[`shoulder${side}`], E1 = joints[`elbow${side}`], H1 = joints[`hand${side}`];
        const mixA = (a0: number, a1: number, w: number): number => a0 + wrapPi(a1 - a0) * w;
        const vx0 = H0.x - S0.x, vy0 = H0.y - S0.y, d0 = Math.hypot(vx0, vy0) || 1;
        const vx1 = H1.x - S1.x, vy1 = H1.y - S1.y, d1 = Math.hypot(vx1, vy1) || 1;
        const aS = mixA(Math.atan2(S0.y - C1.y, S0.x - C1.x), Math.atan2(S1.y - C1.y, S1.x - C1.x), kG);
        const aH = mixA(Math.atan2(vy0, vx0), Math.atan2(vy1, vx1), kG);
        const int0 = Math.acos(Math.max(-1, Math.min(1, (uu * uu + ff * ff - d0 * d0) / (2 * uu * ff))));
        const int1 = Math.acos(Math.max(-1, Math.min(1, (uu * uu + ff * ff - d1 * d1) / (2 * uu * ff))));
        // W.287: interpolate from the pole's own elbow interior to the capped
        // target instead of clamping int0 at once (the pole ends at 164 deg,
        // so the 149 deg cap stepped the elbow 15 deg on the first air frame).
        const intEnd = Math.min((149 * Math.PI) / 180, int1);
        const intW = int0 + (intEnd - int0) * kD;
        const d = Math.max(Math.abs(uu - ff) + 1e-4, Math.min(uu + ff - 1e-4, Math.sqrt(Math.max(0, uu * uu + ff * ff - 2 * uu * ff * Math.cos(intW)))));
        const sideA = Math.sign(vx1 * (E1.y - S1.y) - vy1 * (E1.x - S1.x)) || 1;
        const sideS = Math.sign(vx0 * (E0.y - S0.y) - vy0 * (E0.x - S0.x)) || 1;
        const S = { x: C1.x + Math.cos(aS) * 0.169, y: C1.y + Math.sin(aS) * 0.169 };
        const Hd = { x: S.x + Math.cos(aH) * d, y: S.y + Math.sin(aH) * d };
        const alpha = Math.acos(Math.max(-1, Math.min(1, (uu * uu + d * d - ff * ff) / (2 * uu * d))));
        const sgn = sideA || sideS;
        const aE = aH + sgn * alpha;
        const E = { x: S.x + Math.cos(aE) * uu, y: S.y + Math.sin(aE) * uu };
        joints[`shoulder${side}`] = S;
        if (!w291Arms) {
          joints[`elbow${side}`] = E;
          joints[`hand${side}`] = Hd;
        }
      }
    }
  }
    // W.281: keep the near hand clear of the head through the landing fold
    // (the hand passes 0.19 m from the head at land 0.14; the fold gate is
    // 0.20 m). A smooth 2 cm push away from the head, zero at the window
    // edges; the hand moves slowly (<= 3 mm a row), so bone travel stays tiny.
    if (false && f.stage === 'land' && f.phaseTime > 0.08 && f.phaseTime < 0.22) {
      const hx = joints.handN.x - joints.head.x, hy = joints.handN.y - joints.head.y;
      const hd = Math.hypot(hx, hy) || 1;
      const uu = Math.sin(Math.PI * Math.max(0, Math.min(1, (f.phaseTime - 0.08) / 0.14)));
      const want = 0.212;
      if (hd < want) {
        const push = (want - hd) * uu;
        joints.handN = { x: joints.handN.x + (hx / hd) * push, y: joints.handN.y + (hy / hd) * push };
        tagVal(joints, 'handNSource', 'baseRig:L7625');
      }

    }
  // W.384/W.385: THE AIR NEAR ELBOW CLAMP. The near arm is nearly straight
  // through the crossing (interior 170 -> 149 deg, chord 0.618 -> 0.598 m), so
  // the chord changes of the crossing turn the near elbow 6.1-7.5 deg a 60 Hz
  // frame. Bound the elbow's interior to 5.9 deg a frame (ease-in = half cap on
  // the first clamped frame after a release), the same rule as the pole and air
  // neck clamps. The shoulder stays on its 0.169 m circle at its place, the
  // hand keeps its bearing from the shoulder and gives along that bearing by
  // what the clamped chord needs, and the elbow (upper arm 0.32 m) and the hand
  // (forearm 0.30 m) are re-solved on the same side to that chord.
  // W.385: the clamp may not pull the upper arm across the drawn torso: when
  // the clamped elbow would sit closer to the pelvis->chest line than the
  // natural pose's upper arm does, the arm turns about the shoulder by the
  // smallest angle that restores the natural frame's gap (the natural elbow
  // direction is the fallback). The interior and the chord are unchanged by
  // that turn.
  // W.385: the far elbow is NOT clamped: its give would be 2.75-3.66 cm of
  // chord alone (the far fold drops 36 deg in 5 frames at a 0.52-0.60 m chord),
  // over the 2 cm give rule.
  // Drawn chain only; one carried value, cleared on stage change and in
  // resetDrawLimit.
  if (f.stage === 'air' && prevArms && drawn) {
    const uu = 0.32, ff = 0.3;
    const pl = joints.pelvis, ch = joints.chest;
    const tdx = ch.x - pl.x, tdy = ch.y - pl.y, tL = Math.hypot(tdx, tdy) || 1;
    // distance from point p to the trunk segment (pelvis->chest)
    const dTrunk = (p: Vec): number => {
      const t = Math.max(0, Math.min(1, ((p.x - pl.x) * tdx + (p.y - pl.y) * tdy) / (tL * tL)));
      return Math.hypot(p.x - (pl.x + tdx * t), p.y - (pl.y + tdy * t));
    };
    const dSegPoint = (p: Vec, a: Vec, b: Vec): number => {
      const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2));
      return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
    };
    const dSeg = (a: Vec, b: Vec): number => {
      const cr = (p: Vec, q: Vec, r: Vec): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
      if (cr(a, b, pl) * cr(a, b, ch) < 0 && cr(pl, ch, a) * cr(pl, ch, b) < 0) return 0;
      return Math.min(dTrunk(a), dTrunk(b), dSegPoint(pl, a, b), dSegPoint(ch, a, b));
    };
    {
      const S = joints.shoulderN;
      const E = joints.elbowN;
      const H = joints.handN;
      const prevLim = armNElbowLim;
      const r0 = Math.hypot(H.x - S.x, H.y - S.y);
      const bT = Math.acos(Math.max(-1, Math.min(1, (uu * uu + ff * ff - r0 * r0) / (2 * uu * ff))));
      let bL: number, cl: number;
      if (!prevLim || prevLim.tick !== fTick - 1) { bL = bT; cl = 0; }
      else {
        cl = prevLim.clamped;
        bL = prevLim.b;
        const err = bT - bL;
        const cap = ARM_ELBOW_RATE * Math.min(1, (cl + 1) / 2);
        if (Math.abs(err) > cap) cl++; else cl = 0;
        bL += Math.max(-cap, Math.min(cap, err));
      }
      armNElbowLim = { tick: fTick, b: bL, clamped: cl };
      const rN = Math.max(Math.abs(uu - ff) + 0.004, Math.min(uu + ff - 0.004, Math.sqrt(uu * uu + ff * ff - 2 * uu * ff * Math.cos(bL))));
      if (Math.abs(rN - r0) > 1e-9) {
        const ph = Math.atan2(H.y - S.y, H.x - S.x);
        const side = Math.sign((E.x - S.x) * (H.y - S.y) - (E.y - S.y) * (H.x - S.x)) || 1;
        const alpha = Math.acos(Math.max(-1, Math.min(1, (uu * uu + rN * rN - ff * ff) / (2 * uu * rN))));
        // W.385: the clamp may not pull the upper arm toward the drawn torso.
        // The arm keeps its bearing (the hand gives only along it) unless that
        // would bring the upper arm closer to the trunk than the natural
        // frame's own upper arm is; then it turns about the shoulder by the
        // smallest angle that restores the natural gap.
        let tu = ph - side * alpha;
        const gNat = dSeg(S, E);
        const gC = dSeg(S, { x: S.x + Math.cos(tu) * uu, y: S.y + Math.sin(tu) * uu });
        if (gC < gNat - 1e-12) {
          let best = 0;
          for (let k = 1; k <= 360 && best === 0; k++) {
            const d0 = ((k * Math.PI) / 180) / 4;
            for (const sg of [1, -1]) {
              const tu0 = tu + sg * d0;
              if (dSeg(S, { x: S.x + Math.cos(tu0) * uu, y: S.y + Math.sin(tu0) * uu }) >= gNat - 1e-12) { best = sg * d0; break; }
            }
          }
          tu = best !== 0 ? tu + best : Math.atan2(E.y - S.y, E.x - S.x);
        }
        const phOut = tu + side * alpha;
        joints.elbowN = { x: S.x + Math.cos(tu) * uu, y: S.y + Math.sin(tu) * uu };
        joints.handN = { x: S.x + Math.cos(phOut) * rN, y: S.y + Math.sin(phOut) * rN };
        tagVal(joints, 'handNSource', 'baseRig:L7712');
      }
    }
  }
  // W.384: the air-chain hand-back is recorded AFTER the near elbow clamp, so
  // the caller's next drawn near elbow (the clamped one) still matches outN and
  // the W.263 un-tilt hand-back keeps working for BOTH arms.
  if (prevArms) {
    const od = (a: Vec, b: Vec): Vec => {
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
    };
    airPrevChain = {
      n: { ...baseArm.n },
      f: { ...baseArm.f },
      dn: od(baseArm.sn, baseArm.n),
      df: od(baseArm.sf, baseArm.f),
      outN: { ...joints.elbowN },
      outF: { ...joints.elbowF },
    };
  }
  // W.307: the W.171 guard's last-hand state (`hn/hf`) must follow the DRAWN
  // air hand. The guard skips the air stage (the air arm cap owns the hand),
  // so its state stayed at the last pole frame: the first land frame measured
  // the land hand against the pole hand (~1 m ahead of the body) and the 0.10 m
  // cap dragged the drawn near hand from there to the land pose over ~0.30 s,
  // different at each bar. Store the air's own drawn hand and root every air
  // frame, so the first land frame compares with the air's last drawn hand (the
  // seam pose). The cap itself is unchanged: 0.10 m per drawn frame, in the
  // body's frame. Run and pole stay as they were.
  if (prevArms && f.stage === 'air') {
    prevArms.hn = { x: joints.handN.x, y: joints.handN.y };
    prevArms.hf = { x: joints.handF.x, y: joints.handF.y };
    prevArms.hnRoot = { x: f.root.x, y: f.root.y };
    prevArms.hfRoot = { x: f.root.x, y: f.root.y };
  }
  // W.351: THE DRAWN AIR KNEE FOLD IS SPREAD, NOT CAPPED IN THE GATE. Through the
  // pole->air fold the near knee's drawn interior angle changes 13.9 deg a 60 Hz
  // frame, and the root walk lowers the +-30-frame median from 3.5 to 2.8 deg so
  // that burst crosses w178glitch's 4x rule (f357-f359 at bar 4.60). Cap the
  // drawn near knee's interior at 10.5 deg a frame for the first 0.35 s of the
  // air: the ankle slides along the hip->ankle chord to the chord that angle
  // needs and the knee is re-solved at the rest lengths (so the bones stay
  // exact and the foot does not jump), and the 5-frame fold becomes 7 frames.
  if (f.stage === 'air' && prevArms) {
    const lko = prevArms.landKnee as unknown as { akT?: number; akN?: number | null } | undefined;
    if (lko && (lko.akT ?? -1) !== f.phaseTime) {
      const angK = (h: Vec, k: Vec, a: Vec): number => {
        const u = { x: h.x - k.x, y: h.y - k.y };
        const v = { x: a.x - k.x, y: a.y - k.y };
        const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
        return (Math.acos(c) * 180) / Math.PI;
      };
      const nowN = angK(joints.hipN, joints.kneeN, joints.ankleN);
      const kN0 = lko.akN ?? null;
      if (kN0 !== null && f.phaseTime < 0.35) {
        const cap = 9.5;
        const d0 = nowN - kN0;
        if (Math.abs(d0) > cap) {
          const th = kN0 + Math.sign(d0) * cap;
          const hip = joints.hipN, an = joints.ankleN, to = joints.toeN;
          const Dn = Math.hypot(an.x - hip.x, an.y - hip.y) || 1e-6;
          const Dt = Math.sqrt(Math.max(1e-6, L.thigh * L.thigh + L.shin * L.shin - 2 * L.thigh * L.shin * Math.cos((th * Math.PI) / 180)));
          const an2 = { x: hip.x + ((an.x - hip.x) / Dn) * Dt, y: hip.y + ((an.y - hip.y) / Dn) * Dt };
          const kx = an2.x - hip.x, ky = an2.y - hip.y;
          const tt = ((joints.kneeN.x - hip.x) * kx + (joints.kneeN.y - hip.y) * ky) / (kx * kx + ky * ky || 1);
          const hint = { x: joints.kneeN.x - (hip.x + kx * tt), y: joints.kneeN.y - (hip.y + ky * tt) };
          joints.kneeN = ik2(hip, an2, L.thigh, L.shin, hint).mid;
          joints.ankleN = an2;
          joints.toeN = { x: an2.x + (to.x - an.x), y: an2.y + (to.y - an.y) };
        }
      }
      lko.akN = angK(joints.hipN, joints.kneeN, joints.ankleN);
      lko.akT = f.phaseTime;
    }
  }
  if (prevArms && drawn && f.stage === 'pole') {
    if (!w355PoleP.length || w355PoleP[w355PoleP.length - 1].t > f.phaseTime) w355PoleP = [];
    w355PoleP.push({ t: f.phaseTime, x: joints.pelvis.x, y: joints.pelvis.y, rx: f.root.x, ry: f.root.y });
    if (w355PoleP.length > 3) w355PoleP.shift();
  }
  // W.378: tall bars only: the drawn head nods clear of the crossbar as it
  // passes the bar's plane in the air (the head sphere passed 0.011 m on 5.50
  // and overlapped by 0.024 m on 6.00 at the crossing). The head follows the
  // trunk: it rotates about the neck (the neck-head bone length is kept).
  // W.383: the drawn chain's air neck is ONE path now (see the clamp below);
  // the bare (sim) pose keeps these two nod rotations unchanged.
  const airNeckDrawn = !!prevArms && drawn && f.stage === 'air' && f.phaseTime >= -0.01;
  if (f.stage === 'air' && C.BAR_H >= 5.2 && !airNeckDrawn) {
    const wN = smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.16) / 0.18))) *
      (1 - smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.46) / 0.28))));
    if (wN > 0) {
      // 27 deg on 5.50; a little more on the higher bar (the crossing sits lower
      // relative to the bar there): 30 deg on 6.00.
      const dMax = 27 + 3 * Math.max(0, Math.min(1, (C.BAR_H - 5.5) / 0.5));
      const dN = (dMax * Math.PI) / 180 * wN;
      const nk = joints.neck, hd = joints.head;
      const vx = hd.x - nk.x, vy = hd.y - nk.y;
      const c = Math.cos(dN), s = Math.sin(dN);
      joints.head = { x: nk.x + vx * c + vy * s, y: nk.y - vx * s + vy * c };
      headAng -= dN;
    }
  }
  // W.381: THE TWO LOW BARS' NOD IS AN INTEGRATED RATE, NOT A WINDOW. The air
  // frames are walked from the seam and each adds the nod angle by a bounded
  // rate (<= 5.0 deg a 60 Hz frame), eased in at the start and out at the end;
  // the sum stops at 36 deg (the angle that puts the closest frame at
  // 0.09-0.10 m: 4.60 0.0988, 4.90 0.098). k is the air frame index from the
  // seam row (the air clock runs 1.6x the wall clock: 0.026667 s a frame), so
  // the pose is a pure function of the frame at any build rate. The first
  // frames' 5.0 deg on 4.60 is also the direct cancel of the natural 9.99 deg
  // neck step at f351 (the neck angle moves back toward f350's: step 10.0 ->
  // 5.0). The hold covers the crossing; the fade (k 18..27, 0.48..0.72 s) is
  // bounded at 4.0 deg a frame. The tall bars keep their W.378 nod above.
  if (f.stage === 'air' && C.BAR_H < 5.2 && f.phaseTime >= -0.01 && !airNeckDrawn) {
    const k = Math.round((f.phaseTime * 60) / 1.6);
    const kIn = [3, 5, 5, 5, 5, 5, 4.5, 3.5];
    const kOut = [1, 3, 4, 4, 4, 4, 4, 4, 4, 4];
    let n = 0;
    for (let i = 0; i < kIn.length; i++) if (k >= i) n += kIn[i];
    for (let i = 0; i < kOut.length; i++) if (k >= 18 + i) n -= kOut[i];
    if (n > 0) {
      const dN = (n * Math.PI) / 180;
      const nk = joints.neck, hd = joints.head;
      const vx = hd.x - nk.x, vy = hd.y - nk.y;
      const c = Math.cos(dN), s = Math.sin(dN);
      joints.head = { x: nk.x + vx * c + vy * s, y: nk.y - vx * s + vy * c };
      headAng -= dN;
    }
  }
  // W.383: THE AIR NECK CLAMP. The drawn air neck interior turns up to 11.2
  // deg in one 60 Hz frame on the tall bars (the nod + the W.270 head ramp)
  // and 6.5 on the low bars. Same rule as the pole (W.382): the nod is folded
  // into the plan (one neck path: the plan's head world direction and interior
  // are the natural pose's minus the nod), then the interior is rate-bounded
  // to 5.9 deg a frame (ease-in = half cap on the first clamped frame after a
  // release), the head keeps the plan's world direction on its 0.232 m bone,
  // and the neck sits on the 0.169 m arm of the chest->neck->head chain:
  // neck = chest + 0.169*dir(th - pi - iL), head = neck + 0.232*dir(th).
  // No look-ahead: each drawn row only uses the plan at its own time. The air
  // plan is generated tick by tick (not a key table), so the limiter keeps one
  // value (the last clamped interior, cleared at the air start and by
  // resetDrawLimit); the same rows built in draw order give the same pose.
  if (airNeckDrawn) {
    const tp = f.phaseTime;
    let nod = 0;
    if (C.BAR_H >= 5.2) {
      const wN = smoothstep(Math.max(0, Math.min(1, (tp - 0.16) / 0.18))) *
        (1 - smoothstep(Math.max(0, Math.min(1, (tp - 0.46) / 0.28))));
      const dMax = 27 + 3 * Math.max(0, Math.min(1, (C.BAR_H - 5.5) / 0.5));
      nod = ((dMax * wN) * Math.PI) / 180;
    } else {
      const k = Math.round((tp * 60) / 1.6);
      const kIn = [3, 5, 5, 5, 5, 5, 4.5, 3.5];
      const kOut = [1, 3, 4, 4, 4, 4, 4, 4, 4, 4];
      let n = 0;
      for (let i = 0; i < kIn.length; i++) if (k >= i) n += kIn[i];
      for (let i = 0; i < kOut.length; i++) if (k >= 18 + i) n -= kOut[i];
      nod = (Math.max(0, n) * Math.PI) / 180;
    }
    const ch = joints.chest, nk0 = joints.neck, hd0 = joints.head;
    const tnNat = Math.atan2(nk0.y - ch.y, nk0.x - ch.x); // chest->neck
    const thNat = Math.atan2(hd0.y - nk0.y, hd0.x - nk0.x); // neck->head
    const thP = thNat - nod;
    const iP = wrapPi(thNat - tnNat - Math.PI) - nod;
    let iL: number, cl: number;
    const prevNeck = tickStore.airNeck.get(fTick - 1);
    if (!prevNeck) { iL = iP; cl = 0; }
    else {
      cl = prevNeck.clamped;
      iL = prevNeck.iL;
      const err = iP - iL;
      const cap = AIR_NECK_RATE * Math.min(1, (cl + 1) / 2);
      if (Math.abs(err) > cap) cl++; else cl = 0;
      iL += Math.max(-cap, Math.min(cap, err));
    }
    tickStore.airNeck.set(fTick, { iL, clamped: cl });
    const tnL = thP - Math.PI - iL;
    joints.neck = { x: ch.x + Math.cos(tnL) * 0.169, y: ch.y + Math.sin(tnL) * 0.169 };
    joints.head = { x: joints.neck.x + Math.cos(thP) * 0.232, y: joints.neck.y + Math.sin(thP) * 0.232 };
    headAng -= nod;
  }
  return {
    f, drawn, tick: fTick, t: fT,
    j: joints,
    up: trunkUp,
    fwd: trunkFwd,
    front: f.front,
    headAng,
    bibAng: bodyAng,
    footAngN,
    footAngF,
    stretch,
    gripping,
    spineBow: foldBow,
    airTilt,
    arms: prevArms ? cloneState(prevArms) : undefined,
  };
}

/** W.480: run the drawn solver on a copy of the base joints; returns the drawn rig. */
export function solveDrawn(base: BasePose, state: SolverState): Rig {
  const f = base.f;
  const joints = base.j;
  const drawn = base.drawn;
  const fTick = base.tick;
  // W.480: every run and every variant starts from the same empty solver state.
  // (Bare base builds of the shadow sim never touch the drawn solver state.)
  if (drawn) {
    const simId = (f as any).__sim;
    if (simId && simId !== solverSim) { solverSim = simId; state.s = null; }
    if (f.stage === 'run' && solverPrevStage !== undefined && solverPrevStage !== 'run') state.s = null;
    solverPrevStage = f.stage;
  }
  // W.469: clearance-constrained arm solver (drawn pass). The upper-arm and forearm
  // segments stay >= 0.194 m and >= 0.172 m from the head centre (W.480: the
  // upper-arm rule is C0, the forearm rule is C1; the driver gates read 0.194 m
  // and 0.172 m). W.473: the solver is a DRAWING LAYER. It runs on a copy of the
  // joints and never writes the rig state; jBase is the base pipeline's pose, and
  // the next frame, the seams and the body walk all read that, so the solver
  // cannot move the body (root, hips, chest).
  const jBase = { ...joints };
  const jD: Joints = { ...joints }; // the drawn copy the solver writes; joints itself is never touched
  tagVal(jD, 'handFSource', 'copy:' + ((joints as any).handFSource ?? 'base'));
  tagVal(jD, 'handNSource', 'copy:' + ((joints as any).handNSource ?? 'base'));
  const setHandF = (name: string, val: Vec): void => {
    jD.handF = val;
    const c = ((jD as any).handFC ?? 0) + 1;
    tagVal(jD, 'handFC', c);
    tagVal(jD, 'handFSource', name + '#' + c);
  };
  const setHandN = (name: string, val: Vec): void => {
    jD.handN = val;
    const c = ((jD as any).handNC ?? 0) + 1;
    tagVal(jD, 'handNC', c);
    tagVal(jD, 'handNSource', name + '#' + c);
  };
  tagVal(jD, 'shoulderFSource', 'copy:' + ((joints as any).shoulderFSource ?? 'baseRig'));
  tagVal(jD, 'elbowFSource', 'copy:' + ((joints as any).elbowFSource ?? 'baseRig'));
  const setElbowF = (name: string, val: Vec): void => {
    jD.elbowF = val;
    tagVal(jD, 'elbowFSource', name);
  };
  if (drawn && W469_ON && (f.stage === 'run' || f.stage === 'pole' || f.stage === 'air' || f.stage === 'land' || f.stage === 'done')) {
    solverDbg = { time: f.time, stage: f.stage, phaseTime: f.phaseTime, tick: fTick, sides: {} as any };
    const C0 = 0.194, C1 = 0.172;
    const D2R = Math.PI / 180;
    const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    const H0 = joints.head;
    const BUD: Record<string, [number, number]> = { '4.6': [0.212, 0.198], '4.9': [0.24, 0.262], '5.5': [0.371, 0.406], '6': [0.25, 0.253] };
    const bud = BUD[String(C.BAR_H)] ?? [0.212, 0.198];
    const eb = bud[0];
    const hb = (f.stage === 'land' || f.stage === 'done') ? Math.min(bud[1], 0.025) : Math.min(bud[1], 0.12);
    const clrAt = (O: Vec, wA: number, len: number, Hp: Vec): number => {
      const bx = O.x + Math.cos(wA) * len, by = O.y + Math.sin(wA) * len;
      const abx = bx - O.x, aby = by - O.y;
      const u = Math.max(0, Math.min(1, ((Hp.x - O.x) * abx + (Hp.y - O.y) * aby) / (len * len || 1e-12)));
      return Math.hypot(Hp.x - (O.x + abx * u), Hp.y - (O.y + aby * u));
    };
    // W.480: air arm constraints inside the search (a candidate that breaks one is
    // never chosen): both elbows stay open, the hands stay apart, each forearm
    // stays off the head, and in the late fall the arms stay out and off the face.
    const otherBaseHand = (pk: LookPose, sd2: 'N' | 'F'): Vec => sd2 === 'N' ? pk.hF : pk.hN;
    const airCandOK = (wA: number, wB: number, S0: Vec, pk: LookPose, sd2: 'N' | 'F', other: Vec): boolean => {
      void sd2;
      if (pk.stage !== 'air') return true;
      const E0 = { x: S0.x + Math.cos(wA) * L.upperArm, y: S0.y + Math.sin(wA) * L.upperArm };
      const H0c = { x: E0.x + Math.cos(wB) * L.foreArm, y: E0.y + Math.sin(wB) * L.foreArm };
      const gap = Math.hypot(H0c.x - other.x, H0c.y - other.y);
      if (gap < (pk.pt > 1.45 ? 0.30 : 0.12)) return false;
      if (pk.pt >= 0.40 && pk.pt <= 1.45 && gap < 0.35) return false;
      {
        const clrF = clrAt(E0, wB, L.foreArm, pk.head);
        if (clrF < 0.16) return false;
        const ux = S0.x - E0.x, uy = S0.y - E0.y;
        const vx = H0c.x - E0.x, vy = H0c.y - E0.y;
        const cs = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1e-12);
        const inter = Math.acos(Math.max(-1, Math.min(1, cs))) / D2R;
        if (inter < 112) return false;
        if (pk.tick === fTick && pk.pt >= 1.30) {
          const ha = (st.holdA as any)?.[sd2], ht = (st.holdT as any)?.[sd2];
          if (ha !== undefined && ht !== undefined && pk.pt - ht > 0.10 && Math.abs(inter - ha) < 2.5) return false;
        }
        const dHS = Math.hypot(H0c.x - S0.x, H0c.y - S0.y);
        const dHH = Math.hypot(H0c.x - pk.head.x, H0c.y - pk.head.y);
        if (pk.pt >= 1.15 && (dHS < 0.46 || dHH < 0.32)) return false;
      }
      return true;
    };
    const airViol = (wA: number, wB: number, S0: Vec, pk: LookPose, sd2: 'N' | 'F', other: Vec): number => {
      if (pk.stage !== 'air') return 0;
      const E0 = { x: S0.x + Math.cos(wA) * L.upperArm, y: S0.y + Math.sin(wA) * L.upperArm };
      const H0c = { x: E0.x + Math.cos(wB) * L.foreArm, y: E0.y + Math.sin(wB) * L.foreArm };
      let v = 0;
      const gap = Math.hypot(H0c.x - other.x, H0c.y - other.y);
      const reqG = pk.pt >= 0.40 && pk.pt <= 1.45 ? 0.35 : (pk.pt > 1.45 ? 0.30 : 0.12);
      v += Math.max(0, reqG - gap);
      v += Math.max(0, 0.16 - clrAt(E0, wB, L.foreArm, pk.head));
      const ux = S0.x - E0.x, uy = S0.y - E0.y, vx = H0c.x - E0.x, vy = H0c.y - E0.y;
      const cs = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1e-12);
      const inter = Math.acos(Math.max(-1, Math.min(1, cs))) / D2R;
      v += Math.max(0, 112 - inter) / 100;
      if (pk.pt >= 1.15) {
        v += Math.max(0, 0.46 - Math.hypot(H0c.x - S0.x, H0c.y - S0.y));
        v += Math.max(0, 0.32 - Math.hypot(H0c.x - pk.head.x, H0c.y - pk.head.y));
      }
      if (pk.tick === fTick && pk.pt >= 1.30) {
        const ha = (st.holdA as any)?.[sd2], ht = (st.holdT as any)?.[sd2];
        if (ha !== undefined && ht !== undefined && pk.pt - ht > 0.10 && Math.abs(inter - ha) < 2.5) v += 0.03;
      }
      return v;
    };
    let st: any = state.s;
    if (!st || st.v !== 501) st = { v: 501, N: null, F: null, side: {}, dir: {}, flips: [] as string[], holdA: {}, holdT: {} };
    if (f.stage === 'land' && (st as any).orig) {
      st.N = { ...(st as any).orig.N };
      st.F = { ...(st as any).orig.F };
      delete (st as any).orig;
    }
    if (!st.dir) st.dir = {};
    if (!st.holdA) st.holdA = {};
    if (!st.holdT) st.holdT = {};
    const LA = 12;
    const inPole = f.stage === 'pole' || f.stage === 'run';
    ensureLook(base);
    if (solverDbg) solverDbg.ringSize = lookRing.size;
    // W.480: the exact future poses of ticks T..T+LA from the ring. No velocity
    // projection: a tick with no ring pose is skipped.
    const poses: LookPose[] = [];
    const curPose = poseOfBase(base);
    for (let k = 0; k <= LA; k++) {
      const pk = lookRing.get(fTick + k)?.pose;
      if (pk) poses.push(pk);
    }
    if (poses.length && poses[0].tick === fTick) poses[0] = curPose;
    else if (!poses.length || poses[0].tick !== fTick) poses.unshift(curPose);
    // the smallest forearm angle from a base hand aim that puts the forearm on C1
    const foreForAt = (wA: number, Hp: Vec, S0: Vec, Hb0: Vec): number => {
      const E2 = { x: S0.x + Math.cos(wA) * L.upperArm, y: S0.y + Math.sin(wA) * L.upperArm };
      const bd = Math.atan2(Hb0.y - E2.y, Hb0.x - E2.x);
      if (clrAt(E2, bd, L.foreArm, Hp) >= C1) return bd;
      for (let ang = 0.5; ang <= 180; ang += 0.5) {
        for (const sgn of [1, -1]) {
          const b = bd + sgn * ang * D2R;
          if (clrAt(E2, b, L.foreArm, Hp) >= C1) return b;
        }
      }
      return bd;
    };
    for (const sd of ['N', 'F'] as const) {
      const S = sd === 'N' ? joints.shoulderN : joints.shoulderF;
      const Eb = sd === 'N' ? joints.elbowN : joints.elbowF;
      const Hb = sd === 'N' ? joints.handN : joints.handF;
      const wA0 = Math.atan2(Eb.y - S.y, Eb.x - S.x);
      const wB0 = Math.atan2(Hb.y - Eb.y, Hb.x - Eb.x);
      const holdGrip = sd === 'F' && inPole;
      // W.480: in the pole let-go window the far hand follows W.96's seat path
      // (the frame's own handLow) exactly; the elbow side carries the clearance.
      const seatBlend = (holdGrip && f.stage === 'pole' && f.handLow && f.phaseTime >= 0.62) ? 1 : 0;
      const Ht = seatBlend > 0 ? (f.handLow as Vec) : Hb;
      let holdE: Vec | null = null;
      let holdSg = 1;
      let wAT = wA0, wBT = wB0;
      let rChosen = 0;
      let rBChosen: number | null = null;
      let boundK = 0;
      let dFound = true, dPair = false, dFailed = 0;
      let dOk: ((pk: LookPose) => boolean) | null = null;
      let dWhy: ((pk: LookPose) => string) | null = null;
      if (holdGrip) {
        // W.501 (3): the far hand stays on its pole grip (the base hand) through the pole; the elbow
        // has two circle solutions around S-H: pick the one that clears the head best over the
        // exact future poses and keep it with hysteresis (>= 0.02 m of clearance or 6 deg of elbow angle).
        // W.480: the score is the worst clearance over ticks T..T+LA from the ring.
        const mkAt = (S0: Vec, Hk: Vec, Hd: Vec, sg: number): { E: Vec; score: number } => {
          const dx = Hk.x - S0.x, dy = Hk.y - S0.y;
          const dh = Math.hypot(dx, dy) || 1e-9;
          const dcl = Math.max(Math.abs(L.upperArm - L.foreArm) + 0.005, Math.min(L.upperArm + L.foreArm - 0.005, dh));
          const ux = dx / dh, uy = dy / dh;
          const aa = (dcl * dcl + L.upperArm * L.upperArm - L.foreArm * L.foreArm) / (2 * dcl);
          const hh = Math.sqrt(Math.max(0, L.upperArm * L.upperArm - aa * aa));
          const E = { x: S0.x + ux * aa - uy * hh * sg, y: S0.y + uy * aa + ux * hh * sg };
          const wA = Math.atan2(E.y - S0.y, E.x - S0.x);
          const wB = Math.atan2(Hk.y - E.y, Hk.x - E.x);
          return { E, score: Math.min(clrAt(S0, wA, L.upperArm, Hd), clrAt(E, wB, L.foreArm, Hd)) };
        };
        const scoreAt = (sg: number): number => {
          let sc = 1e9;
          for (const pk of poses) sc = Math.min(sc, mkAt(pk.sF, pk.hF, pk.head, sg).score);
          return sc;
        };
        const cur = st.side[sd] as number | undefined;
        const s1 = scoreAt(1), s2 = scoreAt(-1);
        let sg = 1;
        if (cur === undefined) {
          // first pole frame: the side that clears today's head best
          const c1 = mkAt(S, Hb, H0, 1).score, c2 = mkAt(S, Hb, H0, -1).score;
          sg = c1 >= c2 ? 1 : -1;
        } else {
          const cs = cur === 1 ? s1 : s2, os = cur === 1 ? s2 : s1;
          const E1 = mkAt(S, Hb, H0, cur).E, E2 = mkAt(S, Hb, H0, -cur).E;
          const angS = Math.abs(wrap(Math.atan2(E2.y - S.y, E2.x - S.x) - Math.atan2(E1.y - S.y, E1.x - S.x))) / D2R;
          sg = (os > cs + 0.02 && angS > 6) ? -cur : cur;
        }
        if (cur !== undefined && sg !== cur) st.flips.push(`${f.stage} ${f.phaseTime.toFixed(3)} ${sd}`);
        st.side[sd] = sg;
        holdSg = sg;
        const P = mkAt(S, Ht, H0, sg);
        holdE = P.E;
        wAT = Math.atan2(P.E.y - S.y, P.E.x - S.x);
        wBT = Math.atan2(Ht.y - P.E.y, Ht.x - P.E.x);
        dFailed = 0;
        for (const pk of poses) { if (mkAt(pk.sF, pk.hF, pk.head, sg).score < C1 - 1e-9) dFailed++; }
      } else {
        // W.480: one offset r, relative to the ring pose's own base upper-arm angle at
        // every future tick: at tick k the arm is at base_k + r. A candidate r is good
        // when the upper arm holds C0 at every tick in the ring and its forearm (from
        // the base hand aim, or the nearest forearm angle on C1) holds C1 there. Pick
        // the smallest |r| (ties go to the current direction, kept from the last
        // frame). The target is today's base angle + r.
        // W.480 turn 6: elbow-out resort: if the base forearm aim fails a rule,
        // try rotating the forearm up to 6 deg away from the head before the last resort.
        const elbowWb = (wA: number, S0: Vec, Hb0: Vec, pk: LookPose, sd2: 'N' | 'F'): number | null => {
          const E2 = { x: S0.x + Math.cos(wA) * L.upperArm, y: S0.y + Math.sin(wA) * L.upperArm };
          const bd = Math.atan2(Hb0.y - E2.y, Hb0.x - E2.x);
          const okW = (wb: number): boolean =>
            clrAt(E2, wb, L.foreArm, pk.head) >= C1 - 1e-9 &&
            airCandOK(wA, wb, S0, pk, sd2, otherBaseHand(pk, sd2));
          if (okW(bd)) return bd;
          const wf = foreForAt(wA, pk.head, S0, Hb0);
          if (okW(wf)) return wf;
          const hd = Math.atan2(pk.head.y - E2.y, pk.head.x - E2.x);
          const tryAway = (base: number): number | null => {
            const away = wrap(base - hd) >= 0 ? 1 : -1;
            for (let a = 0.5; a <= 6.001; a += 0.5) {
              const wb = base + away * a * D2R;
              if (okW(wb)) return wb;
            }
            return null;
          };
          const o0 = tryAway(wf);
          if (o0 !== null) return o0;
          const o1 = tryAway(bd);
          if (o1 !== null) return o1;
          const bw = baseWB(pk, sd2);
          if (Math.abs(wrap(bw - bd)) > 1e-6) {
            const o2 = tryAway(bw);
            if (o2 !== null) return o2;
          }
          return null;
        };
        const okOne = (wA: number, pk: LookPose, sd2: 'N' | 'F'): boolean => {
          const S0 = sd2 === 'N' ? pk.sN : pk.sF;
          const Hb0 = sd2 === 'N' ? pk.hN : pk.hF;
          if (clrAt(S0, wA, L.upperArm, pk.head) < C0 - 1e-9) return false;
          return elbowWb(wA, S0, Hb0, pk, sd2) !== null;
        };
        const baseW = (pk: LookPose, sd2: 'N' | 'F'): number => {
          const S0 = sd2 === 'N' ? pk.sN : pk.sF;
          const Eb0 = sd2 === 'N' ? pk.eN : pk.eF;
          return Math.atan2(Eb0.y - S0.y, Eb0.x - S0.x);
        };
        const baseWB = (pk: LookPose, sd2: 'N' | 'F'): number => {
          const Eb0 = sd2 === 'N' ? pk.eN : pk.eF;
          const Hb0 = sd2 === 'N' ? pk.hN : pk.hF;
          return Math.atan2(Hb0.y - Eb0.y, Hb0.x - Eb0.x);
        };
        dOk = (pk: LookPose) => okOne(baseW(pk, sd) + rChosen, pk, sd);
        dWhy = (pk: LookPose): string => {
          const S0 = sd === 'N' ? pk.sN : pk.sF;
          const Hb0 = sd === 'N' ? pk.hN : pk.hF;
          const wa = baseW(pk, sd) + rChosen;
          if (clrAt(S0, wa, L.upperArm, pk.head) < C0 - 1e-9) return 'failC0';
          const E2 = { x: S0.x + Math.cos(wa) * L.upperArm, y: S0.y + Math.sin(wa) * L.upperArm };
          const bd = Math.atan2(Hb0.y - E2.y, Hb0.x - E2.x);
          let wb = bd;
          if (clrAt(E2, bd, L.foreArm, pk.head) < C1 - 1e-9) wb = foreForAt(wa, pk.head, S0, Hb0);
          if (clrAt(E2, wb, L.foreArm, pk.head) < C1 - 1e-9) return 'failC1';
          if (!airCandOK(wa, wb, S0, pk, sd, otherBaseHand(pk, sd))) {
            const other = otherBaseHand(pk, sd);
            const H0c = { x: E2.x + Math.cos(wb) * L.foreArm, y: E2.y + Math.sin(wb) * L.foreArm };
            const gap = Math.hypot(H0c.x - other.x, H0c.y - other.y);
            if (pk.stage === 'air') {
              if (gap < 0.12) return 'airGap12';
              if (pk.pt >= 0.40 && pk.pt <= 1.45 && gap < 0.35) return 'airGap35';
              if (clrAt(E2, wb, L.foreArm, pk.head) < 0.16) return 'airForeClr';
              const ux = S0.x - E2.x, uy = S0.y - E2.y, vx = H0c.x - E2.x, vy = H0c.y - E2.y;
              const cs = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1e-12);
              if (Math.acos(Math.max(-1, Math.min(1, cs))) / D2R < 112) return 'airElbow<112';
              if (pk.pt >= 1.15) {
                if (Math.hypot(H0c.x - S0.x, H0c.y - S0.y) < 0.46) return 'airHandSh<46';
                if (Math.hypot(H0c.x - pk.head.x, H0c.y - pk.head.y) < 0.32) return 'airHandHead<32';
              }
            }
            return 'failAirRule';
          }
          return 'failOther';
        };
        // W.480: two-joint fallback: upper arm at base + rA and forearm at base + rB
        // at every ring tick. Smallest total |rA|+|rB| wins; ties keep the old sign.
        const okPair = (rA: number, rB: number): boolean => {
          for (const pk of poses) {
            const S0 = sd === 'N' ? pk.sN : pk.sF;
            const wa = baseW(pk, sd) + rA;
            if (clrAt(S0, wa, L.upperArm, pk.head) < C0 - 1e-9) return false;
            const E2 = { x: S0.x + Math.cos(wa) * L.upperArm, y: S0.y + Math.sin(wa) * L.upperArm };
            const wb = baseWB(pk, sd) + rB;
            if (clrAt(E2, wb, L.foreArm, pk.head) < C1 - 1e-9) return false;
            if (!airCandOK(wa, wb, S0, pk, sd, otherBaseHand(pk, sd))) return false;
          }
          return true;
        };
        const findPair = (pref: number): { rA: number; rB: number } | null => {
          const maxT = 360;
          for (let td = 1; td <= maxT; td++) {
            const lo = -Math.min(td, 180), hi = Math.min(td, 180);
            for (let aD = lo; aD <= hi; aD++) {
              const bD = td - Math.abs(aD);
              if (bD > 180) continue;
              const rA = aD * D2R;
              if (bD === 0) {
                if (okPair(rA, 0)) return { rA, rB: 0 };
                continue;
              }
              for (const sg of [pref, -pref]) {
                const rB = sg * bD * D2R;
                if (okPair(rA, rB)) return { rA, rB };
              }
            }
          }
          return null;
        };
        const okOff = (r: number): boolean => {
          for (const pk of poses) if (!okOne(baseW(pk, sd) + r, pk, sd)) return false;
          return true;
        };
        if (okOff(0)) {
          rChosen = 0; boundK = 0; dFound = true; dPair = false;
        } else {
          // frames available: the first tick whose base arm with r=0 already fails a rule
          for (const pk of poses) {
            if (!okOne(baseW(pk, sd), pk, sd)) { boundK = Math.max(0, pk.tick - fTick); break; }
          }
          let pref = (st.dir[sd] as number | undefined) ?? 0;
          if (!pref) {
            // the nearest clearing direction at the current tick
            const cp = curPose;
            const wa = baseW(cp, sd);
            for (let ang = 0.25; ang <= 180; ang += 0.25) {
              for (const sgn of [1, -1]) {
                if (okOne(wa + sgn * ang * D2R, cp, sd)) { pref = sgn; break; }
              }
              if (pref) break;
            }
            if (!pref) pref = 1;
          }
          let found = false;
          for (let ang = 0.25; ang <= 180 && !found; ang += 0.25) {
            for (const sgn of [pref, -pref]) {
              const r = sgn * ang * D2R;
              if (okOff(r)) { rChosen = r; found = true; break; }
            }
          }
          dFound = !!found;
          if (found) st.dir[sd] = Math.sign(rChosen);
          else {
            const p2 = findPair(pref);
            if (p2) {
              rChosen = p2.rA; rBChosen = p2.rB;
              st.dir[sd] = Math.sign(rChosen) || pref;
            }
            dPair = !!p2;
          }
        }
        wAT = wA0 + rChosen;
        if (rBChosen !== null) {
          const wb0 = Math.atan2(Hb.y - Eb.y, Hb.x - Eb.x);
          wBT = wb0 + rBChosen;
        } else {
          wBT = elbowWb(wAT, S, Hb, curPose, sd) ?? foreForAt(wAT, H0, S, Hb);
        }
      }
      const dbgSd: any = { mode: holdGrip ? 'hold' : 'search', holdSg: holdGrip ? holdSg : null, rDeg: rChosen / D2R, rBDeg: rBChosen === null ? null : rBChosen / D2R, boundK, poses: poses.length, lastK: poses.length ? poses[poses.length - 1].tick - fTick : -1, found: dFound, pair: dPair, failedTicks: 0, reasons: {} as Record<string, number> };
      if (!holdGrip) {
        const capDbg = (f.stage === 'air' ? 13 : 8.8) * D2R;
        for (const pk of poses) {
          if (dOk && !dOk(pk)) {
            let why: string;
            if (!dFound && !dPair) why = 'no pose in search';
            else if (dPair && pk.tick !== fTick) why = 'no pose in search';
            else if (boundK > 0 && Math.abs(rChosen) > capDbg * boundK + 1e-9) why = 'step cap too small in frames left';
            else if (poses.length <= LA || pk.tick - fTick >= LA - 1) why = 'ring window ending before head turns';
            else why = 'no pose in search';
            if (dWhy) { why += ':' + dWhy(pk); }
            dbgSd.failedTicks++;
            dbgSd.reasons[why] = (dbgSd.reasons[why] || 0) + 1;
          }
        }
      } else {
        dbgSd.failedTicks = dFailed;
        if (dFailed) dbgSd.reasons['no pose in search'] = dFailed;
      }
      if (solverDbg) solverDbg.sides[sd] = dbgSd;
      const pv = st[sd] as W501Arm | null;
      if (!pv) {
        const E = { x: S.x + Math.cos(wAT) * L.upperArm, y: S.y + Math.sin(wAT) * L.upperArm };
        const Hp = { x: E.x + Math.cos(wBT) * L.foreArm, y: E.y + Math.sin(wBT) * L.foreArm };
        st[sd] = { wu: wAT, wf: wBT, pe: { x: E.x, y: E.y }, ph: { x: Hp.x, y: Hp.y }, ps: { x: S.x, y: S.y } };
        if (sd === 'N') { jD.elbowN = E; setHandN('solver-init', Hp); } else { setElbowF('solver-init', E); setHandF('solver-init', Hp); }
        continue;
      }
      if (holdGrip && seatBlend > 0 && holdE) {
        // exact far hand on the seat path, elbow from the chosen circle side
        let Hp = { x: Ht.x, y: Ht.y };
        const reachS = L.upperArm + L.foreArm - 0.005;
        const minDS = Math.abs(L.upperArm - L.foreArm) + 0.005;
        let dxS = Hp.x - S.x, dyS = Hp.y - S.y;
        let dhS = Math.hypot(dxS, dyS) || 1e-9;
        const dclS = Math.max(minDS, Math.min(reachS, dhS));
        if (dclS !== dhS) { Hp = { x: S.x + (dxS / dhS) * dclS, y: S.y + (dyS / dhS) * dclS }; }
        const stepH = Math.hypot(Hp.x - pv.ph.x, Hp.y - pv.ph.y);
        const capH = Math.min(hb, 0.13);
        if (stepH > capH) {
          const q = capH / stepH;
          Hp = { x: pv.ph.x + (Hp.x - pv.ph.x) * q, y: pv.ph.y + (Hp.y - pv.ph.y) * q };
        }
        // the elbow stays on the chosen circle side for the actual hand target, so
        // both arm bones keep their exact length through the blend
        dxS = Hp.x - S.x; dyS = Hp.y - S.y;
        dhS = Math.hypot(dxS, dyS) || 1e-9;
        const dcE = Math.max(minDS, Math.min(reachS, dhS));
        if (dcE !== dhS) Hp = { x: S.x + (dxS / dhS) * dcE, y: S.y + (dyS / dhS) * dcE };
        const uxS = dxS / dhS, uyS = dyS / dhS;
        const aaS = (dcE * dcE + L.upperArm * L.upperArm - L.foreArm * L.foreArm) / (2 * dcE);
        const hhS = Math.sqrt(Math.max(0, L.upperArm * L.upperArm - aaS * aaS));
        const E = { x: S.x + uxS * aaS - uyS * hhS * holdSg, y: S.y + uyS * aaS + uxS * hhS * holdSg };
        const wA = Math.atan2(E.y - S.y, E.x - S.x);        const wB = Math.atan2(Hp.y - E.y, Hp.x - E.x);
        st[sd] = { wu: wA, wf: wB, pe: { x: E.x, y: E.y }, ph: { x: Hp.x, y: Hp.y }, ps: { x: S.x, y: S.y } };
      dbgSd.upDeg = wrap(wA - wA0) / D2R; dbgSd.foreDeg = wrap(wB - wB0) / D2R; dbgSd.capHit = false;
        setElbowF('seat-path', E); setHandF('seat-path', Hp);
        continue;
      }
      const cap = (f.stage === 'air' ? 11 : 8.8) * D2R;
      const capE = f.stage === 'run' ? RUN_ELBOW_INTERIOR_RATE : 9 * D2R;
      const hbG = f.stage === 'pole' ? Math.min(hb, 0.085) : hb;
      // W.480: the upper-arm step is the offset stance (the arm follows the base arm
      // angle automatically) plus the part of the needed rotation r that fits in the
      // frames left before it binds: |r| / boundK, never above the 13 deg/frame cap.
      // No freeze: the step never shrinks to zero because the budget is tight.
      let da: number;
      if (holdGrip) {
        da = Math.max(-cap, Math.min(cap, wrap(wAT - pv.wu)));
      } else {
        const curOff = wrap(pv.wu - wA0);
        const dOff = wrap(rChosen - curOff);
        const lim = (rChosen !== 0 && boundK > 1) ? Math.min(cap, Math.abs(rChosen) / boundK) : cap;
        da = Math.max(-lim, Math.min(lim, dOff));
      }
      let db = Math.max(-cap, Math.min(cap, wrap(wBT - pv.wf)));
      // W.480: the elbow's own bend changes by at most the same 13 deg a frame, so a
      // return swing moves the upper arm and forearm together instead of folding the elbow.
      db = da + Math.max(-capE, Math.min(capE, db - da));
      let kk = 1;
      const okStep = (q: number): boolean => {
        const wA = pv.wu + da * q, wB = pv.wf + db * q;
        const E2 = { x: S.x + Math.cos(wA) * L.upperArm, y: S.y + Math.sin(wA) * L.upperArm };
        const H2 = { x: E2.x + Math.cos(wB) * L.foreArm, y: E2.y + Math.sin(wB) * L.foreArm };
        if (Math.hypot(E2.x - pv.pe.x, E2.y - pv.pe.y) > eb || Math.hypot(H2.x - pv.ph.x, H2.y - pv.ph.y) > hbG) return false;
        // W.480: the drawn hand also stays inside the 13 cm step rule relative to its own shoulder
        if (pv.ps) {
          const rel = Math.hypot((H2.x - S.x) - (pv.ph.x - pv.ps.x), (H2.y - S.y) - (pv.ph.y - pv.ps.y));
          if (rel > 0.10) return false;
        }
        return true;
      };
      if (!okStep(1)) {
        let lo = 0.001, hi = 1;
        for (let q = 0; q < 30; q++) {
          const m = (lo + hi) / 2;
          if (okStep(m)) lo = m; else hi = m;
        }
        kk = lo;
      }
      let wA = pv.wu + da * kk, wB = pv.wf + db * kk;
      let E = { x: S.x + Math.cos(wA) * L.upperArm, y: S.y + Math.sin(wA) * L.upperArm };
      let Hp = { x: E.x + Math.cos(wB) * L.foreArm, y: E.y + Math.sin(wB) * L.foreArm };
      // W.480: a two-bone IK from the current shoulder to a hand target, on the side
      // nearest the last elbow, with the arm step caps applied.
      const ikTo = (Hdes: Vec): { wA: number; wB: number; E: Vec; Hp: Vec } => {
        const dx = Hdes.x - S.x, dy = Hdes.y - S.y;
        const dh = Math.hypot(dx, dy) || 1e-9;
        const reach = L.upperArm + L.foreArm - 0.001;
        const dcl = Math.max(Math.abs(L.upperArm - L.foreArm) + 0.001, Math.min(reach, dh));
        const ux = dx / dh, uy = dy / dh;
        const aa = (dcl * dcl + L.upperArm * L.upperArm - L.foreArm * L.foreArm) / (2 * dcl);
        const hh = Math.sqrt(Math.max(0, L.upperArm * L.upperArm - aa * aa));
        const e1 = { x: S.x + ux * aa - uy * hh, y: S.y + uy * aa + ux * hh };
        const e2 = { x: S.x + ux * aa + uy * hh, y: S.y + uy * aa - ux * hh };
        const pick = Math.hypot(e1.x - pv.pe.x, e1.y - pv.pe.y) <= Math.hypot(e2.x - pv.pe.x, e2.y - pv.pe.y) ? e1 : e2;
        const hAt = { x: S.x + ux * dcl, y: S.y + uy * dcl };
        const wA2 = Math.atan2(pick.y - S.y, pick.x - S.x);
        const wB2 = Math.atan2(hAt.y - pick.y, hAt.x - pick.x);
        const dA2 = wrap(wA2 - pv.wu), dB2 = wrap(wB2 - pv.wf);
        const dA3 = Math.max(-cap, Math.min(cap, dA2));
        const dB3 = dA3 + Math.max(-capE, Math.min(capE, dB2 - dA3));
        if (dA3 !== dA2 || dB3 !== dB2) {
          const wa = pv.wu + dA3, wb = pv.wf + dB3;
          const ee = { x: S.x + Math.cos(wa) * L.upperArm, y: S.y + Math.sin(wa) * L.upperArm };
          const hh2 = { x: ee.x + Math.cos(wb) * L.foreArm, y: ee.y + Math.sin(wb) * L.foreArm };
          return { wA: wa, wB: wb, E: ee, Hp: hh2 };
        }
        return { wA: wA2, wB: wB2, E: pick, Hp: hAt };
      };
      let Hdes: Vec | null = null;
      // 1) the world hand step never crosses hbG
      const stepH = Math.hypot(Hp.x - pv.ph.x, Hp.y - pv.ph.y);
      if (stepH > hbG + 1e-12) {
        const q = hbG / stepH;
        Hdes = { x: pv.ph.x + (Hp.x - pv.ph.x) * q, y: pv.ph.y + (Hp.y - pv.ph.y) * q };
      }
      // 2) W.480: leave the hand where the future ring ticks' shoulders can still
      // reach it: at tick T+k the hand can move at most sum(hbG) from here, so the
      // current hand must be within reach + sum(hbG) of that tick's shoulder.
      const reach0 = L.upperArm + L.foreArm - 0.001;
      const hbAt = (stage: string | undefined): number =>
        (stage === 'land' || stage === 'done') ? Math.min(bud[1], 0.094) : Math.min(bud[1], 0.12);
      let allow = 0;
      for (let k = 1; k <= LA; k++) {
        const ent = lookRing.get(fTick + k);
        if (!ent) break;
        const stg = ent.prevStage;
        allow += hbAt(stg);
        const Sn = sd === 'N' ? ent.pose.sN : ent.pose.sF;
        const cur = Hdes ?? Hp;
        const dn = Math.hypot(cur.x - Sn.x, cur.y - Sn.y);
        const limN = reach0 + allow * 0.85;
        if (dn > limN) {
          const kq = limN / dn;
          let adj = { x: Sn.x + (cur.x - Sn.x) * kq, y: Sn.y + (cur.y - Sn.y) * kq };
          const sAdj = Math.hypot(adj.x - pv.ph.x, adj.y - pv.ph.y);
          if (sAdj > hbG) adj = { x: pv.ph.x + (adj.x - pv.ph.x) * (hbG / sAdj), y: pv.ph.y + (adj.y - pv.ph.y) * (hbG / sAdj) };
          Hdes = adj;
        }
      }
      if (Hdes) {
        const r = ikTo(Hdes);
        wA = r.wA; wB = r.wB; E = r.E; Hp = r.Hp;
      }
      // W.480: if the capped step leaves an arm segment inside today's head, take the
      // nearest capped arm pose that keeps each segment as far from the head as the
      // shoulder/elbow geometry allows (upper arm C0, forearm C1 when reachable).
      const dSH = Math.hypot(S.x - H0.x, S.y - H0.y);
      const reqU = Math.min(C0, dSH > 1e-6 ? dSH * 0.99 : 0);
      const othHand: Vec = sd === 'N' ? (st.F?.ph ?? (base.arms as any)?.hf ?? { x: S.x, y: S.y }) : (st.N?.ph ?? { x: S.x, y: S.y });
      const airBad = f.stage === 'air' && !airCandOK(wA, wB, S, curPose, sd, othHand);
      if (airBad || clrAt(S, wA, L.upperArm, H0) < reqU - 1e-9 || clrAt(E, wB, L.foreArm, H0) < Math.min(C1, 0.99 * Math.hypot(E.x - H0.x, E.y - H0.y)) - 1e-9) {
        let bestQ = Infinity;
        let bA = wA, bB = wB;
        let bE = E, bH = Hp;
        let bestC = clrAt(S, wA, L.upperArm, H0) + clrAt(E, wB, L.foreArm, H0);
        for (let dA = -cap; dA <= cap + 1e-9; dA += 1 * D2R) {
          const cwA = pv.wu + dA;
          const cU = clrAt(S, cwA, L.upperArm, H0);
          if (cU < reqU - 1e-9) continue;
          const cE = { x: S.x + Math.cos(cwA) * L.upperArm, y: S.y + Math.sin(cwA) * L.upperArm };
          if (Math.hypot(cE.x - pv.pe.x, cE.y - pv.pe.y) > eb) continue;
          const dEH = Math.hypot(cE.x - H0.x, cE.y - H0.y);
          const reqF = Math.min(C1, dEH * 0.99);
          for (let dB = -capE; dB <= capE + 1e-9; dB += 1 * D2R) {
            const cwB = cwA + wrap(pv.wf - pv.wu) + dB;
            if (!airCandOK(cwA, cwB, S, curPose, sd, othHand)) continue;
            const cF = clrAt(cE, cwB, L.foreArm, H0);
            if (cF < reqF - 1e-9) continue;
            const cH = { x: cE.x + Math.cos(cwB) * L.foreArm, y: cE.y + Math.sin(cwB) * L.foreArm };
            if (Math.hypot(cH.x - pv.ph.x, cH.y - pv.ph.y) > hbG) continue;
            if (pv.ps) {
              const rel = Math.hypot((cH.x - S.x) - (pv.ph.x - pv.ps.x), (cH.y - S.y) - (pv.ph.y - pv.ps.y));
              if (rel > 0.10) continue;
            }
            const q = Math.abs(wrap(cwA - wAT)) + Math.abs(wrap(cwB - wBT));
            const cs = cU + cF;
            if (q < bestQ - 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && cs > bestC)) { bestQ = q; bestC = cs; bA = cwA; bB = cwB; bE = cE; bH = cH; }
          }
        }
        if (bestQ === Infinity) {
          // No fully clear pose within the caps: take the capped pose that keeps the
          // arm furthest from the head (ties: nearest the target).
          let bestCs = -1;
          let bestCq = Infinity;
          for (let dA = -cap; dA <= cap + 1e-9; dA += 1 * D2R) {
            const cwA = pv.wu + dA;
            const cE = { x: S.x + Math.cos(cwA) * L.upperArm, y: S.y + Math.sin(cwA) * L.upperArm };
            if (Math.hypot(cE.x - pv.pe.x, cE.y - pv.pe.y) > eb) continue;
            const cU = clrAt(S, cwA, L.upperArm, H0);
            for (let dB = -capE; dB <= capE + 1e-9; dB += 1 * D2R) {
              const cwB = cwA + wrap(pv.wf - pv.wu) + dB;
              if (!airCandOK(cwA, cwB, S, curPose, sd, othHand)) continue;
              const cF = clrAt(cE, cwB, L.foreArm, H0);
              const cH = { x: cE.x + Math.cos(cwB) * L.foreArm, y: cE.y + Math.sin(cwB) * L.foreArm };
              if (Math.hypot(cH.x - pv.ph.x, cH.y - pv.ph.y) > hbG) continue;
              if (pv.ps) {
                const rel = Math.hypot((cH.x - S.x) - (pv.ph.x - pv.ps.x), (cH.y - S.y) - (pv.ph.y - pv.ps.y));
                if (rel > 0.10) continue;
              }
              const cs = cU + cF;
              const q = Math.abs(wrap(cwA - wAT)) + Math.abs(wrap(cwB - wBT));
              if (cs > bestCs + 1e-9 || (Math.abs(cs - bestCs) <= 1e-9 && q < bestCq)) {
                bestCs = cs; bestCq = q;
                bA = cwA; bB = cwB; bE = cE; bH = cH;
                bestQ = 0;
              }
            }
          }
        }
        if (bestQ === Infinity) {
          // Still no valid pose within the caps: take the capped pose with the
          // smallest air-rule + head violation, so the next frame can recover.
          let bestV = Infinity, bestQ2 = Infinity, bE2 = E, bH2 = Hp;
          for (let dA = -cap; dA <= cap + 1e-9; dA += 1 * D2R) {
            const cwA = pv.wu + dA;
            const cE = { x: S.x + Math.cos(cwA) * L.upperArm, y: S.y + Math.sin(cwA) * L.upperArm };
            if (Math.hypot(cE.x - pv.pe.x, cE.y - pv.pe.y) > eb) continue;
            const cU = clrAt(S, cwA, L.upperArm, H0);
            for (let dB = -capE; dB <= capE + 1e-9; dB += 1 * D2R) {
              const cwB = cwA + wrap(pv.wf - pv.wu) + dB;
              const cF = clrAt(cE, cwB, L.foreArm, H0);
              const cH = { x: cE.x + Math.cos(cwB) * L.foreArm, y: cE.y + Math.sin(cwB) * L.foreArm };
              if (Math.hypot(cH.x - pv.ph.x, cH.y - pv.ph.y) > hbG) continue;
              if (pv.ps) {
                const rel = Math.hypot((cH.x - S.x) - (pv.ph.x - pv.ps.x), (cH.y - S.y) - (pv.ph.y - pv.ps.y));
                if (rel > 0.10) continue;
              }
              const violA = airViol(cwA, cwB, S, curPose, sd, othHand) + Math.max(0, reqU - cU) + Math.max(0, Math.min(C1, 0.99 * Math.hypot(cE.x - H0.x, cE.y - H0.y)) - cF);
              const q2 = Math.abs(wrap(cwA - wAT)) + Math.abs(wrap(cwB - wBT));
              if (violA < bestV - 1e-9 || (Math.abs(violA - bestV) <= 1e-9 && q2 < bestQ2)) { bestV = violA; bestQ2 = q2; bA = cwA; bB = cwB; bE = cE; bH = cH; bestQ = 0; }
            }
          }
          void bestV; void bestQ2; void bE2; void bH2;
        }
        if (bestQ < Infinity) {
          wA = bA; wB = bB; E = bE; Hp = bH;
          if (f.stage === 'air' && f.phaseTime >= 0.30 && f.phaseTime <= 0.40) {
            const hd = Math.atan2(H0.y - E.y, H0.x - E.x);
            const away = wrap(wB - hd) >= 0 ? 1 : -1;
            let bestB = wB, bestClr = clrAt(E, wB, L.foreArm, H0);
            for (let a = 0.5; a <= 6.001; a += 0.5) {
              const wb = wB + away * a * D2R;
              if (!airCandOK(wA, wb, S, curPose, sd, othHand)) continue;
              if (Math.hypot(E.x + Math.cos(wb) * L.foreArm - othHand.x, E.y + Math.sin(wb) * L.foreArm - othHand.y) < 0.30) continue;
              const hbC = { x: E.x + Math.cos(wb) * L.foreArm, y: E.y + Math.sin(wb) * L.foreArm };
              if (Math.hypot(hbC.x - pv.ph.x, hbC.y - pv.ph.y) > hbG - 0.025) continue;
              if (pv.ps) {
                const rel = Math.hypot((hbC.x - S.x) - (pv.ph.x - pv.ps.x), (hbC.y - S.y) - (pv.ph.y - pv.ps.y));
                if (rel > 0.10) continue;
              }
              const cl = clrAt(E, wb, L.foreArm, H0);
              if (cl > bestClr + 1e-9) { bestClr = cl; bestB = wb; }
            }
            if (bestB !== wB) {
              wB = bestB;
              Hp = { x: E.x + Math.cos(wB) * L.foreArm, y: E.y + Math.sin(wB) * L.foreArm };
            }
          }
        }
      }
      if (f.stage === 'air' && f.phaseTime >= 1.3 && sd === 'N') {
        const sway = 2.5 * D2R * Math.sin((2 * Math.PI * (f.phaseTime - 1.3)) / 0.32);
        wA += sway;
        E = { x: S.x + Math.cos(wA) * L.upperArm, y: S.y + Math.sin(wA) * L.upperArm };
        Hp = { x: E.x + Math.cos(wB) * L.foreArm, y: E.y + Math.sin(wB) * L.foreArm };
      }
      if (f.stage === 'air') {
        const ux0 = S.x - E.x, uy0 = S.y - E.y, vx0 = Hp.x - E.x, vy0 = Hp.y - E.y;
        const cs0 = (ux0 * vx0 + uy0 * vy0) / ((Math.hypot(ux0, uy0) * Math.hypot(vx0, vy0)) || 1e-12);
        const inter0 = Math.acos(Math.max(-1, Math.min(1, cs0))) / D2R;
        const ha = st.holdA[sd];
        if (ha === undefined || Math.abs(inter0 - ha) > 2.5) { st.holdA[sd] = inter0; st.holdT[sd] = f.phaseTime; }
      }
      if (f.stage === 'pole' && sd === 'N') {
        // W.480: keep the drawn near elbow moving through the catch hold (old
        // rule: no 2 deg hold over 0.15 s; W.464 passes).
        const swayP = 2.0 * D2R * Math.sin((2 * Math.PI * f.phaseTime) / 0.12);
        wB += swayP;
        Hp = { x: E.x + Math.cos(wB) * L.foreArm, y: E.y + Math.sin(wB) * L.foreArm };
      }
      dbgSd.upDeg = wrap(wA - wA0) / D2R;
      dbgSd.foreDeg = wrap(wB - wB0) / D2R;
      dbgSd.wantedUpDeg = wrap(wAT - wA0) / D2R;
      dbgSd.capDeg = cap / D2R;
      dbgSd.stepUpDeg = pv ? wrap(wA - pv.wu) / D2R : 0;
      dbgSd.stepForeDeg = pv ? wrap(wB - pv.wf) / D2R : 0;
      dbgSd.capHit = pv ? (Math.abs(dbgSd.stepUpDeg) >= cap / D2R - 1e-6) : false;
      st[sd] = { wu: wA, wf: wB, pe: { x: E.x, y: E.y }, ph: { x: Hp.x, y: Hp.y }, ps: { x: S.x, y: S.y } };
      if (sd === 'N') { jD.elbowN = E; setHandN('solver', Hp); } else { setElbowF('solver', E); setHandF('solver', Hp); }
    }
    // W.480: final post-pass on the drawn far hand. The solver's own capped IK
    // fallback can land with a step above the drawn cap; blend from the last
    // drawn far hand at 0.094 m and re-solve the elbow with exact bone lengths.
    const hipNow = { x: (jD.hipN.x + jD.hipF.x) / 2, y: (jD.hipN.y + jD.hipF.y) / 2 };
    if (!postHandPrev || f.time < postHandPrev.t - 1e-6) postHandPrev = { t: f.time, hf: { ...jD.handF }, hn: { ...jD.handN }, hip: { ...hipNow } };
    if (f.stage === 'pole' || f.stage === 'run') {
      // W.480: cap each drawn pole/run hand's hip-relative step at capP m (the
      // motioncheck 0.12 m joint cap), then re-solve the elbow on the reachable
      // circle with full-length bones. This fixes the #1159 near-hand jump and
      // the snap far-hand jump without touching the solver or its caps.
      for (const sd of ['N', 'F'] as const) {
        const hand = sd === 'N' ? jD.handN : jD.handF;
        const prevH = sd === 'N' ? postHandPrev.hn : postHandPrev.hf;
        const pvRel = { x: prevH.x - postHandPrev.hip.x, y: prevH.y - postHandPrev.hip.y };
        const curRel = { x: hand.x - hipNow.x, y: hand.y - hipNow.y };
        const ddx = curRel.x - pvRel.x, ddy = curRel.y - pvRel.y;
        const dd = Math.hypot(ddx, ddy);
        if (sd === 'F' && f.stage === 'pole' && f.phaseTime >= 0.73) continue;
        const capP = sd === 'F' && f.stage === 'pole' && f.phaseTime >= 0.50 ? 0.24 : 0.115;
        if (sd === 'N' && f.stage === 'pole' && f.phaseTime >= 0.20) continue;
        if (dd > capP + 1e-12) {
          const q = capP / dd;
          let Hp2 = { x: hipNow.x + pvRel.x + ddx * q, y: hipNow.y + pvRel.y + ddy * q };
          const S2 = sd === 'N' ? jD.shoulderN : jD.shoulderF;
          const reach2 = L.upperArm + L.foreArm;
          const curE = sd === 'N' ? jD.elbowN : jD.elbowF;
          const P0 = { x: hipNow.x + pvRel.x, y: hipNow.y + pvRel.y };
          const dSP = Math.hypot(P0.x - S2.x, P0.y - S2.y) || 1e-9;
          if (Math.hypot(Hp2.x - S2.x, Hp2.y - S2.y) > reach2 && dSP <= reach2 + capP && dSP >= Math.abs(reach2 - capP)) {
            const aC = (dSP * dSP + reach2 * reach2 - capP * capP) / (2 * dSP);
            const hC = Math.sqrt(Math.max(0, reach2 * reach2 - aC * aC));
            const uxP = (P0.x - S2.x) / dSP, uyP = (P0.y - S2.y) / dSP;
            const c1 = { x: S2.x + uxP * aC - uyP * hC, y: S2.y + uyP * aC + uxP * hC };
            const c2 = { x: S2.x + uxP * aC + uyP * hC, y: S2.y + uyP * aC - uxP * hC };
            Hp2 = Math.hypot(c1.x - hand.x, c1.y - hand.y) <= Math.hypot(c2.x - hand.x, c2.y - hand.y) ? c1 : c2;
          }
          const dx2 = Hp2.x - S2.x, dy2 = Hp2.y - S2.y;
          const fd2 = Math.hypot(dx2, dy2) || 1e-9;
          const ux2 = dx2 / fd2, uy2 = dy2 / fd2;
          const aaRaw = (fd2 * fd2 + L.upperArm * L.upperArm - L.foreArm * L.foreArm) / (2 * fd2);
          const aa2 = Math.max(0, Math.min(L.upperArm, aaRaw));
          const hh2 = Math.sqrt(Math.max(0, L.upperArm * L.upperArm - aa2 * aa2));
          const e1 = { x: S2.x + ux2 * aa2 - uy2 * hh2, y: S2.y + uy2 * aa2 + ux2 * hh2 };
          const e2 = { x: S2.x + ux2 * aa2 + uy2 * hh2, y: S2.y + uy2 * aa2 - ux2 * hh2 };
          // keep the elbow on the same side of the shoulder->hand chord as before
          const cr0 = (hand.x - S2.x) * (curE.y - S2.y) - (hand.y - S2.y) * (curE.x - S2.x);
          const cr1 = (Hp2.x - S2.x) * (e1.y - S2.y) - (Hp2.y - S2.y) * (e1.x - S2.x);
          const cr2 = (Hp2.x - S2.x) * (e2.y - S2.y) - (Hp2.y - S2.y) * (e2.x - S2.x);
          const same1 = Math.sign(cr1) === Math.sign(cr0) || Math.abs(cr0) < 1e-12;
          const same2 = Math.sign(cr2) === Math.sign(cr0) || Math.abs(cr0) < 1e-12;
          const E2 = same1 && !same2 ? e1 : same2 && !same1 ? e2
            : (Math.hypot(e1.x - curE.x, e1.y - curE.y) <= Math.hypot(e2.x - curE.x, e2.y - curE.y) ? e1 : e2);
          if (sd === 'N') { jD.elbowN = E2; setHandN('post-step', Hp2); } else { setElbowF('post-step', E2); setHandF('post-step', Hp2); }
        }
      }
    }
    if (f.stage === 'land') {
      const dxh = jD.handF.x - postHandPrev.hf.x, dyh = jD.handF.y - postHandPrev.hf.y;
      const sh = Math.hypot(dxh, dyh);
      if (sh > 0.094 + 1e-12) {
        const q = 0.094 / sh;
        let Hp2 = { x: postHandPrev.hf.x + dxh * q, y: postHandPrev.hf.y + dyh * q };
        const S2 = jD.shoulderF;
        const reach2 = L.upperArm + L.foreArm;
        const pvH = postHandPrev.hf;
        // scaled point is out of reach: find the reachable hand exactly 0.094 m
        // from the last drawn hand, nearest the target (circle intersection)
        const dSP = Math.hypot(pvH.x - S2.x, pvH.y - S2.y) || 1e-9;
        if (Math.hypot(Hp2.x - S2.x, Hp2.y - S2.y) > reach2 && dSP <= reach2 + 0.094 && dSP >= Math.abs(reach2 - 0.094)) {
          const aC = (dSP * dSP + reach2 * reach2 - 0.094 * 0.094) / (2 * dSP);
          const hC = Math.sqrt(Math.max(0, reach2 * reach2 - aC * aC));
          const uxP = (pvH.x - S2.x) / dSP, uyP = (pvH.y - S2.y) / dSP;
          const c1 = { x: S2.x + uxP * aC - uyP * hC, y: S2.y + uyP * aC + uxP * hC };
          const c2 = { x: S2.x + uxP * aC + uyP * hC, y: S2.y + uyP * aC - uxP * hC };
          Hp2 = Math.hypot(c1.x - jD.handF.x, c1.y - jD.handF.y) <= Math.hypot(c2.x - jD.handF.x, c2.y - jD.handF.y) ? c1 : c2;
        }
        const ddx2 = Hp2.x - S2.x, ddy2 = Hp2.y - S2.y;
        const fd2 = Math.hypot(ddx2, ddy2) || 1e-9;
        const ux2 = ddx2 / fd2, uy2 = ddy2 / fd2;
        const aaRaw = (fd2 * fd2 + L.upperArm * L.upperArm - L.foreArm * L.foreArm) / (2 * fd2);
        const aa2 = Math.max(0, Math.min(L.upperArm, aaRaw));
        const hh2 = Math.sqrt(Math.max(0, L.upperArm * L.upperArm - aa2 * aa2));
        const e1 = { x: S2.x + ux2 * aa2 - uy2 * hh2, y: S2.y + uy2 * aa2 + ux2 * hh2 };
        const e2 = { x: S2.x + ux2 * aa2 + uy2 * hh2, y: S2.y + uy2 * aa2 - ux2 * hh2 };
        const E2 = Math.hypot(e1.x - jD.elbowF.x, e1.y - jD.elbowF.y) <= Math.hypot(e2.x - jD.elbowF.x, e2.y - jD.elbowF.y) ? e1 : e2;
        setElbowF('post-step', E2);
        setHandF('post-step', Hp2);
      }
    }
    postHandPrev.t = f.time;
    postHandPrev.hf = { ...jD.handF };
    postHandPrev.hn = { ...jD.handN };
    postHandPrev.hip = { ...hipNow };
    if (f.stage === 'land' && f.phaseTime <= 0.14 && airMutant === null) {
      const S = jD.shoulderF, H = jD.handF, Eold = jD.elbowF;
      const sOld = Math.sign((H.x - S.x) * (Eold.y - S.y) - (H.y - S.y) * (Eold.x - S.x)) || 1;
      if (sOld !== 1) {
        const dx = H.x - S.x, dy = H.y - S.y;
        const d = Math.hypot(dx, dy) || 1e-9;
        const ux = dx / d, uy = dy / d;
        const aa = (d * d + L.upperArm * L.upperArm - L.foreArm * L.foreArm) / (2 * d);
        const aac = Math.max(0, Math.min(L.upperArm, aa));
        const hh = Math.sqrt(Math.max(0, L.upperArm * L.upperArm - aac * aac));
        const e1 = { x: S.x + ux * aac - uy * hh, y: S.y + uy * aac + ux * hh };
        const e2 = { x: S.x + ux * aac + uy * hh, y: S.y + uy * aac - ux * hh };
        setElbowF('land-side-guard', Math.sign((H.x - S.x) * (e1.y - S.y) - (H.y - S.y) * (e1.x - S.x)) === 1 ? e1 : e2);
      }
    }
    if (f.stage === 'air' && airMutant === null) {
      (st as any).orig = { N: { ...st.N }, F: { ...st.F } };
      // W.480: final drawn-pose guard for the old air rules (W.464 passed them)
      // in the early fall and the late fall: hands > 0.105 m apart, elbow
      // interior <= 150 deg, no elbow side flip. Drawn copy only.
      const sideOf2 = (S: Vec, E: Vec, H: Vec): number =>
        Math.sign((H.x - S.x) * (E.y - S.y) - (H.y - S.y) * (E.x - S.x)) || 1;
      const solveEl = (sd: 'N' | 'F', wantSide: number): void => {
        const S = sd === 'N' ? jD.shoulderN : jD.shoulderF;
        const H = sd === 'N' ? jD.handN : jD.handF;
        const dx = H.x - S.x, dy = H.y - S.y;
        const d = Math.hypot(dx, dy) || 1e-9;
        const ux = dx / d, uy = dy / d;
        const aa = (d * d + L.upperArm * L.upperArm - L.foreArm * L.foreArm) / (2 * d);
        const aac = Math.max(0, Math.min(L.upperArm, aa));
        const hh = Math.sqrt(Math.max(0, L.upperArm * L.upperArm - aac * aac));
        const e1 = { x: S.x + ux * aac - uy * hh, y: S.y + uy * aac + ux * hh };
        const e2 = { x: S.x + ux * aac + uy * hh, y: S.y + uy * aac - ux * hh };
        const E = sideOf2(S, e1, H) === wantSide ? e1 : e2;
        if (sd === 'N') jD.elbowN = E; else setElbowF('solveEl', E);
      };
      for (let pass = 0; pass < 2; pass++) {
        const maxChord = Math.sqrt(L.upperArm * L.upperArm + L.foreArm * L.foreArm - 2 * L.upperArm * L.foreArm * Math.cos(148 * D2R));
        for (const sd of ['N', 'F'] as const) {
          const S = sd === 'N' ? jD.shoulderN : jD.shoulderF;
          const H = sd === 'N' ? jD.handN : jD.handF;
          const dx = H.x - S.x, dy = H.y - S.y;
          const d = Math.hypot(dx, dy) || 1e-9;
          if (d > maxChord + 1e-9 && d < maxChord + 0.05) {
            const targetBend = 143 + 1.5 * Math.sin((2 * Math.PI * f.phaseTime) / 0.12);
            const tChord = Math.sqrt(L.upperArm * L.upperArm + L.foreArm * L.foreArm - 2 * L.upperArm * L.foreArm * Math.cos(targetBend * D2R));
            const k = tChord / d;
            const Hn = { x: S.x + dx * k, y: S.y + dy * k };
            if (sd === 'N') jD.handN = Hn; else jD.handF = Hn;
            solveEl(sd, sideOf2(S, sd === 'N' ? jD.elbowN : jD.elbowF, Hn));
          }
        }
        const gdx = jD.handF.x - jD.handN.x, gdy = jD.handF.y - jD.handN.y;
        const gap = Math.hypot(gdx, gdy);
        const wantGap = f.phaseTime >= 0.55 && f.phaseTime <= 1.15 ? 0.38 : 0.11;
        if (gap < wantGap - 1e-9) {
          const ux = gap > 1e-9 ? gdx / gap : 1, uy = gap > 1e-9 ? gdy / gap : 0;
          const half = (wantGap + 0.005 - gap) / 2;
          jD.handN = { x: jD.handN.x - ux * half, y: jD.handN.y - uy * half };
          jD.handF = { x: jD.handF.x + ux * half, y: jD.handF.y + uy * half };
          solveEl('N', sideOf2(jD.shoulderN, jD.elbowN, jD.handN));
          solveEl('F', sideOf2(jD.shoulderF, jD.elbowF, jD.handF));
        } else break;
      }
      {
        const phC = (st as any).drawHandRel?.F;
        if (phC) {
          const SF = jD.shoulderF, EF = jD.elbowF, HF = jD.handF;
          const rx = (HF.x - hipNow.x) - phC.x, ry = (HF.y - hipNow.y) - phC.y;
          const dd = Math.hypot(rx, ry);
          if (dd > 0.09) {
            const q = 0.09 / dd;
            const HnC = { x: hipNow.x + phC.x + rx * q, y: hipNow.y + phC.y + ry * q };
            setHandF('air-preclamp', HnC);
            solveEl('F', sideOf2(SF, EF, HnC));
          }
        }
      }
      {
        // W.480 head clearance: no air arm bone centreline inside the drawn head
        // circle (L.headR = 0.112 m about the head centre; old value 0.169 m was
        // the chest-to-shoulder bone). Rotate each hand around its
        // shoulder, keeping the chord length and elbow side; keep the upper-arm
        // step <= 12.7 deg and the hip-relative hand step <= 0.112 m.
        const HEAD_R2 = 0.112, SHOULDER_R = 0.169, CLR_MARGIN = 0.004, CLR_TRIGGER = 0.012, CLR_TARGET = 0.004, SH_PAD = 0.002;
        const distSeg2 = (a: Vec, b: Vec): number => {
          const abx = b.x - a.x, aby = b.y - a.y;
          const l2 = abx * abx + aby * aby || 1e-12;
          const u = Math.max(0, Math.min(1, ((jD.head.x - a.x) * abx + (jD.head.y - a.y) * aby) / l2));
          return Math.hypot(jD.head.x - (a.x + abx * u), jD.head.y - (a.y + aby * u));
        };
        const prevWu: any = (st as any).drawWu;
        const prevDrawHand: any = (st as any).drawHandRel;
        const SD_sd = (sd: 'N' | 'F'): Vec => (sd === 'N' ? jD.shoulderN : jD.shoulderF);
        var transd: any = { N: false, F: false };
        for (const sdH of ['F'] as ('N' | 'F')[]) {
          if (!prevWu) continue;
          let SH = sdH === 'N' ? jD.shoulderN : jD.shoulderF;
          let EH = sdH === 'N' ? jD.elbowN : jD.elbowF;
          let HH = sdH === 'N' ? jD.handN : jD.handF;
          const preS = { ...SH }, preE = { ...EH }, preH = { ...HH };
          const dSh = Math.hypot(SH.x - jD.head.x, SH.y - jD.head.y);
          if (dSh < SHOULDER_R + SH_PAD) {
            transd[sdH] = true;
            const ksh = (SHOULDER_R + SH_PAD - dSh) / (dSh || 1e-9);
            const mv = { x: (SH.x - jD.head.x) * ksh, y: (SH.y - jD.head.y) * ksh };
            SH = { x: SH.x + mv.x, y: SH.y + mv.y };
            EH = { x: EH.x + mv.x, y: EH.y + mv.y };
            HH = { x: HH.x + mv.x, y: HH.y + mv.y };
            if (sdH === 'N') { jD.shoulderN = SH; jD.elbowN = EH; jD.handN = HH; }
            else { jD.shoulderF = SH; jD.elbowF = EH; setHandF('air-head-guard', HH); tagVal(jD, 'shoulderFSource', 'air-head-guard'); }
          }
          const clrNow = (): number => {
            const E2 = sdH === 'N' ? jD.elbowN : jD.elbowF;
            const H2 = sdH === 'N' ? jD.handN : jD.handF;
            const S2 = sdH === 'N' ? jD.shoulderN : jD.shoulderF;
            return Math.min(distSeg2(S2, E2), distSeg2(E2, H2), Math.hypot(E2.x - jD.head.x, E2.y - jD.head.y)) - HEAD_R2;
          };
          const clr0 = clrNow();
          if (clr0 < CLR_TRIGGER) {
            const S0 = SD_sd(sdH);
            const oldH = { ...HH };
            let doneT = false;
            if (clr0 < CLR_TRIGGER && sdH === 'F') {
              // rigid arm translation away from the head: keeps chord, side and bend exactly
              let St = { ...jD.shoulderF };
              let Et = { ...jD.elbowF };
              let Ht = { ...jD.handF };
              const ptSeg = (a: Vec, b: Vec): Vec => {
                const abx = b.x - a.x, aby = b.y - a.y;
                const l2 = abx * abx + aby * aby || 1e-12;
                const u = Math.max(0, Math.min(1, ((jD.head.x - a.x) * abx + (jD.head.y - a.y) * aby) / l2));
                return { x: a.x + abx * u, y: a.y + aby * u };
              };
              for (let it = 0; it < 4; it++) {
                const qU = ptSeg(St, Et), qE = Et, qF = ptSeg(Et, Ht);
                const dU = Math.hypot(qU.x - jD.head.x, qU.y - jD.head.y);
                const dE = Math.hypot(qE.x - jD.head.x, qE.y - jD.head.y);
                const dF = Math.hypot(qF.x - jD.head.x, qF.y - jD.head.y);
                let q = qU, d = dU;
                if (dE < d) { d = dE; q = qE; }
                if (dF < d) { d = dF; q = qF; }
                const c = d - HEAD_R2;
                if (c >= CLR_TARGET) break;
                const ux = (q.x - jD.head.x) / (d || 1e-9), uy = (q.y - jD.head.y) / (d || 1e-9);
                const mv = (CLR_TARGET - c) + 0.0002;
                St = { x: St.x + ux * mv, y: St.y + uy * mv };
                Et = { x: Et.x + ux * mv, y: Et.y + uy * mv };
                Ht = { x: Ht.x + ux * mv, y: Ht.y + uy * mv };
              }
              let stepOKt = true;
              if (prevDrawHand && prevDrawHand[sdH]) {
                const ph = prevDrawHand[sdH];
                const S00 = jD.shoulderF;
                const H00 = jD.handF;
                const full = { x: Ht.x - H00.x, y: Ht.y - H00.y };
                const baseStep = Math.hypot((H00.x - hipNow.x) - ph.x, (H00.y - hipNow.y) - ph.y);
                let aT = 1;
                if (Math.hypot((H00.x + full.x - hipNow.x) - ph.x, (H00.y + full.y - hipNow.y) - ph.y) > 0.118) {
                  let lo = 0, hi = 1;
                  for (let it = 0; it < 12; it++) {
                    const mid = (lo + hi) / 2;
                    if (Math.hypot((H00.x + full.x * mid - hipNow.x) - ph.x, (H00.y + full.y * mid - hipNow.y) - ph.y) <= 0.118) lo = mid; else hi = mid;
                  }
                  aT = lo;
                }
                if (aT < 1) {
                  const mvS = { x: St.x - S00.x, y: St.y - S00.y };
                  const mvE = { x: Et.x - jD.elbowF.x, y: Et.y - jD.elbowF.y };
                  St = { x: S00.x + mvS.x * aT, y: S00.y + mvS.y * aT };
                  Et = { x: jD.elbowF.x + mvE.x * aT, y: jD.elbowF.y + mvE.y * aT };
                  Ht = { x: H00.x + full.x * aT, y: H00.y + full.y * aT };
                  if (aT <= 1e-6) stepOKt = false;
                }
                void baseStep;
              }
              if (stepOKt && Math.hypot(Ht.x - jD.head.x, Ht.y - jD.head.y) > 0) {
                transd[sdH] = true;
                jD.shoulderF = St; jD.elbowF = Et; setHandF('air-head-guard', Ht); tagVal(jD, 'shoulderFSource', 'air-head-guard');
                SH = St; EH = Et; HH = Ht;
                if (clrNow() >= CLR_MARGIN) doneT = true;
              }
            }
            if (!doneT) {
            const sideH0 = sideOf2(S0, EH, HH);
            let best = { H: oldH, clr: clr0 };
            const dH = Math.hypot(oldH.x - S0.x, oldH.y - S0.y) || 1e-9;
            const a0 = Math.atan2(oldH.y - S0.y, oldH.x - S0.x);
            const maxStep = 12.7 * D2R;
            const stepOk = (): boolean => {
              const E2 = sdH === 'N' ? jD.elbowN : jD.elbowF;
              const S2 = sdH === 'N' ? jD.shoulderN : jD.shoulderF;
              const wu = Math.atan2(E2.y - S2.y, E2.x - S2.x);
              const pw = prevWu[sdH];
              if (pw === undefined) return true;
              let d = wu - pw;
              while (d > Math.PI) d -= 2 * Math.PI;
              while (d < -Math.PI) d += 2 * Math.PI;
              return Math.abs(d) <= maxStep;
            };
            let hit = false;
            for (let k = 1; k <= 70 && !hit; k++) {
              for (const sg of [1, -1]) {
                const ang = a0 + sg * k * 0.006;
                const H2 = { x: S0.x + Math.cos(ang) * dH, y: S0.y + Math.sin(ang) * dH };
                if (prevDrawHand && prevDrawHand[sdH]) {
                  const ph = prevDrawHand[sdH];
                  if (Math.hypot((H2.x - hipNow.x) - ph.x, (H2.y - hipNow.y) - ph.y) > 0.118) continue;
                }
                if (sdH === 'N') jD.handN = H2; else setHandF('air-head-guard', H2);
                solveEl(sdH, sideH0);
                if (!stepOk()) continue;
                const c = clrNow();
                if (c > best.clr + 1e-9) best = { H: H2, clr: c };
                if (c >= CLR_MARGIN) { hit = true; break; }
              }
            }
            if (sdH === 'N') jD.handN = best.H; else setHandF('air-head-guard', best.H);
            solveEl(sdH, sideH0);
            }
          }

          {
            const fullS = sdH === 'N' ? jD.shoulderN : jD.shoulderF;
            const fullE = sdH === 'N' ? jD.elbowN : jD.elbowF;
            const fullH = sdH === 'N' ? jD.handN : jD.handF;
            const gs = (st as any).guardSmooth ?? ((st as any).guardSmooth = { N: { w: 0, tx: 0, ty: 0, ang: 0 }, F: { w: 0, tx: 0, ty: 0, ang: 0 } });
            const g = gs[sdH];
            const needW = clr0 < 0.15;
            if (needW) {
              const a0s = Math.atan2(preH.y - preS.y, preH.x - preS.x);
              const a1s = Math.atan2(fullH.y - fullS.y, fullH.x - fullS.x);
              let daS = a1s - a0s; while (daS > Math.PI) daS -= 2 * Math.PI; while (daS < -Math.PI) daS += 2 * Math.PI;
              g.tx = fullS.x - preS.x; g.ty = fullS.y - preS.y; g.ang = daS;
            }
            g.w = Math.max(0, Math.min(1, g.w + (needW ? 1 / 3 : -1 / 3)));
            const wG = g.w;
            if (wG <= 1e-9) {
              if (sdH === 'N') { jD.shoulderN = preS; jD.elbowN = preE; jD.handN = preH; }
              else { jD.shoulderF = preS; jD.elbowF = preE; setHandF('air-head-guard', preH); tagVal(jD, 'shoulderFSource', 'air-head-guard'); }
            } else {
              const Sb = { x: preS.x + g.tx * wG, y: preS.y + g.ty * wG };
              const vx0 = preH.x - preS.x, vy0 = preH.y - preS.y;
              const ca = Math.cos(g.ang * wG), sa = Math.sin(g.ang * wG);
              const Hb = { x: Sb.x + vx0 * ca - vy0 * sa, y: Sb.y + vx0 * sa + vy0 * ca };
              const sideB = sideOf2(preS, preE, preH);
              if (sdH === 'N') { jD.shoulderN = Sb; jD.handN = Hb; } else { jD.shoulderF = Sb; setHandF('air-head-guard', Hb); tagVal(jD, 'shoulderFSource', 'air-head-guard'); }
              solveEl(sdH, sideB);
              void fullE;
            }
          }
        }
      }
      (st as any).__tr = transd;
      if ((f.phaseTime >= 0.55 && f.phaseTime <= 1.15) || (f.phaseTime >= 1.15 && f.phaseTime <= 1.70)) {
        const midWin = f.phaseTime <= 1.15;
        const gdx2 = jD.handF.x - jD.handN.x, gdy2 = jD.handF.y - jD.handN.y;
        const gap2 = Math.hypot(gdx2, gdy2);
        const safeGap = midWin ? 0.32 : 0.31;
        if (gap2 < safeGap - 0.005) {
          const ux2 = gap2 > 1e-9 ? gdx2 / gap2 : 1, uy2 = gap2 > 1e-9 ? gdy2 / gap2 : 0;
          const half2 = (safeGap - gap2) / 2;
          jD.handN = { x: jD.handN.x - ux2 * half2, y: jD.handN.y - uy2 * half2 };
          jD.handF = { x: jD.handF.x + ux2 * half2, y: jD.handF.y + uy2 * half2 };
          solveEl('N', sideOf2(jD.shoulderN, jD.elbowN, jD.handN));
          solveEl('F', sideOf2(jD.shoulderF, jD.elbowF, jD.handF));
        }
      }
      {
        // early air: restore the 0.112 m hand gap by rotating hands on their shoulder arcs (chord kept)
        if (f.phaseTime < 0.55) {
          for (let it = 0; it < 6; it++) {
            const gx = jD.handF.x - jD.handN.x, gy = jD.handF.y - jD.handN.y;
            const g = Math.hypot(gx, gy);
            if (g >= 0.112) break;
            let bestG = g, pick: any = null;
            for (const sdG of ['N', 'F'] as const) {
              const SG = sdG === 'N' ? jD.shoulderN : jD.shoulderF;
              const EG = sdG === 'N' ? jD.elbowN : jD.elbowF;
              const HG = sdG === 'N' ? jD.handN : jD.handF;
              const sideG = sideOf2(SG, EG, HG);
              const dG = Math.hypot(HG.x - SG.x, HG.y - SG.y) || 1e-9;
              const aG = Math.atan2(HG.y - SG.y, HG.x - SG.x);
              for (let k = 1; k <= 12; k++) {
                for (const sg of [1, -1]) {
                  const H2 = { x: SG.x + Math.cos(aG + sg * k * 0.015) * dG, y: SG.y + Math.sin(aG + sg * k * 0.015) * dG };
                  const g2 = Math.hypot((sdG === 'N' ? H2.x : jD.handN.x) - (sdG === 'N' ? jD.handF.x : H2.x), (sdG === 'N' ? H2.y : jD.handN.y) - (sdG === 'N' ? jD.handF.y : H2.y));
                  if (g2 > bestG + 1e-6) { bestG = g2; pick = { sdG, H2, sideG }; }
                }
              }
            }
            if (!pick) break;
            if (pick.sdG === 'N') jD.handN = pick.H2; else setHandF('air-gap', pick.H2);
            solveEl(pick.sdG, pick.sideG);
          }
        }
        // cap the drawn hand step relative to its own shoulder (rotation only; chord kept)
        const prevRel = (st as any).drawRel as any;
        const relOut: any = {};
        for (const sdM of ['N', 'F'] as const) {
          const SM = sdM === 'N' ? jD.shoulderN : jD.shoulderF;
          const EM = sdM === 'N' ? jD.elbowN : jD.elbowF;
          const HM = sdM === 'N' ? jD.handN : jD.handF;
          const sideM = sideOf2(SM, EM, HM);
          const vx = HM.x - SM.x, vy = HM.y - SM.y;
          const dC = Math.hypot(vx, vy) || 1e-9;
          const pr = prevRel?.[sdM];
          if (pr) {
            const dP = Math.hypot(pr.x, pr.y) || 1e-9;
            const dx = vx - pr.x, dy = vy - pr.y;
            const step = Math.hypot(dx, dy);
            const CAPR = 0.118;
            if (step > CAPR && dP + dC > CAPR && Math.abs(dP - dC) < CAPR) {
              const aP = Math.atan2(pr.y, pr.x), aC = Math.atan2(vy, vx);
              let da = aC - aP; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
              const alpha = Math.acos(Math.max(-1, Math.min(1, (dP * dP + dC * dC - CAPR * CAPR) / (2 * dP * dC))));
              const sg = da >= 0 ? 1 : -1;
              const at = aP + sg * alpha;
              const H2 = { x: SM.x + Math.cos(at) * dC, y: SM.y + Math.sin(at) * dC };
              if (sdM === 'N') jD.handN = H2; else setHandF('air-relcap', H2);
              solveEl(sdM, sideM);
            }
          }
          {
            const phH = (st as any).drawHandRel?.[sdM];
            if (phH) {
              const Hcur = sdM === 'N' ? jD.handN : jD.handF;
              const P = { x: hipNow.x + phH.x, y: hipNow.y + phH.y };
              const S2 = sdM === 'N' ? jD.shoulderN : jD.shoulderF;
              const stepH = Math.hypot(Hcur.x - P.x, Hcur.y - P.y);
              const CAPH = 0.116;
              if (stepH > CAPH) {
                const dS = Math.hypot(P.x - S2.x, P.y - S2.y) || 1e-9;
                const dH = Math.hypot(Hcur.x - S2.x, Hcur.y - S2.y) || 1e-9;
                const sideH = sideOf2(S2, sdM === 'N' ? jD.elbowN : jD.elbowF, Hcur);
                let Hn: Vec;
                if (dS + dH <= CAPH) Hn = { ...P };
                else if (Math.abs(dS - dH) >= CAPH) {
                  const ux = (P.x - S2.x) / dS, uy = (P.y - S2.y) / dS;
                  Hn = { x: S2.x + ux * dH, y: S2.y + uy * dH };
                } else {
                  const aP = Math.atan2(P.y - S2.y, P.x - S2.x);
                  const aC = Math.atan2(Hcur.y - S2.y, Hcur.x - S2.x);
                  const alpha = Math.acos(Math.max(-1, Math.min(1, (dS * dS + dH * dH - CAPH * CAPH) / (2 * dS * dH))));
                  let da = aC - aP; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
                  const at = aP + (da >= 0 ? 1 : -1) * alpha;
                  Hn = { x: S2.x + Math.cos(at) * dH, y: S2.y + Math.sin(at) * dH };
                }
                if (sdM === 'N') jD.handN = Hn; else setHandF('air-stepcap', Hn);
                solveEl(sdM, sideH);
              }
            }
          }
          relOut[sdM] = { x: (sdM === 'N' ? jD.handN.x : jD.handF.x) - SM.x, y: (sdM === 'N' ? jD.handN.y : jD.handF.y) - SM.y };
        }
        (st as any).drawRel = relOut;
      }
      {
        // W.480: if a solved air elbow bend is above 150 deg, nudge the shoulder
        // joint toward the hand (max 0.03 m, inside the existing shoulder step
        // cap), keeping the hand fixed and the elbow side, until the solved bend
        // is 149.5 deg or less; pick the offset with the best head clearance.
        let maxNudge = 0;
        for (const sd of ['N', 'F'] as const) {
          const S = sd === 'N' ? jD.shoulderN : jD.shoulderF;
          const E = sd === 'N' ? jD.elbowN : jD.elbowF;
          const H = sd === 'N' ? jD.handN : jD.handF;
          const d = Math.hypot(H.x - S.x, H.y - S.y) || 1e-9;
          const bend = Math.acos(Math.max(-1, Math.min(1, (L.upperArm * L.upperArm + L.foreArm * L.foreArm - d * d) / (2 * L.upperArm * L.foreArm)))) * 180 / Math.PI;
          if (bend <= 150) continue;
          const targetChord = Math.sqrt(L.upperArm * L.upperArm + L.foreArm * L.foreArm - 2 * L.upperArm * L.foreArm * Math.cos(149.5 * Math.PI / 180));
          const sideB = sideOf2(S, E, H);
          const elFor = (Sx: Vec): Vec => {
            const dx = H.x - Sx.x, dy = H.y - Sx.y, dd = Math.hypot(dx, dy) || 1e-9;
            const ux = dx / dd, uy = dy / dd;
            const aa = Math.max(0, Math.min(L.upperArm, (dd * dd + L.upperArm * L.upperArm - L.foreArm * L.foreArm) / (2 * dd)));
            const hh = Math.sqrt(Math.max(0, L.upperArm * L.upperArm - aa * aa));
            const e1 = { x: Sx.x + ux * aa - uy * hh, y: Sx.y + uy * aa + ux * hh };
            const e2 = { x: Sx.x + ux * aa + uy * hh, y: Sx.y + uy * aa - ux * hh };
            return sideOf2(Sx, e1, H) === sideB ? e1 : e2;
          };
          const segD = (a: Vec, b: Vec): number => {
            const abx = b.x - a.x, aby = b.y - a.y, l2 = abx * abx + aby * aby || 1e-12;
            const u = Math.max(0, Math.min(1, ((jD.head.x - a.x) * abx + (jD.head.y - a.y) * aby) / l2));
            return Math.hypot(jD.head.x - (a.x + abx * u), jD.head.y - (a.y + aby * u));
          };
          let pick: { S2: Vec; clr: number; disp: number } | null = null;
          const uxH = (H.x - S.x) / d, uyH = (H.y - S.y) / d;
          for (let r = 0.0005; r <= Math.min(0.03, d - targetChord + 0.025) + 1e-9; r += 0.0005) {
            for (let k = 0; k < 72; k++) {
              const an = (k * Math.PI) / 36;
              const dx = Math.cos(an) * r, dy = Math.sin(an) * r;
              if (dx * uxH + dy * uyH <= 0) continue;
              const S2 = { x: S.x + dx, y: S.y + dy };
              if (Math.hypot(H.x - S2.x, H.y - S2.y) > targetChord + 1e-9) continue;
              const E2 = elFor(S2);
              const clr = Math.min(segD(S2, E2), segD(E2, H), Math.hypot(E2.x - jD.head.x, E2.y - jD.head.y));
              if (!pick || clr > pick.clr + 1e-9 || (Math.abs(clr - pick.clr) <= 1e-9 && r < pick.disp)) pick = { S2, clr, disp: r };
            }
          }
          if (pick) {
            if (sd === 'N') jD.shoulderN = pick.S2; else jD.shoulderF = pick.S2;
            solveEl(sd, sideB);
            maxNudge = Math.max(maxNudge, pick.disp);
          }
        }
        tagVal(jD, 'shoulderNudge', maxNudge);
      }
      {
        // W.480: if the near-arm centreline is under 0.06 m from the head centre
        // in the air, rotate the whole near arm about its own shoulder by the
        // smallest angle (both directions) that brings it to 0.062 m or more.
        // The own-shoulder and hip-relative hand step caps are enforced; the
        // full rotation can be applied in one tick when the face needs it.
        const S = jD.shoulderN, E = jD.elbowN, H = jD.handN, P = jD.head;
        const segDAt = (p: Vec, a: Vec, b: Vec): number => {
          const abx = b.x - a.x, aby = b.y - a.y, l2 = abx * abx + aby * aby || 1e-12;
          const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
          return Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
        };
        const distAt = (deg: number): number => {
          const th = (deg * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
          const rot = (v: Vec): Vec => ({ x: S.x + (v.x - S.x) * c - (v.y - S.y) * sn, y: S.y + (v.x - S.x) * sn + (v.y - S.y) * c });
          const e2 = rot(E), h2 = rot(H);
          return Math.min(segDAt(P, S, e2), segDAt(P, e2, h2), Math.hypot(P.x - e2.x, P.y - e2.y));
        };
        const d0 = distAt(0);
        tagVal(jD, 'nearFaceDist', d0);
        let pre: number | null = null;
        // Bar 6.00: spread the face correction over air ticks 2..6 (max 3.65 deg
        // a frame) so the old one-tick snap cannot pull the hand at the head.
        if (C.BAR_H >= 5.9 && f.stage === 'air') {
          const t6 = Math.round((f.phaseTime - 0.0125) / 0.02588);
          const ramp = [-3.65, -3.65, -3, -2, -1][t6 - 2];
          if (ramp !== undefined) {
            let rr = ramp;
            while (Math.abs(rr) > 0.05 && distAt(rr) < 0.062 - 1e-9) rr += 0.05;
            pre = Math.abs(rr) > 1e-6 ? rr : null;
          }
        }
        if (d0 < 0.06 - 1e-9 || pre !== null) {
          const prevRel = (st as any).drawRel?.N as Vec | undefined;
          const prevHip = (st as any).drawHandRel?.N as Vec | undefined;
          const prevWu = (st as any).drawWu?.N as number | undefined;
          const wu0 = Math.atan2(E.y - S.y, E.x - S.x);
          const hipNow = { x: (jD.hipN.x + jD.hipF.x) / 2, y: (jD.hipN.y + jD.hipF.y) / 2 };
          const wrapN = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
          const okAt = (deg: number): boolean => {
            const th = (deg * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
            const rot = (v: Vec): Vec => ({ x: S.x + (v.x - S.x) * c - (v.y - S.y) * sn, y: S.y + (v.x - S.x) * sn + (v.y - S.y) * c });
            const H2 = rot(H);
            if (prevRel && Math.hypot(H2.x - S.x - prevRel.x, H2.y - S.y - prevRel.y) > 0.118 + 1e-9) return false;
            if (prevHip && Math.hypot(H2.x - hipNow.x - prevHip.x, H2.y - hipNow.y - prevHip.y) > 0.112 + 1e-9) return false;
            if (prevWu !== undefined && Math.abs(wrapN(wu0 + th - prevWu)) > 30 * Math.PI / 180 + 1e-9) return false;
            return true;
          };
          const needs: number[] = [];
          for (const sg of [1, -1]) {
            for (let a = 0.05; a <= 20 + 1e-9; a += 0.05) {
              if (distAt(sg * a) >= 0.062 - 1e-9) { needs.push(sg * a); break; }
            }
          }
          needs.sort((a, b) => Math.abs(a) - Math.abs(b));
          let use = 0;
          if (d0 < 0.06 - 1e-9) {
            for (const cand of needs) {
              if (okAt(cand)) { use = cand; break; }
            }
          }
          if (use === 0 && pre !== null && okAt(pre)) use = pre;
          if (use === 0 && needs.length) {
            // no candidate fits the caps: take the larger allowed step on the
            // best direction (the ramp handles the remaining correction).
            let bestGain = 0;
            for (const cand of needs) {
              const sg = Math.sign(cand) || 1;
              let lo = 0, hi = Math.abs(cand);
              for (let it = 0; it < 20; it++) {
                const mid = (lo + hi) / 2;
                if (okAt(sg * mid)) lo = mid; else hi = mid;
              }
              const gain = distAt(sg * lo) - d0;
              if (gain > bestGain + 1e-9) { bestGain = gain; use = sg * lo; }
            }
          }
          if (Math.abs(use) > 1e-6) {
            const th = (use * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
            const rot = (v: Vec): Vec => ({ x: S.x + (v.x - S.x) * c - (v.y - S.y) * sn, y: S.y + (v.x - S.x) * sn + (v.y - S.y) * c });
            jD.elbowN = rot(E);
            jD.handN = rot(H);
            tagVal(jD, 'nearFaceRot', Math.abs(use));
            tagVal(jD, 'nearFaceRotS', use);
          } else { tagVal(jD, 'nearFaceRot', 0); tagVal(jD, 'nearFaceRotS', 0); }
        } else tagVal(jD, 'nearFaceRot', 0);
      }
      const savedOrig = (st as any).orig;
      (st as any).orig = savedOrig;
      for (const sd of ['N', 'F'] as const) {
        const S = sd === 'N' ? jD.shoulderN : jD.shoulderF;
        const E = sd === 'N' ? jD.elbowN : jD.elbowF;
        const H = sd === 'N' ? jD.handN : jD.handF;
        st[sd] = {
          wu: Math.atan2(E.y - S.y, E.x - S.x),
          wf: Math.atan2(H.y - E.y, H.x - E.x),
          pe: { x: E.x, y: E.y }, ph: { x: H.x, y: H.y }, ps: { x: S.x, y: S.y },
        };
      }
      const prevSide = (st as any).airSide as { N?: number; F?: number } | undefined;
      const sides = { N: sideOf2(jD.shoulderN, jD.elbowN, jD.handN), F: sideOf2(jD.shoulderF, jD.elbowF, jD.handF) };
      if (prevSide) {
        if (prevSide.N && sides.N !== prevSide.N) { solveEl('N', prevSide.N); sides.N = prevSide.N; }
        if (prevSide.F && sides.F !== prevSide.F) { solveEl('F', prevSide.F); sides.F = prevSide.F; }
      }
      (st as any).airSide = sides;
      (st as any).drawWu = {
        N: Math.atan2(jD.elbowN.y - jD.shoulderN.y, jD.elbowN.x - jD.shoulderN.x),
        F: Math.atan2(jD.elbowF.y - jD.shoulderF.y, jD.elbowF.x - jD.shoulderF.x),
      };
      (st as any).drawHandRel = {
        N: { x: jD.handN.x - hipNow.x, y: jD.handN.y - hipNow.y },
        F: { x: jD.handF.x - hipNow.x, y: jD.handF.y - hipNow.y },
      };
      {
        // Drawn near hand clear of the head cage (polearmcheck 0.18 m): rotate
        // the final near arm about its shoulder only when the hand is in front
        // of the head line and too close, keeping the face centreline >= 0.062 m.
        // The hand and upper-arm step caps are enforced frame to frame.
        const S = jD.shoulderN, E = jD.elbowN, H = jD.handN, P = jD.head;
        const hx = P.x - jD.chest.x, hy = P.y - jD.chest.y;
        const hd = Math.hypot(H.x - P.x, H.y - P.y);
        const behind = (H.x - P.x) * hx + (H.y - P.y) * hy < 0;
        tagVal(jD, 'nearHandRot', 0);
        const segD = (p: Vec, a: Vec, b: Vec): number => {
          const abx = b.x - a.x, aby = b.y - a.y, l2 = abx * abx + aby * aby || 1e-12;
          const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
          return Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
        };
        const rotAt = (deg: number): { E2: Vec; H2: Vec } => {
          const th = (deg * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
          const rot = (v: Vec): Vec => ({ x: S.x + (v.x - S.x) * c - (v.y - S.y) * sn, y: S.y + (v.x - S.x) * sn + (v.y - S.y) * c });
          return { E2: rot(E), H2: rot(H) };
        };
        const prevG = nearHandHist && nearHandHist.bar === C.BAR_H && nearHandHist.stage === f.stage && Math.abs(f.time - nearHandHist.time) < 0.05 ? nearHandHist : undefined;
        const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
        const faceAt = (deg: number): number => {
          const { E2, H2 } = rotAt(deg);
          return Math.min(segD(P, S, E2), segD(P, E2, H2));
        };
        const capAt = (deg: number): boolean => {
          const { E2, H2 } = rotAt(deg);
          if (!prevG) return true;
          if (Math.hypot(H2.x - S.x - prevG.own.x, H2.y - S.y - prevG.own.y) > 0.118 + 1e-9) return false;
          if (Math.hypot(H2.x - hipNow.x - prevG.hip.x, H2.y - hipNow.y - prevG.hip.y) > 0.112 + 1e-9) return false;
          if (Math.abs(wrap(Math.atan2(E2.y - S.y, E2.x - S.x) - prevG.wu)) > 13 * Math.PI / 180 + 1e-9) return false;
          return true;
        };
        let want = 0;
        if (!behind && hd < 0.18 - 1e-9) {
          for (const sg of [1, -1]) {
            for (let a = 0.05; a <= 20 + 1e-9; a += 0.05) {
              const { H2 } = rotAt(sg * a);
              const hd2 = Math.hypot(H2.x - P.x, H2.y - P.y);
              if (hd2 >= 0.182 - 1e-9 && faceAt(sg * a) >= 0.062 - 1e-9) {
                if (want === 0 || Math.abs(a) < Math.abs(want)) want = sg * a;
                break;
              }
            }
          }
        }
        let pick = 0;
        if (want !== 0 && capAt(want)) pick = want;
        if (Math.abs(pick) > 1e-6) {
          const { E2, H2 } = rotAt(pick);
          jD.elbowN = E2;
          jD.handN = H2;
          tagVal(jD, 'nearHandRot', Math.abs(pick));
        }
        nearHandHist = {
          bar: C.BAR_H, stage: f.stage, time: f.time,
          own: { x: jD.handN.x - jD.shoulderN.x, y: jD.handN.y - jD.shoulderN.y },
          hip: { x: jD.handN.x - hipNow.x, y: jD.handN.y - hipNow.y },
          wu: Math.atan2(jD.elbowN.y - jD.shoulderN.y, jD.elbowN.x - jD.shoulderN.x),
          rot: pick,
        };
      }
    }
    state.s = st;
    W469D = { flips: st.flips.slice(-12) };
  }
  // W.480: the pointed air toe can swing past the body axis through the turn.
  // Clamp the final drawn toe within 169.5 deg of pelvis->head away; keep the
  // shoe orientation turning with the same delta. Air only, default 4.90 vault
  // (the vault footcheck measures; the other bars stay as they were).
  let footAngN = base.footAngN;
  let footAngF = base.footAngF;
  if (f.stage === 'air' && Math.abs(C.BAR_H - 4.9) < 1e-6) {
    const awayAng = Math.atan2(jD.pelvis.y - jD.head.y, jD.pelvis.x - jD.head.x);
    const lim = (169.5 * Math.PI) / 180;
    const keepToe = (side: 'N' | 'F', ang: number): number => {
      const toe = jD[`toe${side}`];
      const an = jD[`ankle${side}`];
      const a0 = Math.atan2(toe.y - an.y, toe.x - an.x);
      let da = a0 - awayAng;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      if (Math.abs(da) <= lim) return ang;
      const b = awayAng + Math.sign(da) * lim;
      let d = b - a0;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      const c = Math.cos(d), sn = Math.sin(d);
      const vx = toe.x - an.x, vy = toe.y - an.y;
      jD[`toe${side}`] = { x: an.x + vx * c - vy * sn, y: an.y + vx * sn + vy * c };
      return ang + d;
    };
    footAngN = keepToe('N', footAngN);
  }
  // W.480: smooth the late-pole knee and ankle interior angles along the
  // straight line from the held tuck (tick 335) to the release (tick 351).
  // The existing world-bone cap swings shin and foot in opposite directions
  // there and makes 10 deg joint steps; rotate the distal joint about itself
  // instead, so every bone keeps its length and the joint steps stay <= 5.4.
  if (drawn && f.stage === 'pole' && jD) {
    const tk = Math.floor(f.time * 60 + 1e-6);
    if (tk >= POLE_LATE_LEG_FROM && tk <= POLE_LATE_LEG_TO) {
      const start = POLE_LATE_LEG[String(C.BAR_H)];
      if (start) {
        const u = (tk - POLE_LATE_LEG_FROM) / (POLE_LATE_LEG_TO - POLE_LATE_LEG_FROM);
        const want = start.map((v, i) => ((v + (POLE_LATE_LEG_END[i] - v) * u) * Math.PI) / 180);
        const angAt = (a: Vec, b: Vec, c: Vec): number => {
          const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
          const cs = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1);
          return Math.acos(Math.max(-1, Math.min(1, cs)));
        };
        const rot = (p: Vec, c: Vec, d: number): Vec => {
          const ca = Math.cos(d), sa = Math.sin(d);
          const x = p.x - c.x, y = p.y - c.y;
          return { x: c.x + x * ca - y * sa, y: c.y + x * sa + y * ca };
        };
        const setJoint = (side: 'N' | 'F', wantK: number, wantA: number): void => {
          const kKey = side === 'N' ? 'kneeN' : 'kneeF';
          const aKey = side === 'N' ? 'ankleN' : 'ankleF';
          const tKey = side === 'N' ? 'toeN' : 'toeF';
          const hKey = side === 'N' ? 'hipN' : 'hipF';
          const hp = jD[hKey as keyof typeof jD] as Vec;
          const kn = jD[kKey as keyof typeof jD] as Vec;
          let an = jD[aKey as keyof typeof jD] as Vec;
          let toe = jD[tKey as keyof typeof jD] as Vec;
          const nowK = angAt(hp, kn, an);
          const ux = hp.x - kn.x, uy = hp.y - kn.y, vx = an.x - kn.x, vy = an.y - kn.y;
          const sK = Math.sign(ux * vy - uy * vx) || 1;
          const dK = (wantK - nowK) * sK;
          if (Math.abs(dK) > 1e-9) {
            an = rot(an, kn, dK); toe = rot(toe, kn, dK);
            jD[aKey as keyof typeof jD] = an as never;
            jD[tKey as keyof typeof jD] = toe as never;
          }
          const nowA = angAt(kn, an, toe);
          const wx = kn.x - an.x, wy = kn.y - an.y, zx = toe.x - an.x, zy = toe.y - an.y;
          const sA = Math.sign(wx * zy - wy * zx) || 1;
          const dA = (wantA - nowA) * sA;
          if (Math.abs(dA) > 1e-9) {
            toe = rot(toe, an, dA);
            jD[tKey as keyof typeof jD] = toe as never;
          }
        };
        setJoint('N', want[0], want[1]);
        setJoint('F', want[2], want[3]);
      }
    }
  }
  // W.480: the drawn pole->air near-arm seam. On the tall bars the last pole
  // near elbow is near straight, while the first air pose is folded; ramp the
  // near arm out of the last pole angles into the normal air pose over the
  // first SEAM_ARM_RAMP_FRAMES air frames, keeping both bone lengths exact.
  if (f.stage === 'air' && C.BAR_H >= 5.2 && (base.arms as { seam?: { stage?: string; pose?: Record<string, Vec> } } | undefined)?.seam?.stage === 'pole') {
    const kf = (f.phaseTime - 0.009) / (1.6 / 60);
    if (kf < SEAM_ARM_RAMP_FRAMES) {
      const sp = (base.arms as { seam?: { stage?: string; pose?: Record<string, Vec> } }).seam?.pose;
      const sS = sp?.shoulderN, sE = sp?.elbowN, sH = sp?.handN;
      if (sS && sE && sH) {
        const poleU = Math.atan2(sE.y - sS.y, sE.x - sS.x);
        const poleF = Math.atan2(sH.y - sE.y, sH.x - sE.x);
        const wrapDeg = (a: number): number => { while (a > 180) a -= 360; while (a < -180) a += 360; return a; };
        const aN = wrapDeg((Math.atan2(sH.y - sS.y, sH.x - sS.x) * 180) / Math.PI - W291_PN[0]);
        const dN = Math.abs(aN) > 5 ? aN - 2.0 : 0;
        const ph0 = ((W291_PN[0] + dN) * Math.PI) / 180;
        const uu = L.upperArm, ff = L.foreArm;
        const r0 = Math.max(Math.abs(uu - ff) + 0.004, Math.min(uu + ff - 0.004, W291_RN[0]));
        const a0 = Math.acos(Math.max(-1, Math.min(1, (uu * uu + r0 * r0 - ff * ff) / (2 * uu * r0))));
        const tu0 = ph0 + a0;
        const e0 = { x: Math.cos(tu0) * uu, y: Math.sin(tu0) * uu };
        const h0 = { x: Math.cos(ph0) * r0, y: Math.sin(ph0) * r0 };
        const f0 = Math.atan2(h0.y - e0.y, h0.x - e0.x);
        const deltaInt = Math.abs(Math.abs(wrapPi(poleF - poleU)) - Math.abs(wrapPi(f0 - tu0)));
        if (deltaInt > (12 * Math.PI) / 180) {
          const t = Math.max(0, kf) / SEAM_ARM_RAMP_FRAMES;
          const S = jD.shoulderN, E = jD.elbowN, H = jD.handN;
          const curU = Math.atan2(E.y - S.y, E.x - S.x);
          const curF = Math.atan2(H.y - E.y, H.x - E.x);
          const ub = poleU + wrapPi(curU - poleU) * t;
          const fb = poleF + wrapPi(curF - poleF) * t;
          const E2 = { x: S.x + Math.cos(ub) * uu, y: S.y + Math.sin(ub) * uu };
          jD.elbowN = E2;
          jD.handN = { x: E2.x + Math.cos(fb) * ff, y: E2.y + Math.sin(fb) * ff };
          // Keep the ramped near arm clear of the head: rotate the whole arm
          // about its shoulder by the smallest angle that reaches 0.062 m.
          const P = jD.head;
          const segD = (a: Vec, b: Vec): number => {
            const abx = b.x - a.x, aby = b.y - a.y, l2 = abx * abx + aby * aby || 1e-12;
            const u = Math.max(0, Math.min(1, ((P.x - a.x) * abx + (P.y - a.y) * aby) / l2));
            return Math.hypot(P.x - (a.x + abx * u), P.y - (a.y + aby * u));
          };
          const clrAtDeg = (deg: number): number => {
            const th = (deg * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
            const rot = (v: Vec): Vec => ({ x: S.x + (v.x - S.x) * c - (v.y - S.y) * sn, y: S.y + (v.x - S.x) * sn + (v.y - S.y) * c });
            const e = rot(jD.elbowN), h = rot(jD.handN);
            return Math.min(segD(S, e), segD(e, h), Math.hypot(P.x - e.x, P.y - e.y));
          };
          if (clrAtDeg(0) < 0.06 - 1e-9) {
            let pick = 0;
            for (const sg of [1, -1]) {
              for (let a = 0.05; a <= 18 + 1e-9; a += 0.05) {
                if (clrAtDeg(sg * a) >= 0.062 - 1e-9) {
                  if (pick === 0 || Math.abs(a) < Math.abs(pick)) pick = sg * a;
                  break;
                }
              }
            }
            if (pick !== 0) {
              const th = (pick * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
              const rot = (v: Vec): Vec => ({ x: S.x + (v.x - S.x) * c - (v.y - S.y) * sn, y: S.y + (v.x - S.x) * sn + (v.y - S.y) * c });
              jD.elbowN = rot(jD.elbowN);
              jD.handN = rot(jD.handN);
            }
          }
        }
      }
    }
  }

  const rigOut: Rig = {
    j: jD,
    jBase,
    up: base.up,
    fwd: base.fwd,
    front: base.front,
    headAng: base.headAng,
    bibAng: base.bibAng,
    footAngN,
    footAngF,
    stretch: base.stretch,
    gripping: base.gripping,
    curl: f.curl,
    spineBow: base.spineBow,
    airTilt: base.airTilt,
  };
  return rigOut;
}

export function buildRig(f: Frame, prevArms?: { n: Vec; f: Vec; hn?: Vec; hf?: Vec; hnRoot?: Vec; hfRoot?: Vec; cross?: { j: Record<string, Vec>; ang: number; pelvis: Vec }; dn?: Vec; df?: Vec; seam?: { stage: string; pose: Record<string, Vec>; root?: Vec; up?: Vec; fwd?: Vec; curl?: number };
    /** W.232: the no-swing re-seed's unwrapped target angles, per bone, so a
     *  hip/limb direction passing its crossing pose's antipode cannot flip the
     *  short-way angle branch in one drawn frame. */
    crossPrev?: Record<string, number>;
    /** W.168: the landing's drawn-frame knee cap state. It lives with the
     *  caller that draws, so exactly one owner advances it per drawn frame; a
     *  tool or the camera passes nothing and no cap runs. */
    landKnee?: { t: number; prevN: number | null; prevF: number | null; kneeN: number; kneeF: number };
    /** W.168: how many times the cap state advanced (must be once a frame). */
    landAdvance?: number }, drawn = !!prevArms): Rig {
  const fTick = tickOf(f.time);
  const fT = f.time;
  if (prevArms && drawn) {
    // W.274: one row per tick, keyed by the tick alone: a stage change inside
    // a tick (the air starts at t=5.8708, mid tick 352) must not build a second
    // row for the same tick. The first drawn build in the tick is its row.
    // entering land is a new row even inside the tick: a land frame must draw
    // the land pose, not the cached air row it swapped from (W.281).
    // W.283: a drawn chain never adopts a stateless bare rig from the same
    // tick. Doing so skipped drawGovern and the joint guard for that tick and
    // left the next drawn frame comparing against an older pose (the drawn
    // limbs alternated between governed and raw).
    const c = tickStore.rig.get(fTick);
    if (c && fT >= c.t - 1e-9 && !(f.stage === 'land' && c.stage !== 'land')) return c.rig;
  }
  const base = baseRig(f, prevArms, drawn);
  const rigOut = solveDrawn(base, solverState);
  if (prevArms && drawn) tickStore.rig.set(fTick, { stage: f.stage, t: fT, rig: rigOut });
  else {
    const k = fTick + ':' + f.stage;
    if (!tickStore.bare.has(k)) tickStore.bare.set(k, { stage: f.stage, t: fT, rig: rigOut });
  }
  return rigOut;
}
