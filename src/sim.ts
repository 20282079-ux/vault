import { buildRig, gripShoulders, gripShift, ik2, L, legAnkle, legPose, LIMB, rayReach, shinDir, thighDir } from './rig';
import { polePoint } from './pole';

// Vault simulation: physically coupled pole + athlete.
//
// Model
// -----
// The pole is a massless spring-beam pinned in the plant box. Its chord angle
// `phi` (from vertical) and its bend (chord shortening `bend`) are integrated.
// The athlete is a point mass attached to the top hand by a link of length `d`,
// free to rotate about the hand (`psi`, measured from straight down).
//
// That gives a double pendulum driven by gravity, the pole's elastic recoil and
// the athlete's own swing torque. Player inputs inject torque/energy at the
// moment they click, so the trajectory is emergent rather than authored.
//
// Angles are radians. World is metres, +x down the runway toward the pit,
// +y up. The plant box sits at the origin-ish, the bar is at BAR_X.

export type Vec = { x: number; y: number };
export const D2R = Math.PI / 180;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
export const easeIn = (t: number) => Math.pow(clamp(t, 0, 1), 3);
/** How far the settled body may sink into the foam (the pad's give). */
const FOAM_GIVE = 0.05;

export const C = {
  G: 9.81,
  MASS: 78,

  BAR_H: 4.9, // matched to the drawn flight: a clean vault clears with room
  // Where the drawn hips actually pass the bar. The vaulter is still rising
  // well after the pole stands up, so a bar placed closer to the box is crossed
  // while the inverted torso is still behind it — a real vaulter's hips clear
  // the bar with their shoulders passing it on the runway side. At 1.62 the
  // shoulders brushed the bar on every inverted crossing.
  BAR_X: 1.85,
  BAR_R: 0.03, // drawn crossbar radius
  // A part crossing the bar's plane up to this far under it is a graze the
  // reported margin follows; a deeper part is plainly under the bar, not a
  // near miss. One number, shared by the sim and the collision audit.
  BAR_GRAZE: 0.6,
  STAND_W: 0.17, // half width of the drawn crossbar, seen along its length

  BOX_X: 0.42,
  // -0.24, not -0.2: the owner's 0.45 m ceiling for the CM at the bar plane
  // (simcheck) is 4 cm under where this plant put it. Sinking the box lowers
  // the whole pole-and-athlete arc by the same 4 cm without moving the drawn
  // crossing pose, the order or the landing; the box is a hole in the track, so
  // a deeper one is not a new object. THE TRADE IS EXPLICIT: every bar margin
  // drops 4 cm (the ideal goes +0.22 -> +0.18, the card included) and the
  // bar-plane clearance goes 0.219 -> 0.179 m, still inside 0.12-0.30. The named
  // 3x3 case grid's clear/HIT map is unchanged; on the continuous grade sweep
  // one 5 ms step at the GOOD/LATE knife edge (turn 1.045) flipped from a +0.07
  // clear under the old centreline measure to -0.00, the exact one now.
  BOX_Y: -0.24,

  GRIP: 5.27, // pole arc length tip -> upper hand
  GRIP_GAP: 0.38, // upper -> lower hand along the pole (a real two-hand grip)
  POLE_ABOVE: 0.3, // pole sticking past the upper hand
  /** Measured peak chord shortening as a fraction of GRIP. A real vaulter's
   *  pole loses 26-29% of its tip-to-hand chord at peak load; that is the
   *  depth this pole is authored and measured to. The flight is tuned with it;
   *  the grip and the bar are set so the release stays clean.
   *  tools/polecheck.ts guards the measured peak. The swing's opening kick
   *  rides on top of the target, so the target is authored this much minus
   *  that kick. */
  BEND_PEAK_PCT: 0.272,
  /** the swing's opening kick to the load target (m); part of the peak */
  BEND_KICK: 0.16,
  /** load curve beats (s of pole stage): deepest bend holds to HOLD_END, then
   *  the recoil returns the pole to straight over RETURN seconds */
  BEND_HOLD_END: 0.62,
  BEND_RETURN: 0.3,
  /** the load spring that turns the authored target into the drawn bend: its
   *  natural frequency (rad/s) and damping ratio (~13% overshoot at the deep
   *  target). Retune with BEND_PEAK_PCT/BEND_RETURN, not alone. */
  BEND_SPRING_W: 12.5,
  BEND_SPRING_ZETA: 0.52,
  // headroom over the authored peak for the spring's overshoot (measured
  // 1.46 m at the 27.7% peak, so the clamp never squashes the drawn C)
  MAX_BEND: 1.62,
  // Pole rotation drive as the bend loads. Tuned so the pole stands up under
  // the athlete by the turn instead of hanging back over the runway (grip
  // ~0.7 m behind the box at 0.9 s). The drive reads the pole's load, so a
  // deeper authored bend needs a smaller torque to keep the same stand-up
  // beat and release angle; tools/polecheck.ts guards both.
  POLE_TORQUE: 1700,
  /** The pole + vaulter's rotational inertia about the box, on top of the CM's
   *  own m*R^2. The plant is behind the grip, so the CM's lever about the box is
   *  longer than it was on the old, hunched plant and gravity alone would stand
   *  the pole up early; the extra inertia is what keeps the practiced 0.9-1.0 s
   *  stand-up beat. Retune with POLE_TORQUE, tools/polecheck guards the beat. */
  POLE_INERTIA: 1400,
  // Push-off exchange: the vaulter's drive at the turn is a real reaction on
  // the pole, absorbing its forward rotation and storing that work as the rise
  // that follows. Without it the rod keeps whipping at the release and throws
  // the vaulter metres past the pit.
  PUSH_BRAKE: 1.45,
  // Horizontal carry the plant can hand the vaulter: the run's speed is spent
  // driving the pole into the box and lifting the body, so the release cannot
  // keep more than about half of it. Without this bound a late swing's
  // non-physical kinematic velocity (over 10 m/s) threw the vaulter clean off
  // the pit; the bound is a velocity limit, not a landing target, so a higher
  // or slower vault still lands at its own distance.
  CARRY_MAX: 4.2,

  START_X: -43,
  /** The takeoff hip sits under the plant grip: the athlete plants *behind*
   *  the grip and leaves the track, instead of the old geometry where the hip
   *  had already run 0.4 m past the hand and only a hang could join them. */
  TAKEOFF_HIP_X: -4.32,
  TAKEOFF_FOOT_X: -4.55,
  PLANT_START_X: -8.7,
  /** Stride length. With the takeoff at TAKEOFF_HIP_X this puts the takeoff at
   *  the near leg's toe-off (gait phase ~0.09), so the last foot is still on
   *  the track when the pole is planted and the athlete pushes off it. */
  STEP_LEN: 1.918,
  /** The planted pole's angle above the horizontal. Chosen so the top grip is
   *  at the height a standing vaulter's fully extended top arm reaches: the
   *  takeoff is a real takeoff off the track, not a body drawn hanging from
   *  the grip. A steeper plant (the old 32 deg) put the grip 0.4 m above the
   *  highest hand a 1.8 m athlete can hold, so the only way to draw the grip
   *  was to lift the whole body off the runway at the plant. */
  PLANT_ANGLE_DEG: 25.4,

  RUN_TOP: 9.2,
  RUN_ACCEL: 7.2,

  D0: 1.3,
  PSI0: 12 * D2R,
  PHI0: -58 * D2R,

  SWING_OPEN: 0.1,
  SWING_IDEAL: 0.4,
  SWING_CLOSE: 0.8,
  SWING_W: 0.45,
  TURN_OPEN: 0.82,
  TURN_IDEAL: 1.0,
  TURN_CLOSE: 1.07,
  // the turn is still a little less forgiving late (the pole is past vertical
  // and the vaulter is thrown down into the bar), but the late window is now
  // wide enough to read and hit, not a few hundredths of a second
  TURN_EARLY_W: 0.5,
  // the release ends the turn window, so a late tap loses quality fast: at
  // 0.14 s window a tap 0.05 s late still graded GREAT while the same vault
  // brought the bar down by a centimetre
  TURN_LATE_W: 0.09,
  // the cue opens this early so the ring has a long, readable approach
  TURN_LEAD: 0.1,
  // Delay from the ideal turn beat to the release. The turn is the turn-over
  // over the top: the athlete comes off the vertical I, the arms lock out and
  // the pole's recoil straightens under the hand, so the body is laid out over
  // the bar with the top hand at its highest when it lets go. The release is
  // TURN_IDEAL + RELEASE_DELAY; the turn window still ends at the launch.
  RELEASE_DELAY: 0.07,
  /** The physical swing's angle from straight down at the release: a little
   *  past horizontal, so the CM sits just above the top hand and the drawn
   *  body is laid out over the bar (head toward the runway, feet toward the
   *  pit) instead of standing on the hand. */
  RELEASE_PSI: 105 * D2R,
  /** The drawn turn-over's window (pole-stage seconds, fixed on every
   *  attempt): from the top of the swing the athlete comes down onto the bar,
   *  finishing laid out at the crossing before the hand lets go. */
  DRAWN_TURN_START: 0.86,
  DRAWN_TURN_END: 1.06,
  /** The swing's drive about the top hand (N m). Sized so the point-mass
   *  swing tops out at the laid-out release this vault is drawn on instead of
   *  carrying the CM a metre over the bar. tools/polecheck.ts guards the pole's
   *  own beats; tools/posecheck.ts guards the drawn swing's shape. */
  SWING_TORQUE: 2900,
  /** the swing's work budget (J): what the athlete puts into the swing. Sized
   *  with SWING_TORQUE so the top of the swing is the laid-out release. */
  SWING_BUDGET: 760,

  PLANT_OPEN: 0.42,
  PLANT_IDEAL: 0.14,
  PLANT_SD: 0.25,
  BEAT_SD: 0.22,
  // every timing window falls off with this exponent: a round, human falloff
  // (1 is a straight line, 2 is a cliff)
  TIMING_EXP: 1.2,
  BEAT_ARM: 0.18,

  /** The practiced push at the top: the extension's work (J) as the pole
   *  leaves. The pole's recoil has already carried the body up and over by the
   *  time the pole is straight, so this push is the arm's lock-out along the
   *  body, not a second launch: it keeps the laid-out body moving over the pit
   *  instead of dropping off the top. Sized with the grip and the bar; the
   *  ladder's room over the crossbar comes from the release height, which the
   *  pole sets. */
  PUSH_WORK: 150,
  /** share of that extension's work delivered into the CM's launch speed */
  PUSH_EFF: 0.8,
  /** safety cap on the release's impulse (the release's own practiced value
   *  is ~1.5 m/s); a cap keeps a future tuning error from throwing the
   *  vaulter off the pit */
  PUSH_MAX: 2.2,

  /** The floor of the release's launch power: an attempt with no timing taps
   *  keeps its practiced push, but the launch is scaled to the power of the
   *  approach and the top, and the floor is below the bar (guarded by
   *  tools/formcheck.ts). */
  POWER_FLOOR: 0.20,

  // The pit has to catch every landing the vault can produce: with the run at
  // 9.2 m/s and the bar at 4.9 the athlete touches down as far as ~7.5 m past
  // the box (a late-swing crash reaches ~9.4 with the drawn body), so the far
  // half is longer than the runway-side half (the near edge still meets the box
  // at 0.45). A clamp that dragged a far landing back onto a shorter mat
  // teleported the body metres at contact.
  MAT_X: 5.0,
  MAT_TOP: 0.8,
  MAT_HALF: 4.55,

  // decision slow-motion (time-scale targets)
  SLOW_BEAT: 0.72,
  SLOW_PLANT: 0.38,
  SLOW_VAULT: 0.4,
};

/** Height of the surface under `x`: the landing mat over the pit, else the
 *  track. The single owner of that rule for the sim, the renderer and the
 *  collision audit, so a body past the far edge cannot be simulated on the
 *  track while it is drawn at foam height. */
export function matSurfaceAt(x: number): number {
  return x >= C.MAT_X - C.MAT_HALF && x <= C.MAT_X + C.MAT_HALF ? C.MAT_TOP : 0;
}

/** seconds the authored half-turn takes: a real vaulter spins about the pole's
 *  axis over a beat at the top. Draw-only, so it can be readable without
 *  touching any timing window. Smoothstep rather than an ease-out: an ease-out
 *  put the first 90 degrees in the release frame and then crawled. */
const TURN_TIME = 0.26;
/** seconds the drawn stage hand-over blends. The pole's vertical I turns over
 *  the bar to CROSS_ANGLE across this beat (the real turn over the top); the
 *  same blend moves every other stage's limbs so no joint teleports. */
const STAGE_SEAM_TIME = 0.18;
/** The flight's hip flexion, relative to the drawn torso: the pole's
 *  follow-through, then the pike over the bar — the legs fold UP over the
 *  body, the reference's top-of-flight V, instead of hanging down the pit
 *  side (the pose the owner read as a plank) — then the legs come back to the
 *  body's line for the laid-out arrival. The drawn body rolls on after the
 *  bar (see FLYAWAY_ANGLE), so the legs travel with it: this table is only
 *  their angle within the body. */
const HIP_KEYS: readonly [number, number][] = [
  [0.0, 0.5],
  [0.1, 0.86],
  [0.3, 0.98],
  [0.46, 0.92],
  [0.6, 0.68],
  [0.76, 0.42],
  [0.9, 0.26],
  [1.05, 0.08],
  [1.2, -0.03],
];
function drawnFlex(t: number): number {
  return piecewise(HIP_KEYS, t);
}
/** The flight's knees: a relaxed bend through the pike that eases to a long
 *  leg for the arrival, so the landing's own knees-up fold takes over from a
 *  nearly straight leg on the right side of the chord (a folded FK leg handed
 *  the land IK a knee it flipped through the hip-ankle line). */
const KNEE_KEYS: readonly [number, number][] = [
  [0.0, 0.18],
  [0.3, 0.14],
  [0.5, 0.2],
  [0.7, 0.34],
  [0.85, 0.58],
  [1.0, 0.72],
  [1.12, 0.3],
  [1.22, 0.1],
];
function drawnKnee(t: number): number {
  return piecewise(KNEE_KEYS, t);
}
/** The drawn spine's arch over the bar: it grows as the swing lifts the
 *  vaulter's back and holds through the flight. The press and the release
 *  read the same curve, so the chest never jumps at a stage seam. */
function curlAt(psi: number): number {
  return 0.32 * smooth(clamp((psi - 1.1) / 0.8, 0, 1));
}

/** the run's hip bob at stride phase p in 0..1. updateRun and the plant lean's
 *  own geometry share it, so the drawn lean cannot desync from the physical
 *  hip the pole stage hands over. */
function gaitHipY(p: number): number {
  return 0.968 - 0.045 * Math.cos(4 * Math.PI * p) + 0.012 * Math.sin(2 * Math.PI * p);
}

/** the run's forward lean at a fraction of top speed (radians). */
function runLeanAt(speedRatio: number): number {
  return (9 + 4.5 * speedRatio) * D2R;
}

/** How much the DRAWN body leads the physical swing toward upright through the
 *  rockback. A real vaulter swings up ON the pole and finishes the invert
 *  before the pole is vertical, with the body in line with the pole; the
 *  point-mass swing lags that beat, and a body drawn only at the raw `psi`
 *  hangs diagonally off the back of the pole with the hips past it. Leading the
 *  drawn angle (not the physics) draws the athlete up into the vertical I at
 *  the top; the air's seam then turns the body over the bar to the crossing
 *  angle. Neither moves the simulated mass or the vault. */
const DRAWN_INVERT: readonly [number, number][] = [
  [L.gripSwingStart, 0],
  // the lead onto the top-of-swing pose is a ramp, not a gate: the raw swing
  // reaches ~86 deg at 0.7 s now (the slow, laid-out swing), and a step to the
  // 132 deg invert there snapped the drawn body 45 deg in one frame
  [0.92, 1],
  [1.0, 1],
];
/** Where the drawn swing finishes on the pole before the turn-over: past
 *  horizontal with the head down and the legs up in line with the body — the
 *  reference's top-of-swing, with the toes pointed up the pole. It is not a
 *  full handstand: the point-mass model's apex is 0.7 m above the hand there,
 *  and drawing that pose put the athlete a metre over the crossbar. */
export const DRAWN_INVERT_ANGLE = 120 * D2R;
/** The turn-over over the top: from the invert the athlete comes down onto the
 *  bar, hips over the grip, the back turning to the pit, and finishes laid out
 *  at the crossing — chest and face up, the head back toward the runway, the
 *  feet leading toward the pit, the bar passing under the hips. The pole stage
 *  ends on this attitude, and the flight holds it over the bar; the flyaway
 *  roll onto the back only starts low over the foam. */
/** The drawn attitude at the bar: laid out with the head just above the hips
 *  on the runway side, so the whole body — the crown as well as the hips —
 *  stays above the bar as the plane sweeps under it. */
export let CROSS_ANGLE = 78 * D2R;
/** The turn-over's size, for the tools: from the invert down to the crossing. */
export const DRAWN_TURN = DRAWN_INVERT_ANGLE - CROSS_ANGLE;
/** Set the crossing attitude (radians) — the tools sweep it. */
export function setCrossAngle(a: number) {
  CROSS_ANGLE = a;
}
/** The supine flyaway's anchor angle: after the head has cleared the plane the
 *  drawn body rolls the same way — through INVERTED, onto the back — until the
 *  head is on the pit side of the hips and the legs point back down the
 *  runway. That is how the reference lands (legs toward the box it came from,
 *  torso and head toward the far end of the pit), and it is the continuation of
 *  the same turn, never a reversal. The head end finishes a touch above the
 *  foam so the torso lies flat instead of standing on its crown. The air rolls
 *  to FLYAWAY_WRAP (this pose + 2PI, the long way); this negative copy is the
 *  anchor SUPINE_ANGLE settles from. */
const LAND_CREST = 0.12;
export const FLYAWAY_ANGLE = -(Math.PI / 2 - LAND_CREST);
/** The flyaway in the air's own branch: the crossing rolls FORWARD through
 *  inverted and arrives at the same drawn pose from the far side
 *  (FLYAWAY_ANGLE + 2PI). The old lerp ran 78 -> 0 -> -78, the short way back
 *  through upright: the drawn athlete stood up over the pit and fell over
 *  backwards, the read the owner rejected. The long way is the continuation of
 *  the physical swing over the top, and it ends on exactly the same posture. */
export const FLYAWAY_WRAP = FLYAWAY_ANGLE + Math.PI * 2;
/** The small settle the body takes onto the mat after the crossing (same
 *  direction, never a reversal): the drawn attitude is held through the fall
 *  with only this much quiet give. */
const LAND_SETTLE = 3 * D2R;
/** The supine rest the flight hands the landing: the flyaway attitude plus the
 *  settle. Everything after the release targets this one angle — there is no
 *  wrap, no nearest-copy and no second rotation owner. */
export const SUPINE_ANGLE = FLYAWAY_ANGLE - LAND_SETTLE;
/** The same settle target in the air's +2PI branch: after the long-way roll the
 *  drawn body sits near +277 deg, so the mat's give must be measured in that
 *  branch too (the old -81 deg target would have unwound the whole 199 deg
 *  somersault on the foam). */
export const SUPINE_WRAP = SUPINE_ANGLE + Math.PI * 2;
/** How far the flyaway's roll has carried the chest past edge-on: 0 with the
 *  body still on the crossing's side, 1 once it is on its back. The flyaway is
 *  a backward roll, so the chest swap is centred on the body passing UPRIGHT
 *  (ang = 0), where the torso is vertical and the face and bib are drawn
 *  edge-on and the swap is hidden. Centring it on inverted (the old long-way
 *  cue) left the chest facing the foam for the whole short roll. */
// 1.35 rad wide: the roll crosses upright at ~500 deg/s, and a narrower cue
// stepped the face more than the renderer can hide in one 240 Hz frame.
const CHEST_FLIP_W = 1.35;
function chestFlipAt(ang: number): number {
  return smooth(clamp((0.5 - ang / CHEST_FLIP_W) * 1, 0, 1));
}
/** The flyaway roll onto the back: how long the trunk holds the laid-out
 *  crossing after the whole drawn body has cleared the bar plane, before the
 *  backward roll starts. The hold lets the hips lead down over the pit with the
 *  chest still up; the roll itself is timed from the fall (see rollDur), so it
 *  always finishes in the air. */
const ROLL_HOLD = 0.1;
/** Bounds on the flyaway roll's own duration. The roll is solved from the
 *  remaining fall time, so a short miss and a long float roll for the same
 *  fraction of their fall instead of at one fixed rate; the bounds only keep a
 *  very short or very long flight from making it a snap or a float. The roll
 *  is quick (164 deg in ~0.45 s, the same rate the old long-way turn used):
 *  the upright pass then happens high and early, and the body is already
 *  tipping onto its back before the old dive's worst frame. */
const ROLL_MIN = 0.36;
const ROLL_MAX = 0.43;
/** How far clear of the plane the whole drawn body must be before the roll may
 *  start: no capsule within this of x = BAR_X, so every clearance point's
 *  crossing is already done and the margin the ladder was tuned on is frozen. */
const HEAD_CLEAR = 0.02;
/** The pole's pointed-shoe ankle: from the rockback the toes line up with the
 *  shins so the shoes point up the pole through the vertical I, and the flight
 *  takes over from the shoe the pole actually drew (releaseToe). */
const SHOE_POINT = -1.047;
/** The flight's limb tuck, as a weight: 0 is the laid-out crossing pose, 1 is
 *  the full fold. It is ONE clock for the hips and the knees, and it is a
 *  body-frame fold, not a world-space one: the thighs come up against the
 *  trunk and stay there while the trunk itself rolls, so the legs travel with
 *  the back instead of hanging in the world. The fold starts at the release
 *  (the crossing frame is the only extended-leg frame) and is full by 0.08 s,
 *  holds through the upright pass, and opens after the supine pass for the
 *  landing. The lab's own flight (trackandfieldai, bar 4.90) is folded by
 *  ~0.2 s past the bar; the old plank held the knees almost straight until the
 *  roll's own tuck at 0.5 s and read as a swan dive. */
const FLIGHT_TUCK: readonly [number, number][] = [
  [0.0, 0.0],
  [0.08, 1.0],
  [0.62, 1.0],
  [0.74, 0.0],
];
/** The tuck's own pose: hip and knee flexion (radians, body frame). The hip is
 *  held a little past a right angle and the knee bends past it, so the heels
 *  are drawn back under the hips and the shins trail up behind the thighs —
 *  the compact shape the lab holds through the turn, not a loose pike. Both
 *  stay well inside the anatomical flags in tools/anatomy.ts (hip 128, knee
 *  152 deg). */
const TUCK_HIP_N = 1.95;
const TUCK_HIP_F = 1.88;
const TUCK_KNEE_N = 1.92;
const TUCK_KNEE_F = 1.86;
/** The legs' own hand-over clock at the release: how long the pole's last drawn
 *  legs take to blend into the flight's, both in the air branch (releaseLegs)
 *  and in the stage seam. It is one window because it is one event, and it sits
 *  inside the flight's own fold: a longer ease would hold the legs out while
 *  the tuck is already pulling them in, and the contract is that the legs are
 *  folded 0.08 s after the hand lets go. The root/attitude seam keeps its
 *  longer STAGE_SEAM_TIME. */
const LEG_HANDOVER_TIME = 0.08;
/** The flight's free arms, in the body's frame (angle from the body's up
 *  toward the chest; radius from the shoulder — the arm is 0.62 m, so ~0.58 is
 *  drawn long with a slight bend).
 *
 *  The arc is what the lab's own flight draws: as the top hand leaves the pole
 *  it swings up IN FRONT of the chest (near the chest normal, ~1.3 rad, hand
 *  above the chest — c6), then eases back over the head as the body comes
 *  upright (0.3 rad — c9's arms up over the head), and stays long through the
 *  turn. A body-frame angle alone cannot do this: holding "over the head"
 *  through the laid-out crossing put the long arm straight back over the bar's
 *  plane at shoulder height and a weaker approach clipped the bar with a hand.
 *  The fold to the landing guard waits until the last tenth of a second. */
const ARM_FLY_ANG: readonly [number, number][] = [
  [0.1, 1.3],
  [0.35, 0.85],
  [0.5, 0.45],
  [0.62, 0.28],
  [0.95, 0.26],
];
/** The far arm runs a touch higher than the near one while the hands leave the
 *  grip (t < 0.35 s — its shoulder sits behind the near one), so the two hands
 *  read as a pair instead of one limb. From 0.35 s the table is the pair. */
const ARM_FLY_ANG_FAR = 0.08;
const ARM_FLY_RAD: readonly [number, number][] = [
  [0.1, 0.575],
  [0.95, 0.572],
];
/** How long before the mat the raised arms start folding to the chest guard,
 *  and how long the fold takes: it starts 0.14 s out and is home 0.02 s before
 *  the contact, so the still-at-0.90 frame (0.11 s out) catches the hands
 *  arriving at the chest — the "last ~0.1 s" the lab shows. It is clocked on
 *  the fall (the same fallTimeToFoam the roll is solved from), not on a fixed
 *  air time: the hands arrive at the chest with the contact on a clean vault
 *  and on a miss alike, and they fold while the trunk has already stopped
 *  turning, so the drawn hand's world speed stays physical. */
const ARM_FOLD_LEAD = 0.14;
const ARM_FOLD_TIME = 0.12;
/** The flight's drawn shoe, as a flex offset from the drawn shin (radians, the
 *  sign the rig's `ankle` wants): positive points the toe a little past the
 *  shin, negative lifts it. The foot stays pointed along the leg through the
 *  pike and the crossing — so the toes are the leading part of the body over
 *  the bar — and the flyaway's own roll carries them round to the runway side
 *  without the ankle ever having to bend further than ~10 deg in the air. The
 *  last fifth lifts the toes a touch so the landing's shoe (which points back
 *  down the approach, sole down) is handed over without a step: the drawn body
 *  has already turned 180 deg, so following the leg is what makes the toes
 *  finish pointing west, not a world-space shoe timeline that outran the shin. */
const FLIGHT_FLEX: readonly [number, number][] = [
  [0, 0.1],
  [0.4, 0.1],
  [0.9, 0.04],
  [1.15, -0.08],
  [1.4, -0.1],
];
/** The drawn body's angle from straight down: the physical swing, led toward
 *  upright through the rockback and finished in the vertical I at the top. The
 *  lead is gated by the swing itself (a no-swing or late attempt must not be
 *  drawn upside down for free); the pole stage holds the I to its last frame,
 *  and the air's STAGE_SEAM_TIME blend turns it over the top to CROSS_ANGLE. */
function drawnPsi(psi: number, t: number): number {
  const timeK = piecewise(DRAWN_INVERT, t);
  const swingK = smooth(clamp((psi - 1.0) / 0.6, 0, 1));
  const drawn = lerp(psi, DRAWN_INVERT_ANGLE, timeK * swingK);
  // The turn-over is the athlete's own move, not a consequence of the raw
  // swing: from the top of the swing they come down onto the laid-out crossing
  // before the hand lets go. It is one clock, so the drawn body arrives at the
  // release on the attitude the flight starts from.
  const turnK = smooth(clamp((t - C.DRAWN_TURN_START) / (C.DRAWN_TURN_END - C.DRAWN_TURN_START), 0, 1));
  return lerp(drawn, CROSS_ANGLE, turnK);
}

/** A smoothstep-interpolated key table: the value eases between adjacent
 *  [time, value] keys and holds the end values. */
function piecewise(keys: readonly [number, number][], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t0, v0] = keys[i - 1];
    const [t1, v1] = keys[i];
    if (t < t1) return lerp(v0, v1, smooth((t - t0) / (t1 - t0)));
  }
  return keys[keys.length - 1][1];
}

/** the athlete's extension through the press and swing: the leap up, the
 *  tuck, then the extend across the bar (the last key is held after) */
const D_KEYS: readonly [number, number][] = [
  [0, C.D0],
  [0.18, 1.24],
  [0.52, 1.0],
  [0.86, 0.82],
  [1.16, 0.74],
];

/** seconds the takeoff foot blend takes to move the running feet into the
 *  plant stance; long enough that no foot has to whip across in a few frames */
const TAKEOFF_BLEND = 0.18;
/** pole-stage time after which the drawn root may ease from the pressed body to
 *  the turn body; before it the arms are doing the press and the feet are planted */
const DRAWN_ROOT_BLEND = 0.55;

/** foot pitch through the run swing: toed down at toe-off, hanging, toes up for
 *  the reach; flat (0) at both ends so the stance and the swing join cleanly */
const FOOT_PITCH: [number, number][] = [
  [0, 0],
  [0.14, -0.52],
  [0.55, -0.44],
  [0.84, 0.16],
  [1, 0],
];

export interface Timing {
  run: number; // 0..1 rhythm accuracy
  plant: number; // 0..1
  swing: number; // 0..1
  turn: number; // 0..1
}

export const PERFECT: Timing = { run: 1, plant: 1, swing: 1, turn: 1 };

export type Stage = 'run' | 'pole' | 'air' | 'land' | 'done';

export interface FootTarget {
  x: number;
  y: number;
  planted: boolean;
  /** world foot pitch in radians (+ = toes up). When set, the rig uses it
   *  directly instead of deriving the foot from the planted flag or the shin. */
  ang?: number;
  /** Mirror the drawn shoe across the foot's own axis, so a foot whose toes
   *  point back down the body can still lie sole-down on the mat. A 180 deg
   *  foot pitch alone would turn the sole to the sky: the shoe is a 2D side
   *  view, so a backward-pointing foot needs the mirror, not a rotation. */
  flip?: boolean;
}

/** The air frame's drawn FK foot pitch, in the rig's convention, from the
 *  frame's authored leg angles. The landing starts its own foot pitch from this
 *  so the feet slide onto the foam instead of flicking flat in one frame. */
function airFootPitch(f: Frame, leg: 'n' | 'f'): number {
  const udot = f.fwd.x * f.up.x + f.fwd.y * f.up.y;
  const fol = Math.hypot(f.fwd.x - f.up.x * udot, f.fwd.y - f.up.y * udot) || 1;
  const fo = { x: (f.fwd.x - f.up.x * udot) / fol, y: (f.fwd.y - f.up.y * udot) / fol };
  const u = { x: f.up.x, y: f.up.y };
  const hip = (side: number) => ({
    x: f.root.x + fo.x * L.hipHalf * side + u.x * -0.02,
    y: f.root.y + fo.y * L.hipHalf * side + u.y * -0.02,
  });
  return leg === 'n'
    ? legPose(hip(1), f.thighNear, f.kneeNear, f.ankleNear, fo, u).pitch
    : legPose(hip(-1), f.thighFar, f.kneeFar, f.ankleFar, fo, u).pitch;
}

export interface Frame {
  stage: Stage;
  /** true while the athlete is lying on the landing mat (land / done) */
  onMat: boolean;
  time: number;
  phaseTime: number;

  // body anchor: pelvis position and spine up-vector (unit)
  root: Vec;
  up: Vec;
  fwd: Vec;
  /** the drawn chest normal's component along `fwd`: +1 the chest is on the
   *  `fwd` side, 0 edge-on (mid-turn), -1 the other side. A yaw is invisible in
   *  a pure side view without this: it flips the head profile, squashes the bib
   *  and swaps the near/far hip and shoulder lines. */
  front: number;
  /** how much of the turn's twist to draw (the chest roll's sin) */
  twist: number;

  // pose parameters (radians, relative to the body's `down`)
  thighNear: number;
  thighFar: number;
  kneeNear: number;
  kneeFar: number;
  ankleNear: number;
  ankleFar: number;

  legIK: boolean;
  /** the mat's solved knees and ankles, chosen by the sim against the previous
   *  frame's knee (nearest-solution continuation). The rig draws them as they
   *  are: an IK side test cannot be continuous through a straight leg. */
  legKneeNear?: Vec;
  legKneeFar?: Vec;
  legAnkleNear?: Vec;
  legAnkleFar?: Vec;
  footNear?: FootTarget;
  footFar?: FootTarget;

  armMode: 'pole' | 'free' | 'land';
  handTop?: Vec;
  handLow?: Vec;
  /** how far the drawn body is shifted toward the planted top hand so the
   *  shoulder stays within the arm's reach (0 when the athlete is not gripping
   *  or the hand is already reachable) */
  hang: Vec;
  handFreeNear?: Vec;
  handFreeFar?: Vec;
  /** direction the drawn elbow should bend for a free hand. The sim authors
   *  it perpendicular to the shoulder->hand chord, so the two-bone IK's elbow
   *  side is decided by a full-length dot instead of a near-parallel hint
   *  (a near-parallel hint let the elbow switch sides in one frame). */
  armBendNear?: Vec;
  armBendFar?: Vec;

  // pole
  tip: Vec;
  poleHand: Vec;
  bend: number;

  // run cosmetics
  runSpeed: number;
  lean: number;
  carry: number;
  dust: { x: number; y: number; vx: number; vy: number; life: number }[];

  // flags
  airborne: boolean;
  barHit: boolean;
  /** height and tumble of a knocked bar (physical, integrated in the sim) */
  barY: number;
  barRot: number;
  /** 0..1 shake left in the bar after the body brushes past it */
  barWobble: number;
  /** ponytail chain (world points, root anchored) for secondary motion */
  hair: Vec[];
  /** 0..1 how far the foam is pressed in under the landing body */
  matDent: number;
  /** 0..1 how far the box pad is pressed in under the planted pole */
  boxDent: number;
  cleared: boolean;
  curl: number;
}

export interface Result {
  cleared: boolean;
  barHit: boolean;
  peak: number;
  margin: number;
  /** which drawn part set the margin (diagnostic for the ladder/form audits) */
  marginPart: string;
  peakHand: number;
  airTime: number;
  landingSpeed: number;
  reason: string;
}

const vsub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const vlen = (a: Vec) => Math.hypot(a.x, a.y);


interface PoseSnapshot {
  thN: number; thF: number; knN: number; knF: number; anN: number; anF: number;
  root: Vec;
  up: Vec;
  hN?: Vec; hF?: Vec;
}

const lerpAng = (a: number, b: number, k: number): number => {
  let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * k;
};

export class VaultSim {
  stage: Stage = 'run';
  time = 0;
  stageTime = 0;

  // run
  hipX = C.START_X;
  hipY = 0.98;
  dist = 0;
  speed = 0;
  lean = 0;
  footNear: FootTarget = { x: C.START_X, y: 0, planted: true };
  footFar: FootTarget = { x: C.START_X - 1, y: 0, planted: false };
  dust: Frame['dust'] = [];

  // pole / athlete physics
  phi = C.PHI0;
  phiDot = 1.2;
  psi = C.PSI0;
  psiDot = 0;
  bend = 0;
  bendDot = 0;
  d = C.D0;
  dTarget = C.D0;

  cm: Vec = { x: 0, y: 0 };
  cmVel: Vec = { x: 0, y: 0 };

  plantQ = 1;
  runQ = 1;
  swingQ = -1;
  turnQ = -1;
  clickedSwing = false;
  clickedTurn = false;
  private swingApplied = false;
  private turnApplied = false;
  swingT = -1;
  turnT = -1;
  releaseTimer = -1;
  released = false;
  releaseAge = 0;
  /** wall-clock sim time the turn was called (or the untapped release): the
   *  chest's half-turn is authored from this, so it is the same readable spin
   *  every time instead of a velocity that ends wherever the tap quality left it */
  private turnStart = 0;
  /** air time at which the flyaway roll onto the back starts (-1 until then) */
  private rollAt = -1;
  /** how long that roll takes: solved from the fall still ahead at the hold */
  private rollDur = ROLL_MAX;
  /** the drawn knees' tuck through the flyaway roll: a turn taken with the legs
   *  folded reads as a tuck-turn, where the same turn with straight legs read
   *  as the flip the owner rejected */

  /** free-flight body angle (rad, 0 = upright, PI = inverted, 3PI/2 = flat on
   *  the back with the head toward the pit and the legs toward the runway) */
  bodyAng = 0;

  /** the flyaway roll's length: solved from the flight time the release
   *  already needs to land on the foam, so the roll onto the back is finished
   *  before the mat takes over. */
  private airDelay = 0.3;
  /** airTime at which the last drawn clearance point has left the bar plane:
   *  no capsule of the drawn body is within HEAD_CLEAR west of x = BAR_X any
   *  more. The bar's margin is the minimum of the drawn capsules' height over
   *  that plane, so once nothing drawn is near it the margin is frozen and the
   *  flyaway roll below cannot move the ladder it was tuned on. */
  private headCrossAt = -1;

  private airFromAng = 0;
  private releaseCurl = 0;
  private releaseLegs: { tn: number; tf: number; kn: number; kf: number; an: number; af: number } | null = null;
  /** the hands as the pole left them, in the flight's own arc coordinates, so
   *  the arc starts at the grip itself instead of a chord through the shoulder */
  private releaseArms: { n: { ang: number; rad: number }; f: { ang: number; rad: number } } | null = null;
  airTime = 0;
  peak = 0;
  peakHand = 0;
  margin = 99;
  marginPart = '';
  /** the shoes' pitches at the moment of contact: the land stage rolls them
   *  flat, lifting the ankle while a toe points down so the pitched shoe
   *  cannot cut into the foam */
  /** the pelvis position at the previous check, for its crossing of the bar */
  private pelvisPrev: { x: number; y: number } | null = null;
  /** the body has begun passing the bar (some part went above its plane) */
  private barPass = false;
  /** the surface the landing met: the foam or, past the pit, the track */
  private landSurface = C.MAT_TOP;
  private landFootPitch: { n: number; f: number } | null = null;
  /** the pole's drawn toe pitch on its last frame, so the flight's shoe curve
   *  starts exactly where the pointed shoe left off */
  private releaseToe = { n: Math.PI / 2, f: Math.PI / 2 };
  /** the landing feet in the body's own frame (down the body, out of the
   *  chest): a crash can still be head-down at contact, and pinning the feet in
   *  the world while the body pivots folds the legs double */
  private landFeetRel: { n: { down: number; chest: number }; f: { down: number; chest: number } } | null = null;
  private landFeetWorld: { n: Vec; f: Vec } | null = null;
  /** the drawn ankles on the last air frame: the land's IK targets start here
   *  and ease onto the foam so the leg cannot snap between the FK flight and
   *  the planted IK (a 64 cm seam jump at the contact) */
  private drawnFeet: { n: Vec; f: Vec } | null = null;
  /** the mat's knee and ankle per leg, carried frame to frame: the IK has two
   *  solutions and the one nearest last frame's knee is the only continuous
   *  choice (a hint direction is undecided when the leg is straight) */
  private legKnee: { n: Vec | null; f: Vec | null } = { n: null, f: null };
  private legAnkle: { n: Vec | null; f: Vec | null } = { n: null, f: null };
  /** the landT the mat legs were solved at: buildFrame is called more than once
   *  in a step (collision builds), and only the first may advance the knee */
  private kneeAt = -1;
  /** the drawn foot target on the mat, rate-limited: the land's own foot path
   *  can move a step's worth in a frame at the contact, and the drawn legs
   *  must not snap even though the body's physics is allowed to */
  private drawFoot: { n: Vec; f: Vec } | null = null;
  private stepDt = 1 / 240;
  private matDent = 0;
  private boxDent = 0;
  barHit = false;
  cleared = false;
  crossedBar = false;
  landImpact = 0;
  landY = 0;
  landT = 0;
  landingSpeed = 0;
  result: Result | null = null;

  // cached hand geometry for the current step
  handTop: Vec = { x: 0, y: 0 };
  handLow: Vec = { x: 0, y: 0 };
  tip: Vec = { x: 0, y: 0 };

  onFootstrike: ((t: number, near: boolean) => void) | null = null;
  onTakeoff: (() => void) | null = null;
  onSwing: (() => void) | null = null;
  onRelease: (() => void) | null = null;
  onBarHit: (() => void) | null = null;
  onLand: ((impact: number) => void) | null = null;
  onStrideCycle: ((t: number, index: number) => void) | null = null;

  private lastStep = 0;
  private lastStrideCycle = -1;
  private frameCache: Frame | null = null;
  private lastPose: PoseSnapshot | null = null;
  private blendFrom: PoseSnapshot | null = null;
  /** last frame's two-hand body shift, so the circle-pair branch stays
   *  continuous through the end of the swing */
  private gripBranch: Vec | null = null;
  /** last drawn body root, so the drawn body cannot jump between frames */
  private drawnRootPos: Vec | null = null;
  /** whether the seam blend also carries the body's up-vector. On the air->land
   *  seam the body is continuous and already turning at the settle's cap, so
   *  easing the up in from the frozen flight pose doubled the drawn rate; the
   *  limbs still blend, the up hands over at once. */
  private blendUp = true;
  private takeoffFeet: { n: FootTarget; f: FootTarget } | null = null;
  /** bar wobble from a near miss (decays every step) */
  barWobble = 0;
  private lastWobbleT = -1;
  // released pole: a rod hinged in the box, gravity + damping + the bend's recoil
  private freeA = 0;
  private freeW = 0;
  private freeBend = 0;
  private freeBendV = 0;
  // knocked bar: gravity, a tumble, a damped landing on the foam
  barY = C.BAR_H;
  private barVy = 0;
  barRot = 0;
  private barRotV = 0;
  /** ponytail: verlet points, [0] is the anchor at the back of the head */
  private hairPts: Vec[] = [];
  private hairPrev: Vec[] = [];

  reset(): void {
    this.stage = 'run';
    this.time = 0;
    this.stageTime = 0;
    this.hipX = C.START_X;
    this.hipY = 0.98;
    this.dist = 0;
    this.speed = C.RUN_ACCEL * 0.55;
    this.lean = 0;
    this.dust = [];
    this.phi = C.PHI0;
    this.phiDot = 1.2;
    this.psi = C.PSI0;
    this.psiDot = 0;
    this.airDelay = 0.3;
    this.headCrossAt = -1;
    this.releaseCurl = 0;
    this.bend = 0;
    this.bendDot = 0;
    this.d = C.D0;
    this.dTarget = C.D0;
    this.plantQ = 1;
    this.runQ = 1;
    this.swingQ = -1;
    this.turnQ = -1;
    this.clickedSwing = false;
    this.clickedTurn = false;
    this.swingApplied = false;
    this.turnApplied = false;
    this.swingT = -1;
    this.turnT = -1;
    this.releaseTimer = -1;
    this.released = false;
    this.releaseAge = 0;
    this.turnStart = 0;
    this.rollAt = -1;
    this.bodyAng = 0;
    this.airTime = 0;
    this.peak = 0;
    this.peakHand = 0;
    this.margin = 99;
    this.marginPart = '';
    this.barHit = false;
    this.cleared = false;
    this.landImpact = 0;
    this.landY = 0;
    this.landT = 0;
    this.landingSpeed = 0;
    this.result = null;
    this.barY = C.BAR_H;
    this.barVy = 0;
    this.barRot = 0;
    this.barRotV = 0;
    this.freeA = 0;
    this.freeW = 0;
    this.freeBend = 0;
    this.freeBendV = 0;
    this.crossedBar = false;
    this.lastStep = 0;
    this.lastStrideCycle = -1;
    this.frameCache = null;
    this.blendFrom = null;
    this.blendUp = true;
    this.lastPose = null;
    this.gripBranch = null;
    this.drawnRootPos = null;
    this.takeoffFeet = null;
    this.barWobble = 0;
    this.lastWobbleT = -1;
    this.hairPts = [];
    this.hairPrev = [];
    this.matDent = 0;
    this.boxDent = 0;
    // every per-attempt energy/load accumulator: a restart mid-vault must
    // not hand the next attempt the previous one's stored push or pole load
    this.pushEnergy = 0;
    this.bendKick = 0;
    this.swingBudget = 0;
    this.swingUsed = 0;
    // the attempt's approach quality and flight state belong to it too: a
    // restart is a fresh vault, not the previous one with new timing
    this.runQ = 1;
    this.plantQ = 1;
    this.cm = { x: 0, y: 0 };
    this.cmVel = { x: 0, y: 0 };
    this.airFromAng = 0;
    this.releaseLegs = null;
    this.pelvisPrev = null;
    this.barPass = false;
    this.landSurface = C.MAT_TOP;
    this.landFootPitch = null;
    this.landFeetRel = null;
    // start in the running gait: stale feet from a previous attempt would
    // otherwise glide across the whole runway to catch up with the cycle
    this.footNear = this.gaitFoot(0, 0);
    this.footFar = this.gaitFoot(-0.5, 0.5);
    this.updateRunGeometry();
  }

  // ---------------------------------------------------------------- run ----

  private runTargetSpeed(): number {
    // the approach is the practiced approach at every rhythm; the run taps
    // feed the launch power instead of changing the gait
    return C.RUN_TOP - (C.RUN_TOP - C.RUN_ACCEL) * Math.exp(-this.dist / 8.2);
  }

  private gaitCycle(): number {
    const cycle = (this.hipX - C.START_X) / (2 * C.STEP_LEN);
    return cycle;
  }

  /** world foot pitch through the swing (toe-off rolls down, the reach is toes up,
   *  contact is flat) so the foot never snaps between the planted and shin poses */
  private footPitch(u: number): number {
    const keys = FOOT_PITCH;
    for (let i = 1; i < keys.length; i++) {
      if (u <= keys[i][0]) {
        const [a, va] = keys[i - 1];
        const [b, vb] = keys[i];
        return lerp(va, vb, smooth(clamp((u - a) / (b - a), 0, 1)));
      }
    }
    return 0;
  }

  /** world foot placement for a leg at cycle fraction p (0..1) */
  private gaitFoot(cycle: number, p: number): FootTarget {
    const cycleStartHip = C.START_X + cycle * 2 * C.STEP_LEN;
    // short stance, foot under the body: a longer stance or a bigger reach puts
    // the planted ankle past the leg's 0.90 m and the IK leaves it hovering
    const stance = 0.11;
    const plantX = cycleStartHip + 0.1 * C.STEP_LEN;
    if (p < stance) {
      // ankle height, so the sole sits on the track instead of through it
      return { x: plantX, y: 0.045, planted: true, ang: 0 };
    }
    const u = (p - stance) / (1 - stance);
    const nextPlant = plantX + 2 * C.STEP_LEN;
    const lift = Math.sin(Math.PI * Math.pow(u, 0.82));
    const x = lerp(plantX, nextPlant, smooth(u * 0.96 + 0.02)) - 0.16 * Math.sin(Math.PI * u) * (1 - u);
    // lift from and land on the planted ankle height, so toe-off and footstrike
    // are continuous and the rolling toe never dips through the track
    const y = 0.045 + 0.5 * Math.pow(lift, 1.05);
    return { x, y, planted: false, ang: this.footPitch(u) };
  }

  private updateRunGeometry(): void {
    const cycle = this.gaitCycle();
    const pn = ((cycle % 1) + 1) % 1;
    // the far leg is half a cycle behind in phase, not a half-cycle index: using
    // floor(cycle) + 0.5 teleported its target a whole stride at every boundary
    const cf = cycle + 0.5;
    const pf = ((cf % 1) + 1) % 1;
    const n = this.gaitFoot(Math.floor(cycle), pn);
    // half a stride behind: the far plants must alternate with the near's, so
    // the base index is a half-integer, not the floor of its phase
    const f = this.gaitFoot(Math.floor(cf) - 0.5, pf);
    // never let the foot pass below ground, and never let a gait tick teleport
    // it: a step boundary can otherwise move a foot over a metre in one frame
    const limit = (prev: FootTarget, next: FootTarget): FootTarget => {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const d = Math.hypot(dx, dy);
      // safety only: a real gait swing peaks near 0.16 m per 1/120 s tick, so this
      // must not govern normal motion or the foot lags the plant and flips late
      const max = 0.24;
      if (d <= max || d < 1e-6) return next;
      return { ...next, x: prev.x + (dx / d) * max, y: prev.y + (dy / d) * max };
    };
    this.footNear = limit(this.footNear, { ...n, y: Math.max(n.y, 0) });
    this.footFar = limit(this.footFar, { ...f, y: Math.max(f.y, 0) });
  }

  private emitFootstrike(): void {
    const cycleIdx = Math.floor(this.gaitCycle() * 2);
    if (cycleIdx !== this.lastStep) {
      const near = cycleIdx % 2 === 0;
      this.lastStep = cycleIdx;
      this.onFootstrike?.(this.time, near);
    }
    const cIdx = Math.floor(this.gaitCycle());
    if (cIdx !== this.lastStrideCycle) {
      this.lastStrideCycle = cIdx;
      this.onStrideCycle?.(this.time, cIdx);
    }
  }

  /** Plant animation parameter 0..1 over the last strides. */
  plantT(): number {
    return clamp((this.hipX - C.PLANT_START_X) / (C.TAKEOFF_HIP_X - C.PLANT_START_X), 0, 1);
  }

  /** The body's forward lean (from vertical, radians) at the plant: a small
   *  angle, because the athlete stands under the grip. Derived from the same
   *  plant geometry the takeoff's CM is built from, so the run's last strides
   *  straighten to the pose the pole stage draws instead of snapping to it. */
  private plantLean(): number {
    const a = this.finalPlantAngle();
    const hand = { x: C.BOX_X - C.GRIP * Math.cos(a), y: C.BOX_Y + C.GRIP * Math.sin(a) };
    const cycle = (C.TAKEOFF_HIP_X - C.START_X) / (2 * C.STEP_LEN);
    const p = ((cycle % 1) + 1) % 1;
    const hipY = gaitHipY(p) + 0.05;
    const lean = runLeanAt(1);
    const cm = { x: C.TAKEOFF_HIP_X + Math.sin(lean) * 0.09, y: hipY + 0.12 };
    return -Math.atan2(cm.x - hand.x, hand.y - cm.y);
  }

  /** final pole angle below horizontal. Fixed at the practiced plant angle: the
   *  plant timing changes the launch power, never the plant position. */
  private finalPlantAngle(): number {
    // A real plant takes the pole at 24-30 deg above the horizontal. This one
    // is at the shallow end so the top grip sits at the height a standing
    // vaulter's extended arm reaches (see C.PLANT_ANGLE_DEG): the athlete can
    // plant and leave the track instead of being hung from the grip. The angle
    // is fixed: a mistimed plant changes the power, never the practiced plant.
    return C.PLANT_ANGLE_DEG * D2R;
  }

  private runHand(): Vec {
    const e = smooth(this.plantT());
    const a = this.finalPlantAngle();
    // The elite carry: the top hand rides at the hip (the elbow folds, the pole
    // sits along the body), not a straight arm held out in front; the hand
    // settles onto the grip over the last strides, and its height rises over
    // the second half of the approach (not the final stride, which read as a
    // plunge), with a small stride bob so the hands look loaded instead of
    // glued. At the plant (e = 1) this is exactly the grip the pole stage
    // reads its initial state from, so the carry only changes the drawn path.
    const rise = smooth(clamp((e - 0.3) / 0.7, 0, 1));
    const phase = ((this.gaitCycle() % 1) + 1) % 1;
    const bob = Math.cos(4 * Math.PI * (phase - 0.12)) * 0.012 * (1 - e);
    return {
      x: this.hipX + lerp(-0.02, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, e),
      y: lerp(1.02, C.BOX_Y + C.GRIP * Math.sin(a), rise) + bob,
    };
  }

  /** Bend the carried pole is allowed: straight until the plant, ~0.02 mid-run. */
  private runBend(): number {
    return 0.02 * Math.sin(Math.PI * this.plantT());
  }

  /** 0 at the first step, 1 at the takeoff. */
  runProgress(): number {
    return clamp((this.hipX - C.START_X) / (C.TAKEOFF_HIP_X - C.START_X), 0, 1);
  }

  private runPole(): { tip: Vec; hand: Vec } {
    const hand = this.runHand();
    // The drop: the pole is carried ~50 degrees above the run's line and laid
    // back over the first half of the approach, then aimed at the box over the
    // second half (a final-stride aim whipped the tip down ~80 degrees and
    // read as a plunge). A small stride roll keeps the carried pole loaded
    // instead of glued to a fixed line.
    const drop = smooth(clamp(this.runProgress() / 0.45, 0, 1));
    const aim = smooth(clamp((this.runProgress() - 0.52) / 0.48, 0, 1));
    const phase = ((this.gaitCycle() % 1) + 1) % 1;
    const roll = Math.sin(4 * Math.PI * (phase - 0.12)) * 0.5 * (1 - aim);
    const carried = (lerp(-52, -16, drop) + roll) * D2R;
    const bx = C.BOX_X - hand.x;
    // aim the drawn tip at the box's mouth (the front lip at the surface),
    // not its floor: a fixed-length pole aimed at the floor crossed the runway
    // 0.3 m before the box
    const by = 0 - hand.y;
    const bl = Math.hypot(bx, by) || 1;
    const dx = Math.cos(carried) * (1 - aim) + (bx / bl) * aim;
    const dy = -Math.sin(carried) * (1 - aim) + (by / bl) * aim;
    const dl = Math.hypot(dx, dy) || 1;
    const dir = { x: dx / dl, y: dy / dl };
    // the tip is one grip from the hand minus the bend, so the aimed pole
    // reaches the back of the box exactly on the takeoff frame
    const reach = C.GRIP - this.runBend();
    const tip = { x: hand.x + dir.x * reach, y: hand.y + dir.y * reach };
    // the mouth is close enough that the aimed pole dips just inside the box;
    // until then no part of the carried pole may go under the track
    if (tip.y < 0 && tip.x < C.BOX_X - 0.02) {
      return { tip: { x: tip.x, y: 0 }, hand };
    }
    return { tip, hand };
  }

  private updateRun(dt: number): void {
    this.speed += (this.runTargetSpeed() - this.speed) * Math.min(1, dt * 3.2);
    this.dist += this.speed * dt;
    this.hipX = C.START_X + this.dist;

    const cycle = this.gaitCycle();
    const p = ((cycle % 1) + 1) % 1;
    this.hipY = gaitHipY(p);
    // The runway lean is the drive of the run. Into the plant the vaulter
    // straightens tall under the grip, so the lean eases to the plant's own
    // small forward angle: at the takeoff the top arm is extended, the chest is
    // up and the shoulder is over the takeoff foot, which is exactly the pose
    // the pole stage's grip solve draws from its first frame.
    const runLean = runLeanAt(this.speed / C.RUN_TOP);
    const plantK = smooth(clamp((this.plantT() - 0.55) / 0.45, 0, 1));
    this.lean = lerp(runLean, this.plantLean(), plantK);

    this.updateRunGeometry();
    this.emitFootstrike();

    const t = this.plantT();
    // a toe-off rise, small enough that the planted foot stays on the track
    this.hipY += 0.05 * easeIn(clamp((t - 0.72) / 0.28, 0, 1));

    // dust on footstrike
    if (this.dust.length) {
      for (const d of this.dust) {
        d.life -= dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vy -= 1.2 * dt;
        d.vx *= 1 - 1.8 * dt;
      }
      this.dust = this.dust.filter((d) => d.life > 0);
    }

    if (this.hipX >= C.TAKEOFF_HIP_X) this.takeoff();
  }

  private takeoff(): void {
    const pole = this.runPole();
    // the pole is in the box from here on: the drawn tip and the pivot of the
    // released pole are the box, and the lower hand rides the planted pole
    this.tip = { x: C.BOX_X, y: C.BOX_Y };
    this.handTop = pole.hand;

    // initial pole state from the actual hand position
    this.phi = Math.atan2(pole.hand.x - C.BOX_X, pole.hand.y - C.BOX_Y);
    const chord = vlen(vsub(pole.hand, { x: C.BOX_X, y: C.BOX_Y }));
    this.bend = Math.max(0, C.GRIP - chord);
    this.handLow = polePoint(this.tip, this.handTop, this.bend, 1 - C.GRIP_GAP / C.GRIP);
    this.bendDot = -1.6;
    this.d = C.D0;
    this.psi = C.PSI0;
    // the tip presses into the pad and the foam dent starts clean
    this.boxDent = 1;
    this.matDent = 0;

    // athlete CM from the run pose (pelvis + a little)
    const up = { x: Math.sin(this.lean), y: Math.cos(this.lean) };
    const cm = { x: this.hipX + up.x * 0.09, y: this.hipY + 0.12 };
    this.psi = Math.atan2(cm.x - this.handTop.x, this.handTop.y - cm.y);
    this.d = clamp(vlen(vsub(cm, this.handTop)), 0.7, 1.6);

    // takeoff velocity: the practiced speed and angle every time; all four
    // timing taps feed the launch power at the release instead of changing
    // how the athlete moves
    const sp = this.speed;
    const ang = 22 * D2R;
    const v = { x: sp * Math.cos(ang), y: sp * Math.sin(ang) };

    // solve J [phiDot, psiDot] = v - cDot*e  for the exact CM velocity
    const e = { x: Math.sin(this.phi), y: Math.cos(this.phi) };
    const ep = { x: Math.cos(this.phi), y: -Math.sin(this.phi) };
    const b = { x: Math.sin(this.psi), y: -Math.cos(this.psi) };
    const bp = { x: Math.cos(this.psi), y: Math.sin(this.psi) };
    const c = C.GRIP - this.bend;
    const cdot = -this.bendDot;
    const rhs = { x: v.x - cdot * e.x, y: v.y - cdot * e.y };
    const a11 = c * ep.x;
    const a12 = this.d * bp.x;
    const a21 = c * ep.y;
    const a22 = this.d * bp.y;
    const det = a11 * a22 - a12 * a21;
    if (Math.abs(det) > 1e-6) {
      this.phiDot = (rhs.x * a22 - a12 * rhs.y) / det;
      this.psiDot = (a11 * rhs.y - rhs.x * a21) / det;
    } else {
      this.phiDot = 1.1;
      this.psiDot = 2.4;
    }
    // keep the opening posture sane
    this.phiDot = clamp(this.phiDot, -0.4, 2.4);
    this.psiDot = clamp(this.psiDot, 0.35, 2.2);

    this.cm = {
      x: this.handTop.x + this.d * b.x,
      y: this.handTop.y + this.d * b.y,
    };
    this.cmVel = v;
    this.peak = this.cm.y;
    this.peakHand = this.handTop.y;
    // the drawn feet at the takeoff are the running feet: the plant is on the
    // track. They are handed over to the authored plant pose by the takeoff
    // blend in buildFrame, so the shoes leave the track with the leg drive
    // instead of being lifted onto a hang before the jump starts.
    this.takeoffFeet = {
      n: { ...this.footNear },
      f: { ...this.footFar },
    };
    this.stage = 'pole';
    this.stageTime = 0;
    this.dust.push(
      { x: C.TAKEOFF_FOOT_X, y: 0.05, vx: -1.6, vy: 1.0, life: 0.7 },
      { x: C.TAKEOFF_FOOT_X - 0.3, y: 0.05, vx: -2.4, vy: 0.7, life: 0.9 },
    );
    // chalk kicked off the box pad as the pole is driven home
    for (let i = 0; i < 7; i++) {
      const a = 0.35 + i * 0.16;
      this.dust.push({
        x: C.BOX_X + 0.06,
        y: 0.06,
        vx: Math.cos(a) * (0.7 + 0.5 * Math.sin(i * 2.1)),
        vy: 0.9 + Math.abs(Math.sin(i * 1.7)) * 1.1,
        life: 0.55 + 0.35 * Math.abs(Math.cos(i * 1.3)),
      });
    }
    this.onTakeoff?.();
  }

  // --------------------------------------------------------------- pole ----

  swing(): void {
    if (this.stage !== 'pole' || this.clickedSwing) return;
    this.clickedSwing = true;
    // the tap records the power; the swing itself happens on the ideal beat in
    // stepPole, so a mistimed tap never changes the positions, only the height
    const err = this.stageTime - C.SWING_IDEAL;
    this.swingQ = clamp(1 - Math.pow(Math.abs(err) / C.SWING_W, C.TIMING_EXP), 0, 1);
    this.onSwing?.();
  }

  turn(): void {
    if (this.stage !== 'pole' || this.clickedTurn) return;
    this.clickedTurn = true;
    // the turn also happens on the ideal beat; the tap decides how much the
    // athlete pushes off the pole, so a mistimed turn only vaults lower
    const err = this.stageTime - C.TURN_IDEAL;
    const w = err < 0 ? C.TURN_EARLY_W : C.TURN_LATE_W;
    this.turnQ = clamp(1 - Math.pow(Math.abs(err) / w, C.TIMING_EXP), 0, 1);
    this.onSwing?.();
  }

  private pushEnergy = 0;
  private bendKick = 0;
  private swingBudget = 0;
  private swingUsed = 0;

  private bendTarget(): number {
    const t = this.stageTime;
    // The authored load: the drive and the swing pull the pole to its deepest
    // bend by 0.4 s and hold it through the swing, then the recoil returns it
    // to straight before the release. The peak is a fraction of the grip
    // (BEND_PEAK_PCT), not a stylized cap: a real 4.9 m vault's pole loses
    // 26-29% of its chord at peak, which is what the drawn arc shows. The pole
    // torque, the push brake and the release push are tuned together with this
    // depth: a deeper target needs a different torque and the same release
    // speed, so retune those with BEND_PEAK_PCT. tools/polecheck.ts guards the
    // measured peak band, the release and the clean vault.
    const peak = C.GRIP * C.BEND_PEAK_PCT - C.BEND_KICK;
    let shape: number;
    if (t < 0.4) shape = smooth(t / 0.4);
    else if (t < C.BEND_HOLD_END) shape = 1;
    else shape = Math.max(0, 1 - Math.pow((t - C.BEND_HOLD_END) / C.BEND_RETURN, 0.85));
    const kick = this.bendKick * Math.exp(-Math.max(0, t - (this.swingT > 0 ? this.swingT : 0.3)) * 3.2);
    return clamp(peak * shape + kick, 0, C.MAX_BEND);
  }

  private stepPole(dt: number): void {
    const t = this.stageTime;
    const poleFrame = this.buildFrame();
    this.checkBar(poleFrame);
    // the pole's own drawn toe pitch, handed to the flight's world-space shoe
    // curve: the release continues the pointed shoe instead of snapping it
    this.releaseToe = { n: airFootPitch(poleFrame, 'n'), f: airFootPitch(poleFrame, 'f') };

    // ---- pole bend spring
    const target = this.bendTarget();
    const w = C.BEND_SPRING_W;
    const zeta = C.BEND_SPRING_ZETA;
    const ba = w * w * (target - this.bend) - 2 * zeta * w * this.bendDot;
    this.bendDot += ba * dt;
    this.bendKick *= Math.exp(-dt * 2.2);
    this.bend += this.bendDot * dt;
    if (this.bend < 0) {
      this.bend = 0;
      this.bendDot = Math.max(0, this.bendDot * 0.2);
    }
    if (this.bend > C.MAX_BEND) {
      this.bend = C.MAX_BEND;
      this.bendDot = Math.min(0, this.bendDot);
    }

    // the athlete swings and turns on the ideal beats every time: the player's
    // taps only decide the power (the height), so every attempt shows the
    // perfect vault's positions
    if (!this.swingApplied && t >= C.SWING_IDEAL) {
      this.swingApplied = true;
      this.swingT = C.SWING_IDEAL;
      // the perfect vault's measured swing kick and work budget: the athlete
      // spends the same swing every time, the tap only sets the launch power
      this.bendKick = Math.max(this.bendKick, C.BEND_KICK);
      this.swingBudget = C.SWING_BUDGET;
      this.swingUsed = 0;
    }
    if (!this.turnApplied && t >= C.TURN_IDEAL) {
      this.turnApplied = true;
      // the perfect vault's measured turn: this impulse, the extension target
      // and the push are the practiced values at every tap quality
      this.turnT = C.TURN_IDEAL;
      this.turnStart = this.time;
      this.bendKick = Math.min(this.bendKick, -0.22);
      this.dTarget = 0.88;
      const ready = clamp((this.phi + 0.16) / 0.26, 0, 1) * clamp((this.psi - 1.55) / 0.7, 0, 1);
      // the lock-out absorbs the pole's forward whip: a real reaction, and what
      // keeps the hand from still flying east when the body lets go
      this.phiDot *= 1 - clamp(C.PUSH_BRAKE * ready, 0, 0.7);
      this.pushEnergy += C.PUSH_WORK * ready;
      this.releaseTimer = C.RELEASE_DELAY;
    }

    // ---- athlete extension / tuck: one keyed curve (the leap up, the tuck,
    // the extend across the bar) instead of four hand-written branches, so a
    // retune is a data edit
    let dT = piecewise(D_KEYS, t);
    if (this.turnT > 0) dT = lerp(dT, this.dTarget, smooth((t - this.turnT) / 0.2));
    const dRate = 5.5;
    const prevD = this.d;
    this.d += (dT - this.d) * Math.min(1, dRate * dt);
    if (this.d < 0.15) this.d = 0.15;
    const dDot = (this.d - prevD) / dt;
    // NOTE: the spin no longer gains through a made-up multiplier, but a
    // stepwise I(prev)/I(d) ratio compounds and can run away, so the arms'
    // angular-momentum exchange awaits a coupled solve.

    const e = { x: Math.sin(this.phi), y: Math.cos(this.phi) };
    const ep = { x: Math.cos(this.phi), y: -Math.sin(this.phi) };
    const b = { x: Math.sin(this.psi), y: -Math.cos(this.psi) };
    const bp = { x: Math.cos(this.psi), y: Math.sin(this.psi) };
    const c = C.GRIP - this.bend;

    const hand = { x: C.BOX_X + c * e.x, y: C.BOX_Y + c * e.y };
    const cm = { x: hand.x + this.d * b.x, y: hand.y + this.d * b.y };

    // ---- pole rotation
    const Rx = cm.x - C.BOX_X;
    const Ry = cm.y - C.BOX_Y;
    const R2 = Rx * Rx + Ry * Ry;
    const inertiaPole = C.MASS * R2 + C.POLE_INERTIA;
    const tauGravity = -C.MASS * C.G * Rx;
    const tauPole = C.POLE_TORQUE * this.bend * Math.max(0, Math.cos(this.phi));
    const tauDamp = -this.phiDot * 38;
    const phiAcc = (tauGravity + tauPole + tauDamp) / inertiaPole;
    this.phiDot += phiAcc * dt;
    this.phiDot = clamp(this.phiDot, -1.4, 4.0);
    this.phi += this.phiDot * dt;

    // ---- athlete rotation about the hand
    const tauBodyG = -C.MASS * C.G * this.d * Math.sin(this.psi);
    // centrifugal coupling keeps the body from collapsing through the pole
    const tauCent = C.MASS * this.d * c * this.phiDot * this.phiDot * Math.sin(this.psi - this.phi) * 0.17;
    let tauSwing = 0;
    if (this.swingT > 0) {
      const dtS = t - this.swingT;
      if (dtS >= 0 && dtS < 0.62) {
        const env = Math.sin(Math.min(1, dtS / 0.09) * Math.PI * 0.5) * Math.max(0, 1 - dtS / 0.62);
        // the athlete puts the same swing in every time; the tap quality is
        // spent on the release power instead of folding the shape
        tauSwing = C.SWING_TORQUE * env;
        // once the pole is past vertical the athlete is extending over the bar
        // and cannot load it any more
        if (this.phi > 0.06) tauSwing = 0;
        if (this.psiDot > 0.2) {
          this.swingUsed += tauSwing * this.psiDot * dt;
          if (this.swingUsed > this.swingBudget) tauSwing = 0;
        }
      }
    }
    const inertiaBody = C.MASS * this.d * this.d + 20;
    let tauBody = tauBodyG + tauCent + tauSwing;
    // The turn-over over the top. The swing has carried the body to the
    // inverted I; the turn is the athlete's own rotation back down onto the
    // laid-out crossing — the hips come down over the grip, the back turns to
    // the pit and the top arm locks out as the pole finishes straightening.
    // One critically damped follow of the reference beats (psi -> RELEASE_PSI
    // over the release delay), so the body arrives at the release with no
    // residual spin: the flight then starts from the attitude the pole drew.
    this.psiDot += (tauBody / inertiaBody) * dt;
    this.psiDot = clamp(this.psiDot, -5.5, 7.5);
    this.psi += this.psiDot * dt;

    // don't let the athlete rotate through the pole's plane
    if (this.psi > 3.32) {
      this.psi = 3.32;
      this.psiDot = Math.min(this.psiDot, 0.6);
    }
    if (this.psi < -0.9) {
      this.psi = -0.9;
      this.psiDot = Math.max(this.psiDot, 0);
    }

    this.handTop = hand;
    this.handLow = polePoint({ x: C.BOX_X, y: C.BOX_Y }, hand, this.bend, 1 - C.GRIP_GAP / C.GRIP);

    // recompute cm with the final angles
    this.cm = cm;
    // the link's own length change moves the CM too: the radial contraction
    // was missing from the release velocity (dDot was never in it)
    const ev = {
      x: this.bendDot * -e.x + c * this.phiDot * ep.x + this.d * bp.x * this.psiDot + dDot * b.x,
      y: this.bendDot * -e.y + c * this.phiDot * ep.y + this.d * bp.y * this.psiDot + dDot * b.y,
    };
    this.cmVel = ev;

    this.peak = Math.max(this.peak, this.cm.y);
    this.peakHand = Math.max(this.peakHand, hand.y);

    // release
    if (this.releaseTimer > 0) {
      this.releaseTimer -= dt;
      if (this.releaseTimer <= 0) this.release();
    }

    // test the pose this step ends on too, so the release frame is covered.
    // Only while still on the pole: after release() the stage is 'air' and this
    // frame would overwrite lastPose, losing the blend the release needs.
    if (this.stage === 'pole') {
      this.frameCache = null;
      this.checkBar(this.buildFrame());
    }
  }

  private release(): void {
    if (this.released) return;
    this.released = true;
    // the pole stage's last clock, before the stage resets: the drawn hand-over
    // angle is read at the beat the pole actually ended on
    const poleT = this.stageTime;
    this.stage = 'air';
    this.stageTime = 0;
    this.airTime = 0;

    const v = { ...this.cmVel };
    // the press: the practiced extension's work goes into a real lift off the
    // pole (E = 1/2 m v^2), not a weak step up
    const energy = this.pushEnergy;
    this.pushEnergy = 0;
    const dv = Math.min(C.PUSH_MAX, Math.sqrt(Math.max(0, (2 * energy) / C.MASS)) * C.PUSH_EFF);
    // all four taps feed one launch power: the athlete always performs the
    // practiced positions, but a mistimed tap launches that same vault lower.
    // The floor sits below the bar, so a vault with no taps at all still
    // misses even though it holds the perfect form.
    const topQ = 0.5 * (Math.max(0, this.swingQ) + Math.max(0, this.turnQ));
    const approachQ = 0.6 * Math.max(0, this.plantQ) + 0.4 * Math.max(0, this.runQ);
    const power = C.POWER_FLOOR + (1 - C.POWER_FLOOR) * topQ * approachQ;
    // The lock-out's work goes into the CM's rise; the forward carry is the
    // pole's own. A mistimed attempt delivers less of both — lower and shorter,
    // the same practiced pose.
    v.x *= power;
    v.y = (v.y + dv) * power;
    // Carry the vaulter into the middle of the pit: solve the landing from the
    // release's own fall, not from a fixed time. A poor vault releases lower
    // and flies longer, a good one releases higher but just as far, so every
    // landing arrives on the foam instead of overshooting it and being
    // dragged back after contact.
    // keep the horizontal speed the vault produced, bounded by what the plant
    // can physically hand over; the old version clamped the *landing position*,
    // which forced every vault onto one spot and hid a bad one
    v.x = clamp(v.x, 0.4, C.CARRY_MAX);
    this.cmVel = v;

    // Body angle for free flight: one explicit timeline, 0 = upright,
    // DRAWN_INVERT_ANGLE = the vertical I, DRAWN_INVERT_ANGLE - DRAWN_TURN = the
    // supine crossing, SUPINE_ANGLE = the settle onto the mat. It starts at the
    // I itself (the drawn pole frame the seam hands over) and only ever turns
    // the one way to the crossing: no reversal off the I, no wrap, no second
    // rotation owner. stepAir owns the one ease; the landing only applies the
    // settle. The old air started from min(psi, CROSS_ANGLE) — a step BACK off
    // the I — then rotated 141 deg on through the bottom, head first: the flip.
    // The gate: the air starts from the angle the pole stage actually DREW at
    // its last frame (drawnPsi), so a no-swing or late attempt is not handed
    // the vertical I for free — the old lead rule survives. A full swing hands
    // over the I, and the quarter turn to the crossing is all the rotation the
    // drawn body ever does after it.
    this.bodyAng = drawnPsi(this.psi, poleT);
    this.airFromAng = this.bodyAng;
    this.headCrossAt = -1;
    this.rollAt = -1;
    this.releaseCurl = curlAt(this.psi);
    // The quarter turn off the I is done BY the crossing: the drawn body is
    // supine as the hips reach the bar plane, and holds that attitude through
    // the fall. airDelay is the time the hips need to reach the bar plane (the
    // fallback covers a flight that never crosses it), so it is also the turn's
    // clock. It used to start the roll only after the hips cleared the bar, so
    // the athlete was still inverted and face-down at the plane — and then
    // rotated head-first through the bottom, which is the flip.
    const toBar = (C.BAR_X - this.cm.x) / Math.max(0.8, v.x);
    this.airDelay = clamp(toBar + 0.03, 0.18, 0.45);
    // the flyaway roll's own duration: tight, so the 199 deg turn onto the back
    // is done in the air instead of leaving the athlete floating upright
    const lv = this.vaultLegAngles();
    const lrow = this.turnT > 0 ? smooth(clamp((this.stageTime - this.turnT) / 0.18, 0, 1)) : 0;
    this.releaseLegs = {
      tn: this.bodyAng + lv.near.thigh - lrow * 0.6,
      tf: this.bodyAng + lv.far.thigh - lrow * 0.55,
      kn: lv.near.knee,
      kf: lv.far.knee,
      an: lv.near.ankle,
      af: lv.far.ankle,
    };
    {
      // the grip's own polar coordinates, measured once here (the chest roll at
      // the release is 0 or PI, so the chest-relative angle is well defined)
      const a0 = this.airFromAng;
      const u0 = { x: -Math.sin(a0), y: Math.cos(a0) };
      const f0 = { x: Math.cos(a0), y: Math.sin(a0) };
      // The chest-relative start angle divides by the chest's front. A full
      // turn takes the chest edge-on (front ~ 0) right at the release, and an
      // unclamped divide amplified float noise into a 0.3 m one-frame hand
      // jump. Floor the magnitude: the seam's own hand blend covers the few
      // centimetres the floored angle leaves off the actual grip.
      const fr0 = Math.cos(this.chestRoll());
      const fr = Math.abs(fr0) < 0.3 ? (fr0 < 0 ? -0.3 : 0.3) : fr0;
      const sh = {
        x: (this.lastPose?.root.x ?? this.cm.x) + u0.x * 0.5,
        y: (this.lastPose?.root.y ?? this.cm.y) + u0.y * 0.5,
      };
      const at = (h: Vec) => {
        const dx = h.x - sh.x;
        const dy = h.y - sh.y;
        return {
          ang: Math.atan2(dx * f0.x + dy * f0.y, dx * u0.x + dy * u0.y) / fr,
          rad: Math.hypot(dx, dy),
        };
      };
      this.releaseArms = { n: at(this.lastPose?.hN ?? this.handTop), f: at(this.lastPose?.hF ?? this.handLow) };
    }
    // from here the pole is free: a rod hinged in the box. It starts from the
    // pose the hands left it in, flicked back by the push-off.
    this.freeA = Math.atan2(this.handTop.y - C.BOX_Y, this.handTop.x - C.BOX_X);
    // the pole leaves the box flicked back toward the runway, not forward
    // into the mat
    this.freeW = Math.abs(this.phiDot) + 1.2;
    // seed the bend from the drawn chord, so the free hand starts exactly where
    // the loaded hand was and the equipment does not jump on the release frame
    this.freeBend = Math.max(0, C.GRIP - Math.hypot(this.handTop.x - C.BOX_X, this.handTop.y - C.BOX_Y));
    this.freeBendV = 0;
    this.onRelease?.();
  }

  // ---------------------------------------------------------------- air ----

  /** Seconds until the drawn CM reaches the foam on its current fall. Used to
   *  clock the flyaway roll so it always finishes in the air instead of being
   *  stretched onto the mat by a long flight. */
  private fallTimeToFoam(): number {
    const target = C.MAT_TOP + 0.22;
    const dy = Math.max(0.01, this.cm.y - target);
    const vy = this.cmVel.y;
    return (vy + Math.sqrt(Math.max(0.01, vy * vy + 2 * C.G * dy))) / C.G;
  }

  private stepAir(dt: number): void {
    this.airTime += dt;
    this.cmVel.y -= C.G * dt;
    // air drag: 0.5 rho Cd A / m ~ 0.0046 /m for a tumbling person
    const airSpeed = Math.hypot(this.cmVel.x, this.cmVel.y);
    this.cmVel.x -= this.cmVel.x * 0.0046 * airSpeed * dt;
    this.cmVel.y -= this.cmVel.y * 0.0046 * airSpeed * dt;
    this.cm.x += this.cmVel.x * dt;
    this.cm.y += this.cmVel.y * dt;

    // One clock owns the drawn body. The quarter turn off the I eases to the
    // supine crossing by the time the hips reach the bar plane; that attitude
    // is held while the head clears the plane (its clearance IS the bar's
    // margin, so it cannot move without retuning the ladder), and then one more
    // monotonic roll — the same direction, no short way back — carries the body
    // through INVERTED and onto its back, head toward the pit, legs back down
    // the runway. Both eases are smooth and clamped, so the drawn attitude can
    // never reverse or overshoot.
    const turnK = smooth(clamp(this.airTime / Math.max(0.16, this.airDelay), 0, 1));
    this.bodyAng = lerp(this.airFromAng, CROSS_ANGLE, turnK);
    // The flyaway is a fall onto the back, not a somersault. From the laid-out
    // crossing (chest up, hips leading, head back toward the runway) the trunk
    // rolls the SHORT way, through upright, onto the same supine pose the mat
    // holds: head pit-side, legs back toward the runway. The old long-way roll
    // went 78 -> 180 -> 277 deg and spent ~0.2 s fully head-down 3-4 m over the
    // pit, which read as a nosedive. This way never goes head-down at all.
    //
    // A 180 deg reorientation has to pass one vertical attitude, so the pass is
    // made as a tuck (FLIGHT_TUCK): the knees are already folded up against the
    // chest and the roll is clocked off the fall so it crosses upright late and
    // low, reading as sitting back onto the foam rather than standing up in
    // mid-air.
    if (this.rollAt < 0 && this.headCrossAt >= 0) {
      // the fall still ahead: solve y + vy t - g t^2 / 2 = foam, then leave a
      // tenth of a second for the contact itself
      const fall = this.fallTimeToFoam();
      this.rollAt = this.airTime + Math.min(ROLL_HOLD, fall * 0.12);
      this.rollDur = clamp(fall - (this.rollAt - this.airTime) - 0.1, ROLL_MIN, ROLL_MAX);
    }
    if (this.rollAt >= 0) {
      const flyK = smooth(clamp((this.airTime - this.rollAt) / this.rollDur, 0, 1));
      this.bodyAng = lerp(CROSS_ANGLE, SUPINE_ANGLE, flyK);
    }

    this.peak = Math.max(this.peak, this.cm.y);

    const frame = this.buildFrame();
    // the flyaway roll may only start once the whole drawn body is past the
    // plane — every capsule's west edge clear of x = BAR_X by HEAD_CLEAR, the
    // head's and the crown's included. The bar's margin is measured on those
    // same capsules, so this is exactly the invariant the ladder needs: from
    // here on no attitude change can touch a crossing.
    if (this.headCrossAt < 0) {
      let nearPlane = false;
      for (const sg of bodySegments(frame)) {
        // Only the TRUNK owns the roll's start. The head is the part whose
        // crossing sets the ladder's margin and it clears last, so on a clean
        // vault this is the old whole-body rule to the frame. A limb at the
        // plane cannot be at it below the bar without having set the margin
        // already (checkBar runs every frame), so the flight's fold may bring
        // a heel back over the plane without holding the turn behind it — the
        // old all-capsule rule did exactly that on a missed turn, and the roll
        // then started so late that the athlete met the foam still upright.
        const trunk = sg.key === 'torso' || sg.key === 'neck' || sg.key === 'head' || sg.key === 'pelvis';
        if (!trunk) continue;
        if (Math.min(sg.a.x - sg.ra, sg.b.x - sg.rb) > C.BAR_X + HEAD_CLEAR) continue;
        nearPlane = true;
        break;
      }
      if (!nearPlane) this.headCrossAt = this.airTime;
    }
    this.checkBar(frame);

    // ---- mat contact, measured on the drawn capsules (the same silhouette the
    // foam clamp uses, so a limb between joints cannot slip through the check)
    let low = Infinity;
    for (const sg of bodySegments(frame)) low = Math.min(low, sg.a.y - sg.ra, sg.b.y - sg.rb);
    const overMat = this.cm.x > C.MAT_X - C.MAT_HALF - 0.6 && this.cm.x < C.MAT_X + C.MAT_HALF + 0.6;
    if ((overMat && low <= C.MAT_TOP) || (low <= 0.4 && this.cm.y < 2.2)) {
      // land where the body actually arrives: dragging a far landing back onto
      // the mat teleported the body metres at contact, and the pit now reaches
      // far enough that normal landings arrive on the foam anyway
      this.landSurface = matSurfaceAt(this.cm.x);
      this.landImpact = clamp(-this.cmVel.y / 8, 0, 1.4);
      this.landingSpeed = Math.hypot(this.cmVel.x, this.cmVel.y);
      this.landY = this.cm.y;
      // the foam grabs: kill most of the forward slide on impact
      this.cmVel.x *= 0.3;
      const ank = (k: string) => clearancePoints(frame).find((p) => p.key === k);
      // keep the feet where the fall left them, so the first land frames bend
      // the same legs instead of snapping them to the foam in one frame
      const an = ank('anklen');
      const af = ank('anklef');
      this.landFootPitch = { n: airFootPitch(frame, 'n'), f: airFootPitch(frame, 'f') };
      // the same feet in the body's frame, so the land stage can hold them with
      // the torso while a crash pivots flat and only fold them in once it is
      // The chest offset is kept in the plain fwd frame, not the front-signed
      // one: `front` flips when the body comes to rest on its back, and a
      // flipped sign there reflected the far foot's offset and jumped the
      // drawn ankle 0.36 m on the contact frame.
      const rel = (p?: { x: number; y: number }) => {
        const dx = (p?.x ?? frame.root.x) - frame.root.x;
        const dy = (p?.y ?? frame.root.y) - frame.root.y;
        return { down: -(dx * frame.up.x + dy * frame.up.y), chest: dx * frame.fwd.x + dy * frame.fwd.y };
      };
      this.landFeetRel = { n: rel(an), f: rel(af) };
      // and where they actually are in the world: the feet stay on the foam
      // while the body rolls onto its back (a body-frame hold swung them 160
      // deg round the pelvis with the roll and flipped the leg IK's knee 0.9 m
      // in one frame)
      // Seed the mat's legs from the pose the flight last drew: its ankles and
      // knees, computed with the same hip construction the rig uses (a lying
      // body has no twist, so its hips are exactly root + side*hipHalf - 0.02
      // up). The land's foot target starts at that ankle and eases onto the
      // foam, and the knee solution nearest this seed is the same knee the air
      // drew, so neither snaps at the contact.
      {
        const hip = (k: 'n' | 'f') => {
          const amt = 0.12 + 0.88 * Math.abs(frame.up.y);
          const sg = k === 'n' ? 1 : -1;
          return {
            x: frame.root.x + frame.fwd.x * amt * L.hipHalf * sg + frame.up.x * -0.02,
            y: frame.root.y + frame.fwd.y * amt * L.hipHalf * sg + frame.up.y * -0.02,
          };
        };
        const knee = (k: 'n' | 'f', ang: number): Vec => {
          const h = hip(k);
          const d = thighDir(ang);
          return { x: h.x + d.x * L.thigh, y: h.y + d.y * L.thigh };
        };
        this.legKnee = { n: knee('n', frame.thighNear), f: knee('f', frame.thighFar) };
        this.drawnFeet = {
          n: legAnkle(hip('n'), frame.thighNear, frame.kneeNear, frame.fwd, frame.up),
          f: legAnkle(hip('f'), frame.thighFar, frame.kneeFar, frame.fwd, frame.up),
        };
        this.legAnkle = { n: this.drawnFeet.n, f: this.drawnFeet.f };
      }
      this.landFeetWorld = {
        n: { x: an?.x ?? frame.root.x, y: an?.y ?? frame.root.y },
        f: { x: af?.x ?? frame.root.x, y: af?.y ?? frame.root.y },
      };
      this.stage = 'land';
      this.stageTime = 0;
      this.landT = 0;
      this.kneeAt = -1;
      this.drawFoot = null;
      this.cmVel.x *= 0.42;
      this.cmVel.y = 0;
      // foam dust where the body hits
      const puff = 4 + Math.round(this.landImpact * 7);
      for (let i = 0; i < puff; i++) {
        const a = 0.15 + i * 0.24;
        this.dust.push({
          x: this.cm.x + Math.cos(a) * 0.35,
          y: C.MAT_TOP + 0.06,
          vx: Math.cos(a) * (0.8 + 0.9 * this.landImpact) * 0.7,
          vy: 0.5 + 0.5 * this.landImpact + Math.abs(Math.sin(i * 1.9)) * 0.7,
          life: 0.5 + 0.4 * Math.abs(Math.cos(i * 1.1)),
        });
      }
      this.onLand?.(this.landImpact);
    }
  }

  private checkBar(frame: Frame): void {
    const bar = { x: C.BAR_X, y: C.BAR_H };
    const segs = bodySegments(frame);
    // the bar runs along the depth axis, so its cross-section is a point: any
    // drawn limb that comes within its radius is a real hit, even when only the
    // middle of a forearm or shin passes it between two joints
    // A near miss should read as a physical brush, but only the part that
    // actually passes through the bar's plane can brush it: gate on the crossing
    // clearance, not on proximity anywhere, and kick once per pass so a clear
    // vault never makes the bar twitch and a graze does not buzz for half a second.
    if (!this.barHit) {
      let closest = Infinity;
      for (const s of segs) {
        const y = planeSkinY(s);
        if (y === null) continue;
        closest = Math.min(closest, Math.abs(y - C.BAR_H) - C.BAR_R);
      }
      if (closest < 0.09 && this.time - this.lastWobbleT > 0.3) {
        this.barWobble = Math.max(this.barWobble, 1 - Math.max(0, closest) / 0.09);
        this.lastWobbleT = this.time;
      }
    }
    if (!this.barHit) {
      for (const s of segs) {
        const overlap = C.BAR_R - segClearance(bar, s);
        if (overlap > 0) {
          this.barHit = true;
          this.barY = C.BAR_H;
          this.barVy = 0.9;
          this.barRot = 0;
          this.barRotV = 1.4;
          // report the knock as a negative margin, so a graze that clips the
          // bar while the torso clears it still reads as a miss
          if (-overlap < this.margin) {
            this.margin = -overlap;
            this.marginPart = s.key;
          }
          this.onBarHit?.();
          break;
        }
      }
    }
    // The pass starts at the first part to go over the bar and lasts for the
    // rest of the flight: the margin is the tightest clearance of ANY drawn
    // part at the plane, including a leading foot or thigh that crosses before
    // the pelvis. Once the pass has begun, a part crossing the plane within
    // 0.6 m below the bar makes the margin negative (a graze under it, not a
    // clearance); anything deeper is plainly under the bar, not a near miss.
    // The outcome still requires the pelvis itself over the bar: a hand or foot
    // over it while the chest and pelvis pass under is not a clearance.
    const pel = segs.find((s) => s.key === 'pelvis');
    if (pel) {
      const p = { x: (pel.a.x + pel.b.x) / 2, y: pel.a.y };
      if (
        this.pelvisPrev &&
        (this.pelvisPrev.x - C.BAR_X) * (p.x - C.BAR_X) <= 0 &&
        Math.abs(p.x - this.pelvisPrev.x) > 1e-9
      ) {
        const u = (C.BAR_X - this.pelvisPrev.x) / (p.x - this.pelvisPrev.x);
        const y = this.pelvisPrev.y + (p.y - this.pelvisPrev.y) * u;
        const clearing = y - pel.ra - C.BAR_R - C.BAR_H;
        if (clearing < this.margin) {
          this.margin = clearing;
          this.marginPart = 'pelvis';
        }
        if (clearing > 0) this.crossedBar = true;
      }
      this.pelvisPrev = { x: p.x, y: p.y };
    }
    for (const s of segs) {
      // The margin is the drawn skin's clearance at the bar's plane, with the
      // same definition the arc audits use (barPlaneClearance): a capsule is
      // at the plane wherever its skin reaches BAR_X, not only where its
      // centreline crosses. The old centreline test skipped the head's disc
      // (a point capsule), so the card reported 0.22 m while the crown was
      // really 0.18 m above the bar.
      const clearing = barPlaneClearance(s);
      if (clearing === null) continue;
      if (clearing > 0) this.barPass = true;
      // once the pass has started, a part crossing the plane below the bar is
      // a miss even if nothing touches it (the body went under, not over)
      if (this.barPass && clearing > -C.BAR_GRAZE && clearing < this.margin) {
        this.margin = clearing;
        this.marginPart = s.key;
      }
    }
  }

  /** Released pole: a rod hinged in the box, gravity + damping, plus the bend
   *  springing back straight. Its fall is simulated, not a renderer timeline. */
  private stepFreePole(dt: number): void {
    const L = C.GRIP + C.POLE_ABOVE;
    this.freeW += (-(1.5 * C.G / L) * Math.cos(this.freeA) - 1.2 * this.freeW) * dt;
    this.freeA += this.freeW * dt;
    // The released pole falls onto the runway and lies there. It used to swing
    // past the horizontal on the box as a pivot and put the shaft under the
    // track; now it is caught at the ground and rests along it, half a turn
    // falling back over the runway side.
    // A released pole falls back off the box and lies on the runway (or the
    // front apron), not inside the landing mat. It used to rest on the foam's
    // top and put most of the shaft inside the 0.8 m pit.
    const runway = Math.PI - Math.asin(clamp((0 - C.BOX_Y) / L, -1, 1));
    if (this.freeA > runway) {
      this.freeA = runway;
      this.freeW = Math.abs(this.freeW) > 0.4 ? -this.freeW * 0.15 : 0;
    }
    // the bend springs back (under-damped, so it overshoots once and settles)
    this.freeBendV += (-70 * this.freeBend - 5.2 * this.freeBendV) * dt;
    this.freeBend += this.freeBendV * dt;
    if (this.freeBend < 0) {
      this.freeBend = 0;
      if (this.freeBendV < 0) this.freeBendV = 0;
    }
  }

  /** Knocked bar: gravity, a tumble about the peg line, damped on the foam. */
  private stepFreeBar(dt: number): void {
    const rest = C.MAT_TOP + 0.06;
    if (this.barY > rest || this.barVy > 0) this.barVy -= C.G * dt;
    this.barY += this.barVy * dt;
    // airborne it just spins with drag; once it is on the foam, contact settles it
    if (this.barY > C.MAT_TOP + 0.08) this.barRotV *= 1 - 1.2 * dt;
    else this.barRotV += (-14 * this.barRot - 6 * this.barRotV) * dt;
    this.barRot = clamp(this.barRot + this.barRotV * dt, -0.9, 0.9);
    if (this.barY <= rest) {
      this.barY = rest;
      this.barVy = Math.abs(this.barVy) > 0.7 ? -this.barVy * 0.28 : 0;
      this.barRotV *= 0.55;
    }
  }

  private stepLand(dt: number): void {
    this.landT += dt;
    // foam gives under the body: peak on impact, recover as the athlete settles
    const press = smooth(clamp(this.landT / 0.08, 0, 1));
    this.matDent = this.landSurface > 0
      ? Math.min(1, (0.35 + 0.65 * this.landImpact) * press * Math.exp(-Math.max(0, this.landT - 0.3) * 1.4))
      : 0;
    // the foam compression must ramp in: exp() alone is 1 on the first land
    // frame, which dropped the drawn hips 0.11 m in one frame on impact
    const comp = Math.exp(-this.landT * 7.5) * smooth(clamp(this.landT / 0.1, 0, 1));
    this.cmVel.x *= Math.exp(-dt * 4.2);
    this.cm.x += this.cmVel.x * dt;
    // the body keeps the place it landed on. On the foam the pad's edge stops
    // the slide (so the rest height can never jump); a body that came down on
    // the track past the pit stays there instead of being pulled back.
    this.landSurface = matSurfaceAt(this.cm.x);
    if (this.landSurface > 0) {
      this.cm.x = clamp(this.cm.x, C.MAT_X - C.MAT_HALF, C.MAT_X + C.MAT_HALF);
    }
    // absorb: the body drops onto the mat, bounces once, then settles flat
    const drop = smooth(clamp(this.landT / 0.26, 0, 1));
    const rest = this.landSurface + 0.15;
    this.cm.y = lerp(this.landY, rest, drop) - 0.14 * this.landImpact * comp;
    this.cm.y = Math.max(this.cm.y, this.landSurface + 0.12);
    // Settle onto the back: the rest is the flyaway's own attitude plus the
    // little give — head toward the pit, legs back toward the runway, chest up.
    // The pull is speed-capped: a crash arrival can still be head-down at
    // contact, and uncapped it whipped the drawn body round in a few frames.
    // The cap scales with the remaining turn: a normal landing is already
    // within the settle and only needs a quiet nudge, while a missed turn can
    // arrive with a half-turn to go and a flat 6 rad/s left it balancing on its
    // head for a visible beat.
    // The flyaway's own copy of the supine pose, whichever 2PI branch the air
    // ended in: the backward roll arrives at SUPINE_ANGLE (-81 deg), a crash can
    // arrive near SUPINE_WRAP (+279 deg). Both draw the same body, so the
    // settle pulls to the nearest copy instead of unwinding a whole turn.
    const settleTo = SUPINE_ANGLE + Math.PI * 2 * Math.round((this.bodyAng - SUPINE_ANGLE) / (Math.PI * 2));
    const angGap = settleTo - this.bodyAng;
    const settleRate = 6 + 4 * Math.min(1, Math.abs(angGap) / 1.6);
    this.bodyAng += clamp(angGap, -settleRate * dt, settleRate * dt);
    // the drawn body is held out of the foam by buildFrame's clamp (the cache
    // is dropped at the top of every step), so a head-first arrival cannot sink
    if (this.landT > 1.15) {
      this.stage = 'done';
      this.finish();
    }
  }

  private finish(): void {
    const cleared = !this.barHit && this.crossedBar && this.margin > 0;
    this.cleared = cleared;
    this.result = {
      cleared,
      barHit: this.barHit,
      peak: this.peak,
      // a bar hit measured its own overlap even when the pelvis never crossed,
      // so keep that number for the card; only a vault with neither a crossing
      // nor a hit has no margin to report
      margin: this.crossedBar || this.barHit ? this.margin : -9,
      marginPart: this.crossedBar || this.barHit ? this.marginPart : '',
      peakHand: this.peakHand,
      airTime: this.airTime,
      landingSpeed: this.landingSpeed,
      reason: this.barHit ? 'bar' : cleared ? 'clean' : 'short',
    };
  }

  // -------------------------------------------------------------- frame ----

  /** The chest's roll about the body's long axis, in radians: 0 with the chest
   *  square on the runway side at the plant, PI once the authored half-turn at
   *  the top has been made. The drawn front is cos(roll) and the torso's shear
   *  is sin(roll), so the same beat drives the shading sweep, the bib squash and
   *  the head profile; the roll then stays put, because the vaulter has turned
   *  onto that side for the bar and lands on it. */
  private chestRoll(): number {
    if (this.turnStart <= 0) return 0;
    return Math.PI * smooth(clamp((this.time - this.turnStart) / TURN_TIME, 0, 1));
  }

  /** Landing legs: the shoes are held in the body's own frame while the athlete
   *  pivots flat, then fold in to the supine rest (feet toward the runway, knees
   *  up) as the torso settles on the foam. Kept out of buildFrame so the landing
   *  failure paths (a head-down crash arrival) stay separate from the shared
   *  draw path. */
  private landLegs(
    root: Vec,
    up: Vec,
    fwd: Vec,
  ): {
    near: FootTarget;
    far: FootTarget;
    thighNear: number;
    thighFar: number;
    kneeNear: number;
    kneeFar: number;
    ankleNear: number;
    ankleFar: number;
  } {
    const settle = clamp(this.landT / 0.55, 0, 1);
    // on the back, head toward the pit: the legs lie along the mat toward the
    // runway, knees up, feet folded down onto the foam. A crash arrival can
    // still be head-down when it touches; keep the feet where the fall left them
    // until the body has pivoted near flat, then fold them in. Easing straight
    // away dragged the feet under the hips while the body was inverted and the
    // leg IK's knee flipped sides. Measured contacts already arrive flat (the
    // air roll finishes at the flight time), so this only guards a crash that
    // touches the mat before it has finished turning.
    const toFlat = Math.abs(Math.atan2(Math.sin(this.bodyAng - SUPINE_ANGLE), Math.cos(this.bodyAng - SUPINE_ANGLE)));
    const ease = smooth(clamp((this.landT - Math.min(0.5, toFlat * 0.16)) / 0.45, 0, 1));
    // captured together when the flight touches the foam, before the stage
    // becomes 'land', so both are set here
    const rel = this.landFeetRel!;
    const pitch = this.landFootPitch!;
    // The feet are held in the body's frame, not pinned in the world: the fall
    // leaves them a stride down the body, and they fold in toward the
    // runway-side rest as the athlete settles. For the normal landing the rest
    // lands them on the foam; a crash can pivot flat without dragging them under
    // the hips and snapping the leg IK's knee across the chord. The fold is
    // slowed over more of the settle so the drawn knee cannot pop a frame.
    // plain fwd, matching the offsets captured at the contact (see rel())
    const chestN = { x: fwd.x, y: fwd.y };
    const world = this.landFeetWorld!;
    // the feet rest on the foam until the roll is over, then fold to their
    // body-frame rest under the athlete
    // the planted feet are handed to the body frame early and slowly: the
    // pelvis barely slides after the impact (vx 3.5 -> 0.4 m/s), so the feet's
    // whole journey from the pike's east side back down the runway happens
    // relative to the body. A late hand-over compressed that 1.2 m into a few
    // frames and whipped the drawn knee round.
    const kWorld = smooth(clamp((this.landT - 0.04) / 0.58, 0, 1));
    const footAt = (k: 'n' | 'f', restDown: number): Vec => {
      const r0 = rel[k];
      const down = lerp(r0.down, restDown, ease);
      const chest = lerp(r0.chest, -0.08, ease);
      const body = { x: root.x - up.x * down + chestN.x * chest, y: root.y - up.y * down + chestN.y * chest };
      const w = world[k];
      // The feet come from the pike (out over the pit) to the knees-up rest
      // (back down the runway). A straight lerp between them sweeps the leg
      // THROUGH the torso: the shin crosses the chest and face for ~0.4 s. The
      // legs come down over the front of the body instead, so the path gets a
      // small lift at its middle — enough for the knee to clear the chest
      // capsule and no more (an arc around the pelvis lifted the feet 0.7 m).
      return {
        x: lerp(w.x, body.x, kWorld),
        y: lerp(w.y, body.y, kWorld) + 0.22 * Math.sin(Math.PI * kWorld),
      };
    };
        const fn = footAt('n', 0.52);
    const ff = footAt('f', 0.38);
    // The feet end flat on the mat with the toes carried back toward the runway,
    // soles down — the reference's landing (knees up, shoes pointing back the
    // way they came). Easing to a zero pitch instead laid the flat shoe pointing
    // at the pit, away from the approach, which is the direction the owner read
    // as backwards; the PI pitch with the shoe's mirror keeps the sole on the
    // foam rather than turning it to the sky.
    // The shoe rolls flat on the first tenth of the settle, ahead of the legs'
    // own fold: a landing foot slaps the foam while the leg is still long. At
    // the legs' fold rate the drawn shin swung under the shoe while the toe
    // still came the other way, and the shoe lay along the shin for ~6 frames
    // (a 187 deg ankle). The pitch rolls a hair past PI and rocks back, so the
    // shoe crosses the shin's line in about a frame instead of resting on it.
    // the slap is a hand's-width of roll per frame at most: a 0.16 s roll
    // keeps the drawn shoe's direction under 12 deg/frame at 120 fps even when
    // the flight hands it over pointing down the pit
    // The feet end flat on the mat with the toes carried back toward the
    // runway, soles down — the owner's landing (knees up, shoes pointing back
    // the way they came). The shoe rolls flat over the first tenth of the
    // settle, ahead of the legs' own fold, and holds that pitch through the
    // roll: a shoe that followed the drawn shin's perpendicular instead turned
    // sole-up while the legs were still long, and the toes stopped pointing
    // back down the runway, which is the read the feet work is judged on.
    const slapAt = smooth(clamp(this.landT / 0.16, 0, 1));
    const angN = lerpAng(pitch.n, Math.PI, slapAt);
    const angF = lerpAng(pitch.f, Math.PI, slapAt);
    // The shoe is still pitched from the flight and rolls flat over the blend;
    // lift the ankle while the toe points down so the shoe cannot go through the
    // foam (a tilted arrival buried the toe 12 cm).
    // the surface the body actually landed on, not always the foam: a
    // landing past the pit must stand its shoes on the track, not at mat height
    const soleY = (p: number) => this.landSurface + 0.05 - Math.min(0, Math.sin(p)) * L.foot;
    fn.y = Math.max(fn.y, soleY(angN));
    ff.y = Math.max(ff.y, soleY(angF));
    // The arc keeps every target at least 0.34 m from the pelvis, so the leg's
    // IK never sees a collapsed chord; the sole clamp above keeps the shoe on
    // the foam. The near foot is the one the roll stands on, so it is the one
    // held a little further out.
    const legOut = (p: Vec, r: number): Vec => {
      const dx = p.x - root.x;
      const dy = p.y - root.y;
      const d = Math.hypot(dx, dy) || 1e-3;
      if (d >= r) return p;
      return { x: root.x + (dx / d) * r, y: root.y + (dy / d) * r };
    };
    // the floor ramps in: at the seam the flight hands the feet over close to
    // the body (the roll tucked them), and applying the full 0.44 m floor on
    // the first mat frame yanked them out — the knee jumped 0.31 m in 1/120 s
    const outK = smooth(clamp(this.landT / 0.18, 0, 1));
    const fnOut = legOut(fn, lerp(0.06, 0.44, outK));
    const ffOut = legOut(ff, lerp(0.06, 0.38, outK));
    fn.x = fnOut.x; fn.y = Math.max(fnOut.y, soleY(angN));
    ff.x = ffOut.x; ff.y = Math.max(ffOut.y, soleY(angF));
    const legW = lerp(94, 86, settle) * D2R;
    return {
      near: { x: fn.x, y: fn.y, planted: true, ang: angN, flip: true },
      far: { x: ff.x, y: ff.y, planted: true, ang: angF, flip: true },
      thighNear: -legW + 0.06,
      thighFar: -legW - 0.08,
      kneeNear: lerp(1.12, 1.32, settle),
      kneeFar: lerp(1.02, 1.2, settle),
      ankleNear: 0.1,
      ankleFar: 0.1,
    };
  }

  buildFrame(): Frame {
    const st = this.stage;
    let root: Vec;
    let up: Vec;
    let fwd: Vec;
    let thighNear = 0;
    let thighFar = 0;
    let kneeNear = 0;
    let kneeFar = 0;
    let ankleNear = 0;
    let ankleFar = 0;
    let legIK = false;
    let footNear = this.footNear;
    let footFar = this.footFar;
    let armMode: Frame['armMode'] = 'pole';
    let handTop: Vec | undefined = this.handTop;
    let handLow: Vec | undefined = this.handLow;
    let handFreeNear: Vec | undefined;
    let handFreeFar: Vec | undefined;
    // the free-arm arc is authored as angles about the shoulder; the targets are
    // resolved AFTER the seam blend, against the root/up that are actually drawn
    let armAngN = 0, armRadN = 0, armAngF = 0, armRadF = 0, armFree = false;
    let seamKh = 1;
    let armBendNear: Vec | undefined;
    let armBendFar: Vec | undefined;
    let tip = this.tip;
    let poleHand = this.handTop;
    let bend = this.bend;
    let hang: Vec = { x: 0, y: 0 };
    // The chest's whole roll owns both turn cues: cos(roll) is the drawn front
    // (the head's profile, the bib, the near/far shading) and sin(roll) the
    // torso's shear. One timeline, so no stage seam can snap or drift them:
    // 0 with the chest square on the bar's side, PI after the authored
    // half-turn at the top, 2PI once the body has rolled onto its back.
    const roll = this.chestRoll();
    let front = Math.cos(roll);
    const twist = Math.sin(roll);
    // The crossing and the landing are supine: the chest cue faces the sky. The
    // turn's roll is a pole-stage cue — carrying it into the air left
    // front = -1 on the laid-out body (the bib and face drawn at the mat) and,
    // with the free-arm frame keyed to front, spun the hands a radian a frame
    // during the turn. Hand it over to +1 over the seam instead.
    // One hand-over, at the release only: the air starts from the pole's rolled
    // front and reaches +1 within 0.12 s. The landing must NOT re-run that blend
    // from cos(roll) = -1: it would sweep every chest-relative arm angle through
    // zero again on the mat, snapping the free hands ~19 cm in a frame.
    if (st === 'air') {
      front = lerp(front, 1, smooth(clamp(this.stageTime / 0.12, 0, 1)));
      // The flyaway's roll onto the back: as the drawn body passes vertical
      // (where the chest is edge-on and the swap is hidden — the renderer
      // squashes the face to a tenth and blends the limb shading to neutral)
      // the chest goes round to the far side, so the athlete finishes with the
      // chest to the sky instead of face-down. In this side-on rig `front` is
      // what carries that facing, and it stays at -1 through the landing.
      const chestFlip = chestFlipAt(this.bodyAng);
      front *= 1 - 2 * chestFlip;
    } else if (st === 'land' || st === 'done') {
      // the same facing cue as the air, driven by the body's own angle: the
      // chest turns to the sky as the body rolls onto its back on the mat. A
      // hard -1 here stepped the bib and the face 2.0 in one frame at the
      // contact (the flight now holds the crossing attitude almost to the foam,
      // so it can no longer arrive with the flip already done).
      const chestFlip = chestFlipAt(this.bodyAng);
      front = 1 - 2 * chestFlip;
    }

    if (st === 'run') {
      const lean = this.lean;
      up = { x: Math.sin(lean), y: Math.cos(lean) };
      fwd = { x: Math.cos(lean), y: -Math.sin(lean) };
      // the pelvis rides a touch below the simulated hip so the 0.90 m legs can
      // reach the planted foot. It used to ride 0.13 lower, which also put the
      // shoulder 0.13 under the carried pole and drew a permanently long arm.
      root = { x: this.hipX - up.x * 0.06, y: this.hipY - 0.04 };
      // Rise into the plant: the final stride's flight-phase hip dips a few
      // centimetres low just before the takeoff, which would leave both grips
      // a touch beyond the arms' reach and draw the hands short on the pole.
      // The athlete extends into the plant instead.
      const plantLift = 0.97 * smooth(clamp((this.plantT() - 0.4) / 0.3, 0, 1));
      root.y = Math.max(root.y, plantLift);
      legIK = true;
      const p = this.runPole();
      tip = p.tip;
      poleHand = p.hand;
      handTop = p.hand;
      // both hands carry the pole. The lower grip is solved below against the
      // far arm's reach: a full 0.5 m split dragged the torso to it on a low
      // carry, while a clasped pair had to slide apart at the plant.
      bend = 0;
      // The plant is a real plant: the grip sits at the height a standing
      // vaulter's extended arm reaches, so the athlete stays on the track to
      // the takeoff frame instead of being lifted to an out-of-reach grip. The
      // old last-stride "leap" hung the drawn body from the hand here, which
      // put both shoes 0.6 m in the air before the pole stage even began.
      hang = { x: 0, y: 0 };
      // The lower hand rides the pole below the top hand at the real 0.5 m grip,
      // capped by how far down the shaft the far arm can reach. The cap is
      // solved against the reach so the IK never draws the hand short of the
      // pole, and it widens as the drive lifts the grip: the hands are already
      // split by the takeoff. The pole stage used to slide the lower hand down
      // the shaft in its first 0.22 s, which read as a fumble at the plant.
      const pd = vsub(p.tip, p.hand);
      const pl = vlen(pd) || 1;
      const dir = { x: pd.x / pl, y: pd.y / pl };
      const shF = gripShoulders(root, up, fwd, 0, 0).f;
      // the pole is a ray from the top hand: the far hand may sit anywhere on
      // it inside the reach circle, and the grip is the ray's exit point when
      // that comes first (the hand itself can be inside the circle)
      const gap = clamp(Math.min(C.GRIP_GAP, rayReach(shF, p.hand, dir)), 0, C.GRIP_GAP);
      handLow = { x: p.hand.x + dir.x * gap, y: p.hand.y + dir.y * gap };
      // arms carry the pole
      thighNear = 0;
      thighFar = 0;
      kneeNear = 0;
      kneeFar = 0;
    } else if (st === 'pole') {
      // Invert with the physics: the drawn body goes head-down, hips above the
      // grip, and the cap only stops it just short of the physics' roll past
      // vertical. The bar is judged on this drawn frame, so the cap is gameplay,
      // not decoration.
      const drawPsi = drawnPsi(this.psi, this.stageTime);
      const u = { x: -Math.sin(drawPsi), y: Math.cos(drawPsi) };
      up = u;
      // Hand over the body's tilt from the plant stride: on the runway the
      // athlete leans into the run, at the plant they straighten and rise under
      // the grip. The grip placement below must use this same `up`, or the
      // hands would be solved for a body that is not the one drawn. The seam
      // blend at the end of this function skips the pole stage's root/up for
      // exactly that reason.
      if (this.blendFrom) {
        const k = smooth(clamp(this.stageTime / STAGE_SEAM_TIME, 0, 1));
        const bu = this.blendFrom.up;
        up = { x: lerp(bu.x, u.x, k), y: lerp(bu.y, u.y, k) };
        const ul = Math.hypot(up.x, up.y) || 1;
        up = { x: up.x / ul, y: up.y / ul };
      }
      fwd = { x: up.y, y: -up.x };
      // anchor the drawn pelvis slightly below the CM
      root = { x: this.cm.x - up.x * 0.1, y: this.cm.y - up.y * 0.1 };
      // the lower hand takes its real grip as the pole is planted; solve the
      // body placement against both grips so the lower (press) arm keeps its
      // full extension and the top-hand arm keeps its slight bend through the
      // press
      const loadIn = this.stageTime < 0.09 ? smooth(clamp(this.stageTime / 0.09, 0, 1)) : 1;
      const drawBend = this.bend * loadIn;
      const gripFrac = 1 - C.GRIP_GAP / C.GRIP;
      // Start the lower hand where the carry actually left it on the shaft: a
      // hand that already split to its grip on the drive is not slid down the
      // pole again in the first frames of the plant.
      let lowFrac = gripFrac;
      if (this.blendFrom) {
        const chord = Math.hypot(this.handTop!.x - C.BOX_X, this.handTop!.y - C.BOX_Y) || 1;
        const prevH = this.blendFrom.hF;
        const prevFrac = prevH
          ? clamp(1 - Math.hypot(prevH.x - this.handTop!.x, prevH.y - this.handTop!.y) / chord, 0, 1)
          : 1;
        const k = smooth(clamp(this.stageTime / 0.22, 0, 1));
        lowFrac = lerp(prevFrac, gripFrac, k);
      }
      // The turn-over closes the grip: the bottom hand slides up beside the
      // top one as the athlete comes over the top (a real vaulter lets the
      // lower hand go there), so the laid-out body can sit over the bar with
      // the top arm still on the pole instead of being dragged down the shaft
      // by a second, unreachable grip.
      // the grip closes over a longer beat than the attitude's turn-over: the
      // body slides from the two-hand hang onto the top arm while it is still
      // rising, so the move is ~5 m/s instead of a 18 m/s whip in the last
      // frames before the release
      const gripTurn = smooth(clamp((this.stageTime - C.DRAWN_TURN_START) / (C.DRAWN_TURN_END - C.DRAWN_TURN_START), 0, 1));
      lowFrac = lerp(lowFrac, 0.985, gripTurn);
      const drawLow = polePoint({ x: C.BOX_X, y: C.BOX_Y }, this.handTop!, drawBend, lowFrac);
      const drawCurl = curlAt(this.psi);
      // Both hands stay on the pole through the swing; the turn-over brings
      // them together and the air seam takes them off.
      const twoHang = gripShift(root, up, fwd, this.handTop!, drawLow, this.stageTime, drawCurl, twist, this.gripBranch ?? undefined);
      // carry the unblended runway-side branch to the next frame: the press
      // hangs under the hands, and the branch itself must stay continuous
      this.gripBranch = twoHang.preferred;
      // Every attempt draws the same two-hand, runway-side solve. A weak
      // approach or a late tap used to blend the drawn body back onto the old
      // centred hang; that pose sat the torso over the pole and left a graded
      // attempt literally holding the pole behind its back. The quality of the
      // jump already shows in the physical swing (psi) and in the pole, so the
      // drawn body now stays on the true line through every grade.
      // The two-hand solve owns the body through the swing. Over the turn-over
      // the hands come together and that solve is degenerate (both reach
      // circles coincide), so the body is placed on the ONE arm instead: the
      // top shoulder sits at the arm's reach along the direction the turn-over
      // wants it, which slides smoothly from "hanging under the grip" to "laid
      // out over the bar" and lands on the CM by the release. Blending the
      // two-intersection shift out instead jumped the drawn body 0.2 m in a
      // frame when the solve flipped branch.
      const reach = 0.61;
      const sh = { x: root.x + up.x * 0.4, y: root.y + up.y * 0.4 };
      const ddx = this.handTop!.x - sh.x;
      const ddy = this.handTop!.y - sh.y;
      const dd = Math.hypot(ddx, ddy) || 1;
      // close only the gap: the body slides toward the grip along its own
      // shoulder->hand line, never orbiting the grip (an orbit here whipped the
      // drawn pelvis 0.3 m in one frame through the turn-over)
      const pull = Math.max(0, 1 - reach / dd);
      const one = { x: ddx * pull, y: ddy * pull };
      // and it must be exactly on the CM at the release, where the flight
      // takes the body over
      const seamK = 1 - smooth(clamp((this.stageTime - 1.0) / (C.RELEASE_DELAY + 0.01), 0, 1));
      hang = {
        x: lerp(twoHang.shift.x, one.x, gripTurn) * seamK,
        y: lerp(twoHang.shift.y, one.y, gripTurn) * seamK,
      };
      root = { x: root.x + hang.x, y: root.y + hang.y };
      // Through the press to the invert the body swings around the top hand on
      // a smooth arc (gripShift); the 2 cm/frame safety clamp would lag that arc
      // and leave the top arm short of its target, so it yields while the swing
      // is under way. It still guards the frames either side of the arc.
      const swingFrom = L.gripSwingStart - L.gripSwingPad;
      const swingTo = L.gripSwingStart + L.gripSwingLen + L.gripSwingPad;
      const swing = this.stageTime > swingFrom && this.stageTime < swingTo;
      if (this.stageTime > DRAWN_ROOT_BLEND && this.drawnRootPos && !swing) {
        const step = 0.02;
        const d = Math.hypot(root.x - this.drawnRootPos.x, root.y - this.drawnRootPos.y);
        if (d > step) {
          const k = step / d;
          root = { x: this.drawnRootPos.x + (root.x - this.drawnRootPos.x) * k, y: this.drawnRootPos.y + (root.y - this.drawnRootPos.y) * k };
        }
      }
      this.drawnRootPos = { x: root.x, y: root.y };
      const v = this.vaultLegAngles();
      // the turn's row is a world-space sweep (thigh angles are world angles,
      // 0 = straight down): both legs swing from the runway side of the bar to
      // the pit side, so the turn reads even though the torso itself is fixed
      const row = this.turnT > 0 ? smooth(clamp((this.stageTime - this.turnT) / 0.18, 0, 1)) : 0;
      thighNear = drawPsi + v.near.thigh - row * 0.6;
      thighFar = drawPsi + v.far.thigh - row * 0.55;
      kneeNear = v.near.knee;
      kneeFar = v.far.knee;
      ankleNear = v.near.ankle;
      ankleFar = v.far.ankle;
      // takeoff: drive the running feet into the plant stance over a beat so the
      // legs do not snap on the first pole frame
      if (this.takeoffFeet && this.stageTime < TAKEOFF_BLEND) {
        const k = smooth(clamp(this.stageTime / TAKEOFF_BLEND, 0, 1));
        // match the rig's orthonormal body frame, so at the end of the blend the
        // IK feet land exactly on the authored pose instead of beside it
        const udot = fwd.x * up.x + fwd.y * up.y;
        const fol = Math.hypot(fwd.x - up.x * udot, fwd.y - up.y * udot) || 1;
        const fo = { x: (fwd.x - up.x * udot) / fol, y: (fwd.y - up.y * udot) / fol };
        // the drawn root already hangs from the hand, so the pose the feet
        // blend into is built from it directly
        const hr = root;
        const hN = { x: hr.x + fo.x * L.hipHalf + up.x * -0.02, y: hr.y + fo.y * L.hipHalf + up.y * -0.02 };
        const hF = { x: hr.x - fo.x * L.hipHalf + up.x * -0.02, y: hr.y - fo.y * L.hipHalf + up.y * -0.02 };
        // target the authored pose exactly (same helper as the rig), including
        // its foot pitch, so the blend has nothing left to snap at hand-over
        const poseN = legPose(hN, thighNear, kneeNear, ankleNear, fo, up);
        const poseF = legPose(hF, thighFar, kneeFar, ankleFar, fo, up);
        footNear = { x: lerp(this.takeoffFeet.n.x, poseN.ankle.x, k), y: lerp(this.takeoffFeet.n.y, poseN.ankle.y, k), planted: false, ang: lerp(this.takeoffFeet.n.ang ?? 0, poseN.pitch, k) };
        footFar = { x: lerp(this.takeoffFeet.f.x, poseF.ankle.x, k), y: lerp(this.takeoffFeet.f.y, poseF.ankle.y, k), planted: false, ang: lerp(this.takeoffFeet.f.ang ?? 0, poseF.pitch, k) };
        legIK = true;
      }
      tip = { x: C.BOX_X, y: C.BOX_Y };
      poleHand = this.handTop;
      // the load springs on in the first frames; the drawn bend and lower
      // hand were already resolved before the body shift so the arms and the
      // body placement use the same grip
      bend = drawBend;
      handLow = drawLow;
    } else {
      // air / land: free body around the CM
      const a = this.bodyAng;
      up = { x: -Math.sin(a), y: Math.cos(a) };
      fwd = { x: Math.cos(a), y: Math.sin(a) };
      root = { x: this.cm.x - up.x * 0.08, y: this.cm.y - up.y * 0.08 };
      armMode = st === 'land' ? 'land' : 'free';
      const t = this.airTime;
      if (st === 'air') {
        // The legs are hip flexion inside the drawn body (see HIP_KEYS): the
        // pole's follow-through, the pike fold over the bar — knees over the
        // hips, the reference's top-of-flight V instead of legs hanging down
        // the pit side — then the flight's own fold (FLIGHT_TUCK) held through
        // the roll and opened for the arrival. The body itself rolls onto its
        // back after the bar, so the legs travel with it (down, then back
        // toward the runway) and end laid out toward the foam, where the
        // landing's own knees-up fold takes them over.
        // The flight's fold (FLIGHT_TUCK): hip and knee flexion in the BODY's
        // frame, so the thighs stay against the trunk while the trunk rolls
        // and the heels are drawn back under the hips. The old tuck was held in
        // world space (thighs at 2.2-2.35 rad from straight down), which is why
        // the legs did not read as folded until the roll was already under way:
        // before that the thighs were authored nearly in line with the laid-out
        // trunk and the body flew as one straight plank.
        const ft = piecewise(FLIGHT_TUCK, t);
        const hipNear = lerp(drawnFlex(t) + 0.06, TUCK_HIP_N, ft);
        const hipFar = lerp(drawnFlex(t) - 0.05, TUCK_HIP_F, ft);
        thighNear = a + hipNear;
        thighFar = a + hipFar;
        kneeNear = lerp(drawnKnee(t), TUCK_KNEE_N, ft);
        kneeFar = lerp(drawnKnee(t) * 1.15 + 0.02, TUCK_KNEE_F, ft);

        // blend out of the pole's last drawn legs: the IK->FK hand-over used to
        // tick the ankles ~11 cm in one frame at the release. The window is the
        // flight's own fold (0.08 s), so it cannot hold the legs out while the
        // tuck is already pulling them in.
        if (this.releaseLegs) {
          const k = 1 - smooth(clamp(t / LEG_HANDOVER_TIME, 0, 1));
          thighNear = lerp(thighNear, this.releaseLegs.tn, k);
          thighFar = lerp(thighFar, this.releaseLegs.tf, k);
          kneeNear = lerp(kneeNear, this.releaseLegs.kn, k);
          kneeFar = lerp(kneeFar, this.releaseLegs.kf, k);
        }
        // ---- the shoes: one flex offset from the DRAWN shin (FLIGHT_FLEX)
        // The foot points along the leg through the pike and the crossing, and
        // because the flyaway rolls the whole body the toes come round to the
        // runway with the legs instead of having to out-run the shin. The rig's
        // ankle parameter is derived from the desired world pitch, so the joint
        // stays anatomical (~10 deg of flex either way in the air).
        const shoeK = smooth(clamp(t / 0.18, 0, 1));
        const shinN = shinDir(thighDir(thighNear), kneeNear, fwd, up);
        const shinF = shinDir(thighDir(thighFar), kneeFar, fwd, up);
        const shinAngN = Math.atan2(shinN.y, shinN.x);
        const shinAngF = Math.atan2(shinF.y, shinF.x);
        const shoe = shinAngN + piecewise(FLIGHT_FLEX, t);
        // each foot hands over from the pole's own drawn shoe, then the far one
        // carries the near shoe's flex: the pair is one pose in the leg frame (a
        // constant world offset would bend the far ankle as soon as the two
        // shins split, which they do at the crossing)
        const toeNear = lerp(this.releaseToe.n, shoe, shoeK);
        const toeFar = lerp(this.releaseToe.f, shoe + (shinAngF - shinAngN), shoeK);
        ankleNear = toeNear - Math.PI / 2 - shinAngN;
        ankleFar = toeFar - Math.PI / 2 - shinAngF;
      } else {
        const legs = this.landLegs(root, up, fwd);
        legIK = true;
        footNear = legs.near;
        footFar = legs.far;
        // Start the planted legs at the ankle the flight drew and ease onto the
        // foam target over the first frames. The air legs are FK (thigh+shin
        // long), the mat legs are IK to the foot target; at the contact the two
        // disagreed by ~0.2 m and the knee snapped.
                const hand = st === 'land' ? smooth(clamp(this.landT / 0.14, 0, 1)) : 1;
        if (this.drawnFeet && hand < 1) {
          footNear = { ...footNear, x: lerp(this.drawnFeet.n.x, footNear.x, hand), y: lerp(this.drawnFeet.n.y, footNear.y, hand) };
          footFar = { ...footFar, x: lerp(this.drawnFeet.f.x, footFar.x, hand), y: lerp(this.drawnFeet.f.y, footFar.y, hand) };
        }
        // The land's foot path can cover a step's distance in one frame at the
        // contact (the feet come in from the pike and fold to the rest). The
        // drawn target is rate-limited once per step: the physics keeps its
        // path, the drawing cannot snap a knee. 9 m/s is far faster than the
        // fold, and at 240 Hz it is 3.8 cm a frame, under the joint guard.
        if (!this.drawFoot) this.drawFoot = { n: { ...footNear }, f: { ...footFar } };
        if (st === 'land' && this.landT !== this.kneeAt) {
          this.kneeAt = this.landT;
          // Slow enough that the knee's own arc (which grows near a straight
          // leg) stays under the joint guard; the fold still completes in a
          // quarter second, far faster than the eye reads a landing.
          const max = Math.max(0.012, 3.5 * this.stepDt);
          const to = (p: Vec, q: Vec): Vec => {
            const dx = q.x - p.x;
            const dy = q.y - p.y;
            const d = Math.hypot(dx, dy);
            return d <= max ? { x: q.x, y: q.y } : { x: p.x + (dx / d) * max, y: p.y + (dy / d) * max };
          };
          this.drawFoot.n = to(this.drawFoot.n, footNear);
          this.drawFoot.f = to(this.drawFoot.f, footFar);
        }
        footNear = { ...footNear, x: this.drawFoot.n.x, y: this.drawFoot.n.y };
        footFar = { ...footFar, x: this.drawFoot.f.x, y: this.drawFoot.f.y };
        thighNear = legs.thighNear;
        thighFar = legs.thighFar;
        kneeNear = legs.kneeNear;
        kneeFar = legs.kneeFar;
        ankleNear = legs.ankleNear;
        ankleFar = legs.ankleFar;
      }
      // Solve the mat's legs here, not in the rig: the IK has two solutions and
      // the continuous one is the knee nearest the PREVIOUS frame's knee. A
      // hint direction cannot express that — its decisive sign is zero exactly
      // when the leg is straight — and the flips that caused were 33, 28, 64
      // and 77 cm knee pops in single frames. The sim is the only place that
      // sees frames in order, so it owns the choice; the rig draws the result.
      if (st === 'land' || st === 'done') {
        const side = (k: 'n' | 'f', foot: FootTarget | undefined): void => {
          if (!foot) return;
          const amt = 0.12 + 0.88 * Math.abs(up.y);
          const sg = k === 'n' ? 1 : -1;
          // the rig's own hip construction for a lying body (no twist)
          const hip = { x: root.x + fwd.x * amt * L.hipHalf * sg + up.x * -0.02, y: root.y + fwd.y * amt * L.hipHalf * sg + up.y * -0.02 };
          const cx = foot.x - hip.x;
          const cy = foot.y - hip.y;
          const cl = Math.hypot(cx, cy) || 1;
          const n = { x: -cy / cl, y: cx / cl };
          const A = ik2(hip, foot, L.thigh, L.shin, n, 0.24);
          const B = ik2(hip, foot, L.thigh, L.shin, { x: -n.x, y: -n.y }, 0.24);
          const prev = this.legKnee[k];
          // A body flat on the foam bends its knees toward the sky: take the
          // higher solution. The two meet when the leg is straight, so the
          // branch is continuous. Near full extension a millimetre of foot
          // motion can swing the knee a long way, so the drawn knee is rate
          // limited and the shin follows it, keeping the segment lengths.
          const pick = A.mid.y >= B.mid.y ? A : B;
          let knee = pick.mid;
          if (prev) {
            const dx = knee.x - prev.x;
            const dy = knee.y - prev.y;
            const d = Math.hypot(dx, dy);
            const max = Math.max(0.004, 4 * this.stepDt);
            if (d > max) knee = { x: prev.x + (dx / d) * max, y: prev.y + (dy / d) * max };
          }
          const ax = pick.end.x - knee.x;
          const ay = pick.end.y - knee.y;
          const al = Math.hypot(ax, ay) || 1;
          this.legKnee[k] = knee;
          let ankle = { x: knee.x + (ax / al) * L.shin, y: knee.y + (ay / al) * L.shin };
          const pa = this.legAnkle[k];
          if (pa) {
            const adx = ankle.x - pa.x;
            const ady = ankle.y - pa.y;
            const ad = Math.hypot(adx, ady);
            const max = Math.max(0.004, 5 * this.stepDt);
            if (ad > max) ankle = { x: pa.x + (adx / ad) * max, y: pa.y + (ady / ad) * max };
          }
          this.legAnkle[k] = ankle;
        };
        side('n', footNear);
        side('f', footFar);
      }
      tip = { x: C.BOX_X, y: C.BOX_Y };
      // the loaded pole's hand sat at GRIP - bend along the rod; keep that
      // distance so the equipment does not jump on the release frame
      const handDist = Math.max(0.5, C.GRIP - this.freeBend);
      poleHand = {
        x: C.BOX_X + Math.cos(this.freeA) * handDist,
        y: C.BOX_Y + Math.sin(this.freeA) * handDist,
      };
      bend = this.freeBend;
      handTop = undefined;
      handLow = undefined;
      // The free hands ride one arc around the shoulder, authored in the body's
      // own frame: at the release they leave the grip, swing up in front of the
      // chest and back over the head through the turn (ARM_FLY_ANG), and only
      // fold to the landing guard on the fall, then settle beside the waist.
      // The elbow hint is that arc's tangent, so it is always perpendicular to
      // the shoulder->hand chord: a world-space hand target drifted onto the
      // shoulder as the body turned, and a near-parallel hint left the IK's
      // elbow side undecided, which flipped the drawn elbow half a metre in one
      // frame. Angles run from the body's up toward the chest normal.
      // The GUARD is the landing pose, not the flight's: as the back turns
      // under the hands come to the chest (2.75 rad from the body's up, a
      // 0.28 m span) and then settle beside the waist. A hand held at the jaw
      // read as covering the face and was the one pose the owner called out by
      // name, so the guard sits on the chest, never under the chin. The flight
      // itself keeps the arms long (ARM_FLY_ANG/ARM_FLY_RAD) and only folds to
      // this guard on the fall to the mat.
      const guardN = { ang: 2.75, rad: 0.28 };
      const guardF = { ang: 2.85, rad: 0.25 };
      const restN = { ang: 2.93, rad: 0.286 };
      // the far arm's shoulder sits ~0.08 m behind the near one, so the far
      // hand needs its own radius: at 0.16 the folded far elbow was still
      // ill-conditioned at rest and twitched as the draw settled
      const restF = { ang: 3.0, rad: 0.27 };
      if (st === 'air') {
        // The hands fly on one body-frame arc from where the grip left them to
        // the raised flight pose, and only fold to the landing guard in the
        // last tenth of a second before the mat (ARM_FOLD_LEAD/TIME). The old
        // arc folded them to the ribs by 0.45 s and held them there, which read
        // as a curled doll with both hands parked under the chin through the
        // whole turn.
        // The start angle is measured once at the release, in the chest frame:
        // interpolating a world angle against the rotating guard flipped the
        // hand across the shoulder when the guard crossed the antipode.
        const raise = smooth(clamp(t / 0.1, 0, 1));
        const fold = smooth(clamp((ARM_FOLD_LEAD - this.fallTimeToFoam()) / ARM_FOLD_TIME, 0, 1));
        const sN = this.releaseArms?.n ?? { ang: guardN.ang, rad: guardN.rad };
        const sF = this.releaseArms?.f ?? { ang: guardF.ang, rad: guardF.rad };
        const reach = L.upperArm + L.foreArm - 0.02;
        const flyRad = piecewise(ARM_FLY_RAD, t);
        // a miss can release with the body already well past the grip; cap the
        // start at the arm's reach so the flight never draws a two-metre arm
        armAngN = lerp(lerp(sN.ang, piecewise(ARM_FLY_ANG, t), raise), guardN.ang, fold);
        armAngF = lerp(lerp(sF.ang, piecewise(ARM_FLY_ANG, t) + ARM_FLY_ANG_FAR, raise), guardF.ang, fold);
        armRadN = lerp(lerp(Math.min(sN.rad, reach), flyRad, raise), guardN.rad, fold);
        armRadF = lerp(lerp(Math.min(sF.rad, reach), flyRad, raise), guardF.rad, fold);
        armFree = true;
      } else {
        // on the mat the hands come down onto the foam, then settle beside the
        // waist. Authored in the body's own frame, so a crash that only pivots
        // flat after contact carries the arms with the chest instead of
        // pinning them to the world.
        const settle = smooth(clamp((this.landT - 0.3) / 0.45, 0, 1));
        armAngN = lerp(guardN.ang, restN.ang, settle);
        armAngF = lerp(guardF.ang, restF.ang, settle);
        armRadN = lerp(guardN.rad, restN.rad, settle);
        armRadF = lerp(guardF.rad, restF.rad, settle);
        armFree = true;
      }
    }

    // ---- blend out of the previous phase so limbs never teleport at a seam
    const b = this.blendFrom;
    if (b) {
      const k = smooth(clamp(this.stageTime / STAGE_SEAM_TIME, 0, 1));
      // The hands leave the grip and swing up fast: a long ease left the
      // inverted arm hanging at bar height through the crossing, where the
      // drawn forearm brushed the bar. A miss can leave the grip beyond the
      // arm's reach, so the hand blend stretches with the distance it has to
      // cover instead of yanking a two-metre hand in over 0.16 s.
      const gapN = b.hN && handFreeNear ? Math.hypot(b.hN.x - handFreeNear.x, b.hN.y - handFreeNear.y) : 0;
      const gapF = b.hF && handFreeFar ? Math.hypot(b.hF.x - handFreeFar.x, b.hF.y - handFreeFar.y) : 0;
      const hDur = 0.22 + Math.min(0.24, Math.max(0, Math.max(gapN, gapF) - 0.45) * 0.25);
      const kh = smooth(clamp(this.stageTime / hDur, 0, 1));
      seamKh = kh;
      // the legs hand over on their own, shorter clock: the flight's fold is
      // already under way 0.08 s after the release, and a 0.18 s blend here
      // would drag the thighs back out to the pole's laid-out pose and undo it
      const kLeg = st === 'air' ? smooth(clamp(this.stageTime / LEG_HANDOVER_TIME, 0, 1)) : k;
      thighNear = lerpAng(b.thN, thighNear, kLeg);
      thighFar = lerpAng(b.thF, thighFar, kLeg);
      kneeNear = lerp(b.knN, kneeNear, kLeg);
      kneeFar = lerp(b.knF, kneeFar, kLeg);
      ankleNear = lerp(b.anN, ankleNear, kLeg);
      ankleFar = lerp(b.anF, ankleFar, kLeg);
      // The pole stage already blends its own `up` before the grip solve, so
      // its root and up are the grip's own: blending them here would slide the
      // body off the hands it is holding. Air and land still blend both.
      if (st !== 'pole') {
        root = { x: lerp(b.root.x, root.x, k), y: lerp(b.root.y, root.y, k) };
        if (this.blendUp) {
          const ul = Math.hypot(lerp(b.up.x, up.x, k), lerp(b.up.y, up.y, k)) || 1;
          up = { x: lerp(b.up.x, up.x, k) / ul, y: lerp(b.up.y, up.y, k) / ul };
        }
      }
      if (k >= 1 && kh >= 1) this.blendFrom = null;
    }

    // ---- free arms: one owner, the FINAL drawn shoulder --------------------
    // These used to be resolved inside the air/land branch, from that branch's
    // pre-blend root/up, and the seam blend then moved the body underneath the
    // hands. A target owned by a different shoulder than the one drawn is how
    // the crossing drew a 1.1 m arm on a 0.62 m limb. Resolve the angles here,
    // after root/up are final, and let the release seam arc around that same
    // shoulder.
    if (armFree) {
      const shoulder = { x: root.x + up.x * 0.5, y: root.y + up.y * 0.5 };
      // The free arms are placed in the BODY's frame, not the chest's: the
      // flyaway takes the chest cue `front` through zero (the body edge-on) and
      // round to the far side as it comes onto its back, and a hand angle keyed
      // to `front` swept the whole arm arc through that flip — the hands flew
      // round the shoulder a radian a frame. With the placement in the body
      // frame the flip moves only the depth cues (the near-limb shading, the
      // bib, the face's mirror), which the renderer already squashes through
      // front = 0, and the drawn arms hold their pose.
      const polar = (ang: number, rad: number): Vec => {
        const a = ang;
        return {
          x: shoulder.x + (up.x * Math.cos(a) + fwd.x * Math.sin(a)) * rad,
          y: shoulder.y + (up.y * Math.cos(a) + fwd.y * Math.sin(a)) * rad,
        };
      };
      // The elbow rides ABOVE the shoulder->hand chord (world up), never below
      // it: on the mat the body is on its back, so a chord-side elbow was
      // drawn into the foam and the drawn body had to be lifted off the mat to
      // keep it out — the soles then floated. The side is only chosen by the
      // half-plane the perpendicular points into, so it swaps exactly where the
      // perpendicular is horizontal and the drawn elbow does not move.
      const bendDir = (ang: number): Vec => {
        const a = ang;
        const x = up.x * Math.sin(a) - fwd.x * Math.cos(a);
        const y = up.y * Math.sin(a) - fwd.y * Math.cos(a);
        return y < 0 ? { x: -x, y: -y } : { x, y };
      };
      // a head-first arrival leaves the shoulders below the pelvis, so an
      // unclamped hand target would land inside the foam; the hands stay on top
      const surf = this.landSurface;
      const onFoam = (p: Vec): Vec => ({ x: p.x, y: Math.max(p.y, surf + 0.04) });
      const shoulderReach = L.upperArm + L.foreArm - 0.02;
      const arcHand = (from: Vec, to: Vec): Vec => {
        const rf = Math.hypot(from.x - shoulder.x, from.y - shoulder.y);
        const rt = Math.hypot(to.x - shoulder.x, to.y - shoulder.y);
        const af = Math.atan2(from.y - shoulder.y, from.x - shoulder.x);
        let at = Math.atan2(to.y - shoulder.y, to.x - shoulder.x);
        while (at - af > Math.PI) at -= 2 * Math.PI;
        while (at - af < -Math.PI) at += 2 * Math.PI;
        const a = af + (at - af) * seamKh;
        // never draw past the limb: the bow that clears the head is capped well
        // inside the arm's reach. The hand-over now sweeps from the grip up the
        // FRONT of the chest, a wider arc than the old over-the-head one, and a
        // reach-sized cap drew a 0.7 m arm on the 0.62 m limb mid-blend.
        const r = Math.min(shoulderReach - 0.1, lerp(rf, rt, seamKh) * (1 + 0.5 * Math.sin(Math.PI * seamKh)));
        return { x: shoulder.x + Math.cos(a) * r, y: shoulder.y + Math.sin(a) * r };
      };
      const targetN = onFoam(polar(armAngN, armRadN));
      const targetF = onFoam(polar(armAngF, armRadF));
      handFreeNear = b && b.hN ? onFoam(arcHand(b.hN, targetN)) : targetN;
      handFreeFar = b && b.hF ? onFoam(arcHand(b.hF, targetF)) : targetF;
      armBendNear = bendDir(armAngN);
      armBendFar = bendDir(armAngF);
    }
    this.lastPose = {
      thN: thighNear, thF: thighFar, knN: kneeNear, knF: kneeFar,
      anN: ankleNear, anF: ankleFar,
      root: { x: root.x, y: root.y },
      up: { x: up.x, y: up.y },
      hN: handTop ?? handFreeNear,
      hF: handLow ?? handFreeFar,
    };
    const f: Frame = {
      stage: st,
      onMat: st === 'land' || st === 'done',
      time: this.time,
      phaseTime: this.stageTime,
      root,
      up,
      fwd,
      front,
      twist,
      thighNear,
      thighFar,
      kneeNear,
      kneeFar,
      ankleNear,
      ankleFar,
      legIK,
      legKneeNear: st === 'land' || st === 'done' ? this.legKnee.n ?? undefined : undefined,
      legKneeFar: st === 'land' || st === 'done' ? this.legKnee.f ?? undefined : undefined,
      legAnkleNear: st === 'land' || st === 'done' ? this.legAnkle.n ?? undefined : undefined,
      legAnkleFar: st === 'land' || st === 'done' ? this.legAnkle.f ?? undefined : undefined,
      footNear,
      footFar,
      armMode,
      handTop,
      handLow,
      handFreeNear,
      handFreeFar,
      armBendNear,
      armBendFar,
      tip,
      poleHand,
      bend,
      hang,
      runSpeed: this.speed,
      lean: this.lean,
      carry: this.plantT(),
      dust: this.dust,
      airborne: st !== 'run',
      barHit: this.barHit,
      barWobble: this.barWobble,
      barY: this.barY,
      barRot: this.barRot,
      hair: this.hairPts,
      matDent: this.matDent,
      boxDent: this.boxDent,
      cleared: this.cleared,
      // the spine's arch: it grows through the swing and the press (a real
      // vaulter's back arches over the bar), holds the cap in flight, and
      // softens as the body settles on the foam. The flight and landing read
      // the release's own arch, so the drawn chest cannot jump at the seams.
      curl:
        st === 'pole'
          ? curlAt(this.psi)
          : st === 'air'
            ? // the athlete straightens out of the arch as they come over the
              // bar: the curl opens over the first tenth of the flight, so the
              // crown clears instead of hanging 0.16 m under the spine. The
              // flyaway tuck is carried by the knees and hips: rounding the
              // spine here too moved the drawn shoulder and the ponytail off
              // the rig's own arm and hair anchors.
              this.releaseCurl * (1 - 0.75 * smooth(clamp(this.airTime / 0.18, 0, 1)))
            : st === 'land'
              ? // the landing picks up the flight's opened spine, not the
                // release's arch, so the chest does not snap at the contact
                lerp(this.releaseCurl * 0.38, 0.18, smooth(clamp(this.landT / 0.3, 0, 1)))
              : 0,
    };
    // the foam gives at most FOAM_GIVE: clamp the DRAWN body (the physics keeps
    // its own settle), recomputed from this pose every frame so it cannot
    // accumulate into a floating rest, and measured on the capsules so a knee
    // between hip and ankle is held up too
    if (f.stage === 'land' || f.stage === 'done') {
      const surf = matSurfaceAt(f.root.x);
      // only the foam gives; the track is hard
      const padGive = surf > 0 ? surf - FOAM_GIVE : 0;
      for (let i = 0; i < 2; i++) {
        let low = Infinity;
        for (const sg of bodySegments(f)) low = Math.min(low, sg.a.y - sg.ra, sg.b.y - sg.rb);
        if (low >= padGive - 1e-3) break;
        f.root = { x: f.root.x, y: f.root.y + (padGive - low) };
      }
    }
    return f;
  }

  /** Which drawn side was still planted at the takeoff: the leg that left the
   *  ground last is the trail leg (the other one drives). Read from the run's
   *  own feet at the plant, so a gait change cannot silently hand the drive
   *  knee back to the takeoff leg. */
  get takeoffIsNear(): boolean {
    return this.takeoffFeet ? this.takeoffFeet.n.planted : true;
  }

  /** Leg angles for the vault, derived from the physical swing state. */
  private vaultLegAngles(): {
    near: { thigh: number; knee: number; ankle: number };
    far: { thigh: number; knee: number; ankle: number };
  } {
    const t = this.stageTime;
    // how far the body has swung up (0 hanging .. 1 inverted)
    const swingP = clamp((this.psi - 0.1) / (Math.PI - 0.1), 0, 1);
    // the drive knee snaps up over the first beat, as a real takeoff does
    const drive = smooth(clamp(t / 0.22, 0, 1));
    // swing long, invert late: the knees only come to the chest once the pole
    // has taken the load and the trail leg has swept up, not in the first frame
    const tuck = smooth(clamp((swingP - 0.25) / 0.33, 0, 1));
    // the legs straighten into the layout before the turn (from 0.58, straight
    // by the turn beat), but not so early (0.5) that the far foot swings
    // through the bar's plane on its way over
    const extend = smooth(clamp((swingP - 0.58) / 0.26, 0, 1));

    // hip flexion measured from the torso: 0 = in line, + = knee toward chest.
    // The leg that was last on the ground is the trail leg: it hangs long and
    // straight behind and sweeps up with the body's own swing. The other (free)
    // leg is the drive: its knee comes up and forward at the plant, the tall
    // Mondo plant. Giving the drive knee to the takeoff leg made the leg that
    // had just left the track read as the leading leg for the whole swing.
    // Every joint is one curve through three keys: the plant's legs, the tuck
    // at the top, then the extend across the bar (the extend's hold keeps the
    // drive foot from swinging down into the bar's plane).
    const keyed = (base: number, tuckTo: number, extendTo: number): number =>
      lerp(lerp(base, tuckTo, tuck), extendTo, extend);
    // the side that was planted at the takeoff is the trail; the other drives
    // The trail leg hangs long and low, slightly behind the hips, until the
    // body's own swing carries it up from 0.28 s; it used to start sweeping on
    // the first frame, which put the trail shoe up beside the drive shoe at
    // ~0.3 s and bunched the feet. As the chest rises into the plant the leg
    // trails further back relative to the torso, so its hip angle deepens
    // before the sweep. The sweep is the body's, not a second one.
    const trailSettle = lerp(-0.32, -0.85, smooth(clamp((t - 0.1) / 0.14, 0, 1)));
    const trailThigh = keyed(lerp(trailSettle, 0.55, smooth(clamp((t - 0.28) / 0.27, 0, 1))), 0.95, 0.16);
    const trailKnee = keyed(lerp(0.2, 0.3, smooth(clamp(t / 0.5, 0, 1))), 1.12, 0.22);
    // the rockback's C: knees drawn to the chest (a deeper hip flex at the tuck)
    // with the back itself at the swing's own horizontal, not a ball on the belly
    const driveThigh = keyed(lerp(0.55, 1.05, drive), 1.05, 0.2);
    const driveKnee = keyed(lerp(0.2, 1.3, drive), 1.22, 0.2);
    const takeoffNear = this.takeoffIsNear;
    let near = takeoffNear ? trailThigh : driveThigh;
    let far = takeoffNear ? driveThigh : trailThigh;
    let nearKnee = takeoffNear ? trailKnee : driveKnee;
    let farKnee = takeoffNear ? driveKnee : trailKnee;
    // The feet point through the swing: 90 deg to the shin at the plant, then
    // the toes line up with the shins as the legs come over the top, so the
    // pointed shoes lead up the pole through the vertical I (the reference
    // swing) and toward the pit at the crossing.
    const point = smooth(clamp((swingP - 0.45) / 0.3, 0, 1));
    const ankleN = lerp(lerp(0.6, 0.2, smooth(clamp(t / 0.45, 0, 1))), SHOE_POINT, point);
    const ankleF = lerp(lerp(0.5, 0.24, smooth(clamp(t / 0.45, 0, 1))), SHOE_POINT, point);

    // turn: the vaulter turns over the top, legs straightening as they row
    // together across the bar toward the pit (the world-space row is added in
    // buildFrame, where the body's own rotation cannot cancel it)
    if (this.turnT > 0) {
      const k = smooth(clamp((t - this.turnT) / 0.18, 0, 1));
      near = lerp(near, 0.08, k);
      far = lerp(far, 0.18, k);
      nearKnee = lerp(nearKnee, 0.1, k);
      farKnee = lerp(farKnee, 0.16, k);
    }
    return {
      near: { thigh: near, knee: nearKnee, ankle: ankleN },
      far: { thigh: far, knee: farKnee, ankle: ankleF },
    };
  }

  // --------------------------------------------------------------- tick ----

  step(dt: number): void {
    dt = Math.min(dt, 0.05);
    this.stepDt = dt;
    const before = this.stage;
    this.time += dt;
    this.stageTime += dt;
    if (this.released) this.releaseAge += dt;
    this.frameCache = null;
    if (this.stage === 'run') this.updateRun(dt);
    else if (this.stage === 'pole') this.stepPole(dt);
    else if (this.stage === 'air') this.stepAir(dt);
    else if (this.stage === 'land') this.stepLand(dt);
    if (this.stage !== before && this.lastPose) {
      this.blendFrom = this.lastPose;
      this.blendUp = this.stage !== 'land';
    }
    if (this.released) this.stepFreePole(dt);
    this.boxDent = Math.max(0, this.boxDent - dt * 2.4);
    if (this.barHit) {
        this.stepFreeBar(dt);
    }
    // secondary motion and contact feedback ride the drawn pose, so update the
    // hair after the frame exists, then drop the cache to include the result
    const drawn = this.frame();
    this.updateHair(dt, drawn);
    this.barWobble = Math.max(0, this.barWobble - dt * 2.6);
    this.frameCache = null;
  }

  /** Ponytail: a 3-link verlet chain with gravity and drag, anchored at the back
   *  of the drawn head. Pure secondary motion: it adds follow-through and weight
   *  to the head without touching anything the vault physics reads. */
  private updateHair(dt: number, f: Frame): void {
    const up = f.up;
    const fwd = f.fwd;
    // the ponytail hangs off the back of the head, so it sits opposite the
    // chest's normal: as the turn comes around, the anchor swings with it
    const back = { x: -f.front * fwd.x, y: -f.front * fwd.y };
    // On the mat the nape faces the foam (back.y ~ -1: the world's y is up), so
    // the tail is squashed UNDER the head. Left free it settles on the foam
    // past the head's outline, and the head's own edge cuts the links that
    // would connect it — a dark tail with the tie's red bead lying beside a
    // vaulter on his back, which reads as a dropped scrunchie. Pull the whole
    // tail (anchor and links) against the skull while the nape faces down; in
    // the air and on the pole it hangs free exactly as before.
    const squash = smooth(clamp((-back.y - 0.3) / 0.5, 0, 1));
    // on the mat the anchor holds to the DRAWN skull (arch and curl included),
    // not to the spine's axis, or the tucked tail would be centred a hand's
    // width off the head it is supposed to lie on
    const skull = squash > 0 ? buildRig(f).j.head : { x: f.root.x + up.x * L.headUp, y: f.root.y + up.y * L.headUp };
    const out = 0.11 - 0.05 * squash;
    const anchor = {
      x: lerp(f.root.x + up.x * L.headUp, skull.x, squash) + back.x * out,
      y: lerp(f.root.y + up.y * L.headUp, skull.y, squash) + back.y * out,
    };
    const SEG = 0.075;
    const N = 4;
    if (this.hairPts.length !== N) {
      this.hairPts = [];
      this.hairPrev = [];
      for (let i = 0; i < N; i++) {
        const x = anchor.x + back.x * 0.05 * i - up.x * SEG * i;
        const y = anchor.y + back.y * 0.05 * i - up.y * SEG * i;
        this.hairPts.push({ x, y });
        this.hairPrev.push({ x, y });
      }
      this.hairPts[0] = { ...anchor };
      this.hairPrev[0] = { ...anchor };
    }
    const h = Math.min(dt, 0.02);
    const g = 9.8 * h * h;
    for (let i = 1; i < N; i++) {
      const p = this.hairPts[i];
      const q = this.hairPrev[i];
      const vx = (p.x - q.x) * 0.9;
      const vy = (p.y - q.y) * 0.9;
      q.x = p.x;
      q.y = p.y;
      p.x += vx;
      p.y += vy - g;
    }
    this.hairPts[0] = anchor;
    this.hairPrev[0] = anchor;
    for (let it = 0; it < 2; it++) {
      for (let i = 1; i < N; i++) {
        const a = this.hairPts[i - 1];
        const b = this.hairPts[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const k = (d - SEG) / d;
        if (i === 1) {
          b.x -= dx * k;
          b.y -= dy * k;
        } else {
          a.x += dx * k * 0.5;
          a.y += dy * k * 0.5;
          b.x -= dx * k * 0.5;
          b.y -= dy * k * 0.5;
        }
      }
    }
    // the tail rests on whatever is under it instead of sinking into the foam
    for (let i = 1; i < N; i++) {
      const p = this.hairPts[i];
      const floor = matSurfaceAt(p.x) + 0.03; // the same surface the body lands on
      if (p.y < floor) {
        p.y = floor;
        this.hairPrev[i].y = floor;
      }
    }
    // the drawn links stay on the skull too, so the tail's strokes and its
    // dark end never reach past the head's own outline
    if (squash > 0) {
      const hx = skull.x;
      const hy = skull.y;
      for (let i = 1; i < N; i++) {
        const p = this.hairPts[i];
        const dx = p.x - hx;
        const dy = p.y - hy;
        const d = Math.hypot(dx, dy) || 1;
        const nd = lerp(d, Math.min(d, 0.045), squash);
        p.x = hx + (dx / d) * nd;
        p.y = hy + (dy / d) * nd;
        this.hairPrev[i].x = p.x;
        this.hairPrev[i].y = p.y;
      }
    }
  }

  frame(): Frame {
    if (!this.frameCache) this.frameCache = this.buildFrame();
    return this.frameCache;
  }
}

// ---------------------------------------------------------------------------
// Clearance helpers, shared with the rig so the drawn body and the collision
// body are the same thing.
// ---------------------------------------------------------------------------

export interface BodyPoint {
  x: number;
  y: number;
  r: number;
  key: string;
}


/**
 * The silhouette used for bar and mat contact is the same rig the renderer
 * draws, so what you see is exactly what the bar collides with.
 */
export function clearancePoints(f: Frame): BodyPoint[] {
  const r = buildRig(f);
  const j = r.j;
  const pts: BodyPoint[] = [];
  const add = (v: Vec, rad: number, key: string) => pts.push({ x: v.x, y: v.y, r: rad, key });
  add(j.pelvis, 0.13, 'pelvis');
  add(j.chest, 0.14, 'chest');
  add(j.neck, 0.09, 'neck');
  add(j.head, 0.115, 'head');
  add({ x: j.head.x + r.up.x * 0.1, y: j.head.y + r.up.y * 0.1 }, 0.09, 'crown');
  add(j.elbowN, 0.05, 'elbown');
  add(j.elbowF, 0.05, 'elbowf');
  add(j.kneeN, 0.075, 'kneen');
  add(j.kneeF, 0.075, 'kneef');
  add(j.ankleN, 0.065, 'anklen');
  add(j.ankleF, 0.065, 'anklef');
  add(j.toeN, 0.055, 'toen');
  add(j.toeF, 0.055, 'toef');
  // mid-limb points: a bar or the foam can meet the middle of a limb that both
  // joints clear
  const mid = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  add(mid(j.shoulderN, j.elbowN), 0.05, 'midarmn');
  add(mid(j.shoulderF, j.elbowF), 0.05, 'midarmf');
  add(mid(j.elbowN, j.handN), 0.045, 'midforearmn');
  add(mid(j.elbowF, j.handF), 0.045, 'midforearmf');
  add(mid(j.hipN, j.kneeN), 0.075, 'midthighn');
  add(mid(j.hipF, j.kneeF), 0.075, 'midthighf');
  add(mid(j.kneeN, j.ankleN), 0.05, 'midshinn');
  add(mid(j.kneeF, j.ankleF), 0.05, 'midshinf');
  add(mid(j.ankleN, j.toeN), 0.05, 'midfootn');
  add(mid(j.ankleF, j.toeF), 0.05, 'midfootf');
  // a free hand is part of the silhouette too
  if (!r.gripping) {
    add(j.handN, 0.05, 'handN');
    add(j.handF, 0.05, 'handF');
  }
  return pts;
}

/** A thick segment of the drawn silhouette, tapered like the renderer's stroke. */
export interface BodySeg {
  a: Vec;
  b: Vec;
  ra: number;
  rb: number;
  key: string;
}

/** The drawn body as tapered capsules, so a limb is tested along its whole
 *  length with the thickness the player actually sees. */
export function bodySegments(f: Frame): BodySeg[] {
  const r = buildRig(f);
  const j = r.j;
  const seg: BodySeg[] = [];
  const add = (a: Vec, b: Vec, ra: number, rb: number, key: string) => seg.push({ a, b, ra, rb, key });
  add(j.pelvis, j.neck, LIMB.torso[0], LIMB.torso[1], 'torso');
  add(j.neck, j.head, LIMB.neck[0], LIMB.neck[1], 'neck');
  add(j.head, j.head, LIMB.head, LIMB.head, 'head');
  add(j.shoulderN, j.elbowN, LIMB.upperArm[0], LIMB.upperArm[1], 'upperarmn');
  add(j.shoulderF, j.elbowF, LIMB.upperArm[0], LIMB.upperArm[1], 'upperarmf');
  add(j.elbowN, j.handN, LIMB.foreArm[0], LIMB.foreArm[1], 'forearmn');
  add(j.elbowF, j.handF, LIMB.foreArm[0], LIMB.foreArm[1], 'forearmf');
  add(j.hipN, j.kneeN, LIMB.thigh[0], LIMB.thigh[1], 'thighn');
  add(j.hipF, j.kneeF, LIMB.thigh[0], LIMB.thigh[1], 'thighf');
  add(j.kneeN, j.ankleN, LIMB.shin[0], LIMB.shin[1], 'shinn');
  add(j.kneeF, j.ankleF, LIMB.shin[0], LIMB.shin[1], 'shinf');
  add(j.ankleN, j.toeN, LIMB.foot[0], LIMB.foot[1], 'footn');
  add(j.ankleF, j.toeF, LIMB.foot[0], LIMB.foot[1], 'footf');
  // the pelvis itself: the outcome and the margin require the body (not a hand
  // or a foot) to clear the bar, and a point capsule can never be found
  // crossing the bar's plane. It also feeds the collision audit's pelvis test,
  // so it must be the drawn width rather than a slimmer stand-in.
  add(
    { x: j.pelvis.x - LIMB.torso[0], y: j.pelvis.y },
    { x: j.pelvis.x + LIMB.torso[0], y: j.pelvis.y },
    LIMB.torso[0],
    LIMB.torso[0],
    'pelvis',
  );
  add(j.handN, j.handN, LIMB.hand, LIMB.hand, 'handn');
  add(j.handF, j.handF, LIMB.hand, LIMB.hand, 'handf');
  return seg;
}

/** Clearance from a point to a tapered capsule: - means the point is inside it. */
export function segClearance(p: Vec, s: BodySeg): number {
  const abx = s.b.x - s.a.x;
  const aby = s.b.y - s.a.y;
  const d2 = abx * abx + aby * aby;
  const t = d2 > 1e-9 ? clamp(((p.x - s.a.x) * abx + (p.y - s.a.y) * aby) / d2, 0, 1) : 0;
  const rad = s.ra + (s.rb - s.ra) * t;
  return Math.hypot(p.x - (s.a.x + abx * t), p.y - (s.a.y + aby * t)) - rad;
}

/** The lowest point of a capsule's skin at the bar's plane (x = BAR_X), or
 *  null when the capsule cannot reach the plane. The capsule is the union of
 *  discs along its centreline, so its skin at the plane is
 *  y(t) - sqrt(r(t)^2 - (x(t)-BAR_X)^2); a point capsule (the head) is the
 *  same rule at its centre. A capsule 0.6 m past the plane is not at it. The
 *  centreline is sampled (17 points) because a tapered capsule's lowest skin
 *  over a plane is not always at its centreline crossing; at these radii the
 *  error is under a millimetre. This is the ONE owner of "the body at the
 *  bar's plane": the card's margin, the arc audits and the bar wobble all read
 *  it. */
export function planeSkinY(s: BodySeg): number | null {
  let best: number | null = null;
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const cx = s.a.x + (s.b.x - s.a.x) * t;
    const cy = s.a.y + (s.b.y - s.a.y) * t;
    const r = s.ra + (s.rb - s.ra) * t;
    const dx = C.BAR_X - cx;
    if (Math.abs(dx) > r) continue;
    const y = cy - Math.sqrt(Math.max(0, r * r - dx * dx));
    if (best === null || y < best) best = y;
  }
  return best;
}

/** That skin's clearance over the bar's top surface: the card's margin and the
 *  arc audits' plane clearance. Null when the capsule cannot reach the plane. */
export function barPlaneClearance(s: BodySeg): number | null {
  const y = planeSkinY(s);
  return y === null ? null : y - (C.BAR_H + C.BAR_R);
}

/** The head and its crown have passed the bar's plane: the arc tools' shared
 *  sampling gate for the post-crossing arc. The sim's own roll clock
 *  (headCrossAt) is the capsule-safe version, which also keeps HEAD_CLEAR of
 *  margin before the roll starts; this is the drawn read the tools assert on. */
export function headPassedPlane(f: Frame): boolean {
  const hx = f.root.x + f.up.x * 0.655;
  return hx > C.BAR_X && hx + f.up.x * 0.1 > C.BAR_X;
}


export { vsub, vlen };

/** Human-readable quality grade for an input. */
/** The one quality table: the physics grades, the cue zones and the result
 *  labels all read these, so retuning a window cannot make the ring lie. */
// Re-derived from the retuned flight (the CM releases ~5.37 and crosses the
// bar's plane at ~5.39). Measured margins, on the exact bar-plane clearance
// (the capsule skin at BAR_X, the head included): q 0.91-1.00 -> +0.16..+0.18
// CLEARED, q 0.78-0.85 -> +0.11..+0.16 CLEARED, q 0.70-0.77 -> +0.03..+0.11
// CLEARED, q < 0.70 -> -0.00 at the boundary and -0.13..-0.35 bar down. So
// GREAT is the first label that promises a clear: everything below it may
// bring the bar down, which is what the ladder has to say.
export const GRADE_Q = { perfect: 0.9, great: 0.78, good: 0.52, late: 0.28 } as const;

export function grade(q: number): { label: string; tone: number } {
  if (q >= GRADE_Q.perfect) return { label: 'PERFECT', tone: 2 };
  if (q >= GRADE_Q.great) return { label: 'GREAT', tone: 2 };
  if (q >= GRADE_Q.good) return { label: 'GOOD', tone: 1 };
  if (q >= GRADE_Q.late) return { label: 'LATE', tone: 0 };
  return { label: 'MISSED', tone: 0 };
}

export function timingQuality(err: number, window: number): number {
  return clamp(1 - Math.pow(Math.abs(err) / window, C.TIMING_EXP), 0, 1);
}
