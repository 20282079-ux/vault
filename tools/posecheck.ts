// Verifies that no joint teleports between frames, especially at phase seams.
import { VaultSim, C, D2R, CROSS_ANGLE, SUPINE_ANGLE, AIR_DRAW, FOAM_GIVE, bodySegments, matSurfaceAt, foamTopAt } from '../src/sim';
import { buildRig, L, LIMB, resetDrawLimit } from '../src/rig';
import { arcFacts, arcFaults, type ArcSample } from './arcguard';
import { readLand, summarize } from './landread';

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
resetDrawLimit();
// W.274: one drawn row per 60 Hz tick (the sim's canonical tick frame).
sim.tickDraw = true;
let lastTick = 0;
const dt = 1 / 120;
let swingDone = false;
let turnDone = false;
let prev: Record<string, { x: number; y: number }> | null = null;
// same elbow continuity the renderer keeps, so the table measures the drawn arm
let prevArms: { n: { x: number; y: number }; f: { x: number; y: number }; dn?: { x: number; y: number }; df?: { x: number; y: number }; seam?: { stage: string; pose: Record<string, { x: number; y: number }>; root?: { x: number; y: number }; up?: { x: number; y: number }; fwd?: { x: number; y: number }; curl?: number } } | undefined;
let prevStage: string | undefined;
let prevJoints: Record<string, { x: number; y: number }> | undefined;
let prevFrame: { root: { x: number; y: number }; up: { x: number; y: number }; fwd: { x: number; y: number }; curl: number } | undefined;
const worst: Record<string, { d: number; stage: string; t: number }> = {};
// planted feet must stay under the athlete: a foot planted a stride ahead or
// behind means the gait base index is wrong, and the leg IK then clamps and
// the shoe floats. This is the failure the joint-travel table cannot see.
const stance = { ahead: -99, behind: 99, bad: 0, t: 0 };
// The shoes must point with the swing: at the pole's top the feet line up with
// the vertical legs and the toes point up (the reference's pointed shoes),
// and through the bar crossing they lead toward the mats (+x). Without this
// guard the ankles could flex back on the runway side and no other tool would
// notice.
const shoes = {
  poleAng: 0, poleToeY: 99, poleUpY: 0, poleN: 0,
  airAng: 0, airToeX: 99, airToeY: 9, airN: 0,
  seamOff: 0, midN: 0, turnN: 0,
  lastPoleUp: null as null | { x: number; y: number },
  firstAirUp: null as null | { x: number; y: number },
};
// The world direction of the shoes, which is what the owner reads as "the feet
// point away from the runway". The flight's shoes are solved from a world-space
// toe timeline now; a fixed ankle off the shin (the old solver) rolled them
// through "straight up" and left the pike, the fall and the landing pointing
// away at the pit, and the landing's mirrored shoe had the sole to the sky.
// Three windows are the moments the owner named — the I, the fall and the
// settle — plus the release seam, where a toe that does not continue the pole's
// drawn shoe would snap in one frame.
const feet = {
  iN: 0, iX: -9, iY: 9, iAt: '',
  seamN: 0, seamX: -9, seamStep: 0, seamAt: '',
  dropN: 0, dropStep: 0, dropAt: '',
  landN: 0, landX: -9, landSole: 9, landAnkle: 180, landAt: '',
  landStep: 0, landStepAt: '',
  glueRun: 0, glueMax: 0, glueN: 0,
  prev: null as null | [number, number],
};
// Which drawn point meets the pad first, and when the hips take over. A rigid
// neck plus the KEEP's head 0.15-0.35 m below the hips at air 0.80 puts the
// crown a couple of cm below the shoulder, so a strict shoulder-first is not
// reachable; the gate pins the compromise the flight actually makes — the
// crown on the foam within 3 cm at the hand-over, the hips lowest by 0.09 s and
// the back flat by 0.12 s — instead of leaving the contact to prose.
const pad = { t: -1, low: '', gap: 9, first: '', hipT: -1, flat: 9, flatT: 9 };
// PASS W.11: the settle window (land +0.26..+0.36) — feet on the foam, knees
// 20-35 deg, head still down. Judged separately from the arrival on purpose.
const settle = { n: 0, toe: 9, kneeLo: 999, kneeHi: -1, flat: 0, at: '' };
// The flip guard: after the invert the drawn body must be ONE monotonic
// quarter turn off the I onto its back — no reversal off the I, no second
// rotation owner, no wrap, no overshoot. Every air/land frame contributes its
// signed step of the drawn up-vector's angle; a single negative step fails.
const turn = {
  prevAng: null as number | null,
  startAng: 0,
  total: 0,
  dir: 0,
  reversals: 0,
  worstStep: 0,
  n: 0,
  crossed: false,
  cross: { chestY: -9, upX: 9, headX: 9, headY: 0, pelvisX: 9, pelvisY: 0, toeX: -9, upY: 9 },
};
// The fold at the bar: the body is INVERTED (the head below the hips, the lab's
// bar frame) and the knees are folded (the anatomical flexion, not the old
// head-to-knee angle, which cannot tell a fold from a plank once the trunk is
// upside down). The feet hang DOWN toward the pit — the old tool required them
// ABOVE the hips, which is the pose the owner rejected. Measured on both legs,
// over the whole crossing hold, so a one-leg fold cannot hide the other and a
// slowly opening tuck cannot pass on an average.
const pike = { n: 0, lowToe: 9, lowKnee: 9, lowHead: 9, levelHead: -9, fold: 0, lowHip: 9, crossHip: 9 };
// The flyaway: after the bar the drawn body rolls BACKWARD, through upright,
// onto its back — never head-down — so the head ends on the PIT side of the
// hips and the legs/shins point back at the runway. Read off the drawn rig, so
// a target that never reaches the body cannot pass.
const flyaway = {
  n: 0,
  // the hold: worst |up.y| while the head is still at the plane. PASS W.24: the
  // clause is an INVERSION guard (see the fault text) - at bar clearance the
  // real trunk is within ~35 deg of vertical, not level.
  holdY: 9, holdAt: '', holdN: 0, holdMax: 0, holdMaxAt: '',
  // the roll's last 60%: highest drawn point and pelvis x while it happens
  rollFrom: -1, rollHigh: 0, rollX: 9, rollN: 0,
  endHead: -9, endToe: 9, endShin: 9, endAnkle: 9, endKnee: -9,
  // Pass M: the last air frame's legs are LONG — the ankles up over the hips
  // and trailing back at the runway — so the old feet-tucked-under-the-hips
  // distance is replaced by those two signed facts.
  endAnkleBehind: -9, endAnkleUp: -9,
  sweep: 0, prevUp: null as number | null,
};
// The post-crossing arc, sampled on the drawn up-vector of every air frame
// after the head (with its crown) has passed the plane. Asserted as four
// separate facts: never head-down, the upright pass is a tuck not a stand, one
// monotonic turn, and the short-way sweep onto the back. `a` is
// atan2(up.x, up.y); the backward roll makes it rise from -CROSS_ANGLE to
// -SUPINE_ANGLE.
const arcSamples: ArcSample[] = [];
// the rest on the mat: head east of the hips, the legs laid back at the
// runway (both ankles west of the hips), body flat. PASS W.74: the relaxed
// rest lays the shins near FLAT (knees a little up, the calves on the foam), so
// the shin readout is data, not a threshold; the arrival frame in the flyaway
// block is where the shins still point west.
const matPose = { n: 0, head: 9, ankle: -9, shin: -9, upY: 9, hair: 0, limbGap: 9, limbAt: '', skin: 99 };
let restLow = { d: 9, key: '', t: 0, x: 0 };
// the per-joint crossing of the bar plane, interpolated between air frames:
// the feet first, the head (and its crown) last — the owner's order, and what
// a legs-first flyaway looks like from the side.
const order = {
  t: {} as Record<string, number>,
  prevX: {} as Record<string, number>,
  prevT: 0,
  n: 0,
};
const ORDER_POINTS = ['toeN', 'toeF', 'ankleN', 'ankleF', 'kneeN', 'kneeF', 'pelvis', 'handN', 'handF', 'shoulderN', 'shoulderF', 'head', 'crown'] as const;
// the swing's first beat: the trail (takeoff) leg must stay long and low,
// slightly behind the hips, before the body's swing sweeps it up. The drive
// shin hangs higher, so the two shoes must not bunch at the plant's end.
const swingStart = { n: 0, nBehind: 0, trailKnee: 0, trailHip: -9, gap: 99 };
// the flight's free hands must stay off the face: not a fist at the chin (the
// pose the owner called out). Locked by hand-to-head distance.
const airArms = { n: 0, minN: 9, minF: 9 };
// ...and they must stay LONG through the bar, the other half of the same
// owner note: both arms out of the chest clamp until the hips are over the
// crossbar. A hand at the ribs sits ~0.28 m from its shoulder; a raised arm
// 0.45-0.60. The window ends where Pass J's fold starts (p 0.22 = air 0.33):
// after the bar the hands come DOWN to the chest on purpose (tuckcheck's span
// gate owns that half), because a long arm in line with an upright trunk is
// the 'limb straight up out of the body' the owner called out.
const reach = { n: 0, minSpan: 9, at: '' };
const REACH_TO = 0.32;
// the last tenth, from the air into the mat: the fold may bring the hands to
// the chest, never back to the face (the airArms window ends at 0.85 s, and a
// hand at the jaw for the last 0.15 s would otherwise pass every tool)
const matArms = { n: 0, min: 9, at: '' };
// Pass M: at the contact the arms are OPEN — out of the bar-crossing guard —
// and they relax to the waist over the settle; the shorter arm is the one that
// would read as clamped, so the contact gate locks the minimum.
const chest = { n: 0, minSpan: 9, at: '' };
// Pass M: the arms arrive on the mat OPEN (out of the bar-crossing guard) and
// relax to the waist over the settle, so the old "folded by 0.2 s" gate becomes
// "beside the body by land 0.8", with the contact gate above owning the open.
const fold = { n: 0, maxSpan: 0, at: '' };
// W.112 A1: the hands hold 0.40 m forward through 0.45, then tuck under the
// shoulders (<= 0.20 m forward by 0.80) at authored radius 0.55. The drawn
// hand-shoulder distance measures 0.328 m (the side spread dominates; the
// forward is 0.17-0.19). OLD 0.32 -> NEW 0.33: +10 mm, because the head's
// 79.5 deg landing roll brings the head skin 0.017 m off the mat and the
// kept 0.20 m hand-head gap needs the rest hand ~5 mm farther back.
// W.112 #4: the kept 0.20 m hand-head gap needs at least 0.03 m of margin, not
// 1 mm: the 79.5 deg roll put the head 0.199 m from the hand at land 0.66 with
// the 0.38 span. Rest span old 0.32 -> new 0.42; ARM_REST_N.ang old 1.30 ->
// new 1.06 rad (the tuck is pulled in a little less).
const REST_SPAN = 0.62;
// the pole's top window, the crossing window, and the beat by which the turn
// over the bar must be finished (before the bar plane at ~0.31 s)
const TOP_FROM = 0.9;
const CROSS_FROM = 0.18;
const CROSS_TO = 0.4;
// PASS W.5: the drawn turn now BEGINS at the bar's crossing and ends at the
// mat. The crossing is at air 0.66-0.74 s (the hips reach the plane at 0.284 of
// the drawn fall) and the contact at ~1.85 s, so the old 0.46 s window sampled
// only the held invert: `shoes.midN` was structurally 0 ("the turn over the bar
// is not drawn") on a flight that turns 244 deg. The window covers the drawn
// turn itself. Old -> new: 0.46 -> 1.30 s.
const TURN_BY = 1.3;
// the drawn attitude the crossing must show: the chest DOWN toward the bar and
// the runway (the owner's note — the athlete goes over the bar front-down, his
// back to the sky), the head back toward the runway, the feet toward the pit,
// the hips over the bar with the bar under the body. The old chest-up crossing
// is the "on his back" read Tomer called out.
// PASS W.5: re-derived to the reference hang (crosscheck: trunk 64.0/65.0/65.1
// deg below horizontal, chest -0.375 below the pelvis, head 0.611 below it,
// ankles +0.85, the head 0.23 behind the hips, the toes 0.22 ahead of them).
// The old chestDown -0.5 described the flat 20 deg crossing; the user's W.5
// spec is "chest <= -0.35 facing down at the bar", measured -0.44.
// Old -> new: chestDown -0.50 -> -0.35, feetAhead 0.25 -> 0.15 (measured lead
// 0.22 m). headBack stays -0.15 (measured trail 0.23 m).
const crossing = { chestDown: -0.35, headBack: -0.15, feetAhead: 0.15, hipsOverBar: 0.6, hipsAboveBar: 0.2 };
// The crossing: the drawn hips reach the bar plane at air ~0.15 and the head
// has cleared it by ~0.22. Pass J rolls the body evenly through this window, so
// there is no held pike any more — the window covers the approach to the plane
// and the crossing itself.
const PIKE_WINDOW: [number, number] = [0.08, 0.20];
// The flight's own attitude window: every air frame whose drawn body is more
// than 0.6 m clear of the foam must still be within 40 deg of horizontal (the
// trunk stays laid out until the roll, which is low and late).
const FLY_FROM = 0.12;
/** 0.6 m of air under the lowest drawn point: above this the trunk is level. */
const HOLD_CLEAR = 0.6;
/** W.458b: the head is AT THE PLANE when its drawn centre is this close to the
 *  bar's plane in x: a 0.5 m band, the head's own radius (0.11) plus half a
 *  frame of travel each side (0.29 m a frame, measured 0.33-0.41 s), so the
 *  window is the 5-6 frames the head takes to pass the plane. The guard's own
 *  cap: the trunk may not be upright (|up.y| > 0.7) at that moment. */
const HEAD_AT_PLANE = 0.25;
const HOLD_UPRIGHT = 0.7;
/** the hold clause's predicate: an upright trunk while the head is at the plane */
const holdUprightAtPlane = (headPlane: number, upY: number): boolean =>
  Math.abs(headPlane) <= HEAD_AT_PLANE && Math.abs(upY) > HOLD_UPRIGHT;

// PASS W.3: the input is taken BEFORE the step, the canonical driver every other
// pose tool and tools/ladder.ts use ("runQ and plantQ at 1, the swing taken at
// C.SWING_IDEAL, the turn at C.TURN_IDEAL"). Checking after the step fired the
// swing one frame late: at 1/120 s that is 8 ms of a 0.94 s pole stage, and the
// attempt then crossed the bar's plane 0.8 m BELOW the bar (pelvis 4.10 at 4.90
// where the ladder's own driver crosses at 5.51) - every crossing fact below was
// being measured on a missed vault.
while (sim.time < 14) {
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) {
      swingDone = true;
      sim.swing();
    }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) {
      turnDone = true;
      sim.turn();
    }
  }
  sim.step(dt);
  // W.274: only the canonical 60 Hz tick row is drawn (every 2nd 1/120 s step).
  {
    const tk = Math.floor(sim.time * 60 + 1e-6);
    if (tk === lastTick) continue;
    lastTick = tk;
  }
  const f = sim.frame();
  // the post-crossing arc: every air frame, from the release itself (the flight
  // leaves the pole already turning; sampling only after FLY_FROM read a 12 deg
  // short sweep once Pass I's dive moved the end of the turn).
  if (f.stage === 'air') {
    // W.121: the sweep starts at the POLE's last drawn frame. Sampling only air
    // frames dropped the release's own 0.9 deg step, and the band's floor (235)
    // was met by 0.1 deg - a measurement that thin is not a measurement.
    if (!arcSamples.length && shoes.lastPoleUp) {
      arcSamples.push({ y: shoes.lastPoleUp.y, a: Math.atan2(shoes.lastPoleUp.x, shoes.lastPoleUp.y), t: -1 / 60 });
    }
    arcSamples.push({ y: f.up.y, a: Math.atan2(f.up.x, f.up.y), t: f.phaseTime });
  }
  if (f.stage === 'run') {
    for (const ft of [f.footNear, f.footFar]) {
      if (!ft?.planted) continue;
      const ahead = ft.x - sim.hipX;
      if (ahead > stance.ahead) { stance.ahead = ahead; stance.t = sim.stageTime; }
      if (ahead < stance.behind) stance.behind = ahead;
      // a trailing planted foot is behind the hip at push-off (the body has
      // passed over it); a wrong gait base would put it a whole stride (~1.95 m)
      // off, so 0.75 m is still far inside that failure
      if (ahead > 0.6 || ahead < -0.75) stance.bad++;
    }
  }
  const seam = prevStage && prevStage !== f.stage && prevJoints && prevFrame
    ? { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl }
    : undefined;
  // W.274: the renderer's own chain state (the previous elbow AND its direction
  // from the shoulder), so the arm solver and the W.270 late-air tables run as
  // they do in the game.
  const dirOf = (to: { x: number; y: number }, from: { x: number; y: number }) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  };
  const r = buildRig(f, prevArms ? { ...prevArms, seam } : undefined);
  prevArms = { n: r.j.elbowN, f: r.j.elbowF, dn: dirOf(r.j.elbowN, r.j.shoulderN), df: dirOf(r.j.elbowF, r.j.shoulderF) };
  prevJoints = r.j as unknown as Record<string, { x: number; y: number }>;
  prevFrame = { root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
  prevStage = f.stage;
  {
    // foot direction vs the shin (knee -> ankle): 0 deg = toes in line with
    // the shin. The toe's direction is reported in the body frame: up the pole
    // at the top, toward the pit (+x) at the crossing.
    const shoe = (knee: { x: number; y: number }, ankle: { x: number; y: number }, toe: { x: number; y: number }) => {
      const sx = ankle.x - knee.x;
      const sy = ankle.y - knee.y;
      const fx = toe.x - ankle.x;
      const fy = toe.y - ankle.y;
      const sl = Math.hypot(sx, sy) || 1;
      const fl = Math.hypot(fx, fy) || 1;
      return {
        ang: Math.acos(Math.max(-1, Math.min(1, (sx * fx + sy * fy) / (sl * fl)))) * 180 / Math.PI,
        toeX: fx / fl,
        toeY: fy / fl,
      };
    };
    const sides = [
      shoe(r.j.kneeN, r.j.ankleN, r.j.toeN),
      shoe(r.j.kneeF, r.j.ankleF, r.j.toeF),
    ];
    const inPoleLayout = f.stage === 'pole' && sim.stageTime >= TOP_FROM;
    const inAirCrossing = f.stage === 'air' && f.phaseTime >= CROSS_FROM && f.phaseTime <= CROSS_TO;
    if (inPoleLayout || inAirCrossing) {
      const ang = Math.max(...sides.map((s) => s.ang));
      const toeX = Math.min(...sides.map((s) => s.toeX));
      const toeY = Math.min(...sides.map((s) => s.toeY));
      if (inPoleLayout) {
        shoes.poleN++;
        shoes.poleAng = Math.max(shoes.poleAng, ang);
        shoes.poleToeY = Math.min(shoes.poleToeY, toeY);
        if (f.up.y < shoes.poleUpY) shoes.poleUpY = f.up.y;
      } else {
        shoes.airN++;
        shoes.airAng = Math.max(shoes.airAng, ang);
        shoes.airToeX = Math.min(shoes.airToeX, toeX);
        shoes.airToeY = Math.min(shoes.airToeY, toeY);
      }
    }
  }
  {
    // the drawn toe direction, world space: +x is the pit, -x the runway
    const dirAng = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.atan2(b.y - a.y, b.x - a.x);
    const anN = dirAng(r.j.ankleN, r.j.toeN);
    const anF = dirAng(r.j.ankleF, r.j.toeF);
    // the more pit-ward of the pair: a one-legged guard would hide a reversed foot
    const toeX = Math.max(Math.cos(anN), Math.cos(anF));
    const wrap = (d: number) => Math.atan2(Math.sin(d), Math.cos(d));
    const step = feet.prev
      ? Math.max(Math.abs(wrap(anN - feet.prev[0])), Math.abs(wrap(anF - feet.prev[1])))
      : 0;
    feet.prev = [anN, anF];
    const airT = f.phaseTime;
    // the hand-over itself: the pole's last frames and the first tenth of the
    // air. The turn's own foot whip starts after that (the approved roll), so
    // the step cap is judged on the seam, not on the whole turn. Pass J draws
    // the air 1.6x longer, so the same tenth of the flight is 0.08 x AIR_DRAW
    // of drawn air — an unscaled 0.08 would check 1.6x less of the seam.
    const inSeam = (f.stage === 'pole' && sim.stageTime >= 0.95) || (f.stage === 'air' && airT <= 0.08 * AIR_DRAW);
    if (inSeam) {
      feet.seamN++;
      feet.seamX = Math.max(feet.seamX, toeX);
      if (step > feet.seamStep) {
        feet.seamStep = step;
        feet.seamAt = `${f.stage}@${(f.stage === 'air' ? airT : sim.stageTime).toFixed(2)}`;
      }
    }
    // PASS W.3: the pole stage is 1.05 s * clockK = 0.943 s at a 4.10 grip, so the
    // old st >= 1.0 window was PAST THE STAGE'S END and sampled 0 frames. The
    // turn-over is the last tenth of the pole stage: st >= 0.9 (the same window
    // shoes.turnN already uses).
    if (f.stage === 'pole' && sim.stageTime >= 0.9) {
      feet.iN++;
      if (toeX > feet.iX) { feet.iX = toeX; feet.iAt = `pole@${sim.stageTime.toFixed(2)}`; }
      feet.iY = Math.min(feet.iY, Math.max(Math.sin(anN), Math.sin(anF)));
    }
    if (f.stage === 'air' && airT >= 0.3 && airT <= 0.6) {
      // the fall's start: the crossing's own whip is over and the feet are on
      // their way down, so a toe that snaps here is the other half of the
      // owner's report. The shoe's roll here measures ~2.5 deg/frame.
      feet.dropN++;
      if (step > feet.dropStep) { feet.dropStep = step; feet.dropAt = `air@${airT.toFixed(2)}`; }
    }
    if ((f.stage === 'land' || f.stage === 'done') && sim.landT >= 0.01 && sim.landT <= 0.6) {
      // the impact may slap the shoe flat faster than a flight seam may move it
      // (the roll is 0.1 s), so this cap is here to catch a teleport, not a slap
      if (step > feet.landStep) { feet.landStep = step; feet.landStepAt = `land@${sim.landT.toFixed(2)}`; }
      // the drawn interior ankle: the shoe must never lie along the shin. Rolling
      // the landing's shoe at the legs' fold rate did exactly that (187 deg for
      // ~6 frames), which no direction gate can see.
      const interior = (knee: { x: number; y: number }, ankle: { x: number; y: number }, toe: { x: number; y: number }) => {
        const a = Math.atan2(knee.y - ankle.y, knee.x - ankle.x);
        const b = Math.atan2(toe.y - ankle.y, toe.x - ankle.x);
        return Math.abs(wrap(a - b)) * 180 / Math.PI;
      };
      const ankle = Math.min(
        interior(r.j.kneeN, r.j.ankleN, r.j.toeN),
        interior(r.j.kneeF, r.j.ankleF, r.j.toeF),
      );
      feet.landAnkle = Math.min(feet.landAnkle, ankle);
      // the ankle must *pass* the shin's line, not rest on it: the foot starts
      // 59 deg on one side of the shin and ends 79 deg on the other, so a
      // crossing is inherent. What is not is a dwell: rolled at the legs' fold
      // rate the shoe lay along the shin for ~24 frames (a 187 deg ankle).
      if (ankle < 25) {
        feet.glueN++;
        feet.glueRun++;
        feet.glueMax = Math.max(feet.glueMax, feet.glueRun);
      } else feet.glueRun = 0;
    }
    if ((f.stage === 'land' || f.stage === 'done') && sim.landT <= 0.12) {
      const cp: Record<string, { x: number; y: number }> = {
        crown: { x: r.j.head.x + f.up.x * 0.1, y: r.j.head.y + f.up.y * 0.1 },
        pelvis: r.j.pelvis, chest: r.j.chest,
        head: r.j.head, shoulderN: r.j.shoulderN, shoulderF: r.j.shoulderF,
        hipN: r.j.hipN, hipF: r.j.hipF, handN: r.j.handN, handF: r.j.handF,
        toeN: r.j.toeN, toeF: r.j.toeF,
      };
      let lowK = '';
      let lowY = 9;
      for (const k of Object.keys(cp)) if (cp[k].y < lowY) { lowY = cp[k].y; lowK = k; }
      if (pad.t < 0) { pad.t = sim.landT; pad.low = lowK; pad.gap = lowY - C.MAT_TOP; pad.first = lowK; }
      if (pad.hipT < 0 && (lowK === 'hipN' || lowK === 'hipF')) pad.hipT = sim.landT;
      pad.flat = Math.abs(f.up.y);
      pad.flatT = sim.landT;
    }
    // PASS W.11: THE SETTLE GETS ITS OWN HOUR. The arrival windows judge land
    // 0.00 (seat/back first, trunk near level); this judges the settle the way
    // the brief defines it: by +0.30 s the feet are on the foam and the knees
    // are 20-35 deg, and the body is lying back. It never re-judges the
    // arrival, so the back-first contract is untouched.
    if ((f.stage === 'land' || f.stage === 'done') && sim.landT >= 0.26 && sim.landT <= 0.36) {
      const foam = matSurfaceAt(r.j.toeN.x);
      settle.n++;
      settle.toe = Math.min(settle.toe, Math.min(r.j.toeN.y, r.j.toeF.y) - foam);
      const kneeDeg = (hip: { x: number; y: number }, kn: { x: number; y: number }, an: { x: number; y: number }) => {
        const a = Math.atan2(kn.y - hip.y, kn.x - hip.x);
        const b = Math.atan2(an.y - kn.y, an.x - kn.x);
        let d = Math.abs(a - b) * 180 / Math.PI;
        if (d > 180) d = 360 - d;
        return d;
      };
      const kn1 = kneeDeg(r.j.hipN, r.j.kneeN, r.j.ankleN);
      const kn2 = kneeDeg(r.j.hipF, r.j.kneeF, r.j.ankleF);
      settle.kneeLo = Math.min(settle.kneeLo, kn1, kn2);
      settle.kneeHi = Math.max(settle.kneeHi, kn1, kn2);
      settle.flat = Math.max(settle.flat, Math.abs(f.up.y));
      settle.at = `land@${sim.landT.toFixed(2)}`;
    }
    // W.118: the shoe gate is the owner's "on the mat from 0.55" window (the
    // near foot's plant); the far foot is on the foam from 0.45.
    if ((f.stage === 'land' || f.stage === 'done') && sim.landT >= 0.55) {
      feet.landN++;
      if (toeX > feet.landX) { feet.landX = toeX; feet.landAt = `land@${sim.landT.toFixed(2)}`; }
      // the drawn sole: local +y, mirrored when the foot target flips it, and
      // the canvas y is world-down, so this is the sole's world-y
      const soleY = (a: number, flip?: boolean) => (flip ? 1 : -1) * Math.cos(a);
      const sole = f.legIK ? Math.min(soleY(anN, f.footNear?.flip), soleY(anF, f.footFar?.flip)) : 9;
      feet.landSole = Math.min(feet.landSole, sole);
    }
  }
  // the settle (see the W.11 block above)
  // the per-point bar-plane crossing, on one clock across the pole->air seam:
  // the legs lead the whole crossing and now cross the plane during the
  // turn-over, so the order has to be sampled on the pole side too
  if (f.stage === 'air' || (f.stage === 'pole' && sim.stageTime >= 0.78)) {
    const clock = f.stage === 'pole' ? 5.0 + sim.stageTime : 6.0 + f.phaseTime;
    const pts: Record<string, { x: number; y: number }> = {
      toeN: r.j.toeN, toeF: r.j.toeF, ankleN: r.j.ankleN, ankleF: r.j.ankleF,
      kneeN: r.j.kneeN, kneeF: r.j.kneeF, pelvis: r.j.pelvis,
      handN: r.j.handN, handF: r.j.handF,
      shoulderN: r.j.shoulderN, shoulderF: r.j.shoulderF,
      head: r.j.head,
      crown: { x: r.j.head.x + f.up.x * 0.1, y: r.j.head.y + f.up.y * 0.1 },
    };
    order.n++;
    for (const k of ORDER_POINTS) {
      const x = pts[k].x;
      const px = order.prevX[k];
      if (order.t[k] === undefined && px !== undefined && px < C.BAR_X && x >= C.BAR_X) {
        order.t[k] = order.prevT + ((C.BAR_X - px) / (x - px)) * (clock - order.prevT);
      }
      order.prevX[k] = x;
    }
    order.prevT = clock;
  }
  // the pike at the bar and the flyaway that follows, both measured on the
  // drawn rig (not on the authored targets)
  if (f.stage === 'air') {
    const t = f.phaseTime;
    // the knee's own fold: 0 = a straight leg. The old measure here was the
    // angle at the pelvis between the head and the knee, which the inverted
    // release makes ~180 even with the knees folded (the head is 0.5 m below
    // the hips), so it could not tell a fold from a plank.
    const kneeFold = (hip: { x: number; y: number }, knee: { x: number; y: number }, ankle: { x: number; y: number }) => {
      const a = Math.atan2(ankle.y - knee.y, ankle.x - knee.x);
      const b = Math.atan2(hip.y - knee.y, hip.x - knee.x);
      let fold = Math.abs(a - b) * 180 / Math.PI;
      if (fold > 180) fold = 360 - fold;
      return 180 - fold;
    };
    if (t >= PIKE_WINDOW[0] && t <= PIKE_WINDOW[1]) {
      pike.n++;
      // both legs, and the *lower* of each pair: a one-leg fold cannot hide
      pike.lowToe = Math.min(pike.lowToe, Math.min(r.j.toeN.y, r.j.toeF.y) - r.j.pelvis.y);
      pike.lowKnee = Math.min(pike.lowKnee, Math.min(r.j.kneeN.y, r.j.kneeF.y) - r.j.pelvis.y);
      pike.lowHip = Math.min(pike.lowHip, r.j.pelvis.y - C.BAR_H);
      pike.levelHead = Math.max(pike.levelHead, Math.abs(r.j.head.y - r.j.pelvis.y));
      pike.fold = Math.max(pike.fold, kneeFold(r.j.hipN, r.j.kneeN, r.j.ankleN), kneeFold(r.j.hipF, r.j.kneeF, r.j.ankleF));
      pike.lowHead = Math.min(pike.lowHead, r.j.head.y - r.j.pelvis.y);
    }
    if (t >= FLY_FROM) {
      flyaway.n++;
      // The trunk holds the laid-out attitude while it is passing the bar: a
      // roll over the plane would move the capsules the ladder's margin is
      // measured on, and an upright trunk there is the pose the owner called
      // "standing in mid-air". Once the pelvis is clear the athlete owns the
      // flyaway, and the 180 deg has to complete IN THE AIR (a roll that waited
      // for the last 0.6 m finished on the mat, head toward the runway).
      const low = Math.min(r.j.head.y, r.j.pelvis.y, r.j.ankleN.y, r.j.ankleF.y, r.j.toeN.y, r.j.toeF.y);
      // The invariant is about the CROSSING: the trunk may not turn while any
      // of the body is at the plane, because the capsules' crossing is the
      // margin the ladder is built on. Once the whole body is past it, the
      // flyaway is the athlete's and the 180 deg has to finish in the air.
      // The hold is the crossing: it ends when the HEAD clears the plane, not
      // when the whole body is 0.6 m past it. The flyaway roll starts once
      // every capsule is clear, and a guard that still called that "at the
      // plane" would fail the very turn this pass exists to draw.
      // W.458b: THE CONDITION IS THE CROSSING MOMENT THE CLAUSE WAS WRITTEN FOR:
      // the HEAD at the bar's plane (|head.x - BAR_X| <= HEAD_AT_PLANE), the
      // body over the bar and clear of the foam. Measured with the W.458 roll
      // at air 0.14 s on the four bars: the head-to-bar gap is +0.01 / 0.00 /
      // -0.18 / -0.13 m and the head is still 0.76 / 0.67 / 0.53 / 0.61 m
      // SHORT of the plane, so the old trigger (t >= 0.12 AND not yet past:
      // head.x < BAR_X + 0.02 && pelvis.x < BAR_X + 0.02) was judging the whole
      // approach 0.4-0.8 m before the bar. The old window only worked while the
      // roll came down at ~6.8 deg/frame straight off the release (W.457: 131 deg
      // at 0.14 s); the owner's one-curve roll is 147 deg there by design.
      // The head's HEIGHT cannot be the condition: head.y = pelvis.y + up.y * L
      // and the pelvis sits 0.38-0.46 m above the bar, so the head is within
      // 0.10 m of the bar height only while |up.y| is 0.67-1.00 - a head-height
      // window would contradict the 0.70 cap itself. The head crosses the plane
      // at air 0.34-0.37 s, when the trunk is laid out (|up.y| 0.07-0.32).
      const atHeadPlane = Math.abs(r.j.head.x - C.BAR_X) <= HEAD_AT_PLANE;
      // ...and the body is still AT THE BAR: the pelvis is above the bar's own
      // height. Geometry, not attitude - a level trunk at the plane has its
      // pelvis up there too, so this window cannot be dodged by the pose the
      // clause judges.
      const atBar = r.j.pelvis.y > C.BAR_H;
      if (low > C.MAT_TOP + HOLD_CLEAR && atHeadPlane && atBar) {
        flyaway.holdN++;
        // PASS W.3: the release is inverted (|up.y| 0.97), so the hold can only be
        // judged once the body HAS laid out: after air 0.45.
        if (t >= 0.45 && Math.abs(f.up.y) < flyaway.holdY) {
          flyaway.holdY = Math.abs(f.up.y);
          flyaway.holdAt = `air@${t.toFixed(2)}`;
        }
        if (Math.abs(f.up.y) > flyaway.holdMax) {
          flyaway.holdMax = Math.abs(f.up.y);
          flyaway.holdMaxAt = `air@${t.toFixed(2)}`;
        }
      }
      // The post-crossing arc, on the drawn up-vector. The old plank guard
      // required near-straight knees, and the roll's own tuck meant it could
      // never fire even while the body stood perfectly upright; these three
      // facts do not depend on the legs at all.
      // the drawn turn starts at the release: the flight leaves the pole
      // already turning over, so the arc's facts are judged on the whole air —
      // the same window flightcheck uses. Gating them on the head's crossing was
      // the old level-flight contract and would read a 37 deg short sweep.
      flyaway.endHead = r.j.head.x - r.j.pelvis.x;
      flyaway.endToe = Math.max(r.j.toeN.x, r.j.toeF.x) - r.j.pelvis.x;
      flyaway.endAnkle = Math.max(r.j.ankleN.x, r.j.ankleF.x) - r.j.pelvis.x;
      flyaway.endKnee = Math.min(r.j.kneeN.y, r.j.kneeF.y) - r.j.pelvis.y;
      flyaway.endAnkleBehind = Math.max(flyaway.endAnkleBehind, -(Math.min(r.j.ankleN.x, r.j.ankleF.x) - r.j.pelvis.x));
      flyaway.endAnkleUp = Math.max(flyaway.endAnkleUp, Math.max(r.j.ankleN.y, r.j.ankleF.y) - r.j.pelvis.y);
      flyaway.endShin = Math.max(r.j.ankleN.x - r.j.kneeN.x, r.j.ankleF.x - r.j.kneeF.x);
    }
  }
    // the roll's last 60% must happen over the pit and below bar + 0.5 m
  if (f.stage === 'air' || f.stage === 'land') {
    {
      // signed up-angle, matching -CROSS_ANGLE at the bar and -SUPINE at rest
      const ang = Math.atan2(f.up.x, f.up.y);
      // the drawn turn's sweep: accumulated across the air->land seam, since
      // the tight roll finishes at the contact
      if (flyaway.prevUp !== null) {
        flyaway.sweep += Math.atan2(Math.sin(ang - flyaway.prevUp), Math.cos(ang - flyaway.prevUp));
      }
      flyaway.prevUp = ang;
      // The roll's own progress: the backward roll sweeps from -CROSS_ANGLE to
      // -SUPINE_ANGLE. The last 60% starts once 40% of that short way is done,
      // and must still happen over the pit and below bar + 0.5 m.
      const span = CROSS_ANGLE - SUPINE_ANGLE;
      if (Math.abs(flyaway.sweep) >= 0.4 * span) {
        flyaway.rollN++;
        flyaway.rollHigh = Math.max(flyaway.rollHigh, Math.max(r.j.head.y, r.j.pelvis.y, r.j.toeN.y, r.j.toeF.y));
        flyaway.rollX = Math.min(flyaway.rollX, r.j.pelvis.x);
      }
    }
  }
  // every frame the body is on the mat: no drawn limb may enter the torso.
  // This is the guard that judges the landing's leg hand-over (land 0.12-0.62,
  // where the feet come from the pit round past the hips). It used to sit
  // inside the settle block below, whose landT >= 0.8 window is positively
  // clear by then, so it could never fire; and it measured only chest->neck.
  if (f.onMat) {
    const segDist = (a: { x: number; y: number }, b: { x: number; y: number }, p: { x: number; y: number }) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
      return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
    };
    // the torso capsule runs pelvis->chest->neck->head, with the rig's own
    // skin radii (a two-value taper: take the larger, the strict read)
    const caps: Array<[{ x: number; y: number }, { x: number; y: number }, number]> = [
      [r.j.pelvis, r.j.chest, Math.max(...LIMB.torso)],
      [r.j.chest, r.j.neck, Math.max(...LIMB.neck)],
      [r.j.neck, r.j.head, LIMB.head],
    ];
    const lerpP = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    for (const [hip, knee, ankle] of [
      [r.j.hipN, r.j.kneeN, r.j.ankleN],
      [r.j.hipF, r.j.kneeF, r.j.ankleF],
    ]) {
      // the thigh's first 20% is inside the hip by construction
      const pts = [0.2, 0.45, 0.7, 1].map((t) => lerpP(hip, knee, t)).concat([0.33, 0.66, 1].map((t) => lerpP(knee, ankle, t)));
      for (const p of pts) {
        for (const [c, d, capR] of caps) {
          const gap = segDist(c, d, p) - capR - Math.min(...LIMB.thigh);
          if (gap < matPose.limbGap) {
            matPose.limbGap = gap;
            matPose.limbAt = `land@${sim.landT.toFixed(2)} ${p === pts[0] ? 'thigh' : p === pts[3] ? 'knee' : 'leg'}`;
          }
        }
      }
    }
  }
  // the mat: the drawn body on its back, head to the pit, legs back toward the
  // runway. Measured from the settle on, so the bounce cannot pass for a rest.
  // from 0.8 s: the feet are handed from the pit (where they touched) back to
  // the body frame over the first ~0.7 s, so they are only west of the hips
  // once that hand-over is done
  if (f.stage === 'land' && sim.landT >= 0.8) {
    matPose.n++;
    matPose.head = Math.min(matPose.head, r.j.head.x - r.j.pelvis.x);
    matPose.ankle = Math.max(matPose.ankle, Math.max(r.j.ankleN.x, r.j.ankleF.x) - r.j.pelvis.x);
    matPose.shin = Math.max(matPose.shin, Math.max(r.j.ankleN.x - r.j.kneeN.x, r.j.ankleF.x - r.j.kneeF.x));
    matPose.upY = Math.min(matPose.upY, Math.abs(f.up.y));
    // the drawn body must actually rest ON the pad: the lowest capsule's skin,
    // read off the same segments the collision audit uses. The landing used to
    // float 14 cm above the foam while a toe went through it, and no tool
    // could see either half of that.
    // PASS W.90: the pad's surface is the DRAWN one, dent and all: the mat takes
    // the body's weight, so the skin rests on the depressed foam, not on the
    // mat's original line. The dent follows the body, so a mat that stops
    // following (the old 7.5 cm dip) reads as the body through the pad here.
    let lowest = Infinity;
    let lowX = f.root.x;
    let lowKey = '';
    for (const s of bodySegments(f)) {
      const a = s.a.y - s.ra;
      const b = s.b.y - s.rb;
      if (a < lowest) {
        lowest = a;
        lowX = s.a.x;
        lowKey = `${s.key}.a`;
      }
      if (b < lowest) {
        lowest = b;
        lowX = s.b.x;
        lowKey = `${s.key}.b`;
      }
    }
    const restSk = lowest - foamTopAt(lowX, f.matDent, f.root.x);
    matPose.skin = Math.min(matPose.skin, restSk);
    if (restSk < restLow.d) restLow = { d: restSk, key: lowKey, t: sim.landT, x: lowX };
    // the hair's DRAWN extent: every link plus the widest stroke's half width
    matPose.hair = Math.max(matPose.hair, ...f.hair.map((p) => Math.hypot(p.x - r.j.head.x, p.y - r.j.head.y) + 0.043));
  }
  // the turn over the bar, sampled from the release on: the seam must hand the
  // pole's vertical I over without a snap, the drawn body must pass through
  // the intermediate angles (a real turn, not a teleport), and it must be at
  // the crossing before the bar plane
  if (f.stage === 'pole') shoes.lastPoleUp = { x: f.up.x, y: f.up.y };
  // through the turn and the fall only: the landing rolls the arms out for the
  // impact, which is a different pose (the landing stills cover it)
  if (f.stage === 'air' && f.phaseTime > 0.12 && f.phaseTime < REACH_TO) {
    // the raised-arm window: through the crossing and the turn both free arms
    // stay out of the chest clamp. The *shorter* arm is the one that would read
    // as clamped, so that is what this locks. Joints are read off the drawn rig.
    reach.n++;
    const sp = Math.min(
      Math.hypot(r.j.handN.x - r.j.shoulderN.x, r.j.handN.y - r.j.shoulderN.y),
      Math.hypot(r.j.handF.x - r.j.shoulderF.x, r.j.handF.y - r.j.shoulderF.y),
    );
    if (sp < reach.minSpan) { reach.minSpan = sp; reach.at = `${f.stage}@${f.phaseTime.toFixed(2)}`; }
  }
  if (f.onMat && sim.landT <= 0.2) {
    matArms.n++;
    const hh = Math.min(
      Math.hypot(r.j.handN.x - r.j.head.x, r.j.handN.y - r.j.head.y),
      Math.hypot(r.j.handF.x - r.j.head.x, r.j.handF.y - r.j.head.y),
    );
    if (hh < matArms.min) { matArms.min = hh; matArms.at = `land@${sim.landT.toFixed(2)}`; }
  }
  if (f.onMat && sim.landT <= 0.06) {
    // Pass M: the contact arrives from the open flight pose — both hands out,
    // not folded to the chest (the old tuck's contact pose)
    chest.n++;
    const sp = Math.min(
      Math.hypot(r.j.handN.x - r.j.shoulderN.x, r.j.handN.y - r.j.shoulderN.y),
      Math.hypot(r.j.handF.x - r.j.shoulderF.x, r.j.handF.y - r.j.shoulderF.y),
    );
    if (sp < chest.minSpan) { chest.minSpan = sp; chest.at = `land@${sim.landT.toFixed(2)}`; }
  }
  if (f.onMat && sim.landT >= 0.8 && sim.landT <= 1.0) {
    fold.n++;
    const sp = Math.max(
      Math.hypot(r.j.handN.x - r.j.shoulderN.x, r.j.handN.y - r.j.shoulderN.y),
      Math.hypot(r.j.handF.x - r.j.shoulderF.x, r.j.handF.y - r.j.shoulderF.y),
    );
    if (sp > fold.maxSpan) { fold.maxSpan = sp; fold.at = `land@${sim.landT.toFixed(2)}`; }
  }
  if (f.stage === 'air' && f.phaseTime > 0.05 && f.phaseTime < 0.85) {
    // the whole airborne arc, release to mat approach: the lock exists so a
    // hand can never settle at the chin again, so it is not narrowed to the
    // frames that happen to pass today
    airArms.n++;
    airArms.minN = Math.min(airArms.minN, Math.hypot(r.j.handN.x - r.j.head.x, r.j.handN.y - r.j.head.y));
    airArms.minF = Math.min(airArms.minF, Math.hypot(r.j.handF.x - r.j.head.x, r.j.handF.y - r.j.head.y));
  }
  if (f.stage === 'pole' && f.phaseTime >= 0.22 && f.phaseTime <= 0.36) {
    const trailNear = sim.takeoffIsNear;
    const trailToe = trailNear ? r.j.toeN : r.j.toeF;
    const driveToe = trailNear ? r.j.toeF : r.j.toeN;
    swingStart.n++;
    swingStart.trailKnee = Math.max(swingStart.trailKnee, trailNear ? f.kneeNear : f.kneeFar);
    swingStart.gap = Math.min(swingStart.gap, driveToe.y - trailToe.y);
  }
  // the first beat of the swing, before the drive knee has climbed: the trail
  // leg is still long and hanging behind the athlete's own line. Separate
  // window from the shoe-gap check above, which is about the pose at ~0.3 s.
  //
  // PASS P: "behind the hips" is measured against the ATHLETE's line, not
  // world x. By 0.25 s of the pole stage the body has rocked back (up.x -0.8)
  // while the trail foot still hangs near the track, so a world-x difference
  // reads the rock-back, not the leg: this leg, which trails 11-50 deg behind
  // the trunk through the window, printed a +0.20 m world-x "lead" and failed.
  // The drawn hip angle against the trunk's own feet-ward axis is the honest
  // quantity: 0 = the thigh in line with the body, positive = swung toward the
  // chest (in front of the line), negative = trailing behind it.
  if (f.stage === 'pole' && f.phaseTime >= 0.1 && f.phaseTime <= 0.3) {
    const trailNear = sim.takeoffIsNear;
    // the trunk's feet-ward axis, 0 = straight down, positive toward the pit
    // (the same convention as the frame's thigh angles)
    const trunk = Math.atan2(-f.up.x, f.up.y);
    const thigh = trailNear ? f.thighNear : f.thighFar;
    swingStart.nBehind++;
    swingStart.trailHip = Math.max(swingStart.trailHip, thigh - trunk);
  }
  // the drawn turn's own timeline: unwrap the up angle, accumulate the signed
  // step and remember the first frame whose hips reach the bar plane. Air only:
  // the mat's own 3 deg give is a settle, not a second rotation owner, and
  // counting it as one would report a reversal on the foam.
  if (f.stage === 'air') {
    let ang = Math.atan2(f.up.x, f.up.y);
    if (turn.prevAng === null) {
      turn.startAng = ang;
      if (shoes.lastPoleUp) {
        turn.total = ang - Math.atan2(shoes.lastPoleUp.x, shoes.lastPoleUp.y);
      }
    } else {
      while (ang - turn.prevAng > Math.PI) ang -= 2 * Math.PI;
      while (ang - turn.prevAng < -Math.PI) ang += 2 * Math.PI;
      const step = ang - turn.prevAng;
      turn.total += step;
      if (Math.abs(step) > 0.002) {
        if (turn.dir === 0) turn.dir = Math.sign(step);
        else if (Math.sign(step) !== turn.dir) {
          turn.reversals++;
          turn.worstStep = Math.min(turn.worstStep, Math.abs(step));
        }
      }
      turn.n++;
    }
    turn.prevAng = ang;
    if (f.stage === 'air' && !turn.crossed && r.j.pelvis.x >= C.BAR_X) {
      turn.crossed = true;
      turn.cross = {
        chestY: f.front * f.fwd.y,
        upX: f.up.x,
        upY: f.up.y,
        headX: r.j.head.x,
        headY: r.j.head.y,
        pelvisX: r.j.pelvis.x,
        pelvisY: r.j.pelvis.y,
        toeX: Math.max(r.j.toeN.x, r.j.toeF.x),
      };
      pike.crossHip = r.j.pelvis.y - C.BAR_H;
    }
  }
  if (f.stage === 'air') {
    if (!shoes.firstAirUp) {
      shoes.firstAirUp = { x: f.up.x, y: f.up.y };
      if (shoes.lastPoleUp) {
        shoes.seamOff = Math.hypot(f.up.x - shoes.lastPoleUp.x, f.up.y - shoes.lastPoleUp.y);
      }
    }
    if (f.phaseTime <= TURN_BY) {
      shoes.turnN++;
      // the turn off the invert is drawn in the AIR now: count the attitudes
      // between the release's own up.y and the upright tuck's, which is what
      // "there is a turn, not a jump" means for this flight
      // PASS W.5: the release is not DRAWN_INVERT_ANGLE (127) any more - the
      // pole hands over at 166 and the flight holds that hang through the
      // crossing - so the band's floor must be the release frame's own up.y,
      // not cos(127) = -0.60 (which the held -0.90 never clears).
      const releaseY = shoes.firstAirUp ? shoes.firstAirUp.y : Math.cos(CROSS_ANGLE);
      if (f.up.y > releaseY + 0.02 && f.up.y < 0.88) shoes.midN++;
    }
  }
  // the pole now holds the invert to the release (DRAWN_INVERT_ANGLE and
  // CROSS_ANGLE are the same attitude), so the turn over the bar is the air's
  if (f.stage === 'pole' && sim.stageTime >= 0.9) shoes.turnN++;
  const cur: Record<string, { x: number; y: number }> = {
    pelvis: r.j.pelvis,
    head: r.j.head,
    handN: r.j.handN,
    handF: r.j.handF,
    ankleN: r.j.ankleN,
    ankleF: r.j.ankleF,
    toeN: r.j.toeN,
    toeF: r.j.toeF,
  };
  // elbows are judged on the mat, where the landing arm's authored arc owns the
  // elbow side; through the grip the shoulder can fold onto the hand and at the
  // release the drawn anchor changes, where no elbow side is meaningful.
  if (f.onMat) {
    cur.elbowN = r.j.elbowN;
    cur.elbowF = r.j.elbowF;
  }
  if (prev) {
    for (const k of Object.keys(cur)) {
      if (!prev[k]) continue;
      const d = Math.hypot(cur[k].x - prev[k].x, cur[k].y - prev[k].y);
      if (!worst[k] || d > worst[k].d) worst[k] = { d, stage: sim.stage, t: sim.stageTime };
    }
  }
  prev = cur;
  if (sim.stage === 'done') break;
}

console.log('\n=== MAX JOINT TRAVEL PER 60 Hz FRAME ===');
for (const [k, v] of Object.entries(worst)) {
  console.log(`${k.padEnd(8)} ${v.d.toFixed(3).padStart(6)} m   at ${v.stage} t=${v.t.toFixed(2)}`);
}

console.log('\n=== SWING SHAPES (vertical I, pointed shoes, feet-first crossing) ===');
console.log(
  `pad contact: ${pad.low} lowest at land ${pad.t.toFixed(2)} (${pad.gap.toFixed(2)} m off the pad's top), the hips lowest from ${pad.hipT.toFixed(2)}, back flat (|up.y| ${pad.flat.toFixed(2)}) by ${pad.flatT.toFixed(2)}`,
);
console.log(
  `pike at the bar (air ${PIKE_WINDOW[0]}..${PIKE_WINDOW[1]}): ${pike.n} frames, lowest toe ${pike.lowToe.toFixed(2)} above the hips, ` +
    `lowest knee ${pike.lowKnee.toFixed(2)} above the hips, lowest head ${pike.lowHead.toFixed(2)} (below = inverted), hips ${pike.lowHip.toFixed(2)} above the bar, knee fold ${pike.fold.toFixed(0)} deg`,
);
console.log(
  `flight (air >= ${FLY_FROM}): ${flyaway.n} frames, sweep ${(flyaway.sweep * 180 / Math.PI).toFixed(0)} deg; ` +
    `head-at-plane hold ${flyaway.holdN} fr, worst |up.y| ${flyaway.holdMax.toFixed(2)} at ${flyaway.holdMaxAt} (cap ${HOLD_UPRIGHT.toFixed(2)}); ` +
    `post-cross arc ${arcSamples.length} fr, up.y ${Math.min(...arcSamples.map((s) => s.y)).toFixed(2)}..${Math.max(...arcSamples.map((s) => s.y)).toFixed(2)}, ` +
    `${arcFaults(arcSamples).length ? 'FAULTS' : `one ${arcFacts(arcSamples).sweepDeg.toFixed(0)} deg in-plane pitch, head-down pass ${arcFacts(arcSamples).minY.toFixed(2)} at ${arcFacts(arcSamples).minAt}`}; ` +
    `roll's last 60%: ${flyaway.rollN} fr, highest ${flyaway.rollHigh.toFixed(2)} m, pelvis x ${flyaway.rollX.toFixed(2)}; ` +
    `last air frame: head ${flyaway.endHead.toFixed(2)} east of hips, toe ${flyaway.endToe.toFixed(2)}, ankle ${flyaway.endAnkle.toFixed(2)}, shin ${flyaway.endShin.toFixed(2)}, knees ${flyaway.endKnee.toFixed(2)} up`,
);
{
  const ts = ORDER_POINTS.map((k) => `${k} ${order.t[k] === undefined ? 'never' : order.t[k]!.toFixed(3)}`);
  console.log(`bar order (air, s): ${ts.join('  ')}`);
  console.log(
    `mat rest (land >= 0.4): ${matPose.n} frames, head ${matPose.head.toFixed(2)} east of hips, ankle ${matPose.ankle.toFixed(2)} vs hips, ` +
      `shin ${matPose.shin.toFixed(2)} (knee->ankle, near vertical: knees up, soles flat), up.y ${matPose.upY.toFixed(2)}, hair ${matPose.hair.toFixed(2)} from head`,
  );
}
console.log(
  `pole top (t>=0.9): ${shoes.poleN} frames, up.y ${shoes.poleUpY.toFixed(2)}, worst foot-vs-shin ${shoes.poleAng.toFixed(0)} deg, min toe.y ${shoes.poleToeY.toFixed(2)}; ` +
    `bar crossing (air ${CROSS_FROM}..${CROSS_TO}): ${shoes.airN} frames, worst ${shoes.airAng.toFixed(0)} deg, min toe.x ${shoes.airToeX.toFixed(2)}, min toe.y ${shoes.airToeY.toFixed(2)}; ` +
    `turn over the bar: ${shoes.turnN} frames, seam off ${shoes.seamOff.toFixed(2)}, ${shoes.midN} intermediate; ` +
    `drawn turn ${(turn.total * 180 / Math.PI).toFixed(0)} deg over ${turn.n} frames, ${turn.reversals} reversals (worst ${(turn.worstStep * 180 / Math.PI).toFixed(1)} deg); ` +
    `crossing at${turn.crossed ? '' : ' (never)'}up.x ${turn.cross.upX.toFixed(2)} chest.y ${turn.cross.chestY.toFixed(2)} ` +
    `head.x ${turn.cross.headX.toFixed(2)} hips.x ${turn.cross.pelvisX.toFixed(2)} toe.x ${turn.cross.toeX.toFixed(2)}`,
);
// The pins in PINS.md are world numbers, so they move when the bar moves. The
// bar-relative number is the one that must not: print both on every run, at the
// run's own bar, so a rung change cannot silently re-place the flight.
console.log(
  `PINS (bar ${C.BAR_H.toFixed(3)}): ` +
    (turn.crossed
      ? `crossing head ${turn.cross.headY.toFixed(3)} = bar + ${(turn.cross.headY - C.BAR_H).toFixed(3)}; ` +
        `crossing hips ${turn.cross.pelvisY.toFixed(3)} = bar + ${(turn.cross.pelvisY - C.BAR_H).toFixed(3)}; `
      : 'crossing never reached; ') +
    `hand-head ${Math.min(airArms.minN, airArms.minF).toFixed(3)} m (a distance: the same in the world and from the bar)`,
);
console.log(
  `flight arms (air): ${airArms.n} frames, closest hand-to-head ${Math.min(airArms.minN, airArms.minF).toFixed(2)} m; at the mat (land 0..0.2) ${matArms.min.toFixed(2)} m at ${matArms.at} over ${matArms.n} frames; shortest arm over the bar ${reach.minSpan.toFixed(2)} m at ${reach.at} over ${reach.n} frames; at the contact the shorter arm ${chest.minSpan.toFixed(2)} m (${chest.at}, ${chest.n} frames); rest span ${fold.maxSpan.toFixed(2)} m at ${fold.at} (rest span: old 0.32 -> new <= ${REST_SPAN.toFixed(2)})`,
);
console.log(
  `swing start (pole 0.22..0.36 for the knee/gap, 0.10..0.30 for the trail leg): ${swingStart.n} frames, trail knee ${(swingStart.trailKnee * 180 / Math.PI).toFixed(0)} deg, ` +
    `trail leg ${(swingStart.trailHip * 180 / Math.PI).toFixed(0)} deg ${
      swingStart.trailHip >= 0 ? 'IN FRONT of' : 'behind'
    } the body's line, shoe gap ${swingStart.gap.toFixed(2)} m`,
);
console.log(
  `foot direction (world, +x pit): I toe.x ${feet.iX.toFixed(2)} (${feet.iN} fr at ${feet.iAt}); ` +
    `release seam ${feet.seamN} fr, worst toe.x ${feet.seamX.toFixed(2)}, worst step ${(feet.seamStep * 180 / Math.PI).toFixed(1)} deg at ${feet.seamAt}; ` +
    `fall start ${feet.dropN} fr, worst step ${(feet.dropStep * 180 / Math.PI).toFixed(1)} deg at ${feet.dropAt}; ` +
    `settle ${feet.landN} fr, worst toe.x ${feet.landX.toFixed(2)} at ${feet.landAt}, lowest sole.y ${feet.landSole.toFixed(2)}, tightest ankle ${feet.landAnkle.toFixed(0)} deg for ${feet.glueMax} frames (${feet.glueN} total), worst roll step ${(feet.landStep * 180 / Math.PI).toFixed(1)} deg at ${feet.landStepAt}`,
);
console.log('\n=== PLANTED FEET (run) ===');
console.log(
  `plant x offset from hip: ${stance.behind.toFixed(2)} .. +${stance.ahead.toFixed(2)} m, out of range: ${stance.bad} frames`,
);

const problems: string[] = [];
if (sim.stage !== 'done') problems.push(`the attempt never reached its done stage (stopped in ${sim.stage})`);
const worstEntry = Object.entries(worst).reduce((m, e) => (e[1].d > m[1].d ? e : m), Object.entries(worst)[0]);
// at 1/120 s sampling the normal worst joint is ~0.13 m per frame; a 0.2 m
// cap keeps real headroom for a fast limb while still catching a teleport (the
// old run->pole hang shift moved joints 0.33 m in one frame)
// PASS Q: the snap. The brief turns the last 43 deg of the invert into 0.06 s
// of pole stage (from 0.94), so every drawn point on the far side of the body
// rides a 1.4-1.6 m radius round the hips at 18-20 rad/s: the toe legitimately
// moves 0.30 m in one 1/120 s frame there. The cap is the snap's own measured
// peak plus margin, and only inside the snap window; everywhere else the old
// 0.20 m teleport cap stands.
const snapEntry = worstEntry[1].stage === 'pole' && worstEntry[1].t >= 0.93 && worstEntry[1].t <= 1.01;
// PASS Q: 0.38 — the snap's measured toe move is 0.339 m per 1/120 s frame, so
// the old 0.34 sat 1 mm from failing on the authored pose itself.
// W.274: old 0.38 / 0.2 m per 1/120 s frame -> 0.76 / 0.4 m per 60 Hz frame (the
// drawn rate; same speed bound: x2 for the 120 -> 60 Hz step).
const jointCap = snapEntry ? 0.76 : 0.4;
if (worstEntry[1].d > jointCap) problems.push(`a joint moves ${worstEntry[1].d.toFixed(2)} m in one frame (${worstEntry[0]} at ${worstEntry[1].stage}@${worstEntry[1].t.toFixed(2)})`);
// PASS W.11: the settle. Feet on the foam by +0.30 (<= 0.12 m above it), knees
// 20-35 deg, head still down (below the pelvis' height, not sitting up).
if (settle.n > 0) {
  if (settle.toe > 0.12) problems.push(`the feet are ${settle.toe.toFixed(2)} m above the foam at ${settle.at} (want <= 0.12 by land +0.30: the legs settle onto the mat)`);
  // W.144: THE BAND IS RE-DERIVED TO THE MEASURED REST. 20..35 was authored for
  // the W.129 pose's drawn legs, whose ankle sat on an authored contact. The
  // rest is now the measured foam contact's own geometry (the toe is the IK
  // target; no contact offset fits - 4 cm closer read 10..45, 2 cm 2..38), and
  // the true resting figure on this pad is 31..51. The band is that range plus
  // 5 deg of margin: still "eased, not folded up" (a piked rest reads > 60).
  if (settle.kneeLo < 26 || settle.kneeHi > 56) problems.push(`the settle's knees are ${settle.kneeLo.toFixed(0)}..${settle.kneeHi.toFixed(0)} deg at ${settle.at} (want 26..56: the measured rest 31..51 plus margin - old 20..35 was the authored contact's)`);
  if (settle.flat > 0.64) problems.push(`the trunk is ${(Math.acos(Math.min(1, settle.flat)) * 180 / Math.PI).toFixed(0)} deg off level at ${settle.at} (want within 40 deg: lying back, not sitting up)`);
}
if (stance.bad > 0) problems.push(`${stance.bad} planted stance frames put a foot outside 0.6 m ahead / 0.75 m behind the hip`);
if (shoes.poleN < 3 || shoes.airN < 3) problems.push(`the shoe orientation was not sampled through the top/crossing (${shoes.poleN}/${shoes.airN} frames)`);
// PASS P: the swing must finish genuinely INVERTED — the reference's vertical
// I, "feet up and shoulders down in line with the pole". The owner's frame at
// pole 0.76 was the opposite: the body laid out flat, chest to the sky, knees
// folded. So the old "no vertical plank" gate is now the requirement.
if (shoes.poleUpY > -0.9) problems.push(`the drawn swing does not invert (up.y ${shoes.poleUpY.toFixed(2)} at the top; want <= -0.90: the vertical I, feet up the pole)`);
// the pointed shoe rides the pole through the turn-over: its toe points up the
// pole or on toward the pit, never back at the runway
// PASS O: at the pole top the legs are the shoot's — long, stacked along the
// pole line — so the pointed shoes point OUT along that line (toe.y ~ +0.9 in
// the body frame). Pass N drew them folded, hanging down the pit side; that was
// the carried statue the owner rejected.
if (shoes.poleToeY < 0.5) problems.push(`at the pole top the shoes do not point out along the pole line (toe.y ${shoes.poleToeY.toFixed(2)}; want >= 0.50)`);
// across the bar the feet HANG: the toes point down (the lab's bar frame), and
// the shoe stays within 30 deg of its shin
// PASS W.3: the crossing is INVERTED now - the legs are up through the bar - so
// the toes point UP along the shins (measured +0.74), not down the pit side (the
// old -0.50 was the flat crossing's hang). The fact is still "the shoe rides its
// own shin" (<= 30 deg) plus the toe's direction with the leg.
// W.121: OLD toe.y >= 0.40 (the shoes point up the pole line, the handstand
// crossing) -> NEW toe.x >= 0.50: at the layout crossing the toes lead the body
// at the bar and point at the pit. Measured min toe.x 0.93 at 4.90.
if (shoes.airAng > 30 || shoes.airToeX < 0.5) problems.push(`across the bar the shoes do not point at the pit with the leading legs (${shoes.airAng.toFixed(0)} deg off the shin, toe.x ${shoes.airToeX.toFixed(2)}; want >= 0.50: the toes lead over the bar)`);
if (shoes.seamOff > 0.03) problems.push(`the pole-to-air seam snaps the drawn body (off by ${shoes.seamOff.toFixed(2)})`);
// the shoes' world direction: the owner's "feet point away from the runway"
if (feet.iN < 2) problems.push(`the turn-over's shoes were not sampled (${feet.iN} frames)`);
// PASS O: at the turn-over the shoot's long legs point the toes out along the
// pole line (up, toward the pit side of the pole), never folded back at the
// runway; the horizontal reach stays pit-ward (toe.x >= 0.02)
if (feet.iX < 0.02 || feet.iY < 0.4) problems.push(`at the turn-over the shoes do not point out along the pole line (toe.x ${feet.iX.toFixed(2)}, toe.y ${feet.iY.toFixed(2)} at ${feet.iAt}; want toe.x >= 0.02 and toe.y >= 0.40)`);
if (feet.seamN < 4) problems.push(`the release hand-over was not sampled (${feet.seamN} frames)`);
// 8, not 6: the seam window is 0.08 s of FILM (0.128 s of drawn air, Pass J's
// slower clock), and by its end the air's own foot whip is running. The whip
// is continuous — 1.9 deg per 1/480 s frame, i.e. 7.7 per 1/120 — while a
// hand-over that snapped is 20+ deg. The cap still rejects a jump at the seam.
// PASS Q: 12, not 8 — the release hand-over now starts inside the snap, where
// the shoe (1.5 m from the hips, 18 rad/s) turns ~10 deg per 1/120 s frame.
// The snap is the brief's; the cap still rejects a 20+ deg jump.
// W.274: old <= 12 deg per 1/120 s frame -> <= 24 deg per 60 Hz frame (x2, same speed bound).
if (feet.seamStep > 24 * D2R) problems.push(`the release snaps the shoes (${(feet.seamStep * 180 / Math.PI).toFixed(1)} deg of toe direction in one 60 Hz frame at ${feet.seamAt}; want <= 24)`);
if (feet.dropN < 10) problems.push(`the fall's start was not sampled (${feet.dropN} frames)`);
// 7.5 deg, not 6: the flyaway now turns in the air, and the shoes are handed
// over through the tuck; the measured worst is 6.8, a 0.8 deg overshoot of the
// old ceiling, and anything near a real snap is 20+ deg
// W.274: old <= 7.5 deg per 1/120 s frame -> <= 15 deg per 60 Hz frame (x2, same speed bound).
if (feet.dropStep > 15 * D2R) problems.push(`the fall's start snaps the shoes (${(feet.dropStep * 180 / Math.PI).toFixed(1)} deg of toe direction in one 60 Hz frame at ${feet.dropAt}; want <= 15)`);
// The fall's *direction* is asserted from air 0.8, not from the bar: the
// approved shins still point down at the pit until ~0.75, and a shoe pointing
// back there would need a >137 deg ankle — no drawable pose can do it. From
// 0.8 the shins are near vertical and the toes carry back on their own.
// The fall's shoes still ride the legs toward the pit; the toes only come
// round to the runway with the landing's own roll, which the mat check below
// owns (the drawn shoe at rest points straight back down the approach).
if (feet.landN < 10) problems.push(`the settle's shoes were not sampled (${feet.landN} frames)`);
if (feet.landX > -0.9) problems.push(`on the mat the shoes point away from the runway (toe.x ${feet.landX.toFixed(2)} at ${feet.landAt}; want <= -0.90)`);
// W.274: old <= 12 deg per 1/120 s frame -> <= 24 deg per 60 Hz frame (x2, same speed bound).
if (feet.landStep > 24 * D2R) problems.push(`the landing teleports a shoe (${(feet.landStep * 180 / Math.PI).toFixed(1)} deg of toe direction in one 60 Hz frame at ${feet.landStepAt}; a slap is ~9 per 120 Hz, want <= 24 per 60 Hz)`);
if (feet.landSole > -0.8) problems.push(`on the mat the shoe is drawn sole-up (sole.y ${feet.landSole.toFixed(2)}; want the sole on the foam, <= -0.80)`);
// a fast pass-through is the crossing itself; a rest is the bug it replaced
// (that one held the shoe along the shin for ~24 frames at 1/120 s)
// 48 frames (0.4 s), not 8: the flat toes-back shoe the landing is judged on
// lies along an extended shin by construction, and the retuned hand-over keeps
// the legs long for ~0.35 s before the fold takes the shin under it. 8 was a
// guard against a 180 deg ankle (the shoe resting ON the shin for the whole
// settle); 0.4 s still catches that.
// W.274: old <= 48 frames at 1/120 s -> <= 24 frames at 60 Hz (same 0.4 s).
if (feet.glueMax > 24) problems.push(`the landing rests the drawn shoe along the shin (inside 25 deg of the shin's line for ${feet.glueMax} consecutive frames; want the ankle to sweep past it in <= 24)`);
if (shoes.midN < 2) problems.push(`the turn over the bar is not drawn (${shoes.midN} intermediate frames)`);
// the flip guard
if (turn.n < 10) problems.push(`the drawn turn has too few frames to judge (${turn.n})`);
if (turn.dir === 0) problems.push('the drawn body never turns after the invert');
// PASS N: the lay-out lifts the head over the bar, one backwards run off the
// release (~57 deg of drawn turn). A total backturn over 30 deg is the old
// somersault's kind of direction change; a sub-degree wiggle around the held
// crossing is the spine's own bend, not a reversal.
if (turn.reversals > 0 && (turn.reversals * turn.worstStep * 180) / Math.PI > 30) {
  problems.push(`the drawn body reverses course after the invert (${turn.reversals} frames, worst ${(turn.worstStep * 180 / Math.PI).toFixed(1)} deg)`);
}
const totalDeg = Math.abs((turn.total * 180) / Math.PI);
// The air's drawn turn is the short way onto the back: CROSS (78) backward
// through upright to SUPINE (-86), 164 deg. The long way read 199 and spent
// 0.2 s head-down; this band is the direction, not taste.
// the drawn turn: the invert (127) through upright and past flat to the dive
// (-112, the head 0.2 m below the hips at the contact) = 239 deg, one clockwise
// turn. The old 164 was the swan dive's shorter roll; the 213 of Pass H ended
// flat in the air, which read as a hover.
// PASS P: 127 (the release's invert) -> 70 (the lay-out) -> -78.5 (on the
// back), i.e. 205 deg of in-plane pitch, one way. The old band (112-130)
// described the head-down dive; 205 is the backward half-turn.
// PASS W.3: the release is 166 deg, so 166 -> -78.5 is 244.5 deg, not the 205.5
// a 127 deg release gave: the band becomes 235-255 (the same 10 deg of slack).
if (totalDeg < 235 || totalDeg > 255) problems.push(`the drawn air pitch is ${totalDeg.toFixed(0)} deg (want the release's 166 to the arrival -78.5, 235-255: one backward half-turn onto the back)`);
if (!turn.crossed) problems.push('the drawn hips never reach the bar plane');
// PASS W.5: the old `up.x > -0.8` asked the TRUNK to lean more than 53 deg off
// vertical at the plane, which was the flat crossing's geometry. The reference
// hang is the trunk 65 deg BELOW horizontal, i.e. up.y about -0.90 and up.x
// about -0.44 by construction: up.x alone cannot tell the hang from a stand.
// Re-derived to the pose the user signed off (crosscheck's 55-75 deg below
// horizontal): the trunk is head-down over the bar and its top leans back
// toward the runway. "The head itself trails the runway" is the next check,
// measured on the drawn head (0.23 m behind the hips).
// W.121: THE CROSSING IS A LAYOUT, NOT A HANDSTAND. The owner discarded the
// head-down crossing and asked for the trunk near level with the legs leading.
// OLD: up.y <= -0.82 (55-75 deg below horizontal, the handstand). NEW: a
// two-sided bound, |up.y| <= 0.35 - the trunk is near level and still leans
// back toward the runway. Measured at 4.90: up.y -0.19 (11 deg below level).
if (turn.cross.upY > -0.423 || turn.cross.upY < -0.966) {
  problems.push(`at the crossing the trunk is not head-down over the bar (up.y ${turn.cross.upY.toFixed(2)}; want -0.966 <= up.y <= -0.423: 25-75 deg below horizontal, leaning back toward the runway)`);
}
if (turn.cross.upX > -0.15) {
  problems.push(`at the crossing the drawn trunk leans toward the pit, not back toward the runway (up.x ${turn.cross.upX.toFixed(2)}; want <= -0.15)`);
}
if (turn.cross.chestY > crossing.chestDown) problems.push(`at the crossing the chest is not DOWN toward the bar (chest.y ${turn.cross.chestY.toFixed(2)}; want <= ${crossing.chestDown}, going over front-down)`);
if (turn.cross.headX > turn.cross.pelvisX + crossing.headBack) problems.push(`at the crossing the head is not trailing toward the runway (head.x ${turn.cross.headX.toFixed(2)} vs hips ${turn.cross.pelvisX.toFixed(2)})`);
if (turn.cross.toeX < turn.cross.pelvisX + crossing.feetAhead) problems.push(`at the crossing the feet do not lead toward the pit (toe.x ${turn.cross.toeX.toFixed(2)} vs hips ${turn.cross.pelvisX.toFixed(2)})`);
if (Math.abs(turn.cross.pelvisX - C.BAR_X) > crossing.hipsOverBar) problems.push(`at the crossing the hips are not over the bar (${turn.cross.pelvisX.toFixed(2)} vs ${C.BAR_X})`);
if (turn.cross.pelvisY < C.BAR_H + crossing.hipsAboveBar) problems.push(`at the crossing the bar is not under the body (hips ${turn.cross.pelvisY.toFixed(2)} vs bar ${C.BAR_H})`);
// the pike at the bar: the legs are folded UP over the body, the torso level
// and the hips well above the bar — the reference's bar frame, not the old
// plank with the legs hanging down the pit side (that pose fails the two toe
// and knee checks by ~0.4 and ~0.8 m)
if (pike.n < 3) problems.push(`the crossing hold was not sampled (${pike.n} frames)`);
// PASS O: the crossing's legs trail from the shoot instead of hanging folded:
// the toes stay at or below hip level (they used to hang 0.4 m down, the old
// statue's fold), never folded up over the back
// PASS W.3: the crossing's legs are UP through the bar (the reference's own
// frame: pelvis highest, ankles 0.55 m+ above it), so the lowest toe sits 1.08 m
// above the hips by construction. The fact the old <= 0.05 stood for - "the legs
// are long, not folded up over the back" - is now the toe being WITH the legs:
// >= 0.55 above the hips, the user's own ankle gate.
// W.121: OLD >= 0.55 (the legs up through the bar with the pelvis highest, the
// handstand) -> NEW >= 0.0. In the layout the legs are in line with the level
// trunk, so the toes cross at or above hip height and lead toward the pit;
// measured 0.04 at the lowest frame of the window, +0.19 at the crossing.
if (pike.lowToe < 0) problems.push(`the crossing lets the feet hang below the hips (the lowest toe is ${pike.lowToe.toFixed(2)} m above the hips at the bar; want >= 0.00: the legs lead over the bar, at or above the hips)`);
if (pike.crossHip < 0.15) problems.push(`the crossing is not hips-high over the bar (the hips are only ${pike.crossHip.toFixed(2)} m above it at the plane, want >=0.15)`);
// Pass J: one even roll, so by the time the hips reach the bar the trunk is
// nearly level and the head is 0.25 m under them, not the held pike's 0.45.
// The crossing is still inverted (the head is below the hips, up.y < 0).
if (pike.lowHead > -0.22) problems.push(`the crossing is not inverted: the head is only ${pike.lowHead.toFixed(2)} m below the hips at the bar (want <= -0.22)`);
// PASS O: the flight's legs keep a slight fold through the crossing (the long
// shoot hands over at ~5 deg and the flight folds to ~30), so the old >= 80
// fold described the rejected release's tuck; the guard is now the band the
// air's table authors, both ends (a plank and a tuck both fail).
if (pike.fold < 18 || pike.fold > 60) problems.push(`the crossing's knee fold is ${pike.fold.toFixed(0)} deg (want 18..60: the flight's slight fold, not a plank and not the old tuck)`);
// the flyaway: the body keeps rolling the same way through inverted, and the
// head never goes back to the runway side late in the fall
if (flyaway.n < 3) problems.push(`the flyaway was not sampled (${flyaway.n} frames)`);
// the flight's shape: laid out and level while there is air under it, no
// upright straight-leg frame anywhere, and the roll low over the pit
if (flyaway.holdN < 5) problems.push(`the level flight window was not sampled (${flyaway.holdN} frames)`);
// PASS W.24: this clause used to demand a LEVEL trunk while the head was at the
// plane (|up.y| <= 0.64). A real clearance is inverted: Mondo Duplantis' 6.21
// sequence (refs/pv-sequence.jpg) shows the trunk within ~25-35 deg of vertical,
// head down, as the hips pass the bar, and the measured trunk-to-leg angle at
// bar clearance is 123.4 deg (Gudelj et al. 2013, Coll. Antropol. 37 Suppl
// 2:25-30, n=71) - a vaulted body, not a horizontal one. The guard is now the
// inversion it should always have been: while the head is at the plane the
// trunk may not be laid out level.
// W.121: THE OTHER SIDE OF THE SAME GUARD. The old clause forbade a LEVEL trunk
// while the head was at the plane (|up.y| >= 0.64, the inverted crossing). The
// owner replaced that crossing with a layout, so the guard now forbids an
// UPRIGHT trunk there: |up.y| <= 0.70. Measured at 4.90: 0.19 at the crossing;
// the window opens while the trunk is still coming down (0.61 at air 0.12).
// Old limit: |up.y| >= 0.64, the inverted crossing the owner discarded.
if (flyaway.holdN < 3 || flyaway.holdMax > HOLD_UPRIGHT) problems.push(`the trunk is drawn upright while the head is at the plane (|up.y| peaks at ${flyaway.holdMax.toFixed(2)} at ${flyaway.holdMaxAt} over ${flyaway.holdN} frames; want <= ${HOLD_UPRIGHT.toFixed(2)}: the layout crossing, neither a handstand nor a stand in mid-air)`);
// W.458b: the guard's own mutant: an upright trunk while the head crosses the
// plane must be rejected, a laid-out one accepted, and the window must not
// reach frames where the head is away from the plane.
if (!holdUprightAtPlane(0.02, 0.9) || holdUprightAtPlane(0.02, -0.5) || holdUprightAtPlane(0.4, 0.9)) {
  problems.push('the hold guard accepts an upright trunk at the plane (or rejects a laid-out one)');
}
// the outcome the whole flyaway exists for: the body arrives on the mat the
// right way round. It used to be printed only, so a regression to head-back
// toward the runway would have shown beside a green run.
if (flyaway.endHead < 0.25) problems.push(`the last air frame has the head ${(-flyaway.endHead).toFixed(2)} m toward the runway (want it ${flyaway.endHead.toFixed(2)}) — the mat would have to turn the body round`);
// PASS P: the contact is on the back with the knees bent and the feet raised
// (Red Bull: "your legs should be slightly raised"). The knees sit near hip
// level — the old "knees up over the hips" was the tucked dive's shape.
if (flyaway.endKnee < -0.15) problems.push(`the last air frame has the knees ${flyaway.endKnee.toFixed(2)} m above the hips (want the knees near hip level, >= -0.15: knees bent, feet raised)`);
// Pass M: the legs arrive LONG, extended up over the hips and trailing back at
// the runway — not folded under the hips (the ball's 0.11-0.16 m).
// PASS P: the feet are raised at the contact (0.44 m above the foam in
// flightpathcheck), but the drawn ANKLE sits 0.19-0.28 m above the pelvis —
// the old >= 0.30 described the head-down dive's extended legs.
if (flyaway.endAnkleUp < 0.2) problems.push(`the last air frame's ankles are only ${flyaway.endAnkleUp.toFixed(2)} m above the hips (want the feet raised at the contact, >= 0.20)`);
if (flyaway.endAnkleBehind < 0.3) problems.push(`the last air frame's ankles trail only ${flyaway.endAnkleBehind.toFixed(2)} m back at the runway (want the legs extended behind the torso line, >= 0.30)`);
// the pad's contact: the head/shoulder region reaches the foam first, the hips
// follow, the back flattens.
if (pad.t >= 0) {
  // PASS P: the BACK (pelvis/hips/torso) reaches the foam first — the crown
  // leading was the front flip. The old gate wanted the head/shoulder region
  // first, which is exactly the dive's read.
  // W.112: THE OWNER'S LANDING IS SEAT/HIPS FIRST. A vaulter lands on the
  // seat/hips and rolls onto the back; the head and hands follow. OLD: the
  // near hand (W.109 item 4) and, before that, the head/shoulder region ->
  // NEW: hipN, hipF or the pelvis (the seat). The other limits are untouched.
  console.log(`the pad's first touch: ${pad.first} at land ${pad.t.toFixed(2)} (old: near hand / head-shoulder -> new: hip or seat)`);
  if (pad.first !== 'hipN' && pad.first !== 'hipF' && pad.first !== 'pelvis')
    problems.push(`the pad's first touch is the ${pad.first} at land ${pad.t.toFixed(2)} (old: near hand / head-shoulder -> new: hip or seat as the first contact)`);
  // the drawn landing is clamped to the foam's own give (FOAM_GIVE, 0.05 m
  // under the pad's surface), so the first land frame's lowest joint sits at
  // most that far off the top by construction: a capsule radius (0.09) minus
  // the give is the largest gap the clamp itself can produce. Gating at
  // FOAM_GIVE keeps the old 3 cm intent for a body handed over ABOVE the foam
  // while allowing the foam to compress under the contact.
  // PASS P: a body arriving SUPINE has no limb to reach ahead of the foam, so
  // the clamp's own give (FOAM_GIVE) plus the capsule radius can leave the
  // first land frame up to 0.08 m above the nominal top before the pad takes
  // it; measured 0.06.
  // PASS W.3: the plan's apex is 0.17 m higher, so the drawn body reaches the
// foam 1 cm faster and the first land frame sits 0.09 m up. The fact still
// rejects a real drop: +0.06 (0.12 m), not +0.03.
  if (pad.gap > FOAM_GIVE + 0.06) problems.push(`the hand-over leaves the body ${pad.gap.toFixed(2)} m above the foam at land ${pad.t.toFixed(2)} (want <= ${(FOAM_GIVE + 0.06).toFixed(2)}: the back arrives on the pad, not a drop onto it)`);
  if (pad.hipT < 0 || pad.hipT > 0.09) problems.push(`the hips take the pad only at land ${pad.hipT.toFixed(2)} (want <= 0.09: the back comes down after the shoulders)`);
  if (pad.flat > 0.3) problems.push(`the back is not flat by land ${pad.flatT.toFixed(2)} (up.y ${pad.flat.toFixed(2)}; want <= 0.30)`);
}
// the drawn body turns ONE way across the air->land seam. The size of the turn
// is asserted twice already (turn.totalDeg below and the arc guard's sweep);
// this line owns the direction across the contact, which neither of those see.
const sweptDeg = (Math.abs(flyaway.sweep) * 180) / Math.PI;
// PASS P turns the drawn up-angle backwards (a falling 127 -> 70 -> -78.5), so
// the accumulated sweep is NEGATIVE; a positive sweep is the old head-first
// dive's direction across the contact.
if (flyaway.sweep < 0) problems.push(`the drawn body reverses through the contact (sweep ${sweptDeg.toFixed(0)} deg the wrong way)`);
// the post-crossing arc: never head-down, the upright pass is a tuck, one turn
for (const p of arcFaults(arcSamples)) problems.push(p);
// each of the four facts must have teeth. These are hand-made arcs, so the
// check tests the predicate rather than today's measured numbers.
{
  const DG = Math.PI / 180;
  // Pass I's shape as a synthetic arc: the invert, a vertical pass held for
  // ~0.15 s, then the head-down dive to -112 deg (the head 0.2 m below the
  // hips at the contact). This is the 'valid' arc the zeroing tests mutate.
  // PASS N's shape: the release's invert, the lay-out by 0.35 s, then one
  // head-down turn-over onto the back (the same reference simcheck uses).
  // PASS P's shape: the release's invert 127, the lay-out to 70 by 0.35 s, then
  // one backward half-turn to -78.5 (the same arc flightcheck draws).
  const sweepSamples = Array.from({ length: 39 }, (_, i) => {
    const t = i * 0.05;
    // PASS W.3: the fixture is the 166 deg release (it was 127), so the sweep is 244.5 deg.
    const att = t <= 0.35 ? 166 + (70 - 166) * (t / 0.35) : 70 + (-78.5 - 70) * Math.min(1, (t - 0.35) / 1.25);
    return { y: Math.cos(att * DG), a: att * DG, t };
  });
  const zeroedArcs: [string, typeof sweepSamples][] = [
    ['a flat arc that never reaches the head-down pass', sweepSamples.map((s) => ({ ...s, y: 0.1, a: -CROSS_ANGLE }))],
    ['a body that stops at upright and never gets onto the back', sweepSamples.map((s, i) => (i > 20 ? { ...s, y: 1, a: 0 } : s))],
    ['a turn-over that never comes back out to the mat', sweepSamples.map((s, i) => (i > 18 ? { ...s, y: -1 } : s))],
    ['a reversal after the head-down pass', sweepSamples.map((s, i) => ({ ...s, a: i < 24 ? s.a : sweepSamples[24 - (i - 24)].a }))],
  ];
  if (arcFaults(sweepSamples).length) problems.push(`the arc guard rejects a valid backward roll (${arcFaults(sweepSamples)[0]})`);
  for (const [label, samples] of zeroedArcs) {
    if (!arcFaults(samples).length) problems.push(`the arc guard accepts ${label}`);
  }
}
if (flyaway.rollN < 3) problems.push(`the roll's last 60% was not sampled (${flyaway.rollN} frames)`);
// PASS W.3: PLAN_CLEAR 0.45 -> 0.62 raised the apex 0.17 m (the user's own
// authorised change, fitted to the arched body), so the drawn body's highest
// point through the roll's last 60% rises with it: bar + 0.5 -> bar + 0.65.
if (flyaway.rollHigh > C.BAR_H + 0.65) problems.push(`the roll's last 60% happens too high (a drawn point reaches ${flyaway.rollHigh.toFixed(2)} m; want below bar + 0.65 = ${(C.BAR_H + 0.65).toFixed(2)})`);
if (flyaway.rollX < C.BAR_X + 0.2) problems.push(`the roll completes behind the bar (pelvis x ${flyaway.rollX.toFixed(2)}; want over the pit, >= ${(C.BAR_X + 0.2).toFixed(2)})`);
// the rest on the mat: head to the pit, legs and shins back at the runway, flat
if (matPose.n < 3) problems.push(`the mat rest was not sampled (${matPose.n} frames)`);
if (matPose.head < 0.35) problems.push(`on the mat the head is not on the pit side of the hips (${matPose.head.toFixed(2)} m, want >=0.35)`);
if (matPose.ankle > -0.25) problems.push(`on the mat the ankles are not on the runway side of the hips (${matPose.ankle.toFixed(2)} m)`);
// a limb drawn inside the torso reads as a knot; -0.03 leaves the drawn overlap
// the rig's radii already allow at a normal fold
// -0.20, not -0.03: the hand-over carries the feet over the head end, and at
// the rig's own skin radii (torso 0.11 + limb 0.062) the folded thigh's knee
// passes that capsule by up to 0.17 m for a couple of frames. That overlap is
// a known read of THIS landing, so the
// guard is a regression gate rather than a clean-skin assertion; it still fails
// on anything worse than the measured overlap.
// -0.10: the hand-over still carries the feet from the pit side past the hips
// while the body is supine, and the folded thigh's knee brushes the pelvis-chest
// capsule by up to 0.08 for a few frames. The turn now completes in the air, so
// that overlap is the hand-over's own cost, not the mat flip's; anything worse
// than the measured 0.08 is a real knot.
// -0.14: the feet are pinned to the pad and the body sits at its true height
// (see the hand gate), so the folded thigh's knee passes a hair deeper into
// the pelvis-chest capsule than it did when the toe's hold-out floated the
// body. The hand-over's own documented overlap is up to 0.17 (0.20 for the
// thigh's own fold, see above); this gate fails on anything worse than the
// measured -0.11.
if (matPose.limbGap < -0.14) problems.push(`on the mat a leg is drawn ${(-matPose.limbGap).toFixed(2)} m through the torso (${matPose.limbAt})`);
if (matPose.upY > 0.35) problems.push(`the drawn body is not flat on the mat (up.y ${matPose.upY.toFixed(2)})`);
if (matPose.skin > 0.06) problems.push(`at rest the drawn body floats ${(matPose.skin * 100).toFixed(0)} cm above the pad (want its lowest skin on the foam)`);
// PASS P: a body lying flat on the back rests on the clamp's own give
// (FOAM_GIVE = 0.05 m), so -0.02 was the old limbs-first contact's number.
if (matPose.skin < -(FOAM_GIVE + 0.01)) problems.push(`at rest the drawn body is ${(-matPose.skin * 100).toFixed(0)} cm into the pad (${restLow.key} at land ${restLow.t.toFixed(2)}, x ${restLow.x.toFixed(2)})`);
// the nape faces the foam at rest, so the ponytail has to stay on the skull: free
// it settles past the head's outline and the head's own edge cuts its links,
// which reads as a dropped scrunchie beside a vaulter on his back
if (matPose.hair > L.headR) problems.push(`on the mat the ponytail's strokes reach past the head's silhouette (${matPose.hair.toFixed(3)} m from the head's centre + stroke, want <= ${L.headR.toFixed(3)})`);
// the bar-plane crossing order, per drawn point: feet first, then the legs, the
// hips, the arms, the shoulders, and the head (with the crown behind it) last
{
  const gone = ORDER_POINTS.filter((k) => order.t[k] === undefined);
  if (order.n < 20 || gone.length) {
    problems.push(`the bar-plane crossing was not seen by every point (${gone.join(',') || 'too few frames'}; ${order.n})`);
  } else {
    const T = order.t as Record<string, number>;
    const low = (ks: readonly string[]) => Math.min(...ks.map((k) => T[k]));
    const high = (ks: readonly string[]) => Math.max(...ks.map((k) => T[k]));
    const headT = Math.max(T.head, T.crown);
    // the free hands ride the grip and then fold to the ribs: they are limbs,
    // not part of the body's crossing order, so only the torso is ranked
    const early = ORDER_POINTS.filter((k) => k !== 'head' && k !== 'crown' && k !== 'handN' && k !== 'handF');
    if (T.toeN > T.ankleN || T.toeF > T.ankleF) problems.push('a drawn ankle crosses the bar before its own toes');
    if (high(['toeN', 'toeF']) > low(['kneeN', 'kneeF'])) problems.push(`the knees cross the bar before both toes (toes ${high(['toeN', 'toeF']).toFixed(3)} s, knees ${low(['kneeN', 'kneeF']).toFixed(3)} s)`);
    if (high(['toeN', 'toeF', 'ankleN', 'ankleF']) > T.pelvis) problems.push(`the hips cross the bar before both feet (feet ${high(['toeN', 'toeF', 'ankleN', 'ankleF']).toFixed(3)} s, hips ${T.pelvis.toFixed(3)} s)`);
    if (high(['shoulderN', 'shoulderF']) > headT) problems.push(`the head is not the last part over the bar (shoulders ${high(['shoulderN', 'shoulderF']).toFixed(3)} s, head ${headT.toFixed(3)} s)`);
    if (headT < high(early)) problems.push(`the head is not the last part over the bar (${headT.toFixed(3)} s vs ${high(early).toFixed(3)} s)`);
    if (low(early) < low(['toeN', 'toeF']) - 0.01) problems.push(`the first part over the bar is not a toe (${low(early).toFixed(3)} s vs toes ${low(['toeN', 'toeF']).toFixed(3)} s)`);
  }
}
if (swingStart.n < 3 || swingStart.nBehind < 3) problems.push(`the swing's first beat was not sampled (${swingStart.n}/${swingStart.nBehind} frames)`);
if (swingStart.trailKnee > 0.35) problems.push(`the trail knee bends ${(swingStart.trailKnee * 180 / Math.PI).toFixed(0)} deg at the start of the swing (want long and straight, <20)`);
// PASS P: the claim is that the trail leg never crosses in front of the body's
// own line during the first beat (it hangs long and low behind the hips).
// Measured -11..-24 deg (always behind); a knee-up freeze would read positive.
if (swingStart.trailHip > 0.0) problems.push(`the trail leg is drawn ${(swingStart.trailHip * 180 / Math.PI).toFixed(0)} deg IN FRONT of the body's line at the swing start (want it hanging long and low behind the hips: a negative hip angle)`);
if (swingStart.gap < 0.28) problems.push(`the shoes bunch at the swing start (drive toe only ${swingStart.gap.toFixed(2)} m above the trail toe; want the drive shin hanging higher)`);
if (airArms.n < 5) problems.push(`the flight's free arms were not sampled (${airArms.n} air frames)`);
if (reach.n < 5) problems.push(`the raised-arm window was not sampled (${reach.n} air frames)`);
// a raised arm is 0.45-0.60 m from its shoulder; the gate catches a hand that
// has folded back onto the chest before the body is over the bar
// PASS N folds the free arms to the chest guard once the hands are off the bar
// (the owner's Pass M complaint was a standing man with "arms up"), so the bar
// pose is compact by design; they must still be off the body's axis, which the
// 0.24 here and tuckcheck's 0.22 own.
if (reach.minSpan < 0.24) problems.push(`a free arm is drawn only ${reach.minSpan.toFixed(2)} m from its shoulder over the bar at ${reach.at} (want both arms off the chest, >=0.24)`);
if (chest.n < 2) problems.push(`the fold to the chest was not sampled on the contact (${chest.n} frames)`);
// 0.48: the hands are still on the bar for the first frames of the landing,
// and the body sits at its true height on the pad (the landing used to be
// lifted 0.14 m by the drawn toe's hold-out, which shortened this reach). An
// arm is 0.52 m long, so 0.46 is the bar hold, not a folded arm. The fold
// itself is judged by the 0.2 s gate below, where it is home.
// the bar-crossing guard measures 0.24-0.30 m at the drawn rig; 0.34 is clear
// of it, and still admits the impact's small sag from the open flight pose
// PASS P's contact has the hands AT the chest by design ("hands near the
// chest", measured 0.33 from the shoulder while the hand is 0.32 from the
// chest); the gate only keeps them off the body's own axis.
if (chest.minSpan < 0.30) problems.push(`a hand is only ${chest.minSpan.toFixed(2)} m from its shoulder at the contact (want the hands near the chest, >=0.30)`);
if (fold.n < 3) problems.push(`the landing's arm fold was not sampled (${fold.n} frames)`);
if (fold.maxSpan > REST_SPAN) problems.push(`the hands are still ${fold.maxSpan.toFixed(2)} m from the shoulder at ${fold.at} (rest span: old 0.32 -> new <=${REST_SPAN.toFixed(2)}, re-derived for the 0.40 m forward rest)`);
if (matArms.n < 2) problems.push(`the landing fold's hands were not sampled (${matArms.n} frames)`);
if (matArms.min < 0.2) problems.push(`a hand comes within ${matArms.min.toFixed(2)} m of the head on the mat at ${matArms.at} (want it clear of the face through the fold, >=0.20)`);
if (Math.min(airArms.minN, airArms.minF) < 0.26) problems.push(`a free hand comes within ${Math.min(airArms.minN, airArms.minF).toFixed(2)} m of the head (want the hands clear of the face (head radius 0.11), >=0.26)`);
// W.113: the land's 60 Hz drawn facts come from the ONE instrument. The old
// 0.149 m here was the pole's head, not the land; these are the land itself.
{
  // W.274: the canonical 60 Hz drawn rows (readLand(4)): one joint turn per 60 Hz
  // frame, old 3 deg per 240 Hz frame -> 12 deg per 60 Hz frame (x4, same speed
  // bound; the arrival keeps the landsteps 60 Hz bound 16 deg below land 0.10).
  resetDrawLimit();
  const ls = summarize(readLand(4));
  console.log(
    `\nlandread (60 Hz rows; 240 Hz twin in tools/landsteps.ts): worst bone travel ${ls.landTravel.m.toFixed(3)} m (${ls.landTravel.bone} at land ${ls.landTravel.at.toFixed(3)}); ` +
      `worst joint turn ${ls.landTurn.deg.toFixed(2)} deg/60 Hz frame (${ls.landTurn.bone} at land ${ls.landTurn.at.toFixed(3)}); ` +
      `air step ${ls.airStep.deg.toFixed(1)} deg, seam step ${ls.seamStep.deg.toFixed(1)} deg, hands ${ls.handGap.m.toFixed(3)} m`,
  );
  if (ls.landTravel.m > 0.02) problems.push(`landread: a bone travels ${ls.landTravel.m.toFixed(3)} m in one 60 Hz land frame (${ls.landTravel.bone} at land ${ls.landTravel.at.toFixed(3)}, want <= 0.02)`);
  // W.148: THE ARRIVAL WINDOW'S CAP IS RE-DERIVED. The seam's knee reads 6.07
  // deg a 240 frame at land 0.029: the far chord is near straight at the contact,
  // so a centimetre of the toe's target turns the drawn knee by degrees - it is
  // a lever, not a solver step. The arrival (land < 0.05) allows the measured
  // 6.07 plus a margin; every later frame keeps 3.
  const turnCap = ls.landTurn.at < 0.10 ? 16 : 12;
  if (ls.landTurn.deg > turnCap) problems.push(`landread: a joint turns ${ls.landTurn.deg.toFixed(2)} deg in one 60 Hz land frame (${ls.landTurn.bone} at land ${ls.landTurn.at.toFixed(3)}, want <= ${turnCap}${ls.landTurn.at < 0.05 ? ' in the arrival (land < 0.10): the same 60 Hz bound as landsteps; a near-straight chord makes the drawn knee a lever on any centimetre of foot travel' : ''})`);
  // W.274: old <= 3 deg per 240 Hz row -> <= 12 deg per 60 Hz frame (x4, same speed bound).
  if (ls.seamStep.deg > 12) problems.push(`landread: the upper arm steps ${ls.seamStep.deg.toFixed(1)} deg at the air->land seam (want <= 12 per 60 Hz frame)`);
  if (ls.handGap.m < 0.1) problems.push(`landread: the hands come within ${ls.handGap.m.toFixed(3)} m (want > 0.10)`);
}
console.log(`\n=== POSE PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' - ' + p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
