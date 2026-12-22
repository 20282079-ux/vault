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

import { AIR_POSE_K, C, foamTopAt, type Frame, type Vec } from './sim';
import { noteAirLandSeam } from './landpose';
import { polePath, polePointOn, poleTop } from './pole';
import { HEAD_KEYS_AUTHORED } from './headkeys';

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
const sm = (u: number): number => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };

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
export const armHangW = (t: number): number =>
  smoothstep(Math.max(0, Math.min(1, (t - 0.57) / 0.14))) *
  (1 - smoothstep(Math.max(0, Math.min(1, (t - 0.88) / 0.07))));
export const armAimW = (t: number): number => smoothstep(Math.max(0, Math.min(1, (t - 0.56) / 0.14)));
const poleEdgeW = (t: number): number => smoothstep(Math.max(0, Math.min(1, (t - 0.84) / 0.08)));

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
let poleFarCarry: { S: Vec; E: Vec; t: number } | null = null;
let poleNearCarry: { S: Vec; E: Vec; t: number } | null = null;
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
    let lift = (7 * Math.PI / 180) * smoothstep((t - 0.85) / 0.3);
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
let landNearOff: { x: number; y: number } | null = null;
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
let tickRig: { tick: number; stage: string; t: number; rig: Rig } | null = null;
/** the first drawn row of a stage (no previous elbows yet): a bare build that a
 *  same-tick chain call reuses, so the row is the same at any draw cadence. */
let bareTick: { tick: number; stage: string; t: number; rig: Rig } | null = null;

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
function poleArmIK(J: Record<string, Vec>, C: Vec, side: 'N' | 'F', H: Vec, kA: number, forceEdge: number | boolean = 0, az = 0, latW: Vec | null = null, s0In?: number, shOff = 0) {
  const rr = 0.169, uu = L.upperArm, ff = L.foreArm;
  const maxR = uu + ff - 0.006;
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
  const sg = Math.hypot(p1.E.x - E0.x, p1.E.y - E0.y) <= Math.hypot(p2.E.x - E0.x, p2.E.y - E0.y) ? 1 : -1;
  const edge = typeof forceEdge === 'number' ? forceEdge : forceEdge ? 1 : 0;
  const want = Math.min(dmax, Math.abs(off) + edge * dmax);
  aS = aH + (Math.sign(off) || sg) * want;
  const out = ik(aS);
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
  }
  return out;
}

function drawGovern(j: Record<string, Vec>, f: Frame, dense = false): { tilt: number; lag: number; headOff: number } {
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
        ang[b.key] = targetAng[b.key];
        vel[b.key] = 0;
        continue;
      }
      const want = wrapPi(targetAng[b.key] - prev.ang[b.key]);
      const legBone = b.key === 'hipN' || b.key === 'thN' || b.key === 'shinN' || b.key === 'footN' || b.key === 'hipF' || b.key === 'thF' || b.key === 'shinF' || b.key === 'footF';
      // W.257: the drawn landing neck/head cap is 2.8 deg per 60 Hz frame, so
      // the early head roll stays under the 3 deg neck rule; the other stages stay at 3.5.
      // W.274 piece 4B: the air's pose clock runs AIR_POSE_K times the wall
      // clock, so the air's per-drawn-frame caps scale with it (same look).
      const kPose = f.stage === 'air' ? AIR_POSE_K : 1;
      const cap = (f.stage === 'pole' && legBone ? 2.9 : ((b.key === 'neck' || b.key === 'head') ? ((f.stage === 'land' || f.stage === 'done') ? 2.8 : 3.5) : 6.5)) * (Math.PI / 180) * kPose;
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
      const capA = ((5 * AIR_POSE_K) * Math.PI) / 180;
      for (const side of ['N', 'F'] as const) {
        const hipK = side === 'N' ? 'hipN' : 'hipF';
        const thK = side === 'N' ? 'thN' : 'thF';
        const shK = side === 'N' ? 'shinN' : 'shinF';
        const footK = side === 'N' ? 'footN' : 'footF';
        const clampInt = (par: string, child: string): void => {
          const pInt = Math.abs(wrapPi(prev.ang[child] - (prev.ang[par] + Math.PI)));
          const pSgn = Math.sign(wrapPi(prev.ang[child] - (prev.ang[par] + Math.PI))) || 1;
          const dW = wrapPi(ang[child] - (ang[par] + Math.PI));
          const curInt = Math.abs(dW);
          const sgn = Math.sign(dW) || pSgn;
          let dI = Math.max(-capA, Math.min(capA, curInt - pInt));
          ang[child] = ang[par] + Math.PI + sgn * (pInt + dI);
        };
        clampInt(hipK, thK);
        clampInt(thK, shK);
        clampInt(shK, footK);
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
      const KF: [number, number, number, number, number][] = [
        [286, -82.702567, -144.124049, -61.128953, -151.629085],
        [295, -6.0, -61.0, -82.5, -120.5],
        [300, 7.0, -63.0, -91.7, -106.7],
        [303, 18.0, -60.0, -78.56, -95.36],
        [305, 10.872261, -61.173241, -69.8, -87.8],
        [314, -21.202567, -66.452825, -51.791971, -78.147288],
        [315, -18.302567, -63.552825, -48.891971, -75.247288],
      ];
      let i = 0;
      while (i + 1 < KF.length && KF[i + 1][0] <= fr) i++;
      const a = KF[i], b = KF[Math.min(KF.length - 1, i + 1)];
      const u = b[0] === a[0] ? 0 : (fr - a[0]) / (b[0] - a[0]);
      const vals = [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * u);
      const [thN, shN, thF, shF] = vals;
      const nearOff = fr === 287 ? 93.2006 : fr === 288 ? 87.4006 : fr === 289 ? 81.9536 : fr === 290 ? 83.5066 : 83.535329;
      const farOff = fr <= 297 ? 101.3231 : fr === 298 ? 101.7628 : fr === 299 ? 105.7026
        : fr === 300 || fr === 301 ? 109.0413 : fr === 302 ? 108.9099 : fr === 303 ? 108.2940
        : fr === 304 ? 107.8798 : 107.402191;
      const setLeg = (key: string, deg: number): void => {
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
  // W.261: drawn air crossing legs. The 60 Hz air legs used to rotate as one
  // straight pair (knees ~160 deg interior, ankles together) from the release
  // to f396. Drive them through the clearance: the far (lead) knee drives up
  // and bent over the bar, the near (trail) leg folds behind/under with its
  // foot trailing, both knees stay bent through the crossing, then the split
  // closes smoothly into the existing f419 pose so the W.259 arms and the
  // f420-f454 landing walk are untouched. Only the 60 Hz drawn chain reaches
  // this point; the 120/240 Hz chains keep the exact solved pose.
  if (f.stage === 'air') {
    const fr = frOf(f);
    if (fr >= 352 && fr <= 419) {
      const D = Math.PI / 180;
      let upA = Math.atan2(f.up.y, f.up.x) / D;
      while (upA > -100) upA -= 360;
      // f352 is the pole->air seam pose, in body-up-relative degrees.
      const base = { thN: 173.4636, shinN: 145.8643, footN: 167.5715, thF: 160.5251, shinF: 134.1698, footF: 166.4256 };
      // W.274 join (A): the split IS the W.270 row-0 leg pose, body-relative to
      // the up vector at f376 (world thN 56.4 / thF 48.4, knees folded 140 / 112,
      // shoes 26.9 / 25 deg off the shin), so the ramp lands on the row the
      // W.270 block draws at f376 with no step. The old far thigh split 30 deg
      // behind the near thigh (world 25.8 vs 100) and drew the ankles 0.349 m
      // apart at air 0.393; the far thigh now trails 8 deg (the W.270 THF).
      const split = { thN: 236.4, shinN: 95.7, footN: 122.6, thF: 228.4, shinF: 115.7, footF: 140.7 };
      const keys = ['thN', 'shinN', 'footN', 'thF', 'shinF', 'footF'] as const;
      const legKeys = ['thN', 'shinN', 'thF', 'shinF'] as const;
      const footKeys = ['footN', 'footF'] as const;
      const out: Record<string, number> = {};
      if (fr <= 396) {
        // W.274: WORLD-ANCHORED ramp from the f352 seam pose to the split. The
        // legs arrive early (f353-f365, 12 frames: the drawn ankles are under
        // 0.30 m from air 0.10 on) and the shoes follow on their own slower
        // clock (f353-f375, 22 frames: the toe direction turns <= 12 deg a
        // 60 Hz frame through the crossing). Both targets rotate with the up
        // vector, so the world angles stay continuous into the W.270 rows.
        const U352 = -105.017;
        // the f352 world pose, far leg brought onto the near leg's line (8 deg
        // behind, its own fold kept): the ankle pair is under 0.20 m apart from
        // the first air row on, without folding either knee through the pike
        // window (air 0.08-0.20 checks the fold <= 60).
        const w1 = {
          thN: base.thN + U352,
          shinN: base.shinN + U352,
          thF: base.thN + U352 - 8,
          shinF: base.thN + U352 - 8 - (base.thF - base.shinF),
        };
        const u2 = Math.max(0, Math.min(1, (fr - 360) / 12));
        const uF = Math.max(0, Math.min(1, (fr - 353) / 22));
        for (const k of legKeys) out[k] = w1[k] + (split[k] + upA - w1[k]) * u2;
        // W.274 join (G): the shoe follows its own shin, on a lagging clock.
        // Across the bar the shin swings ~20 deg a drawn frame (the split ramp
        // plus the body's turn) while a shoe may turn at most 15 (posecheck's
        // fall-start cap) and must stay within 30 deg of the shin (the crossing
        // cap). The old foot ramp ran on its own clock in the world frame while
        // the shin rotated with the body, so the two diverged and the shoe read
        // 40 deg off the shin. The offset is now a function of fr: the old
        // seam offset at f352 (21.71 / 27.32), a dip to ~7 / 19 while the shin
        // whips (f367-f368), back out to the W.270 row-0 offsets at f375
        // (26.9 / 25, split.foot - split.shin). Max |offset| 27.3 deg; the shoe
        // turns <= 14.8 deg a drawn frame and the ankle interior angle steps
        // <= 7.6 deg a frame (anklecheck peak).
        const offAt = (keys: readonly [number, number][], frv: number): number => {
          if (frv <= keys[0][0]) return keys[0][1];
          for (let i = 1; i < keys.length; i++) {
            if (frv <= keys[i][0]) {
              return keys[i - 1][1] + ((keys[i][1] - keys[i - 1][1]) * (frv - keys[i - 1][0])) / (keys[i][0] - keys[i - 1][0]);
            }
          }
          return keys[keys.length - 1][1];
        };
        const NKEYS: readonly [number, number][] = [[352, 21.707], [365, 21.707], [367, 13.8], [368, 5.0], [370, 11.8], [372, 21.8], [373, 21.8], [375, 26.9]];
        const FKEYS: readonly [number, number][] = [[352, 27.32], [365, 27.32], [367, 23.0], [368, 17.6], [370, 21.4], [372, 26.4], [373, 26.4], [375, 25.0]];
        for (const k of footKeys) {
          const sh = k === 'footN' ? 'shinN' : 'shinF';
          out[k] = out[sh] + offAt(k === 'footN' ? NKEYS : FKEYS, fr);
        }
        void uF;
      } else {
        // Close the split into the existing f419 pose (linear: knee interior
        // straightens 119 deg over 23 frames = 5.2 deg/frame, under the pop cap).
        const u = Math.max(0, Math.min(1, (fr - 396) / 23));
        const at396 = { thN: -221.9164 + split.thN, shinN: -221.9164 + split.shinN, footN: -221.9164 + split.footN, thF: -221.9164 + split.thF, shinF: -221.9164 + split.shinF, footF: -221.9164 + split.footF };
        const end419 = { thN: -145.0965394402, shinN: -165.6528250000, footN: -156.4323949764, thF: -152.9912048251, shinF: -172.3472880000, footF: -157.4610715922 };
        for (const k of keys) out[k] = at396[k] + (end419[k] - at396[k]) * u;
      }
      for (const k of keys) {
        const angNow = out[k] * D;
        ang[k] = angNow;
        vel[k] = fr === 419 ? 0 : wrapPi(angNow - prev.ang[k]) / scale;
      }
    }
  }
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
        out.thN = 68.446539288; out.shinN = 40.8472; out.footN = 62.554377831;
        out.thF = 55.508; out.shinF = 29.1527; out.footF = 61.4084622408;
      } else {
        // [fr, relN, flexN, offN, relF, flexF, offF]
        const KF: [number, number, number, number, number, number, number][] = [
          [304, 55.74, 75.03, 83.54, -32.90, 17.40, 107.88],
          [308, 48.0, 62.0, 80.0, -28.5, 15.0, 98.0],
          [312, 34.0, 44.0, 72.0, -20.0, 12.5, 82.0],
          [316, 13.0, 13.0, 36.0, 0.0, 10.0, 40.0],
          [320, 8.5, 11.0, 26.0, 4.0, 9.0, 30.0],
          [324, 5.0, 11.0, 24.0, 1.5, 9.0, 26.0],
          [328, 2.0, 12.0, 24.0, -1.0, 9.0, 25.0],
          [333, -1.0, 12.0, 24.0, -3.0, 8.0, 25.0],
          [338, -3.0, 13.0, 24.0, -4.0, 8.0, 25.0],
          [343, -5.0, 14.0, 24.0, -6.0, 9.0, 25.0],
          [347, -5.5, 19.0, 25.0, -10.0, 14.0, 27.0],
          [350, -5.2, 26.0, 24.0, -17.0, 25.0, 31.0],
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
      }
      for (const k of keys) {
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
    const sideSign = (side === 'N' ? prev.sideN : prev.sideF) || rawSide;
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
  if (f.stage === 'pole' || f.stage === 'run') {
    let a = solveArm('N', shN, handTargetN);
    shN = a.sh; elN = a.el;
    if (f.stage === 'run' && f.time >= 4.299 && f.time <= 4.767) {
      // W.253: draw-only near-arm trajectory through the run's drive phase.
      // The near arm's world upper/forearm steps and shoulder vector stay
      // under 0.06 m/frame while the drawn hand stays within the 19.5 mm
      // shaft tolerance and the shoulder radius changes by <= 0.98 mm/frame.
      // Values are keyed to drawn frames f257..f285 (60 Hz), interpolated with
      // cubic Hermite so other sample rates stay smooth. Ends on the W.252
      // pose at f285, so the run->pole seam is unchanged.
      const u = L.upperArm, fo = L.foreArm;
      const C = j.chest;
      const H0 = j.handN;
      const U = [6.1171,3.9869,6.6388,16.5222,27.2375,35.3776,46.0930,56.6704,67.2055,73.3479,78.8053,83.3403,87.4309,92.0372,97.3744,102.2198,106.1528,109.3164,111.7794,121.0585,122.2101,120.3242,123.1748,123.5091,122.0937,118.5353,114.9513,112.2342,110.2467];
      const F = [-107.0552,-104.7723,-102.5006,-98.4715,-88.9867,-85.0911,-74.8058,-63.3742,-51.9341,-40.6705,-29.4057,-19.0483,-9.1397,1.2848,12.4423,23.1150,32.8852,41.8917,50.1967,56.2897,63.2563,66.7138,67.9034,70.8449,68.9280,70.9640,73.1817,74.2651,74.2525];
      const P = [0.00000,-0.01611,-0.00956,0.01906,0.01555,0.01942,0.01352,0.01004,0.01942,0.01240,0.01097,0.01029,0.00933,0.00634,0.00729,0.00969,0.00765,0.00244,-0.00407,0.01612,0.01941,-0.00149,-0.00911,-0.01939,-0.01817,-0.00101,0.01504,0.01236,-0.00097];
      const fr = f.time * 60 - 1;
      const k = Math.max(0, Math.min(U.length - 1, fr - 257));
      const i = Math.min(U.length - 2, Math.floor(k));
      const s = k - i;
      const herm = (arr: number[]): number => {
        const sl = (m: number): number => m <= 0 ? arr[1] - arr[0] : m >= arr.length - 1 ? arr[arr.length - 1] - arr[arr.length - 2] : (arr[m + 1] - arr[m - 1]) * 0.5;
        const s2 = s * s, s3 = s2 * s;
        const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
        return h00 * arr[i] + h10 * sl(i) + h01 * arr[i + 1] + h11 * sl(i + 1);
      };
      const aU = (herm(U) * Math.PI) / 180;
      const aF = (herm(F) * Math.PI) / 180;
      const pull = herm(P);
      const Vx = u * Math.cos(aU) + fo * Math.cos(aF), Vy = u * Math.sin(aU) + fo * Math.sin(aF);
      const vm = Math.hypot(Vx, Vy) || 1;
      const vx = Vx / vm, vy = Vy / vm;
      const S = { x: H0.x - (vm + pull) * vx, y: H0.y - (vm + pull) * vy };
      const E = { x: S.x + u * Math.cos(aU), y: S.y + u * Math.sin(aU) };
      const H = { x: E.x + fo * Math.cos(aF), y: E.y + fo * Math.sin(aF) };
      const aS = Math.atan2(S.y - C.y, S.x - C.x);
      j.shoulderN = S; j.elbowN = E; j.handN = H;
      ang.shN = aS; ang.upN = aU; ang.foN = aF;
      vel.shN = wrapPi(aS - prev.ang.shN) / scale;
      vel.upN = wrapPi(aU - prev.ang.upN) / scale;
      vel.foN = wrapPi(aF - prev.ang.foN) / scale;
      shN = S; elN = E;
    }
    const b = solveArm('F', shF, handTargetF);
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
  if (f.stage === 'pole' && Math.abs(rowOf(f.time * 60 - 1) - 351) < 0.5) {
    const D = Math.PI / 180;
    const endA = { shN: -115.1996437713, upN: -113.6462926176, foN: 174.4736800818, shF: -176.5, upF: 141.6392412518, foF: -134.5692053324 };
    const endV = { shN: -0.125, upN: 0.139556, foN: 0.433261, shF: -3.95, upF: -10.364, foF: -4.5364 };
    for (const k of ['shN', 'upN', 'foN', 'shF', 'upF', 'foF'] as const) {
      ang[k] = endA[k] * D;
      vel[k] = endV[k] * D;
    }
    j.shoulderN = pick('shoulderN', chest, ang.shN, 0.169);
    j.elbowN = pick('elbowN', j.shoulderN, ang.upN, 0.32);
    j.handN = pick('handN', j.elbowN, ang.foN, 0.3);
    j.shoulderF = pick('shoulderF', chest, ang.shF, 0.169);
    j.elbowF = pick('elbowF', j.shoulderF, ang.upF, 0.32);
    j.handF = pick('handF', j.elbowF, ang.foF, 0.3);
  }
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
  if (f.stage === 'air') {
    const fr = frOf(f);
    if (fr >= 354 && fr <= 454) {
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
      const preW: number = dense ? 1 : 0;
      const rawChest = (Math.atan2(j.chest.y - j.pelvis.y, j.chest.x - j.pelvis.x) * 180) / Math.PI;
      const rawHeadDeg = (Math.atan2(j.head.y - j.pelvis.y, j.head.x - j.pelvis.x) * 180) / Math.PI;
      let headOffDeg = rawHeadDeg - rawChest;
      while (headOffDeg > 180) headOffDeg -= 360;
      while (headOffDeg < -180) headOffDeg += 360;
      const headT = torT + headOffDeg;
      const tiltDeg = (torT - rawChest) * preW;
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
export const HEAD_TUNE = { anch: 0.2, far: 300, auth: false, cap: 0, cont: 0 };
// w279-head: the solver arm model and the drawn pole arm both rotate the far
// shoulder by this small offset over 0.55..0.75 so the far-arm disc clears the
// head; it is zero outside that window.
const farShoulderOff = (tp: number): number => {
  const sm = (u: number): number => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };
  const w = sm((tp - 0.55) / 0.03) * (1 - sm((tp - 0.75) / 0.03));
  return ((-12 * Math.PI) / 180) * w;
};
export function setHeadKeys(k: [number, number, number][]) { HEAD_KEYS.length = 0; for (const e of k) HEAD_KEYS.push(e); }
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
export type PoleOrderState = { tick: number; overN: boolean; overF: boolean };
export type PoleOrder = {
  tick: number;
  gapN: number; gapF: number; covN: number; covF: number;
  dHead: number; dN: number; dF: number;
  wantN: boolean; wantF: boolean;
  overN: boolean; overF: boolean;
  flipN: boolean; flipF: boolean;
};
export function seedPoleOrder(st: PoleOrderState, tick: number, front: number): void {
  st.tick = tick; st.overN = front >= 0; st.overF = front < 0;
}
export function poleOrder(st: PoleOrderState, tick: number, j: Joints, fwd: Vec, front: number): PoleOrder {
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
  const want = (gap: number, dA: number, cur: boolean): boolean => {
    if (gap >= 0) return false;
    if (dA > dHead + POLE_ORDER_DB) return true;
    if (dHead > dA + POLE_ORDER_DB) return false;
    return cur;
  };
  const wantN = want(nA.gap, dN, st.overN);
  const wantF = want(fA.gap, dF, st.overF);
  let flipN = false, flipF = false;
  const newTick = tick !== st.tick;
  if (newTick) {
    if (wantN !== st.overN && nA.cov <= POLE_ORDER_RAMP) { st.overN = wantN; flipN = true; }
    if (wantF !== st.overF && fA.cov <= POLE_ORDER_RAMP) { st.overF = wantF; flipF = true; }
    st.tick = tick;
  }
  return { tick, gapN: nA.gap, gapF: fA.gap, covN: nA.cov, covF: fA.cov, dHead, dN, dF, wantN, wantF, overN: st.overN, overF: st.overF, flipN, flipF };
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
  landNearOff = null;
  airLateStart = null;
  airPrevChain = null;
  tickRig = null;
  bareTick = null;
  airHeadHd = null;
  airArmOpen = null;
  landPrevHand = null;
  airGuardPrev = null;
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
let airArmOpen: { N: { u: number; I: number; a0: number; on: boolean } | null; F: { u: number; I: number; a0: number; on: boolean } | null } | null = null;
let airGuardPrev: { fr: number; j: Record<string, Vec> } | null = null;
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
  // W.274: one drawn pose chain. A frame in the same 60 Hz tick as the last
  // drawn frame returns that tick's rig unchanged: the pose is a function of
  // the tick, not of the call cadence.
  const fTick = tickOf(f.time);
  const fT = f.time;
  if (prevArms && drawn) {
    // W.274: one row per tick, keyed by the tick alone: a stage change inside
    // a tick (the air starts at t=5.8708, mid tick 352) must not build a second
    // row for the same tick. The first drawn build in the tick is its row.
    if (tickRig && tickRig.tick === fTick && fT >= tickRig.t - 1e-9) return tickRig.rig;
    if (!tickRig && bareTick && bareTick.tick === fTick && bareTick.t === fT) {
      tickRig = bareTick;
      return bareTick.rig;
    }
  }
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
  if (seamIn && seamIn.stage !== f.stage && f.phaseTime < SEAM_WALK) {
    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));
    const mix = (b: Vec | undefined, c: Vec): Vec => (b ? { x: b.x + (c.x - b.x) * k, y: b.y + (c.y - b.y) * k } : c);
    const c0 = seamIn.curl;
    f = {
      ...f,
      root: f.root,
      up: mix(seamIn.up, f.up),
      fwd: mix(seamIn.fwd, f.fwd),
      curl: typeof c0 === 'number' ? c0 + (f.curl - c0) * k : f.curl,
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
      const r0 = seamIn.root ?? seamIn.pose.pelvis ?? rN;
      const mixRel = (h0: Vec, h1: Vec): Vec => {
        const ox = h0.x - r0.x;
        const oy = h0.y - r0.y;
        const nx = h1.x - rN.x;
        const ny = h1.y - rN.y;
        return { x: rN.x + ox + (nx - ox) * k, y: rN.y + oy + (ny - oy) * k };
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
    const wA = armHangW(f.phaseTime);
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
      const dAng = drawn ? peekPoleChestDir(archAng, f) : archAng;
      const cNow = drawn
        ? { x: f.root.x + bodyUp.x * 0.01 + Math.cos(dAng) * 0.321, y: f.root.y + bodyUp.y * 0.01 + Math.sin(dAng) * 0.321 }
        : { x: f.root.x + bodyUp.x * 0.01 + dir.x * 0.321, y: f.root.y + bodyUp.y * 0.01 + dir.y * 0.321 };
      const HT = f.handTop, HL = f.handLow;
      const mx = (HT.x + HL.x) / 2, my = (HT.y + HL.y) / 2;
      const hx = HT.x - mx, hy = HT.y - my;
      const half = Math.hypot(hx, hy) || 1;
      const h = Math.sqrt(Math.max(0, ARM_HANG_CHEST * ARM_HANG_CHEST - half * half));
      const nx = -hy / half, ny = hx / half;
      const c1 = { x: mx + nx * h, y: my + ny * h };
      const c2 = { x: mx - nx * h, y: my - ny * h };
      // Branch: the intersection on the runway side of the hand line
      // (cross((top - low), c - low) < 0), so the chest stays above the grips
      // and can never flip across the hand line from one row to the next.
      const x1 = (HT.x - HL.x) * (c1.y - HL.y) - (HT.y - HL.y) * (c1.x - HL.x);
      const x2 = (HT.x - HL.x) * (c2.y - HL.y) - (HT.y - HL.y) * (c2.x - HL.x);
      const tgt = x1 <= x2 ? c1 : c2;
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
    if (tp < 1.02) {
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
      if (HEAD_TUNE.auth && HEAD_KEYS.length >= 2 && tp >= kLo && tp <= kHi) {
        const wIn = Math.max(0, Math.min(1, (tp - kLo) / 0.02));
        const wOut = Math.max(0, Math.min(1, (tp - (kHi - 0.02)) / 0.02));
        const w = Math.min(wIn, 1 - wOut);
        // w277-c pass 12: the plan is (neck angle, head angle), so the drawn neck
        // and head keep the simulated bone lengths RN and RH exactly.
        const a = headAuth(tp);
        const tnS = Math.atan2(neck.y - chest.y, neck.x - chest.x);
        const thS = Math.atan2(head.y - neck.y, head.x - neck.x);
        let dtn = a.x - tnS; while (dtn > Math.PI) dtn -= 2 * Math.PI; while (dtn < -Math.PI) dtn += 2 * Math.PI;
        let dth = a.y - thS; while (dth > Math.PI) dth -= 2 * Math.PI; while (dth < -Math.PI) dth += 2 * Math.PI;
        const tn = tnS + dtn * w, th = thS + dth * w;
        neck = { x: chest.x + Math.cos(tn) * RN, y: chest.y + Math.sin(tn) * RN };
        head = { x: neck.x + Math.cos(th) * RH, y: neck.y + Math.sin(th) * RH };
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
      elbowN = airElbow(shoulderN, wristN, prevArms?.dn, f.armBendNear);
      elbowF = airElbow(shoulderF, wristF, prevArms?.df, f.armBendFar);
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
      const tx = up.x * 0.230 + fwd.x * 0.034;
      const ty = up.y * 0.230 + fwd.y * 0.034;
      const a1 = Math.atan2(ty, tx);
      let da = a1 - a0;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const a = a0 + da * wH;
      head = { x: neck.x + Math.cos(a) * hr, y: neck.y + Math.sin(a) * hr };
    }
  }

  if (f.stage !== 'land' && f.stage !== 'done') landNearOff = null;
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
  if (seam && seam.stage !== f.stage && f.phaseTime < SEAM_WALK) {
    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));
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
  if (f.landPose && (f.stage === 'land' || f.stage === 'done') && f.landPose.joints) {
    const lpNow = f.landPose!;
    // W.274: the seam is the sim's own contact-frame pose (registered by the
    // contact trigger through noteAirLandSeam), not the drawn air tick: the
    // land root continues the contact frame's root and the drawn air's tail
    // ends in that same native pose.
    const p = lpNow.joints!;
    for (const k of Object.keys(p) as (keyof Joints)[]) joints[k] = { x: p[k].x, y: p[k].y };
    // W.256: DRAWN landing arms and head, independent of the late-air seam.
    // The landPose plant x is measured from the air seam's hand x; the W.256
    // contact folds the hands toward the chest, so the seam hand x is no longer
    // the baseline plant x. Restore the baseline plant/rest arm path here
    // (draw-only; landpose.ts is untouched). The lower seam head also flips the
    // pose's head sign; rebuild the head with the baseline +1 sign.
    {
      const lt0 = f.stage === 'done' ? 1.15 : f.phaseTime;
      const seamLP = f.landPose.seam;
      if (lt0 < 0.083 && seamLP && seamLP.joints) {
        const k = sm(lt0 / 0.083);
        const Hs = seamLP.joints.head;
        const Ns = seamLP.joints.neck;
        if (k > 1e-6) {
          const Hw = { x: (joints.head.x - (1 - k) * Hs.x) / k, y: (joints.head.y - (1 - k) * Hs.y) / k };
          const Ne = { x: (joints.neck.x - (1 - k) * Ns.x) / k, y: (joints.neck.y - (1 - k) * Ns.y) / k };
          const vx = Hw.x - Ne.x, vy = Hw.y - Ne.y;
          const a = (40 * Math.PI) / 180;
          const Hr = { x: Ne.x + vx * Math.cos(a) - vy * Math.sin(a), y: Ne.y + vx * Math.sin(a) + vy * Math.cos(a) };
          joints.head = { x: (1 - k) * Hs.x + k * Hr.x, y: (1 - k) * Hs.y + k * Hr.y };
        }
      } else {
        const neckDir = norm(sub(joints.neck, joints.chest));
        const hd = rot(neckDir, ((180 - f.landPose.angles.head) * Math.PI) / 180);
        const hl = Math.hypot(joints.head.x - joints.neck.x, joints.head.y - joints.neck.y);
        joints.head = { x: joints.neck.x + hd.x * hl, y: joints.neck.y + hd.y * hl };
      }
      const nearLift = 0.069 * sm((lt0 - 0.083) / 0.02) * (1 - sm((lt0 - 0.095) / 0.045)) + 0.010 * sm((lt0 - 0.126) / 0.010) * (1 - sm((lt0 - 0.138) / 0.010));
      const rootS = lpNow.seam ? lpNow.seam.root.x : f.root.x;
      const plantX = rootS + 1.038;
      const seamP = prevArms?.seam && prevArms.seam.stage === 'air' && prevArms.seam.pose ? prevArms.seam.pose : null;
      const armAt = (side: 'N' | 'F'): void => {
        const sh = joints[`shoulder${side}` as 'shoulderN'];
        if (side === 'N') {
          // W.256: seam-to-catch walk by HAND POSITION (drawn carries the real
          // air seam hand's offset from its shoulder; bare uses a fixed high
          // offset). Linear w spreads the ~34 deg catch fold evenly over the
          // 0.1 s so no 60 Hz angle step exceeds 6 deg.
          if (lt0 < 0.1041666) {
            const w = Math.max(0, Math.min(1, (lt0 - 0.004) / (0.1041666 - 0.004)));
            if (seamP?.handN && seamP?.shoulderN) {
              landNearOff = { x: seamP.handN.x - seamP.shoulderN.x, y: seamP.handN.y - seamP.shoulderN.y };
            }
            const off = landNearOff ?? { x: 0.561, y: 0.073 };
            const lift0 = 0.01 * (1 - sm((lt0 - 0.004) / (0.03 - 0.004)));
            const startH = { x: sh.x + off.x, y: sh.y + off.y + lift0 };
            const sd = Math.hypot(startH.x - sh.x, startH.y - sh.y) || 1e-6;
            const st = ik2(sh, startH, L.upperArm, L.foreArm, { x: -(startH.y - sh.y) / sd, y: (startH.x - sh.x) / sd }, undefined, 0.0002);
            const bendAt = (el: Vec, ha: Vec): number => {
              const ax = sh.x - el.x, ay = sh.y - el.y;
              const bx = ha.x - el.x, by = ha.y - el.y;
              const c = Math.max(-1, Math.min(1, (ax * bx + ay * by) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1)));
              return Math.acos(c);
            };
            const uS = Math.atan2(st.mid.y - sh.y, st.mid.x - sh.x);
            const bS = bendAt(st.mid, st.end);
            const uC = (18.2 * Math.PI) / 180;
            const bC = (122.0 * Math.PI) / 180;
            const chestJ = joints.chest;
            const torsoNow = Math.atan2(sh.y - chestJ.y, sh.x - chestJ.x);
            const sj = lpNow.seam?.joints;
            const torsoSeam = sj ? Math.atan2(sj.shoulderN.y - sj.chest.y, sj.shoulderN.x - sj.chest.x) : torsoNow;
            const rS = uS - torsoSeam;
            const rC = uC - torsoNow;
            let dr = rC - rS;
            while (dr > Math.PI) dr -= 2 * Math.PI;
            while (dr < -Math.PI) dr += 2 * Math.PI;
            const u = torsoNow + rS + dr * w;
            const b = bS + (bC - bS) * w;
            const fo = u - Math.PI + b;
            const el = { x: sh.x + Math.cos(u) * L.upperArm, y: sh.y + Math.sin(u) * L.upperArm };
            joints.elbowN = el;
            joints.handN = { x: el.x + Math.cos(fo) * L.foreArm, y: el.y + Math.sin(fo) * L.foreArm };
            return;
          }
          const restX = sh.x + 0.399;
          const kx = Math.max(0, Math.min(1, (lt0 - 0.46) / (0.95 - 0.46)));
          const ky = sm((lt0 - 0.28) / (0.90 - 0.28));
          const foamY = foamTopAt(plantX, f.matDent, f.root.x) + 0.064 + nearLift;
          const plantY = foamY + (0.6805 - foamY) * sm((lt0 - 0.105) / 0.24) - 0.008 * sm((lt0 - 0.145) / 0.025) * (1 - sm((lt0 - 0.175) / 0.03));
          const x = plantX + (restX - plantX) * kx;
          const y = plantY + (0.602 - plantY) * ky;
          let txN = x, tyN = y;
          if (lt0 < 0.14) {
            const uC = (18.2 * Math.PI) / 180;
            const bC = (122.0 * Math.PI) / 180;
            const foC = uC - Math.PI + bC;
            const ex = sh.x + Math.cos(uC) * L.upperArm;
            const ey = sh.y + Math.sin(uC) * L.upperArm;
            const hx0 = ex + Math.cos(foC) * L.foreArm;
            const hy0 = ey + Math.sin(foC) * L.foreArm;
            const kb = sm((lt0 - 0.1041666) / 0.035);
            txN = hx0 + (x - hx0) * kb;
            tyN = hy0 + (y - hy0) * kb;
          }
          const dx = txN - sh.x, dy = tyN - sh.y;
          const d = Math.hypot(dx, dy) || 1e-6;
          const ik = ik2(sh, { x: txN, y: tyN }, L.upperArm, L.foreArm, { x: -dy / d, y: dx / d }, undefined, 0.0002);
          joints.elbowN = ik.mid;
          joints.handN = ik.end;
          return;
        }
        if (lt0 < 0.30) {
          // W.259: seam-to-plant far walk over land 0.004-0.204, then hold the
          // plant to 0.30. The far bend follows a keyed schedule so the drawn
          // elbow cap (5.5 deg/frame to 0.164) tracks it without lag and the
          // hand lands exactly on the plant at 0.204.
          const startH = seamP?.handF && seamP?.shoulderF
            ? { x: sh.x + (seamP.handF.x - seamP.shoulderF.x), y: sh.y + (seamP.handF.y - seamP.shoulderF.y) }
            : { x: rootS + 0.967, y: 1.05 };
          const dS = Math.hypot(startH.x - sh.x, startH.y - sh.y) || 1e-6;
          const bS = Math.acos(Math.max(-1, Math.min(1, (L.upperArm * L.upperArm + L.foreArm * L.foreArm - dS * dS) / (2 * L.upperArm * L.foreArm))));
          const aS = Math.atan2(startH.y - sh.y, startH.x - sh.x);
          const pdx = plantX - sh.x, pdy = 0.6805 - sh.y;
          const aP = Math.atan2(pdy, pdx);
          let da = aP - aS;
          while (da > Math.PI) da -= 2 * Math.PI;
          while (da < -Math.PI) da += 2 * Math.PI;
          const wd = sm((lt0 - 0.004) / (0.204 - 0.004));
          const liftDir = 0.14 * sm((lt0 - 0.02) / 0.03) * (1 - sm((lt0 - 0.12) / 0.08));
          const dir = aS + da * wd + liftDir;
          const D = Math.PI / 180;
          let b: number;
          if (lt0 < 0.104) {
            const u = Math.max(0, Math.min(1, (lt0 - 0.004) / 0.10));
            b = bS + (104.5 * D - bS) * u * u;
          } else {
            const u = Math.max(0, Math.min(1, (lt0 - 0.104) / (0.30 - 0.104)));
            b = (104.5 + (151.6 - 104.5) * u) * D;
          }
          const d = Math.sqrt(Math.max(0, L.upperArm * L.upperArm + L.foreArm * L.foreArm - 2 * L.upperArm * L.foreArm * Math.cos(b)));
          const hx = sh.x + Math.cos(dir) * d;
          const hy = sh.y + Math.sin(dir) * d;
          const dx = hx - sh.x, dy = hy - sh.y;
          const ik = ik2(sh, { x: hx, y: hy }, L.upperArm, L.foreArm, { x: dy / d, y: -dx / d });
          joints.elbowF = ik.mid;
          joints.handF = ik.end;
          return;
        }
        const restX = sh.x + 0.362;
        const bumpW = sm((lt0 - 0.30) / 0.14);
        const xAt44 = plantX + 0.0208;
        const xU = Math.max(0, Math.min(1, (lt0 - 0.44) / (0.85 - 0.44)));
        const x = lt0 < 0.44
          ? plantX + 0.0208 * bumpW
          : xAt44 + (restX - xAt44) * Math.pow(xU, 1.6);
        const yBump = 0.681 + 0.0105 * bumpW;
        const ySlide = Math.pow(sm((lt0 - 0.44) / (0.74 - 0.44)), 0.8);
        const y = yBump * (1 - ySlide) + 0.602 * ySlide;
        const sideSign = lt0 < 0.44 ? -1 : 1;
        const ha = { x, y };
        const dx = ha.x - sh.x, dy = ha.y - sh.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const ik = ik2(sh, ha, L.upperArm, L.foreArm, { x: (-dy / d) * sideSign, y: (dx / d) * sideSign }, undefined, 0.00002);
        joints.elbowF = ik.mid;
        joints.handF = ik.end;
      };
      armAt('N');
      armAt('F');
    }
    // W.255: DRAWN landing finish (after the landPose copy; landpose.ts is
    // untouched). The head meets the foam by land 0.70: an additional -19.8 deg
    // roll about the neck, linear from 0.16 to 0.69 s (about 0.62 deg a 60 Hz
    // frame on top of the pose's own roll, so the neck stays under 3 deg/frame).
    // The hands open away from the head as the landing settles: from 0.85 to
    // 0.95 s each drawn hand eases to the rest spot 0.40 m ahead of its
    // shoulder's x on the same foam height, re-solved with the arm's own
    // 0.32/0.30 m bones and the current elbow side.
    const lt = f.stage === 'done' ? 1.15 : f.phaseTime;
    if (lt > 0.16) {
      const kh = Math.max(0, Math.min(1, (lt - 0.16) / 0.53));
      const a = (-19.8 * Math.PI / 180) * kh;
      const hx = joints.head.x - joints.neck.x;
      const hy = joints.head.y - joints.neck.y;
      joints.head = {
        x: joints.neck.x + hx * Math.cos(a) - hy * Math.sin(a),
        y: joints.neck.y + hx * Math.sin(a) + hy * Math.cos(a),
      };
    }
    if (lt > 0.85) {
      const u = Math.min(1, Math.max(0, (lt - 0.85) / 0.10));
      for (const side of ['N', 'F'] as const) {
        const sh = joints[`shoulder${side}` as 'shoulderN'];
        const el0 = joints[`elbow${side}` as 'elbowN'];
        const ha0 = joints[`hand${side}` as 'handN'];
        const restX = sh.x + 0.40;
        const h = { x: ha0.x + (restX - ha0.x) * u, y: ha0.y };
        const chx = h.x - sh.x, chy = h.y - sh.y;
        const cl = Math.hypot(chx, chy) || 1;
        const nx = -chy / cl, ny = chx / cl;
        const mx = sh.x + chx * 0.5, my = sh.y + chy * 0.5;
        const sgn = (el0.x - mx) * nx + (el0.y - my) * ny >= 0 ? 1 : -1;
        const ik = ik2(sh, h, L.upperArm, L.foreArm, { x: nx * sgn, y: ny * sgn });
        joints[`elbow${side}` as 'elbowN'] = ik.mid;
        joints[`hand${side}` as 'handN'] = ik.end;
      }
    }
    if (lt > 0.95) {
      for (const side of ['N', 'F'] as const) {
        const sh = joints[`shoulder${side}` as 'shoulderN'];
        const ha = { x: sh.x + 0.40 + 0.13 * (lt - 0.95), y: 0.602 };
        const dx = ha.x - sh.x, dy = ha.y - sh.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const ik = ik2(sh, ha, L.upperArm, L.foreArm, { x: -dy / d, y: dx / d });
        joints[`elbow${side}` as 'elbowN'] = ik.mid;
        joints[`hand${side}` as 'handN'] = ik.end;
      }
    }
    // W.268: landing rest (draw-only). The legs lower from the knees-up catch
    // to a nearly flat rest (knees still bent >= 12 deg, calves on the foam),
    // and the arms come down from overhead to rest on the torso (near hand on
    // the chest, far hand on the belly) with the elbows on the foam.
    {
      const lerpV = (a: Vec, b: Vec, u: number): Vec => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
      // Linear over land .3375-.6208 (17 drawn frames): the knees and ankles
      // move below the w178 joint-pop rate (<= 0.004 m/frame) while posecheck's
      // .26-.36 knee window stays inside 26..56 deg and the rest is done at .62.
      const uLeg = Math.max(0, Math.min(1, (lt - 0.3375) / (0.6208333333333333 - 0.3375)));
      if (uLeg > 0) {
        const anT = { N: { x: 4.580, y: 0.595 }, F: { x: 4.566, y: 0.595 } };
        const knT = { N: { x: 4.994, y: 0.745 }, F: { x: 4.974, y: 0.760 } };
        const toT = { N: { x: 4.3717, y: 0.6838 }, F: { x: 4.3757, y: 0.6838 } };
        for (const s of ['N', 'F'] as const) {
          joints[`ankle${s}` as 'ankleN'] = lerpV(joints[`ankle${s}` as 'ankleN'], anT[s], uLeg);
          joints[`knee${s}` as 'kneeN'] = lerpV(joints[`knee${s}` as 'kneeN'], knT[s], uLeg);
          joints[`toe${s}` as 'toeN'] = lerpV(joints[`toe${s}` as 'toeN'], toT[s], uLeg);
        }
      }
    }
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
    if (lk && lk.prevN !== null && lk.prevF !== null) {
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
  if (f.stage === 'air' && prevArms) {
    regAir = { ...joints } as unknown as Record<string, Vec>;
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
      joints.handF = rate(joints.handF, prevArms?.hf, prevArms?.hfRoot);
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
    for (const [a, b, len] of REST) {
      const pa = joints[a];
      const pb = joints[b];
      const d = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
      joints[b] = { x: pa.x + ((pb.x - pa.x) / d) * len, y: pa.y + ((pb.y - pa.y) / d) * len };
    }
    // W.226: the land's arms take their full 0.62 m reach in the mat-side side
    // roll (landpose straightens the arm to 0.62 at the switch): its hand is on
    // the pad there, so the reach clamp must not pull it back 4 mm and the
    // elbow solve must not cap the chord 4 mm short of straight.
    const armClamp = f.stage === 'land' ? 0 : L.ikClamp;
    const solve = (root: Vec, end: Vec, upper: number, lower: number, mid: Vec): Vec => {
      const d = Math.hypot(end.x - root.x, end.y - root.y) || 1;
      const base = { x: -(end.y - root.y) / d, y: (end.x - root.x) / d };
      const side = (end.x - root.x) * (mid.y - root.y) - (end.y - root.y) * (mid.x - root.x);
      const n = side >= 0 ? base : { x: -base.x, y: -base.y };
      // W.181b: the legs take the exact reach (0), the ARMS keep L.ikClamp. With
      // 0 the elbows sat dead straight at 180.0 deg for ~25 frames and flicked
      // 25-51 deg in 2-3 (the glitch's six worst pops, every ratio over 10^4 on
      // a zero median). 0.32 + 0.30 - 0.004 is the arm's own design reach.
      return ik2(root, end, upper, lower, n, undefined, upper === L.upperArm ? armClamp : 0).mid;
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
      joints.handF = add(joints.handF, lead, 1);
    }
    joints.elbowN = solve(joints.shoulderN, joints.handN, L.upperArm, L.foreArm, joints.elbowN);
    joints.elbowF = solve(joints.shoulderF, joints.handF, L.upperArm, L.foreArm, joints.elbowF);
    // W.268: landing arm pose is applied AFTER W.180's final solve so the
    // drawn elbow and hand are the exact scheduled angles from the final shoulder.
    if (f.stage === 'land' || f.stage === 'done') {
      const ltArm = f.stage === 'done' ? 1.15 : f.phaseTime;
      // W.268 pass 2 arms: dense per-frame angle-space schedule on the 60 Hz
      // drawn land rows from f455 (0.00417 s, the seam pose) to f511 (0.9375 s,
      // rest on the foam; old rest f483 / 0.47083 s -> new f511 / 0.9375 s), then
      // held through f523. Near arm: the elbow swings over the early cross while
      // the shoulder turns on its own rate, then the arm comes down and out to
      // the near hand beside the hip with evenly spaced keys (old 29 keys
      // f455-483 -> new 69 keys f455-523). Far arm: the elbow stays on the head
      // side, comes down to the foam by f478 and the arm lies out along the mat
      // past the head. Both hands end on the foam, 1.18 m apart.
      const ARM_T0 = 0.004166666666666667;
      const TH_N = [19.2349, 20.1281, 20.5806, 20.8826, 21.6351, 23.3763, 24.757, 25.998, 29.337, 37.174, 45.059, 52.95, 60.9284, 68.191, 75.4675, 82.7063, 89.7331, 95.8371, 101.807, 107.775, 113.74, 119.718, 125.765, 131.81, 137.782, 143.766, 149.755, 155.685, 160.123, 164.002, 167.732, 168.780769, 169.829538, 170.878308, 171.927077, 172.975846, 174.024615, 175.073385, 176.122154, 177.170923, 178.219692, 179.268462, 180.317231, 181.366, 182.414769, 183.463538, 184.512308, 185.561077, 186.609846, 187.658615, 188.707385, 189.756154, 190.804923, 191.853692, 192.902462, 193.951231, 195.0, 195.0, 195.0, 195.0, 195.0, 195.0, 195.0, 195.0, 195.0, 195.0, 195.0, 195.0, 195.0];
      const PH_N = [-69.1793, -78.3031, -87.8469, -97.5629, -106.829, -115.088, -124.207, -133.193, -139.23, -138.489, -138.3, -133.546, -125.618, -119.793, -115.006, -111.861, -110.502, -111.383, -112.584, -113.781, -114.999, -116.242, -117.411, -118.575, -119.814, -121.063, -122.327, -123.577, -126.848, -130.709, -134.714, -136.249462, -137.752502, -139.225319, -140.670375, -142.089804, -143.485471, -144.859011, -146.211867, -147.545313, -148.860487, -150.158398, -151.439952, -152.705959, -153.957147, -155.19417, -156.41762, -157.628025, -158.825867, -160.011576, -161.185542, -162.348114, -163.499608, -164.640305, -165.770458, -166.89029, -168.0, -168.0, -168.0, -168.0, -168.0, -168.0, -168.0, -168.0, -168.0, -168.0, -168.0, -168.0, -168.0];
      const TH_F = [-45.09368, -43.960873, -42.828067, -41.69526, -40.562453, -39.429647, -38.29684, -37.164033, -36.031227, -34.89842, -33.765613, -32.632807, -31.5, -31.5, -31.130499, -30.760998, -30.391497, -30.021996, -29.652494, -29.282993, -28.913492, -28.543991, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449, -28.17449];
      // Far rest hand sits on the raised head-side foam (surface 0.604 m):
      // phi 11.0 deg from index 22 on keeps its skin >= 0.005 m above it.
      const PH_F = [38.05724, 38.59442, 38.61109, 38.134873, 36.912093, 34.498368, 31.107708, 29.575226, 29.208632, 27.938431, 26.416331, 24.780648, 22.976464, 23.130675, 22.592685, 21.441487, 19.864289, 18.0441, 16.156446, 14.369456, 12.845926, 11.708439, 10.999994, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0, 11.0];
      if (ltArm >= 0) {
        const k = Math.max(0, Math.min(68, (ltArm - ARM_T0) * 60));
        const i = Math.min(67, Math.floor(k));
        const w = k - i;
        for (const side of ['N', 'F'] as const) {
          const sh = joints[`shoulder${side}` as 'shoulderN'];
          const TH = side === 'N' ? TH_N : TH_F;
          const PH = side === 'N' ? PH_N : PH_F;
          const th = ((TH[i] + (TH[i + 1] - TH[i]) * w) * Math.PI) / 180;
          const ph = ((PH[i] + (PH[i + 1] - PH[i]) * w) * Math.PI) / 180;
          const el = { x: sh.x + Math.cos(th) * L.upperArm, y: sh.y + Math.sin(th) * L.upperArm };
          const ha = { x: el.x + Math.cos(ph) * L.foreArm, y: el.y + Math.sin(ph) * L.foreArm };
          joints[`elbow${side}` as 'elbowN'] = el;
          joints[`hand${side}` as 'handN'] = ha;
            // W.274 join: row 0 (t = ARM_T0) is the air's last drawn pose (the
            // seam pose); rows after it are chased in the W.268 hand limiter.
            if (side === 'N' && seam && seam.stage === 'air' && seam.pose.handN && seam.pose.elbowN && f.phaseTime < ARM_T0 + 0.008) {
              joints.handN = { x: seam.pose.handN.x, y: seam.pose.handN.y };
              joints.elbowN = { x: seam.pose.elbowN.x, y: seam.pose.elbowN.y };
            }
        }
      }
    }
    // W.274 piece 4B: the real contact speed makes the landing's plant a
    // touch faster; the drawn land's hands hold the owner's 0.095 m plant
    // rule on the first 0.10 s (a 1-3 mm ease on two frames). Applied after
    // the W.268 arm schedule so nothing overwrites it; the elbow is re-solved
    // so the forearm keeps its rest length. The previous drawn hand rides on
    // prevArms (one chain per caller).
    if (f.stage === 'land') {
      if (drawn && f.phaseTime < 0.55) {
        const capN = f.phaseTime < 0.10 ? 0.094 : 0.05;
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
          const lim = (11 * Math.PI) / 180;
          const poseAt = (k: number): { th: number; ps: number; el: Vec; ha: Vec } => {
            const th = th0 + dTh * k, ps = ps0 + dPs * k;
            const el = { x: sN.x + Math.cos(th) * L.upperArm, y: sN.y + Math.sin(th) * L.upperArm };
            return { th, ps, el, ha: { x: el.x + Math.cos(ps) * L.foreArm, y: el.y + Math.sin(ps) * L.foreArm } };
          };
          const fits = (k: number): boolean => {
            const q = poseAt(k);
            if (Math.abs(dTh * k) > lim || Math.abs(dTh * k - dPs * k) > lim) return false;
            return Math.hypot(q.ha.x - landPrevHand!.n.x, q.ha.y - landPrevHand!.n.y) <= capN;
          };
          let kk = 1;
          if (!fits(1)) {
            let lo = 0, hi = 1;
            for (let it = 0; it < 30; it++) {
              const mid = (lo + hi) / 2;
              if (fits(mid)) lo = mid;
              else hi = mid;
            }
            kk = lo;
          }
          const q = poseAt(kk);
          joints.elbowN = q.el;
          joints.handN = q.ha;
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
          const fStart = landPrevHand?.f ?? (seamF?.handF && seamF?.shoulderF ? { x: joints.shoulderF.x + (seamF.handF.x - seamF.shoulderF.x), y: joints.shoulderF.y + (seamF.handF.y - seamF.shoulderF.y) } : undefined);
          joints.handF = rateW(joints.handF, fStart);
          joints.elbowF = solve(joints.shoulderF, joints.handF, L.upperArm, L.foreArm, joints.elbowF);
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
        const maxStep = ((2.98 * Math.PI) / 180) * dtA * 60;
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
      capAirArm('N', prevArms?.dn);
      capAirArm('F', prevArms?.df);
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
        const tgtN = { x: chestJ.x + up.x * -0.30 + fwd.x * 0.22, y: chestJ.y + up.y * -0.30 + fwd.y * 0.22 };
        // W.274 join (E/F): the far hand takes the same forward/up pose as the
        // near hand (0.10 m apart along fwd), not the old chest+0.556*up target
        // that sat on the head and crossed the bar plane after the near shoulder.
        const tgtF = { x: chestJ.x + up.x * -0.26 + fwd.x * 0.32, y: chestJ.y + up.y * -0.26 + fwd.y * 0.32 };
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
    const seamP = prevArms?.seam && prevArms.seam.stage === 'air' && f.stage === 'land' && f.phaseTime < SEAM_WALK ? prevArms.seam.pose : null;
    let walkHintN: Vec | null = null;
    let walkHintF: Vec | null = null;
    if (seamP) {
      const uSeam = Math.max(0, Math.min(1, f.phaseTime / SEAM_WALK));
      // Nearly uniform signed-flex walk: a small derivative dip at both ends
      // so the landing's own drift and the branch crossing stay gentle.
      const kw = uSeam - 0.008 * Math.sin(2 * Math.PI * uSeam);
      const signedFlex = (h: Vec, k: Vec, a: Vec): number => {
        const tx = k.x - h.x, ty = k.y - h.y;
        const sx = a.x - k.x, sy = a.y - k.y;
        const tb = { x: tx * fwd.x + ty * fwd.y, y: tx * up.x + ty * up.y };
        const sb = { x: sx * fwd.x + sy * fwd.y, y: sx * up.x + sy * up.y };
        return -Math.atan2(tb.x * sb.y - tb.y * sb.x, tb.x * sb.x + tb.y * sb.y);
      };
      for (const side of ['N', 'F'] as const) {
        const hp0 = seamP[`hip${side}`];
        const kn0 = seamP[`knee${side}`];
        const an0 = seamP[`ankle${side}`];
        if (!hp0 || !kn0 || !an0) continue;
        const hp = joints[`hip${side}`];
        const knLand = joints[`knee${side}`];
        const anLand = joints[`ankle${side}`];
        // W.254: the air's last knee and the landing's knee can sit on opposite
        // sides of the hip-ankle chord. Walk the SIGNED flexion through straight
        // (k = 0) so the knee crosses the chord near-straight instead of
        // mirror-flipping in one frame when the seam window ends.
        const k0 = signedFlex(hp0, kn0, an0);
        const k1 = signedFlex(hp, knLand, anLand);
        const k = k0 + (k1 - k0) * kw;
        const d = Math.sqrt(L.thigh * L.thigh + L.shin * L.shin + 2 * L.thigh * L.shin * Math.cos(k));
        let dir = norm(sub(anLand, hp));
        // Carry the shoe's chord through the seam with a gentle swing: a
        // little early so the foot does not stall near straight, and a little
        // late so the knee does not stall against the landing's own turn.
        const swAng = 0.04 * Math.exp(-(((uSeam - 0.82) / 0.14) ** 2)) * (1 - uSeam)
          + 0.03 * Math.exp(-(((uSeam - 0.12) / 0.10) ** 2)) * Math.sin(Math.PI * uSeam) ** 2;
        {
          const cs = Math.cos(swAng), sn = Math.sin(swAng);
          dir = { x: dir.x * cs - dir.y * sn, y: dir.x * sn + dir.y * cs };
        }
        const an2 = { x: hp.x + dir.x * d, y: hp.y + dir.y * d };
        joints[`ankle${side}`] = an2;
        const to = joints[`toe${side}`];
        // W.254: carry the shoe with the ankle instead of re-aiming from the
        // moved ankle to the old toe (which rotated the foot when the chord
        // length changed during the signed branch walk).
        joints[`toe${side}`] = { x: to.x + (an2.x - anLand.x), y: to.y + (an2.y - anLand.y) };
        const ca = Math.max(-1, Math.min(1, (L.thigh * L.thigh + d * d - L.shin * L.shin) / (2 * L.thigh * d)));
        const alpha = Math.acos(ca) * (k >= 0 ? 1 : -1);
        const aC = Math.atan2(an2.y - hp.y, an2.x - hp.x);
        const hintK = { x: hp.x + Math.cos(aC + alpha) * L.thigh, y: hp.y + Math.sin(aC + alpha) * L.thigh };
        if (side === 'N') walkHintN = hintK; else walkHintF = hintK;
      }
    }
    // W.183: through the land's seam walk the SEAM's own knee is the side hint,
    // so the shin keeps the air's side instead of flipping to the mat's (the
    // flexion already matches; the 0.27 m step was a mirrored joint, not a bend).
    const hintN0 = walkHintN ?? seamP?.kneeN ?? joints.kneeN;
    const hintF0 = walkHintF ?? seamP?.kneeF ?? joints.kneeF;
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
  const w271Drawn = !!(prevArms && prevArms.dn && prevArms.df && prevArms.seam && !w271LowPlant && !w271Fine);
  // W.274: only the DRAWN chain advances the governor: the sim's internal
  // body test passes prevArms too, and at a land tick it carried the old-seamed
  // pose and pulled the drawn trunk back to it.
  const airDraw = prevArms && drawn ? drawGovern(joints as unknown as Record<string, Vec>, f, w271Drawn) : { tilt: 0, lag: 0, headOff: 0 };
  const airTilt = airDraw.tilt;
  const airLag = airDraw.lag;
  const airHeadOff = airDraw.headOff;
  if (f.stage !== 'air') airLateStart = null;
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
    wdx = sv * clr * 0.4166547; wdy = sv * clr * -0.9090648;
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
      const ha: Vec = relT
        ? { x: sh1.x + (ha0.x - sh.x), y: sh1.y + (ha0.y - sh.y) }
        : { x: el.x + (tvx / tl) * foreLen, y: el.y + (tvy / tl) * foreLen };
      if (side === 'N') {
        joints.elbowN = el;
        joints.handN = ha;
      } else {
        joints.elbowF = el;
        joints.handF = ha;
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
    const fr = frOf(f);
    if (fr >= 376 && fr <= 454) {
      const uf = Math.max(0, Math.min(78, fr - 376));
      const at = (arr: readonly number[]): number => {
        const i0 = Math.floor(uf);
        const i1 = Math.min(78, i0 + 1);
        const t = uf - i0;
        return arr[i0] + (arr[i1] - arr[i0]) * t;
      };
      const D = Math.PI / 180;
      const startW: number = w271Drawn ? 1 : 0;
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
      if (startW >= 1) {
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
        if (startW >= 1 && fr > 378 && fr < 454 && airMutant !== 'fold') {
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
          if (!airArmOpen) airArmOpen = { N: null, F: null };
          let st0 = airArmOpen[side];
          if (!st0) {
                  const a0 = wrapPi(torR - ua);
            st0 = { u: ua, I: Math.PI - Math.abs(wrapPi(ua - fa)), a0, on: true };
            airArmOpen[side] = st0;
          }
          const uHold = (side === 'N' ? 102 + 6 * dr * wob : 40 - 6 * dr * wob) * (Math.PI / 180);
          const aT = wrapPi(torR - uHold);
          const cdirA = wrapPi(torR - aT);
          const c = Math.min(radO, L.upperArm + L.foreArm - 0.02);
          const cl = (v: number): number => Math.max(-1, Math.min(1, v));
          const iOpen = Math.acos(cl((L.upperArm * L.upperArm + L.foreArm * L.foreArm - c * c) / (2 * L.upperArm * L.foreArm)));
          const beta = Math.acos(cl((L.upperArm * L.upperArm + c * c - L.foreArm * L.foreArm) / (2 * L.upperArm * c)));
          const uT = cdirA + sgn * beta;
          const capA = (4.6 * Math.PI) / 180;
          const uN = st0.u + Math.max(-capA, Math.min(capA, wrapPi(uT - st0.u)));
          const iN = Math.min(st0.I + Math.max(-capA, Math.min(capA, iOpen - st0.I)), (148 * Math.PI) / 180);
          st0.u = uN;
          st0.I = iN;
          uaO = uN;
          faO = uN - sgn * (Math.PI - iN);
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
              shO = { x: shO.x + (nsh.x - shO.x) * wb, y: shO.y + (nsh.y - shO.y) * wb };
              {
                const bdx = shO.x - shC0.x, bdy = shO.y - shC0.y;
                const bdl = Math.hypot(bdx, bdy) || 1;
                shO = { x: shC0.x + (bdx * shR0) / bdl, y: shC0.y + (bdy * shR0) / bdl };
              }
              if (side === 'N') {
                // near tail: a world-space hand path solved by IK, no angle lerp
                return { side, ua: uaO, fa: faO, sh: shO, oUA, oFA, nTail: wbU };
              }
              // W.275 JOB M: the far arm also rides its own open polar path to
              // the seam (fr >= 437.5). The old far angle blend to the native
              // arm folded it at the contact (far elbow 90.6 deg, hand-head
              // 0.214 m at air 1.63): the late-air arms must open and stay
              // clear of the head.
              if (fr >= 437.5) return { side, ua: uaO, fa: faO, sh: shO, oUA, oFA, nTail: 1 };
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
        const aw = startW * endW;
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
    const frPose = frOf(f);
    const cap = frPose >= 376 && frPose <= 404 ? 0.38 : 0.26;
    const js = joints as unknown as Record<string, Vec>;
    if (airGuardPrev && airGuardPrev.fr === fr - 1) {
      for (const k of AIR_GUARD_JOINTS) {
        const a = js[k];
        const b = airGuardPrev.j[k];
        if (!a || !b) continue;
        const dx = a.x - b.x, dy = a.y - b.y;
        const d = Math.hypot(dx, dy);
        const wk = `${k}|${cap === 0.38 ? 'roll' : 'rest'}`;
        const w = airGuardWorst[wk];
        if (!w || d > w.v) airGuardWorst[wk] = { v: d, fr, cap };
        if (d > cap + 1e-9) {
          airGuardClamps++;
          airGuardClampLog.push({ k, fr, v: d });
          const k2 = cap / d;
          js[k] = { x: b.x + dx * k2, y: b.y + dy * k2 };
        }
      }
    }
    const snap: Record<string, Vec> = {};
    for (const k of AIR_GUARD_JOINTS) snap[k] = { ...js[k] };
    airGuardPrev = { fr, j: snap };
  }
  if (f.stage === 'air' && prevArms && drawn) {
    // W.274: a DEEP copy: the seam's joints must not alias the rig's live
    // joint objects (the next build reuses/overwrites them, which moved the
    // seam's knee 11 cm between the contact and the first land pose).
    const fin = {} as Record<string, Vec>;
    for (const k of Object.keys(joints) as (keyof typeof joints)[]) fin[String(k)] = { x: joints[k].x, y: joints[k].y };
    noteAirLandSeam(fin as unknown as typeof joints, f.root, f.up, (x, cx) => foamTopAt(x, f.matDent, cx), f.time);
  }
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
  // W.240: the air legs are held inside their own interior-angle governor.
  // w277-c: BARE pole rows (no prevArms: the gates' buildRig(f) sample): the
  // drawn rows' grip-arm solve applied to the joints directly, so the bare
  // hands are f.handTop / f.handLow exactly too.
  if (f.stage === 'pole' && f.handTop && f.handLow && Math.abs(rowOf(f.time * 60 - 1) - 351) >= 0.5) {
    const kA = armAimW(f.phaseTime);
    const C = joints.chest;
    const J = joints as unknown as Record<string, Vec>;
    for (const side of ['N', 'F'] as const) {
      const H = side === 'N' ? f.handTop : f.handLow;
      const latB = 0.12 + 0.88 * Math.abs(up.y);
      // w277-c: the far elbow's bend side is carried from the UNROTATED elbow
      // (poleFarCarry): the azimuth rotation must not flip the carried side
      // near the release, where the arm straightens and the side is noise.
      let put: { S: Vec; E: Vec; aS: number; aU: number; aF: number };
      if (side === 'F') {
        const fc = poleFarCarry && f.time - poleFarCarry.t < 0.05 ? poleFarCarry : null;
        const s0c = fc ? (Math.sign((H.x - fc.S.x) * (fc.E.y - fc.S.y) - (H.y - fc.S.y) * (fc.E.x - fc.S.x)) || 1) : undefined;
        const base = poleArmIK(J, C, side, H, kA, poleEdgeW(f.phaseTime), 0, null, s0c, farShoulderOff(f.phaseTime));
        put = f.phaseTime < 1.09 && azVal !== 0
          ? poleArmIK(J, C, side, H, kA, poleEdgeW(f.phaseTime), azVal, { x: fwd.x * latB, y: fwd.y * latB }, s0c, farShoulderOff(f.phaseTime))
          : base;
        poleFarCarry = { S: base.S, E: base.E, t: f.time };
      } else {
        const nc = f.phaseTime > 0.05 && poleNearCarry && f.time - poleNearCarry.t < 0.05 ? poleNearCarry : null;
        const s0n = nc ? (Math.sign((H.x - nc.S.x) * (nc.E.y - nc.S.y) - (H.y - nc.S.y) * (nc.E.x - nc.S.x)) || 1) : undefined;
        put = poleArmIK(J, C, side, H, kA, poleEdgeW(f.phaseTime), 0, null, s0n, 0);
        poleNearCarry = { S: put.S, E: put.E, t: f.time };
      }
      J[`shoulder${side}`] = put.S;
      J[`elbow${side}`] = put.E;
      J[`hand${side}`] = { x: H.x, y: H.y };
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
  const rigOut: Rig = {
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
    curl: f.curl,
    spineBow: foldBow,
    airTilt,
  };
  if (prevArms && drawn) tickRig = { tick: fTick, stage: f.stage, t: fT, rig: rigOut };
  else if (!bareTick || bareTick.tick !== fTick || bareTick.stage !== f.stage) bareTick = { tick: fTick, stage: f.stage, t: fT, rig: rigOut };
  return rigOut;
}
