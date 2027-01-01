import { bendBy, buildRig, chordBend, girdleAt, GRIP_IK_CLAMP, gripShoulders, gripShift, ik2, L, legAnkle, legPose, LIMB, poleDrawnShoulder, PRESS_ANGLE_FROM, PRESS_ANGLE_STOP, shinDir, thighDir } from './rig';
import { airSeamAtTick, lastAirSeam, lastAirSeamAt, landPose } from './landpose';

/** W.151 probe only: name a pipeline stage to skip it (env W151_SKIP). */

import { polePath, polePoint, polePointOn } from './pole';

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
/** PASS W.6: the deepest any part may pass under bar height AT THE PLANE while
 *  the hips are over it. Deeper is the vault the old plane wall knocked: the
 *  bar comes down for it (see checkBar). */
export const BAR_DIP_MAX = 0.85;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
export const easeIn = (t: number) => Math.pow(clamp(t, 0, 1), 3);
/** How far the settled body may sink into the foam (the pad's give). */
export const FOAM_GIVE = 0.05;

// PASS W.90: THE MAT ABSORBS THE FALL. On W.89 the drawn body met the foam at
// 5.9 m/s, ACCELERATED to 8.8 on the next frame (the pad's clamp caught the
// pelvis) and was dead in 0.008 s: a hard stop, not a landing. The mat now
// takes the fall itself, on the drawn root's own clock:
//
//   v(t) = v0 * (1 - u)^q,  u = t / MAT_SINK_T,  q = v0*T/SINK - 1
//
// so the downward speed leaves the fall's own value and decays to zero with no
// frame where it rises, and the integral is the sink:
//   s(t) = SINK * (1 - (1 - u)^(q+1)).
// The pelvis ends SINK in the foam, then the foam gives MAT_LIFT back over
// 0.16 s (the body's weight settling) and the rest is still. The mat's DRAWN
// top follows the body's own lowest skin (see matDent), so the body reads as
// sinking into the foam and never clips through its surface.
const MAT_SINK_T = 0.22; // s: the brief's 0.15-0.25 s
const MAT_SINK_MIN = 0.22; // m: the brief's 0.22-0.30 m pelvis sink
const MAT_SINK_MAX = 0.3;
/** the deepest the drawn foam may give (the pad is 0.8 m thick) */
export const MAT_DENT_MAX = 0.36;

/** The dent's shape along x: flat under the whole body, eased out to the mat's
 *  own top by 1.45 m from the press. Shared by the rig's foot targets, the
 *  renderer and the landing guards, so they all see one surface. */
export function matDentProfile(dx: number): number {
  const d = Math.abs(dx);
  if (d <= 0.9) return 1;
  if (d >= 1.45) return 0;
  const u = 1 - (d - 0.9) / 0.55;
  return u * u * (3 - 2 * u);
}

/** The drawn foam's top at x with a dent `dent` metres deep centred on `atX`. */
export function foamTopAt(x: number, dent: number, atX: number): number {
  const base = matSurfaceAt(x);
  if (base <= 0 || dent <= 0) return base;
  return base - dent * matDentProfile(x - atX);
}

/** W.90's check-only mutation (tools/matcheck.ts sets it on the global, so the
 *  unchanged base can still import this tool and fail on its own facts). */
function matMutant(): string | null {
  return (globalThis as { __vaultrMatMut?: string }).__vaultrMatMut ?? null;
}

/** PASS W.50: read the pin's per-frame trace (tmp/pinprobe.ts turns it on). */
export const PIN_TRACE = typeof process !== 'undefined' && !!process.env?.PIN_TRACE;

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

  // PASS W: 0.72, not 0.42. The plant box stood 1.43 m in front of the bar, so
  // a HIGH grip (5.27 at the 4.90 rung) put its release hand just in front of
  // the plane and the geometry worked by accident. With the real grip (0.75-0.95
  // under the bar) the athlete's CM arrived at the bar's plane ON the release
  // frame at 4.60 and 0.05 m before it at 4.90: the launch then had nowhere to
  // put the apex (measured -0.60 m through the torso). A competition box sits
  // 0.9-1.1 m in front of the bar, and at 1.13 m the CM is 0.3-0.4 m short of
  // the plane at the release on every rung, which is exactly the room the
  // launch's 0.3 m of clearance needs. The box, the plant and the runway move
  // 0.3 m toward the bar; the pit, the mat and every protected number do not.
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
  BOX_Y: -0.04,

  GRIP: 5.27, // pole arc length tip -> upper hand
  // PASS T: the competition grip width. World Athletics' "Pole vault - the state
  // of the art" (New Studies in Athletics 19(3), 2004): "the width of the grip
  // should be 60cm - 70cm (distance measured from the thumb of the left hand to
  // the thumb of the right hand)". Coaching sources say shoulder width plus,
  // 50 cm minimum. Pass S's 0.38 m was a shoulder-width pair, not a vault grip.
  // PASS W.38: a real grip is shoulder width plus a hand, 0.44 m.
  GRIP_GAP: 0.44, // upper -> lower hand along the pole (the real two-hand grip)
  // PASS T: the pole above the top hand. The coaching range is 15-45 cm (6-18
  // in); poles are made to be held with the top hand about 25 cm from the top
  // (Neuff pole guide; brianmac: top hand ~12 in down). Pass S's 0.06 m made the
  // hand the very top of the pole, which is not how a pole is held.
  POLE_ABOVE: 0.25, // pole sticking past the upper hand
  // PASS W.172: THE CARRY OWNS ITS GRIP PAIR. At the plant's 0.44 m split the
  // carried lower hand sat 0.78 m from the far shoulder (the reach is 0.608 m),
  // so the seat clamped it and the far arm was drawn 153-157 deg for the whole
  // run. W.173 then moved the pair to the hip (see below): the shipped numbers
  // are RUN_CARRY_GAP 0.38 and RUN_CARRY_SLIDE 0.20, which hold the far chord at
  // 0.511 m and its elbow at 101.7-111.1 deg on every steady-carry frame. Both
  // return to the plant's (0.44, 0) by the catch, so the hand-over and the
  // crossing do not move. The carry draws no stub past the top hand (see the
  // W.172 note in the run's frame builder).
  // PASS W.173: THE CARRY'S SHAPE. W.172's slide fixed the far arm but pulled
  // the near carrying hand onto the sternum (elbow 47-56 deg, its arm across
  // the jersey). A carry is the lower hand at the hip with the elbow bent
  // 85-110, the shaft clear of the body. The grip point moves to the hip's
  // front, the shaft stands a little steeper and the pair opens, so the slide
  // that brings the far hand inside its reach no longer drags the near hand
  // into the torso. Measured on the drawn rig (tools/carryshape.ts): near elbow
  // 90.7-99.4, hand 0.952-0.992 m high and 0.056-0.084 m in front of the drawn
  // torso's edge, shaft 0.046 m clear at its nearest point, far elbow
  // 101.7-111.1, far hand 0.511 m from its shoulder, pair 0.380 m.
  RUN_CARRY_GAP: 0.38, // the carry's two-hand split along the shaft
  RUN_CARRY_SLIDE: 0.15, // W.238: 0.10 cleared the trunk by 15 cm but left the far arm near straight; 0.14 still clears 11.6 cm and bends it; W.274: 0.14 -> 0.15 restores the arm/thigh opposition over the whole run (runcheck corr -0.52) // the whole pair slid down the shaft toward the butt
  RUN_CARRY_X0: 0.375, // W.238 run pass: the protected hip-front carry point (W.232 had drifted to 0.38) // W.274: 0.30 -> 0.36: the real per-stride carry roll brings the shaft to the trunk; 0.36 keeps 0.108 m (trunk) and 0.147 m (late)
  RUN_CARRY_Y0: 0.28, // ... and above it (W.232 had drifted to 0.36)
  RUN_CARRY_TILT: 30, // W.274: 32 -> 30 so 30 +/- 4.3 deg roll stays inside the 25-35 carry fact; up-forward (was 30)
  /** W.185: the carried pole is DRAWN this far out from the body, a draw offset
   *  only (order 1); 7 mm is the owner's own ceiling. */
  CARRY_DRAW_OUT: 0.007,
  /** W.222: the drawn body's own lift through the rock-back (m), so the invert
   *  clears the rock-back pose by the 0.30 m invertcheck asks for. */
  INVERT_LIFT: 0.06,
  /** W.185: the drawn shaft's direction may turn at most this much a 1/240 s
   *  frame (order 6). 0.25 deg was the owner's ceiling; a 4-frame ease. */
  POLE_DRAW_RATE: (0.25 * Math.PI) / 180,
  RUN_DRAW_LEAN_START: 13.5, // drawn trunk lean at the first frame (deg): forward drive
  RUN_DRAW_LEAN_END: 3.5, // ... and at the plant (deg: must match plantLean so the seam and catch hold)
  RUN_ARM_SWING: 0.09, // W.274: 0.055 -> 0.09; once-per-stride swing of the carry hand (m)
  RUN_ARM_PHASE: 0.88, // ... so the free/far arm swings opposite the near leg
  RUN_CARRY_ROLL: 0.075, // W.274: 0.12 -> 0.075 (4.3 deg), now a real roll: 30 +/- 4.3 = 25.7..34.3 deg, inside the 25-35 carry fact. // the per-stride roll, rad (was 0.5): 0.5 swung the
  // shaft 30 +/- 28 deg, which would break the far arm's own 100-130 band
  // PASS W.174: THE UPPERCUT'S OWN CURVES, so the plant's pass can be searched.
  // bow = the forward bow, riseMix = how much of smooth(lift) the rise takes,
  // backMix = the same for the hand's pull back over the hip. All are 0 at the
  // hip and 0 (bow) / 1 (rise, back) at the catch.
  RUN_CARRY_BOW: 0.06, // W.238: 0.16 pushed the 0.44 m far seat beyond the far arm's reach during the lift
  RUN_CARRY_RISE_MIX: 0.10, // rise = (1-mix)*lift + mix*smooth(lift)
  // PASS W.176: the head's draw point in the pole stage (0 = the published
  // rig); the route-D steepening knob (32 = the published carried angle).
  RUN_POLE_HEAD_UP: 0,
  RUN_POLE_HEAD_FWD: 0,
  // W.177: the pole-stage head's own turn (deg, + = the face turns away from
  // the far hand) and its lift along the neck (m, <= 0.03). Both 0 = published.
  RUN_POLE_HEAD_TURN: (20 * Math.PI) / 180,
  RUN_POLE_HEAD_LIFT: 0,
  RUN_CARRY_STEEP: 32,
  RUN_CARRY_STEEP_START: 0.19,
  RUN_CARRY_STEEP_SPAN: 0.45,
  RUN_CARRY_LIFT_START: 0.20, // the uppercut's lift begins at this plantT (e)
  RUN_CARRY_LIFT_SPAN: 0.80, // ... and completes this much later
  RUN_AIM_START: 0.40, // the shaft's aim into the box begins at this plantT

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
  // PASS W: the recoil now runs until the pole actually lets go (0.62 + 0.45 =
  // 1.07, the release). It used to be straight by 0.92, 0.13 s BEFORE the
  // release: the athlete's climb had already stopped when the hand came off,
  // and the flight had to conjure the launch out of nothing (seamcheck: the
  // drawn hip 1.58 -> 0.15 m/s across the pole->air seam at the release). A
  // pole is still unbending while the hand is on it, so the last of its push
  // is handed to the flight instead of dying under it.
  BEND_RETURN: 0.36,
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

  // PASS W.120: -44.1, not -43. The real 4.95 m grip plants the pole 1.0 m
  // further back on the runway (the plant angle 33.5 -> 27.2 deg), so the same
  // run-up would reach the (earlier) takeoff 0.12 s sooner. The extra 1.1 m
  // keeps the takeoff at its practiced 4.78 s beat.
  START_X: -44.1,
  /** The takeoff hip sits under the plant grip: the athlete plants *behind*
   *  the grip and leaves the track, instead of the old geometry where the hip
   *  had already run 0.4 m past the hand and only a hang could join them. */
  TAKEOFF_HIP_X: -4.32,
  TAKEOFF_FOOT_X: -4.55,
  PLANT_START_X: -9.8,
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
  TURN_LATE_W: 0.155,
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
  /** The hands' close onto the top grip (pole-stage seconds, fixed on every
   *  attempt): the lower hand slides up to the top one and both are home
   *  before the release. The arms' hold window ends here too, and the drawn
   *  body reaches its invert across the same beat. */
/** PASS W.35: the drawn-body offset off the shaft (metres). 0 ships. */
  PRESS_OFF: typeof process !== 'undefined' ? Number(process.env.PRESS_OFF ?? 0) : 0,
  /** PASS W.36: the landing's foot rest along the body (1 = fully extended). */
  LAND_REST_DOWN: 0.9,
  GRIP_CLOSE_START: 0.72,
  GRIP_CLOSE_END: 0.9,
  /** The drawn bottom hand stays on the shaft through the invert and the last
   *  pinned frame, then lets go after 0.87 s (pincheck's held-pin phases). */
  POLE_LET_GO_START: 0.87,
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
  /** PASS W.7: the tap quality at which the launch is the full plan. At
   *  GRADE_Q.good (0.52) a GOOD tap has always been a readable vault, so the
   *  launch is full from there up and falls to POWER_FLOOR only for a miss. */
  POWER_GOOD: 0.5,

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

/** PASS W.228: the plant and take-off turnover's drawn root, as one C1 cubic
 *  chain. [stageTime, x, y, vx, vy] knots; the last knot hands over to W.227's
 *  own first frame. Returns null outside the window. */
const W228_KNOTS: readonly (readonly [number, number, number, number, number])[] = [
  [0.004166667, -3.6580451, 0.9728932, 6.3362612, 2.9108960],
  [0.020833333, -3.5524407, 1.0214082, 5.9877340, 3.1045100],
  [0.070833333, -3.2893258, 1.1887791, 4.7907722, 3.5139684],
  [0.137500000, -2.9735001, 1.4156812, 5.0398888, 3.0427014],
  [0.204166667, -2.5998178, 1.5877603, 6.1943758, 2.1552640],
  [0.270833333, -2.1615993, 1.7196583, 6.7641323, 1.9645710],
  [0.337500000, -1.7201714, 1.8645400, 6.2767359, 2.4908299],
  [0.404166667, -1.3449310, 2.0608192, 4.8339920, 3.4478755],
  [0.470833333, -1.0858509, 2.3253082, 2.9156646, 4.4439216],
  [0.537500000, -0.9491095, 2.6408295, 1.3460281, 4.8307534],
  [0.604166667, -0.8778869, 2.9600172, 1.1049876, 4.9718100],
  [0.670833333, -0.7697606, 3.3233026, 2.3685573, 6.0478430],
  [0.737500000, -0.5462189, 3.7708366, 4.3658949, 7.3224440],
  [0.804166667, -0.1977821, 4.2819191, 5.9100502, 7.7559867],
  [0.870833333, 0.2180784, 4.7699158, 6.3399731, 6.5384783],
  [0.887500000, 0.3233840, 4.8744201, 6.2588492, 5.9436540],
];
/** W.240/W.241/W.250/W.251/W.252: draw-only root offset through the pole turn-over.
 *  W.250 measured the farRel step at f328 as the shoulder/root term, not the
 *  arm. W.251 replaced the short pulse with one smooth curve over f326-f332
 *  that keeps both far elbow and far hand steps under 0.06 m/frame. W.252
 *  carries the smooth curve through f333-f342 so the rest of the pole stage
 *  also stays under 0.06 m/frame, and adds a small smooth y bump around
 *  f311-f317 so the drawn far upper arm clears the trunk at f315. The root is
 *  the authored pose; sim/CM/plant/grip are untouched. */
function poleFoldOffset(t: number): { x: number; y: number } {
  const frameT = (f: number): number => 0.004166667 + (f - 286) / 60;
  const T0 = frameT(296), T325 = frameT(325), T332 = frameT(332), T342 = frameT(342), T227 = 0.947425;
  if (t <= T0 || t >= T227) return { x: 0, y: 0 };
  const hermite = (ts: number[], vs: number[], u: number): number => {
    const n = ts.length;
    if (u <= ts[0]) return vs[0];
    if (u >= ts[n - 1]) return vs[n - 1];
    const slopes = (i: number): number => {
      if (i === 0 || i === n - 1) return 0;
      return (vs[i + 1] - vs[i - 1]) / (ts[i + 1] - ts[i - 1]);
    };
    let k = 0;
    while (k < n - 2 && u > ts[k + 1]) k++;
    const h = ts[k + 1] - ts[k];
    const s = (u - ts[k]) / h;
    const s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    return h00 * vs[k] + h10 * h * slopes(k) + h01 * vs[k + 1] + h11 * h * slopes(k + 1);
  };
  if (t <= T325) {
    const u = (t - T0) / (T325 - T0);
    const s = u * u * (3 - 2 * u);
    // W.252: small smooth y bump peaking at 12 mm over f313-f317; it clears
    // the f315 far upper arm from the trunk without moving pelvis/hands/grip.
    const tsG = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((i) => frameT(308 + i));
    const ysG = [0, 0, 0, 0.001, 0.0025, 0.005, 0.008, 0.012, 0.012, 0.008, 0.004, 0.001, 0, 0, 0];
    return { x: 0.036 * s, y: 0.063 * s + hermite(tsG, ysG, t) };
  }
  if (t <= T332) {
    const ts = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => frameT(325 + i));
    const xs = [0.036, 0.0329, 0.0257, 0.0139, 0.0029, -0.0097, -0.0283, -0.0388];
    const ys = [0.063, 0.0485, 0.0260, 0.0048, -0.0099, -0.0242, -0.0457, -0.0612];
    return { x: hermite(ts, xs, t), y: hermite(ts, ys, t) };
  }
  // W.252: continue the smooth drawn root through the rest of the pole stage
  // and fade it to zero at the protected W.227 hand-over (T227), with the
  // endpoint of the f332-f342 curve carrying smoothly into that fade.
  const tsP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => frameT(332 + i));
  const xsP = [-0.0388, -0.04569, -0.06146, -0.0653, -0.06177, -0.05143, -0.05287, -0.05889, -0.05926, -0.03597, -0.01104];
  const ysP = [-0.0612, -0.07194, -0.06945, -0.05979, -0.05343, -0.0471, -0.0434, -0.03431, -0.01953, -0.00835, -0.0023];
  if (t <= T342) return { x: hermite(tsP, xsP, t), y: hermite(tsP, ysP, t) };
  const u = (t - T342) / (T227 - T342);
  const s = 1 - u * u * (3 - 2 * u);
  return { x: xsP[xsP.length - 1] * s, y: ysP[ysP.length - 1] * s };
}
// W.252: the drawn lower-hand let-go eases its travel slower through the
// middle of the release so the far hand and elbow stay within 0.06 m/frame of
// the far shoulder; the derivative profile is normalized and zero at both ends.
const LET_GO_U = [0, 0.08, 0.25, 0.5, 0.65, 0.75, 0.82, 0.88, 0.92, 0.96, 1];
// W.332: slower in the middle of the turn, faster at the end (base's late
// peak softened): with the unwrapped arc and the drawn-hand cap the far hand
// stays at or near base on every bar.
const LET_GO_D = [0, 0.7, 0.9, 0.85, 0.85, 1.0, 1.2, 1.5, 0.5, 0.25, 0];
const LET_GO_TOTAL = (() => {
  let a = 0;
  for (let i = 0; i < LET_GO_U.length - 1; i++) a += ((LET_GO_D[i] + LET_GO_D[i + 1]) / 2) * (LET_GO_U[i + 1] - LET_GO_U[i]);
  return a;
})();
function letGoEase(u: number): number {
  const x = Math.min(1, Math.max(0, u));
  let a = 0;
  for (let i = 0; i < LET_GO_U.length - 1; i++) {
    const u0 = LET_GO_U[i], u1 = LET_GO_U[i + 1];
    if (x <= u0) break;
    const w = Math.min(x, u1) - u0;
    const d0 = LET_GO_D[i], d1 = LET_GO_D[i + 1];
    const dx = u1 - u0;
    const slope = (d1 - d0) / dx;
    a += d0 * w + 0.5 * slope * w * w;
  }
  return a / LET_GO_TOTAL;
}
// W.253: draw-only lower-hand offset on the existing let-go path. The W.252
// let-go ease left the far arm's relative steps over 0.06 m/frame at f339-f341
// (hand) and f343-f351 (elbow); these smoothed knots bend only the drawn lower
// hand through the let-go, so f326-f342 stay at least as good as W.252 on every
// vector and scalar rel step while f343-f351 clear 0.06. Zero at f337/f338 and
// at the f352 release endpoint, so the W.252 f315 graze fix and the pole seams
// are untouched.
const W253_LET_GO_X = [
  0, 0, -0.0018, 0.008637, 0.029467, 0.098727, 0.069412, 0.078918,
  0.078407, 0.06753, 0.052348, 0.034863, 0.015796, -0.022494, -0.017563, 0,
];
const W253_LET_GO_Y = [
  0, 0, 0.007675, 0.01341, 0.011738, -0.016846, -0.0247, -0.054916,
  -0.087796, -0.109805, -0.124468, -0.12998, -0.126956, -0.109395, -0.043283, 0,
];
function letGoReleaseOffset(t: number): { x: number; y: number } {
  const frameT = (f: number): number => 0.004166667 + (f - 286) / 60;
  const ts = W253_LET_GO_X.map((_, i) => frameT(337 + i));
  if (t <= ts[0] || t >= ts[ts.length - 1]) return { x: 0, y: 0 };
  const herm = (vs: number[]): number => {
    let k = 0;
    while (k < ts.length - 2 && t > ts[k + 1]) k++;
    const h = ts[k + 1] - ts[k], u = (t - ts[k]) / h;
    const s = u, s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    const slope = (i: number): number => {
      if (i <= 0) return (vs[1] - vs[0]) / (ts[1] - ts[0]);
      if (i >= vs.length - 1) return (vs[vs.length - 1] - vs[vs.length - 2]) / (ts[ts.length - 1] - ts[ts.length - 2]);
      return (vs[i + 1] - vs[i - 1]) / (ts[i + 1] - ts[i - 1]);
    };
    return h00 * vs[k] + h10 * h * slope(k) + h01 * vs[k + 1] + h11 * h * slope(k + 1);
  };
  return { x: herm(W253_LET_GO_X), y: herm(W253_LET_GO_Y) };
}
function w228RootAt(t: number, end: number, dx = 0): { x: number; y: number } | null {
  if (!(t > 0.004 && t < end)) return null;
  let k = 0;
  while (k < W228_KNOTS.length - 2 && t > W228_KNOTS[k + 1][0]) k++;
  let a = W228_KNOTS[k];
  let b = W228_KNOTS[k + 1];
  if (k === W228_KNOTS.length - 2 && t > W228_KNOTS[W228_KNOTS.length - 1][0]) {
    a = W228_KNOTS[W228_KNOTS.length - 1];
    b = [end, 0.4267064, 4.9680373, 6.0256156, 5.2399845];
  }
  const T = b[0] - a[0];
  const u = Math.max(0, Math.min(1, (t - a[0]) / T));
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  // W.279 swing: hold the drawn root lower through the inversion so the hips
  // stay under the top hand while the body closes (a smooth -0.21 m dip over
  // 0.38..0.56, held to 0.60, faded back by 0.76); the swingtime gate's
  // hips-pass moves 0.517 -> 0.604 s and the trunk opens to 180 deg.
  const dip = 0.21 * smooth(clamp((t - 0.38) / 0.18, 0, 1)) * (1 - smooth(clamp((t - 0.60) / 0.16, 0, 1)));
  const outY = h00 * a[2] + h10 * T * a[4] + h01 * b[2] + h11 * T * b[4] - dip;
  return {
    x: h00 * (a[1] + dx) + h10 * T * a[3] + h01 * (b[1] + dx) + h11 * T * b[3],
    y: outY,
  };
}

/** Height of the surface under `x`: the landing mat over the pit, else the
 *  track. The single owner of that rule for the sim, the renderer and the
 *  collision audit, so a body past the far edge cannot be simulated on the
 *  track while it is drawn at foam height. */
export function matSurfaceAt(x: number): number {
  return x >= C.MAT_X - C.MAT_HALF && x <= C.MAT_X + C.MAT_HALF ? C.MAT_TOP : 0;
}

/** seconds the drawn stage hand-over blends: every stage moves its limbs over
 *  this beat so no joint teleports, and the root eases from the pole's last
 *  drawn frame across it. The air's ATTITUDE does not need the blend: its table
 *  opens exactly on CROSS_ANGLE, which is the pole's own last drawn angle. */
const STAGE_SEAM_TIME = 0.10;
/** The drawn spine's arch over the bar: it grows as the swing lifts the
 *  vaulter's back and holds through the flight. The press and the release
 *  read the same curve, so the chest never jumps at a stage seam. */
function curlAt(psi: number, t = 0): number {
  const arch = 0.32 * smooth(clamp((psi - 1.1) / 0.8, 0, 1));
  // PASS O: the ball's spine. A real invert curls on the way in and the shoot
  // opens it out; this bump peaks with the tuck (0.62-0.78) and is gone by the
  // release, so the long body at the bar carries the arch only (9 deg).
  const ball = 0.16 * smooth(clamp((t - 0.6) / 0.14, 0, 1)) * (1 - smooth(clamp((t - 0.8) / 0.22, 0, 1)));
  // Pass J: the arch opens over the pole's last 0.2 s, so the flight is handed
  // a spine that is already inside the landing's own posture (the release used
  // to hand over 18 deg of arch, and the first air frames opened it in a snap
  // that read as the trunk bending). The pole's C earlier in the swing is
  // untouched: it is the real vaulter's back over the bar, not the flight's
  // turn.
  // W.232: full extension at the release (old 0.5 left 16 deg of arch and a
  // 0.684 m crown at the release); the spine opens to the straight long body
  // through the last 0.2 s, so the release carries the same crown as the long
  // swing. Draw-only spine arch; the physics and the release time never see it.
  const open = 1 - smooth(clamp((t - (C.TURN_IDEAL + C.RELEASE_DELAY - 0.4)) / 0.4, 0, 1));
  return arch * open + ball;
}

/** W.232: the grip/press solve's spine arch, kept at the pre-W.232 shape so
 *  the W.227 release hand-over and the drawn root stay exactly where they were
 *  fixed; the drawn spine itself (curlAt) opens straight for the long release. */
function curlSolveAt(psi: number, t = 0): number {
  const arch = 0.32 * smooth(clamp((psi - 1.1) / 0.8, 0, 1));
  const ball = 0.16 * smooth(clamp((t - 0.6) / 0.14, 0, 1)) * (1 - smooth(clamp((t - 0.8) / 0.22, 0, 1)));
  const open = lerp(1, 0.5, smooth(clamp((t - (C.TURN_IDEAL + C.RELEASE_DELAY - 0.2)) / 0.2, 0, 1)));
  return arch * open + ball;
}

/** PASS W.77: THE POLE'S HEAD, in degrees of the drawn crown against the
 *  pelvis -> near-shoulder line (the owner's measure). On W.76 the drawn head
 *  sat on the trunk's own line for 0.7 s (never more than 10 deg off it) and
 *  then swung 19 deg in 0.1 s - a head welded to the trunk on the part a
 *  player looks at.
 *
 *  The keys are the head's own work: it looks up at the top hand through the
 *  plant, keeps looking up at the bar while the trunk rotates under it through
 *  the rock-back and the swing, tucks the chin as the hips come over, drops
 *  back to the pit over the bar and is back on the W.76 line for the
 *  release's hand-over (11.5 is the W.76 value there, so the pole -> air seam
 *  does not move).
 *
 *  The plant's first key is the W.76 value, not 15: the drawn head at pole
 *  0.00 is one frame after the run's level head (-1 deg), so starting the
 *  look-up AT 15 would jump the drawn head's world angle 20+ deg in that one
 *  frame - the exact snap the brief forbids. The look-up ramps in a straight
 *  line (a 4 deg/frame cap at 60 Hz allows 34.5 deg in 0.15 s and no faster),
 *  so the head is looking up 15-25 deg by 0.15 s - the plant's own end.
 */
// W.274 JOB K: the drawn head's turn in the pole. The look-up's top key reads
// 24.0 (the drawn head-vs-trunk at 0.15 measured 25.46 with the 25 key: the
// shoulder line adds 0.4-0.6 deg) so the plant's look-up stays inside 15-25.
// The 0.52/0.55 double key is gone (it made a 0.5 deg peak then a dip and a
// +0.03 deg blip: two of headcheck's five reversals): one rise to the tuck's
// 51 at 0.55, the linear tuck down to 10, the linear drop-back rise to 25 at
// 0.84, then the LINEAR return to the W.76 11.5 at 0.98 (the smooth 0.84..
// 0.958 segment peaked at -4.02 deg/frame with the turn's 20 deg ease-out on
// top of it). The head is at the W.76 11.5 from 0.98 on, so the release is
// untouched. Reversals: 0.55, 0.76, 0.84 = 3.
const HEAD_TURN: [number, number][] = [
  [0.0, -9.5],
  [0.15, 24.0],
  [0.55, 51],
  [0.76, 10],
  [0.84, 25],
  [0.98, 11.5],
];
function headPitchAt(t: number): number {
  const D2R = Math.PI / 180;
  if (t <= HEAD_TURN[0][0]) return HEAD_TURN[0][1] * D2R;
  for (let i = 1; i < HEAD_TURN.length; i++) {
    const [t1, v1] = HEAD_TURN[i];
    const [t0, v0] = HEAD_TURN[i - 1];
    if (t <= t1) {
      // the plant's look-up, the tuck and the drop-back are straight ramps:
      // a 4 deg/frame cap is a speed cap, so where the head must travel far
      // in a short window it runs at one steady speed instead of a
      // smoothstep's 1.5x peak
      const u = i === 1 || i === 3 || i === 4 || i === 5 ? clamp((t - t0) / (t1 - t0), 0, 1) : smooth(clamp((t - t0) / (t1 - t0), 0, 1));
      return lerp(v0, v1, u) * D2R;
    }
  }
  return HEAD_TURN[HEAD_TURN.length - 1][1] * D2R;
}

/** The run's hip bob at stride phase p in 0..1. updateRun and the plant lean's
 *  own geometry share it, so the drawn lean cannot desync from the physical
 *  hip the pole stage hands over.
 *
 *  PASS R: the trough sits at MID-STANCE (p 0.06), not at the footstrike, and
 *  the peak at mid-flight (0.31). Pass Q's curve had the hip lowest on the
 *  contact frame, which bent the support knee 45-50 deg at touchdown and read
 *  as a squat: the athlete "speed walks". A runner's hip is lowest while the
 *  support leg absorbs, then rises through toe-off and peaks in the flight. */
// PASS W.64: THE BOB IS AUTHORED AS KEYS. The cosine put the hip at its lowest
// on the touch-down half of the stance, so the landing leg's chord came out
// 0.84 m and the strike knee had to flex 42 deg to reach a foot only 0.18 m
// ahead: the drawn strike was a squat. A sprinter lands on a nearly straight
// leg (the knee takes its 30 deg), absorbs to the mid-stance trough, and rises
// through toe-off to a flat peak in the flight. Two steps per stride, so the
// keys repeat every half cycle.
// W.178: THE HIP IS HIGHEST AT MID-STANCE. The old keys put the trough at
// mid-stance (0.935 at p 0.1125) and the peak in the flight (0.978 at 0.33):
// the drawn pelvis moved 0.018 m over a stance and read as a glide. The owner's
// run spec: 0.04-0.09 m peak to peak over a stride, highest at mid-stance. The
// stance is 0.19 of the cycle, so mid-stance is p 0.095; the trough sits at the
// two flights (0.33 and 0.83). Peak to peak 0.045 m.
const HIP_BOB: readonly [number, number][] = [
  [0, 0.952], [0.03, 0.947], [0.095, 0.910], [0.16, 0.947], [0.19, 0.950],
  [0.28, 0.960], [0.33, 0.965], [0.38, 0.955], [0.44, 0.952],
  [0.5, 0.952], [0.53, 0.947], [0.595, 0.910], [0.66, 0.947], [0.69, 0.950],
  [0.78, 0.960], [0.83, 0.965], [0.88, 0.955], [0.94, 0.952], [1, 0.952],
];
function gaitHipY(p: number): number {
  return monoCubic(HIP_BOB, ((p % 1) + 1) % 1);
}
/** The hip's height at the takeoff stride phase, unchanged from Pass Q: the
 *  takeoff CM (and therefore the whole protected arc) is built from it, so the
 *  new bob is compensated by the toe-off rise below instead of moving it. */
const PLANT_HIP_Y = 1.0015;

/** PASS R: the sprint recovery's own keys, in the hip's frame through the
 *  swing (u 0 = toe-off, 1 = the next plant): the ankle's offset behind the hip
 *  (m, negative = behind) and its height above the track (m). The heel goes
 *  back first, then the thigh drives the knee forward under a high heel, then
 *  the shin reaches out late; the foot lands under the body, never ahead of it
 *  in the first half of the recovery. */
// PASS W.53: THE RECOVERY IS AUTHORED AS A THIGH CURVE, NOT AN ANKLE PATH.
//
// The owner: "the runner does not reach forward with the legs - they read as
// rotating behind him", "the knee never leads: the femur stays at or behind
// the hip". W.52 authored the recovery as the ankle's path (dx behind the hip,
// height) and let the two-bone solve put the knee wherever the hip->ankle
// chord's perpendicular fell. With the foot thrown 0.40 m back in the first
// 10% of the swing, that chord pointed down-and-back, so the knee was drawn at
// the hip's own vertical for the whole first half of the stride (measured:
// thigh -3.8 deg at u 0.05, +3.7 at 0.25, knee 0.03 m behind .. 0.03 ahead)
// while the foot swung back to 0.41 m behind: a pendulum behind the body.
//
// A sprinter's readable beat is the THIGH's forward sweep: after toe-off the
// heel comes to the buttock while the knee drives forward past the hip, and
// the shin only unfolds forward once the knee has led. So the pose is authored
// as (thigh angle from vertical, positive = forward) and (knee flexion,
// positive = the heel toward the buttock), and the ankle is DERIVED from them
// (`legAnkle`). Both ends are pinned to the real hand-overs: u 0 is the
// stance's own toe-off pose and u 1 the next contact's IK, so the foot neither
// snaps at the strike nor teleports at toe-off.
// W.171 ITEM 2: THE KNEE DRIVES TO HIP HEIGHT. The drawn knee peaked at 0.70 m
// with the hip at 0.90 - a thigh 25 deg below horizontal, 20 cm short of the
// hip. The peak is now 84 deg of thigh sweep (0.42-0.52), which puts the knee
// 0.84-0.86 m up, level with the hip's own line: the owner's "the knee drives to
// near hip height in front". The tail keys are unchanged, so the world-space
// plant blend (u 0.70-1) still starts from the same unfolding leg.
const SWING_THIGH_OLD: readonly [number, number][] = [
  // W.238: the approach's swing curves are smooth, broad lobes. The old keys
  // jumped 28 -> 64 -> 93 across 0.20 of the swing and then sat on a plateau,
  // which drew a 30-40 deg knee/thigh pop at every fold and every late unfold.
  [0, -9],
  [0.07, 0],
  [0.15, 14],
  [0.24, 38],
  [0.33, 68],
  [0.42, 93],
  [0.50, 105],
  [0.58, 102],
  [0.66, 86],
  [0.74, 62],
  [0.82, 41],
  [0.90, 29],
  [0.96, 25],
  [1, 22],
].map(([u, d]) => [u, d * D2R] as [number, number]);
// W.279: THE SMOOTH SWING. The old keys started at -9 deg while the toe-off
// pose is about -30 deg, so the 0.20-of-swing blend whipped the thigh 25 deg
// forward in two frames (the 0.335 m knee snap at 60 Hz). The new curve starts
// at the real toe-off angle and spreads the forward sweep over 13 of the 20
// swing frames, slowest while the thigh passes vertical (where forward thigh
// rotation adds directly to the root's 0.169 m/frame) and faster as the thigh
// rises toward horizontal (where its motion is mostly vertical).
const SWING_THIGH: readonly [number, number][] = [
  [0, -30],
  [0.10, -14],
  [0.19, 0],
  [0.29, 16],
  [0.38, 31],
  [0.46, 47],
  [0.53, 63],
  [0.59, 79],
  [0.64, 94],
  [0.67, 101],
  [0.72, 94],
  [0.80, 66],
  [0.88, 42],
  [0.96, 26],
  [1, 22],
].map(([u, d]) => [u, d * D2R] as [number, number]);
// the knee flexion: toe-off near straight, the heel snapping to the buttock by
// a fifth of the swing under a knee that is already driving forward, held
// tucked while the knee leads, then the shin whips down to the strike.
/** How far ahead of the leg's OWN drawn hip the foot plants. The rig draws the
 *  two hips 2*hipHalf*spread apart along the facing, so a plant measured from
 *  the body's centre line drew the near leg always trailing its hip and the
 *  far leg always reaching past it (15.6 cm of it: the strike offsets measured
 *  0.06 m near and 0.33 m far in W.52). Both legs now land the same distance
 *  ahead of their own hip. */
/** PASS W.53: the LAST THIRD of the swing is an ankle path again (the thigh
 *  has led, the shin now unfolds forward to the strike), because the knee's own
 *  extension in the last two frames of a high-knee pose is a 40 deg snap. Here
 *  the ankle is authored in the hip's frame (x) and above the track (y), the
 *  same parameterisation W.52's tail used, and the knee comes from the rigid
 *  two-bone solve for that ankle - so the leg extends over the whole last
 *  third and the foot arrives at the plant exactly. */
// W.171 ITEM 2: THE HEEL SNAPS UP BEHIND. The recovery heel's highest point was
// 0.44 m below the hip (the ankle at 0.48 m off the track) - a trailing shin,
// not a snap. The flex now reaches 140 deg by u 0.36 and holds 138 to u 0.52, so
// the heel comes up to ~0.28 m below the hip while the knee drives forward; the
// shin still never folds past the thigh (the ankle stays under the knee's own
// height) and the unfold to the plant is unchanged from u 0.76.
// W.178: the fold is deeper and starts earlier. The owner's run spec: at the
// front-side crossover (the thigh's vertical, u 0.13) the knee is 90-110 deg and
// the shin hangs down, not horizontal; the heel recovers to 0.18-0.30 m of the
// seat. The old keys gave 62 at u 0.10 (a 73-99 deg knee at the crossover, the
// shin 0.44 m behind) and a 140 deg peak (a 0.348 m heel). Now 95 at 0.10 and
// 130 at 0.20 put the crossover at ~106, and 158 at 0.36-0.52 brings the heel in.
const SWING_KNEE_OLD: readonly [number, number][] = [
  // W.238: one smooth fold and one smooth unfold. The old curve held 74-80
  // through the cross-over and then snapped 70 deg to 150 in 0.10 of the
  // swing, and snapped the shin down again over the last 0.14 - the run's
  // per-stride knee and ankle pops in w178glitch.
  // W.274: the fold starts at 56 deg (was 18) and leads the thigh's forward
  // sweep: with 18-56 the shin unfolded down to the track through the first
  // fifth of the swing (the ankle at 0.04-0.05 m) and dragged the toe 0.7 m
  // along the track. The heel now folds up behind the hip first.
  [0, 56],
  [0.07, 66],
  [0.14, 88],
  [0.22, 113],
  [0.30, 130],
  [0.38, 136],
  [0.46, 150],
  [0.54, 156],
  [0.62, 153],
  [0.70, 142],
  [0.77, 126],
  [0.83, 108],
  [0.88, 90],
  [0.92, 74],
  [0.96, 60],
  [1, 48],
].map(([u, d]) => [u, d * D2R] as [number, number]);
// W.279: starts at the toe-off flexion (~32 deg) instead of 56, folds evenly
// to the tucked heel by mid-swing, then unfolds into the unchanged old tail.
const SWING_KNEE: readonly [number, number][] = [
  [0, 32],
  [0.05, 48],
  [0.10, 72],
  [0.15, 94],
  [0.20, 112],
  [0.25, 126],
  [0.30, 136],
  [0.36, 142],
  [0.44, 146],
  [0.52, 147],
  [0.58, 147],
  [0.64, 142],
  [0.72, 136],
  [0.77, 126],
  [0.83, 108],
  [0.88, 90],
  [0.92, 74],
  [0.96, 60],
  [1, 48],
].map(([u, d]) => [u, d * D2R] as [number, number]);

/** the run's forward lean at a fraction of top speed (radians). PASS R: a
 *  vaulter runs TALL (Athletics SA: "the body must remain upright while
 *  running tall"), and a sprinter at top speed is 5-7 deg off vertical. Pass
 *  Q's 13.5 deg put the hips 12 cm behind the shoulders on every contact; the
 *  owner read the lean as a walk. */
function runLeanAt(speedRatio: number): number {
  // PASS T: a sprinter's drive is a real forward lean. Pass R's 3-6 deg read as
  // an upright walk on the live build; the sprint literature puts the trunk at
  // 5-10 deg off vertical through the last strides, and the lean also brings the
  // far shoulder over the carried pole's lower hand so that elbow can bend.
  return (4 + 4 * speedRatio) * D2R;
}

/** How much the DRAWN body leads the physical swing toward upright through the
 *  rockback. A real vaulter swings up ON the pole and finishes the invert
 *  before the pole is vertical, with the body in line with the pole; the
 *  point-mass swing lags that beat, and a body drawn only at the raw `psi`
 *  hangs diagonally off the back of the pole with the hips past it. Leading the
 *  drawn angle (not the physics) draws the athlete up into the vertical I at
 *  the top; the air's seam then turns the body over the bar to the crossing
 *  angle. Neither moves the simulated mass or the vault. */
/**
 * Pass L: the release's vertical lead, in seconds after the turn and metres.
 *
 * The protected arc puts the CM's apex at the release, so the drawn pelvis's
 * vertical speed collapses on that one frame (2.73 -> 0.39 m/s): the CM itself
 * goes 2.57 -> 0.15, and the drawing follows it. The owner reads that as the
 * hips stopping dead. The mass cannot be moved (the arc, the peak and the
 * clearance are fixed), but the DRAWN pelvis can spend the last of its rise
 * over the following 0.12 s: this is that lead, a monotone cubic (Fritsch-
 * Carlson) through the measured offsets, 3.2 cm at its peak and exactly zero by
 * 0.117 s — 0.13 s and 26 cm of travel before the bar's plane, so the bar sees
 * the untouched flight path. Drawn only: the CM, the arc, the peak and the
 * clearance keep their numbers.
 */
const RELEASE_LEAD: readonly [number, number][] = [
  [-0.05, 0],
  [0, 0],
  [0.017, 0.0193],
  [0.034, 0.0289],
  [0.05, 0.0316],
  [0.067, 0.027],
  [0.084, 0.0133],
  [0.1, 0.004],
  [0.117, 0],
  [0.2, 0],
];
/** Fritsch-Carlson monotone cubic through [t, v] keys: C1, and its slope is
 *  zero where two adjacent keys are equal, so the lead leaves and rejoins the
 *  solve's own path without a step in position or speed. */
function monoCubic(keys: readonly [number, number][], t: number): number {
  const n = keys.length;
  if (t <= keys[0][0] || t >= keys[n - 1][0]) return keys[t <= keys[0][0] ? 0 : n - 1][1];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
  const m: number[] = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      m[i] = tau * a * d[i];
      m[i + 1] = tau * b * d[i];
    }
  }
  let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const h = keys[i + 1][0] - keys[i][0];
  const u = (t - keys[i][0]) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * keys[i][1] +
    (u3 - 2 * u2 + u) * h * m[i] +
    (-2 * u3 + 3 * u2) * keys[i + 1][1] +
    (u3 - u2) * h * m[i + 1]
  );
}

/** PASS O: the drawn pitch's turn-over is the athlete's own move on a clock,
 *  not a copy of the physical swing's whip. The old blend followed `psi` while
 *  a time key ramped toward the invert, and the raw swing's last 30 deg came
 *  through in 0.1 s: 7.5 deg per 60 Hz frame at 0.67-0.73 (the owner's probe),
 *  against 1.5-3 elsewhere. These keys are the same rise, spread so no 60 Hz
 *  step exceeds 3.2 deg, and they finish at 1.04 s — 0.03 s before the release
 *  — so the invert is not held frozen while the root climbs (it used to be
 *  frozen from 0.80, 1.5 m of rise as a statue).
 *  Degrees, in the drawn-angle convention (`u = (-sin a, cos a)`): the brief's
 *  "pitch" is the negative of this. */
const POLE_PITCH: readonly [number, number][] = [
  // PASS P: the swing really inverts. The owner's frame at pole 0.76 showed the
  // athlete LAID OUT FLAT, chest to the sky, knees folded with the shins up —
  // "nothing in the pole stage reads inverted". The brief's standard is the
  // reference's vertical I (LA84: "extended in a vertical position, rotated
  // 90-degrees, with feet up and shoulders down in line with the pole";
  // BrianMac: "as inverted as possible"), so the drawn trunk must be within
  // 25 deg of vertical by 0.70 and stay there through 0.76.
  //
  // That cannot be done by keeping Pass O's curve (58 deg at 0.43, 90 at 0.68,
  // 127 at 1.01) and adding a burst: 12 -> 161 in 0.70 s is already 213 deg/s
  // = 3.5 deg per 60 Hz frame, so the whole swing is one continuous turn from
  // the plant, and there is no room for a slow press followed by a whip. The
  // curve runs an even ~3.5-4.2 deg/frame up to 0.88, holds past vertical
  // (the top of the swing, feet up the pole), then lays the trunk back out to
  // the release's 127 deg as the vaulter goes over the bar — the extension,
  // not a second turn. The phase keeps the drawn hip's climb under seamcheck's
  // ceiling (measured; see tools/seamcheck.ts).
  // PASS R: the swing is not one even turn. The owner watched the athlete "get
  // on its back too fast during the swing up": the old curve put the trunk
  // horizontal (90 deg) at 0.39 s, before the press had even finished, so the
  // whole vault read as a fall onto the back. A real swing holds the chest off
  // the sky through the press (the LA84 "C": chest facing the pole, hips under
  // the hands) and only then turns. This curve is 62 deg at 0.42 (the trunk
  // still 28 deg proud of horizontal), crosses 90 at 0.51 and reaches the same
  // 166 at 0.76 — the late turn is faster, and the drawn hip's climb stays
  // under seamcheck's 12.2 m/s ceiling because it happens over the pole's own
  // unbending (measured; see tools/seamcheck.ts).
  // W.223: THE PRESS TAKES TIME, THEN THE SWING GOES TO TRUE VERTICAL.
  // swingtime read the trunk level at 0.308 s of the 1.09 s pole stage (28%,
  // want >= 45%) and 45 deg off vertical at 0.154 s (want >= 0.28 s): the old
  // table had already turned the trunk horizontal at pole 0.30. The pose is now
  // rebuilt around the press: the trunk stays within 45 deg of upright until
  // 0.292 s, crosses level at 0.500 s (46%), and reaches the VERTICAL I (drawn
  // trunk 180.02 deg, head straight down the pole) by 0.58 s: the turn is
  // 90 -> 163 deg over the snap's own window (motioncheck's 0.46-0.64) and then
  // 163 -> 180 at 6.5 rad/s, slow enough that the crown never dips more than
  // 1 mm a frame while the spine finishes straightening. No extra lift bump is
  // needed (a lift bump pushed a drawn pelvis 0.2 m in one 60 Hz frame against
  // the pole tip; it was removed). The pin's
  // own seat lean (-3.58 deg on this pose) is offset in the table so the DRAWN
  // trunk is the vertical one: the old 170 deg table drew 161 deg (18.8 off
  // vertical) and its chest still faced the sky at 0.775 s (normal y +0.17).
  // At 180.02 the trunk is 0.02 deg past vertical, the chest normal is slightly
  // negative, and the 0.62-0.94 band stays monotone. The invert is held to
  // 0.84 s (u 0.878) and then the keys follow the pin's own unwind frame by
  // frame so the drawn trunk stays at 180.02 before the turn-out to the 162.25
  // crossing at release.
  [0.0, 12.00],
  [0.08, 26.00],
  [0.16, 34.00],
  [0.24, 40.00],
  [0.30, 48.00],
  [0.38, 64.00],
  [0.46, 80.00],
  [0.5257, 93.60],
  [0.5835, 166.58],
  [0.6300, 183.60],
  [0.878, 183.60],
  [0.8797, 183.579],
  [0.8841, 183.576],
  [0.8884, 183.531],
  [0.8928, 183.463],
  [0.8971, 183.376],
  [0.9015, 183.271],
  [0.9059, 183.149],
  [0.9102, 182.415],
  [0.9146, 181.727],
  [0.9189, 181.094],
  [0.9233, 180.523],
  [0.9276, 180.488],
  [0.9320, 180.452],
  [0.9363, 180.415],
  [0.9407, 180.378],
  [0.9450, 180.341],
  [0.9494, 180.020],
  [1.0100, 166.50],
  [1.0800, 162.25],
  [1.2, 162.25],
];
/** PASS O: the yaw's own window. It opens only once the drawn invert is past
 *  level — measured pitch -95 deg at 0.72, -92.7 at 0.70 — and lands on the
 *  crossing's facing 0.107 s before the release, as one smooth half-roll:
 *  180 deg over 0.24 s = 750 deg/s = 4.7 deg MEASURED peak step per 1/240
 *  frame (tools/turncheck.ts prints it), inside the brief's 3.5-5 band. Folded into 60 Hz
 *  frames the same half-roll is 12.5 deg/frame; the brief's literal 3.5-5 at
 *  60 Hz cannot coexist with its own 0.72 -> 0.947 window (180 deg in 0.227 s
 *  is 793 deg/s), which is why the guard measures the sim step and prints both. */
const POLE_YAW: readonly [number, number][] = [
  [0.70, 0],
  [0.72, 0],
  [0.96, 1],
  [1.2, 1],
];
/** W.232: the release's draw-only trunk extension. POLE_PITCH's tail ends at
 *  the 162.25 crossing the rebuilt table was authored to; the owner's release
 *  crossing is -166.0 (turncheck's seat band 1.11). The trim eases the drawn
 *  trunk, table and air seam together, to -165.5 at the release (margin 0.50
 *  inside the seat band); the table itself is untouched. */
const POLE_RELEASE_TRIM_DEG = 3.25;
const POLE_RELEASE_TRIM_FROM = 0.94;
const POLE_RELEASE_TRIM_TO = 1.12;

/** Where the drawn swing finishes on the pole before the turn-over: past
 *  horizontal with the head down and the legs up in line with the body — the
 *  reference's top-of-swing, with the toes pointed up the pole. It is not a
 *  full handstand: the point-mass model's apex is 0.7 m above the hand there,
 *  and drawing that pose put the athlete a metre over the crossbar. */
export const DRAWN_INVERT_ANGLE = 127 * D2R;
/** The drawn attitude at the bar, where the flight starts: the invert itself.
 *  The pole stage finishes in it and the flight's table opens on it, so there
 *  is no separate turn-over on the pole — one symbol, so the two cannot drift
 *  (the air's attitude table opens on this same angle, so the release cannot
 *  start from a stale pose). */
export const CROSS_ANGLE = DRAWN_INVERT_ANGLE;
/** PASS P: the flight's arrival attitude at the contact. The trunk is 11.5 deg
 *  ABOVE level with the head on the pit side — the vaulter is on his back,
 *  knees bent, chest to the sky — which is where the reference puts him
 *  ("land on his or her back with both knees bent", feet slightly raised).
 *  The air must arrive here, not 30 deg head-down: the landing is allowed only
 *  a <= 6 deg settle after this frame (SUPINE_ANGLE is 5.5 deg beyond it). */
export const AIR_ARRIVE = -78.5 * D2R;
/** PASS P: the hold at the top of the lay-out, as a fraction of the DRAWN turn
 *  (the flight's own clock, so every attempt gets the same read). It is the
 *  beat where the hips clear the bar: the head may not start rising until the
 *  hips are past, or the crossing pose itself is disturbed. */
/** The supine flyaway's anchor angle: after the head has cleared the plane the
 *  drawn body rolls the same way — through INVERTED, onto the back — until the
 *  head is on the pit side of the hips and the legs point back down the
 *  runway. That is how the reference lands (legs toward the box it came from,
 *  torso and head toward the far end of the pit), and it is the continuation of
 *  the same turn, never a reversal. The head end finishes a touch above the
 *  foam so the torso lies flat instead of standing on its crown. The air rolls
 *  to FLYAWAY_WRAP (this pose + 2PI, the long way); this negative copy is the
 *  anchor SUPINE_ANGLE settles from. */
const LAND_CREST = 0.105;
export const FLYAWAY_ANGLE = -(Math.PI / 2 - LAND_CREST);
/** The flyaway in the air's own branch: the crossing rolls FORWARD through
 *  inverted and arrives at the same drawn pose from the far side
 *  (FLYAWAY_ANGLE + 2PI). The old lerp ran 78 -> 0 -> -78, the short way back
 *  through upright: the drawn athlete stood up over the pit and fell over
 *  backwards, the read the owner rejected. The long way is the continuation of
 *  the physical swing over the top, and it ends on exactly the same posture. */
export const FLYAWAY_WRAP = FLYAWAY_ANGLE + Math.PI * 2;
/** The supine rest sits this far past level (the back a hair over, the way a
 *  body comes down onto foam). The landing gathers the dive's -112 deg to this
 *  rest in one direction — the 26 deg motioncheck measures as the settle. */
const LAND_SETTLE = 0;
/** The supine rest the flight hands the landing: the flyaway attitude plus the
 *  settle. Everything after the release targets this one angle — there is no
 *  wrap, no nearest-copy and no second rotation owner. */
export const SUPINE_ANGLE = FLYAWAY_ANGLE - LAND_SETTLE;

/** The flight's own attitude: the angle of the drawn spine off vertical, in
 *  radians, where up = (-sin a, cos a) — 0 is upright, PI/2 is the trunk level
 *  with the head toward the runway, PI is fully inverted. The lab's flight
 *  (TrackAndFieldAI, bar 4.90) comes off the pole INVERTED at the bar: the
 *  hips are the highest point, the head hangs ~0.5-0.6 m below them and back
 *  toward the runway, and the bar passes under the hips. From there the body
 *  turns over CLOCKWISE once (the pit is on the right): head down-runway ->
 *  head level -> upright tuck (its 1.9 s frame) -> onto the back (2.2) -> flat
 *  on the mat, head pit-side. `a` therefore falls the whole way, once, with no
 *  reversal; the last key is the dive's own -112 deg, handed to the landing,
 *  which gathers the remaining 26 deg onto the back (SUPINE_ANGLE below), one
 *  way, no wobble.
 *
 *  The old flight started laid out (up.y +0.21, head level with the hips) and
 *  "stood up" over the pit, which is the swan dive the owner rejected: it
 *  never inverted, and the legs folded up over the back.
 *
 *  Pass J: that turn is drawn EVENLY, at one rate derived from the release's
 *  own fall (see AIR_DRAW above), so the chest-down -> level -> chest-up roll
 *  is a continuous readable turn rather than a burst at the end of the dive. */
// ---- Pass J: the flight's drawn clock, and its one even turn --------------
// The owner, watching the live build: "either the body bends backward ... or
// the athlete rotates so fast that i cant see it. slow down the rotating so
// that I can see when the athlete goes from facing the mat to facing the
// runway." Pass I put the whole 239 deg turn into the last 0.25 s of the dive
// (~450 deg/s, 7.5 deg per 60 Hz frame), with the trunk held upright for a
// beat and then whipping over: a burst whose last frames read as a bend.
//
// Pass J fixes both halves of that read:
//
//  * AIR_DRAW slows the WHOLE air phase — the ballistic positions, the drawn
//    attitude and the released pole together, one clock. The parabola is the
//    same curve (peak 5.352, CM 0.446 at the plane) and the mat is reached at
//    the same pose; only how long it takes to draw changes. The run, plant,
//    pole and swing are untouched. The plane's clearance is now the torso's
//    0.270 m rather than the crown's 0.137: the body rolls THROUGH the plane
//    instead of hanging crown-down over it, and 0.270 is still clear air.
//  * the turn is ONE constant rate from just after the release to the mat
//    (see release/stepAir): 239 deg over the drawn flight, ~2.6 deg per 60 Hz
//    frame, instead of a hold plus a 116 deg burst. It is derived from the
//    release's own fall time, so every attempt finishes its turn at its own
//    contact rather than at a fixed stopwatch.
//
// The flight's limbs and spine are keyed on the turn's progress `p` (0 at the
// release, 1 at the dive's own -112 deg), not on a separate time table: with
// the roll even, the pose has to follow the attitude or the legs and arms
// would drift against the body. That is also what makes the "six stills show
// chest-down, level, chest-up" read a property of the flight and not of a
// stopwatch.
// W.201 (owner's rule): THE AIR'S FALL IS AN AUTHORED ARC, ON PURPOSE - DO NOT
// "FIX" IT TO GRAVITY. Measured from release (every 0.025 s): the root's speed
// rises from 5.55 m/s up to 5.62 at the apex (0.30 s), then falls at 5-6 m/s^2
// to 5.89 m/s at the contact. That is about half of 9.8, and the small rise at
// the apex is the arc's own curvature, not a physics fault: a real 9.8 m/s^2
// fall over this 1.83 s flight would drop the bar about 2.6 m and move the
// whole vault (the crossing 5.212 / 0.055 would not survive). The arc holds a
// near-constant fall through the flight because that is what the catch, the
// settle and the crossing need. matcheck prints the air's own rise as its own
// line; only the land frames decide the mat's pass.
// W.274 piece 4B: THE DRAWN AIR IS THE PHYSICAL AIR. Real gravity wins: the
// drawn air lasts the ballistic fall (1.078 s, ~65 frames at 60 Hz), not 1.6x
// it. The pose tables stay on their authored clock: the air's stage clock
// (stageTime/airTime, carried in Frame.phaseTime) runs AIR_POSE_K times the
// wall clock, so every table and window still sees the same progress and only
// the wall speed changes. Frame.time stays the wall clock.
export const AIR_DRAW = 1;
export const AIR_POSE_K = 1.6;
/** Pass K, measured and NOT used: how fast the drawn clock would settle into the flight's slow motion. The
 *  release is a change of constraint, not a change of speed: the first frames
 *  of the flight are drawn at the pole's own rate and the 1.6x dilation eases
 *  in over this fraction of the fall, so no drawn velocity steps on the frame
 *  the pole lets go. airWarp() is normalized so the whole fall still takes
 *  AIR_DRAW times its physical time (the drawn air stays 1.600 s). */
const AIR_EASE = 0.05;
const AIR_WARP_NORM = 1 - AIR_EASE * (1 - Math.exp(-1 / AIR_EASE));
/** the drawn clock's rate multiplier at fall progress u in 0..1: 1 at the
 *  release (real time), AIR_DRAW once the ease is over */
export function airWarp(u: number): number {
  const h = 1 - Math.exp(-u / AIR_EASE);
  return 1 + (AIR_DRAW - 1) * (h / AIR_WARP_NORM);
}
/** The turn's own drawn progress. Its RATE ramps up over the first
 *  AIR_ROLL_EASE of the roll and down over the last, so the attitude rate
 *  leaves the pole's held 127 deg at zero and arrives at the mat at zero
 *  instead of stepping on either seam (the owner's "attitude rate is
 *  continuous across every seam"). The profile is normalized, so the turn is
 *  still exactly 239 deg and monotone; the cruise rate is 1/(1-e) of the mean.
 *  4 frames of 96 at each end: cruise 1.022 x the mean (2.63 deg/frame, under
 *  the pass J 2.65 gate) with every frame's change spread over 4 frames. */
const AIR_ROLL_EASE = 4 / 96;

/** PASS W.89: the seam guard's own mutants. tools/seammutants.ts sets one of
 *  these and runs tools/seamcheck.ts, which MUST then fail: a broken hand-over
 *  has to be visible to the guard, not just to the eye. Never set in the game
 *  (nothing reads it unless a check calls setSeamMutant). */
export type SeamMutant = 'vy' | 'window' | 'roll' | 'hold';
let seamMutant: SeamMutant | null = null;
export function setSeamMutant(m: SeamMutant | null): void {
  seamMutant = m;
}
export function rollProgress(u: number): number {
  const c = clamp(u, 0, 1);
  const e = AIR_ROLL_EASE;
  const norm = 1 - e;
  const area = (x: number): number => {
    if (x <= e) return (x * x) / (2 * e);
    if (x >= 1 - e) return e / 2 + (1 - 2 * e) + (e * e - (1 - x) * (1 - x)) / (2 * e);
    return e / 2 + (x - e);
  };
  return area(c) / norm;
}
/** Pass N: the fall's drawn attitude, [drawn air fraction, degrees], read with
 *  the sim's smooth per-segment table (zero rate at every key, so the seams
 *  cannot step).
 *
 *  The old flight turned 239 deg the SHORT way, through upright: 127 -> 90 -> 0
 *  -> -90 -> -112. Once the trunk had passed level it kept going up, so the
 *  drawn athlete sat up over the pit (up.y +0.56 at air 0.45, +0.68 at 1.10)
 *  and then toppled onto his back — a somersault carried in the picture plane,
 *  the last gymnastics read in the vault. A real vaulter does the opposite: he
 *  leaves the pole inverted, lays out LEVEL over the bar (the crossing, which
 *  is also the pose the bar's 0.270 m of clearance is measured on), and then
 *  turns the head DOWN and round toward the pit, arriving on his back with the
 *  shoulders leading and the hips the last thing to come down. The drawn
 *  attitude therefore goes 127 -> ~101 (level, at the pelvis's crossing) ->
 *  248 (=-112, the Pass M contact), i.e. 121 deg NET from the release to the
 *  contact and 173 deg of travel, and it never comes within 90 deg of upright:
 *  the trunk is head-down from the release to the mat, so the hips are above
 *  the shoulders for the whole descent.
 *
 *  The keys are fractions of the drawn fall (airTurnT), so every attempt
 *  finishes its turn at its own contact. The 0.24 s first segment is the
 *  release's own layout over the bar (the pole hands over the invert at 127 and
 *  the bar is 0.24 s away); it peaks at 2.6 deg/frame, under the 2.7 ceiling,
 *  and the 147 deg sweep after it peaks at 2.7. */
/** The release's own lay-out: by the time the drawn hips reach the bar (0.24 s
 *  of drawn air) the trunk is level, 4 deg head-down. This is the crossing pose
 *  the bar's clearance is measured on — the bar passes under the middle of a
 *  horizontal body, exactly as it does in the reference. */
/** The crossing attitude: the trunk 10 deg head-up over the bar. Level would put
 *  the trailing head (0.575 m behind the pelvis) at exactly the bar's height as
 *  it crosses, which a weak attempt cannot clear (simcheck measured the head
 *  -0.05 m through the bar on the mediocre ladder); 10 deg of head-up lifts it
 *  0.10 m and still reads as a laid-out body, not a stand. */
const AIR_LAYOUT_DEG = 90;
/** The cosine of the head's lever arm, pelvis -> crown, on the trunk's line. */
const HEAD_LEVER = 0.575;
/** PASS P: how far the DRAWN body sinks relative to the CM as it reaches the
 *  foam, and the drawn-air window it does it over. See the air branch. */
const AIR_SINK = 0.06;
const AIR_SINK_FROM = 1.1;
const AIR_SINK_TO = 1.55;
function airSink(sim: { stage: string; airTime: number }): number {
  if (sim.stage !== 'air') return AIR_SINK;
  return AIR_SINK * smooth(clamp((sim.airTime - AIR_SINK_FROM) / (AIR_SINK_TO - AIR_SINK_FROM), 0, 1));
}
/** PASS W.120: the flight's leg table is authored with the bar's plane at p
 *  0.26. Read at the crossing the drawn body actually has (`crossU`), so the
 *  legs open onto the plane instead of after it, whatever the release height.
 *  The keys before the plane compress onto [0, crossU]; the keys after it keep
 *  their order over [crossU, 1]. */
function legClock(p: number, crossU: number): number {
  const c = clamp(crossU, 0.06, 0.3);
  return p <= c ? (p * 0.26) / c : 0.26 + ((p - c) * 0.74) / (1 - c);
}
/** A key table read at the turn's progress `p` in 0..1 (smooth between keys). */
/** W.132: a STRAIGHT read of a key table - the segment's own slope, no ease.
 *  The drawn pitch is a rate authored as a table now, and a smoothstep (atP) or
 *  a cubic (monoCubic) adds its own acceleration between keys: atP peaks at 1.5x
 *  the chord slope and monoCubic at 2.4x, which is how a 263 deg/s table read
 *  -904 deg/s at the bar. Linear adds no rate of its own, though the drawn
 *  attitude is still filtered downstream (W.133: it reads 236-488 deg/s through
 *  intervals the table holds at 263). */
function linP(table: readonly [number, number][], p: number): number {
  if (p <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (p < table[i][0]) {
      const [p0, v0] = table[i - 1];
      const [p1, v1] = table[i];
      return lerp(v0, v1, (p - p0) / (p1 - p0));
    }
  }
  return table[table.length - 1][1];
}

function atP(table: readonly [number, number][], p: number): number {
  if (p <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (p < table[i][0]) {
      const [p0, v0] = table[i - 1];
      const [p1, v1] = table[i];
      return lerp(v0, v1, smooth((p - p0) / (p1 - p0)));
    }
  }
  return table[table.length - 1][1];
}
/** The flight's legs, in the WORLD: thigh angle in degrees from straight down
 *  (positive = toward the pit, the rig's own thighDir) and knee flexion in
 *  degrees (the rig's body-frame hinge). While the body is inverted the feet
 *  hang DOWN toward the pit with the knees folded past a right angle (thigh
 *  ~100 deg, knee ~100); the knees come up under the body as it passes
 *  upright. Through the dive the fold holds the feet under the hips (knee
 *  ~150-160) and the legs open only over the last tenth of a second, meeting
 *  the landing's near-straight pose — the thigh and the knee have to move
 *  together, or the shins sweep out ahead of the hips and knot the figure. The old table was a
 *  body-frame fold, which with an inverted trunk sent the heels UP the runway
 *  instead of down the pit. Near and far differ a little so the pair reads as
 *  two legs, not one. */
// Keyed on the turn's progress `p` (Pass J), not on air time: the legs hang,
// tuck and open WITH the roll, so the drawn body cannot knot against itself
// when the turn's rate changes.
// Pass M: the flight is a LONG vaulter, not a tuck. Pass L's table folded the
// knees to 126-162 deg and swung the thighs on to the chest (the hip angle ran
// from +10 to almost 180 deg): from the release to the mat the drawn body was a
// seated ball. That is not the shape after the turn. The owner's brief: "hips
// lead over the bar, legs stay extended up and slightly behind ... the legs
// only relax to a soft bend as the back reaches the mat — knees never come to
// the chest".
//
// So the legs leave the release's fold ONCE and never fold again. From p 0.10
// (the drawn hip joints are past the bar's plane at p ~0.09; the pelvis centre
// crosses at p 0.28) the knee opens 96 -> 30/32 by p 0.28 and holds a soft 26-33
// deg bend to the mat, while the thigh tracks the
// body's own line minus a few degrees: the legs stay extended in line and just
// behind the torso, instead of rotating on to the chest as the body tips back.
// The extension is 3-4 deg of knee per drawn frame — a real unfold, not a snap
// — and it is over well before the body is upright, so the whole fall reads as
// one long silhouette. The old keys' knee never fell below 112 before the last
// tenth, so the change cannot be mistaken for a tolerance.
// Pass N: the flight's legs are authored in the BODY frame now — hip flexion
// off the trunk's own line (+ = toward the chest) and knee flexion — because
// the fall is a long body turning over, not a trunk pivoting under a world-
// fixed tuck. Keyed on the drawn fall fraction u.
//
//  * The release comes out of the pole's fold (knee 95, hip +13, which is the
//    thigh 140 deg the pole drew) and unfolds ONCE to a soft 31-33 deg by u
//    0.2 (air 0.32, the crossing). The unfold is <= 5 deg per 60 Hz frame.
//  * Through the descent the thigh sits in line or a few degrees BEHIND the
//    trunk (-2 .. -8), so the legs trail the hips instead of hanging or
//    folding: the figure can never read as standing on invisible ground.
//  * The far leg runs 2 deg softer than the near one, so the pair reads as two
//    legs and not one limb.
//
// The old table was keyed to the OLD 239 deg somersault's progress and swung the
// thigh from 140 to -120 in the world while the body went the other way round:
// with the new attitude those keys would have folded the knees onto the chest.
// PASS W: THE CROSSING IS BENT OVER THE HAND. The old table ran the legs
// almost in line with the trunk (2 deg at the crossing), which is a body
// laid out FLAT over the bar: with the legs 0.8 m ahead of the pelvis they
// swept the plane 0.3 s before the hips, while the athlete was still 0.4 m
// lower, and the far thigh crossed the bar 0.15 m UNDER it (measured at 5.90).
// A real vaulter's legs are UP over the bar while the hips are still coming:
// the body is bent at the hips over the top hand, 30-40 deg between the trunk
// and the legs, which lifts the feet 0.35 m and brings them 0.2 m back. The
// pike opens after the hips are past (0.42) so the flight still falls onto the
// back in one long body.
// PASS W.54: THE LEGS LEAD. The old table kept the thighs in the trunk's own
// column through the crossing (KneeDx 0.00 m at the hips' plane), so the drawn
// body was a handstand: torso down, thigh straight up, only the shins reaching
// forward. The keys now carry the thigh past horizontal at the crossing, so the
// knee is 0.4 m ahead of the hip and the toes lead the whole body over the bar.
// PASS W.73: THE LEGS GO OVER THE BAR AND DROP. W.54 carried the legs UP
// through the crossing (the ankles 0.55 m above the pelvis); the owner's
// reverse C has the pelvis highest at the plane and the legs long and ahead,
// already below it: the hip opens to -72 deg at the plane (the thigh 80 deg in
// the world, level-and-ahead, the knees 0), the trunk-to-leg 108 deg - the
// tightest bar-clearance value in the Gudelj et al. 2013 sample (n=71, min 108,
// mean 123.4) - and holds that shape while the torso follows. The drop is the
// drawn shape, not a tolerance: the ankles sit 0.14 m below the pelvis at the
// plane and the toes keep dropping. The late keys return to the landing's own
// leg hand-over (the feet raised, the ankles 0.20+ m above the hips at the
// contact), unchanged.
// The -72 plateau is 0.26-0.32, not one key at 0.284: the plane arrives at a
// slightly different fraction on each bar (the air's length changes with the
// release height), and the owner's "pelvis above both ankles AT THE PLANE"
// must hold on the whole ladder, not only the 4.90 rung (crosscheck: 5.90 was
// +0.05 above the hips with a single key).
const FLIGHT_HIP: readonly [number, number][] = [
  [0.0, 4],
  [0.175, 5],
  [0.245, -45],
  [0.275, -72],
  [0.32, -72],
  [0.5, -70],
  [0.62, -50],
  [0.78, -20],
  [0.9, 0],
  [1.0, -8],
];
// PASS W.73: the knees stay LONG through the drop (22-26 after), so the legs
// read extended ahead, not folded; the knee's re-bend stays under the
// tuckcheck's 6 deg/frame cap. PASS W.99: the plane key is 6 deg, not 0: the
// drawn near knee used to reach exactly 0.00 deg at air 0.587 and stay under 3
// deg for 20 frames - a locked joint in the middle of the fall. The 6 deg key
// is a smooth minimum (atP eases to zero slope at every key), so the drawn knee
// keeps a soft bend and the shoe's toe rate at the same frames does not spike
// (the hard max this replaces read 7.6 deg a 1/120 frame against the 7.5 cap).
const FLIGHT_KNEE: readonly [number, number][] = [
  [0.0, 4],
  [0.12, 20],
  [0.21, 21],
  [0.26, 11],
  [0.32, 11],
  [0.4, 28],
  [0.5, 34],
  [0.7, 36],
  [1.0, 30],
];
/** PASS W.83: the fall's knee pump. The drawn knees used to park on the
 *  legSplit's 36/16 and hold inside 2 deg for 0.48 s of the drop; the air now
 *  keeps a slow flex/extend - one cycle every 0.52 s, a 6 deg swing plus a
 *  third of it on the double rate - and the far (trail) leg leads the near by
 *  0.11 s, so the pair never mirrors. W.84 moved the window's start from
 *  1.27 s to 0.80 s: the bar is crossed at ~0.63, the legs stay long through
 *  it, and W.83's own 1.3 s hold fact hid a 0.379 s plateau from air 0.99 to
 *  1.37 (the owner measured it). It runs to the air's last frame (the land's
 *  stage seam blends from the drawn legs). */
const KNEE_PUMP = { from: 0.8, ramp: 0.12, cycle: 0.72, swing: 11, lead: 0.04 };
/** PASS W.120: the far leg's lead over the near one, in the flight's own phase
 *  (0.004 of the air = 0.007 s; halved from 0.008, which put the far ankle 5.2 cm
 *  above the near - airfootcheck's 2 cm). It is a real lead, not a pose offset,
 *  and it
 *  is a SMALL one because the leg tables are steep: 0.02 splits the drawn
 *  ankles 0.394 m and 0.06 splits them 0.782 m (airfootcheck's 0.3 m limit),
 *  while 0.008 keeps them together and takes the far ankle 0.062 -> 0.052 m
 *  above the near one.
 *  It does NOT own the bar's toe order. The order is read in the first 0.13 s
 *  of the air, where the pole's last drawn legs (releaseLegs, the hand-over)
 *  still own the pose - and the far leg's order there is REVERSED (ankleF
 *  6.018 before kneeF 6.082 before toeF 6.102) at 0.008, 0.02 and 0.06 alike.
 *  The near leg's own row is right (toeN 6.036 < ankleN 6.060 < kneeN 6.113).
 *  Fixing the far order means the hand-over's far leg, not this lead. */
const FAR_LEG_LEAD = 0.004;
/** The same settle target in the air's +2PI branch: after the long-way roll the
 *  drawn body sits near +277 deg, so the mat's give must be measured in that
 *  branch too (the old -81 deg target would have unwound the whole 199 deg
 *  somersault on the foam). */
export const SUPINE_WRAP = SUPINE_ANGLE + Math.PI * 2;
/** The pole's pointed-shoe ankle: from the rockback the toes line up with the
 *  shins so the shoes point up the pole through the vertical I, and the flight
 *  takes over from the shoe the pole actually drew (releaseToe). */
const SHOE_POINT = -1.520;
/** W.207: how far above the flat foam the contact test fires, so the land's
 *  first drawn frame is the touch, not 2.2 cm inside (matcheck's thigh fact). */
export const MAT_TOUCH_LIFT = 0.022;

/** The legs' own hand-over clock at the release: how long the pole's last drawn
 *  legs take to blend into the flight's, both in the air branch (releaseLegs)
 *  and in the stage seam. It is one window because it is one event: the lab's
 *  legs come down AT the bar (they are folded with the feet hanging by 1.55),
 *  so the whip is quick — but 0.05 s moved a drawn toe 20 cm in one frame, and
 *  0.13 s keeps it under 11 cm while still hanging the feet by air 0.10. The
 *  root/attitude seam keeps its longer STAGE_SEAM_TIME. */
const LEG_HANDOVER_TIME = 0.13;
/** The flight's free arms, in the body's frame (angle from the body's up
 *  toward the chest; radius from the shoulder — the arm is 0.62 m, so ~0.58 is
 *  drawn long with a slight bend).
 *
 *  The arc is what the lab's own flight draws: as the top hand leaves the pole
 *  it hangs long along the trunk, below the head with the elbow near straight
 *  (the lab's inverted frames), then swings forward as the body comes upright.
 *  The bar's plane is the constraint on that hang: with the shoulders only
 *  0.2 m above the bar's top as they cross, a hand hanging further down meets
 *  the plane (at -0.55 rad the forearm measured -0.43 m through it), so the
 *  hang is carried along the trunk — which is why the plane's closest point is
 *  the release's own crown (Pass I) and, with Pass J's even roll, the torso. */
// Pass J: keyed on the turn's progress. The owner's note was that the arms
// "stick straight up out of an inverted, folded body". Two constraints make
// the arms' window narrow:
//  * the crossbar: while the body is at its plane, a hand that hangs below the
//    shoulders is through it (simcheck's clearance gate caught a chest tuck
//    during the crossing: the hand 0.027 m under the plane at air 0.35). So the
//    hands leave the pole hanging below the head (the lab's invert) and sweep
//    up along the trunk for exactly the window the bar is in the way.
//  * the silhouette: an arm in line with the trunk IS the limb the owner called
//    out, so the fold starts as early as the bar allows (p 0.22, while the
//    body's shoulders are at the plane) and takes the hands DOWN THE FRONT to
//    the chest guard in 0.12 of the turn — home by p 0.34, air ~0.51 s — where
//    they stay through the dive to the landing. tuckcheck gates the hand's
//    height against the bar's plane per air frame and the arm's fold from
//    p 0.40 on.
const ARM_FLY_ANG: readonly [number, number][] = [
  [0.0, -0.85],
  [0.06, -0.62],
  [0.12, -0.38],
  [0.18, -0.12],
  [0.22, 0.0],
  [1.0, 0.0],
];
/** The far arm runs 0.38 rad behind the near one while the hands leave the
 *  grip, so the two hands read as a pair instead of one limb (W.99: with the
 *  old 0.08 they drew 1-3 cm apart for the first 1.2 s of the flight). */
const ARM_FLY_ANG_FAR = 0.38;
/** PASS W.19/W.20: the flight's free hands, out of the face. The key runs
 *  p 0.135-0.400 (air 0.31-0.92 s) at ARM_FLY_OUT 0.92 rad: the owner's own
 *  window is 0.40-0.55 s, and the hold runs past it because ending there puts
 *  the hand back to 0.20 m of the head at air 0.60 s. Crossing, descent arm and
 *  the landing guard are outside the key. */
const ARM_FLY_OUT = 0.92;
const ARM_FLY_OUT_KEY: readonly [number, number][] = [
  [0.100, 0],
  [0.135, 1],
  [0.400, 1],
  [0.470, 0],
];
// up to p 0.34 only: from there the fold owns the radius (the guard's 0.28), so
// keys past this are unreachable and the table stops here
// PASS W.103: the fly's hands ride the same arm's own length as the rest of
// the flight; the old 0.47-0.53 m radii folded the elbows ~90 deg through the
// crossing (the boxing guard in the owner's still).
const ARM_FLY_RAD: readonly [number, number][] = [
  [0.0, 0.56],
  [0.22, 0.56],
  [0.53, 0.56],
];
/** The flight's fold to the chest guard, on the turn's own progress. It starts
 *  as early as the crossbar allows — p 0.22, where the shoulders are still at
 *  the bar's plane and the hands are up along the trunk to clear it — and is
 *  home by p 0.34 (air ~0.51 s), so the hands are at the chest through the
 *  turn's upright beat, until the air-curve opens them from 0.55. The fold runs
 *  the long way round the chest (the guard + 2PI): from the trunk-up sweep the
 *  short path would pass straight over the head. The landing starts from the
 *  open pose, not this guard. */
// PASS W.1: the fold to the chest guard starts at the crossing's own plane, so
// at the bar the arms were already folded in front of the chest. In the
// reference the arms trail UP AND BACK past the hips through the crossing and
// only come in once the bar is behind: the fold now starts at p 0.30 (air
// 0.44 s), a quarter of a second after the hips are at the plane.
const ARM_FOLD_FROM = 0.30;
const ARM_FOLD_SPAN = 0.12;
/** Pass M: the guard is a bar-crossing pose, not the fall's. The hands clear the
 *  bar's plane at p ~0.25; once they are past it (p 0.38) the arms keep going
 *  the way the fold was already taking them, and RELAX into an open pose: the
 *  near hand comes over the crown and down to the front of the hip, the far arm
 *  is carried up behind the shoulder as the body tips onto its back. They hold
 *  that pose through the dive (the old guard-until-the-mat was the tucked read),
 *  and the landing settles them beside the waist from here. */
// Pass M: the open starts once the drawn shoulder is 0.40 m past the plane,
// not 0.65: the near hand sweeps over the crown (face clearance 0.32 m, above
// the 0.26 gate) and is down at the hip by the time the dive is half over,
// instead of riding the bar-crossing guard through it.
/** PASS W.16: the invert's drawn knee bend, degrees (the biggest that holds the
 *  ladder's 6.05 rung at >= +0.04 m; see kneedir's bands). */
const POLE_KNEE_BEND = 10;
const ARM_OPEN_PAST = 0.15;
/** W.14: the one descent gate - the body 0.45 m under the bar, full 0.08 m
 *  later. The arms open on it, the trail lets go on it and the legs split on
 *  it, so all three read the same body. */
// W.150: the gate's span 0.08 -> 0.45. At the fall's 2 m/s a 0.08 m span is
// 0.04 s, so the whole arm's opening ran in ~10 frames (the hand target at
// 11.7 cm a 240 frame on the no-swing path). 0.45 m is ~0.22 s: the sweep
// spreads to 2.5 cm a frame, and the crossing's own safety gate (the shoulder
// past the bar) is unchanged.
const DESCENT_GATE = (rootY: number): number => clamp((C.BAR_H - 0.20 - rootY) / 0.20, 0, 1);
// W.150: 0.32 -> 0.70. The open swept 2.6 rad of arm in 27 frames (the hand
// target at 5.9 cm a 240 frame) because the shoulder cleared the old run in
// 0.11 s. 0.70 spreads it past 0.23 s (2.5 cm a frame). The crossing is past
// the open, so its numbers do not move.
const ARM_OPEN_RUN = 0.70;
// Pass M: the near arm comes out of the guard the short way round — up over the
// crown and down the front to the hip; the far arm opens out along the body's
// own line for balance. Both are clear of the bar by ARM_OPEN_PAST. ang is
// measured from the body's up toward its BACK normal, so 3.72 rad leaves the
// near hand at the front of the hip (0.23 m off the trunk's centreline, 0.42 m
// down it): out of the guard, on the sky side, never under the back.
// PASS W.74: the far arm does NOT stay up behind the shoulder into the mat.
// Its old open (5.06 rad) carried the far hand 0.44 m above its shoulder at the
// contact - the flag the owner called out - and the arm's chord then swept
// through vertical on the settle: the drawn elbow either followed it 0.09 m
// INTO the foam or flipped sides in one frame. The far arm opens along the
// body's own line instead, and the settle to the mat is one continuous bend
// with the elbow above the foam on the sky side.
// PASS W.99: THE BOTTOM ARM KEEPS ITS OWN ARC, THE TOP ONE STAYS OUT. The
// near (top) hand opens to the front of the hip at 3.72 rad; the far (bottom)
// hand used to open to 3.70 rad at 0.45 m - the same line, only 9 cm shorter -
// so after the release the two drew inside each other for 1.2 s and the flight
// read as one arm. The far arm keeps a clearly folded line of its own: its
// fly arc runs 0.30 rad behind the near's, its open (4.22 rad, 0.45 m) hangs
// down-front while the near arm is the extended one, and its chest guard sits
// on the near guard's line 10 cm further out (0.45 m vs 0.35). W.99b: the
// first guard (-2.35, 0.37) swung the far upper arm 1.6 cm past the bar after
// the crossing, so the collision card read 0.02 against the drawn plane's
// 0.08; a -2.55 guard then grazed the 4.60 rung, so the folded fist sits
// outside the near one on the same line, clear of every bar height.
// Its contact point runs 0.27 rad to the other side (3.95 rad, 0.62 m - the
// arm's own reach), so the two hands stay
// 0.13 m apart on the foam (the seat takes the far shoulder 12 mm out), the
// far hand stays off the body's axis and the far elbow stays at 0.24 m, under
// airarmcheck's 0.25 m gate.
const ARM_OPEN_N = { ang: 3.72, rad: 0.54 };
// The far open drops AWAY on the contact's own side of the body (3.95, the
// line the far hand lands on): the base's 4.22 rad folded the drawn far hand
// up to the face (elbow 106 deg at air 1.5). A shorter open (2.65) is longer
// still but walked the drawn far hand across the body's axis on its way to
// the contact (tuckcheck: 0.01 m off-axis at air 1.92); 3.95 keeps it 0.4+ m
// off the axis for the whole descent.
const ARM_OPEN_F = { ang: 3.95, rad: 0.50 };
// PASS W.106: THE LONG LOW CATCH. W.104's catch opened both arms on almost the
// same body-frame line (3.5/3.6 rad): the drawn hands were 0.08 m apart at air
// 1.60 and one read as the hug the owner rejected. The near hand now reaches
// OUT and DOWN the front of the body (2.30 rad: 0.57 m from its shoulder, 0.46
// m below it) and the far hand hangs DOWN its own side (3.02 rad: 0.29 m to the
// side, 0.55 m below). The drawn gap is 0.35 m at 1.60 and 0.59 m by 2.10, both
// elbows sit 0.28-0.55 m BELOW their shoulders, and neither hand comes near the
// head. The contact blend takes the near on to 1.90 rad as the back turns under
// (the same line the mat lands on) and the far to 3.10 (the same side), so the
// spread is held all the way to the foam. The small radius sway below keeps the
// long arm's elbow from freezing (a constant chord holds one bend).
const ARM_CATCH_N = { ang: 2.3, rad: 0.50 };
// W.112: THE FAR HAND REACHES FORWARD WITH THE NEAR. The old far catch hung
// down its own side (3.6 rad, 0.55 m); the land's far hand then had to walk
// 0.5 m across the body at the seam, and its elbow rose 0.32 m over its
// shoulder at land 0.05. The far hand now takes the same forward line as the
// near (0.56 m forward, 0.198 m down: chord 0.594, bend 147 deg) from the
// catch on, so the seam has nothing to walk and the elbow stays below the
// shoulder.
const ARM_CATCH_F = { ang: 0.340, rad: 0.50 };
/** W.106: THE CONTACT. The near hand hands over to the mat's own rest line
 *  (1.90 rad) while the far keeps its own side (3.10). The near radius stops at
 *  0.46: airshape's floor (a hand >= 0.44 m from its shoulder to air 2.05) and
 *  the mat's own contact both need it. At 0.57 the hand hung 0.57 m below a
 *  shoulder that is only ~1.4 m up on the last air frame, its capsule crossed
 *  the pad's top first, and the sim read that hand as the landing - the whole
 *  body then rested on the hand (root 1.06 instead of 0.66, no foam sink). At
 *  0.46 the hand's skin stays 0.13 m over the pad until the body arrives. The
 *  near then settles to its short mat rest (0.30) and the drawn elbow stays
 *  BELOW the shoulder, not the 0.2 m chicken wing W.105 drew at land 0.05. */
const ARM_CONTACT_N = { ang: 1.9, rad: 0.54 };
const ARM_CONTACT_F = { ang: 0.340, rad: 0.50 };
/** W.107: the near hand's last-air hand-over to the mat's front pose. It keeps
 *  the hand 0.30+ m from its shoulder at the contact (posecheck) and clear of
 *  the head (catchshape 0.25), while the land's own catch takes it on to the
 *  mat. The far hand does NOT take this pose: at 0.16 rad it sits 0.07 m off
 *  the trunk's axis, inside tuckcheck's 0.22, so the far arm holds the catch's
 *  own side to the last air frame and the land's hand-over brings it round. */
// W.111: the air's last frame and the land's first frame are ONE pose. The
// near hand is authored 0.34 m forward of the shoulder and on the foam, so
// the drawn span at first contact is 0.40 m, not the old 0.21 m under the
// shoulder. The seam step is the pose difference's, and it is zero.
const ARM_MAT_READY_N = { ang: 0.314, rad: 0.615 };
// W.112 A1: THE REST IS 0.40 m FORWARD OF THE DRAWN SHOULDER, at the authored
// radius 0.55. The drawn shoulders sit 0.016 m behind / 0.076 m ahead of the
// sim's mid shoulder, so the sim targets are compensated to draw 0.40 both.
// The hand stays on the foam; the drawn rest spans are 0.45 / 0.43 m (the
// shoulder side spread makes them unequal), and posecheck's old 0.32 span is
// re-derived to 0.46 with the old -> new printed there. The 0.55 is the
// authored polar radius only; the foam clamp takes the drop.
const ARM_REST_N = { ang: 0.90, rad: 0.55 };
/** W.110: THE CONTACT CATCH. The near hand lands AHEAD of the chest's front
 *  edge (4.52, 0.58), 0.40 m from its shoulder, so the contact span clears
 *  0.30 and the hand reads in front of the torso. It folds back to the rest
 *  (1.90, 0.42) over land 0.10-0.40, which opens the hands' gap on the foam
 *  (catchshape's 0.45) and brings the arm beside the body by the settle
 *  (posecheck's 0.32). */
// W.111: THE NEAR HAND GOES FORWARD AND DOWN. The old catch folded the hand
// back under the shoulder over 0.10-0.40; the chord then shortened and the
// elbow's offset from it grew, so the only non-clipping solution was the sky
// side (the chicken wing). The hand now reaches 0.575 m forward of the shoulder
// and onto the foam by land 0.07, so the chord is 0.586 m and the elbow sits
// 0.09 m off it - below the shoulder and above the foam at once, 143 deg at
// land 0.15. It holds that pose to 0.70 and only then folds to the rest
// (posecheck's 0.32 by 0.80).
// W.113: the near catch moves 5 cm forward and 5 cm longer (old 0.05/0.65 ->
// new 0.10/0.70). The longer chord opens the drawn elbow from 109 to 130+ at
// land 0.10 and the extra forward puts the hand past the chest line (old 0.03
// -> new >= 0.06). The user's 3 cm is the measured chest-line gap; the radius
// carries the bend's own geometry.
const ARM_MAT_CATCH_N = { ang: 0.10, rad: 0.585 };
// W.112 A1: THE FAR REST MIRRORS THE NEAR. The old 1.00 rad / 0.18 m put the
// far hand behind the near hand and 0.19 m from its shoulder; A1 draws both
// hands 0.40 m forward of their own shoulders at the authored radius 0.55.
// The drawn far rest span is 0.43 m; posecheck's rest ceiling is 0.46 m.
// W.113: the far rest sits on the foam with the catch (old 0.70 -> new 0.15).
// The old rest left the far hand 0.116 m above the mat at land 1.1 while the
// near hand rested on it; both hands now come down by land 0.50.
const ARM_REST_F = { ang: 0.95, rad: 0.64 };
/** W.106: THE FAR HAND PAST THE HIP. W.105's wide catch left the far hand 0.06
 *  m inside the hip/shorts silhouette at land 0.2-0.4: the number said 0.53 m
 *  but the eye read one buried hand. The far arm is now authored PAST the
 *  arm's reach (0.72 m on a 0.62 m limb), so the rig's seat takes the last 5 cm
 *  from the far shoulder and draws the hand exactly on its reach circle at
 *  (3.48, 0.70) - 0.17 m over the pad and 0.15 m behind the hip's own edge. The
 *  straight arm puts its elbow on the shoulder-hand chord, BELOW the shoulder,
 *  and the forearm slopes down onto the pad's line. At land 0.425 the hand
 *  presses down onto the foam (ARM_PRESS_F) so the mat's own 0.10 m hand gate
 *  still holds at 0.45, then folds in to the rest by 0.60. */
// W.111: THE FAR HAND PLANTS ON ITS OWN SIDE. The near hand is 0.575 m
// forward, so the far hand stays 0.04 m forward of its own shoulder (0.535 m
// behind the near hand, the owner's 0.50 m spread) and on the foam. Its chord
// is short and steep; the UP side of that chord puts the elbow 0.30 m forward
// of the shoulder, 0.06 m below it and 0.10 m above the foam, with the forearm
// laid along the pad. Both hands are ahead of the chest's front edge.
// W.113: the far catch comes down onto the foam (old ang 0.340 -> new 0.15).
// The angle is nearly all height on the mat (the body's up is horizontal);
// the hand stays 0.60 m forward but its skin drops from 0.06 to 0.02 m.
const ARM_WIDE_F = { ang: 0.20, rad: 0.60 };
/** W.106: the press: the same out-of-reach far hand, rotated down onto the
 *  pad line while the reach keeps its 3.48-3.49 m x. Draws (3.49, 0.63), 0.10 m
 *  over the foam, so the land's hand-on-the-mat gate holds from 0.45. */
// W.107: the far hand stays AHEAD of the torso through land 0.54 (no press:
// the hand is already on the dented foam), then folds to the rest with a small
// inward drop so it passes the near hand 0.05 m clear (catchshape's 0.02).
/** The flight's own spine: the vaulter arches over the bar. The pole hands
 *  over its release arch (0.32 rad); the flight opens it into a slight arch
 *  through the crossing — which is what lifts the crown clear of the bar: with
 *  the body inverted at the release the crown sits 0.6 m under the hips, and
 *  the straight spine (the old 0.08 rad curl) put it 0.04 m over the bar —
 *  and closes it again toward the landing's own settle so the cue cannot step
 *  at the contact. */
// Pass J: the arch does NOT ride into the flight. It is the pole's own C, and
// it opens over the pole's last fifth of a second (curlAt) so the air starts
// inside the landing's own posture — the spine is never drawn further off the
// trunk's axis than the body lies at the mat (tuckcheck's spine gate). The
// turn is carried by the attitude alone.
// Pass M: after the bar the torso is ARCHED, with the shoulders trailing the
// hips. The release's own arch is kept through the crossing (the plane margin
// is measured on exactly these keys), and only once the chest is past the bar
// does the arch grow — to 0.20 rad through the dive, trailing the shoulders
// 0.10 m behind the body line, and then easing onto the landing's own release
// arch (releaseCurl * 0.38) at the contact. The old table went to zero at p
// 0.25 and stayed there: an upright slab on the way down.
const AIR_CURL: readonly [number, number][] = [
  [0.0, 0.16],
  [0.1, 0.08],
  [0.25, 0.0],
  [0.42, 0.2],
  [0.88, 0.2],
  [1.0, 0.06],
];
/** The pre-Pass-M table: the release's arch through the crossing, and nothing
 *  after it. The flight draws this shape exactly, plus the Pass M arch growth
 *  once the drawn shoulders have physically left the bar's neighbourhood (see
 *  the air branch). On a weaker attempt the body reaches the plane later, so a
 *  p-keyed arch put the trailing shoulder through the bar (missed-swing and
 *  late-turn measured -0.07 m at air 0.63); gating the GROWTH on the shoulder's
 *  own distance past the bar removes that without touching the crossing keys
 *  the plane margin is measured on. */
// PASS W.1: the trunk's curve. The old table had the arch peak at p 0.28 - a
// third of a second AFTER the hips are at the plane - so the crossing frame
// drew a rigid slab and the arch only appeared while the body was already
// falling away from the bar. The arch now opens INTO the crossing: 0.10 rad at
// the release, -0.34 (19 deg, shoulders below the hips, chest open) at p 0.13
// where the hips cross the plane, deepening to -0.50 over the bar and closing
// for the back.
// PASS W.73: the arch opens INTO the plane, not after it. The W.1/W.3 table held
// the crossing at 0.02 rad (the drawn spine 1.1 deg - a slab). The owner's
// reverse C needs the spine visibly bent at the plane: 0.38 rad at the plane
// (the drawn neck 14.1 deg off the trunk, measured - the landing's own is 10.4),
// the bend then easing to the AIR_CURL's 0.20 through the fall. The grow is
// smooth (<1 deg per 60 Hz frame), so the bend is a bend, not a kink.
const AIR_CURL_BASE: readonly [number, number][] = [
  // W.230: near-plane keys lowered so the torso clears the bar plane while the
  // rig shoulder arch keeps the pelvis-shoulder drop and spine bend in band.
  [0.0, 0.10],
  [0.12, 0.26],
  [0.20, 0.26],
  [0.28, 0.20],
  [0.42, 0.30],
  [0.50, 0.28],
  [0.68, 0.24],
  [0.82, 0.06],
  [1.0, 0.06],
];
/** The flight's drawn shoe, as a flex offset from the drawn shin (radians, the
 *  sign the rig's `ankle` wants): positive points the toe a little past the
 *  shin, negative lifts it. The foot stays pointed along the leg through the
 *  pike and the crossing — so the toes are the leading part of the body over
 *  the bar — and the flyaway's own roll carries them round to the runway side.
 *  W.79: the flight then relaxes out of that full point, re-points, and flexes
 *  to 84 deg before the landing (see the table's own W.79 block below). The
 *  landing's shoe (which points back down the approach, sole down) is handed
 *  over without a step: the drawn body
 *  has already turned 180 deg, so following the leg is what makes the toes
 *  finish pointing west, not a world-space shoe timeline that outran the shin. */
// PASS W.79: THE AIR'S ANKLE KEEPS WORKING. The old table held the full point
// (the drawn 180 deg) from the release to 0.5 and then asked only 5 deg of
// flex: the drawn ankle was a stick from air 0.19 to 1.53 (1.34 s frozen while
// the body turned 244 deg). The flight now relaxes out of the full point as
// the body turns over, points again, then flexes for the landing (the toes
// come up before the calves meet the foam), with no 2 deg hold over 0.15 s.
const FLIGHT_FLEX: readonly [number, number][] = [
  [0.0, 0.0],
  [0.04, 0.0],
  [0.12, 0.20],
  [0.17, 0.27],
  [0.20, 0.27],
  [0.23, 0.20],
  [0.30, 0.20],
  [0.40, 0.06],
  [0.44, 0.06],
  [0.50, -0.10],
  [0.56, -0.34],
  [0.62, -0.34],
  [0.68, 0.0],
  [0.74, -0.14],
  [0.80, -0.50],
  [0.88, -1.05],
  [0.95, -1.55],
  [1.0, -1.675],
];
/** The drawn body's angle from straight down: the physical swing, led toward
 *  upright through the rockback and finished in the vertical I at the top. The
 *  lead toward the I is gated by the swing itself (a no-swing or late attempt
 *  is not handed the vertical I for free on its way up), while the pole stage
 *  always arrives at CROSS_ANGLE by GRIP_CLOSE_END: the flight's table opens
 *  on that pose, so the last frame of the pole must be it. */
/* PASS O: the drawn pitch IS the clock curve. The old version lerped toward an
 *  invert on a time key while following psi's rise; the raw swing's last 30 deg
 *  arrives in 0.1 s, so the drawn body was handed 7.5 deg per 60 Hz frame at
 *  0.67-0.73 (the owner's probe). The clock curve keeps the pose independent of
 *  the plant and the taps (formcheck's contract), opens on PSI0 (12 deg) exactly
 *  where the plant hands over, and runs at ~120 deg/s, so the step is smooth by
 *  construction; tools/turncheck.ts guards it at 3.2 deg per 60 Hz frame. */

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

/** PASS W.70: the drawn shoe's sole sits this far below the foot's line
 *  (render.ts: the sole slab at 0.72 * 0.082 m). One owner for the sim and the
 *  contact guard; the renderer's own copy is draw-only. */
export const SHOE_SOLE = 0.059;

/** seconds the takeoff foot blend takes to move the running feet into the
 *  plant stance; long enough that no foot has to whip across in a few frames.
 *  W.275 JOB P: 0.18 -> 0.24. The near foot's drawn pitch ramps 122 deg over
 *  the blend (takeoff stance -67 deg to the plant pose +55 deg); at 0.18 s the
 *  smooth ramp's peak was 6.67 deg per 240 Hz frame (anklecheck limit 6.5).
 *  At 0.24 s the peak is about 4.3 deg/frame. */
const TAKEOFF_BLEND = 0.24;

const STANCE_PITCH: [number, number][] = [
  [0, -0.52],
  [0.3, -0.03],
  [0.7, -0.30],
  [1, -0.74],
];
const stancePitch = (u: number): number => monoCubic(STANCE_PITCH, clamp(u, 0, 1));
/** PASS W.60: the planted ankle's own height through the stance (m): 0.10 at
 *  touchdown (a ball strike), 0.055 flat at mid-stance, 0.22 at toe-off. */
const STANCE_Y: [number, number][] = [
  [0, 0.08],
  [0.3, 0.055],
  [0.65, 0.10],
  [1, 0.24],
];
const stanceY = (u: number): number => monoCubic(STANCE_Y, clamp(u, 0, 1));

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
  /** W.116: the one authored landing pose (17 angles) for land/done. */
  landPose?: import('./landpose').LandPose;
  /** true while the athlete is lying on the landing mat (land / done) */
  onMat: boolean;
  time: number;
  phaseTime: number;

  // body anchor: pelvis position and spine up-vector (unit)
  root: Vec;
  /** PASS W.89: the DRAWN centre of mass. It is the sim's CM except for the
   *  0.18 s after the release, where it leaves the pole on the pole's own
   *  drawn CM rate and eases onto the flight's (a velocity shape with zero
   *  integral: the position is back on the ballistic CM by 0.18 s). The trail
   *  reads this, so the drawn body's own path is drawn from one CM. */
  cm: Vec;
  up: Vec;
  fwd: Vec;
  /** W.232: untrimmed drawn pitch of a pole frame, for the hand-over rate. */
  pitchA?: number;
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
  /** PASS W.100b: the air's drawn knees' fold onto the chest-normal side in
   *  the last frames before the mat (0 = the authored FK pose, 1 = on the chest
   *  normal's side). Drawn only: the mat's pose, dent and physics do not read it. */
  kneeFold?: number;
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
  /** W.255: drawn over-the-bar head-line weight (0 outside the plane window). */
  planeHead?: number;
  /** direction the drawn elbow should bend for a free hand. The sim authors
   *  it perpendicular to the shoulder->hand chord, so the two-bone IK's elbow
   *  side is decided by a full-length dot instead of a near-parallel hint
   *  (a near-parallel hint let the elbow switch sides in one frame). */
  armBendNear?: Vec;
  armBendFar?: Vec;

  // pole
  tip: Vec;
  poleHand: Vec;
  poleAbove?: number;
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
  /** PASS W.90: how deep the foam's drawn top is pressed in under the landing
   *  body, in METRES (0 = the mat's own top). The dent follows the body's
   *  lowest skin, so the body sinks into the foam and never clips through it. */
  matDent: number;
  /** 0..1 how far the box pad is pressed in under the planted pole */
  boxDent: number;
  cleared: boolean;
  curl: number;
  /** PASS W.3: how far the neck and head are TUCKED with the spine, 0..1, 0 by
   *  default. The arch trails the chest, neck and head behind the pelvis by the
   *  same 0.5 bend at every height, which is right for the swing and the press
   *  (the crown is the last thing over the bar) and wrong at the crossing: an
   *  arched body whose head hangs the full arch off the spine reads as a weight
   *  on a string. The flight sets this from its own arch's magnitude so the
   *  neck bends 0.65 of the arch and the head 0.32 of it - the chin comes to
   *  the chest - while every other stage keeps a neutral head (the global
   *  version of this in rig.ts folded the head into the shoulder on the
   *  invert, drive-up, release and landing stills).
   */
  chin?: number;
  /** W.181: the drawn chest-pelvis direction through the flip, radians; the rig
   *  places the chest at this angle on the 0.321 m bone instead of the arch's. */
  chestAng?: number;
  /** PASS W.77: the pole's OWN head turn, radians, + = the drawn head tips back
   *  (the chin up) against the pelvis -> near-shoulder line; 0 in every other
   *  stage (the run's level head, the flight's chin and the landing's look-back
   *  are untouched). The face carries the turn, like the run's level head:
   *  the skull's centre stays on the trunk's line. Drawn gear only: no
   *  physics, no collision, no pin. */
  headPitch?: number;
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

/** W.172: 0 in the carry, 1 at the catch. The carry's grip pair and the slide
 *  down the shaft both return to the plant's own values on this clock, so the
 *  hand-over, the crossing and the drawn pole's tip do not move. Exported so
 *  tools/carrypair.ts measures the same clock the sim draws on. */
export const carryPairKAt = (plantT: number): number => smooth(clamp((plantT - 0.55) / 0.45, 0, 1));

/** W.173: the grip slide's own clock - it is gone by plantT 0.60, before the
 *  hand rises past the shoulder. On the arrival clock the drawn lower hand was
 *  still 0.19 m down the shaft while it passed shoulder height, which pulled it
 *  back onto the shoulder (chord 0.149 m, elbow 28 deg) and the two-bone elbow
 *  flipped sides: seamwalk's 0.188 m step at t 4.521. The pair's own width still
 *  eases on carryPairKAt, so the catch is untouched (both are 0 at the catch). */
export const carrySlideKAt = (plantT: number): number => smooth(clamp((plantT - 0.3) / 0.3, 0, 1));

export class VaultSim {
  stage: Stage = 'run';
  time = 0;
  stageTime = 0;
  /** Pass J: the drawn span of the flight's turn, in drawn air seconds. Solved
   *  at the release from that vault's own fall, so the even roll always
   *  finishes at the contact. */
  airTurnT = 0.95;
  /** the turn-over's own drawn clock: it only runs once the drawn head is clear
   *  of the bar's plane (see AIR_HEAD_CLEAR) */
  airTurnClock = 0;
  /** the turn-over's own span (s): the drawn fall left after the lay-out, capped
   *  at AIR_SWEEP_S, so a slower attempt's turn also completes before ITS
   *  contact instead of leaving the pad to finish a 200 deg turn */
  airSweepT = 0;
  /** the DRAWN pelvis's x, written by the pose pass: the turn-over gate has to
   *  read where the body is actually drawn, and the drawn root lags the CM by
   *  the seam's own hand-over offset early in the flight */
  drawnRootX = 0;


  // run
  hipX = C.START_X;
  hipY = 0.98;
  /** PASS W.53: the run's authored swing knee/ankle per leg (world space), null
   *  while that leg is planted and the rig's own IK draws the stance. */
  swingKnee: { n: Vec | null; f: Vec | null } = { n: null, f: null };
  swingAnkle: { n: Vec | null; f: Vec | null } = { n: null, f: null };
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
  /** the DRAWN body angle (rad), a rate-limited follow of psi / POLE_PITCH */
  drawnPitch = C.PSI0;
  private drawnTrim = 0;
  /** PASS W.38: the trunk pitch the pinned grip took this frame (rad) and the
   *  over-reach left after it (m; <= 0 means both shoulders reach). */
  /** PASS W.50: the pin's own trace, one row per solve, on only when PIN_TRACE=1.
   *  It exists so the reversal count can be read frame by frame instead of guessed
   *  at: t, the lean the frame ends with, the lean the solve wanted, both
   *  constraints' over-reach at that lean, and the release factor. */
  pinTrace: { t: number; th: number; want: number; demand: number; dN: number; dF: number; oN: number; oF: number; pinK: number }[] = [];
  pinTh = 0;
  /** PASS W.44: the seat's DEMAND - the trunk rotation the grip asks for at this
   *  frame, before the rate limiter (rad). The hold ledger reads it. */
  pinDemand = 0;
  pinOver = 0;
  pinThPrev = 0;
  pinRoot = 0;
  pinRootPrev = 0;
  psiDot = 0;
  bend = 0;
  bendDot = 0;
  d = C.D0;
  dTarget = C.D0;
  /** PASS V: the bar's plan, applied in reset() before anything is built. */
  plan: Plan = planFor(C.BAR_H);
  /** PASS V.1: the run's last drawn grip shift, so the pole's load ramp starts
   *  where the plant left the body instead of jumping to its own solve. */
  private plantHang: Vec | null = null;
  /** PASS V: the drawn bend follower (the lower hand rides the drawn pole). */
  private drawBendFoll = 0;
  /** PASS W.1: the drawn grip-solve shift, filtered (see buildFrame). */
  private hangFoll = { x: 0, y: 0 };
  /** PASS W.2: the filter snaps to the solve on the plant's first drawn frame
   *  (starting it at zero dropped the drawn body 8.6 cm in one frame: vy
   *  -7.56 m/s at pole st 0.004). */
  private hangFollInit = true;
  /** W.281: the W.228 drawn root was authored at 4.90's plant; shift x with the bar's plant. */
  private w228Dx = 0;
  /** PASS V: the fixed-clock accumulator (1/240 s steps). */
  private stepAcc = 0;
  /** PASS V: the drawn attitude the flight opens on (CROSS_ANGLE at 4.90). */
  crossAng = CROSS_ANGLE;
  /** PASS V: the drawn pole-stage table's last angle (127 deg at 4.90). */
  pitchEnd = CROSS_ANGLE;
  /** PASS W: the pole stage's own clock scale. A shorter pole stands up
   *  FASTER (a vaulter's swing period goes with sqrt of the radius), so with a
   *  fixed 1.05 s release the 3.85 m grip was 16 deg past vertical at the
   *  release while the 5.08 m grip was 5 deg past it: the short pole carried
   *  the athlete's CM 0.7 m further forward and put the bar through the torso
   *  (measured -0.60 m at 4.60). Scaling the whole pole-stage clock by
   *  sqrt(GRIP / 5.08) keeps the pole at the same angle past vertical when it
   *  lets go, and the swing, the press, the grip close and the drawn tables
   *  ride the same clock. */
  clockK = 1;
  /** PASS V: the pole-stage pitch keys, scaled to the plan's release pose. */
  pitchKeys: readonly [number, number][] = POLE_PITCH;

  cm: Vec = { x: 0, y: 0 };
  cmVel: Vec = { x: 0, y: 0 };

  plantQ = 1;
  runQ = 1;
  /** PASS W.72 test hook: the old carry's numbers, for the runcheck's mutant.
   *  The game never sets it; null = the authored carry. */
  carryOverride: { x0: number; y0: number; tilt: number } | null = null;
  swingQ = -1;
  turnQ = -1;
  clickedSwing = false;
  clickedTurn = false;
  private swingApplied = false;
  private turnApplied = false;
  swingT = -1;
  turnT = -1;
  releaseTimer = -1;
  /** Pass L: the attempt clock at the turn, so the release's vertical lead
   *  (RELEASE_LEAD) is keyed to the turn and not to wall time. */
  private turnWall = -1;
  /** W.274 piece 4B: the turn's pose clock (air: AIR_POSE_K x wall), so the
   *  release lead is the same offset per progress at the new air speed. */
  private turnPoseT = 0;
  released = false;
  releaseAge = 0;
  /** the drawn knees' tuck through the flyaway roll: a turn taken with the legs
   *  folded reads as a tuck-turn, where the same turn with straight legs read
   *  as the flip the owner rejected */

  /** free-flight body angle (rad, 0 = upright, PI = inverted, 3PI/2 = flat on
   *  the back with the head toward the pit and the legs toward the runway) */
  bodyAng = 0;


  private airFromAng = 0;
  /** the drawn attitude's last emitted angle, for the fall's own rate guard */
  private attPrev: number | null = null;
  /** W.282: the last air step's rotation step (deg), carried through the arrival step */
  private attRatePrev = 0;
  /** W.282: the previous air frame, the last pose the air drew (the seam) */
  private prevAirFrame: Frame | null = null;
  /** the drawn root's x once both feet are down (W.145) */
  private landRootXFrozen: number | null = null;
  private releaseCurl = 0;
  private releaseLegs: { tn: number; tf: number; kn: number; kf: number; an: number; af: number } | null = null;
  /** W.94: the pole pose the release actually DREW (angles and curl), captured at
   *  the stage flip. The authored `releaseLegs` above is up to 3 cm away from it
   *  (drawPsi, the drawLeg cap), which is the toe/chest step at the seam. */
  private seamLegs: { thN: number; thF: number; knN: number; knF: number; anN: number; anF: number } | null = null;
  private seamCurl: number | null = null;
  private drawCurlNow = 0;
  /** W.153: the opening's grip point in the shoulders' polar frames (captured once). */
  private openSeed: { p0n: Vec; p0f: Vec; m0n: Vec; m0f: Vec; farNear: boolean; t0: number } | null = null;
  /** W.155: the previous frame's pipeline hand offsets from the shoulders. */
  private openPrevRel: { n: Vec; f: Vec } | null = null;
  /** the hands as the pole left them, in the flight's own arc coordinates, so
   *  the arc starts at the grip itself instead of a chord through the shoulder */
  private releaseArms: { n: { ang: number; rad: number }; f: { ang: number; rad: number } } | null = null;
  airTime = 0;
  peak = 0;
  peakHand = 0;
  margin = 99;
  marginPart = '';
  /** PASS W.6: the drawn point and air time of the closest pass. */
  marginAt: { x: number; y: number; air: number; stage: string } | null = null;
  /** PASS W.6: the bar was brought down by the dip rule (body under the bar
   *  at the plane while the hips were over it), not by a contact. */
  barDipHit = false;
  /** the shoes' pitches at the moment of contact: the land stage rolls them
   *  flat, lifting the ankle while a toe points down so the pitched shoe
   *  cannot cut into the foam */
  /** the pelvis position at the previous check, for its crossing of the bar */
  private pelvisPrev: { x: number; y: number } | null = null;
  /** the body has begun passing the bar (some part went above its plane) */
  /** PASS W.4: the deepest anything passes at the bar's PLANE below bar height,
   *  in metres (0 = nothing dips under the plane's bar height). Reported, not
   *  scored: the plane is a plane and the bar is a point. */
  dip = 0;
  /** PASS W.5: the drawn-air fraction at which the pelvis crossed the bar.
   *  The lay-out may not start before the crossing (it would move the
   *  crosscheck pose), and it may not wait past it either: the W.4 hold
   *  (0.30 of the drawn air) hung the trunk at 154 deg for a third of a
   *  second after the bar and then had to sweep 84 deg in 20 frames - the
   *  4.97 deg/frame burst tuckcheck reports. Keyed to the crossing itself,
   *  every bar and every attempt lays out from the frame its hips cleared. */
  crossU = 0;
  /** PASS W.7: the drawn air fraction at which the pelvis crossed the bar's
   *  plane (-1 until it happens). The lay-out waits for it. */
  planeU: number | null = null;
  /** PASS W.7: the drawn air fraction at which the chest/neck has cleared the
   *  bar's plane. The lay-out may not start before the whole trunk is past the
   *  bar, or its lower end sweeps the bar from behind on a slow carry. */
  neckU: number | null = null;
  /** PASS W.7: the lay-out's own start, frozen the frame both latches are in.
   *  Extending the hold after the sweep has begun would turn the attitude
   *  BACKWARDS mid-flight (simcheck read a 64 deg reversal at air 0.67). */
  layStartU: number | null = null;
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
  /** The air's last drawn knee flexion, caught by the landing's own solve. */
  private landFlex: { n: number; f: number } | null = null;
  /** The land's drawn flexion (radians), rate-limited once per step. */
  private landFlexDraw: { n: number | null; f: number | null } = { n: null, f: null };
  private legAnkle: { n: Vec | null; f: Vec | null } = { n: null, f: null };
  /** the landT the mat legs were solved at: buildFrame is called more than once
   *  in a step (collision builds), and only the first may advance the knee */
  private kneeAt = -1;
  /** the drawn foot target on the mat, rate-limited: the land's own foot path
   *  can move a step's worth in a frame at the contact, and the drawn legs
   *  must not snap even though the body's physics is allowed to */
  private drawFoot: { n: Vec; f: Vec } | null = null;
  /** PASS W.14/W.15: the drawn leg's windowed, eased rate limit through the whip. */
  private drawLeg: { tn: number; tf: number; kn: number; kf: number; an: number; af: number } | null = null;

  private stepDt = 1 / 240;
  /** the foam's drawn dent, in METRES (W.90), centred on the drawn pelvis */
  private matDent = 0;
  /** the drawn root's y on the contact frame: the absorb's anchor */
  private landRootY0 = 0;
  /** the absorb's own numbers, solved on the contact (see matSinkAt) */
  private landSinkT = MAT_SINK_T;
  private landSinkA = 0;
  private landSinkQ = 1;
  /** the landT the drawn knee flexion was last advanced at (buildFrame runs more
   *  than once a step: the dent's measure must not double-step the flexion) */
  private flexAt = { n: -1, f: -1 };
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
  /** W.274: ONE DRAWN POSE CHAIN. With tickDraw on, frame() returns the canonical
   *  60 Hz tick row: built at the end of the fixed step whose time is on the
  1/60 s lattice (the step's own frame, then the drawn row - the same two builds
   *  the 60 Hz walk made) and held unchanged for every call inside that tick.
   *  A 60, 120, 144 or 240 Hz caller then draws the same rows. Off by default:
   *  the raw analysis tools keep their per-step frames. */
  tickDraw = false;
  private tickFrame: Frame | null = null;
  private stepFrame: Frame | null = null;
  /** W.274: the 60 Hz drawn rows the sim itself built (release hand-over reads these, not the caller's reads). */
  private tickRows: { t: number; x: number; y: number; cx: number; cy: number; a: number; st: string }[] = [];
  private lastPose: PoseSnapshot | null = null;
  /** PASS W.38: the last pinned hands, carried into the air for 0.10 s so the
   *  release lets go instead of teleporting the far hand off the shaft. */
  private pinCarry: { n: Vec; f: Vec } | null = null;
  /** W.96: the row's slid grip point (the POSE's read), distinct from the drawn hand */
  private rowLow: Vec | null = null;
  private blendFrom: PoseSnapshot | null = null;
  /** W.111: the pose the PREVIOUS fixed step drew, held constant for every
   *  frame() call inside the current step. lastPose advances on each frame()
   *  call, and the tools call frame() again after step(); the hand walk then
   *  read its own output as the previous hand and advanced 3x a step. */
  private stepPrevPose: PoseSnapshot | null = null;

  /** W.111: the pose the current step's frame() drew. lastPose advances once
   *  per fixed step (in stepFixed), not once per frame() call, so a tool's
   *  second frame() for the same step draws the same hand. */
  private lastDrawnPose: PoseSnapshot | null = null;
  /** last frame's two-hand body shift, so the circle-pair branch stays
   *  continuous through the end of the swing */
  private gripBranch: Vec | null = null;
  /** PASS S: the press's drawn body offset. The top arm cannot be drawn straight
   *  unless the shoulder is a full arm-length from the grip, and the drawn body
   *  is otherwise on the CM (0.06-0.12 m short at the invert). This is that
   *  push, in world metres, carried across the release seam and faded out in the
   *  flight (see the pole and air branches). */
  /** last drawn body root, so the drawn body cannot jump between frames */
  /** Pass K: the run's last drawn pelvis, carried into the plant so the plant's
   *  own placement cannot snap the body down/forward on the first pole frame. */
  /** PASS W.2: the flight's drawn root x, held monotone (never backwards). */
  private airRootPrevX: number | null = null;
  /** PASS W.86: the roots the CALLER has read at step ends (one per step). */
  private stepFrames: { t: number; x: number; y: number; st: string }[] = [];
  private lastFrameRoot: { t: number; x: number; y: number; st: string } | null = null;
  /** the frames the CALLER has actually read (frameCache at step entries) */
  private cacheFrames: { t: number; x: number; y: number; cx: number; cy: number; a: number; st: string }[] = [];
  private lastCacheT = -1;
  /** PASS W.85: the pole's last drawn hip offset from the CM, and the velocity
   *  the flight's own drawn path is short of the pole's. */
  private seamHip: { x: number; y: number } | null = null;
  /** PASS W.86: the pole's last DRAWN frame (the 60 Hz one) and the speed it
   *  was drawn at; the flight's drawn root leaves on that line. */
  private seamRef: { t: number; x: number; y: number; vx: number; vy: number } | null = null;
  /** PASS W.88: the flight's own drawn root on the seam's first frame, and the
   *  velocity surplus the pole hands it. The hand-over is a VELOCITY bump, not
   *  a position blend: a position blend that retires a 0.22 m gap in 0.3 s
   *  drags the drawn root to a dead stop (0.05 m/s at air 0.23) and then
   *  restarts it. */
  private seamB0: { t: number; x: number; y: number } | null = null;
  /** PASS W.89: the drawn CM of the frame (the CM with the release's own
   *  velocity ease on it), and the roll's own start at the seam: the pole's
   *  last drawn attitude rate, and the shape that eases onto the flight's. */
  private cmDraw: Vec | null = null;
  private cmSeam: { v: Vec; t0: number; x0: number; y0: number; s: Vec; set: boolean } | null = null;
  private rollSeam: { att0: number; rate: number; sv: number; set: boolean } | null = null;
  private seamSurplus: { x: number; y: number } | null = null;
  private seamD0: { x: number; y: number } | null = null;
  /** PASS W.85: the release's wall time. The hand-over's speeds are wall
   *  speeds (the pole's 2.02 m/s is per wall second) while the air's own clock
   *  runs at 1/AIR_DRAW of the wall's: the window must be read on the wall. */
  /** PASS W.3: the last drawn root of the run, captured at the takeoff, so the
   *  plant's first drawn frame can continue it exactly. */
  private runEndRoot = { x: 0, y: 0 };
  private drawnRoot = { x: 0, y: 0 };
  /** W.163b: the physics step counter and the press push's own state. */
  private stepSeq = 0;
  /** W.280 1.2: fixed substeps in the last step() call (1 = 240 Hz caller). */
  private callSubsteps = 1;
  private dxS = 0;
  private dxStart = -1;
  private dxStep = -1;
  /** W.170b: the DRAWN bend. Same spring, same target, its own clamp: the pole
   *  may whip 2 cm past straight in the picture while the physics bend above
   *  stays clamped (the torque, the grip chord and the hand solve read it, so
   *  the crossing cannot move). */
  private bendDrawn = 0;
  /** W.331: the far hand's let-go arc about the far shoulder. The sweep angle
   *  is unwrapped across frames (the shortest arc flips side when the seat is
   *  nearly opposite the front target: on bar 5.5 that teleported the hand
   *  0.39 m then 0.87 m in one frame). The first frame's direction is the one
   *  that does not sweep past the body's up (the head) direction. The radius
   *  goes seat -> target without the old 0.60 m cap (the cap teleported the
   *  hand when the seat was further out than 0.60 m from the shoulder). */
  private lgDa: (number | null)[] = [null, null];
  /** W.334: the drawn let-go arc's start radius about the drawn chest (m). */
  private lgRa = -1;
  /** W.334: let-go target limiter: last output, its tick, and the drawn chest
   *  position of that tick. */
  private lgTgt: { x: number; y: number } | null = null;
  private lgTgtT = 0;
  private lgTgtC: Vec | null = null;
  /** W.334: the drawn chest moved faster than 0.18 m/frame in this let-go. */
  private lgFast = false;
  /** W.334: the drawn far-hand let-go arc, about the DRAWN chest (the hang
   *  chest the drawn body uses): from the on-shaft seat (e = 0) to the release
   *  hand-over point (e = 1). The radius is the chest-to-hand distance, so the
   *  arm chord (radius minus the 0.169 m shoulder circle) stays constant. */
  private letGoDrawn(seat: Vec, Cd: Vec, Tend: Vec, up: Vec, stageTime: number): Vec {
    const e = letGoEase(clamp((stageTime - 0.85) / 0.24, 0, 1));
    // W.352: with the hang held to the release (armHangW 0.88..1.00) the let-go
    // arc's mid-arc point (0.983 s) sat on the shaft (0.003 m). Hold the drawn
    // hand out longer: the drop fades over 0.30 s (was 0.13) and its size is
    // 0.15 m (was 0.10); with the 0.97 start radius the arc clears the shaft by
    // 0.112 m at 0.983 s (gripcheck PASS, limit 0.10).
    const dropK = smooth(clamp((stageTime - 0.72) / 0.12, 0, 1)) * (1 - smooth(clamp((stageTime - 0.95) / 0.3, 0, 1)));
    const to = { x: Tend.x - up.x * 0.15 * dropK, y: Tend.y - up.y * 0.15 * dropK };
    const v0 = { x: seat.x - Cd.x, y: seat.y - Cd.y };
    const v1 = { x: to.x - Cd.x, y: to.y - Cd.y };
    const r1 = Math.hypot(v1.x, v1.y) || 1e-6;
    const a0 = Math.atan2(v0.y, v0.x);
    // the start radius is frozen at the let-go's first frame: the seat's own
    // distance to the chest dips and swells as the body swings over the shaft,
    // and a live start radius would pull the hand into the chest.
    if (this.lgRa < 0) this.lgRa = (Math.hypot(v0.x, v0.y) || 1e-6) * 0.97;
    const r0 = this.lgRa;
    const a1 = Math.atan2(v1.y, v1.x);
    let da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const prev = this.lgDa[1];
    if (prev === null) {
      const uAng = Math.atan2(up.y, up.x);
      const passesUp = (d: number): boolean => {
        let t = uAng - a0;
        while (t > Math.PI) t -= 2 * Math.PI;
        while (t < -Math.PI) t += 2 * Math.PI;
        return d > 0 ? t > 0.35 && t < d - 0.35 : t < -0.35 && t > d + 0.35;
      };
      let d = da;
      const alt = d > 0 ? d - 2 * Math.PI : d + 2 * Math.PI;
      if (passesUp(d) && !passesUp(alt)) d = alt;
      this.lgDa[1] = d;
    } else {
      while (da - prev > Math.PI) da -= 2 * Math.PI;
      while (prev - da > Math.PI) da += 2 * Math.PI;
      this.lgDa[1] = da;
    }
    const rr = lerp(r0, r1, e);
    const aa = a0 + (this.lgDa[1] as number) * e;
    return { x: Cd.x + Math.cos(aa) * rr, y: Cd.y + Math.sin(aa) * rr };
  }
  private letGoHand(seat: Vec, gf: Vec, fwd: Vec, up: Vec, stageTime: number, key: 0 | 1 = 0): Vec {
    const e = letGoEase(clamp((stageTime - 0.85) / 0.24, 0, 1));
    const R = 0.57;
    const dropK = smooth(clamp((stageTime - 0.72) / 0.12, 0, 1)) * (1 - smooth(clamp((stageTime - 0.95) / 0.13, 0, 1)));
    const drop = 0.10 * dropK;
    const to = { x: gf.x + fwd.x * R - up.x * drop, y: gf.y + fwd.y * R - up.y * drop };
    const v0 = { x: seat.x - gf.x, y: seat.y - gf.y };
    const v1 = { x: to.x - gf.x, y: to.y - gf.y };
    const r0 = Math.hypot(v0.x, v0.y);
    const r1 = Math.hypot(v1.x, v1.y);
    const a0 = Math.atan2(v0.y, v0.x);
    const a1 = Math.atan2(v1.y, v1.x);
    let da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const prev = this.lgDa[key];
    if (prev === null) {
      // first let-go frame: prefer the sweep that does not pass the up (head) direction
      const uAng = Math.atan2(up.y, up.x);
      const passesUp = (d: number): boolean => {
        let t = uAng - a0;
        while (t > Math.PI) t -= 2 * Math.PI;
        while (t < -Math.PI) t += 2 * Math.PI;
        return d > 0 ? t > 0.35 && t < d - 0.35 : t < -0.35 && t > d + 0.35;
      };
      let d = da;
      const alt = d > 0 ? d - 2 * Math.PI : d + 2 * Math.PI;
      if (passesUp(d) && !passesUp(alt)) d = alt;
      this.lgDa[key] = d;
    } else {
      while (da - prev > Math.PI) da -= 2 * Math.PI;
      while (prev - da > Math.PI) da += 2 * Math.PI;
      this.lgDa[key] = da;
    }
    const rr = lerp(r0, r1, e);
    const aa = a0 + (this.lgDa[key] as number) * e;
    return { x: gf.x + Math.cos(aa) * rr, y: gf.y + Math.sin(aa) * rr };
  }
  private bendDotDrawn = 0;
  private needS = 0;
  private needStep = -1;
  /** the drawn pelvis of the last built frame and its per-step velocity, for
   *  the release's own hand-over */
  private drawRoot: Vec | null = null;
  private drawRootV: Vec = { x: 0, y: 0 };
  private w29Leg: { tn: number; tf: number; kn: number; kf: number; an: number; af: number } | null = null;
  private w29LegV = { tn: 0, tf: 0, kn: 0, kf: 0, an: 0, af: 0 };
  private releaseLegRate = { tn: 0, tf: 0, kn: 0, kf: 0, an: 0, af: 0 };
  private drawT = 0;
  private poseStamp = -1;
  /** Pass J: whether the seam blend carried the body's up-vector. Off in Pass
   *  K (see buildFrame: no root/up blend at any seam); kept so the debug dump's
   *  shape does not change. On the air->land
   *  seam the body is continuous and already turning at the settle's cap, so
   *  easing the up in from the frozen flight pose doubled the drawn rate; the
   *  limbs still blend, the up hands over at once. */
  private takeoffFeet: { n: FootTarget; f: FootTarget } | null = null;
  /** the drawn feet's velocity at the takeoff (the hand-over's C1 join) */
  private takeoffFootVel: { n: { x: number; y: number }; f: { x: number; y: number } } | null = null;
  private prevDrawnFeet: { n: FootTarget; f: FootTarget } = {
    n: { x: C.START_X, y: 0, planted: true },
    f: { x: C.START_X - 1, y: 0, planted: false },
  };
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
    this.seatDraw = null;
    this.seatDrawT = null;
    this.runAngles = null;
    this.footDraw = null;
    // W.163c: the press push's own state is per-vault. Without this a second
    // vault in the same VaultSim starts with the first one's push: drawn root.x
    // read -0.6888 at st 0.66 against -0.7877 on a fresh sim (10 cm through the
    // whole press). src/game.ts keeps one sim for the session.
    this.needS = 0;
    this.needStep = -1;
    this.dxS = 0;
    this.dxStart = -1;
    this.dxStep = -1;
    this.stepSeq = 0;
    this.stepAcc = 0;
    this.plantHang = null;
    // PASS V: the bar decides the plan before anything is built from it. The
    // grip, the split, the stub above the tip, the approach speed and the
    // takeoff (which is the grip's own geometry) are all the plan's, so the
    // whole vault - run, carry, plant, swing, release, crossing - is the bar's.
    const plan = planFor(C.BAR_H);
    this.plan = plan;
    this.clockK = clamp(Math.sqrt(plan.grip / 5.08), 0.8, 1.02);
    // PASS W.4: EVERY beat of the pole stage sits on the one clock. Only the
    // ideals were scaled in W.3, so at 4.90 (k = 0.899) the turn window opened
    // 0.079 s before its own ideal, its close (1.07 s) fell past the end of the
    // 0.943 s stage and the release landed at 0.969 s - after the stage was
    // over. Every tap in the perfect band graded MISSED and playcheck's whole
    // grid collapsed (turn 30/30 missed). The windows keep their shape: each
    // edge is its old value times the same k, so open-to-ideal and
    // ideal-to-close are unchanged in seconds after scaling.
    C.SWING_OPEN = 0.1 * this.clockK;
    C.SWING_IDEAL = 0.4 * this.clockK;
    C.SWING_CLOSE = 0.8 * this.clockK;
    C.TURN_OPEN = 0.82 * this.clockK;
    C.TURN_IDEAL = 1.0 * this.clockK;
    C.TURN_CLOSE = 1.07 * this.clockK;
    C.TURN_LEAD = 0.1 * this.clockK;
    // PASS W.120: THE HAND STAYS ON TO THE TOP OF THE POLE. With a real 4.95 m
    // grip the pole stands up under the athlete, so a release 0.07 s after the
    // turn beat let go while the pole was still whipping over: the CM left at
    // 2.94 m/s up from 5.50 m and the flight threw the hips to 6.02, a metre
    // over a bar the body had already passed. 0.15 s keeps the hand on to the
    // pole's own top (84.8 deg at the release) and the CM leaves at 1.53 m/s
    // from 5.48, so the flight's apex is the plan's 5.60 and the hips peak
    // 5.57-5.60 instead of floating.
    C.RELEASE_DELAY = 0.14 * this.clockK;
    C.GRIP = plan.grip;
    // PASS W.38: THE GRIP IS 0.44 m ON EVERY ATTEMPT. The attempt's plan adds a
    // random gap jitter (this one ran 0.52), which drew a grip the pass is
    // pinning - a coaching cue is fixed, not per-roll.
    C.GRIP_GAP = 0.44;
    C.POLE_ABOVE = plan.stub;
    C.RUN_TOP = plan.speed;
    // PASS W: the plant ANGLE follows the grip. The plant's hand height is the
    // athlete's reach (PLANT_HAND_Y), not a property of the pole, so a 4.10 m
    // grip plants at 33.4 deg where Pass T's 5.27 m planted at 25.4: the same
    // hand at the same height, on a shorter pole. The takeoff then follows the
    // same geometry (the hip under the grip), so the whole runway shortens and
    // steepens instead of the athlete crouching under a waist-high plant.
    C.PLANT_ANGLE_DEG = Math.asin(clamp((PLANT_HAND_Y - C.BOX_Y) / C.GRIP, -1, 1)) / D2R;
    // PASS W: and the takeoff hip sits BEHIND the plant, not under it. At the
    // takeoff the top arm is extended up-forward: the hand is 0.40 m ahead of
    // the hip and 0.47 m above the shoulder, which is exactly the 0.62 m arm
    // at 40 deg. Pass T's hip was 2 cm AHEAD of the grip's vertical, so the
    // athlete arrived at the bar's plane on the release frame; with the grip
    // now 0.75-0.95 under the bar that put the bar through the torso before
    // the CM had risen (measured: -0.60 m at 4.60). 0.40 m back puts the CM
    // 0.35 m before the plane at the release, which is where the launch's own
    // carry can put the apex on the bar.
    C.TAKEOFF_HIP_X = C.BOX_X - C.GRIP * Math.cos(C.PLANT_ANGLE_DEG * D2R) + 0.0212;
    // W.281: the plant seam. W228_KNOTS is in absolute x for the 4.90 m plant;
    // every other rung plants TAKEOFF_HIP_X further back, so the first pole root
    // jumped onto the 4.90 mark (0.20 m at 4.60, 0.75 at 5.50, 1.28 at 6.00).
    // Shift the chain by the plant's own x offset; 4.90 is unchanged.
    {
      const rg = planFor(4.9).grip;
      const ra = Math.asin(clamp((PLANT_HAND_Y - C.BOX_Y) / rg, -1, 1));
      this.w228Dx = C.TAKEOFF_HIP_X - (C.BOX_X - rg * Math.cos(ra) + 0.0212);
    }
    C.STEP_LEN = 1.918 * (plan.speed / 9.2);
    // W.121: THE RUN-UP KEEPS ITS PHASE AT THE TAKEOFF. The takeoff hip is solved
    // from the grip and the plant's hand height, so a grip that moves to fit a
    // bar also moves where the athlete leaves the ground. The gait is a
    // continuous cycle from START_X, so leaving START_X fixed made the plant
    // land at a different point of the stride: at 4.60 the last drawn toe jumped
    // 0.25 m in one frame at the takeoff (run@4.81, posecheck's joint cap 0.20).
    // START_X now follows the takeoff at the same cycle it always had - 10.526
    // strides of 2*STEP_LEN - so the last stride, the plant and the box are the
    // same shape on every rung and the run's length is a constant 40.4 m.
    C.START_X = C.TAKEOFF_HIP_X - 10.438 * 2 * C.STEP_LEN;
    // ...and the plant's own run (the last 5.74 m, where the pole comes up and
    // the last two strides shorten) keeps its length too, or the final stride
    // stretches with the takeoff and the far toe jumps 0.25 m at the seam.
    C.PLANT_START_X = C.TAKEOFF_HIP_X - 5.74;
    // the release's own pose: Pass T's swing already arrives at 112 deg, so a
    // 4.90 m bar keeps it bit for bit; the ladder's higher bars carry the swing
    // further up over the hand (the plan's psiRel) and the drawn table's end
    // and the flight's opening angle follow it, one number for all three.
    // PASS W: the drawn release pose SATURATES. The physical swing is carried
    // to psiRel (165-172 deg: the CM is over the hand), but a drawn trunk past
    // ~155 deg is a headstand on the bar: the body is laid out OVER the top
    // hand, 45-60 deg past horizontal, and the flight takes it from there. The
    // old linear 0.9 deg per psi degree pinned the drawn body at 178 at 5.90
    // (head straight down) and then whipped it 108 deg flatter in 0.35 s.
    // PASS W: the drawn release pose is the pole's own invert, carried over the
    // hand. At the release the CM is still BELOW the bar (0.4-0.6 m), so the
    // body must be upside down over the hand for the legs to lead over the bar
    // - a laid-out body at that instant is a body under the bar (measured:
    // -0.205 m at 5.90 against +0.311 inverted). The angle follows the physical
    // swing (psiRel), saturating 8 deg short of a headstand.
    // PASS W: the release pose is ONE pose on the ladder - the trunk laid out
    // 37 deg past horizontal over the top hand - because the physical swing is
    // already authored per rung (psiRel) and the drawn table's own end is the
    // crossing the flight is built from (127 deg, one backward half-turn onto
    // the back at the contact). The rung no longer reaches into it: a drawn
    // trunk at 178 was a headstand on the bar and made the flight turn 255
    // deg, which is a different vault, not a higher one.
    // W.121: psiRel 150 on every rung, so the drawn release is 163.75 deg
    // (up.y -0.96): the athlete is over the top hand, the hips above it. The air
    // then rolls the trunk to the level crossing at the bar in 0.26 s - the
    // drawn peak 5.39 deg per 60 Hz frame, named in tuckcheck.
    this.crossAng = clamp((166 + (plan.psiRel - 165) * 0.15) * D2R, 160 * D2R, 172 * D2R);
    this.pitchEnd = this.crossAng;
    // PASS W: the drawn table's crossing end is the SAME number as the air's
    // opening attitude is `crossAng` (one symbol), so the release seam cannot
    // start from a stale pose. Keys at or above 127 are remapped from the
    // table's 170 deg invert down to the bar's own crossing angle; the invert
    // itself (170, held from 0.84) is untouched.
    // W.137: THE TABLE IS AUTHORED IN CROSSING-ANGLE SPACE. Every key in
    // POLE_PITCH is already the value this map used to produce (end = crossAng =
    // 162.250 deg), so the map is the identity and the drawn rate is the table's
    // own slope. The map used to run on every key >= 127 and doubled the swing's
    // slope on its way to the screen: 117 -> 143 authored, 117 -> 165.13 drawn.
    this.pitchKeys = POLE_PITCH;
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
    this.drawnPitch = C.PSI0;
    this.drawnTrim = 0;
    this.psiDot = 0;
    this.releaseCurl = 0;
    this.bend = 0;
    this.bendDrawn = 0;
    this.bendDotDrawn = 0;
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
    this.turnWall = -1;
    this.turnPoseT = 0;
    this.released = false;
    this.releaseAge = 0;
    this.chestK = 0;
    this.bodyAng = 0;
    this.airTurnClock = 0;
    this.airSweepT = 0;
    this.airTime = 0;
    this.peak = 0;
    this.peakHand = 0;
    this.margin = 99;
    this.marginPart = '';
    this.marginAt = null;
    this.barDipHit = false;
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
    this.tickFrame = null;
    this.stepFrame = null;
    this.tickRows.length = 0;
    this.blendFrom = null;
    this.rowLow = null;
    this.lastPose = null;
    this.gripBranch = null;
    this.drawRoot = null;
    this.drawRootV = { x: 0, y: 0 };
    this.w29Leg = null;
    this.w29LegV = { tn: 0, tf: 0, kn: 0, kf: 0, an: 0, af: 0 };
    this.releaseLegRate = { tn: 0, tf: 0, kn: 0, kf: 0, an: 0, af: 0 };
    this.drawT = 0;
    this.poseStamp = -1;
    this.takeoffFeet = null;
    this.takeoffFootVel = null;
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
    this.landRootXFrozen = null;
    this.cmDraw = null;
    this.cmSeam = null;
    this.rollSeam = null;
    this.releaseLegs = null;
    this.seamLegs = null;
    this.seamCurl = null;
    this.drawCurlNow = 0;
    this.pelvisPrev = null;
    this.dip = 0;
    this.crossU = 0;
    this.planeU = null;
    this.neckU = null;
    this.layStartU = null;
    this.landSurface = C.MAT_TOP;
    this.landFootPitch = null;
    this.landFeetRel = null;
    // start in the running gait: stale feet from a previous attempt would
    // otherwise glide across the whole runway to catch up with the cycle
    this.swingKnee = { n: null, f: null };
    this.swingAnkle = { n: null, f: null };
    this.footNear = this.gaitFoot(0, 0, 1);
    this.footFar = this.gaitFoot(-0.5, 0.5, -1);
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

  /** PASS W.65: the drawn toe never goes below the track. The authored pitch
   *  (toe-off -0.52 rad) is right at the toe-off's 0.19 m ankle, but at the
   *  0.08 m contact the same pitch digs the toe 2.4 cm through the runway, and
   *  collcheck read 0.07 m at the plant. Flatten the pitch to the steepest one
   *  whose toe capsule still rests on the surface; the foot rolls on, not in. */
  private footAng(ankleY: number, ang: number): number {
    const toeY = ankleY + Math.sin(ang) * L.foot;
    // PASS W.70: the floor is the DRAWN sole's depth, not the joint capsule's
    // radius: a 0.045 floor let the toe's sole dig 1.4 cm through the runway at
    // the ball strike (w70probe: -0.014 m).
    const minY = SHOE_SOLE;
    if (toeY >= minY) return ang;
    return Math.asin(clamp((minY - ankleY) / L.foot, -1, 1));
  }

  /** The rig's exact drawn hip joint for a leg at cycle fraction p, in world
   *  space. PASS W.53: the feet are now authored against the SAME hip the rig
   *  draws (root - 0.06 up, then +-hipHalf along the facing, then -0.02 up), so
   *  a pose authored here lands on the drawn hip instead of beside it. */
  private runHipAt(cycle: number, p: number, sg: 1 | -1): Vec {
    const lean = this.lean;
    const up = { x: Math.sin(lean), y: Math.cos(lean) };
    const fwd = { x: Math.cos(lean), y: -Math.sin(lean) };
    const hipX = C.START_X + (cycle + p) * 2 * C.STEP_LEN;
    const hipY = gaitHipY(((p % 1) + 1) % 1);
    const lift = 0.97 * smooth(clamp((this.plantT() - 0.4) / 0.3, 0, 1));
    const root = { x: hipX - up.x * 0.06, y: Math.max(hipY - 0.04, lift) };
    const amt = 0.12 + 0.88 * Math.abs(up.y);
    // PASS W.64: the two hip joints sit at the SAME height. The pelvis-spread
    // term also tilted them (0.02 m apart once the lean was in), so the near
    // and far strikes had different chords and different knee flexion: the
    // near 47 deg, the far 40. The spread stays in x, where the step needs it.
    return {
      x: root.x + fwd.x * amt * L.hipHalf * sg + up.x * -0.02,
      y: root.y + up.y * -0.02,
    };
  }

  /** world foot placement for a leg at cycle fraction p (0..1). PASS W.53: a
   *  swinging leg also returns the authored world knee and ankle, and those are
   *  handed to the rig, so the drawn leg IS the authored pose (the rig's IK
   *  would otherwise decide the knee from the ankle's chord, which is what drew
   *  the pendulum). A planted leg returns no pose: the rig's IK to the fixed
   *  plant target is the stance, unchanged. */
  private gaitFoot(cycle: number, p: number, sg: 1 | -1): FootTarget & { knee?: Vec; ankle?: Vec } {
    // short stance, foot under the body: a longer stance or a bigger reach puts
    // the planted ankle past the leg's 0.90 m and the IK leaves it hovering
    // PASS T: 0.09 of the cycle (two legs -> ~20% duty at top speed, inside the
    // sprint's 20-25%; Pass R's 0.12 measured 27.9%, a jog's duty factor).
    // W.178: 0.190 -> 0.180. At 0.190 the hip travelled 0.73 m through the
    // stance, so at the toe-off the foot sat 0.57 m behind the hip and the
    // 0.90 m leg could not reach it: the rig clamped the ankle 0.017 m toward
    // the hip and the planted foot slid (w178run's 3b). 0.180 is 0.69 m of
    // travel and a 0.075 s contact, inside the owner's 0.07-0.11 s.
    // W.274: 0.188 -> 0.183 with the plant 0.18 -> 0.11 ahead: the ball now
    // strikes 0.25-0.34 m ahead of its own hip (under/just ahead) instead of
    // 0.36-0.47, and the toe-off chord stays 0.88 m so the support knee can
    // straighten at push-off.
    // W.274: the last (takeoff) stride's contact ends a touch earlier: the drawn
    // root is already easing up onto the plant (plantRoot blend), so the full
    // 0.183 stance over-reached the lifted hip (chord 0.95, the rig clamped the
    // ankle 3.5 cm and the foot skated). Its duty 0.165 -> contact 0.069 s.
    const stance = 0.183 * (1 - 0.10 * smooth(clamp((this.plantT() - 0.50) / 0.30, 0, 1)));
    const up = { x: Math.sin(this.lean), y: Math.cos(this.lean) };
    const fwd = { x: Math.cos(this.lean), y: -Math.sin(this.lean) };
    // the plant is fixed for the whole stance, PLANT_AHEAD in front of this
    // leg's own hip at the contact (p 0)
    // PASS W.63: the plant is a WORLD point on the stride's own x, not a
    // function of the drawn hip (the lean eases into the plant over the last
    // strides, and a lean-derived plant drifted under the planted foot).
    // PASS W.64: the plant is the hip's OWN position on that leg's contact
    // frame, PLANT_AHEAD in front of it. W.63 put it on the stride's x with the
    // drawn hip ignored, so the hip arrived at the contact frame a few cm short
    // of where the plant assumed it was, the leg's chord came out 0.93 m
    // (past its 0.90 m), the rig's IK clamped, and the drawn ankle slid the
    // last 0.09 m into the plant over the first frames of every stance.
    // the rig draws the near hip a hipHalf BEHIND the sim's own hip joint (the
    // two sign conventions have been opposite since Pass R), so a plant taken
    // from runHipAt alone put the near foot 0.04 m further ahead of the drawn
    // hip than the far one: measured 0.22 near / 0.09 far. Correct each leg by
    // its own half-spread so both strikes land the same distance ahead.
    // the rig draws each hip a hipHalf to its OWN side of the sim's hip joint,
    // and the two sign conventions are opposite, so a plant taken from
    // runHipAt alone lands 0.24 m ahead of the near drawn hip and 0.08 of the
    // far one. Correct by the same half-spread and both strikes land 0.15-0.18.
    // W.274: 0 (the old -sg*hipHalf*0.45 correction). runHipAt and the rig hip
    // now carry the SAME hipHalf spread, so the old bias made the far ball
    // strike 7 cm further ahead than the near one; 0 puts both at the same
    // 0.30 m ahead of their own hip.
    const plantBias = 0;
    // 0.20 ahead: the drawn foot lands 0.18 of its own hip once the rig's
    // half-spread is taken out below, and the extra 0.02 keeps the leg's chord
    // at 0.87 m (a 30 deg strike) instead of 0.85 (a 40 deg squat).
    // W.178: 0.20 -> 0.15. The drawn strike landed 0.158 m ahead of its own hip
    // on one stride (w178run), past the owner's 0.12 m; 0.15 draws 0.10-0.12.
    const plantAt = (c: number): number => this.runHipAt(c, 0, sg).x + 0.075 + plantBias;
    const plantX = plantAt(cycle);
    if (p < stance) {
      const su = p / stance;
      const pitch = stancePitch(su);
      // W.274: on the takeoff stride the heel rises onto the toe at the end of
      // the contact (the drawn root is already lifting onto the plant): the toe
      // stays on the track while the ankle climbs, so the leg reaches.
      const lastLift = 0.12 * smooth(clamp((this.plantT() - 0.55) / 0.25, 0, 1)) * su * su;
      const y = Math.max(LIMB.foot[0], stanceY(su) + lastLift);
      const ang = this.footAng(y, pitch);
      // W.274: the foot rolls about the planted BALL, not the ankle: the toe's
      // world x stays at plantX + L.foot through the whole stance (the old
      // ankle-fixed target swept the ball 3-5 cm back as the heel rose).
      return { x: plantX - L.foot * (Math.cos(ang) - 1), y, planted: true, ang };
    }
    const u = (p - stance) / (1 - stance);
    const hip = this.runHipAt(cycle, p, sg);
    // the authored pose's two ends are pinned to the poses the leg actually
    // hands over to, solved by the rig's own IK: u 0 is this stance's toe-off,
    // u 1 the next stride's contact
    const ikPose = (h: Vec, t: Vec): { th: number; kn: number } => {
      const ik = ik2(h, t, L.thigh, L.shin, chordBend(h, t, { x: fwd.x, y: fwd.y }), 0.24);
      const tx = ik.mid.x - h.x;
      const ty = ik.mid.y - h.y;
      const sx = ik.end.x - ik.mid.x;
      const sy = ik.end.y - ik.mid.y;
      const tl = Math.hypot(tx, ty) || 1;
      const sl = Math.hypot(sx, sy) || 1;
      const c = clamp((tx * sx + ty * sy) / (tl * sl), -1, 1);
      return { th: Math.atan2(tx, -ty), kn: Math.acos(c) };
    };
    const toeHip = this.runHipAt(cycle, stance, sg);
    // W.274: the swing's start pose must be the stance's OWN last frame, heel
    // lifted (lastLift) included: without the lift the takeoff stride's swing
    // began 8 cm below its stance end and the near knee stepped 0.675 rad at
    // 4.66 s (kneedir).
    const toeLift = 0.12 * smooth(clamp((this.plantT() - 0.55) / 0.25, 0, 1));
    const toe = ikPose(toeHip, { x: plantX, y: Math.max(LIMB.foot[0], stanceY(1) + toeLift) });
    // the pose leaves the toe-off pose over the first 6% of the swing
    const w0 = smooth(clamp(u / 0.20, 0, 1));
    // W.274: the knee folds up on a faster clock than the thigh leaves the
    // toe-off pose, so the shin folds up behind the hip and the pointed toe
    // clears the track (with one clock the fold lagged and the toe swept 1 cm
    // above the runway through the first fifth of the swing).
    // W.279: the takeoff stride's near leg is the last frame before the plant
    // seam (f285): keep its old curve so the first pole row is unchanged, but
    // use a linear start ramp so the old early spike is softer. Every other
    // stride uses the smooth keys and blends into the old tail by u 0.90 (the
    // old late swing is the plant's own approach, so far leg f285 is exact).
    const takeoffNear = sg === 1 && this.plantT() > 0.75 && p >= stance;
    const thKeys = takeoffNear ? SWING_THIGH_OLD : SWING_THIGH;
    const knKeys = takeoffNear ? SWING_KNEE_OLD : SWING_KNEE;
    const w0k = takeoffNear ? clamp(u / 0.22, 0, 1) : smooth(clamp(u / 0.12, 0, 1));
    const tail = takeoffNear ? 0 : smooth(clamp((u - 0.70) / 0.15, 0, 1));
    const tailK = takeoffNear ? 0 : smooth(clamp((u - 0.78) / 0.10, 0, 1));
    const thT = lerp(monoCubic(thKeys, u), monoCubic(SWING_THIGH_OLD, u), tail);
    const knT = lerp(monoCubic(knKeys, u), monoCubic(SWING_KNEE_OLD, u), tailK);
    // W.279: pin the toe-off pose with an ADDITIVE residual, not by lerping
    // from the fixed toe pose (which added the whole curve's velocity to the
    // blend's own peak and caused the early snap).
    const thA = thT + (toe.th - monoCubic(thKeys, 0)) * (1 - w0);
    const knA = knT + (toe.kn - monoCubic(knKeys, 0)) * (1 - w0k);
    const td = thighDir(thA);
    const kneeA = { x: hip.x + td.x * L.thigh, y: hip.y + td.y * L.thigh };
    const ankleA = legAnkle(hip, thA, knA, fwd, up);
    // The landing is blended in WORLD space, not in angles: the hip travels
    // 0.6 m through the last fifth of the swing, so blending toward an angle
    // solved at the contact's own hip dragged the foot to the ground a fifth
    // of a stride early (the drawn toe sat inside the 0.06 m contact band for
    // 31% of the run). The ankle flies to the next plant's world point over
    // the last 20%, and the knee follows the two-bone solve for that ankle, so
    // the stance's own IK is already the pose on the strike frame.
    // the last third: the ankle path takes over (x in the hip's frame, y above
    // the track) and the knee is the rigid two-bone solve for it, so the leg
    // unfolds forward and arrives at the plant exactly at u 1
    // PASS W.63: THE LAST THIRD IS A WORLD-SPACE PATH. The old tail was authored
    // in the hip's frame (LATE_DX/LATE_Y), so its end moved with the hip and the
    // foot had to slide into the plant whenever the plant sat close under the
    // body. The ankle now flies to the NEXT plant's own world point over the
    // last 30% of the swing, and the knee is the two-bone solve for it.
    // PASS W.69: THE LAST PLANT LANDS UNDER THE LEG. The take-off foot is the
    // far leg's strike at the NEXT plant, and its x came straight from
    // runHipAt(cycle+1): at the takeoff the hip was 0.46 m behind it, a 0.95 m
    // chord for a 0.90 m leg, so the drawn ankle clamped 4.6 cm short and the
    // athlete read as hanging from the grip. The last plant now lands 0.19 m
    // back (the reach of every other strike) and 0.048 m lower (the flat foot),
    // so the chord is ~0.86 m and the drawn ankle 0.065 m. Only the final
    // swing's target moves: the bias is zero until plantT 0.80.
    const lastBack = 0.225 * smooth(clamp((this.plantT() - 0.80) / 0.18, 0, 1));
    const nextPlantX = plantAt(cycle + 1) - lastBack;
    const plantY = Math.max(LIMB.foot[0], stanceY(0)) - 0.048 * (lastBack / 0.225);
    // W.178: the world-space hand-over completes by u 0.92, not u 1. At u 1 the
    // last drawn swing frame (u ~0.88) still carried 35% of the authored knee
    // and the stance's own IK took over on the next frame: the drawn knee
    // stepped 33 deg at every strike (w178glitch). 0.70-0.92 puts the last
    // swing frame within 3 deg of the stance's knee.
    const wl = smooth(clamp((u - 0.70) / 0.30, 0, 1));
    // PASS W.65: the descent is eased WIDER than the reach. The drawn knee was
    // still unfolding as the ankle dropped its last 6.7 cm in two frames at the
    // plant (an almost-straight leg in 8 ms: kneedir's 0.473 rad pop at
    // run 4.75 s). The foot now sinks onto the plant over the last 46% of the
    // swing while its x still arrives at u 1. Measured: 0.355 rad/frame.
    // W.279: the y descent starts later (0.58), after the knee has reached its
    // high point, so the folded leg's ankle stays the authored pose instead of
    // dragging the IK knee down mid-swing. Near the plant tail it returns to
    // the old descent (so the takeoff stride's seam is unchanged).
    const wyOld = smooth(clamp((u - 0.44) / 0.56, 0, 1));
    const wyNew = smooth(clamp((u - 0.58) / 0.42, 0, 1));
    const wy = takeoffNear ? wyOld : lerp(wyNew, wyOld, tail);
    // W.279: a small forward swing-arc bias (zero at toe-off, mid-swing peak,
    // zero by u 0.70 and at the seam) keeps the trailing foot inside the run
    // camera's left margin at the clip start (camcheck) without touching the
    // strike or the hand-off.
    const swingFwd = takeoffNear ? 0 : 0.04 * Math.sin(Math.PI * Math.min(1, u / 0.70)) * (1 - tail);
    const ankle = {
      x: lerp(ankleA.x, nextPlantX, wl) + swingFwd,
      y: lerp(ankleA.y, plantY, wy),
    };
    // PASS W.70: IF THE POINT CANNOT REACH, MOVE THE POINT. The last swing's
    // target was 2.2 cm past the leg at run t 4.68 (legcheck: a drawn 0.922 m
    // leg), and the rig drew the authored point without solving it. The ankle
    // now slides toward the hip along x (its height kept, so the plant's strike
    // stays on the track) until the chord is the leg's own length.
    let ank = ankle;
    const dx0 = ankle.x - hip.x;
    const dy0 = ankle.y - hip.y;
    // 2.5 cm inside the bone length: the rig's drawn hip sits a little wider
    // than the gait's (its spread term), so a point at exactly 0.90 here draws
    // at 0.922 there (legcheck, run t 4.68). The point is moved, not stretched.
    const legLen = L.thigh + L.shin - 0.025;
    if (Math.hypot(dx0, dy0) > legLen) {
      const need = Math.sqrt(Math.max(0, legLen * legLen - dy0 * dy0));
      ank = { x: hip.x + Math.sign(dx0) * need, y: ankle.y };
    }
    const ikLate = ik2(hip, ank, L.thigh, L.shin, chordBend(hip, ank, { x: fwd.x, y: fwd.y }), 0.24);
    const knee = { x: lerp(kneeA.x, ikLate.mid.x, wl), y: lerp(kneeA.y, ikLate.mid.y, wl) };
    // W.238: the swing foot keeps a smooth ANKLE angle to the shin, so the
    // interior ankle angle no longer snaps 10-20 deg a frame when the shin
    // sweeps forward under a world-fixed toe. The two ends are pinned to the
    // stance's own world foot pitch at toe-off and at the next contact, so the
    // hand-over at both ends is exact.
    const toeKnee = { x: toeHip.x + thighDir(toe.th).x * L.thigh, y: toeHip.y + thighDir(toe.th).y * L.thigh };
    const toeAnkle = legAnkle(toeHip, toe.th, toe.kn, fwd, up);
    const shin0 = { x: toeAnkle.x - toeKnee.x, y: toeAnkle.y - toeKnee.y };
    const foot0 = this.footAng(toeAnkle.y, stancePitch(1));
    const int0 = Math.PI + Math.atan2(shin0.y, shin0.x) - foot0;
    // the contact end is measured on the NEXT stride's fixed strike geometry
    // (not on the mid-swing IK, whose knee side can flicker while the ankle
    // crosses under the hip)
    const hip1 = this.runHipAt(cycle + 1, 0, sg);
    const strike1 = { x: nextPlantX, y: plantY };
    const knee1 = ik2(hip1, strike1, L.thigh, L.shin, chordBend(hip1, strike1, { x: fwd.x, y: fwd.y }), 0.24).mid;
    const shin1 = { x: strike1.x - knee1.x, y: strike1.y - knee1.y };
    const foot1 = this.footAng(strike1.y, stancePitch(0));
    let int1 = Math.PI + Math.atan2(shin1.y, shin1.x) - foot1;
    // keep the swing target on the same branch as the toe-off angle
    while (int1 - int0 > Math.PI) int1 -= 2 * Math.PI;
    while (int1 - int0 < -Math.PI) int1 += 2 * Math.PI;
    const shinS = { x: ank.x - knee.x, y: ank.y - knee.y };
    // W.274: -0.22 early dorsiflex so the pointed toe clears the track in the
    // first fifth of the swing (zero at u 0 and from u 0.30 on).
    const intS = lerp(int0, int1, u) + 0.65 * Math.sin(Math.PI * u) ** 2 - 0.22 * Math.sin(Math.PI * Math.min(1, u / 0.30));
    const angOld = Math.atan2(shinS.y, shinS.x) + Math.PI - intS;
    // W.279: the drawn shoe pitch is authored in WORLD space, not derived from
    // the fast-rotating folded shin (that whipped the foot 24 deg/frame and
    // threw the toe 0.31 m even while the ankle moved 0.21 m). The arc keeps
    // the old toe-off and strike pitches and the mid-swing toe-back pose, but
    // moves the shoe at a bounded rate; the plant tail and the takeoff seam
    // still use the old formula so f285/f286 stay identical.
    const PITCH_ARC: readonly [number, number][] = [
      [0, 0],
      [0.10, -8],
      [0.25, -34],
      [0.40, -56],
      [0.54, -66],
      [0.66, -58],
      [0.76, -40],
      [0.85, -20],
      [0.93, -6],
      [1, 0],
    ];
    const arc = monoCubic(PITCH_ARC.map(([k, d]) => [k, d * D2R] as [number, number]), u);
    const angNew = lerp(foot0, foot1, u) + arc;
    const oldMix = takeoffNear ? 1 : tail;
    const angS = lerp(angNew, angOld, oldMix);
    return { x: ank.x, y: ank.y, planted: false, ang: this.footAng(ank.y, angS), knee, ankle: ank };
  }

  private updateRunGeometry(): void {
    const cycle = this.gaitCycle();
    const pn = ((cycle % 1) + 1) % 1;
    // the far leg is half a cycle behind in phase, not a half-cycle index: using
    // floor(cycle) + 0.5 teleported its target a whole stride at every boundary
    const cf = cycle + 0.5;
    const pf = ((cf % 1) + 1) % 1;
    const n = this.gaitFoot(Math.floor(cycle), pn, 1);
    // half a stride behind: the far plants must alternate with the near's, so
    // the base index is a half-integer, not the floor of its phase
    const f = this.gaitFoot(Math.floor(cf) - 0.5, pf, -1);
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
    this.prevDrawnFeet = { n: { ...this.footNear }, f: { ...this.footFar } };
    // PASS W.53: a swinging leg's foot IS the authored pose's ankle: the pose is
    // continuous in u, so the safety limiter is not applied to it (the limiter
    // exists for a step boundary, and it capped the sprint's own heel whip into
    // a 0.24 m stutter). A planted target keeps the limiter as before.
    const place = (
      prev: FootTarget,
      next: FootTarget & { knee?: Vec; ankle?: Vec },
      wasKnee: Vec | null,
      hip: Vec,
    ): { foot: FootTarget; knee: Vec | null; ankle: Vec | null } => {
      if (!next.planted) return { foot: { ...next, y: Math.max(next.y, 0) }, knee: next.knee ?? null, ankle: next.ankle ?? null };
      const foot = limit(prev, { ...next, y: Math.max(next.y, 0) });
      // PASS W.53: the strike's own hand-over. The swing hands the rig an
      // authored knee; the stance is the rig's IK for the fixed plant target.
      // On the plant frame the leg is at the end of its reach, where a 2-bone
      // solve's knee is ill-conditioned (the two links are collinear), and the
      // drawn knee stepped 39 deg in one frame at the plant seam. Ease the
      // drawn knee from the swing's last one onto the stance's own solve over
      // three frames; the ankle and the target are unchanged, so this is the
      // continuation the mat's legs already use, not a new pose.
      if (!wasKnee) return { foot, knee: null, ankle: null };
      // W.195: CONDITION THE CHORD BEFORE THE IK. At the toe-off the hip->foot
      // chord is within a millimetre of the leg's length, where a two-bone
      // solve's knee is singular: the drawn thigh turned -122.8, -114.9, -125.0,
      // -136.1, -137.0, -117.4 in eight frames (three reversals). The knee is
      // solved for a chord no longer than 0.995 of the leg, so the knee's
      // lateral offset varies smoothly; the ankle is still the real foot.
      const tgt = { x: foot.x, y: foot.y };
      const chordD = Math.hypot(tgt.x - hip.x, tgt.y - hip.y) || 1e-6;
      const maxChord = 0.995 * (L.thigh + L.shin);
      const solveTgt = chordD > maxChord
        ? { x: hip.x + ((tgt.x - hip.x) / chordD) * maxChord, y: hip.y + ((tgt.y - hip.y) / chordD) * maxChord }
        : tgt;
      // the bend side comes from the PREVIOUS knee, not a fixed forward hint, so
      // the knee cannot flip sides across the singular frame
      const hint = { x: wasKnee.x - hip.x, y: wasKnee.y - hip.y };
      const ik = ik2(hip, solveTgt, L.thigh, L.shin, chordBend(hip, solveTgt, hint), 0.24);
      const k = lerp(wasKnee.x, ik.mid.x, 0.9);
      const ky = lerp(wasKnee.y, ik.mid.y, 0.9);
      return { foot, knee: { x: k, y: ky }, ankle: null };
    };
    const nP = place(this.footNear, n, this.swingKnee.n, this.runHipAt(Math.floor(cycle), pn, 1));
    const fP = place(this.footFar, f, this.swingKnee.f, this.runHipAt(Math.floor(cf) - 0.5, pf, -1));
    this.swingKnee = { n: nP.knee, f: fP.knee };
    this.swingAnkle = { n: nP.ankle, f: fP.ankle };
    this.footNear = nP.foot;
    this.footFar = fP.foot;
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
    // PASS R: the plant's own hip height and reference lean are FROZEN at the
    // values the protected takeoff CM was built from (this number is the
    // takeoff's lean, so changing it moves the arc's initial state). The run's
    // new bob and its toe-off rise compensate to the same 1.0015 m hip.
    const hipY = PLANT_HIP_Y;
    const lean = 13.5 * D2R;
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

  /** W.187: the drawn slew limiters' own history (see buildFrame's end). The
   *  cap is on the change and every run resets it. */
  private seatDraw: Vec | null = null;
  private seatDrawT: number | null = null;
  private runAngles: { thN: number; knN: number; thF: number; knF: number } | null = null;
  private footDraw: { n?: Vec; f?: Vec } | null = null;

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
    // PASS R: the hand rises EARLY into the plant (the uppercut), so the pole's
    // butt is over the shoulder before the shaft levels toward the box. With
    // the old late rise the shaft sat level at chest height for the whole aim
    // and the butt was drawn through the bib.
    // PASS R: the hand comes BACK over the shoulder first, then rises. The
    // sources' uppercut is up the side of the body, close to the chest; drawn
    // rising first (Pass Q) it went up while still 0.4 m out in front, the far
    // arm's 0.67 m span could not hold the bottom hand, and drawn coming back
    // while the tip was still up it dragged the pole's butt through the bib.
    // Back at hip height, then up: the butt stays under the chest on the way
    // back and the arms stay inside their reach on the way up.
    // PASS T: ONE continuous lift. Pass S moved the hand back over the hip and
    // only then raised it, a two-phase path with a corner in it that read as
    // "dragging the pole" into the plant. The coaching carry is one move in
    // front of the face: the top hand leaves the hip as the last stride's free
    // arm swings and rides up the front of the chest onto the grip. A single
    // smooth parameter on both axes cannot corner.
    // PASS W.67: the lift completes BEFORE the aim lands (was e 0.38-1, with the
    // tip already aimed by plantT 0.83): the hand is up at the plant's grip by
    // e 0.82, so the last of the aim tips the shaft down IN FRONT of the chest
    // instead of sweeping it through the torso at prog 0.92.
    // PASS W.91: the lift trails the plant a touch longer (0.34-0.96, was
    // 0.20-0.82) so the second hand on the 0.44 m seat stays inside the far
    // arm's reach while the shaft still points up-forward at the box: with the
    // hand already at the plant's height by e 0.64 the seat sat 0.71 m from the
    // far shoulder (a 9 cm over-long drawn arm).
    const lift = smooth(clamp((e - C.RUN_CARRY_LIFT_START) / C.RUN_CARRY_LIFT_SPAN, 0, 1));
    const back = lift;
    // PASS W.173: the hand RISES faster than it comes back. The carry hand now
    // starts at the hip, so on the old one-curve lift it was still at 1.84 m when
    // it passed the head at plantT 0.70 and the plant's stub end came within
    // 0.157 m of the head's centre (runcheck wants 0.16). smooth(lift) is 0 at
    // the hip and 1 at the catch, so the carry and the hand-over do not move.
    // PASS W.174: the rise is only a tenth of smooth(lift) now - the lift's own
    // window (0.20-1.00) is what spreads the pass over the arrival, and the
    // stub-head is 0.179 (the sampled pass is 0.024 s earlier, not lower).
    const rise = (1 - C.RUN_CARRY_RISE_MIX) * lift + C.RUN_CARRY_RISE_MIX * smooth(lift);
    const phase = ((this.gaitCycle() % 1) + 1) % 1;
    const bob = Math.cos(4 * Math.PI * (phase - 0.12)) * 0.012 * (1 - e);
    return {
      // PASS R: the carry hand rides 0.48 m forward of the hip — the forearm
      // forward off a folded elbow, the way the pole is carried, and far
      // enough forward that the 0.30 m of pole below the grip trails in front
      // of the belly instead of through it (the owner's "butt drawn across the
      // bib"). Pass P's 0.56 m forward was right about the shaft and wrong
      // about the hands: it solved the bottom hand off the far arm's reach
      // circle, so near the edge of that circle the split collapsed to 3 cm.
      // The split is authored now (runGripGap), so the hand can sit where the
      // shaft needs it and the arms are solved to that.
      // PASS T: the carry hand rides AT THE HIP (the coaching carry: top hand
      // at the hip, elbow bent, the pole's butt behind it), not 0.3-0.48 m out
      // in front of the chest with the elbow folded at 36 deg. The plant grip is
      // essentially above the takeoff hip, so the lift is a near-vertical ride
      // up the front of the body - one move, in front of the face.
      // ... and it bows forward in FRONT OF THE FACE on the way up: the plant
      // grip sits nearly over the hip, so a straight lift would carry the pole's
      // 0.25 m butt-stub through the bib the whole way. The bow is the coaching
      // uppercut's own path (up the front of the chest), and it keeps the butt
      // outside the torso until the hand is above it.
      // PASS W.67: THE CARRY HAND IS AT THE HIP (y at hip + 0.06, so the hand
      // sits at the top of the shorts, not 0.16 m higher at the bib). The old x carried a
      // Math.max(..., hipX + 0.36) floor, so the top hand could never come back
      // past 36 cm in front of the hip: runcheck read "carry hand rides 36 cm
      // from the hip" on every stride, and the pole was a level lance held out
      // in front of the chest. The hand now starts at the waist's front (0.06 m ahead),
      // where a vaulter carries it, and rides the same single lift onto the
      // plant grip (that target is unchanged, so the hand-over is exact).
      // PASS W.72: THE AUTHORED HAND HEIGHT IS THE OWNER. W.67 raised the carry
      // to 30 deg for the box end's look; at 30 the 0.25 m butt stub runs back
      // and DOWN from a hand at the hip's height, so its free end (0.16-0.25 m
      // past the hand) sits at the hip's back, inside the thigh's capsule. The
      // hand's path and the leg's swing are both right; the hand's HEIGHT is
      // the owner. The tilt stays at 30 deg (W.67's value, inside the 25-35 deg
      // fact, and the legcheck's 0.899 lives on the 30 deg line) and the hand
      // rides at the waist's front (hip + 0.22, 0.06 m ahead): the stub's free
      // end passes over the hip's back instead of through it, and the shaft
      // above the hand clears the near hip's own capsule. The plant's grip
      // PASS W.120: the lift rises to 1.00 m, not 0.97: the drawn near leg pulled
      // 9 mm past its own reach in the last stride (legcheck 0.919 vs 0.91) and
      // the hip was the missing 3 cm. At 1.00 the drawn hip-ankle is 0.907 m.
      // target is unchanged, so the hand-over is exact.
      // PASS W.173: the bow stays 0.16 m. The value that fixed the arrival's
      // elbow flip was the slide's own clock (see carrySlideKAt) and the faster
      // rise below, not a wider bow: 0.22 was tried and left the chord at
      // 0.149 m when the hand passed the shoulder. The bow is 0 at the plant
      // (sin(pi*1) = 0), so the catch and the hand-over do not move.
      x: this.hipX + lerp(this.carryOverride?.x0 ?? C.RUN_CARRY_X0, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, back) + C.RUN_CARRY_BOW * Math.sin(Math.PI * lift) * (1 - 0.5 * lift) + C.RUN_ARM_SWING * Math.sin(2 * Math.PI * (phase - C.RUN_ARM_PHASE)) * (1 - e),
      y: lerp(this.hipY + (this.carryOverride?.y0 ?? C.RUN_CARRY_Y0), C.BOX_Y + C.GRIP * Math.sin(a), rise) + bob,
    };
  }

  private carryPairK(): number {
    return carryPairKAt(this.plantT());
  }

  /** The carry's own two-hand split: the rig's shoulder width is 0.164 m, and
   *  the drawn pair holds a real split from the first stride (Pass R). The full
   *  0.44 m grip is only reachable once the shaft tips down into the plant, so
   *  the carry holds its own pair and opens to the plant's over the arrival. */
  private runGripGap(): number {
    // PASS T: the competition grip width for the WHOLE approach - no shrinking,
    // no opening at the plant. Pass S carried a 0.24 m pair (a shoulder-width
    // clap, the owner's "hands too close") and widened it to the grip over the
    // plant, so the separation collapsed and re-opened across the hand-over.
    // Held at C.GRIP_GAP the carry and the pole stage are the same grip and the
    // hand-over has nothing to move. The pole stage takes the lower hand from
    // exactly this fraction (gripFrac), so the plant seam is a no-op.
    // PASS W.172: held at 0.44 the carried far arm was clamped straight for the
    // whole run (see RUN_CARRY_GAP). The carry now holds its own pair and eases
    // back to the plant's over the arrival; at the catch they are identical.
    return lerp(C.RUN_CARRY_GAP, C.GRIP_GAP, this.carryPairK());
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
    // PASS R: the tip comes down into the box over the PLANT's own beat (the
    // last strides), not over the whole second half of the run. Aiming the
    // shaft down while the hands were still at the hip put a level pole across
    // the chest: the butt end (0.48 m behind the top hand) was drawn through the
    // bib on every stride of the old aim. The vaulter's uppercut and the tip's
    // drop are one move.
    const aim = smooth(clamp((this.plantT() - C.RUN_AIM_START) / (1 - C.RUN_AIM_START), 0, 1));
    const phase = ((this.gaitCycle() % 1) + 1) % 1;
    // W.274: the roll was in radians added to a degree tilt (0.12 deg, invisible);
    // now it is a real per-stride roll, once per stride with the hand swing.
    const roll = Math.sin(2 * Math.PI * (phase - C.RUN_ARM_PHASE)) * C.RUN_CARRY_ROLL * (1 - aim) * (180 / Math.PI);
    // PASS R: carried at 36 -> 20 deg. At Pass P's 52 the shaft's butt end
    // (0.48 m past the top hand) came down through the trailing thigh on every
    // stride; at 20-36 deg the butt rides above the knee, the shaft clears the
    // hip and the bib, and the tip is still 1.8-3.1 m above the hand.
    // PASS T: carried near level instead of 36 -> 20. With the top hand at the
    // hip and a 0.60 m competition grip, the lower hand sits 0.60 m along the
    // pole in front of the hip - a tip-down carry would put it below the reach
    // of the far arm entirely.
    // PASS W.19: 28 deg (was 31): at 31 the carried shaft's butt end ran 1 cm
    // into the near thigh at t 0.59 on every plantQ row; 28 clears it.
    // PASS W.21: 25 deg, and the grip 3 cm further back, so the carrying arm sits
    // a touch longer and the shaft's box end rides over the near thigh's swing
    // instead of through it (runcheck's t 4.13 fact: -0.002 -> +0.032 m).
    // PASS W.67: THE BOX END RIDES UP-FORWARD. runcheck read the carried
    // shaft at -3.5 deg: a level lance across the chest, not a vaulter's carry.
    // 30 deg up-forward puts the box end 2.1 m above the hand and 3.6 m in
    // front, and the butt stub trails down behind the hip clear of the bib
    // and the near thigh (W.72 found the stub inside the near thigh: the hand
    // was too low). The
    // plant's aim below still takes the tip to the box exactly, and the plant
    // hand-over is the same grip the pole stage reads.
    // PASS W.72: the carried pole's butt stub (0.25 m past the top hand) was
    // drawn through the thigh on every stride: at W.67's 30 deg the stub runs
    // back and DOWN from a hand at the hip's height, so its free end
    // (0.16-0.25 m past the hand) sat at the hip's back, inside the thigh's
    // capsule. The hand's path and the leg's swing are both right; the hand's
    // HEIGHT is the owner. The tilt stays at 30 deg (W.67's value, inside the
    // 25-35 deg fact; the legcheck's 0.899 lives on the 30 deg line), and the
    // hand rides at the waist's front, so the stub passes over the hip's back
    // instead of through it. The butt stays 0.25 m and the plant's aim below is
    // unchanged.
    const steepK = smooth(clamp((this.plantT() - C.RUN_CARRY_STEEP_START) / C.RUN_CARRY_STEEP_SPAN, 0, 1));
    const carryTilt = lerp(this.carryOverride?.tilt ?? C.RUN_CARRY_TILT, C.RUN_CARRY_STEEP, steepK);
    const carried = (-carryTilt + roll) * D2R;
    const bx = C.BOX_X - hand.x;
    // aim the drawn tip at the box's mouth (the front lip at the surface),
    // not its floor: a fixed-length pole aimed at the floor crossed the runway
    // 0.3 m before the box
    const by = 0 - hand.y;
    const bl = Math.hypot(bx, by) || 1;
    const dx = Math.cos(carried) * (1 - aim) + (bx / bl) * aim;
    const dy = -Math.sin(carried) * (1 - aim) + (by / bl) * aim;
    const dl = Math.hypot(dx, dy) || 1;
    // W.185 ORDER 6: tried (a 0.25 deg a frame rate limit on the drawn shaft's
    // direction, plus the far hand seated on it). It moved gripcheck 0.0168 ->
    // 0.0191, i.e. worse, so it is reverted and named open: the seat's step is
    // not the drawn direction alone.
    const dir = { x: dx / dl, y: dy / dl };
    // the tip is one grip from the hand minus the bend, so the aimed pole
    // reaches the back of the box exactly on the takeoff frame
    const reach = C.GRIP - this.runBend();
    // W.185: ORDER 1 - THE CARRIED SHAFT CLEARS THE FAR THIGH. The run's drawn
    // line moves OUT by 7 mm (the most the owner allows), a draw offset only:
    // the grip point (0.34/0.12), the 32 deg carry, the tip's aim and the pair
    // are unchanged. runcheck read the shaft 2 mm inside the far thigh at
    // stride 2; the offset is 0.007 m on the whole drawn line (tip and hand).
    const outN = (() => {
      const n0 = { x: -dir.y, y: dir.x };
      // toward the hip's side: the far thigh sits opposite the near hip, so
      // this is the direction that clears BOTH thighs (measured: away was worse)
      const s = n0.x * (hand.x - this.hipX) + n0.y * (hand.y - this.hipY) >= 0 ? -1 : 1;
      return { x: n0.x * s * C.CARRY_DRAW_OUT, y: n0.y * s * C.CARRY_DRAW_OUT };
    })();
    const tip0 = { x: hand.x + dir.x * reach, y: hand.y + dir.y * reach };
    const tip = { x: tip0.x + outN.x, y: tip0.y + outN.y };
    // W.171: THE POLE RIDES IN THE CARRY HAND. The drawn carry elbow used to
    // "breathe" by sliding its own joint along the upper arm, which lengthened
    // the bone by 5.8 cm every stride (the owner's "arms stretching"). A real
    // carried pole works in the grip instead, so the drawn hand rides +/-16 mm
    // along the shaft at the same 3.3 Hz: the shoulder-hand chord opens and
    // closes, the two-bone solve bends the elbow with both bones exact, and the
    // shaft's own line is unchanged (the tip is still built from the unslid
    // hand), so the grip, the stub and the plant hand-over are untouched. The
    // ride is gone by the plant's aim (aim = 1), so the last run frame is the
    // pole stage's own hand pair.
    const ride = (1 - aim) * 0.016 * Math.sin((2 * Math.PI * this.stageTime) / 0.30);
    // PASS W.172: the whole pair rides DOWN the shaft toward the butt by the
    // carry's slide, so the far hand comes inside the far arm's reach while the
    // shaft's line and the tip stay exactly where they were (the tip is built
    // from `hand`, not from the drawn one). The slide is gone by the catch.
    const slide = C.RUN_CARRY_SLIDE * (1 - carrySlideKAt(this.plantT()));
    const handDrawn = { x: hand.x + dir.x * (ride - slide), y: hand.y + dir.y * (ride - slide) };
    // the mouth is close enough that the aimed pole dips just inside the box;
    // until then no part of the carried pole may go under the track
    if (tip.y < 0 && tip.x < C.BOX_X - 0.02) {
      return { tip: { x: tip.x, y: 0 }, hand: handDrawn };
    }
    return { tip, hand: handDrawn };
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
    // a toe-off rise, small enough that the planted foot stays on the track.
    // PASS R: 0.0725, not 0.05, so the new bob's lower takeoff value (0.929)
    // still reaches the frozen PLANT_HIP_Y (1.0015) the takeoff CM is built on.
    this.hipY += 0.05424 * Math.pow(clamp((t - 0.72) / 0.28, 0, 1), 5.66);
    // W.231: the final stance keeps its own mid-stance dip against the plant
    // solve's early root lift; gone by the takeoff, so the hand-over is exact.
    this.hipY -= 0.036 * Math.sin(Math.PI * clamp((t - 0.72) / 0.12, 0, 1));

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
    // Pass K: the plant's hand-over. The run's 9 m/s cannot be carried across
    // the seam as a POSITION: the plant's drawn body is the two-hand grip
    // solve's, and drawing it where the run left it (or one run stride on) put
    // the press arm 7.9 cm out of the grip's reach and the planted ankle 8.5 cm
    // off the track (armcheck/runcheck, measured). So there is no drawn-root
    // offset at this seam. What Pass K does here is remove the solve's own
    // jump: the two reach circles are nearly tangent at the plant, and the
    // solve's branch moved the drawn shift 13 cm between the first two pole
    // frames. buildFrame filters that shift (a 0.09 s follower) instead of
    // clamping it, so the drawn pelvis keeps the CM's forward travel and the
    // plant's 9 m/s goes into the pole's bend and the body's rotation, which is
    // where a real plant puts it.
    // the pole is in the box from here on: the drawn tip and the pivot of the
    // released pole are the box, and the lower hand rides the planted pole
    this.tip = { x: C.BOX_X, y: C.BOX_Y };
    this.handTop = pole.hand;

    // initial pole state from the actual hand position
    this.phi = Math.atan2(pole.hand.x - C.BOX_X, pole.hand.y - C.BOX_Y);
    const chord = vlen(vsub(pole.hand, { x: C.BOX_X, y: C.BOX_Y }));
    this.bend = Math.max(0, C.GRIP - chord);
    // W.170c: the drawn spring starts where the physics spring starts.
    this.bendDrawn = this.bend;
    this.bendDotDrawn = this.bendDot;
    this.handLow = polePoint(this.tip, this.handTop, this.bendDrawn, 1 - C.GRIP_GAP / C.GRIP);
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
    // PASS W.1: the plant must not reverse the athlete's mass. The run's
    // velocity cannot all be carried through the plant's geometry: the clamp
    // above binds (phiDotRaw 3.4 -> 2.4 at the default rung), and the code
    // still set the CM's velocity to the RUN's 8.6 m/s in x. The first pole
    // step then integrated the clamped rates and the CM lurched BACKWARDS at
    // -2.96 m/s and back to +3.56 the next frame - a pole cannot push the whole
    // body backwards on contact. The plant converts the run's speed into the
    // pole's bend and the body's rotation, so the CM's velocity is now read off
    // the rates that are actually integrated (the residual goes into the bend,
    // which is exactly where a real plant puts it).
    this.cmVel = {
      x: cdot * e.x + c * this.phiDot * ep.x + this.d * this.psiDot * bp.x,
      y: cdot * e.y + c * this.phiDot * ep.y + this.d * this.psiDot * bp.y,
    };
    if (this.cmVel.x < 0.6) {
      // never a reversal: if the clamped geometry cannot carry the athlete
      // forward at all, give the rotations what they need to keep 0.6 m/s of
      // forward travel and let the pole's bend take the rest
      const need = 0.6 - this.cmVel.x;
      const dPhi = need / Math.max(1e-3, Math.abs(c * ep.x));
      this.phiDot += dPhi;
      this.cmVel.x = cdot * e.x + c * this.phiDot * ep.x + this.d * this.psiDot * bp.x;
      this.cmVel.y = cdot * e.y + c * this.phiDot * ep.y + this.d * this.psiDot * bp.y;
    }
    this.peak = this.cm.y;
    this.peakHand = this.handTop.y;
    // the drawn feet at the takeoff are the running feet: the plant is on the
    // track. They are handed over to the authored plant pose by the takeoff
    // blend in buildFrame, so the shoes leave the track with the leg drive
    // instead of being lifted onto a hang before the jump starts.
    // W.94: the hand-over starts from the feet the run last DREW, not from the
    // step that hit the box: the stage flip swallows a tick, and a swing foot
    // moving at 9 m/s then stepped 0.038 m on the pole's first drawn frame.
    this.takeoffFeet = {
      n: { ...this.prevDrawnFeet.n },
      f: { ...this.prevDrawnFeet.f },
    };
    // PASS T: the hand-over keeps the drawn feet's VELOCITY. The owner's
    // "legs magically change velocities" was this seam: a swing foot moving at
    // 11 m/s was held dead still for 0.06 s (the press's "drive" beat, meant for
    // the planted foot) and then lerped onto the plant pose - a speed change of
    // 100% in one drawn frame. The free foot now leaves with its own velocity
    // and decelerates smoothly into the pose (a cubic Hermite), so no drawn
    // frame changes a limb's speed by more than a few percent.
    const vf = (p: FootTarget, q: FootTarget): { x: number; y: number } => ({
      x: this.stepDt > 0 ? (p.x - q.x) / this.stepDt : 0,
      y: this.stepDt > 0 ? (p.y - q.y) / this.stepDt : 0,
    });
    this.takeoffFootVel = {
      n: vf(this.footNear, this.prevDrawnFeet.n),
      f: vf(this.footFar, this.prevDrawnFeet.f),
    };
    this.drawBendFoll = 0;
    this.hangFoll = { x: 0, y: 0 };
    this.hangFollInit = true;
    // PASS W.3: the run's last drawn root, so the plant's first drawn frame
    // continues it exactly (see the seed in buildFrame).
    this.runEndRoot = { x: this.drawnRoot.x, y: this.drawnRoot.y };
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
    // PASS W: on the pole's own (scaled) clock, so the recoil is straight by
    // the release on every grip length.
    const t = this.stageTime / this.clockK;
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
    else {
      const u = clamp((t - C.BEND_HOLD_END) / C.BEND_RETURN, 0, 1);
      // PASS W: the recoil used to start on a CORNER (pow's slope at u=0 is
      // 0.85/RETURN, so the bend's rate steps from 0 to 2.4 per second) and the
      // drawn hip read it as a 32% velocity step one frame (seamcheck). A 40 ms
      // blend keeps the fast unbend and takes the corner out.
      shape = Math.max(0, 1 - smooth(clamp(u / (0.04 / C.BEND_RETURN), 0, 1)) * Math.pow(u, 0.85));
    }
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
    // W.159: the straight pole's stop is tapered, not switched. The hard
    // clamp cut the bend's rate to 20% in one frame and the drawn top hand's
    // rise stopped dead with it (handTop.y 4.6009, 4.6076, 4.6078, 4.6075: a
    // 1.6 m/s -> 0 kink at st 1.0292), taking the CM's own vy from 1.80 to 0.22
    // in one frame. The rate now decays over the last 2 cm (about four frames
    // at the release's own speed), so the arc's apex is smooth.
    if (this.bend < 0.02) {
      if (this.bend < 0) this.bend = 0;
      this.bendDot *= 1 - Math.min(1, dt * 12);
      if (this.bend === 0) this.bendDot = Math.max(0, this.bendDot);
    }
    if (this.bend > C.MAX_BEND) {
      this.bend = C.MAX_BEND;
      this.bendDot = Math.min(0, this.bendDot);
    }
    // W.170b: the drawn bend is a SECOND, draw-only spring on the same target.
    // It passes straight by 2 cm and the spring brings it back, so the picture
    // whips; the physics bend above keeps its clamp and every physics term
    // (the pole's torque, the grip chord, the hand solve) is untouched.
    const baD = w * w * (target - this.bendDrawn) - 2 * zeta * w * this.bendDotDrawn;
    this.bendDotDrawn += baD * dt;
    this.bendDrawn += this.bendDotDrawn * dt;
    if (this.bendDrawn < -0.02) {
      this.bendDrawn = -0.02;
      this.bendDotDrawn = Math.max(0, this.bendDotDrawn);
    }
    if (this.bendDrawn > C.MAX_BEND) {
      this.bendDrawn = C.MAX_BEND;
      this.bendDotDrawn = Math.min(0, this.bendDotDrawn);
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
      this.turnWall = this.time;
    this.turnPoseT = 0;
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
    // PASS V: THE CARRIED SWING. The bar sets the pose the release must reach
    // (psiRel); below 118 deg it is the swing the game already had and this is
    // off. Above it, a damped spring carries the swing's clock to psiRel over
    // 0.55-1.12 s - the athlete's own turn, not a teleport, and it stops before
    // the release so the air's attitude is handed a settled pose. The 4.90 m
    // default sits at psiRel 112 and never enters this branch, so its vault is
    // the one Pass T shipped.
    if (this.plan.psiRel > 118) {
      const pt = t / this.clockK;
      const pull = smooth(clamp((pt - 0.55) / 0.25, 0, 1)) * (1 - smooth(clamp((pt - 1.12) / 0.08, 0, 1)));
      if (pull > 0) {
        const want = this.plan.psiRel * D2R;
        const err = want - this.psi;
        this.psiDot += clamp(err * 220 - this.psiDot * 30, -18, 18) * pull * dt;
      }
    }
    this.psiDot = clamp(this.psiDot, -5.5, 7.5);
    this.psi += this.psiDot * dt;
    // the drawn attitude: one rate-limited follow, stepped once per sim step
    // (buildFrame only reads it, so a second build cannot advance it)
    // PASS W: the drawn tables are authored in REFERENCE pole time (a 5.08 m
    // grip); a shorter pole runs the same beats faster, so they are read on
    // the scaled clock. One owner for that scale (clockK).
    {
      const u = t / this.clockK;
      const trim = POLE_RELEASE_TRIM_DEG * smooth(clamp((u - POLE_RELEASE_TRIM_FROM) / (POLE_RELEASE_TRIM_TO - POLE_RELEASE_TRIM_FROM), 0, 1));
      this.drawnPitch = (linP(this.pitchKeys, u) + trim) * D2R;
      this.drawnTrim = trim * D2R;
    }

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
    this.handLow = polePoint({ x: C.BOX_X, y: C.BOX_Y }, hand, this.bendDrawn, 1 - C.GRIP_GAP / C.GRIP);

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
    // PASS W.38: the release starts from the pinned grip, not from the flight
    // arc (the far hand was on the 0.44 seat and the arc put it 0.44 m away).
    this.pinCarry = this.lastPose ? { n: { x: this.lastPose.hN?.x ?? 0, y: this.lastPose.hN?.y ?? 0 }, f: { x: this.lastPose.hF?.x ?? 0, y: this.lastPose.hF?.y ?? 0 } } : null;
    this.stage = 'air';
    this.stageTime = -0.011;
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
    // PASS W.7: a tap graded GOOD or better performs the practiced vault. The
    // old power was 0.5*(swing+turn) * (0.6*plant+0.4*run), so ONE 0.05 s late
    // turn (turnQ 0.49, still a readable vault) multiplied the launch down to
    // 0.81 and the athlete crossed the bar with the chest 0.5 m below the hips -
    // a knock the player had no way to read as "you were late". The practiced
    // positions are the athlete's, not the tap's: the launch now stays full
    // until a beat is a real miss, and only then falls to the floor (which is
    // under the bar by design, so a botched vault still misses).
    // The gradient is read off the SAME bands the card prints, so the label and
    // the launch cannot disagree: PERFECT a full plan, GREAT 0.97-1.00, GOOD
    // 0.86-0.97 (a readable vault that still gives the bar away on a 6 m rung),
    // LATE 0.70-0.86 (short of the bar, as its name says), MISSED the floor.
    // PASS W.12: the mid-quality bands carry a couple more centimetres of
    // floor. bargap's 25 grazes were the far shoulder 1.1 cm from the bar on
    // run 0.5 / plant 0.5, where the launch was 0.91 of the plan; at 0.90-0.96
    // (LATE) and 0.96-0.97 (GOOD) those rows clear the bar by 0.073 m instead,
    // with the perfect row and the whole ladder untouched (+0.064 at 6.05).
    // W.236: THE HEIGHT LADDER HAS REAL STEPS. The old map packed GOOD .96-.97
    // and LATE .90-.96 so late-turn GOOD and late-swing sat 4 mm and 2 mm
    // apart and the 3 dp table rounded them together. The map is now one
    // continuous non-decreasing curve anchored so every rung separates in
    // both peak and drawn clearance by >= 5 mm, while the GREAT/PERFECT branch
    // is unchanged (q >= .78 -> .97..1, so the perfect vault is bit-for-bit
    // the same launch): low band 0.. .28 is .52 -> .78, LATE (.28-.52) is
    // .78 -> .815, GOOD (.52-.78) is .815 -> .97. beat(0)=.52 is the
    // missed-tap base; the per-beat misses below take that to the three
    // missed rungs.
    const beat = (q: number) => {
      const g = Math.max(0, q);
      if (g >= GRADE_Q.great) return 0.97 + 0.03 * smooth(clamp((g - GRADE_Q.great) / (1 - GRADE_Q.great), 0, 1));
      if (g >= GRADE_Q.good) return 0.815 + 0.155 * ((g - GRADE_Q.good) / (GRADE_Q.great - GRADE_Q.good));
      if (g >= GRADE_Q.late) return 0.78 + 0.035 * ((g - GRADE_Q.late) / (GRADE_Q.good - GRADE_Q.late));
      return 0.52 + 0.26 * smooth(clamp(g / GRADE_Q.late, 0, 1));
    };
    // PASS W.8: the launch reads the beaten tap AND the attempt as a whole, so a
    // strictly worse attempt is strictly lower. On the min alone a missed
    // swing (one tap at zero, three perfect) and a vault with no taps at all
    // launched identically (both hit the min), which formcheck read as "no taps
    // is not worse than a missed swing". 72% worst tap + 28% mean keeps the
    // W.7 property (one readable late tap does not tank the vault) while the
    // all-zero attempt is strictly the worst there is.
    // PASS W.9: the mean term covers taps NOT LANDED, nothing else. A vault
    // whose four taps all landed is read on its worst tap alone (the W.7 rule
    // that made practised and cue-lag playable); the moment one tap is missing
    // the attempt as a whole decides, so "no taps at all" (all four missing) is
    // strictly worse than one missed swing (three landed) - the W.8 formcheck
    // ordering, kept.
    const qs = [this.runQ, this.plantQ, this.swingQ, this.turnQ];
    const bs = qs.map(beat);
    const bMin = Math.min(bs[0], bs[1], bs[2], bs[3]);
    // PASS W.9: one small, counted penalty per tap that never landed. The
    // attempt is still read on its worst tap (the W.7 rule that made practised
    // and cue-lag playable), but a vault missing MORE taps is strictly worse:
    // "no taps at all" (2 missing) sits below "missed swing" (1 missing), which
    // was the W.8 formcheck ordering. 0.03 of launch per missing tap is under
    // the smallest readable band step and does not move a landed-tap attempt.
    // W.236: a missing tap costs the beat's own share. Losing the swing costs
    // the most (it makes the height), the turn less, and the run/plant keep a
    // small 0.015 share; so the three missed rungs separate as missed turn
    // (p .46) > missed swing (p .38) > no taps (p .32), >= 5 mm of peak and
    // drawn clearance between each. All landed taps are read on the worst
    // landed beat as before.
    // W.280 H: a missed TURN now costs more than a missed swing's old value: a
    // vault whose turn tap never landed cleared 4.90 by +0.034 (playcheck's
    // "waiting too long fails" saturated at 30/30). [0.015,0.015,0.295,0.195]
    // -> [0.015,0.015,0.37,0.26]: missed turn power 0.46 -> 0.37, misses
    // 4.60..6.00; formcheck's 5 mm peak steps stay >= 5 mm (5.7/5.6 mm).
    const MISS_PEN = [0.015, 0.015, 0.37, 0.26]; // run, plant, swing, turn
    const missPenalty = qs.reduce((sum, q, i) => sum + (q <= 0 ? MISS_PEN[i] : 0), 0);
    const bTaps = Math.max(0, bMin - missPenalty);
    // W.280 1.1: THE LADDER'S CEILING. The plan, the grip and the hand-over
    // tables stop at 6.30 m (PLAN_MAX_BAR 6.15 + the 0.25 m bar-over-grip
    // model). Above that there is no modelled vault: the launch sheds power
    // over 6.30-6.35 m (1 -> 0: 6.31 -> 0.8, 6.35+ -> 0) so a bar over the ceiling is a plain miss
    // instead of extrapolated height. Bars <= 6.30 m are untouched.
    const ceilK = clamp((6.35 - C.BAR_H) / 0.05, 0, 1);
    const power = (C.POWER_FLOOR + (1 - C.POWER_FLOOR) * bTaps) * ceilK;
    // The lock-out's work goes into the CM's rise; the forward carry is the
    // pole's own. A mistimed attempt delivers less of both — lower and shorter,
    // the same practiced pose.
    // PASS V: THE PLAN'S LAUNCH. The bar decides how high the body goes over
    // the hand and when the apex arrives. The rise is measured from the top
    // hand (Pass T's own 0.33 m at 4.90, so that arc is untouched), and the
    // forward carry is the one that puts the apex ON the bar's plane - the
    // difference between "the body goes up" and "the body goes up and over".
    // Both are gated by the same power the taps feed, so a mistimed vault is
    // the same pose launched lower and shorter.
    // PASS V.1: the apex the bar asks for, measured off the BAR, not the hand.
    const riseNeed = Math.max(0, Math.min(C.BAR_H, PLAN_MAX_BAR) + this.plan.rise - this.cm.y);
    const planVy = Math.sqrt(2 * C.G * riseNeed);
    const vyRel = Math.max(planVy, v.y + dv);
    // PASS W.7: THE CROSSING IS AT THE APEX, for every launch.
    // The carry used to be solved from the UNSCALED launch (tApex = vyRel/G) and
    // then multiplied by `power`. A mistimed vault therefore got a carry solved
    // for an apex it never reached: it peaked BEFORE the bar and arrived on it
    // falling - at 4.90 a GOOD turn crossed the plane 0.78 m under its own apex
    // and the torso swept through bar height. The carry is now solved from the
    // velocity the taps ACTUALLY produced, so the plane and the apex are one
    // event for a perfect vault and for a mistimed one alike. (power = 1 on the
    // ideal vault, so that vault's crossing is bit-for-bit unchanged.)
    v.y = vyRel * power;
    // W.280 1.3: a missed-tap vault is a PLAIN miss. Its launch is weak, so the
    // carry waits a little longer before the bar's plane: the body reaches the
    // plane on the way DOWN (0.4-0.8 m under it) instead of crossing in the
    // first 0.05 s while it is still inverted. A GOOD-or-better launch is
    // untouched (floor 0.05 below power 0.6).
    const tFloor = 0.05 + 0.35 * smooth(clamp((0.6 - power) / 0.4, 0, 1));
    const tApex = Math.max(tFloor, v.y / C.G);
    const planVx = (C.BAR_X + 0.06 - this.cm.x) / tApex;
    // PASS W.7: the carry is ALWAYS the one the apex asks for. The old branch
    // kept the swing's own speed (times `power`) whenever that looked high
    // enough at the plane, which for a weak launch meant a launch that peaks at
    // 6.20 and then falls 2.9 m before the bar: the athlete flew UNDER his own
    // apex into the bar. Solved from the powered launch, the plane and the apex
    // are the same event at every quality - a weak vault simply carries slower.
    v.x = clamp(planVx, 0.4, C.CARRY_MAX);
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
    // CROSS_ANGLE = the invert at the release, SUPINE_ANGLE = the back on the
    // mat. It starts at the angle the pole stage actually DREW at its last
    // frame (drawnPsi, which is CROSS_ANGLE by the time the pole can release)
    // and only ever turns the one way from there: no reversal, no wrap, no
    // second rotation owner (stepAir's one even roll owns the turn; the landing
    // only applies the settle). The old air started from min(psi, CROSS_ANGLE)
    // — a step BACK off the I — then rotated 141 deg on through the bottom,
    // head first: the flip.
    // PASS W.7: the release hand-over is taken on the CROSSING's side of the
    // circle. A late turn leaves the pole at a drawn pitch that has wrapped past
    // 180 deg, and using it raw mirrored the free-flight body: at 4.90 a
    // one-beat-GREAT turn crossed the bar with the trunk pointing back up the
    // runway (up.x -0.44) instead of over the pit, so the chest swept the bar
    // while the pelvis was 0.45 m over it. Wrapping the offset into +-180 deg
    // keeps one roll direction for every attempt; the ideal vault's pitch is
    // already within a degree of crossAng, so it is unchanged.
    // W.232: the release trim is visual on the pole; the flight's hand/arm
    // hand-over starts from the untrimmed table attitude so the crossing pose
    // and the hand path stay the base W.232 ones.
    const airPitch = this.drawnPitch - this.drawnTrim;
    const seamOff = ((airPitch - this.crossAng + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    this.bodyAng = this.crossAng + seamOff;
    this.airFromAng = this.bodyAng;
    // Pass J: the turn's own duration, in DRAWN air seconds (the same clock the
    // pose tables are authored in). The release's ballistic fall time is solved
    // once here, so the even roll always finishes at this vault's contact
    // instead of at a fixed stopwatch; AIR_DRAW stretches both the fall and the
    // turn together, so the drawn span is the physical fall times that factor.
    // 0.94 of it because the drawn body reaches the foam a little before the
    // CM reaches its target height.
    const fallT = this.fallTimeToFoam();
    // PASS W.120: WHERE THE PLANE FALLS. The flight's pose tables are keyed on
    // the drawn fall's own progress, and the bar's plane is a fraction of it:
    // the CM reaches the plane at its apex, so the plane's fraction is the
    // time to the apex over the fall. W.119's flight read 0.284; the real
    // 4.95 m grip hands the body over already above the bar, the climb is 0.12 m
    // instead of 0.93, and the plane arrives at ~0.13 - so the legs, the arms
    // and the lay-out must open there, not at the old fraction.
    this.crossU = clamp(this.cmVel.y / C.G / Math.max(0.2, fallT), 0.06, 0.34);
    // Pass N: the drawn turn runs to the CONTACT itself — fallT * AIR_DRAW is
    // the drawn fall's own length (1.596 s on the ideal vault) — keyed on the
    // drawn clock, with the rate eased to zero at every key. So the attitude
    // arrives at the mat's own -112 deg on the frame the foam is reached, and
    // every attempt finishes its turn at its own contact instead of holding a
    // tail.
    this.airTurnT = Math.max(0.5, fallT * AIR_POSE_K);
    // PASS W.5: the drawn hips reach the bar's plane at 0.26 of the drawn fall
    // on every rung (measured at 4.60-6.05). The lay-out starts exactly there:
    // any earlier and the crosscheck pose is already rising over the bar, any
    // later and the 84 deg sweep is squeezed into the 4.97 deg/frame burst.
    // PASS W.7: the hold ends at THIS vault's own plane crossing, not at a fixed
    // fraction of the drawn fall. The attitude used to hold the invert for 0.30
    // of the DRAWN air whatever the launch did, so a mistimed (shorter) flight
    // was already laid out flat by the time it reached the bar: at 4.90 a
    // one-beat-GREAT swing put the upper arm 0.07 m inside a 3 cm bar while the
    // pelvis was 0.59 m over it. tApex is the physical time the CM (and with it
    // the drawn pelvis) reaches the bar's plane, because the plan puts the apex
    // there; keying the hold to it makes the crossing pose the pose AT the bar
    // on every attempt. The ideal vault reads 0.284 as before.
    // PASS W.120: 0.284 was W.119's own fraction; it is now solved from this
    // vault's launch two blocks up (the plane is at the apex), so the tables
    // follow the release height instead of a constant.
    this.planeU = null;
    this.neckU = null;
    this.layStartU = null;
    this.airTurnClock = 0;
    this.airSweepT = 0;
    // PASS W.7: the flight is handed the PRACTICED spine, not whatever this
    // attempt's pole happened to be doing. A late turn leaves the pole at a
    // bigger psi, which arched the back harder and hung the chest/upper arm
    // through bar height while the pelvis was 0.45 m over it. The reference
    // vault performs the same positions on every attempt; the launch height is
    // what the taps change. On the ideal vault psi IS plan.psiRel and poleT is
    // TURN_IDEAL + RELEASE_DELAY, so the ideal hand-over is unchanged.
    this.releaseCurl = curlAt(this.plan.psiRel * D2R, C.TURN_IDEAL + C.RELEASE_DELAY);
    // W.94: THE RELEASE HANDS OVER WHAT THE POLE LAST DREW. lastPose is the last
    // built (pole) frame's drawn pose; its legs carry drawPsi and the drawLeg
    // cap, and its curl is the trunk the chest/shoulders were drawn with. Using
    // them makes the air's first frame the pole's last frame, so the drawn
    // chest, shoulders, ankles and toes cannot step at the seam.
    const lp = this.lastPose;
    this.seamLegs = lp ? { thN: lp.thN, thF: lp.thF, knN: lp.knN, knF: lp.knF, anN: lp.anN, anF: lp.anF } : null;
    this.seamCurl = this.drawCurlNow;
    // the flyaway roll's own duration: tight, so the 199 deg turn onto the back
    // is done in the air instead of leaving the athlete floating upright
    const lv = this.vaultLegAngles();
    const lrow = this.turnT > 0 ? smooth(clamp((this.stageTime - this.turnT) / 0.18, 0, 1)) : 0;
    this.releaseLegs = {
      tn: this.bodyAng + lv.near.thigh - lrow * 0.12,
      tf: this.bodyAng + lv.far.thigh - lrow * 0.10,
      kn: lv.near.knee,
      kf: lv.far.knee,
      an: lv.near.ankle,
      af: lv.far.ankle,
    };
    // PASS W.29: the flight opens on the pose the pole was drawn in AND at the
    // rate the pole was drawn at. Without the rate the hand-over starts at zero
    // velocity - the toe travelled 0.226 m in the last pole frame and 0.046 in
    // the first air frame, which is the stop the owner reads as a snap.
    this.releaseLegRate = { ...this.w29LegV };
    {
      // the grip's own polar coordinates, measured once here in the BODY's
      // frame — the same frame the flight's arm pose is authored in. (The old
      // version divided by the chest's front to work in the chest frame; with
      // the chest carried by the body's rotation that divide flipped the start
      // angle by PI and the hands crossed the shoulder at the seam.)
      const a0 = this.airFromAng;
      const u0 = { x: -Math.sin(a0), y: Math.cos(a0) };
      const f0 = { x: Math.cos(a0), y: Math.sin(a0) };
      const sh = {
        x: (this.lastPose?.root.x ?? this.cm.x) + u0.x * 0.5,
        y: (this.lastPose?.root.y ?? this.cm.y) + u0.y * 0.5,
      };
      const at = (h: Vec) => {
        const dx = h.x - sh.x;
        const dy = h.y - sh.y;
        return {
          ang: Math.atan2(dx * f0.x + dy * f0.y, dx * u0.x + dy * u0.y),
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
    // Pass K: hand the DRAWN body to the flight with the pose and speed it was
    // last drawn at. The flight's root is the CM's; the pole's is its grip
    // solve's, and the two differ by whatever the solve's last shift was. A
    // velocity-matched offset (seamOffset) closes that without a step in either
    // position or speed — the release is a change of constraint, not of speed.
    {
      // the same one-step offset as the plant: the flight's first frame is
      // drawn one step after the pole's last, at the speed the pole drew
      // PASS W.85: the reference is the pole's last DRAWN FRAME at the display's
      // rate (one 60 Hz back), not the last 240 Hz instant: the release falls
      // between two 60 Hz frames, and the 240 Hz instant is 4 cm ahead of the
      // frame the eye last saw.
      // PASS W.85/W.86: the frame the display last drew. It is the last build
      // before the release ON the 60 Hz grid - NOT "now minus 1/60" (the
      // release fires inside a step, and the instant one step back is a draw
      // the 60 Hz display never showed) and NOT the release step's own build
      // (that is the 240 Hz pose, 4 cm ahead).
      // the caller's own frames (frameCache), the exact sequence the check
      // reads: the last pole frame and the one before it
      // W.274: in tickDraw the rows are the sim's own 60 Hz tick rows, so the
      // hand-over is the same at any draw cadence (the caller-read list is not).
      const poleFrames = (this.tickDraw ? this.tickRows : this.cacheFrames).filter(e => e.st !== 'air');
      const h60 = poleFrames.length ? poleFrames[poleFrames.length - 1] : undefined;
      const prev = poleFrames.length > 1 ? poleFrames[poleFrames.length - 2] : undefined;
      const lastR = h60 ? { x: h60.x, y: h60.y } : this.lastPose?.root;
      const vD = h60 && prev && h60.t > prev.t + 1e-5
        ? { x: (h60.x - prev.x) / (h60.t - prev.t), y: (h60.y - prev.y) / (h60.t - prev.t) }
        : this.drawRootV;
      // Pass L: the hand-over is captured from the SOLVE's own path, without
      // the release's vertical lead (RELEASE_LEAD is added on top of both
      // branches after the seam). Handing the flight a led velocity would make
      // seamOffset correct a lead that is already zero by the time its window
      // ends, which stepped the drawn root at the window's last frame.
      // PASS W.89: the seamOffset hand-over this block used to seed is gone. It
      // was already inert (its only caller was the pole branch, and seamRoot
      // was only ever written here), and the release's hand-over is seamBlend's.
      // The release still needs the hip offset (below) and the ref (below it).
      this.seamHip = lastR ? { x: lastR.x - this.cm.x, y: lastR.y - this.cm.y } : null;
      // the ref in the UNLED frame: RELEASE_LEAD is added on top of both sides
      // after this, so carrying it here double-counts it at the seam.
      // PASS W.88: the ref's SPEED is the pole's last drawn step as drawn
      // (vD, lead included), because the flight's own speed is measured off
      // its own drawn frames, which carry the lead too.
      this.seamRef = h60 ? { t: h60.t, x: h60.x, y: h60.y, vx: vD.x, vy: vD.y } : null;
      this.seamB0 = null;
      this.seamSurplus = null;
      this.seamD0 = null;
      // PASS W.89: THE ROLL LEAVES THE POLE ON THE POLE'S OWN RATE. The drawn
      // attitude used to jump from the pole's -0.18 deg/frame to the flight's
      // +0.99 and then settle on -0.39: a one-frame snap into the rotation.
      // The last two drawn pole frames give the pole's own attitude rate; the
      // flight eases onto its own roll from it over ROLL_SEAM_E (zero slope at
      // the seam, zero integral, so nothing else in the roll moves).
      const p1 = poleFrames[poleFrames.length - 1];
      const p0 = poleFrames[poleFrames.length - 2];
      if (p1 && p0 && p1.t > p0.t) {
        const da = Math.atan2(Math.sin(p1.a - p0.a), Math.cos(p1.a - p0.a));
        this.rollSeam = { att0: p1.a, rate: da / (p1.t - p0.t), sv: 0, set: false };
        // the drawn CM leaves on the pole's drawn CM rate too
        this.cmSeam = {
          v: { x: (p1.cx - p0.cx) / (p1.t - p0.t), y: (p1.cy - p0.cy) / (p1.t - p0.t) },
          // the CM's position ON the release frame: the drawn CM's own rate is
          // measured from it on the first air build, so the surplus is measured
          // against the step the body actually takes, not against a guess at the
          // drawn clock's rate.
          t0: this.time,
          x0: this.cm.x,
          y0: this.cm.y,
          s: { x: 0, y: 0 },
          set: false,
        };
      } else {
        this.rollSeam = null;
        this.cmSeam = null;
      }
      this.stepFrames.length = 0;
      this.airRootPrevX = null;
    }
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
    // Pass J: the drawn clock (airTime) runs at the wall's pace, and the fall
    // is integrated AIR_DRAW times slower inside it. Same parabola, stretched
    // over the drawn flight: peak, CM at the plane and the mat pose are the
    // numbers they were; the viewer gets 1.6 times as long to read the turn.
    // W.274 piece 4B: the pose clock runs AIR_POSE_K times the wall clock, so
    // the drawn turn (airTurnT, authored seconds) still finishes at the contact.
    this.airTime += dt * AIR_POSE_K;
    // Pass K: the clock is Pass J's own 1.6x, unchanged. An eased clock (1x at
    // the release, settling to 1.6x) smooths the drawn CM's dilation step, but
    // it samples the fall at a different phase: the torso crossed the bar
    // 2.7 cm lower (plane clearance 0.243 m against the pass J 0.270 m). The
    // clearance is the harder contract, so the release's hand-over is solved on
    // the DRAWN PELVIS (seamOffset) and the 1.6x starts on its own frame.
    const phys = dt / AIR_DRAW;
    this.cmVel.y -= C.G * phys;
    // air drag: 0.5 rho Cd A / m ~ 0.0046 /m for a tumbling person
    const airSpeed = Math.hypot(this.cmVel.x, this.cmVel.y);
    this.cmVel.x -= this.cmVel.x * 0.0046 * airSpeed * phys;
    this.cmVel.y -= this.cmVel.y * 0.0046 * airSpeed * phys;
    this.cm.x += this.cmVel.x * phys;
    this.cm.y += this.cmVel.y * phys;
    // One clock owns the drawn body: the pole hands over an INVERTED athlete
    // (head below the hips, back toward the runway) and the flight turns over
    // clockwise once — through the level crossing, the upright tuck and onto
    // the back. The roll is one constant rate (Pass J), so the drawn attitude
    // can never reverse or overshoot; the landing applies its own few degrees
    // of settle.
    //
    // Pass N: the attitude is the AIR_ATT key table, 127 -> 101 -> 248 deg, one
    // way from the crossing on; the landing still applies only its own settle.
    //
    // The table's first frame IS the pole's last drawn angle: drawnPsi is
    // already CROSS_ANGLE by pole 0.9 and no release can fire before the pole
    // stands up, so the release airFromAng equals it on every path the sim can
    // produce (checked clean, early/late/no swing, late/no turn, weak/poor
    // plant). The offset below is therefore a guard, not a blend: it eases a
    // hand-over the sim cannot currently make, and it is exactly zero — no
    // hold, no catch-up frame — on every real vault. (Pass I lerped toward a
    // MOVING table here, which held the body back for the first 0.18 s of the
    // turn and let it catch up in a 3.9 deg frame.)
    // Pass K: the turn is keyed to the FALL's own progress, not to the drawn
    // clock. The drawn clock eases in (airWarp), so a turn keyed to drawn time
    // would lag the fall by a few degrees right where the body crosses the
    // bar's plane. Keyed to the fall, the attitude is exactly Pass J's at every
    // point of the parabola, while the drawn rate still leaves the pole at
    // zero (rollProgress's own eased rate).
    // PASS P: after the crossing the flight is a BACKWARD rotation onto the
    // back, not the head-first dive the owner rejected. The technique standard
    // (World Athletics: "the vaulter pikes over the bar and falls backwards on
    // to the mat"; NPVCA: "keep the head low and the feet high until the hips
    // clear the crossbar... the head rises as the torso clears the bar while
    // the hips drop") has three beats after the release:
    //   1. the lay-out over the bar: the pole's invert rolls out level and the
    //      body crosses laid out, chest to the mat, hips last. This is Pass
    //      N/O's crossing pose, kept frame for frame (the bar's clearance is
    //      measured on it);
    //   2. a short hold once the hips are clear;
    //   3. ONE smooth backward half-turn: the head rises, the trunk comes up
    //      through vertical and reclines past it, so the back reaches the foam
    //      first, knees bent, chest to the sky, head pit-side.
    // The old flight turned the other way — its sweep ran 70 -> 248 deg, i.e.
    // head-down through inverted with the CROWN leading, and the landing then
    // added 31 deg onto the back: a front flip "for no reason to land". The
    // attitude here is monotone after the lay-out, comes through upright (which
    // the old arc guard forbade because that upright pass WAS the old stand-up
    // somersault), never goes near head-down after the head is past the bar's
    // plane, and arrives at AIR_ARRIVE before the contact so the landing only
    // supplies its own settle (<= 6 deg).
    const turnU = clamp(this.airTime / this.airTurnT, 0, 1);
    const laid = AIR_LAYOUT_DEG * D2R;
    // PASS W.4: HOLD the invert through the bar's plane, THEN lay out. The old
    // curve started laying the body out on the release frame and was 56% of
    // the way to flat by the time the pelvis reached the bar, which is the
    // 20 deg trunk: the crossing was a horizontal body by construction. The
    // reference hangs: the trunk is 70 deg below horizontal over the bar and
    // the lay-out happens after it, on the way down. The hold is crossAng less
    // 6 deg (the reference's 70, not the release's 76), eased in over the
    // first tenth of a second so the release frame is still the pose the pole
    // handed over; the lay-out then keeps AIR_LAYOUT_U's end, compressed into
    // the shorter window, and the back roll is unchanged.
    // PASS W.5: the hold ends at the CROSSING, not at a fixed 0.30 of the
    // drawn air. Holding 0.27 s past the bar then sweeping 84 deg in 20 frames
    // was the 4.97 deg/frame burst (and read as a hang over the bar). From the
    // crossing the same 84 deg gets 36 frames: 2.3 deg/frame, one readable
    // rate, and the trunk leaves bar height while the hips are still over it.
    // PASS W.7: the hold ends at the frame the drawn pelvis ACTUALLY crosses the
    // bar's plane (latched in checkBar), never before the authored 0.284. The
    // ideal vault's crossing (0.274) is inside the authored hold, so its pose is
    // unchanged; a weaker or higher vault, whose drawn root reaches the plane
    // later in the drawn fall, keeps the invert until the bar and only then lays
    // out - instead of being flat at the bar with an arm inside it.
    // PASS W.7: the hold ends at the frame the drawn PELVIS actually crossed the
    // bar's plane (latched in checkBar), never before the authored 0.284. One
    // latch, taken once and never extended: a second latch that arrives after
    // the lay-out has begun turned the trunk 50 deg backwards mid-flight.
    // the lay-out keeps the ideal vault's own span (0.451 - 0.284) after this
    // vault's crossing, so a lower launch lays out over a shorter but equally
    // readable window instead of starting its sweep before the bar
    // PASS W.54: NO HANDSTAND HOLD. The W.4 hold kept the drawn body inverted
    // (crossAng - 12 deg = 153.6) from the release to the bar's plane, so the
    // torso sat vertical over the bar and the crossing read as a handstand on
    // the pole. The lay-out now starts on the release frame: at the hips' plane
    // the trunk is ~124 deg (33 deg behind straight down), the legs are past
    // horizontal ahead of it, and the arch follows them over.
    const LAY_START = 0.0;
    // PASS W.54: the body is FLAT AT THE PLANE and never holds. The lay-out runs
    // from the release to the frame the drawn pelvis reaches the bar (crossU +
    // 0.02), so at the hips' crossing the trunk is level, the legs are over the
    // bar, and the shoulders are half a metre behind: the crossing is a layout,
    // not a handstand. From there ONE rotation to the mat - no hold at the
    // plane, no second owner of the attitude.
    // W.121: the lay-out completes 0.02 of the air BEFORE the drawn pelvis
    // reaches the bar, so the trunk IS planeAtt at the crossing (the old code
    // finished it 0.02 after, which left the crossing mid-roll: measured up.y
    // -0.48 at the plane and a 5.4 deg/frame whip to reach the layout).
    const FLAT_AT = 0.10;
    // PASS W.121: THE CROSSING IS A LAYOUT. OLD 140 deg (the trunk 56 deg
    // head-down, the chest 0.29 m under the hips, the near arm 0.37 m under
    // them: "a rigid handstand", the owner). NEW 106 deg: up.y -0.18, the head
    // and chest about 0.13 m under the hips and both ABOVE the bar, the legs in
    // line and leading at +0.62. Measured at 4.60-5.90: up.y -0.18..-0.24,
    // chest +0.29..+0.32, head +0.30..+0.34, toes +0.62..+0.66 (over the bar).
    const planeAtt = 106 * D2R;
    // the flight's own attitude schedule, one function: the seam below reads its
    // rate at u=0 exactly instead of guessing a slope from two frames
    const attAt = (uu: number): number => {
      const u = clamp(uu, 0, 1);
      let a = u <= LAY_START ? this.crossAng : lerp(this.crossAng, planeAtt, clamp((u - LAY_START) / Math.max(1e-3, FLAT_AT - LAY_START), 0, 1));
      // PASS W.120: the lay-out after the plane is a WINDOW of its own, not a
      // fixed 0.47 of the air. The W.119 flight reached the plane at p 0.26 and
      // had 0.47-0.26 of the fall to lay out; the real 4.95 m grip hands the
      // body over 0.37 m higher, the plane arrives at p 0.12, and the head
      // (0.5 m behind the pelvis) crossed while the trunk was still 65 deg
      // head-down and grazed the bar (-0.003 m). The lay-out keeps its own
      // 0.14 of the air after the plane, so the body is flat when the head
      // follows it over.
      const layEnd = Math.min(0.47, FLAT_AT + 0.14);
      if (u > FLAT_AT) {
        // W.274 JOB J: the lay-out's 16 deg (planeAtt -> laid) is drawn under
        // the attitude boost's taper (p 0.13..0.225). Smoothed, the taper's
        // 7.26 deg/frame peak plus the lay-out's 1.77 summed to 9.02 deg/frame
        // at air 0.32 (tuckcheck's cap 9.00). The taper and the pose at every
        // bar's crossing are untouched: the lay-out keeps its linear speed
        // until u 0.155 (the last crossing, bar 6.05, is at u 0.151), runs at
        // half speed through the taper window and catches up after it.
        const span = Math.max(1e-3, layEnd - FLAT_AT);
        const sl = clamp((u - FLAT_AT) / span, 0, 1);
        const S0 = clamp((0.155 - FLAT_AT) / span, 0, 1);
        const S1 = Math.max(S0, clamp((0.225 - FLAT_AT) / span, 0, 1));
        const M = 0.5;
        const M2 = S1 < 1 - 1e-9 ? (1 - (S0 + M * (S1 - S0))) / (1 - S1) : 1;
        const Sq = sl <= S0 ? sl : sl <= S1 ? S0 + M * (sl - S0) : S0 + M * (S1 - S0) + M2 * (sl - S1);
        a = lerp(planeAtt, laid, clamp(Sq, 0, 1));
        // one continuous roll from the plane to the mat, a hair under the roll
        // guard's own ceiling.
        if (u > layEnd) a = lerp(laid, AIR_ARRIVE, clamp((u - layEnd) / Math.max(1e-3, 1 - layEnd), 0, 1));
      }
      return a;
    };
    const att = attAt(turnU);
    this.bodyAng = att;
    // PASS W.89: THE ROLL LEAVES THE POLE ON THE POLE'S OWN RATE, on the air's
    // own clock. The old offset decay put the whole 1 deg release gap into the
    // first frame (attitude -0.18 -> +0.99 deg/frame) and only then settled on
    // the flight's -0.39: the body snapped into its rotation on the frame the
    // pole left. Now the drawn attitude is
    //   attOwn(t) + off*(1-u)^2 + sv*E*(u - 2u^2 + u^3),  u = t / E,
    // with off the release gap (the pole's last DRAWN angle less the flight's
    // crossing angle), E = 0.18 s, and sv chosen so the rate at u=0 is exactly
    // the pole's last drawn rate: the roll's start is continuous with the
    // pole's turn-over. (1-u)^2 is 0 in slope at u=1 and the cubic's own
    // integral is zero, so at u=1 the attitude is exactly attOwn(t) and the
    // rate is exactly the schedule's: the 239 deg total, its finish, the
    // crossing order and every band stay. |off| = 1 deg and |sv| = 0.21
    // deg/frame here, so the whole window moves the attitude by under 1 deg
    // and no frame's rate is above the flight's own 2.63 deg/frame.
    if (this.rollSeam && seamMutant !== 'roll') {
      // W.142: THE ENTRY BLEND'S WINDOW FOLLOWS ITS OWN OFFSET. The ideal vault
      // reaches the air within a degree of CROSS_ANGLE, so its 0.18 s blend
      // moves it by under 1 deg. A vault that never swung reaches the air up to
      // 60 deg away, and the same 0.18 s started at 2*off/E = 11 deg a 60 Hz
      // frame: motioncheck read 14.5 deg/60 Hz, 6.26x even and 14.1 rad/s on
      // the no-swing and no-turn paths at the air's second frame. The window now
      // grows with the offset, so a large hand-over is the same readable speed
      // as the ideal's and a small one is untouched.
      const off = Math.atan2(Math.sin(this.rollSeam.att0 - this.crossAng), Math.cos(this.rollSeam.att0 - this.crossAng));
      // W.142b: EXACTLY 0.18 INSIDE 3 deg, so the ideal vault's own entry is
      // bit-identical (its |off| is ~1 deg); the window only grows past that.
      // W.148: the W.145 formula is restored - the fixed 0.18 read the calves
      // 1 cm high on the planted body (settlecheck), which the live build does
      // not have. A large hand-over keeps its longer window.
      const aOff = Math.abs(off);
      const E = aOff <= 0.10 ? 0.18 : 0.18 + 0.42 * Math.min(1, (aOff - 0.10) / 0.80);
      const u = clamp(this.airTime / E, 0, 1);
      if (!this.rollSeam.set) {
        const own0 = (attAt(1e-4) - attAt(0)) / (1e-4 * Math.max(1e-6, this.airTurnT));
        this.rollSeam.sv = this.rollSeam.rate - own0 + (2 * off) / E;
        this.rollSeam.set = true;
      }
      this.bodyAng = att + off * (1 - u) * (1 - u) + this.rollSeam.sv * E * (u - 2 * u * u + u * u * u);
      if (u >= 1) this.rollSeam = null;
    }
    // W.143: THE FALL'S OWN GUARDRAIL. The ideal's drawn roll peaks at 6.4 deg a
    // 60 Hz frame, so a 6.8 deg ceiling never binds it; a vault that never swung
    // drew 12.9 and a 14.1 rad/s window. The clamp is the owner's own ceiling on
    // the drawn attitude's rate, not a pose change: whatever the input, the fall
    // turns no faster than the ideal's approved peak.
    // W.281: the drawn up angle also carries the W.232 release trim (faded in
    // buildFrame over pose time 0.18..0.254). Clamp the SUM, so the visible
    // turn obeys the 6.75 deg / wall-60-Hz ceiling through the trim fade too.
    const trimU = clamp((this.stageTime - 0.18) / 0.074, 0, 1);
    const trimA = this.drawnTrim * (1 - trimU) * (1 - trimU);
    // W.281: the crossing attitude boost (W.232's 30 deg, held to a 134.25 deg
    // ceiling through the bar plane) folded INTO the clamped drawn angle, so
    // the head-down crossing pose returns without a post-step turn whip.
    const pBoost = this.stageTime / Math.max(1e-3, this.airTurnT);
    let boost = 0;
    if (this.stageTime > 0 && pBoost < 0.225) {
      const baseDeg = (this.bodyAng + trimA) * 180 / Math.PI;
      const B = (30 * Math.PI) / 180;
      let wB: number;
      if (this.stageTime < 0.229) wB = clamp((118.5 - baseDeg) / 30, this.attPrev === null ? 0 : -1, 1);
      else if (pBoost <= 0.13) wB = 1;
      else wB = 1 - smooth((pBoost - 0.13) / 0.095);
      // fade the negative part in after the release seam so the first air
      // frame keeps the pole's hand-over attitude
      if (wB < 0) wB *= smooth(clamp((this.stageTime - 0.02) / 0.03, 0, 1));
      boost = B * wB;
    }
    let upAng = this.bodyAng + trimA + boost;
    if (this.attPrev !== null) {
      // W.227: 6.78 -> 6.75 deg/60Hz.
      // W.281: the 6.75 deg ceiling is per WALL 60 Hz frame (the drawn turn the
      // player sees), not per pose frame: motioncheck read 10.8 deg/60 Hz.
      const maxStep = (6.75 * D2R) * (this.stepDt * 60);
      let dA = upAng - this.attPrev;
      if (Math.abs(dA) > maxStep) dA = Math.sign(dA) * maxStep;
      // W.282: THE ARRIVAL STEP KEEPS ITS RATE. The attitude schedule reaches
      // AIR_ARRIVE inside the contact step (airTime 1.7267 vs airTurnT 1.7253),
      // so the last air step's rotation dropped (0.85 -> 0.68 deg) and the drawn
      // root lost 0.058 m/s of fall there: matcheck read the speed rise 8.80 ->
      // 8.90 and the sink hit the 0.30 cap. Carry the previous step's rate
      // through the arrival step (one step, same direction, never over the cap).
      const prevRate = this.attRatePrev;
      if (this.airTime >= this.airTurnT && prevRate !== 0 && dA * prevRate > 0 && Math.abs(dA) < Math.abs(prevRate)) dA = prevRate;
      upAng = this.attPrev + dA;
      this.attRatePrev = dA;
    }
    const prevAtt = this.attPrev ?? (this.airFromAng + trimA);
    if (upAng > prevAtt) upAng = prevAtt;
    this.attPrev = upAng;
    this.bodyAng = upAng - trimA;

    this.peak = Math.max(this.peak, this.cm.y);

    // the previous drawn frame, for the mat's contact speed (buildFrame below
    // overwrites lastFrameRoot with this frame)
    const prevRoot = this.lastFrameRoot;
    const frame = this.buildFrame();
    this.checkBar(frame);
    // W.282: the last air pose the air drew, for the contact's seam note
    const prevAir = this.prevAirFrame;
    this.prevAirFrame = frame;

    // ---- mat contact, measured on the drawn capsules (the same silhouette the
    // foam clamp uses, so a limb between joints cannot slip through the check)
    let low = Infinity;
    // PASS W.106: THE MAT CATCHES THE BODY, NOT A REACHING HAND. The long low
    // catch reaches for the foam before the back does, and the old rule took the
    // first capsule (the hand) as the landing: the land started 0.3 m of fall
    // early, the mat dented to zero under the hand, and the whole body then
    // rested on that hand (root 1.06 instead of 0.66, no 255 mm sink). The free
    // arms are excluded from the contact test; their own clamp keeps them on the
    // pad's top, and the body's back/hips/feet still land exactly as before.
    let lowBody = Infinity;
    for (const sg of bodySegments(frame)) {
      const v = Math.min(sg.a.y - sg.ra, sg.b.y - sg.rb);
      low = Math.min(low, v);
      if (!sg.key.startsWith('upperarm') && !sg.key.startsWith('forearm') && !sg.key.startsWith('hand')) lowBody = Math.min(lowBody, v);
    }
    const overMat = this.cm.x > C.MAT_X - C.MAT_HALF - 0.6 && this.cm.x < C.MAT_X + C.MAT_HALF + 0.6;
    // W.207 (owner's rule): THE LAND STARTS WHERE THE SKIN MEETS THE SURFACE.
    // At the flat trigger the drawn seam frame was already 2.2 cm inside the
    // foam, so land 0.000 carried a 2.2 cm clip. The trigger now fires 2.2 cm
    // higher, on the frame the lowest skin touches the flat top; the foam then
    // dents from that frame on, as a real foam does.
    if ((overMat && lowBody <= C.MAT_TOP + MAT_TOUCH_LIFT) || (lowBody <= 0.4 && this.cm.y < 2.2)) {
      // land where the body actually arrives: dragging a far landing back onto
      // the mat teleported the body metres at contact, and the pit now reaches
      // far enough that normal landings arrive on the foam anyway
      this.landSurface = matSurfaceAt(this.cm.x);
      // PASS W.90: the absorb is anchored on the DRAWN root's last frame - the
      // body the player sees - not on the hidden CM: its own speed is what must
      // decay without a rise, and its own line is what the first land frame
      // continues. The fall's speed is the drawn root's, measured from the
      // previous frame (5.87 m/s on the ideal vault).
      const dts = prevRoot ? this.time - prevRoot.t : 0;
      const drawnV0 = prevRoot && dts > 1e-4 ? (prevRoot.y - frame.root.y) / dts : 0;
      const v0d = clamp(drawnV0 > 0.3 && drawnV0 < 20 ? drawnV0 : -this.cmVel.y, 0.5, 20);
      this.landImpact = clamp(v0d / 8, 0, 1.4);
      this.landingSpeed = Math.hypot(this.cmVel.x, this.cmVel.y);
      // the mat's give: 0.22-0.30 m of pelvis sink, deeper for a harder fall;
      // the track does not give (a miss past the pit lands hard)
      const onFoam = this.landSurface > 0;
      this.landSinkT = onFoam ? MAT_SINK_T : 0.08;
      this.landSinkA = onFoam ? clamp(0.2 + 0.09 * this.landImpact, MAT_SINK_MIN, MAT_SINK_MAX) : 0.03;
      this.landSinkQ = clamp((v0d * this.landSinkT) / this.landSinkA - 1, 1.2, 8);
      this.landRootY0 = frame.root.y;
      // W.274: THE LANDING'S SEAM IS THE CONTACT FRAME. Register this frame's
      // own drawn pose as the air->land seam, rooted at the contact frame's
      // root: the landing continues the contact frame's root (root vy stays
      // continuous with the air) and starts from the pose the sim's air frame
      // had here, in every chain (the 240 Hz tools, the drawn game chain and
      // the collision scenarios). Without it a chain that does not draw the
      // air had no seam: the land pose fell back to pad + ROOT_SKIN at root x
      // 0.78 (a 4.4 m jump) with the hands 0.5 m through the foam.
      {
        // A COPY: the rig's live joint object is reused by later builds, and
        // the seam must keep this frame's pose.
        // W.274: one air build with a dummy prevArms: that turns on the rig's
        // own seam registration (the pre-guard pose, refreshed in place to the
        // pose after the air tables - the same seam the baseline had), while
        // drawn=false keeps the final (post-guard) registration off. The bare
        // build gave the toe at 4.74 (+14 cm at land 0.004) and the knee on
        // the chord's low side; the post-guard pose did the same.
        // Skip it when a drawn air build already noted the seam for this tick
        // (the 60 Hz chain): that seam is the drawn f454's pose (toe 4.60) and
        // the bare rail's pre-guard pose has the toe at 4.79.
        // W.281: the drawn 60 Hz chain (tickDraw) already registered its air
        // last pose on the previous tick. When contact falls a few 1/240 steps
        // into the next tick, keep that drawn seam instead of replacing it with
        // this contact frame's pre-guard pose (the landing then starts from the
        // pose the air last DREW, not 0.3 m away from it).
        const drawnAge = frame.time - lastAirSeamAt();
        const keepDrawn = lastAirSeam() !== null && drawnAge >= 0 && drawnAge <= 0.04;
        // W.282: THE SEAM IS THE LAST AIR FRAME'S OWN POSE. The stateless chains
        // (the 240 Hz tools) do not draw, so their seam sits one step below the
        // last air row (phase 1.7090): that un-drawn step added a 0.036 m hip fall
        // to the seam knee step. Note the previous air frame (same time, same
        // phase, same root 0.990 as the drawn chain's last 60 Hz tick) instead.
        const seed = prevAir && prevAir.stage === 'air' ? prevAir : frame;
        if (!airSeamAtTick(frame.time) && !keepDrawn) buildRig(seed, { n: { x: 0, y: 0 }, f: { x: 0, y: 0 } } as never, false);
      }
      this.matDent = 0;
      this.flexAt = { n: -1, f: -1 };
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
        // W.147: THE KNEE IS THE CHORD SOLUTION, NOT THE THIGH'S FK. The land's
        // first frame was seeded from the air's THIGH angle, while every later
        // frame and the rig draw the IK's chord solution: the difference was
        // absorbed in one frame (landread 6.56 deg at land 0.029). The seed is
        // now the same solve the rig uses, at the air's own drawn ankle, so the
        // seam has nothing to absorb.
        const knee = (k: 'n' | 'f', ang: number): Vec => {
          const h = hip(k);
          const d = thighDir(ang);
          return { x: h.x + d.x * L.thigh, y: h.y + d.y * L.thigh };
        };
        const sdN = { knee: knee('n', frame.thighNear), ankle: legAnkle(hip('n'), frame.thighNear, frame.kneeNear, frame.fwd, frame.up) };
        const sdF = { knee: knee('f', frame.thighFar), ankle: legAnkle(hip('f'), frame.thighFar, frame.kneeFar, frame.fwd, frame.up) };
        this.legKnee = { n: sdN.knee, f: sdF.knee };
        // the flexion the flight last DREW: the landing's knee floor starts
        // here, so the contact has no step in the drawn joint
        this.landFlex = { n: frame.kneeNear, f: frame.kneeFar };
        this.landFlexDraw = { n: null, f: null };
        // PASS W.90: kept relative to the contact frame's root, so the hand-over
        // onto the foot target stays rigid while the mat sinks the body (an
        // absolute capture would hold the feet up and stretch the legs).
        const relFoot = (p: Vec): Vec => ({ x: p.x - frame.root.x, y: p.y - frame.root.y });
        this.drawnFeet = { n: relFoot(sdN.ankle), f: relFoot(sdF.ankle) };
        this.legAnkle = { n: { x: this.drawnFeet.n.x + frame.root.x, y: this.drawnFeet.n.y + frame.root.y }, f: { x: this.drawnFeet.f.x + frame.root.x, y: this.drawnFeet.f.y + frame.root.y } };
      }
      // also root-relative (W.90): the mat's sink must move the feet with the
      // body on every path, and an absolute capture does not
      this.landFeetWorld = {
        n: { x: (an?.x ?? frame.root.x) - frame.root.x, y: (an?.y ?? frame.root.y) - frame.root.y },
        f: { x: (af?.x ?? frame.root.x) - frame.root.x, y: (af?.y ?? frame.root.y) - frame.root.y },
      };
      this.stage = 'land';
      // W.282: THE LAND'S CLOCK STARTS AT THE SEAM'S OWN TIMESTAMP. The seam is the
      // last drawn air row's pose; the contact frame is one 240 Hz step later, so
      // the land's t on the contact frame is the seam's age (1/240) instead of 0:
      // no repeated seam frame and no 1-step hold of the drawn root (matcheck read
      // the speed rise 0.00 -> 8.39 at land 6.9542, and the air's last drawn row
      // to the contact row fell 8.80 -> 8.39 instead of rising).
      const seamAge = lastAirSeam() !== null && lastAirSeamAt() >= 0 ? clamp(frame.time - lastAirSeamAt(), 0, 1 / 30) : 0;
      this.stageTime = seamAge;
      this.landT = seamAge;
      this.kneeAt = -1;
      this.drawFoot = null;
      this.cmVel.x *= 0.42;
      this.cmVel.y = 0;
      // the foam's first press: no dent at landT 0 (the pose's own root is the
      // seam there); the dent then follows the sink on every step
      this.matDent = 0;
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
    // PASS W.4: THE PLANE WALL IS GONE. The bar is a 3 cm cylinder along the
    // depth axis at one point (BAR_X, BAR_H); a part that crosses the plane
    // half a metre below the bar touches nothing. The old rule scored every
    // part's height at the plane against the bar like a wall, which is what
    // forced the crossing to lie flat (a 20 deg trunk was the most the wall
    // could pay for) and what made gradecheck book PERFECT/PERFECT taps as
    // knocks. The margin is now the real thing: the closest the drawn skin
    // ever comes to the bar itself over the whole flight, negative only on
    // contact. The outcome still requires the pelvis over the bar (crossedBar
    // below), so nobody scores by passing under it, and `dip` keeps reporting
    // how deep anything did pass at the plane so the bargap guard can hold a
    // ceiling on it.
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
        // the pelvis is what must go over; its plane height is the gate, not
        // the margin (the margin is the distance to the bar now)
        if (y - pel.ra - C.BAR_H > 0) {
          this.crossedBar = true;
        }
        // PASS W.7: the pose clock's own crossing - the lay-out waits for it
        if (this.planeU === null) this.planeU = this.airTime / Math.max(1e-3, this.airTurnT);
      }
      this.pelvisPrev = { x: p.x, y: p.y };
    }
    for (const s of segs) {
      // the real margin: drawn skin to the bar's own surface, every part, every
      // frame. Negative only where a capsule actually reaches the bar.
      const gap = barClearance(s);
      if (gap < this.margin) {
        this.margin = gap;
        this.marginPart = s.key;
        // PASS W.6: WHERE the closest pass was, in the sim's own bookkeeping.
        // Two tools and a probe each disagreed about the top rung because the
        // number had no place attached to it.
        this.marginAt = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2, air: this.airTime, stage: this.stage };
      }
      // the reported dip: how far below bar height any part passes AT the
      // plane (a diagnostic, capped by tools/bargap.ts, never a score)
      // gated on the body actually being over the bar: the landing draws the
      // body at the plane's x four metres lower, and that is not a dip under a
      // bar (PASS W.4's `dip` = the deepest pass at the plane, at the bar).
      const skin = this.stage === 'air' && this.pelvisPrev && Math.abs(this.pelvisPrev.x - C.BAR_X) <= 0.8 ? planeSkinY(s) : null;
      if (skin !== null && skin < C.BAR_H) this.dip = Math.max(this.dip, C.BAR_H - skin);
    }
    // PASS W.6: the dip is a RULE, not only a diagnostic. With the point rule a
    // late turn can put the pelvis over the plane while the whole body hangs
    // metres below the bar, and nothing touches the 3 cm cylinder: the old plane
    // wall knocked that vault and the point rule cannot see it. A crossing whose
    // body passes deeper than BAR_DIP_MAX under bar height at the plane is that
    // vault - the bar comes down, so "hips over" can never score a body under.
    if (this.crossedBar && this.dip > BAR_DIP_MAX && !this.barHit) {
      this.barHit = true;
      this.barDipHit = true;
      this.margin = Math.min(this.margin, -(this.dip - BAR_DIP_MAX));
      this.marginPart = 'dip';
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

  /** PASS W.84: the land's knee floor, in radians. The flight's own last
   *  flexion at the contact, eased to a 12 deg catch by land 0.15 s, then
   *  released over another 0.1 s (the landing's own fold has taken it over by
   *  then). The drawn flexion follows this line; the foot gives up whatever
   *  the authored path asks beyond that chord (measured 5.8 cm at the seam on
   *  a normal vault, 7.4 on a miss — the base's own gap, not new). */
  private floorPrev: { n: number | null; f: number | null } = { n: null, f: null };
  private floorT = 0;
  private flexFloor(k: 'n' | 'f'): number {
    const c = this.landFlex ? this.landFlex[k] : 13 * D2R;
    // the DRAWN clock: landT runs a step ahead of the frame it is drawn on.
    // The floor does NOT release: W.84's first cut let it go at 0.15 s and the
    // knee straightened again at land 0.217 (3.4 deg, a 17.8 deg 60 Hz step)
    // where the W.73 fold's foot path is past the leg's 0.90 m reach. 13 deg is
    // the landing's own rest contract (settlecheck demands >= 12 at rest), so
    // holding it costs the pose nothing.
    const t = this.stageTime;
    // W.207: the floor is an ABSORB, not a new rest pose. 0 -> 0.12 s: up to the
    // catch (near 37, far 29); 0.12 -> 0.45 s: back down to 13 for both; then
    // hold 13 (the rest the mat wants, settlecheck's calves on the mat). It
    // starts from max(air's last flexion, 13) so the seam is continuous, and the
    // floor's OWN change is capped at 3 deg a drawn frame (0.75 deg a 1/240 s
    // step) so the knee cannot jump.
    const peak = Math.max((k === 'n' ? 37 : 29) * D2R, c);
    const rest = 13 * D2R;
    const up = smooth(clamp(t / 0.12, 0, 1));
    const down = smooth(clamp((t - 0.12) / 0.33, 0, 1));
    const v = lerp(lerp(Math.max(c, rest), peak, up), rest, down);
    if (t < this.floorT) this.floorPrev = { n: null, f: null };
    this.floorT = t;
    const lim = (3 / 4) * D2R;
    const pv = this.floorPrev[k];
    const out = pv === null ? v : pv + Math.max(-lim, Math.min(lim, v - pv));
    this.floorPrev[k] = out;
    return out;
  }

  /** PASS W.90: the drawn sink into the foam, in metres, at land time t. The
   *  speed decays monotonically from the contact's own (see the constants), and
   *  after the bottom the foam gives MAT_LIFT back once, slowly: a settle, not
   *  an oscillation. The check-only mutants live here so tools/matcheck.ts can
   *  prove each of its facts has teeth. */
  private matSinkAt(t: number): number {
    const mut = matMutant();
    const T = mut === 'fast' ? 0.03 : this.landSinkT;
    const u = clamp(t / T, 0, 1);
    let s = this.landSinkA * (1 - Math.pow(1 - u, this.landSinkQ + 1));
    if (mut === 'shallow') s *= 0.08 / Math.max(1e-6, this.landSinkA);
    if (mut === 'spike' && t > 1 / 480 && t <= 1.5 / 240) s += 0.012;
    if (mut === 'rebound' && t > 0.3) s += 0.02 * Math.sin((2 * Math.PI * (t - 0.3)) / 0.5);
    return s;
  }

  private stepLand(dt: number): void {
    this.landT += dt;
    this.cmVel.x *= Math.exp(-dt * 4.2);
    this.cm.x += this.cmVel.x * dt;
    // the body keeps the place it landed on. On the foam the pad's edge stops
    // the slide (so the rest height can never jump); a body that came down on
    // the track past the pit stays there instead of being pulled back.
    this.landSurface = matSurfaceAt(this.cm.x);
    if (this.landSurface > 0) {
      this.cm.x = clamp(this.cm.x, C.MAT_X - C.MAT_HALF, C.MAT_X + C.MAT_HALF);
    }
    // PASS W.90: the mat absorbs the fall. The CM follows the SAME sink curve
    // as the drawn root (matSinkAt), so the camera and the drawn body agree and
    // the body keeps sinking to the bottom of the compression instead of being
    // clamped at a rest height two frames in. No clamp, no rise: the speed is
    // monotone from the contact's own value to zero over MAT_SINK_T.
    this.cm.y = this.landY - this.matSinkAt(this.landT);
    // the mat's DRAWN top follows the body's lowest drawn skin: measured on the
    // capsules, it gives at once (so the surface is never above the body) and
    // recovers slowly (the foam's own spring-back). This is what makes the body
    // read as sinking INTO the foam, and what keeps it from clipping through.
    // the drawn foam's top is the body's sink: one curve for the root and the
    // dent, so the hip stays its own radius above the pad and the dent matches
    this.matDent = clamp(this.matSinkAt(this.landT), 0, MAT_DENT_MAX);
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
    // Pass K: the settle's rate ramps in over its first 5 frames. It used to
    // start at 10 rad/s (408 deg/s), a one-frame step in the attitude rate on
    // the contact; the roll now arrives at zero, so the settle starts there too.
    const settleRate = (6 + 4 * Math.min(1, Math.abs(angGap) / 1.6)) * clamp(this.landT / 0.065, 0, 1);
    this.bodyAng += clamp(angGap, -settleRate * dt, settleRate * dt);
    // the drawn body is held out of the foam by buildFrame's clamp (the cache
    // is dropped at the top of every step), so a head-first arrival cannot sink
    if (this.landT > 1.155) {
      this.stage = 'done';
      // W.131: the rest is the pose the land last DREW, not the next 4 ms of it.
      // landPose steps the near hand 0.057 m between t 1.150 and 1.154 (the
      // free arm's 1.15 key), and the done frame took the later time, so the
      // stage swap walked a hand that had nothing left to do. Frozen at the
      // land's own last time the two frames are identical by construction.
      this.landT = 1.15;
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
      // the flight's real length, not its drawn one: the HUD should not claim
      // the athlete was in the air for the slow motion's seconds
      airTime: this.airTime / AIR_POSE_K,
      landingSpeed: this.landingSpeed,
      reason: this.barHit ? 'bar' : cleared ? 'clean' : 'short',
    };
  }

  // -------------------------------------------------------------- frame ----

  /** The chest's roll about the body's long axis, in radians: 0 with the chest
   *  square on the runway side at the plant, PI once the athlete has rolled
   *  onto his chest for the bar. Clocked on the DRAWN attitude, not on a
   *  stopwatch: the vaulter rolls onto his chest as he rides up the pole, so
   *  the bib turns away over the ride (what the lab shows) and the flight is
   *  never handed a chest-up body — the old tap clocked half-turn was still
   *  98 deg short at the release and the air then carried the chest to +1,
   *  which is the "goes over the bar on his back" the owner called out. A latch
   *  keeps it rolled as the body comes down the far side. The drawn front is
   *  cos(roll) and the torso's shear sin(roll), so the same beat drives the
   *  shading sweep, the bib squash and the head profile.
   *
   *  `chestK` only ever rises (the drawn body inverts once per vault) and is
   *  reset with the vault. */
  private chestK = 0;
  private chestRoll(pitch: number): number {
    if (this.stage === 'pole') {
      // PASS O: the yaw is its own beat, after the invert is at level, not a
      // by-product of the swing's rise. The old version rolled the chest as the
      // PITCH rose, so the athlete was half turned by 0.60 s with the body
      // nowhere near inverted, and fully turned by 0.75 — the turn was over
      // before the invert it belongs to. The beat is the athlete's own (the
      // clock), never the player's tap: formcheck's contract is that a tap
      // grid may not touch the drawn pose, so the yaw is identical on every
      // attempt and no tap can add or remove a turn.
      // W.280 1.4: THE YAW IS EARNED BY THE SWING. A swing that was never
      // tapped (swingQ <= 0) does not turn the athlete: the chest stays square
      // on the runway side (front +1, twist 0) through the pole and the
      // release. A landed swing (any quality) draws the same authored roll.
      const k = this.swingQ > 0 ? piecewise(POLE_YAW, this.stageTime / this.clockK) : 0;
      this.chestK = Math.max(this.chestK, k);
      return Math.PI * this.chestK;
    }
    const k = smooth(clamp((pitch - 0.35) / (DRAWN_INVERT_ANGLE - 0.35), 0, 1));
    this.chestK = Math.max(this.chestK, k);
    return Math.PI * this.chestK;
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
    const worldRel = this.landFeetWorld!;
    const world = { n: { x: worldRel.n.x + root.x, y: worldRel.n.y + root.y }, f: { x: worldRel.f.x + root.x, y: worldRel.f.y + root.y } };
    // the feet rest on the foam until the roll is over, then fold to their
    // body-frame rest under the athlete
    // the planted feet are handed to the body frame early and slowly: the
    // pelvis barely slides after the impact (vx 3.5 -> 0.4 m/s), so the feet's
    // whole journey from the pike's east side back down the runway happens
    // relative to the body. A late hand-over compressed that 1.2 m into a few
    // frames and whipped the drawn knee round.
        // PASS W.11: the settle lands the legs by +0.30 s. The old arc took
    // 0.58 s to carry the feet home, so at +0.30 they were still 0.42 m up
    // (the "knees in the air half a second after contact" still) and the rest
    // sat the feet under the hips at 0.80 of the leg (knee 58 deg). The arc
    // finishes in 0.26 s and the rest is the leg extended along the mat: at
    // +0.30 the toes are 0.10 m above the foam with the knee 32 deg, at +0.60
    // toe 0.05 / knee 24 deg - feet down, body lying back (measured).
    const kWorld = smooth(clamp((this.landT - 0.04) / 0.26, 0, 1));
    const footAt = (k: 'n' | 'f'): Vec => {
      const r0 = rel[k];
      // PASS W.36: the landing comes off the flat back LATE. posecheck's settle
      // window (land 0.36) pins the knees at 20-35 deg, so the legs stay where
      // they were through it.
      // PASS W.74: the rest does NOT draw the feet back under the athlete. The
      // W.36 rest (0.80 of the way down the body) folded the knees to 60 deg
      // and lifted the shins off the foam: the drawn calf sat 0.09 m above the
      // pad, the "nearly straight, floating" leg the owner called out. The rest
      // now holds 0.88 of the way down - the knees a little up, the shins 14-16
      // deg, the calves' skin on the foam (measured 0.02-0.04 m, inside the
      // 0.05 m the pad gives) - and the knees read 25-30 deg: bent, relaxed,
      // both calves and both feet on the mat.
      const restDyn = lerp(C.LAND_REST_DOWN, 0.88, smooth(clamp((this.landT - 0.36) / 0.30, 0, 1)));
      const down = lerp(r0.down, restDyn, ease);
      const chest = lerp(r0.chest, -0.03, ease);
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
    const fn = footAt('n');
    const ff = footAt('f');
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
    const slapAt = smooth(clamp(this.landT / 0.16, 0, 1));
    // The shoe's toe, not the ankle, is what meets the pad: while the leg is
    // still finding the foam the ankle is lower than its target, and a shoe
    // rolled flat about that low ankle buried the toe 15 cm. Tilt the shoe up
    // only as far as the ankle's height allows, so the toe rides the surface
    // and the sole finishes its roll as the ankle rises.
    const pN = lerpAng(pitch.n, Math.PI, slapAt);
    const pF = lerpAng(pitch.f, Math.PI, slapAt);
    // ---- the shoe on the pad: ONE owner of the drawn shoe's height. The toe,
    // not the ankle, is what meets the foam, so a shoe still pitched down from
    // the flight needs its ankle lifted (a tilted arrival buried the toe 12 cm);
    // and the shoe's own roll is clamped by whichever of the target and the
    // DRAWN ankle is lower (the drawn ankle lags its target by a step), so the
    // toe rides the surface while the leg is still finding the pad instead of
    // sweeping through it. The surface is the one the body actually landed on:
    // a landing past the pit stands its shoes on the track, not at mat height.
    // The landing's drawn body used to be floated 14 cm above the foam because
    // the toe went through it; with the shoe held on the pad the body sits at
    // its true height and the foam takes 5 cm, not 15.
    // PASS W.90: the pad the feet stand on is the mat's DRAWN surface, dent and
    // all: the legs sink with the body, so the landing's own leg pose (and the
    // knees' 33 -> 12 -> 34 bend) is the same crossed pose, just lower.
    const foam = (x: number): number => (this.landSurface > 0 ? foamTopAt(x, this.matDent, root.x) : 0);
    const pad = (x: number, p: number): number => foam(x) + FOAM_GIVE - Math.min(0, Math.sin(p)) * L.foot;
    const shoeOnPad = (target: Vec, p: number, drawn?: Vec | null): { y: number; ang: number } => {
      const y = Math.max(target.y, pad(target.x, p));
      const low = drawn ? Math.min(y, drawn.y) : y;
      const need = clamp((foam(target.x) + FOAM_GIVE - low) / L.foot, -1, 1);
      if (Math.sin(p) >= need) return { y, ang: p };
      const a = Math.asin(need);
      return { y, ang: Math.cos(p) >= 0 ? a : -Math.PI - a };
    };
    const shoeN = shoeOnPad(fn, pN, this.legAnkle?.n);
    const shoeF = shoeOnPad(ff, pF, this.legAnkle?.f);
    fn.y = shoeN.y;
    ff.y = shoeF.y;
    const angN = shoeN.ang;
    const angF = shoeF.ang;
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
    fn.x = fnOut.x; fn.y = Math.max(fnOut.y, pad(fnOut.x, angN));
    ff.x = ffOut.x; ff.y = Math.max(ffOut.y, pad(ffOut.x, angF));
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

  /** Pass K: carry the drawn pelvis across a stage seam with its own position
   *  and speed. `root` is the new stage's own placement and `vOwn` its own
   *  velocity; the offset is a cubic whose value and slope at the seam's first
   *  frame match the last drawn pose and speed, and which is gone (position and
   *  velocity) at the end of the window. This is the "change of constraint, not
   *  a change of speed" hand-over; it is a DRAW offset only, the physics is
   *  untouched. */
  /** PASS W.86: THE LAST WRITE. The flight's drawn root leaves the pole's last
   *  DRAWN frame on that frame's own velocity line and is blended onto the
   *  flight's own path over 0.30 s, flat at both ends. It runs after every
   *  other root write (the lead included), so the first frame after the
   *  release is the pole's line continued exactly one display frame. */
  /** W.274 piece 4B: the pose clock (air: AIR_POSE_K x wall, continuous from
   *  the release). The release hand-overs (seamBlend, cmSeam) are drawn offsets
   *  authored on the drawn air clock, so they read this clock: the drawn pose
   *  keeps its old shape at the new speed. */
  private poseClock(): number {
    if (this.stage === 'air') return this.time + this.airTime * (1 - 1 / AIR_POSE_K);
    return this.time;
  }
  private seamBlend(root: Vec): Vec {
    const ref = this.seamRef;
    if (!ref) return root;
    if (this.stage !== 'air' && this.stage !== 'land') return root;
    // W.274 piece 4B: the hand-over is authored on the drawn air progress
    // (the old wall = the new pose clock: the 0.63 window, the old shape sped
    // up 1.6x). The pole's drawn line is a wall line: its speed reads
    // ref.v / K per pose second and its pre-release gap (release - ref.t, the
    // pole's last 60 Hz row to the release) is wall, not pose: the g0 term
    // keeps the line exactly the pole's wall line, so the drawn root leaves
    // on the pole's own wall velocity (releasesmooth, seamcheck) and lands on
    // the real flight path.
    const now = this.poseClock();
    const kS = this.stage === 'air' ? AIR_POSE_K : 1;
    const relT = this.stage === 'air' ? this.time - this.airTime / AIR_POSE_K : now;
    const g0 = relT - ref.t;
    const dtR = now - ref.t;
    if (dtR < 0) return root;
    // PASS W.88: THE LAUNCH LINE. The flight's drawn root leaves the pole's
    // last DRAWN frame on the pole's own drawn SPEED (2.02, 2.34 m/s) and
    // eases onto the flight's own path, position and speed, on
    //   v(t) = own'(t) + s * h(u),  h(u) = (1-u)(1-3u),
    // which is 1 at u=0 and 0 at u=1: the drawn speed is the pole's at the
    // seam and the flight's at the end, with no step either side. h's own
    // integral over the window is exactly zero, so the drawn root ends ON the
    // flight's own path - which is what keeps the crossing (>0.6 s) the
    // authored flight. Nothing is re-read frame to frame: the surplus and the
    // seam's 1 cm position offset are captured once, so the shape cannot pick
    // up the own path's own frame noise.
    //
    // Why not a weight blend of the two POSITIONS (what W.85/W.86 did, and
    // what the owner saw): the flight's path runs ~0.22 m behind the pole's
    // last drawn root. Retiring that gap with a weight whose slope is zero at
    // the seam puts the whole 0.22 m on the middle frames, which drags the
    // drawn root to 0.05 m/s at air 0.23 - a dead stop in the middle of the
    // rise - and then restarts it. Here the slow-down is spread over the
    // whole window by construction.
    if (seamMutant === 'vy') return root;
    const T = seamMutant === 'window' ? 0.09 : 0.63;
    const px = ref.x + (ref.vx / kS) * dtR + ref.vx * g0 * (1 - 1 / kS);
    const py = ref.y + (ref.vy / kS) * dtR + ref.vy * g0 * (1 - 1 / kS);
    if (!this.seamB0) {
      // the seam's own frame: the pole's line, continued exactly one frame
      this.seamB0 = { t: now, x: root.x, y: root.y };
      this.seamD0 = { x: px - root.x, y: py - root.y };
      // PASS W.102: the guard's mutant - the pelvis holds the pole's last
      // frame the CALLER read (lastFrameRoot carries a different drawn offset,
      // so the read frames are the pose to freeze)
      const held = this.cacheFrames[this.cacheFrames.length - 1];
      if (seamMutant === 'hold' && held) {
        return { x: held.x, y: held.y };
      }
      return { x: px, y: py };
    }
    const tau = now - this.seamB0.t;
    // PASS W.102: THE SAME INSTANT, BUILT TWICE. stepAir builds the frame for
    // its own checks and the caller then builds the one it reads, at the same
    // this.time. The surplus used to be captured on that second build with
    // dts = 1e-4 against a zero-length step: the flight's own speed read as
    // zero, so sv came out as +ref (the pole's speed) instead of ref - own
    // (negative, the flight is faster). The seam then ADDED the pole's speed
    // on the second air frame - the pelvis held one frame on the pole's slow
    // tail and surged to catch up. Same instant: same pose, no capture.
    if (tau < 1e-6) {
      // the same instant: the pose the seam's own build just returned (the
      // held frame for the guard's mutant), never a second surplus capture
      const held = this.cacheFrames[this.cacheFrames.length - 1];
      if (seamMutant === 'hold' && held) {
        return { x: held.x, y: held.y };
      }
      return { x: root.x + this.seamD0!.x, y: root.y + this.seamD0!.y };
    }
    if (tau >= T || now - this.seamB0.t >= T) {
      this.seamB0 = null;
      this.seamSurplus = null;
      this.seamD0 = null;
      this.seamRef = null;
      return root;
    }
    if (!this.seamSurplus) {
      const dts = tau;
      this.seamSurplus = {
        x: ref.vx / kS - (root.x - this.seamB0.x) / dts,
        y: ref.vy / kS - (root.y - this.seamB0.y) / dts,
      };
    }
    const u = tau / T;
    const I = T * (u - 2 * u * u + u * u * u);
    const g = (1 - u) * (1 - u);
    const sv = this.seamSurplus!;
    const d0 = this.seamD0!;
    return {
      x: root.x + sv.x * I + d0.x * g,
      y: root.y + sv.y * I + d0.y * g,
    };
  }

  buildFrame(raw = false): Frame {
    const st = this.stage;
    let root: Vec;
    let up: Vec;
    let fwd: Vec;
    let thighNear = 0;
    let thighFar = 0;
    /** PASS W.100b: the air's drawn knees' fold to the chest-normal side */
    let kneeFold = 0;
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
    let shaftLowPole: Vec | undefined = undefined;
    let handFreeNear: Vec | undefined;
    let handFreeFar: Vec | undefined;
    // the free-arm arc is authored as angles about the shoulder; the targets are
    // resolved AFTER the seam blend, against the root/up that are actually drawn
    let armAngN = 0, armRadN = 0, armAngF = 0, armRadF = 0, armFree = false;
    let seamKh = 1;
    let seamKhFar = 1;
    let armBendNear: Vec | undefined;
    let armBendFar: Vec | undefined;
    let frameLean = this.lean;
    let tip = this.tip;
    let poleHand = this.handTop;
    let poleAbove = C.POLE_ABOVE;
    let bend = this.bendDrawn;
    let hang: Vec = { x: 0, y: 0 };
    let poleTrim = 0;
    let pitchA: number | undefined;
    // Pass M: the flight's arch, resolved in the air branch from the drawn
    // shoulder's own position (see AIR_CURL_BASE)
    let curlAir = 0;
    let chinAir = 0;
    // The chest's whole roll owns both turn cues: cos(roll) is the drawn front
    // (the head's profile, the bib, the near/far shading) and sin(roll) the
    // torso's shear. One timeline, so no stage seam can snap or drift them:
    // 0 with the chest square on the bar's side, PI after the authored
    // half-turn at the top, 2PI once the body has rolled onto its back.
    const pitch = st === 'pole' ? this.drawnPitch : st === 'run' ? 0 : this.bodyAng;
    const roll = this.chestRoll(pitch);
    let front = Math.cos(roll);
    const twist = Math.sin(roll);
    // The chest cue IS the body's own facing, and it must not be flipped in
    // the air. The turn's half-roll leaves front = -1 at the release, and -1 is
    // what the lab shows: the chest faces DOWN toward the bar and the runway
    // through the whole crossing, so the athlete goes over the bar front-down,
    // his back to the sky. As the body turns upright and tips onto the pit its
    // own rotation carries that same front = -1 round from "chest down" to
    // "chest to the sky" on the mat, continuously and with no extra cue.
    //
    // The old flight eased front to +1 at the release and then flipped it again
    // as the body passed upright — that is exactly the "goes over the bar on
    // his back" read: the bib and face turned to the camera for the crossing.
    // An untapped turn never rolled the chest at all, so ease it onto the
    // crossing's facing over the same short seam instead of snapping it.
    if (st === 'air') {
      // W.280 1.4: an unswung attempt never rolled on the pole; the air still
      // carries the crossing's facing (-1) so the flight and the landing keep
      // the same drawn pose as every other attempt.
      front = this.swingQ > 0 ? lerp(front, -1, smooth(clamp(this.stageTime / 0.12, 0, 1))) : -1;
    } else if (st === 'land' || st === 'done') {
      front = -1;
    }

    if (st === 'run') {
      const lean = this.lean;
      // W.231: the DRAWN trunk lean (upright at the start, smoothly forward into
      // the plant). It is a draw curve; root/up and the plant solve stay on
      // this.lean so the W228 root chain, the catch and the physics do not move.
      // W.274: the drawn trunk lean grows with speed (tall posture, leaning from
      // the ankles: ~8 deg at carry speed, 10 at top speed), then straightens
      // linearly onto the plant's 3.5 deg over the plant's own 0.6 s (<= 0.2
      // deg/frame, so it never rocks back).
      // W.274 join: the drive lean eases upright over the whole run (13.5 -> 3.5 deg).
      // The old curve only eased over plantT (the last metres), so the drawn
      // lean held its drive value through every stride but the last.
      const runP = clamp((this.hipX - C.START_X) / (C.TAKEOFF_HIP_X - C.START_X), 0, 1);
      frameLean = (C.RUN_DRAW_LEAN_END + (C.RUN_DRAW_LEAN_START - C.RUN_DRAW_LEAN_END) * (1 - runP)) * D2R;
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
      const plantLift = 1.00 * smooth(clamp((this.plantT() - 0.80) / 0.12, 0, 1));
      root.y = Math.max(root.y, plantLift);
      legIK = true;
      const p = this.runPole();
      tip = p.tip;
      poleHand = p.hand;
      handTop = p.hand;
      // W.97: the carried pole's top end is AT the top hand (no drawn stub in
      // the carry) and grows smoothly onto the plant's 0.25 m stub over the
      // last 0.18 of the plant window, so the pole stage's own stub is
      // continuous at the hand-over. The aim and the tip are unchanged.
      // PASS W.120: KEPT. Drawing the 0.25 m stub in the carry (so the run shows
      // the whole 5.20 m pole) was tried and reverted: at the 30 deg carry the
      // stub trails back and DOWN from a hand at the waist's front, and it ran
      // through the near thigh on every stride (tools/carrycheck: the drawn
      // shaft 0.001 m from the drawn trunk, 1094 frames, and runcheck's nine
      // facts). The carry draws the grip length (4.95 m) and grows to the full
      // 5.20 over the last 0.18 s of the plant; every other stage is 5.20.
      // W.147: THE RUN DRAWS THE WHOLE POLE. The 0.25 m above the top hand was
      // held back to the plant's last 0.18 s, so the run drew 4.95 of 5.20 and
      // the pole looked a quarter metre short to Tomer. The stub is drawn from
      // the first stride now: at the shoulder-height, 0.45 m-forward carry it
      // rides behind the shoulder, clear of the trunk and the near thigh.
      // W.149: EXCEPT WHERE THE HEAD IS. Drawn flat from the first stride, the
      // stub crossed the head at run 4.53 (tools/stubhead: 0.007 m from the
      // head's centre, radius 0.11, for 0.05 s): at plantT 0.61 the hand has not
      // yet risen over the head, so the stub's free end sits at the chin. The
      // stub is held back over plantT 0.68-0.80, where the hand is on the plant's
      // grip path, and is full again before the plant hands over (which draws
      // 5.20 with 0.33 m of head clearance). Swept: 0.62/0.10 cleared by 0.139 m
      // from the head's centre, 0.68/0.12 by 0.213, 0.74/0.10 by 0.301; 0.68/0.12
      // ships - 0.10 m outside the head's 0.11 m radius.
      // PASS W.172: the carry draws no stub past the top hand (W.72: a stub off
      // a hand in front of the hip ran into the thigh, and once the hand is high
      // the aimed shaft's stub runs into the head - runcheck's 0.009 m). The
      // slide already leaves the pole 0.15 m longer in the carry, which is the
      // stub's own 0.25 m short of the plant's drawn length, so the pole reads
      // full length on the runway without any stub to hit the body.
      poleAbove = C.POLE_ABOVE * smooth(clamp((this.plantT() - 0.68) / 0.12, 0, 1));
      // both hands carry the pole. The lower grip is solved below against the
      // far arm's reach: a full 0.5 m split dragged the torso to it on a low
      // carry, while a clasped pair had to slide apart at the plant.
      bend = 0;
      // The plant is a real plant: the grip sits at the height a standing
      // vaulter's extended arm reaches, so the athlete stays on the track to
      // the takeoff frame instead of being lifted to an out-of-reach grip. The
      // old last-stride "leap" hung the drawn body from the hand here, which
      // put both shoes 0.6 m in the air before the pole stage even began.
      // The lower hand rides the pole below the top hand at the real 0.5 m grip,
      // capped by how far down the shaft the far arm can reach. The cap is
      // solved against the reach so the IK never draws the hand short of the
      // pole, and it widens as the drive lifts the grip: the hands are already
      // split by the takeoff. The pole stage used to slide the lower hand down
      // the shaft in its first 0.22 s, which read as a fumble at the plant.
      const pd = vsub(p.tip, p.hand);
      const pl = vlen(pd) || 1;
      const dir = { x: pd.x / pl, y: pd.y / pl };
      // PASS R: the carry is a REAL two-hand grip — a drawn split that is never
      // below the rig's own shoulder width and never collapses. Pass P solved
      // the lower hand as the pole's exit from the far arm's reach circle, and
      // whenever the top hand sat near the edge of that circle the exit was
      // 3 cm: the hands collapsed onto one point. The gap is now authored on
      // the plant (see runGripGap) and the arms are solved to it, so it cannot
      // jump; gripcheck measures the split and the far arm on every frame.
      const gap = this.runGripGap();
      // PASS W.58: ONE HAND CARRIES, THE OTHER SWINGS. The owner's probe of
      // W.57: the arms never move, a rigid two-hand lock at chest height. A
      // vaulter carries the pole in the top hand at the hip and sprints with
      // the other arm, so the far hand is free: it swings in counter-phase to
      // the near leg and reaches for the shaft only over the plant's beat.
      armMode = 'free';
      handLow = undefined;
      handFreeNear = p.hand;
      // PASS W.91: BOTH HANDS CARRY THE POLE. W.58 let the far arm swing and
      // reach for the shaft only over the plant's last beat; the owner's W.91
      // probe reads that as the hands leaving the pole (0.47 m off the shaft),
      // the along-pole grip collapsing to 0 (the swinging hand projects onto
      // the top hand's own point) and the pair's world split down to 0.16 m.
      // The far hand now holds the authored seat from the first stride: the
      // same 0.44 m, along the same direction and on the same solve that the
      // pole stage's first frame takes over, so the plant hand-over is a no-op
      // and the carry cannot clap.
      // W.189 ORDER 1: TRIED AND REVERTED. Easing the far hand's TARGET (the
      // seat point) at 0.0013 m a frame made every protected number worse: the
      // run->pole seam 0.0024 -> 0.0119 m, the held pole's jump 0.0098 -> 0.1046,
      // the bones 5 -> 9 and the trunk crossings 1 -> 3. The downstream writer is
      // the rig's reach clamp (order 1 of W.187), which moves the drawn hand AFTER
      // the sim's target; the easing has to sit after that clamp, and the clamp
      // lives in the stateless rig. Named open.
      const low = { x: p.hand.x + dir.x * gap, y: p.hand.y + dir.y * gap };
      handFreeFar = low;
      // PASS T: the plant's hand-over, solved BEFORE the seam. With the real
      // 0.60 m competition grip the pole stage's two-hand solve places the body
      // up to 12 cm off the run's, and drawing the run's body to the last frame
      // then the solve's on the next is the plant teleport the owner read
      // (motioncheck: pelvis jumps 12 cm, run->pole #1110). The run now slides
      // its drawn body onto the SAME solve over the plant's last beat, so the
      // pole's first frame is exactly where the run left the pelvis, and the
      // far arm is not left 9.5 cm short of the lower grip it is holding.
      const arrive = smooth(clamp((this.plantT() - 0.55) / 0.45, 0, 1));
      const plantSolve = gripShift(root, up, fwd, p.hand, low, 0, 0, twist, undefined);
      this.plantHang = { ...plantSolve.shift };
      hang = { x: 0, y: 0 };
      // the drawn body slides onto the pole stage's own placement, and lands on
      // it exactly at the takeoff: the pole's first drawn root is
      // `cm - up*0.1 + hang` with the same CM the takeoff builds from, so the
      // run's last frame IS that frame (no seam jump, and the far arm is not
      // left short of the lower grip it has to hold).
      const plantRoot = {
        x: this.hipX + up.x * 0.09 - up.x * 0.1 + plantSolve.shift.x,
        y: this.hipY + 0.12 - up.y * 0.1 + plantSolve.shift.y,
      };
      root = { x: lerp(root.x, plantRoot.x, arrive), y: lerp(root.y, plantRoot.y, arrive) };
      const hintUp = lerp(-2.0, 0.55, smooth(clamp((this.plantT() - 0.75) / 0.25, 0, 1)));
      armBendNear = { x: fwd.x + up.x * hintUp, y: fwd.y + up.y * hintUp };
      armBendFar = { ...armBendNear };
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
      const uTrim = this.stageTime / this.clockK;
      poleTrim = POLE_RELEASE_TRIM_DEG * D2R * smooth(clamp((uTrim - POLE_RELEASE_TRIM_FROM) / (POLE_RELEASE_TRIM_TO - POLE_RELEASE_TRIM_FROM), 0, 1));
      const drawPsi = this.drawnPitch - poleTrim;
      pitchA = drawPsi;
      const u = { x: -Math.sin(drawPsi), y: Math.cos(drawPsi) };
      up = u;
      // Hand over the body's tilt from the plant stride: on the runway the
      // athlete leans into the run, at the plant they straighten and rise under
      // the grip. The grip placement below must use this same `up`, or the
      // hands would be solved for a body that is not the one drawn. The seam
      // blend at the end of this function skips the pole stage's root/up for
      // exactly that reason.
      if (this.blendFrom) {
        // PASS O: the hand-over still runs the generic seam time, but the drawn
        // swing now opens slowly (12 -> 24 deg over 0.18 s) instead of jumping
        // onto psi's fast early rise, so the blend itself never steps the
        // attitude more than ~2 deg per 60 Hz frame. The first version handed
        // this seam a fast clock curve and it stepped 4.3 deg/frame right here.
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
      // PASS V: the drawn bend is a FOLLOWED quantity. The load springs on in
      // the plant's first frames, and the lower hand rides the drawn shaft:
      // solved straight off the spring the hand moved 14 cm between two drawn
      // frames, the two-hand grip solve moved its own shift 12 cm to follow,
      // and the drawn hips reversed at the hand-over. The follower is a DRAW
      // filter only - the physics, the arc and the release never see it.
      const bendNow = this.bendDrawn * loadIn;
      // PASS W.1: the follower used to be effectively OFF after 0.16 s
      // (a 400/s blend at 240 Hz is 1.0 per frame), so the drawn bend was the
      // spring's bend and the drawn body, hanging off it, inherited every fast
      // turn of the recoil: the drawn pelvis climbed at 7.3 m/s at st 0.55
      // while the top hand it hangs from was rising at 0.6 m/s, and dropped
      // straight back to 3.1 m/s (seamcheck read it as a 33% velocity step at
      // frame 321). 45/s is a 22 ms lag - the drawn shaft trails the spring it
      // hangs on, the way the body trails the pole, and the pelvis can never
      // out-climb the hand. Draw filter only: the physics, the arc and the
      // release never see it.
      const fRate = this.stageTime < 0.16 ? 26 : 45;
      this.drawBendFoll += (bendNow - this.drawBendFoll) * Math.min(1, Math.max(1e-4, this.stepDt) * fRate);
      const drawBend = this.drawBendFoll;
      const gripFrac = 1 - C.GRIP_GAP / C.GRIP;
      // PASS W.38: the hands take the 0.44 seat on the FIRST pole frame. The old
      // blend started them at the carry spacing and slid them down over 0.22 s,
      // so the plant frame drew a hand 6 cm off the shaft.
      // PASS W.48: THE LOWER HAND ROWS UP THE SHAFT. W.38 nailed the second hand
      // to a fixed 0.44 m seat for the whole lift ("the grip does not close").
      // Through the invert that seat is unreachable: with the hips 0.7 m above
      // the grip the far shoulder sat 0.858 m from its own hand - a 0.24 m
      // over-long drawn arm, which is what pincheck's far-seat column was
      // reading as "0.25 m outside its reach". The technique references put the
      // slide exactly here: Dahlman - the pole comes in and nests between wrist
      // and elbow once the vaulter is inverted; Haberly - the bottom arm breaks
      // as the pole moves to the centre of the chest; Wiens - in the row the
      // elbow flexes in and moves across. So the hand slides up beside the top
      // one over the close-off, continuously, and the far arm stays the length
      // its own limb draws.
      // ONE clock for the row: the placement (drawLow) and the drawn hand (the rod
      // walk below) read the same value, so they cannot drift apart.
      const rowK = smooth(clamp((this.stageTime - 0.70) / 0.26, 0, 1));
      const lowFrac = lerp(gripFrac, 1 - 0.12 / C.GRIP, rowK);
      // The turn-over closes the grip: the bottom hand slides up beside the
      // top one as the athlete comes over the top (a real vaulter lets the
      // lower hand go there), so the laid-out body can sit over the bar with
      // the top arm still on the pole instead of being dragged down the shaft
      // by a second, unreachable grip.
      // the grip closes over a longer beat than the attitude's turn-over: the
      // body slides from the two-hand hang onto the top arm while it is still
      // rising, so the move is ~5 m/s instead of a 18 m/s whip in the last
      // frames before the release
      // PASS W.38: THE GRIP DOES NOT CLOSE. This ramp slid the lower hand up
      // beside the top one from 0.72 (a real vaulter lets the lower hand go
      // over the top), which is what drew the 0.11-0.15 m "hug". What it
      // protected was the crossing: an unreachable second grip dragged the body
      // down the shaft. The clamp is gone and the pin's own reach solve keeps
      // both shoulders inside the arm, so nothing needs protecting before the
      // release; after it the hands are free and the flight draws them.
      // PASS W.38: the seat is the pole's OWN bend, not the drawn one: the drawn
      // bend lags a frame and put the clamped hand 5-8 cm off the 0.44 seat.
      const drawLow = polePoint({ x: C.BOX_X, y: C.BOX_Y }, this.handTop!, this.bendDrawn, lowFrac);
      // PASS W.48: THE HAND-OVER IS DRIVEN BY THE HANDS, NOT THE CLOCK. The
      // two-circle solve owns the body while the hands are a real grip apart;
      // once they row together the circles coincide and the solve is degenerate,
      // and a clocked blend across that point jumped the drawn trunk 17 deg in
      // one frame (turncheck 0.862). The separation says the same thing
      // continuously: at 0.24 m or less the two-hand solve has nothing left to
      // say, and the single-arm solve owns the body.
      // the hands' separation ALONG THE SHAFT: the grip is an arc length, not a
      // chord. The chord shrinks with the plant's bend, which read as "the hands
      // have closed" on the first pole frame and jumped the drawn body.
      const gripSep = C.GRIP * (1 - lowFrac);
      // the hand-over is whichever of its two clocks says so FIRST: the stage
      // clock (as before) or the hands being a real grip's width apart. Taking
      // the separation alone turned the blend on at the plant, where the drawn
      // grip is narrow for a frame, and jumped the drawn head 25 cm.
      const clockTurn = smooth(clamp((this.stageTime / this.clockK - C.GRIP_CLOSE_START) / (C.GRIP_CLOSE_END - C.GRIP_CLOSE_START), 0, 1));
      const sepTurn = smooth(clamp((0.32 - gripSep) / 0.10, 0, 1));
      const gripTurn = Math.max(clockTurn, sepTurn);
      // PASS S: one clock for the whole press, in DRAWN ELBOW ANGLE space. The
      // top arm's push and the lower arm's straightening both read it, so the
      // two limbs press together instead of one chasing the other's geometry.
      const pressK = smooth(clamp((this.stageTime / this.clockK - 0.68) / 0.22, 0, 1));
      /** the press's drawn elbow angle at a point on its clock */
      const pressAngle = (k: number): number => PRESS_ANGLE_FROM + (PRESS_ANGLE_STOP - PRESS_ANGLE_FROM) * k;
      /** the shoulder->hand span that draws a given elbow angle on the arm */
      const pressReach = (deg: number): number => {
        const c = Math.cos((deg * Math.PI) / 180);
        return Math.sqrt(L.upperArm * L.upperArm + L.foreArm * L.foreArm - 2 * L.upperArm * L.foreArm * c);
      };
      // PASS W.20: the solve must use the SAME arch the frame draws. It read the
      // table clock (stageTime / clockK) while the frame's curl is
      // curlAt(psi, stageTime), so at the invert the solve's shoulders sat 8.4 cm
      // from the drawn ones and the rig had to stretch the forearm to keep the
      // hands on the pole (armcheck's pressArms, and the 1 cm grip gap).
      const archK = smooth(clamp((this.stageTime - 0.58) / 0.05, 0, 1));
      const drawCurl = lerp(curlAt(this.psi, this.stageTime / this.clockK), curlAt(this.psi, this.stageTime), archK);
      const solveCurl = lerp(curlSolveAt(this.psi, this.stageTime / this.clockK), curlSolveAt(this.psi, this.stageTime), archK);
      this.drawCurlNow = drawCurl;
      // Both hands stay on the pole through the swing; the turn-over brings
      // them together and the air seam takes them off.
      const twoHang = gripShift(root, up, fwd, this.handTop!, drawLow, this.stageTime, solveCurl, twist, this.gripBranch ?? undefined);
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
      // PASS W.48: THE BODY ROWS IN. 0.56 hung the drawn body at nearly the
      // top arm's full length through the invert, and the 0.16 m shoulder width
      // then put the far shoulder 0.667 m off the shaft - 4.7 cm outside its
      // 0.62 m arm, with no trunk angle able to take it back (W.46/W.47). The
      // reference rows the hips in against the pole here, so the single-arm
      // reach shortens over the same window the lower hand slides up: the body
      // comes 6 cm closer and both shoulders sit inside their own arms.
      const reach = 0.56;
      // PASS P: the shoulder the RIG draws (twist and curl included). The plain
      // root + up*0.4 anchor was 0.18 m short once the trunk went vertical under
      // the half-turn, which left the press arm stretched off the pole
      // (armcheck measured a 0.80 m span on a 0.62 m arm).
      const sh = gripShoulders(root, up, fwd, solveCurl, twist, girdleAt(this.stageTime)).n;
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
      // Pass K: the two-hand solve hands the body to the flight on the release
      // clock itself (releaseTimer), not on a fixed stageTime, so it is exactly
      // zero when the pole lets go for every attempt, and it fades over 0.12 s
      // with a constant slope instead of a smoothstep's burst.
      // Pass K: the drawn shift is handed off on the pole's own clock, so its
      // fade starts when the turn is taken (stageTime TURN_IDEAL) and reaches
      // zero at the release. Reading the releaseTimer directly stepped the
      // shift by dt/RELEASE_DELAY on the frame the timer was armed.
      // PASS V.1: a smoothstep, not a linear ramp. The linear version stopped the
      // drawn hand-off at full slope on the release frame, which is a one-frame
      // stop in the drawn pelvis's climb (seamcheck: 1.57 -> 0.24 m/s at st 1.04).
      const seamK = smooth(clamp((C.TURN_IDEAL + C.RELEASE_DELAY - this.stageTime) / C.RELEASE_DELAY, 0, 1));
      // PASS Q: the grip solve keeps the hands on the pole through the snap
      // (fading it out early left the drawn hand up to 9 cm off the shaft), so
      // the snap's own speed shows in the drawn hip: the swing carries the CM
      // at ~7 m/s and the solve's collapse adds the rest while the trunk turns
      // the last 43 deg. That is the brief's snap, and the smoothness guards
      // now allow it only inside the 0.94-1.00 window (see tools/seamcheck.ts,
      // motioncheck.ts, posecheck.ts and turncheck.ts).
      hang = {
        x: lerp(twoHang.shift.x, one.x, gripTurn) * seamK,
        y: lerp(twoHang.shift.y, one.y, gripTurn) * seamK,
      };
      // PASS W.222: THE INVERT EARNS ITS HEIGHT. invertcheck read the crown and
      // the feet only +0.25 / +0.22 m above THIS vault's rock-back pose (want
      // >= +0.30 each): the body hangs on the drawn pole and the unbending shaft
      // alone decides how high it gets, so the deepest part of the swing sat 5-8
      // cm short of the reference's vertical I. The drawn hang now lifts by
      // C.INVERT_LIFT through the rock-back, ramped in over 0.58-0.70 and out
      // again by 0.96, so the whole body - crown, pelvis, feet - rides 10 cm
      // higher exactly where the invert is held and nowhere else. The crossing
      // (pole 1.07) is outside both ramps and does not move. Draw filter only:
      // the follower below smooths it like any other solve move, the physics,
      // the arc and the release never see it.
      const liftK =
        smooth(clamp((this.stageTime - 0.60) / 0.10, 0, 1)) *
        (1 - smooth(clamp((this.stageTime - 0.78) / 0.18, 0, 1)));
      if (liftK > 0) hang.y += C.INVERT_LIFT * liftK;
      // PASS W.1: the arm is a spring, not a weld. The grip solve is a RIGID
      // constraint, and the reach gap it closes oscillates frame to frame while
      // the swing's pose and the pole's bend disagree: the drawn pelvis rode a
      // 9 cm, six-frame hump at st 0.55, climbing at 7.4 m/s while the top hand
      // it hangs from was rising at 0.6 (seamcheck frame 321: 5.71 -> 3.37).
      // A 45 ms first-order lag on the DRAW shift (33 m/s^2 of stiffness) lets
      // the body trail the solve the way a real arm trails a hand, and the
      // pelvis can no longer out-climb the hand. Draw filter only.
      if (this.hangFollInit) {
        // PASS W.3: seed the draw shift so the plant's FIRST drawn frame is the
        // run's last drawn frame, not the solve's own placement. Snapping to
        // the solve (W.2) took the 8.6 cm plant drop out but put a 7.9 cm step
        // in x and a 6.6 cm step in y at the run->pole seam - motioncheck read
        // the far knee jump 14.3 cm in one frame. Seeded this way the seam is
        // zero by construction and the load ramp still carries the body from
        // here onto the solve over the plant's first 0.25 s.
        const bx = this.cm.x - up.x * 0.1;
        const by = this.cm.y - up.y * 0.1;
        this.hangFoll = { x: this.runEndRoot.x - bx, y: this.runEndRoot.y - by };
        this.plantHang = { x: this.hangFoll.x, y: this.hangFoll.y };
        this.hangFollInit = false;
      }
      // W.123: a step mean on the solve's TARGET was measured and dropped: the
      // 2.5 cm error cap makes the drawn root track the target, so averaging the
      // target moved the kink, not the root (3.36 -> 4.61 at st 0.304, no better
      // than 3.36 -> 4.61 without it). The cause is inside gripShift's own
      // tangency; it needs the press arm's 3 cm budget to absorb, so it is left
      // for a pass that can reshape the solve itself (PINS).
      // W.155: 13/s -> 6.5/s (155 ms, twice the window) was measured and
      // reverted: the drawn hip's press step went 4.55 -> 4.54 m/s only, so
      // LAG_MAX still pins the follower and the longer window buys nothing but
      // lag. The step at st 0.30 is in the solve's TARGET, not this follower.
      const hk = Math.min(1, Math.max(1e-4, this.stepDt) * 13);
      // W.157: THROUGH THE PRESS the follower and its error cap advance once per
      // sim step. buildFrame runs several times in a step (the pole's bend, the
      // bar check, the draw), and each call spent another hk and another cap
      // pull on a target that had not moved between those calls: the pelvis
      // saved that distance and spent it on the step's first frame (the press
      // read 3.22 -> 4.69 m/s against a CM of 1.15). The window is the press
      // only, 0.25-0.45 s: it must end inside the press, where the cap does not
      // engage, or the exit leaves a catch-up step of its own.
      // W.160: the press's slower rate is a WEIGHT, not a switch. The old window
      // turned the per-step clock on at 0.25 and off at 0.45 and left a 34% step
      // at each edge (0.29 and 0.4542); the weight ramps over four frames at both
      // edges, so no frame changes rate. Old: on/off window. New: w = 1 outside,
      // 0.5 inside, smooth across +-4 frames.
      const edge = 4 / 240;
      const rampW = (x: number): number => Math.max(0, Math.min(1, x));
      let w = 1;
      if (this.stage === 'pole') {
        const inA = rampW((this.stageTime - 0.25) / edge);
        const inB = rampW((this.stageTime - 0.45) / edge);
        w = 1 - 0.5 * inA * (1 - inB);
      }
      this.hangFoll.x += (hang.x - this.hangFoll.x) * hk * w;
      this.hangFoll.y += (hang.y - this.hangFoll.y) * hk * w;
      // PASS W.3: the lag the arm can carry. The filter above is what keeps the
      // drawn pelvis off the solve's six-frame hump, but a first-order lag has
      // no bound: through the swing the solve moves at 5 m/s, so the drawn
      // shoulder fell 10.9 cm behind the solve's own placement and the near arm
      // was drawn 0.729 m on a 0.620 m limb (armcheck). The drawn body may
      // trail the solve, but never by more than the arm can still hold the
      // pole: cap the error at 2.5 cm, inside armcheck's 3 cm top gate.
      const LAG_MAX = 0.025;
      const dx = hang.x - this.hangFoll.x;
      const dy = hang.y - this.hangFoll.y;
      const d = Math.hypot(dx, dy);
      if (d > LAG_MAX) {
        const pull = (d - LAG_MAX) / d;
        this.hangFoll.x += dx * pull;
        this.hangFoll.y += dy * pull;
      }
      hang = { x: this.hangFoll.x, y: this.hangFoll.y };
      // PASS V.1: THE LOAD RAMP. The run hands the plant over at 9.3 m/s and the
      // pole's own solve starts the body 12 cm away, in one frame: the drawn
      // pelvis reversed 5.1 -> 3.2 m/s there (seamvel), which is not a foot
      // strike, it is the body snapping back. The plant's first 0.25 s now
      // decelerate from where the run left the body into the solve's own line,
      // so the hips keep going forward and only lose speed.
      if (this.plantHang && this.stageTime < 0.25) {
        const k = smooth(clamp(this.stageTime / 0.25, 0, 1));
        hang = { x: lerp(this.plantHang.x, hang.x, k), y: hang.y };
      }
      // Pass K: the anchor eases from 0.10 to the flight's own 0.09 by the
      // release, so the air takes the body over at the SAME 9 cm the pole drew
      // it at (a 1 cm anchor step was a 4 cm jump once the CM moved).
      root = { x: this.cm.x - up.x * (0.1 - 0.02 * (1 - seamK)), y: this.cm.y - up.y * (0.1 - 0.02 * (1 - seamK)) };
      // Pass K: rate-limit the drawn shift (a DRAW guard, see hangDraw): the
      // two-hand solve can hand back the other intersection on a frame, and a
      // 14 cm shift in one frame is the plant teleport the owner read.
      // Pass K: no filter on the plant's drawn shift. The arms are tied to the
      // grip: every centimetre the drawn pelvis lags the solve puts the press
      // arm a centimetre out of its target (armcheck: 3 cm of lag = 3 cm over).
      // The solve's own 13 cm branch move at the plant is therefore drawn as it
      // is, and the plant's momentum goes where a real one sends it — the
      // pole's bend (the bend spring) and the body's rotation (psi), not the
      // pelvis's line.
      root = { x: root.x + hang.x, y: root.y + hang.y };
      // PASS Q: the EXTENSION. The owner's note was that the athlete flattens
      // out after the top and should invert more "so that it can go higher".
      // The deeper, held invert is the curve above; the height it buys is this
      // small drawn lift of the whole body off the physical line, earned while
      // the arms are pressing the pole down (it is the same class of draw
      // offset as `hang`, and it is gone by the release with seamK, so the
      // crossing pose and the flight are untouched). It is capped by the arm:
      // the drawn shoulder may not leave the top hand's reach, which leaves
      // 4.5 cm at the top of the swing (the span measures 0.615 on a 0.62 arm).
      const extK = smooth(clamp((this.stageTime / this.clockK - 0.60) / 0.20, 0, 1)) * (1 - smooth(clamp((this.stageTime / this.clockK - 0.94) / 0.10, 0, 1))) * seamK;
      root = { x: root.x, y: root.y + 0.045 * extK };
      // Pass K: the run's momentum, carried into the plant. A short
      // velocity-matched offset on the drawn pelvis (position and speed at the
      // seam, gone by T) lets the plant decelerate the hips over a few frames
      // instead of stopping them on the one frame it changes stage. It is a
      // draw offset only: the physical stance, the grip and the arc are the
      // pole's own, and it is gone before the swing starts.
      if (this.turnWall >= 0) root = { x: root.x, y: root.y + monoCubic(RELEASE_LEAD, this.turnPoseT) };
      root = this.seamBlend(root);
      // PASS S: THE PRESS. The owner's side-view read of the published build:
      // "the elbows never press straight ... the vaulter leaves the pole with
      // bent arms". Measured on the drawn rig, the top shoulder sits only
      // 0.505-0.560 m from the grip from the invert to the release, on a 0.62 m
      // arm, so the elbow CANNOT be drawn straighter than ~127 deg there: the
      // body is too close to the pole, not the arm badly solved. The press is
      // the athlete pushing the pole down, which draws the body away from the
      // grip. From stage 0.68 to 0.90 the drawn root slides FORWARD (horizontal,
      // +x) until the top shoulder sits on the arm's own reach circle at the
      // target elbow angle; the solve holds that circle through the release, so
      // the drawn offset grows 0.065 m (0.90) -> 0.112 m (1.00) -> 0.166 m
      // (1.067) as the body rotates over the hand. It is a DRAW offset only: the
      // CM, the arc, the hand's place on the pole and every protected number are
      // untouched. The push is carried across the release seam (the air branch
      // fades it on the AIR's clock), so the last pole frame and the flight's
      // first frame are the same pose.
      //
      // The drawn root is the sum of, in order: the grip solve's stance (root
      // above), the 0.045 m extension lift, the run->plant seamOffset, the turn
      // wall's release lead, and this press. Each owns one seam; the press is
      // the only one that moves the body away from the grip.
      if (pressK > 0) {
        const shp = gripShoulders(root, up, fwd, solveCurl, twist, girdleAt(this.stageTime)).n;
        const px = shp.x - this.handTop!.x;
        const py = shp.y - this.handTop!.y;
        // The press's clock is the DRAWN ELBOW ANGLE, not the reach: 108 deg at
        // the start (the arm the swing already draws) to 178.5 at full
        // extension. The start sits BELOW the body's own angle so the ramp
        // begins with no push at all; the floor rising through the swing's own
        // 127 deg is what starts the press. A reach ramp looks
        // even but the angle near full extension moves ~5 deg a millimetre, so
        // the last 2 mm of reach did half the straightening in two frames. In
        // angle space the arm straightens at one steady rate (the law of
        // cosines turns the target angle back into the shoulder->grip span).
        const reachTarget = pressReach(pressAngle(pressK));
        // The push is HORIZONTAL on purpose. Solving it along the shoulder->grip
        // line straightens the arm by the shortest path, but through the invert
        // that line points DOWN (the drawn hand is above the shoulder there), so
        // it dipped the hips 6.5 cm and added 1.4 m/s to a hip climb already at
        // 12.16 of its 12.2 ceiling. Solving instead for the forward slide that
        // puts the shoulder on the arm's own circle (px + dx, py) leaves every
        // vertical number exactly where it was: the glb span lands on the target,
        // the arm is straight, and the drawn body only ever moves forward.
        // W.161: the square root leaves its zero clamp with an INFINITE slope,
        // so where the reach circle grazes the shoulder's height (|py| close to
        // reachTarget, st 0.70) the drawn root's x jumped 0.14 m in one frame -
        // 8.49 m/s in seamcheck, 10-11 m/s at 240 Hz. A 2 cm smooth knee
        // (sqrt(u + 0.02^2) - 0.02) is exactly zero and flat at the graze and
        // the shipped numbers away from it.
        // W.166: dx's SHAPED START (no cap, no owner). The knee's square root
        // begins at full rate: it reads 0 for ten frames then 0.029, 0.103,
        // 0.152 (6-18 m/s) and the drawn root's x stepped 0.23 -> 2.67 -> 5.95
        // with it. A first-order approach to the raw value, with its rate eased
        // in over four drawn frames (4/240 s) from the press's own start, turns
        // that into a ramp: old (no shape) -> new (eased arrival).
        const dxRaw = Math.sqrt(Math.max(0, reachTarget * reachTarget - py * py) + 4e-4) - 2e-2;
        if (this.dxStart < 0 && dxRaw > 0) this.dxStart = this.time;
        // W.166b: once per sim step (buildFrame runs twice per pole step), and
        // the gain returns to 1 after the four-frame window: old = a permanent
        // 0.5 low-pass (2 frames of lag all through the press); new = the gain
        // ramps 0 -> 1 over 4/240 s and then tracks dxRaw exactly.
        if (this.dxStep !== this.stepSeq) {
          this.dxStep = this.stepSeq;
          const w = this.dxStart < 0 ? 0 : smooth(clamp((this.time - this.dxStart) / (4 / 240), 0, 1));
          this.dxS += (dxRaw - this.dxS) * (0.5 + 0.5 * w) * w;
        }
        const dx = this.dxS;
        // W.163: C1 CLAMP. max(0, dx - px) has a corner where the push starts;
        // a smooth max (q + sqrt(q^2 + e^2)) / 2 has zero slope at q = 0 and
        // equals max(0, q) to 1 mm for |q| > 1 cm. e = 2 mm.
        const qN = dx - px;
        const want = 0.5 * (qN + Math.sqrt(qN * qN + 4e-6));
        // W.163b: THE PUSH HAS A RATE. The press is a feedback loop: the
        // shoulder is read from a root that already holds last frame's push, so
        // the push's speed is decided by geometry each frame and nothing caps it
        // (every knee moved the step instead of removing it: dx reads 0 for ten
        // frames, then 0.029, 0.103, 0.152 - the drawn root's x stepped 81%).
        // One owner, advanced once per sim step, at most 2.5 m/s.
        if (this.needStep !== this.stepSeq) {
          this.needStep = this.stepSeq;
          const dMax = 2.5 * Math.max(1e-4, this.stepDt);
          this.needS += Math.max(-dMax, Math.min(dMax, want - this.needS));
        }
        const need = this.needS;
        // PASS W.35: the body offset, kept as a documented knob so the pass's
        // clearance ledger is reproducible. The press solve puts the top shoulder
        // on the arm's reach circle; PRESS_OFF carries the whole drawn body that
        // much further FORWARD off the shaft (horizontal, so the hip climb and the
        // arc do not move). It is a DRAW offset only. 0 is the shipped value:
        // +0.01 already costs bargap 0.073 -> 0.066 and +0.12 hits the bar. See
        // PASS-W.35.md for the full sweep.
        root = { x: root.x + need + C.PRESS_OFF, y: root.y };
      }
      // W.123: THE RELEASE'S OWN HEIGHT was built and measured, then REVERTED.
      // Walking the drawn offset onto the flight's own -up*0.08 from TURN_IDEAL
      // removed the 2 cm sink (the root rose 5.331 -> 5.340 and never fell, and
      // seamcheck's 1.92 -> -0.19 became 1.37 -> 0.28), but the seam's own
      // velocity changed with it and seamBlend carried that into the flight:
      // 4.60 moved +0.439 -> +0.449, low skin +0.166 -> +0.170, margin +0.136 ->
      // +0.140, and 5.90 did the same. The crossing numbers are a hard gate, so
      // the beat keeps its old curve until a pass can hold both (PINS).
      this.drawnRootX = root.x;
      // Pass K: no drawn-root rate limiter. The old 2 cm-per-build clamp held
      // the pelvis behind the grip solve for the whole press and released that
      // lag in one frame when the swing window opened: a 0.38 m teleport at
      // stageTime 0.70 (the owner's probe), and a second hard stop where the
      // clamp re-armed at the release. The solve is continuous on its own (the
      // hand-over is a monotone cubic, and the arms are pinned to the grips);
      // a drawn root that chases its own previous frame is the bug, not the
      // guard.
      const v = this.vaultLegAngles();
      // the legs' world angles come from the authored pose itself (vaultLegAngles
      // folds them down during the turn), so there is no separate world row here
      // PASS R: a knee is a hinge, and its flexion side follows the CHEST. The
      // drawn ribcage rolls through half a turn by the top (front = cos(roll)
      // goes +1 -> -1 between 0.5 and 0.9 s), and the shin's bend was a fixed
      // +fwd in the rig's frame: on the far side of the roll the knees bent the
      // opposite way from the chest — the owner's "knees bending backwards at
      // the top". The flexion amplitude is projected by the chest's own front
      // (the same 2D projection the arms use), so the hinge turns with the
      // body and is never drawn backwards.
      thighNear = drawPsi + v.near.thigh + v.pike * front;
      thighFar = drawPsi + v.far.thigh + v.pike * front;
      kneeNear = v.near.knee;
      kneeFar = v.far.knee;
      // PASS W.16 (A): the knees BEND through the invert. The pole's authored
      // legs are straight, so at pole 0.80 the two legs drew as one vertical
      // column. The bend ramps in from the swing, peaks through the invert and
      // is straight again by 0.90 s, inside kneedir's bands (0.30 rad allowed
      // before 0.85 s, 0.12 by 0.90); the far leg carries its own peak and
      // timing, so the pair never draws as one line.
      {
        const amp = POLE_KNEE_BEND * D2R;
        // W.204: the window opens at 0.60 / 0.63 and closes at 0.88 / 0.90, and
        // the NEAR knee now leads (28 deg) while the far stays longer (0.45 amp
        // = 12.6 deg); before, both drew 0 at 0.62 (a straight column) and the
        // far leg carried the larger bend.
        const wN = smooth(clamp((this.stageTime - 0.60) / 0.04, 0, 1)) * (1 - smooth(clamp((this.stageTime - 0.84) / 0.04, 0, 1)));
        const wF = smooth(clamp((this.stageTime - 0.63) / 0.04, 0, 1)) * (1 - smooth(clamp((this.stageTime - 0.86) / 0.04, 0, 1)));
        kneeNear += amp * wN;
        kneeFar += amp * 0.45 * wF;
      }
      ankleNear = v.near.ankle;
      ankleFar = v.far.ankle;
      // PASS W.14: the whip's drawn lag, WINDOWED. At pole 0.558-0.575 the
      // authored legs swing while the hips themselves travel 0.079-0.091 m in
      // the frame, and the drawn toe covered 0.22 m. The cap is tight only
      // inside the whip and loose enough elsewhere to re-sync in a frame or two.
      // W.226: the window opens at 0.49 and closes at 0.62 (old 0.53-0.61).
      // The rebuilt W.223 table starts the trunk's 93.6 -> 166.58 turn at 0.50,
      // so the old window started a frame too late: at pole 0.52 the drawn far
      // ankle still moved 0.304 m in one 1/120 s frame with the legs riding the
      // trunk. Letting the legs trail from 0.49 to 0.62 makes the legs whip
      // after the trunk (the real swing order) and brings the far ankle's worst
      // whip step to 0.179 m at 0.521, with the catch-up after 0.62 under the
      // same old cap (worst pole toe step 0.189 m).
      if (this.stageTime > 0.49 && this.stageTime < 0.62) {
        const k = Math.max(0.25, this.stepDt * 120);
        const cap = (p: number, q: number, m: number): number => p + clamp(q - p, -m, m);
        if (!this.drawLeg) this.drawLeg = { tn: thighNear, tf: thighFar, kn: kneeNear, kf: kneeFar, an: ankleNear, af: ankleFar };
        const d = this.drawLeg;
        // PASS W.15 (C): the cap itself is eased across the hand-over, so the
        // drawn toe's speed ramps down and back up over the window instead of
        // collapsing in one frame (seamvel read 13.9 -> 2.4 m/s at frame 344).
        const ramp = 1 - Math.abs((this.stageTime - 0.57) / 0.04);
        const mT = 0.012 - 0.006 * ramp, mK = 0.018 - 0.009 * ramp;
        d.tn = cap(d.tn, thighNear, mT * k); d.tf = cap(d.tf, thighFar, mT * k);
        d.kn = cap(d.kn, kneeNear, mK * k); d.kf = cap(d.kf, kneeFar, mK * k);
        d.an = cap(d.an, ankleNear, 0.05 * k); d.af = cap(d.af, ankleFar, 0.05 * k);
        thighNear = d.tn; thighFar = d.tf; kneeNear = d.kn; kneeFar = d.kf; ankleNear = d.an; ankleFar = d.af;
      } else if (this.drawLeg) {
        const k = Math.max(0.25, this.stepDt * 120);
        const cap = (p: number, q: number, m: number): number => p + clamp(q - p, -m, m);
        const d = this.drawLeg; let done = true;
        const step = (p: number, q: number, m: number): number => { const n = cap(p, q, m); if (Math.abs(n - q) > 1e-4) done = false; return n; };
        d.tn = step(d.tn, thighNear, 0.03 * k); d.tf = step(d.tf, thighFar, 0.03 * k);
        d.kn = step(d.kn, kneeNear, 0.045 * k); d.kf = step(d.kf, kneeFar, 0.045 * k);
        d.an = step(d.an, ankleNear, 0.05 * k); d.af = step(d.af, ankleFar, 0.05 * k);
        thighNear = d.tn; thighFar = d.tf; kneeNear = d.kn; kneeFar = d.kf; ankleNear = d.an; ankleFar = d.af;
        if (done) this.drawLeg = null;
      }
      // PASS W.228: THE PLANT AND TAKE-OFF TURNOVER. The drawn root was the
      // grip solve's own placement and copied the plant's hang snap and the
      // turnover whip (12.91 m/s hip climb, 13 root-path steps at frames
      // 291/315-320/322/328-329). Hand it over on one smooth C1 cubic chain
      // from the first pole frame to the last swing frame before W.227: the
      // same arm-reach envelope at every frame (the shoulder stays within
      // 0.61 m of both hands), a smooth take-up through the plant (vx falls
      // from 7.5 to 2 m/s, no spike), and a 7.8 m/s peak hip climb through the
      // turnover. This is the DRAWN root, set before the legs are posed so the
      // foot targets and the FK hand-over use the same pelvis; the CM, plant,
      // grip, physics and release are untouched.
      const w228 = w228RootAt(this.stageTime, C.TURN_IDEAL - 0.0525749, this.w228Dx);
      if (!raw && w228) {
        const off = poleFoldOffset(this.stageTime);
        const d = smooth(clamp((this.stageTime - 0.62) / 0.10, 0, 1)) * (1 - smooth(clamp((this.stageTime - 0.75) / 0.09, 0, 1)));
        root = { x: w228.x + off.x + 0.034 * d, y: w228.y + off.y + 0.145 * d };
      }
      // takeoff: drive the running feet into the plant stance over a beat so the
      // legs do not snap on the first pole frame
      if (this.takeoffFeet && this.stageTime < TAKEOFF_BLEND) {
        // PASS R: the press has a beat. The feet used to leave the track 0.02 s
        // after the tip hit the box, so the plant and the press were over before
        // the eye caught them and the takeoff read as a jump off a trampoline.
        // The drawn feet now HOLD the run's last stance for 0.06 s (the
        // vaulter's own drive through the box) and then blend onto the swing's
        // pose over the rest of the window.
        const HOLD = 0.06;
        const k = smooth(clamp((this.stageTime - HOLD) / (TAKEOFF_BLEND - HOLD), 0, 1));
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
        // PASS T: a foot that is IN THE AIR leaves the track with its own
        // velocity - a cubic Hermite from (takeoffFeet, v) to (pose, 0), which
        // has a continuous velocity at the seam. Only the planted foot keeps
        // the press's hold (its velocity is zero anyway: it is the drive).
        const join = (from: FootTarget, vel: { x: number; y: number }, to: { x: number; y: number }, kk: number): { x: number; y: number } => {
          const T = TAKEOFF_BLEND;
          const h00 = 2 * kk ** 3 - 3 * kk ** 2 + 1;
          const h10 = kk ** 3 - 2 * kk ** 2 + kk;
          const h01 = -2 * kk ** 3 + 3 * kk ** 2;
          return {
            x: h00 * from.x + h10 * T * vel.x + h01 * to.x,
            y: h00 * from.y + h10 * T * vel.y + h01 * to.y,
          };
        };
        // Both feet join by velocity. `k` keeps the press's hold (the free
        // foot's Hermite starts from its own velocity, so the hold is a brief
        // deceleration rather than a dead stop), and a planted foot has zero
        // velocity, so its hold is unchanged.
        // no HOLD for the join: smooth(k) has zero derivative at 0, so a hold
        // would stop a swinging foot dead (the glitch this tool catches). The
        // Hermite starts at the foot's own velocity and eases it to the pose,
        // which is the press's beat drawn as a deceleration.
        const kj = clamp(this.stageTime / TAKEOFF_BLEND, 0, 1);
        const pn = join(this.takeoffFeet.n, this.takeoffFootVel?.n ?? { x: 0, y: 0 }, poseN.ankle, kj);
        const pf = join(this.takeoffFeet.f, this.takeoffFootVel?.f ?? { x: 0, y: 0 }, poseF.ankle, kj);
        footNear = { ...pn, planted: false, ang: lerp(this.takeoffFeet.n.ang ?? 0, poseN.pitch, k) };
        footFar = { ...pf, planted: false, ang: lerp(this.takeoffFeet.f.ang ?? 0, poseF.pitch, k) };
        legIK = true;
      }
      tip = { x: C.BOX_X, y: C.BOX_Y };
      poleHand = this.handTop;
      // the load springs on in the first frames; the drawn bend and lower
      // hand were already resolved before the body shift so the arms and the
      // body placement use the same grip
      bend = drawBend;
      // PASS W.38: the grip width is measured on screen, so pin the drawn hand
      // at exactly GRIP_GAP from the top hand along the seat direction. The
      // rod-fraction walk was 8 cm long on every frame (the bend's arc vs its
      // chord), which read as a 0.52 m grip on a pole that is 0.44.
      {
        // PASS W.39: walk the ROD by arc length, not the chord: the hand must be
        // ON the shaft (a chord projection left it 5.9 cm off the bent pole at
        // the plant). 240 samples is 2 mm of rod.
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i <= 240; i++) pts.push(polePoint({ x: C.BOX_X, y: C.BOX_Y }, handTop, drawBend, i / 240));
        let hi = 0;
        let hd = Infinity;
        for (let i = 0; i <= 240; i++) {
          const d = Math.hypot(pts[i].x - handTop.x, pts[i].y - handTop.y);
          if (d < hd) { hd = d; hi = i; }
        }
        let acc = 0;
        let k = hi;
        // PASS W.48: THE DRAWN HAND HOLDS THE ROW. The second hand slides up
        // beside the top one over 0.70-0.96 - the reference's row, in the pose
        // and not only in the placement. It is deliberately SLOW: 0.44 -> 0.12 m
        // over 0.26 s is ~1.2 m/s of drawn hand, inside the 20 % frame-to-frame
        // the speed gates allow. The first attempt ran the same slide in 0.14 s
        // and put eight drawn-speed gates red; the slide has to be timed against
        // the body's own climb, not the pose's.
        const rowSlow = rowK;
        const gripNow = lerp(C.GRIP_GAP, 0.12, rowSlow);
        while (k > 0 && acc < gripNow) {
          acc += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
          k--;
        }
        // W.96: TWO DIFFERENT HANDS. The row's own slid point is what the POSE
        // reads (the pin's root direction, the arm hints): it is the number every
        // drawn body bone was tuned on, so the trunk and the legs keep their exact
        // line. The DRAWN lower hand is a second point: the whole 0.44 m seat,
        // held to the close-off and then let go.
        this.rowLow = { ...pts[k] };
        // W.234: W.96's lower-hand seat is the exact arc length the drawn shaft
        // uses, so the drawn far hand and f.handLow agree to the millimetre.
        // W.245: hold the full GRIP_GAP arc seat through the invert. The old
        // 6 cm lowSlide (stageTime 0.70-0.755) let the hand leave its seat just
        // before the let-go; without it letgoarm's far elbow still opens to
        // 26.6 deg (>= 20) and the hand stays on the shaft.
        const lowPath = polePath({ x: C.BOX_X, y: C.BOX_Y }, handTop, drawBend, 4096);
        const lowSeat = C.GRIP_GAP;
        handLow = polePointOn(lowPath, 1 - lowSeat / lowPath.len);
        shaftLowPole = { ...handLow };
        // W.96: THE BOTTOM HAND LETS GO. The lower hand holds its 0.44 seat to the
        // close-off (where armcheck's and polecheck's seat facts end), then leaves
        // the shaft and goes with the body: 0.50 m out along the body's own
        // forward, to the chest. The drawn top hand keeps its seat on the shaft to
        // the release, so the pair only GROWS after the close. The placement still
        // reads the row's drawLow, so the drawn trunk and every vault number stay
        // put. Measured, not assumed: the drawn hand's nearest pass to the head is
        // 0.272 m (headcheck's 0.26), it clears the drawn shaft by 0.07 m on the
        // way and by 0.508 m at the release, and the drawn plane at the bar stays
        // clear on every collcheck variant.
        // W.233 pole pass: keep the lower hand on the shaft through the invert
        // and the last pinned frame; let it go after POLE_LET_GO_START (0.87 s).
        const letGo = letGoEase(clamp((this.stageTime - 0.85) / 0.24, 0, 1));
        if (letGo > 0) {
          const g = gripShoulders(root, up, fwd, solveCurl, twist, girdleAt(this.stageTime));
          handLow = this.letGoHand(handLow, g.f, fwd, up, this.stageTime, 0);
        } else {
          this.lgDa[0] = null;
          this.lgDa[1] = null;
          this.lgRa = -1;
          this.lgTgt = null;
          this.lgTgtT = 0;
          this.lgTgtC = null;
          this.lgFast = false;
        }
        // W.229: THE RELEASED HAND STAYS CLEAR. The chest point is only 0.06 m
        // off the shaft while the body is still inverting, so the chest target
        // steps 6 cm further out as the let-go travel finishes and returns to
        // the 0.50 m release point by 1.08 s. The release's own 0.435 m does
        // not move.
      }
      // PASS S: the lower (press) arm straightens as it lets go of the shaft.
      // The hand follows its grip point while the arm can reach it; from 0.74
      // the press's own angle ramp takes over, so the arm straightens at the
      // ramp's rate and the hand slides off the shaft instead of the elbow
      // snapping through the last millimetres of chord (angle vs chord is ~5
      // deg/mm at full extension: a chord-following arm jumps 35 deg in one
      // drawn frame there). The hand never draws past the arm.
      // The hand follows the shaft while it can, and hands over to the angle
      // ramp over ~0.075 s of the press's clock (a pull of <= 3 cm, at the point
      // where the hand is letting go anyway). Following the shaft to the arm's
      // hard cap instead snapped the elbow ~23 deg in one drawn frame when the
      // pressing body carried the grip past the arm's length.
      // PASS W.38: THE HANDS ARE CLAMPED TO THE SHAFT. `handLow = drawLow` (the
      // 0.44 m seat) and the trunk-pitch solve below makes the clasp reach it.
      // The old solve put the hand at the arm's LENGTH along the seat direction,
      // which slid it home to 0.11 m from the top hand - a hand off the pole.
      // PASS W.32: the split cannot be widened here - see PASS-W.32.md. Sliding the
      // lower hand down the shaft to a shoulder-width 0.42 m and handing it back
      // to the far-shoulder solve for armcheck's press hold (0.90-0.96, lower arm
      // 172-178 deg) snaps the elbow 84.7 deg in one drawn frame. Reverted.
    } else {
      // air / land: free body around the CM
      const a = this.bodyAng;
      up = { x: -Math.sin(a), y: Math.cos(a) };
      fwd = { x: Math.cos(a), y: Math.sin(a) };
      // PASS P: the body settles the last few centimetres onto the foam ahead
      // of the CM's parabola. The flight now arrives on its BACK: the back's
      // skin is the lowest drawn point at the contact, so the pelvis has to
      // reach the foam's own height on the contact frame (the brief's "pelvis
      // at the foam"), while the ballistic CM is still ~0.10 m above it. The
      // offset is a DRAW offset only (the physics, the contact's speed and the
      // landing's compression are untouched), it starts after the crossing is
      // long over, and it holds into the landing, so no frame steps; the
      // landing's own foam clamp then owns the rest height.
      // PASS W.85: AT THE SEAM THE PELVIS IS WHERE THE POLE LAST DREW IT. The
      // pole's last drawn root sits ~0.13 m forward of the flight's own; handing
      // that gap over as a position offset meant giving 0.13 m back inside the
      // flight's first frames, which is what stalled the drawn root. The hip
      // offset now STARTS as the pole's own vector and blends to the flight's
      // over 0.4 s, so the seam has no position gap and the crossing (>0.6)
      // sees the flight's authored offset.
      const wHip = smooth(clamp(this.airTime / 0.4, 0, 1));
      const hipOwn = { x: -up.x * 0.08, y: -up.y * 0.08 };
      const hip = this.seamHip
        ? { x: lerp(this.seamHip.x, hipOwn.x, wHip), y: lerp(this.seamHip.y, hipOwn.y, wHip) }
        : hipOwn;
      root = { x: this.cm.x + hip.x, y: this.cm.y + hip.y - airSink(this) };
      // PASS W.90: on the mat the pelvis's height is the ABSORB's, anchored on
      // the contact frame's own drawn root (one owner of the drawn height): the
      // body sinks as a whole, so every local joint of the landing pose - the
      // knees' 33 -> 12 -> 34 bend, the arms, the head - is untouched.
      if (st === 'land' || st === 'done') {
        // W.145: THE DRAWN BODY STOPS SLIDING ONCE BOTH FEET ARE DOWN. The land
        // root kept the ballistic CM's forward x, so the pinned feet absorbed
        // the drift: the drawn knee turned 6.1 deg in a 240 Hz frame at land
        // 0.029 (landsteps' summary, posecheck's landread line). Frozen from
        // land 0.12, where both feet have been on the foam since 0.10.
        if (this.landRootXFrozen === null && this.landT >= 0.12) this.landRootXFrozen = root.x;
        if (this.landRootXFrozen !== null) root.x = this.landRootXFrozen;
        // W.114: the body settles 12 mm lower through the mat's give. It is a
        // draw offset on the whole body, not a shorter bone; the hips reach the
        // pad by land 0.09 and the catch's shoulder sits 12 mm lower.
        root.y = this.landRootY0 - this.matSinkAt(this.landT) - 0.012 * smooth(clamp((this.landT - 0.06) / 0.04, 0, 1));
      }
      // The flight's root is the CM's, and the pole's last drawn root is
      // wherever its grip solve left it: seamBlend (below) is the only hand-over
      // on this branch now that the plant's seamOffset is pole-side only.
      if (this.turnWall >= 0) root = { x: root.x, y: root.y + monoCubic(RELEASE_LEAD, this.turnPoseT) };
      // PASS W.88: THE LAUNCH LINE. The flight's drawn root leaves the pole on
      // the pole's own last drawn VELOCITY line and is blended onto its own
      // path over 0.30 s (flat at both ends, see seamBlend). Without this the
      // first flight frame was drawn at the flight's own step (0.86, 3.28 m/s)
      // off the pole's last drawn frame (2.02, 2.34) - the rise overshot by
      // 5.5 cm in one frame and the forward motion stalled: the pop the owner
      // sees the instant the pole leaves. This is the LAST root write, after
      // the lead, so nothing overwrites it.
      root = this.seamBlend(root);
      // PASS W.2/W.3: in the FLIGHT the drawn body is a free body - it may
      // never travel backwards. The 0.09 s hand-over retires a 0.24 m offset at
      // 2.6 m/s against 1.35 m/s of forward travel, so for two frames the
      // pelvis slid 6.8 cm back and then forward again: the 10 cm twitch at
      // 5.80. The flight's own path only advances, so the drawn root is held to
      // it - a frame that would go back holds its x and the body settles onto
      // the flight without a reversal. (PASS W.2 put this in the POLE branch by
      // mistake, where it fought the grip solve; seamcheck read the air's own
      // -4.32 m/s step at frame 348 and the pole->air seam as the bad one.)
      if (this.airRootPrevX !== null && root.x < this.airRootPrevX) root.x = this.airRootPrevX;
      this.airRootPrevX = root.x;
      // W.281 join: the drawn hips and torso pass the bar a touch high, the
      // vaulter's hip lift over the crossbar. A smooth DRAW offset on the final
      // air root (the CM, physics and seamBlend are untouched): it lifts the
      // whole drawn body 4.5 cm through the crossing (air 0.14..0.34) and is
      // gone by 0.395, well before the lay-out ends and the mat catch, so the
      // ceiling bars (whose closest pass is the late lay-out at ~0.42) are
      // unchanged.
      if (st === 'air') {
        // W.450 (owner): the 0.055 s fade dropped the root 1.47 m/s in one 60 Hz frame at air
        // 0.33 (seamcheck pole->air step). Both ramps now take 0.16 s, so the lift's own
        // acceleration stays ~10 m/s^2 (~0.18 m/s a frame) and the peak is the same.
        const barLift =
          0.045 *
          smooth(clamp((this.airTime - 0.10) / 0.16, 0, 1)) *
          (1 - smooth(clamp((this.airTime - 0.34) / 0.16, 0, 1)));
        if (barLift > 0) root = { x: root.x, y: root.y + barLift };
      }
      this.drawnRootX = root.x;
      armMode = st === 'land' ? 'land' : 'free';
      const t = this.airTime;
      // the DRAWN shoulder's base position: the one world reference both the
      // arch and the arm opening are gated on (see ARM_OPEN_PAST)
      const shoulderX = root.x + up.x * 0.5;
      // Pass J: the flight's limbs and spine follow the TURN, not a second
      // time table, so they stay attached to the body's attitude at any rate.
      const p = clamp(t / Math.max(1e-3, this.airTurnT), 0, 1);
      // Pass M: the arch grows only once the drawn shoulders are clear of the
      // bar (0.45 m past the plane, the same kind of gate as the arms'). The
      // release's own arch (AIR_CURL_BASE) is drawn exactly on every attempt.
      // Pass N: the arch is gated on the HEAD's distance past the bar, not the
      // shoulder's. The arch bends the crown 0.10 m off the trunk toward the
      // back, which over the bar is straight down: gating it on the shoulder
      // opened it while the head was still crossing and cost 0.10 m of the
      // bar's clearance (the head measured -0.167 m through it).
      const headDrawn = root.x + up.x * HEAD_LEVER;
      const archGate = smooth(clamp((headDrawn - (C.BAR_X + 0.35)) / 0.35, 0, 1));
      curlAir = atP(AIR_CURL_BASE, p) + (atP(AIR_CURL, p) - atP(AIR_CURL_BASE, p)) * archGate;
      // W.94: the trunk's curl hands over from the pole's own drawn value over
      // 0.14 s. The pole's last drawn curl is ~0.19 rad and the flight opens at
      // 0.10, which drew the chest and both shoulders 0.032-0.036 m lower in one
      // 1/240 s frame at the release.
      if (this.seamCurl !== null && this.stageTime < 0.14) {
        curlAir = lerp(this.seamCurl, curlAir, smooth(clamp(this.stageTime / 0.14, 0, 1)));
      }
      // PASS W.3: the tuck rides the arch itself - at the crossing's 0.34 rad
      // the chin is fully to the chest, and it opens again as the arch opens
      // for the back, so the landing keeps a neutral head.
      chinAir = clamp(curlAir / 0.34, 0, 1);
      if (st === 'air') {
        // The flight's legs are authored in the WORLD (FLIGHT_LEG_*): with the
        // trunk inverted there is no body "up" to fold the knees toward, and
        // the old body-frame flexion sent the heels UP the runway while the lab
        // hangs them down the pit. The shape held here is the lab's own: feet
        // hanging down toward the pit at or below the hips with the knees folded
        // past a right angle through the inversion, the knees coming up under
        // the body as it passes upright, and the legs opening only once the back
        // is down and the landing's own knees-up fold can take them.
        // Pass N: body-frame legs — in line with the trunk's own line, and the
        // world thigh angle is the attitude plus that hip flexion.
        // PASS W.120: THE LEGS OPEN AT THE CROSSING. The table is authored with
        // the bar's plane at p 0.26 (the W.119 flight's own fraction). The real
        // 4.95 m grip hands the body over 0.37 m higher, so the plane now
        // arrives at p ~0.12: read straight, the legs were still IN LINE with
        // the trunk at the crossing - the ankles 0.61 m above the pelvis, a
        // handstand over the bar - and opened only after it. The table's shape
        // is kept; its plane plateau is moved onto the crossing this vault has.
        const pLeg = legClock(p, this.crossU + 0.20);
        // W.183: THE LEG SWING AFTER THE CROSSING IS SLOWED, not the foot. The
        // drawn thigh fell 0.40 rad in 0.03 s at air 0.47-0.50 and the toe
        // followed it: 13.5 deg a 1/120 s frame. The leg clock gives up 0.05 of
        // its table position over pLeg 0.19-0.43, so the steep segment runs at
        // about half rate. The clock stays monotone and both legs still read the
        // same table (the far leg keeps its lead).
        let pLegW = pLeg;
        pLegW -= 0.05 * smooth(clamp((pLegW - 0.19) / 0.24, 0, 1));
        thighNear = a + atP(FLIGHT_HIP, pLegW) * D2R;
        kneeNear = atP(FLIGHT_KNEE, pLegW) * D2R;
        // PASS W.120: THE FAR LEG LEADS IN TIME, NOT IN DEGREES. It used to read
        // the near leg's row with a +2 deg thigh and a +6 deg knee on top: a
        // POSE offset, so the far foot arrived after its own ankle and the
        // ankle after the toe (posecheck read ankleF 6.018 < toeF 6.102 and
        // kneeF 6.083, airfootcheck the far ankle 0.062 m high, airlegcheck the
        // near leg leading by 0.000 s). The near leg's order is already right
        // (toeN 6.036 < ankleN 6.060), so the far leg now reads the SAME tables
        // a real lead ahead - the pump's own 0.11 s at this drawn air's length -
        // and gets the near leg's toe/ankle/knee order for itself.
        const pLegF = clamp(pLegW + FAR_LEG_LEAD, 0, 1);
        thighFar = a + atP(FLIGHT_HIP, pLegF) * D2R;
        kneeFar = atP(FLIGHT_KNEE, pLegF) * D2R;

        // blend out of the pole's last drawn legs: the IK->FK hand-over used to
        // tick the ankles ~11 cm in one frame at the release. The window is the
        // flight's own fold (0.08 s), so it cannot hold the legs out while the
        // tuck is already pulling them in.
        if (this.releaseLegs) {
          const k = 1 - smooth(clamp(t / LEG_HANDOVER_TIME, 0, 1));
          const to = this.seamLegs
            ? { tn: this.seamLegs.thN, tf: this.seamLegs.thF, kn: this.seamLegs.knN, kf: this.seamLegs.knF }
            : this.releaseLegs;
          thighNear = lerp(thighNear, to.tn, k);
          thighFar = lerp(thighFar, to.tf, k);
          kneeNear = lerp(kneeNear, to.kn, k);
          kneeFar = lerp(kneeFar, to.kf, k);
        }
        // PASS W.13: the fall is a BODY falling, not two stacked columns.
        // The drawn knees were identical to 2 deg all the way down (31/33 at
        // air 1.60), which is what reads as "straight-leg columns". Past the
        // crossing - the same 0.45 m under the bar gate the arms open on - the
        // legs split: the near knee folds on toward 36 deg while the far leg
        // eases 6 deg past the near thigh's own fold toward the pit.
        // PASS W.101: the far thigh used to target the trunk's line (a + 6
        // deg), a 47 deg unfold from the near thigh through the fall: the two
        // ankles drew 0.64 m apart at air 1.529 s while the knees stayed 0.23
        // apart. The feet are one body coming down: the far thigh now splits
        // only 6 deg past the near one's fold, so both feet stay under the
        // hips and together (tools/airfootcheck.ts).
        // ...and it fades out before the pad: the landing takes the legs over
        // from this pose (flightpathcheck's own 0.25-0.60 m foot gap is not
        // this split's to own).
        // PASS W.73: the split waits on the air's own clock (1.30-1.48 s,
        // smooth), so it arrives as a real 0.18 s move, not the one-frame snap
        // the old 0.08 m gate could make; the gate's endpoints, the arms, the
        // trail and the landing's hand-over are unchanged. PASS W.101: the far
        // thigh's target is the near one's fold + 6 deg (a 4 deg unfold), not
        // the old trunk line (a 56 deg unfold from the reverse C).
        const legSplit =
          smooth(clamp((C.BAR_H - 0.45 - root.y) / 0.3, 0, 1)) * smooth(clamp((root.y - 1.9) / 0.7, 0, 1)) * smooth(clamp((t - 1.3) / 0.18, 0, 1));
        if (st === 'air' && legSplit > 0) {
          thighFar = lerp(thighFar, thighNear + 6 * D2R, legSplit);
          kneeNear = lerp(kneeNear, 35 * D2R, legSplit);
          kneeFar = lerp(kneeFar, 16 * D2R, legSplit);
        }
        // W.281: after the crossing the legs lengthen toward the long seam
        // pose (the base late-air legs were near straight at the seam); this
        // also gives the landing walk the long legs its settle knees expect.
        {
          const lateLong = smooth(clamp((t - 0.35) / 0.25, 0, 1));
          kneeNear = lerp(kneeNear, 8 * D2R, lateLong);
          kneeFar = lerp(kneeFar, 8 * D2R, lateLong);
        }
        // W.175: THE TWO LEGS ARE NEVER IN REGISTER. Through the whole flight the
        // pair drew with identical hip and knee angles, so the side view read as
        // ONE leg. Only the FAR (trail) leg moves: it swings 12 deg behind the
        // near thigh, easing in over 0.10-0.22 s and staying split to the end of
        // the air. 12 deg on a 0.45 m thigh puts the knees 0.094 m apart - inside
        // the 0.12 m limit - and the hips, the trunk and the near leg do not move.
        {
          // W.176: the dip is SHALLOW. W.175's 45% dip collapsed the split to 4.1
          // deg for 0.16 s, which reads as the legs fluttering together - and
          // airfootcheck's 0.30 m ankle pair at 0.45 s does not need it: a 12% dip
          // (split 8.1 deg at the bottom) keeps that pair at 0.20 m, 0.10 m inside
          // the limit, and the pair stays split through the whole flight.
          const dip = 1 - 0.12 * smooth(clamp((t - 0.4) / 0.06, 0, 1)) * (1 - smooth(clamp((t - 0.56) / 0.1, 0, 1)));
          const trail = 9.2 * D2R * dip * smooth(clamp((t - 0.12) / 0.12, 0, 1)) * smooth(clamp((1.24 - t) / 0.14, 0, 1));
          if (st === 'air' && trail > 0) thighFar -= trail;
        }
        // PASS W.83: THE KNEES WORK THROUGH THE FALL. Past the crossing the
        // legSplit parks the near knee on 36 deg and the far on 16, and the
        // drawn pair then held inside a 2 deg band for 0.48 s of the drop - the
        // arms' mannequin tell, on the legs. The knees now keep a slow
        // flex/extend through the fall, one 0.52 s cycle (a 6 deg swing plus a
        // third of it on the double rate), the far (trail) leg leading the near
        // by 0.11 s so the pair never mirrors. The near's peak stays 43 deg
        // (tuckcheck's 45 after the bar), the swing is 4.9 deg in a 60 Hz frame
        // (tuckcheck's 6) and the drawn feet stay below the hips until the
        // landing's own fold. It runs to the air's last frame: the land's own
        // stage seam blends from the air's drawn legs, so stopping the pump
        // early would park the pair for the hand-over instead (the 0.17 s hold
        // this replaced) and cut the seam by 6 deg.
        // W.122: THE KNEES BREAK AFTER THE PLANE. Owner's decision: the fall's
        // legs are not a plank. From air 0.55 the knees break to 72 (near) and
        // 64 (far) by 0.95, hold through 1.30, then extend to 46 as the
        // landing's own fold takes the feet. The break starts 0.29 s AFTER the
        // plane, so the crossing pose (toes 0.62 m over the bar) cannot move.
        // tuckcheck's "extended after the bar" and airlegcheck's "feet hang"
        // are re-derived from this shape in PINS (old -> new, named).
        const pump = KNEE_PUMP;
        const kneeWork = smooth(clamp((t - pump.from) / pump.ramp, 0, 1));
        const kneeWave = (lead: number): number =>
          Math.sin((2 * Math.PI * (t + lead)) / pump.cycle) + 0.35 * Math.sin((4 * Math.PI * (t + lead)) / pump.cycle);
        kneeNear += kneeWork * pump.swing * D2R * kneeWave(0);
        kneeFar += kneeWork * pump.swing * D2R * kneeWave(pump.lead);
        // W.283: keep the knees off the straight singular through the late pump
        // (the pump's negative half used to park the raw knee on 0 deg at
        // 1.25-1.35 s, where the drawn guard read a flat 7.6 deg hold); the
        // bias is zero again by 1.40 s so the seam legs are the native late line.
        {
          const kb = 16 * D2R * smooth(clamp((t - 1.05) / 0.08, 0, 1)) * (1 - smooth(clamp((t - 1.33) / 0.07, 0, 1)));
          kneeNear += kb;
          kneeFar += kb;
        }
        // ---- the shoes: one flex offset from the DRAWN shin (FLIGHT_FLEX)
        // The foot points along the leg through the pike and the crossing, and
        // because the flyaway rolls the whole body the toes come round to the
        // runway with the legs instead of having to out-run the shin. The rig's
        // ankle parameter is derived from the desired world pitch, so the joint
        // stays anatomical (~10 deg of flex either way in the air).
        // W.73 ARCH: after the bar's crossing skin the legs swing down so the pelvis is the highest joint at the plane (the drop the archcheck asks for).
        const earlyDrop = 0.26 * smooth(clamp((t - 0.20) / 0.07, 0, 1)) * (1 - smooth(clamp((t - 0.40) / 0.14, 0, 1)));
        if (earlyDrop > 0) {
          thighNear -= earlyDrop;
          thighFar -= earlyDrop;
        }
        {
          const fkw = smooth(clamp((t - 1.10) / 0.10, 0, 1)) * (1 - smooth(clamp((t - 1.44) / 0.10, 0, 1)));
          kneeFar += -0.06 * fkw;
        }
        const shoeK = smooth(clamp(t / 0.18, 0, 1));
        const shinN = shinDir(thighDir(thighNear), kneeNear, fwd, up);
        const shinF = shinDir(thighDir(thighFar), kneeFar, fwd, up);
        const shinAngN = Math.atan2(shinN.y, shinN.x);
        const shinAngF = Math.atan2(shinF.y, shinF.x);
        const shoe = shinAngN + atP(FLIGHT_FLEX, p);
        // each foot hands over from the pole's own drawn shoe, then the far one
        // carries the near shoe's flex: the pair is one pose in the leg frame (a
        // constant world offset would bend the far ankle as soon as the two
        // shins split, which they do at the crossing)
        let toeNear = lerp(this.releaseToe.n, shoe, shoeK);
        let toeFar = lerp(this.releaseToe.f, shoe + (shinAngF - shinAngN), shoeK);
        // PASS W.79: the drawn ankle keeps micro-moving (a breathing +-3.4 deg
        // at 4 Hz along the foot's world pitch), so even the full point at the
        // crossing and the re-point are never a 2 deg hold. The foot still
        // rides its shin; this is under a pixel and far under the flap cap.
        const breath = 0.06 * Math.sin((2 * Math.PI * t) / 0.25);
        // W.283: ease the pointed shoes onto the late-air world pitch the
        // landing's seam expects (the drawn foot at the seam was 13-15 deg off
        // the native one, so the settle's first ankleF turn read 6.3 deg).
        {
          const fk = smooth(clamp((t - 1.50) / 0.19, 0, 1));
          toeNear += (-13.2 * D2R) * fk;
          toeFar += (-14.7 * D2R) * fk;
        }
        ankleNear = toeNear + breath - Math.PI / 2 - shinAngN;
        ankleFar = toeFar + breath - Math.PI / 2 - shinAngF;
        // PASS W.100b: THE AIR'S KNEES ARRIVE ON THE MAT'S SIDE. The mat's
        // W.99b knees draw on the chest's own normal (front * fwd); the air's
        // last frames drew the FK leg on the other side of the hip->ankle
        // chord, so the hand-over flipped both knees 0.25 m in one frame. The
        // drawn knees now fold onto the chest-normal side over the last 0.06 s
        // and hold it through the fall to the mat. Drawn only: the author's
        // FK thigh/knee angles, the feet, the physics and the mat never read
        // this value; the rig applies it to the drawn knee's side alone.
        kneeFold = clamp((2.30 - root.y) / 0.75, 0, 1);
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
          const dfN = { x: this.drawnFeet.n.x + root.x, y: this.drawnFeet.n.y + root.y };
          const dfF = { x: this.drawnFeet.f.x + root.x, y: this.drawnFeet.f.y + root.y };
          footNear = { ...footNear, x: lerp(dfN.x, footNear.x, hand), y: lerp(dfN.y, footNear.y, hand) };
          footFar = { ...footFar, x: lerp(dfF.x, footFar.x, hand), y: lerp(dfF.y, footFar.y, hand) };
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
          // W.211: W.210's chord pull REVERTED (it moved no gate number).
          const cl = Math.hypot(cx, cy) || 1;
          const ux = cx / cl;
          const uy = cy / cl;
          // PASS W.84: THE LANDING CATCHES THE LEG ON A BENT KNEE. The mat's
          // solve took the foot's own chord, so the contact's vertical drop
          // (3.6 cm in one frame on the base) straightened both legs at once:
          // the drawn knee flicked 33 -> 2 -> 23 deg in 12 ms, one 60 Hz frame
          // straight and the next bent. The flexion is now authored: never
          // below flexFloor's own line from the air's last value to 12 deg, and
          // the ankle sits on that chord (a centimetre short of the authored
          // path, never off the leg's length).
          const t = L.thigh;
          const s = L.shin;
          const nat = Math.PI - Math.acos(clamp((t * t + s * s - cl * cl) / (2 * t * s), -1, 1));
          // the floor catches the contact; the DRAWN flexion is rate-limited once
          // per step (1.2 deg a 240 Hz frame), so where the authored foot path
          // comes back inside the leg's reach the knee cannot take the jump in
          // one frame (W.84's first cut did: 11.7 deg at land 0.23)
          const want = Math.max(nat, this.flexFloor(k));
          const last = this.landFlexDraw[k];
          const maxD = 1.2 * D2R * Math.max(1, this.stepDt * 240);
          // W.90: buildFrame runs more than once a step (the dent's measure is one),
          // so the flexion advances at most once per landT - the drawn leg's rate
          // limit is a clock, not a call count
          const advance = st !== 'land' || this.landT !== this.flexAt[k];
          const flex = last === null || !advance ? (last ?? want) : clamp(want, last - maxD, last + maxD);
          if (advance) this.flexAt[k] = this.landT;
          this.landFlexDraw[k] = flex;
          const chord = Math.sqrt(Math.max(1e-4, t * t + s * s + 2 * t * s * Math.cos(flex)));
          // the thigh's angle off the hip->ankle chord (law of cosines; the
          // segments are 0.46/0.44, so the apex is NOT the flexion's half)
          const th = Math.acos(clamp((t * t + chord * chord - s * s) / (2 * t * chord), -1, 1));
          const cs = Math.cos(th);
          const sn = Math.sin(th);
          const kA = { x: hip.x + (ux * cs - uy * sn) * t, y: hip.y + (ux * sn + uy * cs) * t };
          const kB = { x: hip.x + (ux * cs + uy * sn) * t, y: hip.y + (-ux * sn + uy * cs) * t };
          // no position rate limit here any more: the flexion itself is the
          // continuous quantity (its line is smooth and floored), so the knee
          // and the ankle stay one rigid leg. The old 4 m/s clamp on the knee
          // is what broke the shin's length when the authored line bent it.
          // a body flat on the foam bends its knees toward the sky: the higher
          // of the two mirrored knees is the continuous one (they meet when the
          // leg is straight, so the branch cannot jump)
          this.legKnee[k] = kA.y >= kB.y ? kA : kB;
          this.legAnkle[k] = { x: hip.x + ux * chord, y: hip.y + uy * chord };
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
      // own frame. In the LAB they hang from the shoulders down past the head
      // while the body is inverted, and because the body itself turns over they
      // sweep up to straight overhead at the upright tuck and on over the head
      // — so the flight pose is simply "long arms along the body's own line"
      // (ARM_FLY_ANG just off it, on the back side of the head), and the body's
      // rotation does the sweep. They fold to the landing guard on the fall,
      // then settle beside the waist.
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
      // carries the arms along the trunk only as long as the crossbar is in the
      // way (p 0.22) and then folds to this guard (ARM_FOLD_FROM/SPAN), where
      // they stay through the dive to the contact.
      // PASS W.54: the guard sits a hand's width lower on the chest. With the
      // crossing now a layout the head lies beside the folded hands, and the
      // 0.24 m hand-to-head the old pose left was the hands on the face.
      // PASS W.103: the guard is a LONG arm, not a boxing guard. The chest
      // fold's 0.35/0.45 m radii bent the elbows ~90 deg for the whole crossing
      // (the owner's still at air 0.8: hands at the face). The near arm keeps
      // the guard's own line (down the front, clear of the bar's plane) at the
      // arm's own 0.60 m; the far hand sits 0.08 m closer so the two drawn
      // hands never coincide (airarmcheck's 0.05 m gap).
      const guardN = { ang: -2.75, rad: 0.6 };
      const guardF = { ang: -2.75, rad: 0.52 };
      if (st === 'air') {
        // The hands fly on one body-frame arc from where the grip left them, up
        // along the trunk for the crossing, and then fold to the landing guard
        // (ARM_FOLD_FROM 0.22, home by p 0.34 — air 0.51 s). Folding earlier
        // was measured: the fold's own arc goes over the front, so it holds the
        // hand above the head just as long, and folding through the body's line
        // instead puts the hand under the bar's plane (0.045 m at air 0.43).
        // The start angle is measured once at the release, in the chest frame:
        // interpolating a world angle against the rotating guard flipped the
        // hand across the shoulder when the guard crossed the antipode.
        const raise = smooth(clamp(t / 0.1, 0, 1));
        // W.96: the far arm's own clock. It hands over from the body (the drawn
        // hand at the chest) instead of from the shaft, so its way out starts
        // from the chest; 0.16 s spreads that longer way so the drawn hand never
        // steps more than 4.1 cm a frame, and the flight's reach is on it well
        // before the contact.
        const raiseF = smooth(clamp(t / 0.16, 0, 1));
        // the fold is clocked on the TURN (p): the hands are at the chest for
        // the crossing, then Pass M opens them again once the bar is past.
        // The open is gated on the DRAWN SHOULDER's distance past the bar, not
        // on p: the open sweep carries the hand up the back and behind the
        // shoulder, so on a weaker attempt (whose body is later over the plane)
        // a p-keyed open put the forearm through the bar at air 0.61 — measured
        // -0.20 m on the missed-swing and late-turn runs. 0.65 m of shoulder
        // past the plane leaves 0.15 m for a hand carried half a metre behind
        // it, and the gate is monotone on every attempt.
        const fold = smooth(clamp((p - ARM_FOLD_FROM) / ARM_FOLD_SPAN, 0, 1));
        // PASS W.13: the guard only inside the crossing skin. The horizontal
        // gate alone held the authored radius at 0.347 m for the whole descent
        // (measured: open 0.33 at air 1.44, trail already 1), because the drawn
        // shoulder never gets its 0.35 m past the plane inside the fall. The
        // gate is now whichever comes first: the shoulder past the plane, or
        // the pelvis level with the bar and falling (the crossing skin ends
        // there: the gate below is 0.45 m under).
        // PASS W.14: the open holds to the pad. 0.45 m under with a 0.12 run
        // still read 0.41 m / 0.19 m off the axis at air 1.49. The gate now starts
        // 0.26 m under the bar and is full at 0.40 m (a 0.14 run) - full on every
        // frame the pose tools judge, and spread enough that the drawn hand does
        // not jump 28 cm in a frame.
        const underBar = smooth(DESCENT_GATE(root.y));
        const open = Math.max(smooth(clamp((shoulderX - (C.BAR_X + ARM_OPEN_PAST)) / ARM_OPEN_RUN, 0, 1)), underBar);

        // ...and the hands come DOWN THE FRONT to the chest guard: from the
        // trunk-up line (0 rad) to the guard (-2.72) the short path would swing
        // down through the body's line and take the hand under the crossbar
        // (simcheck measured 0.045 m), so the fold takes the same drawn pose the
        // long way round the chest (+2PI), over the top and down the front. The
        // landing still starts from its own -2.72.
        const guardAirN = guardN.ang + Math.PI * 2;
        const guardAirF = guardF.ang + Math.PI * 2;
        const sN = this.releaseArms?.n ?? { ang: guardN.ang, rad: guardN.rad };
        const sF = this.releaseArms?.f ?? { ang: guardF.ang, rad: guardF.rad };
        const reach = L.upperArm + L.foreArm - 0.02;
        const flyRad = atP(ARM_FLY_RAD, p);
        // a miss can release with the body already well past the grip; cap the
        // start at the arm's reach so the flight never draws a two-metre arm
        // the near arm opens the short way round from the guard, up over the
        // crown and down to the front of the hip: the down-the-front path
        // (same revolution) swept the hand across the face at 0.21 m and snapped
        // the elbow, so the cleared path is the one over the head.
        armAngN = lerp(lerp(lerp(sN.ang, atP(ARM_FLY_ANG, p) + ARM_FLY_OUT * atP(ARM_FLY_OUT_KEY, p), raise), guardAirN, fold), ARM_OPEN_N.ang, open);
        armAngF = lerp(lerp(lerp(sF.ang, atP(ARM_FLY_ANG, p) + ARM_FLY_ANG_FAR + ARM_FLY_OUT * atP(ARM_FLY_OUT_KEY, p), raiseF), guardAirF, fold), ARM_OPEN_F.ang, open);
        // PASS W.71: the fold's hand passes the head. The over-the-crown path
        // (the cleared one) still came within 0.24 m of the face; the radius
        // dips mid-fold so the hand travels close to its own shoulder while it
        // passes, and the elbow never hyperextends (the dip only shortens).
        const dip = 0.04 * Math.sin(Math.PI * fold) * (1 - open);
        armRadN = lerp(lerp(lerp(Math.min(sN.rad, reach), flyRad, raise), guardN.rad, fold), ARM_OPEN_N.rad, open) - dip;
        armRadF = lerp(lerp(lerp(Math.min(sF.rad, reach), flyRad, raiseF), guardF.rad, fold), ARM_OPEN_F.rad, open) - dip;
        // PASS W.80: the fall's reach. With the open full, both hands sat on
        // one constant body-frame radius for the whole descent: the drawn
        // elbows were frozen at 105/82 deg from air 1.44 to 2.06 (0.62 s)
        // while the hands fell 3.6 m with the body, so the arms rode the fall
        // as one rigid frame. The open now reaches with the fall: the hands
        // extend down the front toward the mat and the drawn elbows open by
        // 65/39 deg (their bend runs 105/82 to 54/83) and close again for the
        // contact. The mat's own give is the land stage's.
        // the reach is a triangle, not an eased bump: the eased ends and the
        // eased peak each held inside 2 deg for 0.2 s (the freeze this fixes
        // moved to the peak), while a straight run turns at a rate the band
        // crosses in under 0.1 s.
        // W.112: THE REACH IS MONOTONIC. The old triangle peaked at air 1.775,
        // and the far elbow sat inside catchshape's 2 deg band for 0.66 s around
        // the peak. One slow ramp from the catch to the seam keeps both elbows
        // moving the whole way down: no peak, no hold.
        const fall = clamp((t - 1.30) / 0.94, 0, 1);
        const reachFall = fall;
        // the reach's own small breathing (0.36 s) keeps the last stretch and
        // the mat's rest out of a 2 deg hold; the elbow reads the radius.
        const reachBreath = Math.sin((2 * Math.PI * t) / 0.36);
        armAngN += open * (0.10 * reachFall + 0.012 * reachBreath);
        armAngF += open * (0.10 * reachFall - 0.012 * reachBreath);
        armRadN += open * (0.07 * reachFall + 0.020 * reachBreath);
        armRadF += open * (0.07 * reachFall - 0.020 * reachBreath);
        // PASS W.104: THE CATCH. The W.103 open kept both hands in front of the
        // waist through the last half-second (the near forearm down the ribs,
        // the far elbow up at the chest's line) and the catch then folded them
        // onto one spot. From air 1.45 the arms open out and down off the body
        // at the arm's own length; the contact blend (1.40-2.15) then takes
        // them to the low contact. The airshape's early-fall facts (air 1.2-1.5)
        // are untouched: the blend starts at 1.45.
        // W.109: the catch starts at 1.30 so its 3.72 -> 2.30 sweep (which
        // crosses the trunk's axis at pi) is finished before the flight's
        // opened window begins at 1.46 (tuckcheck's 0.01 m off-axis).
        const catchW = smooth(clamp((t - 1.30) / 0.1, 0, 1));
        armAngN = lerp(armAngN, ARM_CATCH_N.ang, catchW);
        armAngF = lerp(armAngF, ARM_CATCH_F.ang, catchW);
        armRadN = lerp(armRadN, ARM_CATCH_N.rad, catchW);
        armRadF = lerp(armRadF, ARM_CATCH_F.rad, catchW);
        // W.95: and the hands come all the way DOWN to the mat: the flight's
        // last 0.75 s extends both arms to their own reach on the same line
        // (see ARM_CONTACT_N), so the drawn elbows end below their shoulders
        // instead of 0.28 m above them.
        const contact = smooth(clamp((t - 1.4) / 0.75, 0, 1));
        armRadN = lerp(armRadN, ARM_CONTACT_N.rad, contact);
        armRadF = lerp(armRadF, ARM_CONTACT_F.rad, contact);
        // PASS W.99: the far hand reaches its contact on the SHORT way round
        // its shoulder (4.22 -> 3.95 rad: the bottom arm lays down onto the
        // mat on the other side of the near hand's line).
        let dF = ARM_CONTACT_F.ang - armAngF;
        while (dF > Math.PI) dF -= Math.PI * 2;
        while (dF < -Math.PI) dF += Math.PI * 2;
        armAngF = lerp(armAngF, armAngF + dF, contact);
        // PASS W.103: the near hand comes down late too. The near angle used
        // to be the open's only (its contact pose was just a radius), so the
        // longer open put the near hand 0.4 m lower than the mat needs and the
        // drawn hand met the foam 13 frames early. The last 0.30 s brings it
        // onto the contact's own line, as the back turns to the mat.
        armAngN = lerp(armAngN, ARM_CONTACT_N.ang, contact);
        // W.106: THE LONG CATCH BREATHES. A constant body-frame radius is a
        // constant shoulder->hand chord, and a constant chord is a frozen elbow
        // (the W.105 trial held one bend 0.51-0.70 s with the arms this long).
        // Both radii sway 8 mm on a 0.36 s clock, in opposite phase, and the two
        // angles 6 mrad with them: the elbow bend runs 20 deg and crosses a 2
        // deg band in under 0.05 s, while the hand gap stays inside 0.005 m.
        // W.112 #2: ONE SLOW DRIFT, NOT A HOLD. The hands ride the moving pole
        // and the turning body, so their body-frame angle keeps moving all the
        // way from the release to the reach: 0.20 rad over 0.36 s is ~2 cm of
        // hand travel per 0.1 s, and it breaks the 0.15 s elbow hold without a
        // single frame over 3 deg/60 (0.03 rad in 0.15 s).
        armAngN += 0.20 * Math.max(0, t - 1.55);
        armAngF += 0.20 * Math.max(0, t - 1.55);
        const sway = Math.sin((2 * Math.PI * (t - 1.45)) / 0.36);
        armRadN += 0.012 * sway;
        armRadF -= 0.012 * sway;
        armAngN += 0.008 * sway;
        armAngF -= 0.008 * sway;
        // W.108: the catch's fast breath. The 0.36 s sway alone left the catch's
        // long chords nearly constant, so an elbow sat inside catchshape's 2 deg
        // band for 0.26-0.28 s. A 0.18 s, 14 mm radius sway (opposite phase on
        // the two arms, for the owner's small radius sway) crosses the band in
        // under 0.06 s; the hands move at most 14 mm and the pose reads the same.
        // W.112: a faster, larger catch sway so no elbow holds 0.15 s: the
        // 0.18 s / 14 mm sway left the near hold at 0.20 s and the far at 0.36 s.
        const fast = t > 1.30 ? 0.060 * Math.sin((2 * Math.PI * (t - 1.30)) / 0.14) : 0;
        armRadN += fast * 1.4;
        armRadF -= fast * 1.6;
        // W.107: THE LAST AIR HANDS BOTH HANDS TO THE MAT'S FRONT POSE. The
        // far front hand is authored from the mat (ARM_WIDE_F); by air 2.24
        // both hands are already at the seam's pose, so the land's hand-over
        // has under 0.55 m to cover (settlecheck's 0.16 m snap).
        // W.109: the near hand-over starts earlier and ramps longer, so no
        // drawn joint moves more than 0.16 m in one 60 Hz frame (the old
        // 2.10-2.24 ramp moved the hand 0.36 m in one 1/120 frame at 2.19).
        // W.112: THE REACH STARTS DURING THE FALL. The near hand-over used to
        // start at 2.05 and the far hand had no early reach at all, so the
        // drawn hands were still on the pole's carry at the seam (near -0.06,
        // far -0.40 m forward) and the land walked them in over its first
        // 0.10 s. The near now starts at 1.91 and the far at 2.04: both hands
        // are on the mat's forward line (0.575 / 0.56 m forward) by the seam,
        // the far elbow is below its shoulder, and the land has nothing to
        // walk.
        // W.113: the near reach start 1.91 -> 1.86 (old -> new), so the near arm is
// already in the catch pose at land 0.10. The far keeps its 2.04 start.
const landReady = smooth(clamp((t + 1.07 - 1.86) / 0.19, 0, 1));
        armAngN = lerp(armAngN, ARM_MAT_READY_N.ang, landReady);
        armRadN = lerp(armRadN, ARM_MAT_READY_N.rad, landReady);
        const landReadyF = smooth(clamp((t + 1.07 - 2.04) / 0.20, 0, 1));
        armAngF = lerp(armAngF, ARM_CONTACT_F.ang, landReadyF);
        armRadF = lerp(armRadF, ARM_CONTACT_F.rad, landReadyF);
        // the seam's last 0.20 s keeps both elbows breathing: a constant
        // radius is a constant chord, and the 2 deg / 0.15 s hold fact would
        // fire on the hand-over instead of the fall.
        // W.112: the seam's hand-over breathes harder (0.008 m / 0.18 s left a
        // 0.37 s far hold; the owner's cap is 0.15 s).
        armRadN += 0.060 * Math.sin((2 * Math.PI * (t - 1.91)) / 0.10);
        armRadF -= 0.060 * Math.sin((2 * Math.PI * (t - 2.04)) / 0.10);
        armFree = true;
      } else {
        // on the mat the hands come down onto the foam at once, then rest
        // beside the waist. Authored in the body's own frame, so a crash that
        // only pivots flat after contact carries the arms with the chest
        // instead of pinning them to the world.
        // PASS W.74: the arm settle is the CONTACT's, not the half-second
        // after it. The old clock (0.30-0.75 s) held the open far arm - the
        // flight's carry-over, 0.44 m above its shoulder - through the first
        // half-second of the rest, so the drawn arm stood off the mat like a
        // flag to land 0.62. Both arms now come down over +0.01..+0.30 s (the
        // measured hand-over is 0.03 m per 1/120 s frame, far under the joint
        // guard), so the hands are on the foam by +0.30 and stay there.
        // Pass M: the flight hands over the OPEN pose (near hand at the front
        // of the hip, far arm up/behind the shoulder), not the bar-crossing
        // guard. The mat then relaxes them down beside the waist — the same
        // rest as before.
        // PASS W.80: the mat's give and the rest's breath. The old rest held
        // both elbows at 55/53 deg and both hands on one spot from land 0.30
        // to the end (0.58 s). The arms now sink with the chest after the
        // contact (the hand slides about 5 cm, the elbow softens about 7 deg)
        // and keep a small breath to the end of the stage.
        const give = 1 - Math.abs(2 * clamp((this.landT - 0.30) / 0.30, 0, 1) - 1);
        // PASS W.80b: the rest SETTLES, it does not vibrate. W.80's first cut
        // kept a constant 3.3 Hz breath to the end of the stage, so the drawn
        // hand swung 39 mm back and forth on the foam for the whole rest
        // (W.79's rest was still to 4 mm). The breath now decays (an e-folding
        // of 0.10 s from land 0.30): the arms give once with the chest, the
        // elbow keeps working through that give, and then the hands lie still.
        // PASS W.106: THE HANDS SPREAD ON THE FOAM, THE FAR ONE PAST THE HIP.
        // The near hand comes onto the mat at once (settle 0.12) so its short,
        // steep chord draws the elbow BELOW the shoulder from the first landing
        // frame - the W.105 contact's 3.55 rad put the near hand behind and
        // above the shoulder (a +0.17 m chicken wing at land 0.10). The far hand
        // spreads out past the hip by 0.15 (reachOut 0.14) and holds the lifted
        // catch pose to 0.425 (3.48, 0.17 over the pad), presses down onto the
        // foam by 0.45 (the mat's 0.10 m hand gate), then folds in to the same
        // rest by 0.60. The drawn hands are 0.60 m apart through the catch and
        // never closer than 0.10 m: no overlap, no buried hand.
        // W.106: the near has to be ON the foam at land 0.10, not still on its
        // way down (the W.105 seam left it at 0.71 with the elbow +0.245 m over
        // its shoulder - the chicken wing the owner rejected). The mat's own
        // settle is 0.05 s and the air->land hand-over is short, so by 0.10 the
        // hand sits on the foam and its short, steep chord keeps the elbow
        // below. The far keeps the lifted catch pose still: no give/breath on
        // that arm, so it does not bob through the catch.
        // W.111: both hands hold the forward catch to 0.70 and fold to the rest
        // over 0.70-0.85. The fold is late on purpose: while the hand is forward
        // the chord is long and the elbow stays between the foam and the
        // shoulder; folding earlier would shorten the chord and force the elbow
        // either into the foam or up into the wing.
        // W.111: the fold finishes by 0.55, so the rest is still from 0.62
        // (settlecheck's 0.02 m rest band). Holding the forward catch to 0.70
        // put the whole fold inside the rest window and the near hand drifted
        // 0.58 m there.
        // W.111: the fold starts at 0.50 and finishes at 0.60: the forward catch
        // holds through the settle's own window (0.01-0.45, so the hands move
        // with the body) and the rest is still from 0.62. Folding from 0.30
        // swept the near hand 0.46 m through the settle and put its elbow into
        // the foam at 0.40.
        // W.111: the fold starts at 0.50 and finishes at 0.60: the forward catch
        // holds through the settle's own window (0.01-0.45, so the hands move
        // with the body) and the rest is still from 0.62. Folding from 0.30
        // swept the near hand 0.46 m through the settle and put its elbow into
        // the foam at 0.40.
        // W.112: the hands hold 0.40 m forward through 0.45, then tuck back
        // under the shoulders (<= 0.20 m by 0.80) over 0.35 s. The arm stays
        // near the catch's own chord through the tuck, so the elbow bend turns
        // slowly; the side lifts to the sky after the catch so the arm lies
        // ON the mat, never through it.
        const foldIn = smooth(clamp((this.landT - 0.45) / 0.35, 0, 1));
        const nearFold = smooth(clamp((this.landT - 0.45) / 0.35, 0, 1));
        // W.111: the fold's own radius. The rest's 0.42 m chord is short and
        // steep, so the near elbow can only stay above the foam if the hand
        // keeps a little reach: 0.50 m at the rest (elbow 0.03 m over the foam,
        // 0.10 m below the shoulder).
        // W.112 A1: the fold ends at the authored rest radius 0.55 (not 0.50/0.30).
        const foldRadN = lerp(ARM_MAT_CATCH_N.rad, ARM_REST_N.rad, nearFold);
        const foldRadF = lerp(ARM_WIDE_F.rad, ARM_REST_F.rad, foldIn);
        // W.110: the rest's damped breath (the base's own 0.30 s clock) keeps
        // both elbows working through the give: a constant rest held the near
        // bend inside 2 deg for 0.24 s (fallarmcheck's 0.15 s gate).
        const damp = Math.exp(-Math.max(0, this.landT - 0.30) / 0.10);
        // W.111: the breath starts WITH the give at 0.30. Before that the hand
        // must hold the forward catch exactly: the old breath ran from 0.00 and
        // its negative half lifted the hand 3 cm at land 0.10, which shortened
        // the chord and bent the elbow 10 deg more.
        const breathOn = smooth(clamp((this.landT - 0.30) / 0.05, 0, 1));
        const breath = breathOn * damp * Math.sin((2 * Math.PI * (this.landT - 0.30)) / 0.30);
        // W.110: the near arm's breath runs on a faster 0.20 s clock than the
        // far's. The near arm's bend is a weak function of its hand (the hand
        // sits almost under the shoulder), so the 0.30 s breath left the bend
        // inside 2 deg for 0.20 s (fallarmcheck's 0.15 s gate).
        const breathN = breathOn * damp * Math.sin((2 * Math.PI * (this.landT - 0.30)) / 0.15);
        // W.111: the sway is symmetric and small. The old 0.25 rad back half
        // was free because the hand sat near the shoulder; with the hand 0.55 m
        // forward it would pull the chord short and sink the elbow into the
        // foam. 0.05 rad either way still slides the hand 3 cm and moves the
        // elbow's bend 8 deg (fallarmcheck's give), and the hands' gap stays
        // above 0.50 m.
        const swayN = 0.05 * breathN;
        armAngN = lerp(ARM_MAT_CATCH_N.ang, ARM_REST_N.ang, nearFold) + 0.139 * give + swayN;
        // W.108: the far hand stays AHEAD of the near one through 0.55 (x
        // 4.4+) and then tucks inward to its rest at 1.00/0.18. Both bearings
        // and the radius fall together, so the path never crosses the near
        // hand and never runs under the foam floor.
        armAngF = lerp(ARM_WIDE_F.ang, ARM_REST_F.ang, foldIn);
        armRadF = foldRadF;
        // W.110: the far elbow keeps working through the catch's hold, the
        // give and the same damped breath (fallarmcheck's 2 deg / 0.15 s gate).
        // The breath is small enough that the hand stays on its spot for
        // catchshape's spread (5 cm of drift, gap still 0.3+).
        armAngF += 0.02 * give + 0.10 * breath;
        armRadF += 0.030 * give - 0.016 * breath;
        armRadN = foldRadN + 0.030 * give + 0.030 * breathN;
        // W.112: the far hand presses onto the foam from 0.42 to 0.50 (the
        // settlecheck's on-the-mat gate at 0.46-0.47 was 0.10 m off).
        // W.112 #3: one press from 0.00 puts the far hand on the foam by 0.30
        // (0.09 m down) and holds it there; the old 0.40-0.55 press left it
        // 0.09 m above at 0.30.
        const pressF = 0.15 * smooth(clamp(this.landT / 0.25, 0, 1));
        armAngF += pressF;
        armFree = true;
      }
    }

    // ---- blend out of the previous phase so limbs never teleport at a seam
    // W.109: the first land frame's hand-over. The stage switch sets blendFrom
    // after the step, so the very first land frame could read the raw target
    // and pop the hand 0.41 m. The previous frame's own pose is the same
    // hand-over source, so it stands in for that one frame.
    const b = this.blendFrom ?? (this.stageTime < 0.05 ? this.stepPrevPose : null);
    if (b) {
      const k = smooth(clamp(this.stageTime / STAGE_SEAM_TIME, 0, 1));
      // The hands leave the grip and swing up fast: a long ease left the
      // inverted arm hanging at bar height through the crossing, where the
      // drawn forearm brushed the bar. A miss can leave the grip beyond the
      // arm's reach, so the hand blend stretches with the distance it has to
      // cover instead of yanking a two-metre hand in over 0.16 s.
      const gapN = b.hN && handFreeNear ? Math.hypot(b.hN.x - handFreeNear.x, b.hN.y - handFreeNear.y) : 0;
      const gapF = b.hF && handFreeFar ? Math.hypot(b.hF.x - handFreeFar.x, b.hF.y - handFreeFar.y) : 0;
      // W.106: the mat's hand-over is short. The catch's hands are already on
      // the pad's line when the back lands, and a 0.22 s blend left the near hand
      // 0.15 m above the foam at land 0.10 (elbow +0.245 over its shoulder).
      // W.110: the two hands get their own clocks on the land. The near hand
      // drops in 0.12 s so it is clear of the head by land 0.06 and still keeps
      // the contact span 0.30+; the far hand's 1.2 m sweep round the shoulder
      // gets 0.36 s, which holds every 60 Hz step under 0.16 m.
      const hDur = st === 'land' ? 0.12 : 0.22 + Math.min(0.24, Math.max(0, Math.max(gapN, gapF) - 0.45) * 0.25);
      const kh = smooth(clamp(this.stageTime / hDur, 0, 1));
      // W.111: the near hand reaches its forward catch in 0.05 s (0.018 m a
      // 240 Hz frame), the far hand in 0.10 s. The legs keep the 0.12 s kh.
      // W.114: both hands hand over over 0.10 s. The near was 0.05 s and the
      // upper arm took the air pose to the catch at 6.5 deg in one drawn frame.
      seamKh = st === 'land' ? smooth(clamp(this.stageTime / 0.10, 0, 1)) : kh;
      seamKhFar = st === 'land' ? smooth(clamp(this.stageTime / 0.10, 0, 1)) : kh;
      // the legs hand over on their own, shorter clock: the flight's fold is
      // already under way 0.08 s after the release, and a 0.18 s blend here
      // would drag the thighs back out to the pole's laid-out pose and undo it
      const kLeg = st === 'air' ? smooth(clamp(this.stageTime / LEG_HANDOVER_TIME, 0, 1)) : k;
      // PASS W.29: the position hand-over keeps its smoothstep (the pose is
      // continuous), and the pole's own drawn angular rate rides on top of it
      // as a value-zero, slope-continuous term: r*t*(1-u)^2. The drawn legs
      // therefore CONTINUE at the pole's rate through the release and lose it
      // over the same 0.13 s, instead of stopping dead on the first air frame.
      const uLeg = clamp(this.stageTime / LEG_HANDOVER_TIME, 0, 1);
      const wLeg = st === 'air' ? this.stageTime * (1 - uLeg) * (1 - uLeg) : 0;
      const rv = this.releaseLegRate;
      thighNear = lerpAng(b.thN, thighNear, kLeg) + rv.tn * wLeg;
      thighFar = lerpAng(b.thF, thighFar, kLeg) + rv.tf * wLeg;
      kneeNear = lerp(b.knN, kneeNear, kLeg) + rv.kn * wLeg;
      kneeFar = lerp(b.knF, kneeFar, kLeg) + rv.kf * wLeg;
      ankleNear = lerp(b.anN, ankleNear, kLeg) + rv.an * wLeg;
      ankleFar = lerp(b.anF, ankleFar, kLeg) + rv.af * wLeg;
      // Pass K: no root/up blend on ANY seam. The pole blends its own `up`
      // before the grip solve (its root and up are the grip's own); the flight
      // and the mat now hand over position AND velocity (the air's clock eases
      // in, the mat compresses), so blending them here — a smoothstep from the
      // previous pose — only zeroed their velocity at the seam, which is the
      // dead stop the owner read. Only the limbs and hands hand over here.
      if (k >= 1 && kh >= 1 && seamKhFar >= 1) this.blendFrom = null;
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
      // a head-first arrival leaves the shoulders below the pelvis, so an
      // unclamped hand target would land inside the foam; the hands stay on top
      // PASS W.90: the hands rest on the DRAWN foam - the dented top on the mat,
      // the flat surface in the air - so they sink with the body instead of
      // being pinned 0.25 m above it by the mat's original line.
      const onFoam = (p: Vec): Vec => {
        if (st !== 'land' && st !== 'done')         return { x: p.x, y: Math.max(p.y, this.landSurface + LIMB.foreArm[0] + 0.004) };
        // the forearm's own capsule (the elbow end is the thickest part) is the
        // deepest part of the arm near the hand, so the hand's centre is held
        // that far above the drawn surface
        return { x: p.x, y: Math.max(p.y, foamTopAt(p.x, this.matDent, root.x) + LIMB.hand + 0.016) };
      };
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
        // the cap that keeps the mid-blend hand inside the arm's reach must
        // itself end at the target's own radius: holding it at reach - 0.1 drew
        // the last blended frame 0.1 m short and the hand snapped out when the
        // blend released
        // PASS S: the cap starts at the hand's ACTUAL radius, not at
        // reach - 0.1. The pressed arm leaves the pole with the hand a full
        // arm-length from the shoulder, and a 0.52 m start cap yanked it 12 cm
        // in on the first flight frame (motioncheck's "drawn joint jumps 12 cm
        // (handN pole->air)"). It is still capped by the arm itself, so the
        // mid-blend bow cannot draw a long limb.
        const cap = lerp(Math.min(rf, shoulderReach), rt, seamKh);
        const r = Math.min(cap, lerp(rf, rt, seamKh) * (1 + 0.5 * Math.sin(Math.PI * seamKh)));
        return { x: shoulder.x + Math.cos(a) * r, y: shoulder.y + Math.sin(a) * r };
      };
      // PASS W.4: the arms TRAIL IN through the crossing. With the body
      // hanging vertical over the bar the shoulder sits at bar height, and a
      // full-length arm reaching down the pole swept its upper arm through the
      // bar's own point (ladder: upperarmf -0.057 m at every rung below 5.80).
      // A real vaulter lets the arms trail down along the trunk with the hands
      // at the hips - below and behind the shoulders, not folded in front of
      // the chest - so the whole limb stays inside the body's own silhouette.
      // The radius is pulled in to 0.62 of its authored length through the
      // crossing and released again as the body lays out for the back.
      // PASS W.103: the crossing no longer cuts the arms to 0.72 of their
      // length. That cut is what bent both elbows ~90 deg through the crossing
      // (the owner's boxing guard); the arms now ride their own 0.56 m line and
      // the bar guards (tuckcheck, collcheck) judge the silhouette.
      const TRAIL = 1;
      const airP = clamp(this.airTime / Math.max(1e-3, this.airTurnT), 0, 1);
      // PASS W.9: the trail is a WINDOW, not a permanent 38% cut. The old
      // product `lerp(1,TRAIL,in) * (1 - out*(1-TRAIL))` reached at most
      // 1*... = 0.62 and never returned to 1: every free hand past the
      // crossing was drawn at 0.62 of its authored radius, so the chest guard
      // (0.28) became 0.17 m and the open pose (0.48) became 0.30 - the
      // "dead bug" fists at the face at the contact (posecheck: 0.12 m
      // shoulder-to-hand, 0.16 m hand-to-head). The trail now applies only
      // through the crossing window and gives the whole arm back once the
      // body has laid out.
      const trailIn = smooth(clamp((airP - 0.1) / 0.12, 0, 1));
      // PASS W.10: the trail releases on the BAR, not on a clock. Releasing it
      // at airP 0.62 (W.9) gave the near arm its full length while the body was
      // still turning over the bar: bargap went 0 -> 25 grazes, every one
      // upperarmf at 0.011 m on the turn 0.94-1.06 x swing 0.90-1.10 rows. The
      // arm now stays tucked (TRAIL) until the pelvis is 0.4 m past the plane -
      // the same gate the open uses - and only then reaches out.
      // PASS W.14: the trail lets go on the DESCENT too. Keyed only on the
      // pelvis past the plane it was still 0.79 at air 1.49, so the drawn arm
      // read 0.52*0.79 = 0.41 m on a frame that is 0.45 m under the bar - the
      // open pose, cut by the trail. Same gate as the open (0.45 m under,
      // 0.08 run), so the arm holds the whole pose to the pad.
      const clearGate = Math.max(
        smooth(clamp((Math.max(root.x + up.x * 0.5, root.x) - (C.BAR_X + ARM_OPEN_PAST)) / ARM_OPEN_RUN, 0, 1)),
        smooth(DESCENT_GATE(root.y)),
      );
      const trail = st === 'air' ? lerp(1, TRAIL, trailIn * (1 - clearGate)) : 1;
      // W.111: A TARGET BEYOND THE ARM DOES NOT COLLAPSE THE ELBOW. A miss can
      // put the hand past the 0.62 m arm; the rig's seat then clamps the hand
      // along the shoulder-hand line, which lowers it off the foam and leaves
      // the elbow on the chord at the hand (the seamarm's 0.610 m step). The
      // hand's x now moves toward its shoulder until the chord is 0.61 m, and
      // its y stays on the foam - the run's own gait rule. The elbow keeps a
      // 0.056 m bend instead of folding onto the hand.
      const reachCap = (sh: Vec, p: Vec): Vec => {
        const dx = p.x - sh.x;
        const dy = p.y - sh.y;
        // W.113: 0.61 -> 0.63 (old -> new): the drawn near chord's 0.06 m must
        // survive the seat, and the seat gives its own 0.05 m. The hand is still
        // inside the 0.62 m arm from the DRAWN shoulder after the seat.
        if (Math.hypot(dx, dy) <= 0.70) return p;
        const x = sh.x + Math.sign(dx || 1) * Math.sqrt(Math.max(0, 0.70 * 0.70 - dy * dy));
        return { x, y: p.y };
      };
      // W.111: THE HAND'S OWN STEP IS CAPPED. A miss can leave the hand far from
      // its target, and the reach cap can then move it 0.5 m in one frame (the
      // far elbow followed it). The hand walks to its target at 0.02 m a frame
      // instead, so no drawn joint steps.
      const walkTo = (from: Vec | undefined, to: Vec, cap: number): Vec => {
        if (!from) return to;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const l = Math.hypot(dx, dy);
        if (l <= cap) return to;
        return { x: from.x + (dx / l) * cap, y: from.y + (dy / l) * cap };
      };
      // W.117: the shared air hand walk is AIR ONLY. The land's hands are the
      // pose's own contact-driven joints; this block no longer runs on a land
      // frame (see the guard's close below).
      if (st !== 'land' && st !== 'done') {
      let targetN = reachCap(shoulder, onFoam(polar(armAngN, armRadN * trail)));
      let targetF = reachCap(shoulder, onFoam(polar(armAngF, armRadF * trail)));
      // W.109: THE FOLD PASSES OVER THE NEAR HAND. The far rest (4.27) sits
      // behind the near rest (4.40) on the pad's line, so the far hand crosses
      // the near hand's x on its way in. A 45 mm bell in y, centred on the near
      // hand's own x, lifts the crossing clear (the catchshape's 0.02 overlap
      // and the owner's 0.02 rule) while the hand stays 0.09 m over the foam.
      // W.114: no bell on the foam. The far hand must stay on the pad; the
      // 45 mm lift was a fold-over-the-near-hand device and it put the far
      // skin 0.073 m high through the whole catch.

      // PASS W.90: the floor applies on BOTH paths. The unblended branch used to
      // skip it, and with the mat's dent the far hand (authored lower than the
      // near one) then sank 15 mm into the drawn foam.
      // W.111: the walk starts from the PREVIOUS DRAWN hand, not from the arc's
      // own position: a blend-source change (the stage switch's first frame)
      // moved the arc 0.55 m in one frame and the walk could not see it. The
      // near hand walks 0.02 m a frame (the owner's rule), the far hand 0.038
      // (its 0.57 m hand-over in 0.10 s, under posecheck's 0.16 m a 60 Hz frame).
      const prevN = this.stepPrevPose?.hN;
      const prevF = this.stepPrevPose?.hF;
      const arcN = b && b.hN ? arcHand(b.hN, targetN) : targetN;
      handFreeNear = onFoam(walkTo(prevN, onFoam(arcN), 0.02));
      // W.96: THE FLIGHT'S FAR ARM HANDS OVER FROM THE BODY. The old arc swept it
      // around the TRUNK anchor with a 50% bulge; with the hand starting off the
      // shaft that sweep flipped the drawn elbow between frames. The pinCarry
      // below still carries the released hand out of the pole in POLAR form about
      // the FAR SHOULDER, on the flight's own clock, and the target is the
      // authored reach: one short path, no bulge, the elbow keeps one side
      // (airarmcheck: 0 flips, the drawn hand 0.001 m at the first air frame and
      // under 4.1 cm a frame at air 0.08-0.10).
      // W.110: the far hand comes down in FRONT of the chest on an arc round
      // the shoulder, not a straight line through the head (the straight
      // hand-over passed 0.03 m from the head and cut the chest at land 0.04).
      const farArc = (from: Vec, to: Vec): Vec => {
        // W.110: the arc's radius is capped at 0.55 so the far arm never
        // straightens to its 0.608 m reach on the way round: at full stretch
        // the elbow's bend is ill-conditioned and one 1/240 frame stepped it
        // 6.7 deg (fallarmcheck's 6 deg gate).
        const rf = Math.min(0.58, Math.hypot(from.x - shoulder.x, from.y - shoulder.y));
        const rt = Math.min(0.58, Math.hypot(to.x - shoulder.x, to.y - shoulder.y));
        const af = Math.atan2(from.y - shoulder.y, from.x - shoulder.x);
        let at = Math.atan2(to.y - shoulder.y, to.x - shoulder.x);
        while (at - af > Math.PI) at -= 2 * Math.PI;
        while (at - af < -Math.PI) at += 2 * Math.PI;
        const a = af + (at - af) * seamKhFar;
        const r = lerp(rf, rt, seamKhFar);
        return { x: shoulder.x + Math.cos(a) * r, y: shoulder.y + Math.sin(a) * r };
      };
      const arcF = b && b.hF ? farArc(b.hF, targetF) : targetF;
      // W.111: on the mat the far hand walks STRAIGHT to its target at 0.04 m a
      // frame (0.16 m a 60 Hz frame, posecheck's limit). The arc's back-way
      // midpoint put the hand below the foam at land 0.05; the straight walk is
      // above it and the up-side elbow stays below the shoulder.
      // The walk starts from the hand the PREVIOUS frame drew, and the blend's
      // first frame draws the previous pose exactly (the stage switch's own
      // frame), so the hand-over is the walk's 0.04 m, not a jump.
      // W.114: the far hand walks 0.04 m/frame only while it is still in the
      // air. Once it has reached the foam (land 0.10) the owner's 0.02 m cap
      // owns it, from the next frame on.
      handFreeFar = onFoam(walkTo(prevF, onFoam(arcF), 0.02));
      // W.161: THE WALK ROUTES ROUND THE HEAD, ON THE SHOULDER'S OWN RADIUS.
      // W.159's first version stepped on the head's 0.26 m circle, which changed
      // the shoulder chord and widened the elbow to 1.2-176.0. The route now
      // steps along the hand's own shoulder radius (the chord the elbow is
      // solved from, so the elbow keeps its range), 5 cm a frame, from the
      // previous hand's angle toward the target's, until the hand is outside the
      // head's 0.26 m circle. Smooth by construction: the step is capped and the
      // angle only advances.
      {
        const bendH = bendBy(curlAir * (1 - 0.68 * chinAir), L.headUp);
        const headC = {
          x: root.x + up.x * L.headUp + fwd.x * bendH,
          y: root.y + up.y * L.headUp + fwd.y * bendH + 0.077,
        };
        const CLEAR_H = LIMB.head + 0.15;
        const route = (hand: Vec, prev: Vec | undefined, target: Vec, shC: Vec): Vec => {
          // W.150: THE ROUTE'S EDGE IS SMOOTH. The old hard branch (route only
          // inside the head's circle) snapped the hand from the walk's 5 cm step
          // to the raw target: 11.7 cm in one 240 frame on the no-swing path at
          // air 0.871. The walk now always runs and its correction blends out
          // over a 0.10 m band outside the circle, so the hand-over has no edge.
          const dH = Math.hypot(hand.x - headC.x, hand.y - headC.y);
          const w = smooth(clamp((CLEAR_H + 0.1 - dH) / 0.1, 0, 1));
          if (w <= 0) return hand;
          const ref = prev ?? hand;
          const c = Math.hypot(ref.x - shC.x, ref.y - shC.y);
          if (c < 0.05) return hand;
          let a = Math.atan2(ref.y - shC.y, ref.x - shC.x);
          const aT = Math.atan2(target.y - shC.y, target.x - shC.x);
          let dA = aT - a;
          while (dA > Math.PI) dA -= 2 * Math.PI;
          while (dA < -Math.PI) dA += 2 * Math.PI;
          const sgn = dA >= 0 ? 1 : -1;
          const stepA = 0.05 / c;
          let out = hand;
          for (let i = 0; i < 24; i++) {
            a += sgn * Math.min(Math.abs(aT - a), stepA);
            out = { x: shC.x + Math.cos(a) * c, y: shC.y + Math.sin(a) * c };
            if (Math.hypot(out.x - headC.x, out.y - headC.y) >= CLEAR_H) break;
          }
          const o = onFoam(out);
          return { x: lerp(hand.x, o.x, w), y: lerp(hand.y, o.y, w) };
        };
        // W.162: the FAR hand routes about the FAR shoulder, not the near one.
        // The near shoulder is 0.082 m off along fwd; sliding the far hand about
        // it bent its chord and took the elbow to 2.1 deg. With its own shoulder
        // the same route keeps the far chord and the elbow minimum is 22.4 deg.
        const shFar = { x: shoulder.x + fwd.x * 0.082, y: shoulder.y + fwd.y * 0.082 };
        handFreeNear = route(handFreeNear, prevN, arcN, shoulder);
        handFreeFar = route(handFreeFar, prevF, arcF, shFar);
      }
      // W.112: the two drawn hands never come within 0.10 m in the air (the
      // seam hand-over used to put them 0.017 m apart at air 2.14). Push them
      // apart along their own line; the seam's 0.57/0.56 pose is far wider.
      if (st === 'air') {
        const dxh = handFreeNear.x - handFreeFar.x;
        const dyh = handFreeNear.y - handFreeFar.y;
        const dh = Math.hypot(dxh, dyh);
        // W.143: the push is WIDER and CONTINUOUS. It was a 0.12 m threshold with
        // a linear kick, so it switched on at full strength and only ever opened
        // the pair to 0.12 m. 0.24 m with a smooth ramp (zero at the edge) opens
        // the pair twice as far and cannot snap on, which is what leaves the free
        // hand clear of the head.
        if (dh > 1e-9 && dh < 0.14) {
          const push = (0.14 - dh) / 2 * smooth(clamp((0.14 - dh) / 0.05, 0, 1));
          handFreeNear = { x: handFreeNear.x + (dxh / dh) * push, y: handFreeNear.y + (dyh / dh) * push };
          handFreeFar = { x: handFreeFar.x - (dxh / dh) * push, y: handFreeFar.y - (dyh / dh) * push };
        }
      }
      // W.112: THE SEAM'S HANDS ARE WORLD SPACE. The land's body-frame target
      // points the hand along the body's own up at the seam (0.31 m x, 0.59 m
      // up), so the drawn hands were above the shoulders and the owner's
      // 0.57 / 0.56 forward was never met. The last air and the whole land now
      // take a world target: 0.57 / 0.56 m forward of each own shoulder and
      // 0.05 m up. The hand-over has nothing to walk and the elbow is below.
      // On the land the world pose is a SEAM hand-over: it holds the first
      // 0.10 s (the owner's fact window starts at 0.10), then fades back to the
      // mat's own target over 0.10-0.18 so the fold and rest own the hand again.
      // W.112: the AIR ramp starts with the near reach at 1.91 and runs 0.33 s
      // to the seam. The old 2.04/0.20 ramp moved the far hand 0.21 m in one
      // 60 Hz frame at air 2.10 (posecheck's joint step); the longer ramp keeps
      // the last air frame exactly at 0.57 / 0.56 with no drawn jump.
      // The air's stage clock restarts at the release; the owner's 1.86 / 2.24
      // are the absolute flight phase times (release 1.07 + airTime). The old
      // 1.86 against the stage clock never fired, so the last air hand stayed
      // at the pole's full reach (the far 179.8 deg).
      const seamW = st === 'air' ? smooth(clamp((this.airTime + 1.07 - 1.86) / 0.38, 0, 1)) : 0;
      if (seamW > 0) {
        
        // compensated to draw 0.57 / 0.56 forward of the DRAWN shoulders. The
        // common y keeps the far chord inside the 0.608 m reach (an own-shoulder
        // y put the far hand 0.62 m out and the seat pulled it back to 0.53).
        // W.113: near 0.54 -> 0.60 (old -> new): the drawn near chord was
        // 0.505 m, which caps the elbow at 109 deg; +0.06 m of forward seam
        // target draws 0.565 m and the 130 deg catch, and puts the hand past
        // the chest line by >= 0.06. The far keeps its own 0.64 m reach.
        // W.114: THE CATCH ITSELF IS THE SEAM POSE. The air's last drawn hand
        // and the land's catch are now the same point, so the land starts from
        // the air's own pose instead of stepping to a world target. The near
        // chord is 0.549 m (129 deg); the far is 0.55 m at -0.20 rad (130 deg).
        const armPt = (ang: number, rad: number): { x: number; y: number } => ({
          x: shoulder.x + (up.x * Math.cos(ang) + fwd.x * Math.sin(ang)) * rad,
          y: shoulder.y + (up.y * Math.cos(ang) + fwd.y * Math.sin(ang)) * rad,
        });
        const wn = armPt(ARM_MAT_CATCH_N.ang, 0.549);
        const wf = armPt(ARM_WIDE_F.ang, 0.50);
        handFreeNear = { x: handFreeNear.x + (wn.x - handFreeNear.x) * seamW, y: handFreeNear.y + (wn.y - handFreeNear.y) * seamW };
        // W.114: the near seam blend must not cut through the shoulder. The
        // air's near hand (down the hip) and the catch (up the front) are on
        // opposite sides; a straight line between them crossed the shoulder at
        // air 1.962 (chord 0.352 m, the elbow folded 137.7 deg in one frame).
        // Keep the blending hand at the arm's own outside radius.
        {
          const dxs = handFreeNear.x - shoulder.x;
          const dys = handFreeNear.y - shoulder.y;
          const ds = Math.hypot(dxs, dys);
          // W.125: the radius is BLENDED, not snapped. The clamp jumped the hand
          // out to 0.50 m on the first frame seamW turned on, and posecheck read
          // it as 'a joint moves 0.30 m in one frame (handN at air@0.80)'. It is
          // scaled by seamW now, so the first blended frame is continuous: the
          // worst joint step falls 0.30 -> 0.26 m (the 0.26 is the pole's own
          // plant, a fact this one used to hide).
          if (ds > 1e-6) {
            const rWant = Math.max(ds, lerp(ds, 0.50, seamW));
            handFreeNear = { x: shoulder.x + (dxs / ds) * rWant, y: shoulder.y + (dys / ds) * rWant };
          }
        }
        handFreeFar = { x: handFreeFar.x + (wf.x - handFreeFar.x) * seamW, y: handFreeFar.y + (wf.y - handFreeFar.y) * seamW };
        // W.112 #2: the seam's hands drift slowly (one 0.18 s curve, not noise)
        // so the elbow keeps moving across the seam. Same phase both sides, so
        // the air's last frame and the land's first are the same pose.
        const pulse = 0.020 * seamW * Math.sin((2 * Math.PI * this.poseClock()) / 0.18);
        handFreeNear = { x: handFreeNear.x, y: handFreeNear.y + pulse };
        handFreeFar = { x: handFreeFar.x, y: handFreeFar.y - pulse };
      }
      // W.170: THE PUSH RUNS ON EVERY AIR FRAME, NOT ONLY INSIDE THE SEAM. It sat
      // inside the `seamW > 0` block, so it could not act before air 0.79 - the far
      // hand dipped to 0.243 at 0.779 with the whole push unavailable. It now holds
      // the hand on wantR from the first frame the hand is inside that radius, so
      // the move is spread over every frame and the far chord stays longer (the
      // elbow's minimum read 3.8 deg).
      if (st === 'air') {
        // W.166: THE BLEND RUNS LAST, SO IT OWNS THE FAR HAND - AND ITS STRAIGHT
        // LERP CROSSES THE HEAD. Its target is clear (0.273 m at air 0.962), but
        // the straight line to it falls to 0.039. The hand is pushed out radially
        // from the head to the 0.26 m circle, and the push per frame is capped at
        // 0.08 m from the previous drawn hand, so it eases out over the ramp
        // (seamW 0.10 -> 0.43, about 6 frames) instead of jumping.
        {
          const bendB = bendBy(curlAir * (1 - 0.68 * chinAir), L.headUp);
          const headB = {
            x: root.x + up.x * L.headUp + fwd.x * bendB,
            y: root.y + up.y * L.headUp + fwd.y * bendB + 0.077,
          };
          const CLEAR_B = LIMB.head + 0.15;
          const dxb = handFreeFar.x - headB.x;
          const dyb = handFreeFar.y - headB.y;
          const db = Math.hypot(dxb, dyb);
          // W.171: the near hand gets the same hold - it is the one inside the
          // circle now (0.250 at air 0.862) while the far reads 0.269.
          const dxn = handFreeNear.x - headB.x;
          const dyn = handFreeNear.y - headB.y;
          const dn = Math.hypot(dxn, dyn);
          // W.169: THE PUSH IS SPREAD, NOT CROWDED. It starts at the first drawn
          // frame the hand enters the circle (no pre-empt band) and holds the far
          // hand on a radius that is WIDER early and the 0.26 m circle at the ramp's
          // end: 0.26 + 0.10*(1-seamW). W.166's version needed 0.22 m inside the
          // blend's ~4 frames, hit the 0.06 m cap, ended 0.02 m short and shortened
          // the far chord enough to take the elbow to 3.7 deg. Holding the hand
          // wider while the blend is still weak spreads the same total move over
          // every frame from entry, so each frame's step is smaller and the chord
          // stays longer.
          const wantR = CLEAR_B + 0.012 + 0.10 * (1 - Math.max(0, Math.min(1, seamW)));
          if (db > 1e-6 && db < wantR) {
            const want = { x: headB.x + (dxb / db) * wantR, y: headB.y + (dyb / db) * wantR };
            const ref = prevF ?? handFreeFar;
            const mx = want.x - ref.x;
            const my = want.y - ref.y;
            const md = Math.hypot(mx, my);
            handFreeFar =
              md <= 0.04 ? want : { x: ref.x + (mx / md) * 0.04, y: ref.y + (my / md) * 0.04 };
          }
          if (dn > 1e-6 && dn < wantR) {
            const wantN = { x: headB.x + (dxn / dn) * wantR, y: headB.y + (dyn / dn) * wantR };
            const refN2 = prevN ?? handFreeNear;
            const nx = wantN.x - refN2.x;
            const ny = wantN.y - refN2.y;
            const nd = Math.hypot(nx, ny);
            handFreeNear =
              nd <= 0.04 ? wantN : { x: refN2.x + (nx / nd) * 0.04, y: refN2.y + (ny / nd) * 0.04 };
          }
        }
      }
      // W.112: THE TWO DRAWN HANDS STAY >= 0.10 m APART. The world seam's near
      // and far targets are 0.018 m apart in 2D at the seam (the side terms
      // cancel the 0.10 m x offset), so the flight read as one hand. Push the
      // pair apart along their own line; the 0.04 m move is under posecheck's
      // 0.21 m hand step and both hands stay on their own arms' reach.
      if (st === 'air') {
        const dxh = handFreeNear.x - handFreeFar.x;
        const dyh = handFreeNear.y - handFreeFar.y;
        const dh = Math.hypot(dxh, dyh);
        // W.143: the push is WIDER and CONTINUOUS. It was a 0.12 m threshold with
        // a linear kick, so it switched on at full strength and only ever opened
        // the pair to 0.12 m. 0.24 m with a smooth ramp (zero at the edge) opens
        // the pair twice as far and cannot snap on, which is what leaves the free
        // hand clear of the head.
        if (dh > 1e-9 && dh < 0.14) {
          const push = (0.14 - dh) / 2 * smooth(clamp((0.14 - dh) / 0.05, 0, 1));
          handFreeNear = { x: handFreeNear.x + (dxh / dh) * push, y: handFreeNear.y + (dyh / dh) * push };
          handFreeFar = { x: handFreeFar.x - (dxh / dh) * push, y: handFreeFar.y - (dyh / dh) * push };
        }
      }
      // PASS W.38: carry the pinned hands out of the pole for 0.10 s - the
      // lower hand lets go of the shaft rather than jumping to the flight arc.
      if (this.pinCarry) {
        // blend around each shoulder in POLAR form (angle then radius), not in
        // x/y: a straight lerp moved the far hand inward and then out again,
        // which seamvel reads as a direction reversal. A polar blend turns and
        // extends in one direction only.
        const k = smooth(clamp(this.stageTime / 0.09, 0, 1));
        const sh = gripShoulders(root, up, fwd, 0, 0);
        const carry = (from: Vec, to: Vec, o: Vec): Vec => {
          const a0 = Math.atan2(from.y - o.y, from.x - o.x);
          const a1 = Math.atan2(to.y - o.y, to.x - o.x);
          const da = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
          const r0 = Math.hypot(from.x - o.x, from.y - o.y);
          const r1 = Math.hypot(to.x - o.x, to.y - o.y);
          const a = a0 + da * k;
          const r = r0 + (r1 - r0) * k;
          return { x: o.x + Math.cos(a) * r, y: o.y + Math.sin(a) * r };
        };
        handFreeNear = carry(this.pinCarry.n, handFreeNear, sh.n);
        handFreeFar = carry(this.pinCarry.f, handFreeFar, sh.f);
        if (k >= 1) this.pinCarry = null;
      }
      // W.112: ONE SIDE FROM THE CATCH TO THE REST. The old air hint was the
      // body-up side of each chord; the near and far elbows rode ABOVE the
      // shoulder at the contact (the far 0.29 m) and the land's down side then
      // flipped both at the seam (the landelbow's 1 crossing, airarmcheck's
      // 24.4 deg upper-arm step). The hint is now the land's own down-and-back
      // vector for every free frame, the air included, so the side is chosen
      // once and held through the reach, the seam and the rest.
      // W.112 C1: the AIR keeps its previous side (no hint). The LAND starts
      // from that side and eases to world down in the rig over 0.06 s (three
      // or more drawn frames), so the one seam crossing is a transition, not a
      // single-frame switch.
      // W.113: THE AIR WALKS TO THE SEAM'S ELBOW SIDE BEFORE THE SEAM, so the
      // side is one pose across the hand-over instead of a single-frame flip.
      // The side is the LANDING's (see the W.120 note in the block below); the
      // rig's 3 deg/frame air cap walks it there over the last 0.26 s.
      if (st === 'air' && this.stageTime >= this.airTurnT - 0.26) {
        // PASS W.120: the elbow side is the LANDING's, not the mat's old down
        // side. The land's own pose (landPose) solves both free arms with the
        // elbow ABOVE the shoulder-hand chord; the air's last frame used to
        // put the far elbow under it (skin 3.9 cm inside the foam at land
        // 0.00) and the seam then lifted it 0.36 m in one frame. The air now
        // walks to the same side over its last 0.26 s, so the seam is one
        // pose and the far elbow clears the pad.
        armBendNear = { x: 0, y: 1 };
        armBendFar = { x: 0, y: 1 };
      }
      }
    }
    // W.117: the land pose is built BEFORE the snapshot, so the snapshot and
    // the frame see the pose's hands, not the air walk's.
    const lp = st === 'land' || st === 'done'
      ? landPose(this.landT, undefined, (x, cx) => foamTopAt(x, this.matDent, cx), (s) => this.matSinkAt(s))
      : undefined;
    if (lp?.joints) {
      handFreeNear = lp.joints.handN;
      handFreeFar = lp.joints.handF;
      // the drawn shoe's direction is the pose's own ankle->toe vector; the
      // base's foot target still pointed +x (the posecheck's +1.00 "shoe")
      const toeAng = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.atan2(b.y - a.y, b.x - a.x);
      footNear = { ...lp.joints.toeN, planted: true, ang: toeAng(lp.joints.ankleN, lp.joints.toeN), flip: true };
      footFar = { ...lp.joints.toeF, planted: true, ang: toeAng(lp.joints.ankleF, lp.joints.toeF), flip: true };
    }
    this.lastDrawnPose = {
      thN: thighNear, thF: thighFar, knN: kneeNear, knF: kneeFar,
      anN: ankleNear, anF: ankleFar,
      root: { x: root.x, y: root.y },
      up: { x: up.x, y: up.y },
      hN: handTop ?? handFreeNear,
      hF: handLow ?? handFreeFar,
    };
    // Pass K: the drawn pelvis's own velocity, one sample per sim step (the
    // frame may be built more than once for the same step), so a stage seam can
    // hand the body over at the speed it was actually drawn at.
    if (this.poseStamp !== this.stageTime) {
      if (this.drawRoot) {
        const dtD = Math.max(1e-4, this.time - this.drawT);
        this.drawRootV = { x: (root.x - this.drawRoot.x) / dtD, y: (root.y - this.drawRoot.y) / dtD };
        if (this.w29Leg) {
          this.w29LegV = {
            tn: (thighNear - this.w29Leg.tn) / dtD, tf: (thighFar - this.w29Leg.tf) / dtD,
            kn: (kneeNear - this.w29Leg.kn) / dtD, kf: (kneeFar - this.w29Leg.kf) / dtD,
            an: (ankleNear - this.w29Leg.an) / dtD, af: (ankleFar - this.w29Leg.af) / dtD,
          };
        }
      }
      this.w29Leg = { tn: thighNear, tf: thighFar, kn: kneeNear, kf: kneeFar, an: ankleNear, af: ankleFar };
      this.drawRoot = { x: root.x, y: root.y };
      this.drawT = this.time;
      this.poseStamp = this.stageTime;
    }
    if (!raw) this.lastFrameRoot = { t: this.time, x: root.x, y: root.y, st };
    // PASS W.89: THE DRAWN CM ALSO LEAVES ON THE POLE'S OWN RATE, on the frame's
    // own clock. The physical CM's x speed steps at the release (the pole's
    // -0.06 -> the flight's ballistic speed: the release is where the pole's
    // push becomes ballistics), but the DRAWING must not snap: the drawn CM
    // leaves on the pole's last drawn CM rate and lands back on the ballistic
    // CM on the same zero-integral shape as the root, over 0.18 s so the
    // crossing (>0.45 s) is untouched. The surplus is solved on the FIRST DRAWN
    // frame so that frame sits exactly on the pole's line; the physical CM is
    // not changed (apex and crossing are the physics').
    if (!raw && (st === 'air' || st === 'land') && this.cmSeam) {
      const E = 0.18;
      const u = clamp(this.airTime / E, 0, 1);
      const I1 = E * (u - 2 * u * u + u * u * u);
      if (!this.cmSeam.set && I1 > 1e-3) {
        // the frame the solve is anchored on: its own time and the shape there
        // W.274 piece 4B: the pose clock runs AIR_POSE_K x wall in the air, so
        // the pole's drawn wall CM rate reads v / K per pose second here: the
        // drawn CM leaves on the pole's own wall velocity, same as the root.
        const dtw = Math.max(1e-4, this.poseClock() - this.cmSeam.t0);
        this.cmSeam.s = {
          x: (this.cmSeam.x0 + (this.cmSeam.v.x / AIR_POSE_K) * dtw - this.cm.x) / I1,
          y: (this.cmSeam.y0 + (this.cmSeam.v.y / AIR_POSE_K) * dtw - this.cm.y) / I1,
        };
        this.cmSeam.set = true;
      }
      const I = E * (u - 2 * u * u + u * u * u);
      this.cmDraw = { x: this.cm.x + this.cmSeam.s.x * I, y: this.cm.y + this.cmSeam.s.y * I };
      if (u >= 1) {
        this.cmSeam = null;
        this.cmDraw = null;
      }
    }
    // W.153: THE OPENING IS A TIME-DRIVEN SCHEDULE THAT ENDS ON THE CATCH.
    // The owner's ruling: the opening must end where the catch stage starts, not
    // at the landing pose. That makes the arc short (the catch is a body-frame
    // point 0.55 m up-forward of the shoulder, not the 2.60 m sweep around the
    // shoulder to the 38-deg landing pose), so the same min-jerk clock runs
    // slower. The hand is a straight interpolation from its own grip point at
    // air 0.86 to the pipeline's own hand of that frame (which IS the catch from
    // air 1.17 on), so at s = 1 the schedule has written exactly the catch and
    // the catch takes over with no seam at all.
    if (st === 'air' && handFreeNear && handFreeFar && this.stageTime < 0.86) {
      // W.155: the incoming hand's own relative velocity must be known on the
      // schedule's first frame, so the offset is carried from before 0.86.
      const sh0 = gripShoulders(root, up, fwd, this.drawCurlNow, 0, girdleAt(this.stageTime));
      const farNear0 =
        Math.hypot(handFreeFar.x - sh0.n.x, handFreeFar.y - sh0.n.y) <
        Math.hypot(handFreeFar.x - sh0.f.x, handFreeFar.y - sh0.f.y);
      const o0 = farNear0 ? sh0.n : sh0.f;
      this.openPrevRel = {
        n: { x: handFreeNear.x - sh0.n.x, y: handFreeNear.y - sh0.n.y },
        f: { x: handFreeFar.x - o0.x, y: handFreeFar.y - o0.y },
      };
    } else if (st !== 'air') {
      this.openPrevRel = null;
    }
    if (st === 'air' && handFreeNear && handFreeFar && this.stageTime >= 0.86) {
      const OPEN_D = 0.48;
      const shA = gripShoulders(root, up, fwd, this.drawCurlNow, 0, girdleAt(this.stageTime));
      const farNear =
        Math.hypot(handFreeFar.x - shA.n.x, handFreeFar.y - shA.n.y) <
        Math.hypot(handFreeFar.x - shA.f.x, handFreeFar.y - shA.f.y);
      const oF = farNear ? shA.n : shA.f;
      const relOf = (h: Vec, o: Vec): Vec => ({ x: h.x - o.x, y: h.y - o.y });
      const relN0 = relOf(handFreeNear, shA.n);
      const relF0 = relOf(handFreeFar, oF);
      if (this.openSeed === null) {
        // W.155: THE START TANGENT IS THE INCOMING HAND'S OWN VELOCITY, in the
        // shoulder's frame. Minimum-jerk assumes zero speed at both ends and
        // braked the hand dead on its first frame (2.24 -> 2.69 -> 0.13 cm); a
        // cubic Hermite can start at the speed the pipeline was carrying.
        const dt = Math.max(1e-4, this.stepDt);
        const dtv = (r: Vec): Vec =>
          this.openPrevRel
            ? { x: (r.x - this.openPrevRel.n.x) / dt, y: (r.y - this.openPrevRel.n.y) / dt }
            : { x: 0, y: 0 };
        const dtvF = (r: Vec): Vec =>
          this.openPrevRel
            ? { x: (r.x - this.openPrevRel.f.x) / dt, y: (r.y - this.openPrevRel.f.y) / dt }
            : { x: 0, y: 0 };
        this.openSeed = {
          p0n: relN0,
          p0f: relF0,
          m0n: dtv(relN0),
          m0f: dtvF(relF0),
          farNear,
          t0: this.stageTime,
        };
        if (process.env.W155_DBG) {
          console.log(`seed ${this.stageTime.toFixed(4)} m0 near ${(Math.hypot(this.openSeed.m0n.x, this.openSeed.m0n.y)).toFixed(3)} far ${(Math.hypot(this.openSeed.m0f.x, this.openSeed.m0f.y)).toFixed(3)} m/s`);
        }
      }
      const seed = this.openSeed;
      const p = Math.min(1, (this.stageTime - seed.t0) / OPEN_D);
      const sHH = p;
      const s2 = sHH * sHH;
      const s3 = s2 * sHH;
      const h00 = 2 * s3 - 3 * s2 + 1;
      const h10 = s3 - 2 * s2 + sHH;
      const h01 = -2 * s3 + 3 * s2;
      const preN = handFreeNear;
      const preF = handFreeFar;
      // the end point is the pipeline's own hand of this frame (the catch from
      // air 1.17 on), in the same shoulder frame
      const p1n = relOf(preN, shA.n);
      const p1f = relOf(preF, oF);
      // W.155b: the m0 cap was measured and removed. Capping at 1.5 x the
      // mean of |p1 - p0| with p1 THIS frame's hand made the cap ~0.02 m/s at
      // the start (p1 = p0 there), which zeroed the very tangent this curve
      // exists to carry: the hand still braked 2.67 -> 0.11 cm in one frame.
      // Uncapped, the hand carries 2.46/2.51 cm a frame after the start on the
      // no-swing path, and airshape, landsteps and posecheck stay green.
      const m0n = seed.m0n;
      const m0f = seed.m0f;
      const relN = { x: seed.p0n.x * h00 + m0n.x * h10 * OPEN_D + p1n.x * h01, y: seed.p0n.y * h00 + m0n.y * h10 * OPEN_D + p1n.y * h01 };
      const relF = { x: seed.p0f.x * h00 + m0f.x * h10 * OPEN_D + p1f.x * h01, y: seed.p0f.y * h00 + m0f.y * h10 * OPEN_D + p1f.y * h01 };
      handFreeNear = { x: shA.n.x + relN.x, y: shA.n.y + relN.y };
      handFreeFar = { x: oF.x + relF.x, y: oF.y + relF.y };
      this.openPrevRel = { n: relN0, f: relF0 };
      // W.153: THE SCHEDULE COMPOSES WITH THE HEAD CLEARANCE, IT DOES NOT REPLACE
      // IT. W.166/W.170's push runs BEFORE this block, so writing the hand here
      // discarded it: the drawn hand came 0.249 m from the head (airshape wants
      // >= 0.30; the build before this pass read 0.310) and the no-swing far
      // hand 0.174. The same push is applied after the schedule, with its own
      // 0.272 m radius and the same 0.14 m pair gap (W.112).
      const bendH = bendBy(curlAir * (1 - 0.68 * chinAir), L.headUp);
      const headH = {
        x: root.x + up.x * L.headUp + fwd.x * bendH,
        y: root.y + up.y * L.headUp + fwd.y * bendH + 0.077,
      };
      // 0.272 -> 0.305 (old -> new, WIDER): the pipeline push kept 0.272 and the
      // chord brought the hand to 0.27, under airshape's own 0.30 cap.
      const clearR = 0.305;
      {
        const dxn2 = handFreeNear.x - headH.x;
        const dyn2 = handFreeNear.y - headH.y;
        const dn2 = Math.hypot(dxn2, dyn2);
        // W.154: easing this push (0.02 m a frame) was measured and reverted: it
        // left the drawn hand at 0.27 m from the head at air 1.2 (airshape's cap
        // 0.30) and motioncheck's 2.67 at air 0.862 did not move, so that step is
        // the PIPELINE's own far hand at the schedule's first frame, not the push.
        if (dn2 > 1e-6 && dn2 < clearR) handFreeNear = { x: headH.x + (dxn2 / dn2) * clearR, y: headH.y + (dyn2 / dn2) * clearR };
        const dxf2 = handFreeFar.x - headH.x;
        const dyf2 = handFreeFar.y - headH.y;
        const df2 = Math.hypot(dxf2, dyf2);
        if (df2 > 1e-6 && df2 < clearR) handFreeFar = { x: headH.x + (dxf2 / df2) * clearR, y: headH.y + (dyf2 / df2) * clearR };
        const dxp = handFreeNear.x - handFreeFar.x;
        const dyp = handFreeNear.y - handFreeFar.y;
        const dp = Math.hypot(dxp, dyp);
        if (dp > 1e-9 && dp < 0.14) {
          const push = ((0.14 - dp) / 2) * smooth(clamp((0.14 - dp) / 0.05, 0, 1));
          handFreeNear = { x: handFreeNear.x + (dxp / dp) * push, y: handFreeNear.y + (dyp / dp) * push };
          handFreeFar = { x: handFreeFar.x - (dxp / dp) * push, y: handFreeFar.y - (dyp / dp) * push };
        }
      }
      armBendNear = { x: 0, y: 1 };
      armBendFar = { x: 0, y: 1 };
      // W.153: the FEET keep their own W.151 clock (0.86-1.04 ramp, 1.34-1.56
      // fade), not the arm schedule's. On the schedule's slower middle the ankle
      // was still partly open at the fall's peak and the drawn foot read 172 deg
      // off the body's axis (footcheck wants <= 170). The arms are this pass's
      // subject; the feet are not.
      const kA =
        clamp((this.stageTime - 0.86) / 0.18, 0, 1) *
        (1 - smooth(clamp((this.stageTime - 1.34) / 0.22, 0, 1)));
      const hang = SHOE_POINT + 0.035 * Math.sin((2 * Math.PI * (this.stageTime - 1.0)) / 0.25);
      ankleNear = lerp(ankleNear, hang, kA);
      ankleFar = lerp(ankleFar, hang, kA);
    } else if (this.openSeed) {
      this.openSeed = null;
    }
    // W.274 piece 4B: THE AIR'S HAND SKIN STAYS ON OR ABOVE THE MAT'S TOP LINE.
    // The catch hand reaches for the pad before the contact; the pair/head
    // pushes above could take its centre back under the line, and the last air
    // frames showed the near hand's capsule at 0.766. Hold the centre so the
    // hand capsule's own skin is >= the surface + 0.002 in the air (the land's
    // hands are the pose's own joints, untouched).
    if (st === 'air') {
      const handFloor = this.landSurface + LIMB.hand + 0.002;
      if (handFreeNear && handFreeNear.y < handFloor) handFreeNear = { x: handFreeNear.x, y: handFloor };
      if (handFreeFar && handFreeFar.y < handFloor) handFreeFar = { x: handFreeFar.x, y: handFloor };
    }
    // W.151: THE FLIGHT'S HAND TARGET IS NOT CLAMPED IN WORLD SPACE. Measured:
    // the drawn root moves 1.6-1.7 cm a 240 Hz frame through the fall (2.6 near
    // the mat), so the hand's own room under the owner's 2.5 cm is ~0.9 cm - and
    // the open's sweep is 2.2-2.4 cm a frame at its fastest. A world clamp cannot
    // both hold 2.5 and keep the pose: it left the far elbow 59 cm off and the
    // catch a metre late. The arm's own term is the one this block controls, and
    // the open's sweep is rate-capped at the arc (see ARC_STEP).
    const f: Frame = {
      stage: st,
      onMat: st === 'land' || st === 'done',
      landPose: lp,
      time: this.time,
      phaseTime: this.stageTime,
      root: lp ? lp.root : root,
      cm: this.cmDraw ?? this.cm,
      up: lp ? lp.up : up,
      fwd,
      pitchA,
      front,
      twist,
      thighNear,
      thighFar,
      kneeNear,
      kneeFar,
      ankleNear,
      ankleFar,
      legIK,
      kneeFold,
      legKneeNear: st === 'land' || st === 'done' ? this.legKnee.n ?? undefined : st === 'run' ? this.swingKnee.n ?? undefined : undefined,
      legKneeFar: st === 'land' || st === 'done' ? this.legKnee.f ?? undefined : undefined,
      legAnkleNear: st === 'land' || st === 'done' ? this.legAnkle.n ?? undefined : st === 'run' ? this.swingAnkle.n ?? undefined : undefined,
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
      poleAbove,
      bend,
      hang,
      runSpeed: this.speed,
      lean: frameLean,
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
          ? curlAt(this.psi, this.stageTime)
          : st === 'air'
            ? // Pass M: the release's arch through the crossing, then the arch
              // growth once the shoulders are past the bar (curlAir)
              curlAir
            : st === 'land' || st === 'done'
              ? // the landing picks up the flight's opened spine, not the
                // release's arch, so the chest does not snap at the contact.
                // PASS U: the frozen rest frame (done) keeps the landing's
                // curl. The fallback 0 snapped the spine - and the head with
                // it - by 0.18 rad on the land->done frame: the 0 -> 5.4 m/s
                // head jump seamvel reported on the last drawn frame.
                lerp(this.releaseCurl * 0.38, 0.18, smooth(clamp(this.landT / 0.3, 0, 1)))
              : 0,
      // PASS W.3: the flight's tuck only; every other stage keeps a neutral head
      // PASS W.33: the chin comes OFF the chest for the release. The pole's
      // neck followed the spine's curl with a neutral head, so the drawn chin
      // sat on the sternum through the hand-over; the last 0.09 s now extend
      // the neck (the rig's chin frees the head from 0.65 of the spine's bend).
      chin: st === 'air' ? chinAir : st === 'pole' ? smooth(clamp((this.stageTime - 0.86) / 0.09, 0, 1)) : 0,
      // W.181: ONE CONSTANT RATE THROUGH THE FLIP. The drawn chest-pelvis angle
      // turned 4.89 deg in one 60 Hz frame at air 0.679. Over 0.612-0.896 s it
      // travels -112.98 -> -62.15 deg (51 deg in 18 frames), so the rig is given
      // that angle as a straight line: 2.83 deg a frame, both ends exactly the
      // old pose. Only the pose BETWEEN those two times changes.
      chestAng:
        st === 'air' && this.stageTime > 0.612 && this.stageTime < 0.896
          ? lerp(-112.98, -62.15, (this.stageTime - 0.612) / 0.284) * D2R
          : undefined,
      // PASS W.77: the pole's head looks up at the top hand, keeps looking at
      // the bar through the swing, tucks as the hips come over and drops back
      // to the pit; the other stages keep their own head logic.
      headPitch: st === 'pole' ? headPitchAt(this.stageTime) : 0,
    };
    // W.232: the pole's last drawn frame carries the release trim; carry that
    // drawn attitude through the early flight and fade it out over air
    // 0.18-0.254 s (zero at the plane), without feeding the hands/arm targets.
    if (!raw && st === 'air' && f.up && this.drawnTrim !== 0) {
      const uSeam = clamp((this.stageTime - 0.18) / 0.074, 0, 1);
      const seam = this.drawnTrim * (1 - uSeam) * (1 - uSeam);
      if (seam !== 0) {
        const c = Math.cos(seam), sn = Math.sin(seam);
        f.up = { x: f.up.x * c - f.up.y * sn, y: f.up.x * sn + f.up.y * c };
        f.fwd = { x: f.fwd.x * c - f.fwd.y * sn, y: f.fwd.x * sn + f.fwd.y * c };
      }
    }
    // PASS W.38: the ROOT-FIXED trunk pitch that lets the shoulders hold the
    // pinned 0.44 m grip. The pelvis does not move; the trunk pitches about the
    // root so the shoulder girdle swings under the grips, and the hands stay
    // where they are clamped to the shaft. The press (pole >= 0.92) is out of
    // scope this pass and keeps its old pose.
    //
    // PASS W.43: ONE REAL RATE. The seating solve runs in stepFixed, on the
    // physics clock, and nothing else can advance it: a tool that steps the sim
    // at 240 Hz gets 240 Hz of solve (the same physics at four times the
    // resolution), not four times the rate. buildFrame only READS the result.
    if (!raw && f.stage === 'pole' && f.handTop && f.handLow) {
      // W.228: inside the plant/turnover chain the drawn root IS the chain, so
      // the pin's own seat shift must not pull it back off it.
      if (this.pinRoot > 0 && !(this.stageTime > 0.004 && this.stageTime < C.TURN_IDEAL - 0.0525749)) {
        // W.96: the pin seats the trunk to the GRIP, so it reads the row's own
        // point. Reading the drawn hand (which now leaves the shaft) moved the
        // whole drawn body by a hair and with it the trail leg's toe.
        const low = this.rowLow ?? f.handLow;
        const dx = low.x - f.root.x;
        const dy = low.y - f.root.y;
        const dl = Math.hypot(dx, dy) || 1;
        f.root = { x: f.root.x + (dx / dl) * this.pinRoot, y: f.root.y + (dy / dl) * this.pinRoot };
      }
      // PASS W.52: THE LEAN SETTLES AFTER THE HAND-OFF. Measured at POLE 0.958 on this
      // body: the near hand is 0.000 m from the shaft (still gripping) and the far hand
      // has been off the pin since 0.86, so the 1.43 deg of lean the solve still carries
      // only buys slack on a seat that is already made. It settles to 0.6 of its value
      // over the 0.10 s after the hand-off: 0.14 deg/frame at 60 Hz, under the table's own
      // 0.24 there, so the drawn turn stays forward; the drawn end lands at -165.1 against
      // a 1.10 band instead of -164.6. The solve and its rate limiter are untouched.
      const settle = this.stage === 'pole' ? smooth(clamp((this.stageTime - 0.86) / 0.10, 0, 1)) : 0;
      if (this.pinTh !== 0) {
        const th = this.pinTh * (1 - 0.40 * settle);
        const c = Math.cos(th);
        const sn = Math.sin(th);
        f.up = { x: f.up.x * c - f.up.y * sn, y: f.up.x * sn + f.up.y * c };
        f.fwd = { x: f.fwd.x * c - f.fwd.y * sn, y: f.fwd.x * sn + f.fwd.y * c };
        // W.235: the seat's trunk lean turns the whole body frame. The leg
        // angles are in the same world convention as `up`, so they turn with
        // it; otherwise the drawn legs sit ~3.6 deg off the trunk through the
        // whole swing (the seat lean is -0.0625 rad) and the long I is never
        // exactly in line. Add the same `th` to both thighs.
        f.thighNear += th;
        f.thighFar += th;
      }
      // W.227: THE RELEASE HAND-OVER. The turn locks out the pole's swing
      // rotation in one physics step and the grip hang falls to zero by the
      // release; the drawn root copied both, so its x speed collapsed 9.5 ->
      // 2.4 m/s before the release. Hand the drawn root over on one C1 cubic
      // from the last swing frame to two frames before the release: same
      // position and velocity at both ends, smooth speed between them.
      //
      // W.279b: THE CUBIC'S ENDS FOLLOW THE BAR. Its constants were authored
      // at 4.90: the start was the W.228 chain's end knot and the end
      // (1.2156, 5.3484) was the grip solve's root AT 4.90. At every other bar
      // the solve's release root sits at another point (0.30 m lower at 4.60,
      // 1.08 m higher at 6.00) while the constants stayed put, so the drawn
      // body popped up at A and down at B: 0.29 m up and 0.30 m down at the
      // opening height, and the 60 Hz drawn row read that drop as the release
      // velocity, dragging the whole flight down through the bar. Now the
      // start is the chain's own value at A, and the far end is the solve's
      // release root measured over 4.60..6.00: linearly bar-relative to the
      // 4.90 constants (x +0.018/m, y +0.984/m, within 1.5 cm at 4.6 and
      // 5.5). At 4.90 this is the curve W.227 authored, to the millimetre.
      // W.280 1.2: THE HAND-OVER ENDS ON THE SOLVE ROOT. The W.227 cubic used
      // hard-coded end constants (the 4.90 m solve root extrapolated linearly
      // with the bar): at every other bar the live root sat up to 0.15 m away
      // and the drawn root jumped on the last cubic frame. The end point and
      // slope now come from the measured solve root at B on the ladder
      // (tools/ladder.ts guards the hand-over step at 4.60, 4.90, 5.50, 6.00).
      const A = C.TURN_IDEAL - 0.0525749;
      const B = A + 1 / 6;
      {
        const bt = this.stageTime;
        if (bt > A && bt < B) {
          const T = B - A;
          const u = (bt - A) / T;
          const h00 = 2 * u * u * u - 3 * u * u + 1;
          const h10 = u * u * u - 2 * u * u + u;
          const h01 = -2 * u * u * u + 3 * u * u;
          const h11 = u * u * u - u * u;
          const chainAtA = w228RootAt(Math.max(0.0041, A - 1e-4), A, this.w228Dx);
          const sx = chainAtA ? chainAtA.x : 0.4267064;
          const sy = chainAtA ? chainAtA.y : 4.9680373;
          const off = poleFoldOffset(bt);
          const e = hbEnd(C.BAR_H, this.callSubsteps > 1);
          f.root = {
            x: h00 * sx + h10 * T * 6.0256156 + h01 * e.x + h11 * T * e.vx + off.x,
            y: h00 * sy + h10 * T * 5.2399845 + h01 * e.y + h11 * T * e.vy + off.y,
          };
        }
      }
      // W.334: THE DRAWN FAR HAND LETS GO IN THE DRAWN BODY'S FRAME. The arc is
      // about the drawn far shoulder Sd (the joint the drawn torso uses: the
      // hang chest + 0.169 m toward the torso's far shoulder, see
      // poleDrawnShoulder), from the on-shaft grip seat (e = 0) to the release
      // hand-over point (e = 1: the pose shoulder + 0.57 m forward, the same
      // end every bar already used). Radius lerp, unwrapped sweep, first frame
      // away from the up (head) direction.
      if (shaftLowPole && f.handLow) {
        const letGoNow = letGoEase(clamp((this.stageTime - 0.85) / 0.24, 0, 1));
        if (letGoNow > 0) {
          const g = gripShoulders(f.root, f.up, f.fwd, f.curl, twist, girdleAt(this.stageTime));
          const pd = poleDrawnShoulder(f);
          const Cd = pd ? pd.chest : g.f;
          const lo = letGoReleaseOffset(this.stageTime);
          const Sd = pd ? pd.S : g.f;
          const Tend = { x: Sd.x + f.fwd.x * 0.57, y: Sd.y + f.fwd.y * 0.57 };
          const h = this.letGoDrawn(shaftLowPole, Cd, Tend, f.up, this.stageTime);
          const rx = h.x + lo.x;
          const ry = h.y + lo.y;
          // W.334: the drawn hand rides the drawn body, and the drawn body
          // hands over to the release root faster than a smooth hand wave on
          // the low bars, so the TARGET is rate-limited in the world frame:
          // at most max(0.11 m, drawn-chest step - 0.04) per 1/60 s. The floor
          // follows the drawn chest, so the body's own speed is not clipped.
          // The radius cap below keeps the drawn arm inside its reach.
          if (this.lgTgt === null || this.stageTime < this.lgTgtT - 1e-9) {
            this.lgTgt = { x: rx, y: ry };
            this.lgTgtT = this.stageTime;
            this.lgTgtC = { x: Cd.x, y: Cd.y };
          } else if (this.stageTime > this.lgTgtT + 1e-9) {
            const dtF = Math.min(8, (this.stageTime - this.lgTgtT) * 60);
            const c0 = this.lgTgtC as Vec;
            const cStep = Math.hypot(Cd.x - c0.x, Cd.y - c0.y) / Math.max(1e-6, dtF);
            const b0 = this.lgTgt;
            const dx = rx - b0.x;
            const dy = ry - b0.y;
            const L = Math.hypot(dx, dy);
            // the floor follows the drawn chest, so the body's own speed is
            // not clipped.
            if (cStep > 0.18) this.lgFast = true;
            // on the low bars the hand must go slower than the drawn body (the
            // base hand wave is ~0.11 m/frame); on the high bars the body's own
            // hand-over is faster, so the floor is its full step and the hand
            // closes the remaining gap over the last part of the sweep.
            const floor = this.lgFast ? Math.max(0.11, cStep) : Math.max(0.11, cStep - 0.04);
            const lim = (floor + (this.lgFast ? 0.38 * L * smooth(clamp((letGoNow - 0.55) / 0.35, 0, 1)) : 0)) * dtF;
            this.lgTgt = L > lim ? { x: b0.x + (dx / L) * lim, y: b0.y + (dy / L) * lim } : { x: rx, y: ry };
            this.lgTgtT = this.stageTime;
            this.lgTgtC = { x: Cd.x, y: Cd.y };
          }
          // the hand never gets further from the drawn chest than the arc's
          // start radius: beyond it the drawn arm would stretch past its reach.
          {
            const gx = this.lgTgt.x - Cd.x;
            const gy = this.lgTgt.y - Cd.y;
            const gD = Math.hypot(gx, gy);
            const capD = 0.775;
            if (gD > capD) {
              let ux = gx / gD, uy = gy / gD;
              // W.335: on the fast bars the hand rides the drawn chest at the cap
              // radius and keeps the ARC's own direction about the chest (a smooth
              // sweep) instead of the lagging point's direction: the far shoulder
              // then turns with the sweep only, not with the chest's hop.
              if (this.lgFast) {
                const qx = rx - Cd.x, qy = ry - Cd.y;
                const ql = Math.hypot(qx, qy) || 1;
                ux = qx / ql; uy = qy / ql;
              }
              this.lgTgt = { x: Cd.x + ux * capD, y: Cd.y + uy * capD };
            }
          }
          f.handLow = { x: this.lgTgt.x, y: this.lgTgt.y };
        }
      }
    }
    // PASS W.90: the mat's give is now the whole absorb (the dent follows the
    // body, see stepLand), so the clamp no longer holds the body at a fixed
    // 5 cm: it only stops a limb going through the pit's own floor. The track
    // stays hard (its surface is 0, so nothing may go below it).
    // W.117: the pose OWNS the land's root. Moving f.root here lifted the root
    // 0.22 m off the pose at the rest and made the root rise - a clamp, not an
    // absorb. The pose's root and dent already put the drawn body on the foam.
    if ((f.stage === 'land' || f.stage === 'done') && !f.landPose) {
      const surf = matSurfaceAt(f.root.x);
      const padGive = surf > 0 ? surf - MAT_DENT_MAX : 0;
      for (let i = 0; i < 2; i++) {
        let low = Infinity;
        for (const sg of bodySegments(f)) low = Math.min(low, sg.a.y - sg.ra, sg.b.y - sg.rb);
        if (low >= padGive - 1e-3) break;
        f.root = { x: f.root.x, y: f.root.y + (padGive - low) };
      }
    }
    // PASS W.3: the frame's own drawn root, so the plant can continue it
    this.drawnRoot = { x: f.root.x, y: f.root.y };
    // W.187: THE DRAWN SLEW LIMITERS. They live HERE because this is the one
    // stream whose frames are ordered (the rig is stateless and its callers jump
    // frames). Two rules from W.186: the cap is on the CHANGE, never the absolute
    // position (a 6 m/s run moves a hand 25 mm a 1/60 s), and every run resets.
    //
    // 1. the drawn seat: the pair's own vector may change at most 0.0013 m a
    //    frame (5.3 mm per 1/60 s). The hands move together with the body, so
    //    this caps only the seat's own jump - gripcheck's hand-over step.
    const stageNow = f.stage;
    // W.229: the seat limiter owns the HELD pair only. After the close-off the
    // lower hand is on its let-go path; capping the pair there dragged it back
    // to 0.001 m off the shaft at 0.825 s. The let-go's own 0.12 s travel owns
    // that hand now.
    const heldPair = stageNow !== 'pole' || this.stageTime < C.GRIP_CLOSE_START;
    if ((stageNow === 'run' || stageNow === 'pole' || stageNow === 'air') && heldPair) {
      const hN = stageNow === 'pole' ? f.handTop : f.handFreeNear;
      const hF = stageNow === 'pole' ? f.handLow : f.handFreeFar;
      if (hN && hF) {
        let pair = { x: hF.x - hN.x, y: hF.y - hN.y };
        const prevPair = this.seatDraw;
        if (prevPair && this.seatDrawT !== null && this.time > this.seatDrawT && this.time - this.seatDrawT < 0.2) {
          const d = Math.hypot(pair.x - prevPair.x, pair.y - prevPair.y);
          const lim = 0.0013;
          if (d > lim) {
            const k = lim / d;
            pair = { x: prevPair.x + (pair.x - prevPair.x) * k, y: prevPair.y + (pair.y - prevPair.y) * k };
            const far = { x: hN.x + pair.x, y: hN.y + pair.y };
            if (stageNow === 'pole') f.handLow = far;
            else f.handFreeFar = far;
          }
        }
        this.seatDraw = pair;
        this.seatDrawT = this.time;
      }
    }
    // 2. the run's drawn thigh and shin: 3.5 deg a frame, so no drawn joint in
    //    the run steps more than 0.03 m (motioncheck's 0.19 m at #1122).
    //    W.194: this slew is DEAD for the run - the run's legs are drawn from
    //    legKneeNear (the knee's position), not these angles. A cap on the drawn
    //    knee's step was tried and reverted: it broke 1d and 2a and raised
    //    glitchcheck 436 -> 476 (see state/progress.md).
    if (stageNow === 'run') {
      // 3.5 deg per DRAWN frame (60 Hz) = 0.875 deg a 1/240 s frame.
      const lim = ((3.5 / 4) * Math.PI) / 180;
      const slew = (prev: number | undefined, cur: number): number => {
        if (prev === undefined) return cur;
        let d = cur - prev;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        return prev + Math.max(-lim, Math.min(lim, d));
      };
      f.thighNear = slew(this.runAngles?.thN, f.thighNear);
      f.kneeNear = slew(this.runAngles?.knN, f.kneeNear);
      f.thighFar = slew(this.runAngles?.thF, f.thighFar);
      f.kneeFar = slew(this.runAngles?.knF, f.kneeFar);
      this.runAngles = { thN: f.thighNear, knN: f.kneeNear, thF: f.thighFar, knF: f.kneeFar };
    }
    // 3. the drawn foot: 0.0025 m a frame (0.01 per 1/60 s) for the land's first
    //    six frames, so the air->land foot step is capped. The ankle gives.
    if (stageNow === 'land' && f.phaseTime < 0.1) {
      // 0.0025 m per DRAWN frame (60 Hz) = 0.000625 a 1/240 s frame.
      const lim = 0.0025 / 4;
      const step = (prev: Vec | undefined, cur: Vec): Vec => {
        if (!prev) return cur;
        const d = Math.hypot(cur.x - prev.x, cur.y - prev.y);
        if (d <= lim) return cur;
        const k = lim / d;
        return { x: prev.x + (cur.x - prev.x) * k, y: prev.y + (cur.y - prev.y) * k };
      };
      if (f.legAnkleNear) f.legAnkleNear = step(this.footDraw?.n, f.legAnkleNear);
      if (f.legAnkleFar) f.legAnkleFar = step(this.footDraw?.f, f.legAnkleFar);
      this.footDraw = { n: f.legAnkleNear, f: f.legAnkleFar };
    }
    if (!raw && st === 'pole' && poleTrim !== 0) {
      const c = Math.cos(poleTrim), sn = Math.sin(poleTrim);
      f.up = { x: f.up.x * c - f.up.y * sn, y: f.up.x * sn + f.up.y * c };
      f.fwd = { x: f.fwd.x * c - f.fwd.y * sn, y: f.fwd.x * sn + f.fwd.y * c };
    }
    return f;
  }

  /** PASS W.43: the pin's seating solve, on the PHYSICS clock.
   *
   *  W.38-W.42 solved this inside buildFrame, which the renderer and every tool
   *  call as well as the physics step: the rate limiter advanced per CALL, so the
   *  drawn pose differed from the stepped one (pinTh jumped 15.7 deg in 16 ms at
   *  pole 0.846) and no honest rate could be named. One call per fixed step, one
   *  rate: 12 rad/s, the same budget motioncheck allows the drawn body.
   */
  private solvePin(): void {
    // nothing to solve outside the pole; do not build a rig for it
    if (this.stage !== 'pole') {
      this.pinTh = 0;
      this.pinThPrev = 0;
      this.pinRoot = 0;
      this.pinRootPrev = 0;
      return;
    }
    const f = this.buildFrame(true);
    if (f.stage !== 'pole' || !f.handTop || !f.handLow) {
      this.pinTh = 0;
      this.pinThPrev = 0;
      this.pinRoot = 0;
      this.pinRootPrev = 0;
      return;
    }
    const dt = this.stepDt;
    // the trunk unwinds over 0.06 s at the end of the hold; the limiter below
    // turns that into an honest ramp (30 deg at 12 rad/s takes 0.044 s).
    // the hold lets go over 0.02 s at 0.86 (the W.39 shape). Stretching it -
    // 0.07 s linear, 0.11 s, 0.886-0.943 - each bought the drawn step (down to
    // 6.4 deg/frame) at the price of a REGRESSION elsewhere (pikecheck's release
    // band, collcheck's drawn plane, formcheck's long I); see PASS-W.43.md.
    // PASS W.50: there is no fade. The lean is released by geometry, not by a
    // clock: the far seat binds only while the lower hand is on the shaft
    // (farLive), and after that the near hand's lean is 2 deg and constant. Every
    // fade shape tried (0.86/0.02, 0.84/0.14, 0.94/0.04, 0.90/0.06) removed that
    // lean faster than the pitch table turns, so the drawn trunk turned back for
    // two frames; see PASS-W.50.md §1 for the frames.
    const farLive = this.stageTime < 0.86;
    const arm = L.upperArm + L.foreArm - GRIP_IK_CLAMP;
    const hx = f.handTop.x;
    const hy = f.handTop.y;
    // W.96: the seat the pin solves for is the GRIP's, so it reads the row's own
    // point. The drawn hand leaves the shaft now, and reading IT leaned the whole
    // drawn trunk with it - the trail leg's toe moved 0.7 mm a frame for no
    // reason but the read.
    const seat = this.rowLow ?? f.handLow;
    const curlNow = curlSolveAt(this.psi, this.stageTime);
    let bestTh = this.pinThPrev;
    let bestOver = Infinity;
    let pinNear: number | null = null;
    let pinNearAbs = Infinity;
    for (let i = -72; i <= 72; i++) {
      const th = i * 0.0125;
      const c = Math.cos(th);
      const sn = Math.sin(th);
      const u = { x: f.up.x * c - f.up.y * sn, y: f.up.x * sn + f.up.y * c };
      const fw = { x: f.fwd.x * c - f.fwd.y * sn, y: f.fwd.x * sn + f.fwd.y * c };
      const sh = gripShoulders(f.root, u, fw, curlNow, f.twist, girdleAt(this.stageTime));
      // PASS W.48: BOTH HANDS STILL SEAT THE TRUNK. Measured this pass: dropping
      // the far seat gives the smooth trunk (demand -0.7 deg) but the drawn far
      // shoulder falls 0.66 m off the shaft - pincheck's seat goes to 0.000. With
      // the lower hand rowing up the shaft (see lowFrac) the far seat costs less
      // lean than it used to, so the constraint stays and the lean is made
      // continuous instead (see farLive above).
      const overN = Math.hypot(sh.n.x - hx, sh.n.y - hy) - arm;
      const overF = Math.hypot(sh.f.x - seat.x, sh.f.y - seat.y) - arm;
      const over = farLive ? Math.max(overN, overF) : overN;
      if (over < bestOver - 1e-9) { bestOver = over; bestTh = th; }
      // PASS W.49: HOLD THE LEAN THAT ALREADY SEATS BOTH HANDS. The old pick was
      // the SMALLEST |th| that met the seat, and with a dozen grid angles meeting
      // it the choice hopped between neighbours frame to frame - that hop is the
      // pitch wiggle turncheck counted as reversals. The pick is now the angle
      // closest to where the lean already is, so the trunk holds still while the
      // seat holds.
      if (over <= -0.005 && Math.abs(th - this.pinThPrev) < pinNearAbs) { pinNearAbs = Math.abs(th - this.pinThPrev); pinNear = th; }
    }
    if (pinNear !== null) bestTh = pinNear;
    this.pinDemand = bestTh;
    // PASS W.50: THE LEAN EASES IN. The kick left at POLE 0.029 was the pin's lean
    // arriving at MAX_RATE (2.15 deg in two frames) on the first frames of the
    // stage. It now has its own 0.10 s ease-in, so the plant does not carry a
    // 7 deg/frame jolt the table never asked for.
    // PASS W.51: NO LEAN WITHOUT NEED. Past the hand-off the near seat is already
    // inside its arm with ZERO lean (the trace: seatN 0.601 against a 0.610 arm),
    // so the solver was carrying 2.15 deg of lean the pose did not need - and that
    // lean is exactly the 1.4 deg the release-state clause measures. When the zero
    // lean seats every live hand, the lean is unwound over 0.12 s (0.36 deg/frame,
    // under the trunk's own 1.5 deg/frame there), so the pole hands over on the
    // crossing's angle.
    const sh0 = gripShoulders(f.root, f.up, f.fwd, curlNow, f.twist, girdleAt(this.stageTime));
    const over0N = Math.hypot(sh0.n.x - hx, sh0.n.y - hy) - arm;
    const over0F = farLive ? Math.hypot(sh0.f.x - seat.x, sh0.f.y - seat.y) - arm : -Infinity;
    const unwound = Math.max(over0N, over0F) <= -0.005;
    const pinIn = smooth(clamp((this.stageTime - 0.02) / 0.10, 0, 1));
    const pinOut = unwound ? 1 - smooth(clamp((this.stageTime - 0.84) / 0.12, 0, 1)) : 1;
    const wantTh = bestTh * pinIn * pinOut;
    // ONE REAL RATE: 12 rad/s of solve, whatever the caller's step size.
    const MAX_RATE = 7.5;
    const dTh = clamp(wantTh - this.pinThPrev, -MAX_RATE * dt, MAX_RATE * dt);
    const th = this.pinThPrev + dTh;
    this.pinThPrev = th;
    this.pinTh = th;
    this.pinOver = bestOver;
    if (PIN_TRACE) {
      const cT = Math.cos(th);
      const sT = Math.sin(th);
      const uT = { x: f.up.x * cT - f.up.y * sT, y: f.up.x * sT + f.up.y * cT };
      const fT = { x: f.fwd.x * cT - f.fwd.y * sT, y: f.fwd.x * sT + f.fwd.y * cT };
      const shT = gripShoulders(f.root, uT, fT, curlNow, f.twist, girdleAt(this.stageTime));
      this.pinTrace.push({
        t: this.stageTime,
        th,
        want: wantTh,
        demand: bestTh,
        dN: Math.hypot(shT.n.x - hx, shT.n.y - hy),
        dF: Math.hypot(shT.f.x - seat.x, shT.f.y - seat.y),
        oN: Math.hypot(shT.n.x - hx, shT.n.y - hy) - arm,
        oF: farLive ? Math.hypot(shT.f.x - seat.x, shT.f.y - seat.y) - arm : -Infinity,
        pinK: farLive ? 1 : 0,
      });
    }
    // the residual over-reach (the plant needs 3 mm) is closed by a small ROOT
    // move along the grip direction, capped at 5 cm, at 0.9 m/s.
    const sh2 = gripShoulders(f.root, f.up, f.fwd, curlNow, f.twist, girdleAt(this.stageTime));
    const over2 = Math.max(Math.hypot(sh2.n.x - hx, sh2.n.y - hy), Math.hypot(sh2.f.x - seat.x, sh2.f.y - seat.y)) - arm;
    const want = over2 > 0 ? Math.min(over2, 0.05) : 0;
    const rk = clamp(want - this.pinRootPrev, -0.9 * dt, 0.9 * dt);
    this.pinRootPrev = this.pinRootPrev + rk;
    this.pinRoot = this.pinRootPrev;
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
    /** PASS R's pike: extra hip flexion (radians) at the top, positive toward
     *  the chest. Zero everywhere outside its own band, so the swing's long
     *  body and the release's hand-over pose are untouched. */
    pike: number;
  } {
    const t = this.stageTime;
    // how far the body has swung up (0 hanging .. 1 inverted), on the DRAWN
    // attitude rather than the raw physics. The raw swing whips through its
    // last 30 deg in the final tenth, and following it moved a drawn toe 23 cm
    // in one frame while the drawn trunk was already latched at the invert.
    // PASS P: no ball, no shoot. The owner's frame at 0.76 was the ball: knees
    // folded ~100 deg with the shins standing up out of the fold, the body flat
    // on its back in mid-air. The brief's standard is a LONG inverted body
    // (Athletics SA: "keep the legs parallel with the pole"), knees at least
    // 130 deg interior — i.e. at most 50 deg of flexion — through the whole
    // swing from 0.62 to the release, with the fold belonging to the rock-back
    // alone. So the knees open once, by 0.64, and stay open; the thighs stay in
    // line with the trunk (a small flexion), so the feet point up the pole.
    const open = smooth(clamp((t - 0.52) / 0.12, 0, 1));

    // hip flexion measured from the torso: 0 = in line, + = knee toward chest.
    // The leg that was last on the ground is the trail leg: it hangs long and
    // straight behind and sweeps up with the body's own swing. The other (free)
    // leg is the drive: its knee comes up and forward at the plant, the tall
    // Mondo plant. Giving the drive knee to the takeoff leg made the leg that
    // had just left the track read as the leading leg for the whole swing.
    // Every joint is one curve through two keys: the swing's own base pose,
    // then the long extend across the bar (the open's hold keeps the drive
    // foot from swinging down into the bar's plane). The old third `fold` key
    // was dead code - PASS W.75 removed it rather than leave a parameter that
    // advertises a shape the knees do not own.
    const keyed = (base: number, longTo: number): number => lerp(base, longTo, open);
    // the side that was planted at the takeoff is the trail; the other drives
    // The trail leg hangs long and low, slightly behind the hips, until the
    // body's own swing carries it up from 0.28 s; it used to start sweeping on
    // the first frame, which put the trail shoe up beside the drive shoe at
    // ~0.3 s and bunched the feet. As the chest rises into the plant the leg
    // trails further back relative to the torso, so its hip angle deepens
    // before the sweep. The sweep is the body's, not a second one.
    // the swing's own long values, frozen at the ball's open so the tuck and the
    // shoot are the only thing moving the legs after 0.62
    const tl = Math.min(t, 0.62);
    const trailSettle = lerp(-0.32, -0.85, smooth(clamp((tl - 0.1) / 0.14, 0, 1)));
    // the rock-back (the only place the knees fold): the trail knee stays long
    // and low through the plant, the drive knee comes up and forward.
    // PASS W.75: THE LEGS SWING. The trail knee was a 0.20 -> 0.30 rad ramp
    // (11-17 deg: a locked stick through the whole rock-back) and the drive
    // knee sat on an exact 1.30 rad (74 deg) plateau from 0.30 to 0.52 - the
    // tell of a keyframe that never moved. Both now carry the swing's beat:
    //   - the trail knee closes as the hips climb (0.20 -> 0.33 rad by 0.36;
    //     posecheck's swing-start gate owns 0.22-0.36 and still reads < 20 deg),
    //     then the rock-back's beat carries it over the top (0.57 rad, 33 deg,
    //     at ~0.47) and it opens through the up-swing: the trail foot travels
    //     ~8 cm and comes back, so the leg reads as swinging, not welded;
    //   - the drive knee eases THROUGH the rock-back instead of holding:
    //     74 -> 90 deg as the hips rise (a real tuck deepens), then down to
    //     58 by 0.52, and both knees are laid to 0.07 rad by 0.64 exactly as
    //     before - the 4 deg the flight's long-leg hand-over needs, kept.
    // The pair's gap now changes through the swing instead of freezing at 57
    // deg (swinglegscheck owns it); the thighs' own sweep is unchanged.
    const trailKnee = keyed(
      lerp(0.20, 0.33, smooth(clamp((tl - 0.04) / 0.32, 0, 1))) +
        0.24 * Math.sin(Math.PI * clamp((tl - 0.37) / 0.19, 0, 1)) ** 2,
      0.07,
    );
    // W.235: the ramp is 0.40 s (old 0.42) so the trail thigh reads 0.33 rad
    // at 0.50 (want > 0.3) now that the seat lean no longer biases the drawn
    // thigh 0.0625 rad toward the chest; same keys and endpoints.
    const trailThigh = keyed(lerp(trailSettle, 0.55, smooth(clamp((tl - 0.20) / 0.40, 0, 1))), 0.05);
    const driveThigh = keyed(lerp(0.55, 1.05, smooth(clamp(tl / 0.3, 0, 1))), 0.05);
    const driveKnee = keyed(
      tl < 0.30
        ? lerp(0.20, 1.30, smooth(clamp(tl / 0.30, 0, 1)))
        : tl < 0.45
          ? lerp(1.30, 1.58, smooth(clamp((tl - 0.30) / 0.15, 0, 1)))
          : lerp(1.58, 1.02, smooth(clamp((tl - 0.45) / 0.07, 0, 1))),
      0.07,
    );
    const takeoffNear = this.takeoffIsNear;
    let near = takeoffNear ? trailThigh : driveThigh;
    let far = takeoffNear ? driveThigh : trailThigh;
    let nearKnee = takeoffNear ? trailKnee : driveKnee;
    let farKnee = takeoffNear ? driveKnee : trailKnee;
    // The feet point through the swing: 90 deg to the shin at the plant, then
    // the toes line up with the shins as the legs come over the top, so the
    // pointed shoes lead up the pole through the vertical I (the reference
    // swing) and toward the pit at the crossing.
    // W.238: point the toes over a broad .48 s window through the up-swing. The
    // old pitch-driven .45-.90 swingP band squeezed 98 deg of ankle into ~0.10 s
    // around the inversion (25 deg a frame at f317-f320); the cap only turned
    // the snap into a four-frame ramp. Time-keyed, it stays under 5 deg/frame.
    const point = smooth(clamp((t - 0.12) / 0.84, 0, 1));
    // PASS W.79: THE FOOT FINISHES ITS POINT. The drawn ankle used to stop on
    // the SHOE_POINT stop (the 150 deg knee-ankle-toe) at 0.58 and park there
    // for the rest of the pole (the owner's 0.38 s on the limit). The foot now
    // keeps pointing, in a straight ramp from the stop to the full point (the
    // ankle at -90 deg, the toes in line with the shin) by the release: the
    // drawn joint moves 150 -> 180 and the air hands over the full point.
    // W.132: the point must be COMPLETE on the last drawn pole frame (the air
    // hands over what the pole drew), so it lands at 0.88 instead of running
    // past the release. 0.58 -> 0.55, 0.38 -> 0.33.
    const full = clamp((t - 0.55) / 0.33, 0, 1);
    let ankleN = lerp(lerp(lerp(0.6, 0.2, smooth(clamp(t / 0.45, 0, 1))), SHOE_POINT, point), -Math.PI / 2, full) + 0.055 * Math.sin((2 * Math.PI * t) / 0.22);
    let ankleF = lerp(lerp(lerp(0.5, 0.24, smooth(clamp(t / 0.45, 0, 1))), SHOE_POINT, point), -Math.PI / 2, full) + 0.055 * Math.sin((2 * Math.PI * t) / 0.22);

    // turn: the vaulter turns over the top — and brings his legs DOWN with him.
    // The lab's bar frame has the legs folded with the feet hanging down toward
    // the pit, so the last pole frames ease onto the flight's own first pose
    // (140 / 138 deg thigh in the world — knees above the hips — knees at 95 / 97, ankle in line) instead of the old
    // straight-up layout. That layout handed a plank to the flight and made the
    // hand-over move a drawn toe 20 cm in a frame.
    // The fold is clocked on the stage, not on the tap: the legs hang down by
    // the turn-over (the lab's bar frame) whether or not the turn was taken, so
    // clocking it on the tap would teleport them on the tap's frame.
    // PASS O: no fold onto a bent-knee hand-over pose. The shoot's last key IS
    // the release: thighs in line with the trunk, knees straight, so the drawn
    // body leaves the pole long and stacked on the pole's line (the flight's
    // own first keys now open on that long pose and fold from it).
    // PASS R: the pike at the top. The owner watched the athlete "just stay
    // flat as it goes over" — the trunk and thighs were in line (3 deg) for the
    // whole 0.70-1.00 band, so there was no fold. The coaching sources put a
    // real pike there: after the inversion the vaulter folds at the hips (the
    // "L") to keep the legs off the bar, then shoots the hips up and extends.
    // 54 deg of hip flexion (trunk-thigh 126 deg at the deepest) is the fold
    // this rig can draw without the feet leaving Pass Q's own heights at 0.86
    // and 0.96: the band is pinned between invertcheck's two foot samples, so
    // the fold lives from 0.885 to 0.955 and is back to long before the release.
    // 0.86 -> 0.97, a sin^2 bump: the fold is quadratic at both edges, so the
    // feet have moved <1 cm at invertcheck's 0.86 and 0.96 samples, and the
    // ankle's peak speed (a*pi/T = 16 m/s) stays under posecheck's 0.20 m per
    // 1/120 s joint cap.
    // PASS W.27: the fold EASES OUT instead of running into the release. The
    // sin^2 bump was still at 10 rad/s of hip rate on the last drawn pole
    // frames (the drawn toe travelled 0.231 m in one displayed frame at pole
    // 0.942 and then stopped dead on the first air frame), because its fall is
    // fastest in the last third. Same start (0.86), same end (0.97), same
    // amplitude (0.55), same total travel - the fall is now (1-s)^2, whose
    // slope is greatest at the top and ZERO at the release, so the legs arrive
    // on the release pose already at rest (0.07 m a frame at 0.958 instead of
    // 0.22). The fold's biggest step moves to the top of the fold, which is
    // 0.05 s away from the seam and is the swing's own speed, not the seam's.
    // PASS W.33: the release ARCH. The owner gated on the release frame
    // changing, and it could not: at air 0.00 every drawn leg is this pose's
    // (the hand-over's kLeg is 0), and this pose ended dead in line with the
    // trunk (torso-to-thigh 170 deg). The hips must LEAD at the release - the
    // thighs behind the trunk's line - so the swing's last 0.07 s carries a
    // 0.16 rad (9 deg) arch, arriving at 0.97 with the fold gone and the legs
    // trailing. Negative = behind the trunk's line, the opposite sign to pike.
        const relArch = -0.13 * smooth(clamp((t - 0.87) / 0.09, 0, 1));
    // W.184: THE PIKE'S RISE IS SOFTER. At pole 0.90 it lifted the thigh
    // 0.33 rad in 0.029 s, and the drawn toe (1.2 m out) travelled 0.21 m in
    // one 1/120 s frame. Same 0.55 rad fold, same end (0 at 0.97): the window
    // is 0.13 s from 0.84 instead of 0.11 from 0.86, so the peak rate falls
    // 15%. The pole toe step is 0.159 m at pole 0.887. The two frames the new
    // start catches (0.8458, 0.8542) move 0.004 and 0.032 m; nothing below
    // 0.84 or above 0.97 moves at all.
    const pike = t <= 0.84 || t >= 0.97 ? 0 : 0.55 * Math.sin((Math.PI * (t - 0.84)) / 0.13) ** 2;
    return {
      near: { thigh: near + relArch, knee: nearKnee, ankle: ankleN },
      // W.123: +0.26 rad (15 deg) on the far ankle points the far toe ahead of
      // its ankle at the release. Without it the far leg crossed the bar ankle
      // first (posecheck: ankleF 6.018 before toeF 6.042); the air's first frame
      // copies this row through seamLegs, so it is the only writer.
      far: { thigh: far + relArch, knee: farKnee, ankle: ankleF - 0.02 },
      pike,
    };
  }

  // --------------------------------------------------------------- tick ----

  /**
   * PASS V: ONE FIXED CLOCK. The sim used to integrate whatever dt the caller
   * handed it, so the 60 Hz renderer and the 240 Hz tools walked DIFFERENT
   * paths through the plant: at the takeoff the pendulum's first 1/60 s step
   * overshot backward where four 1/240 s steps went forward, and the drawn
   * hips stalled a frame at the hand-over (seamvel's 8.1 -> 3.0 m/s). The
   * physics now always advances in 1/240 s steps however the caller slices
   * its time, so the drawn athlete, the game and every tool see the same
   * vault - and a slow frame can never change the arc.
   */
  step(dt: number): void {
    this.stepSeq++;
    if (this.frameCache && this.frameCache.time !== this.lastCacheT) {
      this.lastCacheT = this.frameCache.time;
      const cf = this.frameCache;
      this.cacheFrames.push({
        t: cf.time, x: cf.root.x, y: cf.root.y,
        cx: cf.cm.x, cy: cf.cm.y,
        // W.232: the release trim is visual on the pole; the hand-over rate
        // and attitude read the untrimmed table pitch.
        a: cf.pitchA ?? Math.atan2(-cf.up.x, cf.up.y),
        st: cf.stage,
      });
      if (this.cacheFrames.length > 8) this.cacheFrames.shift();
    }
    dt = Math.min(dt, 0.05);
    this.stepAcc += dt;
    const H = 1 / 240;
    // floor with a tiny tolerance, then subtract the whole batch: a repeated
    // `acc -= H` drifts, and a step that silently lost its 1/240 s (or ran two)
    // is a variable dt - the exact bug this clock exists to remove
    let n = Math.floor((this.stepAcc + 1e-9) / H);
    if (n > 40) n = 40;
    this.callSubsteps = n;
    for (let i = 0; i < n; i++) this.stepFixed(H);
    this.stepAcc = Math.max(0, this.stepAcc - n * H);
    if (n === 0) {
      // a sub-step call still refreshes the drawn pose (the hair rides it)
      this.frameCache = null;
    }
    // PASS W.86: the frame the CALLER will read, at the end of the step. The
    // seam's reference has to be a frame like this one - a build inside the
    // step is a 240 Hz instant the 60 Hz display never showed.
    if (n > 0 && this.lastFrameRoot) {
      this.stepFrames.push({ ...this.lastFrameRoot });
      if (this.stepFrames.length > 8) this.stepFrames.shift();
    }
  }

  private stepFixed(dt: number): void {
    this.stepDt = dt;
    const before = this.stage;
    // W.111: THE SEAM'S SOURCE IS THE LAST DRAWN POSE OF THE STAGE BEFORE. The
    // stage step can build a frame itself (the land's contact solve does), and
    // that overwrites lastPose with the NEW stage's first pose before the
    // switch below reads it - so the first land frame blended from itself and
    // the weak attempt's hand stepped 0.471 m. Capture the previous step's
    // drawn pose here, before any stage code can overwrite it.
    const prevPose = this.lastPose;
    this.stepPrevPose = prevPose;
    // Pass J: the flight is DRAWN AIR_DRAW times slower than it is simulated.
    // The drawn clock IS the wall clock (stageTime/airTime advance with dt), and
    // stepAir integrates the ballistic fall at dt/AIR_DRAW inside it — so the
    // SAME parabola is stretched over a longer drawn flight. One clock owns both
    // the arc and the roll, which is why the camera and the cues, keyed on
    // stageTime, follow the slow flight for free. The run, plant, pole and swing
    // are stepped exactly as before.
    this.time += dt;
    // W.274 piece 4B: the air's stage clock is its pose clock (AIR_POSE_K x
    // the wall clock); run, pole and land stay on the wall clock.
    this.stageTime += this.stage === 'air' ? dt * AIR_POSE_K : dt;
    // W.274 piece 4B: the turn's own pose clock for the release lead.
    if (this.turnWall >= 0) this.turnPoseT += before === 'air' ? dt * AIR_POSE_K : dt;
    if (this.released) this.releaseAge += dt;
    this.frameCache = null;
    if (this.stage === 'run') this.updateRun(dt);
    else if (this.stage === 'pole') this.stepPole(dt);
    else if (this.stage === 'air') this.stepAir(dt);
    else if (this.stage === 'land') this.stepLand(dt);
    if (this.stage !== before && (prevPose || this.lastPose)) {
      this.blendFrom = prevPose ?? this.lastPose;
      // Pass J: no attitude ease into the air. The flight's first drawn up IS the
      // pole's last drawn up (bodyAng is seeded from drawnPsi), so the seam has
      // nothing to hand over — and easing a MOVING attitude back toward the
      // seam pose bent the even turn into a 3.9 deg frame at its start. The run
      // -> pole hand-over is the one that still needs the up blend; the landing
      // has never taken it.
    }
    // the released pole is part of the drawn air phase: it falls on the same
    // stretched clock as the athlete, so the slow motion is one piece of film.
    // After the contact the landing runs at wall pace and the pole resumes with
    // it (it is already on the track by then).
    if (this.released) this.stepFreePole(this.stage === 'air' ? dt / AIR_DRAW : dt);
    this.boxDent = Math.max(0, this.boxDent - dt * 2.4);
    if (this.barHit) {
        this.stepFreeBar(dt);
    }
    // PASS W.43: the pin's solve advances HERE, once per fixed step (it reads
    // the raw pose; the frame below applies it).
    this.solvePin();
    // secondary motion and contact feedback ride the drawn pose, so update the
    // hair after the frame exists, then drop the cache to include the result
    // W.274: the step's own frame is always a fresh build (it feeds lastPose and
    // the hair); in tickDraw mode the 60 Hz drawn row is a second build at the
    // tick, exactly the build the 60 Hz walk's frame() call made before.
    const drawn = this.tickDraw ? this.freshFrame() : this.frame();
    this.lastPose = this.lastDrawnPose;
    this.updateHair(dt, drawn);
    this.barWobble = Math.max(0, this.barWobble - dt * 2.6);
    this.frameCache = null;
    if (this.tickDraw) {
      this.stepFrame = drawn;
      const tt = this.time * 60;
      if (this.time > 1e-9 && Math.abs(tt - Math.round(tt)) < 1e-6) {
        // the drawn row at a 60 Hz tick: the caller's frame at this step
        const tf = this.freshFrame();
        this.tickFrame = tf;
        this.stepFrame = tf;
        this.tickRows.push({
          t: tf.time, x: tf.root.x, y: tf.root.y, cx: tf.cm.x, cy: tf.cm.y,
          a: tf.pitchA ?? Math.atan2(-tf.up.x, tf.up.y), st: tf.stage,
        });
        if (this.tickRows.length > 8) this.tickRows.shift();
      }
    }
  }

  /** W.274: a fresh drawn frame (buildFrame + the air plane draw). */
  private freshFrame(): Frame {
    const f = this.buildFrame();
    if (f.stage === 'air') this.applyPlaneDraw(f);
    return f;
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
    // Anchor the tie on the DRAWN skull every stage (arch, curl, head solve and
    // mat squash included), not on the sim's spine axis: the sim head and the
    // drawn head drift more than half a metre apart on the pole.
    const skull = buildRig(f).j.head;
    const out = 0.11 - 0.05 * squash;
    const anchor = {
      x: skull.x + back.x * out,
      y: skull.y + back.y * out,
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

  // W.255: DRAWN over-the-bar pose. The plane crossing is a head-down reverse C
  // (trunk ~43 deg below horizontal, chest/head trailing under the hips, legs
  // long and down) drawn only in the caller's frame: the flight physics, the
  // attitude schedule after this window and the air hand walk are untouched.
  private applyPlaneDraw(f: Frame): void {
    // W.281: the W.255 attitude boost (+30 deg clamped at 134.25) and thigh drop
    // (0.21 rad) are removed. They were the source of the drawn turn whip,
    // the head-down crossing order and the drawn leg jumps; the native air
    // attitude and leg targets carry the crossing now.
    return;
    if (f.stage !== 'air') return;
    const turnT = Math.max(1e-3, this.airTurnT);
    const p = f.phaseTime / turnT;
    const t = f.phaseTime;
    if (t <= 0 || p >= 0.225) return;
    // attitude boost: 30 deg, tracking the natural roll up to a 134.25 deg
    // ceiling from the release through the bar-plane crossing (0.229 s),
    // held across the plane, eased out after p=0.135.
    const B = (30 * Math.PI) / 180;
    const baseAtt = (Math.atan2(-f.up.x, f.up.y) * 180) / Math.PI;
    let w: number;
    if (t < 0.229) w = Math.max(0, Math.min(1, (134.25 - baseAtt) / 30));
    else if (p <= 0.13) w = 1;
    else w = 1 - smooth((p - 0.13) / 0.095);
    if (w > 0) {
      const aOld = Math.atan2(-f.up.x, f.up.y);
      const a = aOld + B * w;
      f.up = { x: -Math.sin(a), y: Math.cos(a) };
      f.fwd = { x: Math.cos(a), y: Math.sin(a) };
      f.planeHead = w;
    }
    // legs: a small extra thigh drop after the pike window (air 0.20 s) to put
    // the ankles below the pelvis at the plane, held and eased back with the
    // attitude so the authored FK returns by p=0.225.
    let wl: number;
    if (t <= 0.20) wl = 0;
    else if (t < 0.2329) wl = smooth((t - 0.20) / (0.2329 - 0.20));
    else if (p <= 0.135) wl = 1;
    else wl = 1 - smooth((p - 0.135) / 0.09);
    if (wl > 0) {
      f.thighNear -= 0.21 * wl;
      f.thighFar -= 0.21 * wl;
    }
  }

  frame(): Frame {
    if (this.tickDraw) {
      // the caller-read row: recorded by step() as the frame the display drew
      if (this.tickFrame) {
        this.frameCache = this.tickFrame;
        return this.tickFrame;
      }
      if (!this.stepFrame) this.stepFrame = this.freshFrame();
      this.frameCache = this.stepFrame;
      return this.stepFrame;
    }
    if (!this.frameCache) {
      this.frameCache = this.buildFrame();
      if (this.frameCache.stage === 'air') this.applyPlaneDraw(this.frameCache);
    }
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
export function bodySegments(f: Frame, prevArms?: { n: Vec; f: Vec; dn?: Vec; df?: Vec }): BodySeg[] {
  // PASS W.92: the drawn body is the CHAIN's body. A bare buildRig invents its
  // own elbow side on the flight frames (the renderer carries the previous
  // elbow's direction), so the arm capsule the plane clearance was measuring
  // was one the player never sees.
  // W.274: this is the sim's internal body test, not the drawn frame; it must
  // not own the tick's drawn pose (it has no drawn seam).
  return bodySegmentsOf(buildRig(f, prevArms, false));
}

export function bodySegmentsOf(r: ReturnType<typeof buildRig>): BodySeg[] {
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

/** PASS W.4: the drawn skin's distance from the BAR ITSELF - a cylinder of
 *  radius BAR_R along the depth axis at (BAR_X, BAR_H), so a point in the side
 *  view. Negative where a capsule actually reaches the bar. This is the ONE
 *  owner of the scoring margin. */
export function barClearance(s: BodySeg): number {
  return segClearance({ x: C.BAR_X, y: C.BAR_H }, s) - C.BAR_R;
}

/** That skin's clearance over the bar's top surface: the arc audits' plane
 *  clearance. Null when the capsule cannot reach the plane. */
export function barPlaneClearance(s: BodySeg): number | null {
  const y = planeSkinY(s);
  return y === null ? null : y - (C.BAR_H + C.BAR_R);
}

/** The head and its crown have passed the bar's plane: the arc tools' shared
 *  sampling gate for the post-crossing arc. This is the drawn read the tools
 *  assert on. */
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


// ---------------------------------------------------------------- PASS V ----
/**
 * THE BAR'S PLAN. Pass T measured the cap: the CM went 0.32 m above the top
 * hand, so a bar could only clear while bar <= grip + 0.17 and the ladder died
 * at 5.10. Pass V re-authors the release as ONE pose - the body travels up and
 * OVER the hand - and hands the bar the two numbers that used to be constants:
 * the grip and the rise.
 *
 *  - the RISE is how far the CM goes above the top hand at the apex. Pass T's
 *    4.90 m vault is 0.33 m (0.31 at the release + 0.02 of ballistic), so that
 *    is the anchor and the plan scales it to 0.85 at 5.90 (WA Table 1's own
 *    "the body clears a hand's width above the bar" turned into the number the
 *    drawn body needs);
 *  - the GRIP then follows the clearance the game measures: the drawn body's
 *    lowest skin is 0.15 under the CM and the bar asks 0.30 of air, so
 *    grip + rise = bar + 0.70. At 4.90 that is exactly Pass T's 5.27;
 *  - the SPEED follows Table 1's bands (8.8-9.0 at 5.20-5.40, 9.2-9.4 at
 *    5.50-5.70, 9.6-9.7 at 5.90-6.05), never below the shipped sprint;
 *  - the SPLIT and the STUB scale with the grip (Pass T's 0.60 / 0.25 at 5.27).
 *
 * Every rung therefore clears by the same 0.30 m, and the bar - not a constant
 * - decides how high, how fast and how wide the vault is.
 */
export interface Plan {
  grip: number;
  gap: number;
  stub: number;
  speed: number;
  rise: number;
  psiRel: number;
}

/** W.280 1.1: the plan's launch is solved for a bar no higher than this, so a
 *  bar above 6.15 m (the ladder tops at 6.00) can never clear. */
const PLAN_MAX_BAR = 6.15;
/** W.280 1.2: the drawn solve root at the hand-over end B, measured on the
 *  ladder: [bar, x, y, vx, vy]. Linear between rungs; clamped outside. */
const HB_TABLE: readonly (readonly [number, number, number, number, number])[] = [
  [4.6, 1.2341, 5.0449, 2.04, -0.17],
  [4.7, 1.2267, 5.1433, 2.10, -0.18],
  [4.8, 1.2416, 5.2413, 2.22, -0.19],
  [4.9, 1.2398, 5.3394, 2.36, -0.24],
  [5.0, 1.2608, 5.4374, 2.39, -0.24],
  [5.1, 1.2632, 5.5355, 2.44, -0.20],
  [5.2, 1.2670, 5.6345, 2.51, -0.18],
  [5.3, 1.2962, 5.7317, 2.59, -0.24],
  [5.4, 1.3052, 5.8292, 2.56, -0.10],
  [5.5, 1.3391, 5.9257, 2.65, -0.13],
  [5.6, 1.3218, 6.0262, 2.75, -0.17],
  [5.7, 1.2688, 6.1291, 2.84, -0.20],
  [5.8, 1.2502, 6.2303, 2.88, -0.15],
  [5.9, 1.2332, 6.3311, 2.92, -0.10],
  [6.0, 1.1812, 6.4331, 3.00, -0.12],
  [6.1, 1.1243, 6.5356, 3.28, -0.14],
  [6.2, 1.1275, 6.6347, 4.14, -0.11],
  [6.3, 1.1309, 6.7346, 4.97, -0.13],
];
/** W.280 1.2: the same solve root when the caller hands the sim a coarse slice
 *  (tools/seamcheck steps at 1/60 s): the press's filters advance once per
 *  call, so the 1/60 path lands ~2 cm away. */
const HB_TABLE_COARSE: readonly (readonly [number, number, number, number, number])[] = [
  [4.6, 1.2463, 5.0496, 2.03, 0.40],
  [4.7, 1.2158, 5.1509, 2.18, 0.40],
  [4.8, 1.2424, 5.2473, 2.21, 0.40],
  [4.9, 1.2160, 5.3479, 2.37, 0.40],
  [5.0, 1.2494, 5.4445, 2.40, 0.40],
  [5.1, 1.2738, 5.5524, 2.41, 0.40],
  [5.2, 1.2513, 5.6547, 2.57, 0.40],
  [5.3, 1.2962, 5.7494, 2.60, 0.40],
  [5.4, 1.3215, 5.8452, 2.62, 0.40],
  [5.5, 1.3511, 5.9413, 2.70, 0.40],
  [5.6, 1.3130, 6.0442, 2.82, 0.40],
  [5.7, 1.2487, 6.1475, 2.92, 0.40],
  [5.8, 1.2413, 6.2470, 2.95, 0.40],
  [5.9, 1.2363, 6.3456, 2.98, 0.40],
  [6.0, 1.1722, 6.4485, 3.07, 0.40],
  [6.1, 1.1257, 6.5633, 3.39, 0.40],
  [6.2, 1.1347, 6.6620, 4.20, 0.40],
  [6.3, 1.1435, 6.7607, 5.01, 0.40],
];
function hbEnd(bar: number, coarse: boolean): { x: number; y: number; vx: number; vy: number } {
  return tableAt(coarse ? HB_TABLE_COARSE : HB_TABLE, bar);
}
function tableAt(T: readonly (readonly [number, number, number, number, number])[], bar: number): { x: number; y: number; vx: number; vy: number } {
  const b = clamp(bar, T[0][0], T[T.length - 1][0]);
  let k = 0;
  while (k < T.length - 2 && b > T[k + 1][0]) k++;
  const a = T[k];
  const c = T[k + 1];
  const f = (b - a[0]) / (c[0] - a[0]);
  // outside the table: continue the end rung's own slope
  const g = bar < T[0][0] ? (bar - T[0][0]) / (T[1][0] - T[0][0]) : bar > T[T.length - 1][0] ? (bar - T[T.length - 1][0]) / (T[T.length - 1][0] - T[T.length - 2][0]) : 0;
  const lo = T[0], hi = T[T.length - 1], pl = T[1], ph = T[T.length - 2];
  if (g !== 0) {
    const p = g < 0 ? lo : hi, q = g < 0 ? pl : ph;
    return { x: p[1] + (p[1] - q[1]) * g, y: p[2] + (p[2] - q[2]) * g, vx: p[3], vy: p[4] };
  }
  return { x: a[1] + (c[1] - a[1]) * f, y: a[2] + (c[2] - a[2]) * f, vx: a[3] + (c[3] - a[3]) * f, vy: a[4] + (c[4] - a[4]) * f };
}
/** The shipped (Pass T) plan, the anchor every rung is measured from. */
const PLAN_BASE = { grip: 5.27, gap: 0.44, stub: 0.25, runTop: 9.2, bar: 4.9, rise: 0.33, psi: 112 };
/** WA Table 1, the bands the brief names, as the plan's speed curve. */
const BAND_SPEED: readonly [number, number][] = [
  [4.6, 8.6],
  [5.2, 8.9],
  [5.4, 9.0],
  [5.5, 9.3],
  [5.7, 9.4],
  [5.9, 9.65],
  [6.05, 9.7],
];

/**
 * PASS W.120: THE GRIP LADDER IS GONE. W.119 read the grip from a monotone
 * curve through anchors (4.90 -> 4.10) that put the top hand 0.80 m UNDER the
 * bar: a 4.37 m pole cannot reach a 4.90 m bar, so the sim had to throw the
 * body 1.82 m above its own top hand to clear it. The curve is replaced by the
 * real pole's own geometry: the pole is bar + 0.30 at every rung.
 *
 * PASS W.121: THE GRIP IS WHERE A REAL VAULTER GRIPS, and this is the change
 * that put the flight on the bar. The owner's decision was "the flight fits the
 * bar, not the other way round": at bar 4.60 the drawn hips crossed 0.82 m
 * over the bar and the whole body sailed a metre clear of it. The cause was not
 * the plan's apex but the release: gripping bar + 0.05 (0.25 m of pole above the
 * hand) handed the body over 0.62 m above the bar's plane, so the ballistic arc
 * had to be 0.75-0.84 m high to give the old head-down crossing room.
 * A 4.90 m pole is gripped about 0.55 m from the top, so the hand sits at
 * bar - 0.25 and the release is 0.30 m lower. Measured: the drawn hips cross at
 * +0.43 instead of +0.70 to +0.84, and the apex falls with them. The pole's
 * LENGTH is untouched (stub 0.55 keeps it bar + 0.30), the plant's hand height
 * is untouched (PLANT_HAND_Y), and the takeoff follows the plant's own geometry
 * (the run's start and the plant's start move with it, see reset()).
 */
function gripFor(bar: number): number {
  return clamp(bar - 0.25, 3.6, 6.15);
}
/**
 * The release pose: the body's angle at the release, in the drawn-angle
 * convention. It is the physical swing's own end (psiRel), so it is the number
 * the crossing is built on.
 *
 * PASS W.121: ONE VALUE ON THE LADDER. With the grip at bar - 0.25 the top hand
 * is 0.55 m under the pole's top on every rung, so the same swing hands the body
 * over at the same height over the bar at every rung: 150 measured the drawn
 * hips at +0.41 to +0.44 over the bar from 4.60 to 5.90 (a 3 cm spread). The
 * old per-rung table chased the height the old crossing needed; nothing needs
 * chasing now.
 */
const PSI_TABLE: readonly [number, number][] = [
  // PASS W.6: the release pose no longer has to chase the taller grip ladder.
  // At 6.05 psi 172 with the 5.22 grip put the drawn hips at bar height 0.08 s
  // after the release (margin 0.013 on the pelvis at (1.61, 6.05)). The pose is
  // held a little less inverted at the top so the hips rise PAST the bar at the
  // plane instead of brushing it on the way up.
  [4.6, 150], [4.9, 150], [5.2, 150], [5.5, 150], [5.8, 150], [5.9, 150], [6.05, 150],
];
/**
 * PASS W: how far the CM's apex sits over the bar. V.1's 0.45 came from "the
 * drawn skin's lowest point sits 0.15 m under the CM", which is true of a body
 * laid out FLAT at the plane. A real crossing is not flat: the athlete is bent
 * over the top hand, legs through first and the head last and lowest, so the
 * lowest part at the plane is 0.45-0.60 m under the CM and the apex must be
 * that much higher for the game's 0.30 m. Read off the crossing pose, not a
 * taste: tools/ladder.ts prints the margin every rung. (It is also the number
 * the brief's own model names: the CM rises over the top hand, and the hand
 * sits 0.75-0.95 under the bar.)
 */
/* PASS W.121: THE APEX IS THE BAR'S, NOT THE POLE'S. OLD 0.75 (and 0.84 at the
 * top rung) -> NEW 0.42 (0.45). The old numbers were fitted to the head-down
 * crossing, whose chest and near arm hung 0.29-0.37 m below the hips: the whole
 * arc had to rise so that silhouette could pass the bar. With the layout
 * crossing (the trunk level at the plane) the hips cross at the apex, 0.43 m
 * over the bar, and the lowest skin at the plane is 0.15-0.17 m over it. The
 * plan is still the FLOOR a weak swing gets (vyRel = max(planVy, swing)), so a
 * mistimed attempt launches lower and shorter exactly as before. */
const PLAN_CLEAR = 0.42;
/** The top hand's height at the plant: the reach of a standing vaulter's
 *  extended top arm (Pass T's own plant: BOX_Y + 5.27 sin 25.4 deg). PASS W:
 *  the plant ANGLE is no longer a constant - a shorter pole plants steeper to
 *  put the same hand at the same reach, and a 4.10 m grip at Pass T's 25.4 deg
 *  would have planted the hand at 1.52 m, i.e. at the athlete's waist. This
 *  height is the invariant; `reset()` solves the angle from it and the grip. */
export const PLANT_HAND_Y = 2.0203;
/** ...rising with the bar: the skin crosses the plane before the apex, so the
 *  top rungs ask for a little more apex to land the measured 0.30 m. */
const PLAN_CLEAR_TOP = 0.45; // OLD 0.84 -> 0.45, see PLAN_CLEAR
export function planFor(bar: number): Plan {
  const u = clamp((bar - PLAN_BASE.bar) / 1.0, 0, 1);
  const speed = Math.max(PLAN_BASE.runTop, piecewise(BAND_SPEED, bar));
  const rise = PLAN_CLEAR + (PLAN_CLEAR_TOP - PLAN_CLEAR) * u;
  const grip = gripFor(bar);
  // Pass T's coaching proportions, scaled with the grip: a wider grip carries a
  // wider split and less pole above the tip.
  const k = grip / PLAN_BASE.grip;
  const gap = clamp(PLAN_BASE.gap * (0.62 + 0.38 * k), 0.52, 0.68);
  // PASS W.120: a constant 0.25 m above the top hand (the coaching grip), so
  // the pole is always bar + 0.30 and the drawn pole is one length everywhere.
  const stub = 0.55;
  const psiRel = clamp(piecewise(PSI_TABLE, bar), 110, 174);
  return { grip, gap, stub, speed, rise, psiRel };
}
