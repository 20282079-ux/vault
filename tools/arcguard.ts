// The flight's drawn attitude as one predicate, shared by posecheck, simcheck
// and flightcheck so the tool that draws and the tools that measure cannot
// drift.
//
// PASS P. The owner rejected the Pass N/O flight: it went over the bar and then
// dived head-down, crown first, onto the mat — "it has the opportunity to do a
// half back flip and land on the back, but instead it does a front flip for no
// reason to land". The technique standard is the opposite (World Athletics:
// "the vaulter pikes over the bar and falls backwards on to the mat"; NPVCA:
// "keep the head low and the feet high until the hips clear the crossbar... the
// head rises as the torso clears the bar while the hips drop").
//
// So the drawn attitude, measured as `a` in degrees with up = (-sin a, cos a)
// (0 upright, 90 level with the head toward the runway, 180 fully inverted):
//
//  * the release is still the invert: a 166 (PASS W.3: the release moved from
//    127 to 166 deg), up.y -0.97, chest down, head below the hips and back
//    toward the runway;
//  * the lay-out over the bar is unchanged: a falls to 70 by air 0.35, the
//    crossing pose the bar's clearance is measured on;
//  * and then the SAME rotation continues: one monotone turn from 70 down
//    through upright (a 0, up.y +1.00 at air ~1.0) and past it to the arrival
//    attitude AIR_ARRIVE (-78.5, up.y +0.20), where the BACK takes the foam
//    first and the landing adds only its own 5.5 deg settle.
//
// That is ONE rotation of 244 deg (PASS W.3: it was 205 deg with the 127 deg
// release; the 166 deg release adds its own 39 deg), a falling the whole way,
// no reversal at all (the old head-down dive was 127 -> 70 -> 248, i.e. the
// second half climbed back up through head-down with the crown leading).
// Measured: up.y -0.97 at the release, +0.34 at the crossing, +1.00 upright,
// +0.20 at the contact; the chest front*fwd.y -0.24 -> -0.94 -> +0.98.
//
// Facts:
//  * the release is inverted (within 26 deg of head-down at 166 deg);
//  * the trunk comes through upright exactly in the one pass the rotation
//    gives it (it must: that pass is the backward half-turn);
//  * it NEVER comes back to within 35 deg of head-down once it has laid out.
//    PASS W.3: the 166 deg release IS within 35 deg of head-down (up.y -0.97),
//    so this front-flip gate can only be measured AFTER the lay-out - the old
//    'never at all' form was fitted to a 127 deg release (up.y -0.60) and now
//    rejects the release itself;
//  * it arrives on the back: up.y +0.10..+0.35;
//  * the in-plane pitch is ~244 deg and monotone (no back-turn at all).

/** The release's invert: the drawn chest is down and the head is below the
 *  hips. PASS W.3: the release is at 166 deg, up.y -0.97 measured, so the gate
 *  is within 26 deg of head-down (-0.90). The old -0.55 was a 127 deg gate. */
export const ARC_START_Y = -0.9;
/** The upright crossing: the backward half-turn takes the trunk through
 *  vertical (up.y +1.00 measured). A flight that never gets here is still
 *  diving crown-first. */
export const ARC_UPRIGHT_MIN = 0.9;
/** Within 35 deg of head-down is the front flip the owner rejected:
 *  up.y = -cos(35 deg) = -0.82. Measured after the lay-out (the lay-out ends by
 *  air 0.35, ARC_LAYOUT_T): the drawn minimum there is the lay-out's own turn,
 *  never below -0.55. */
export const ARC_HEAD_DOWN = -0.82;
/** The earliest drawn air second the front-flip gate may measure from. The 166
 *  deg RELEASE is itself within 35 deg of head-down (up.y -0.97), so the
 *  release-to-lay-out rise necessarily passes through -0.82 and the gate can
 *  only start after it.
 *
 *  PASS W.5: this used to be the lay-out's whole answer ("a falls to 70 by air
 *  0.35") and the gate ran from 0.35 s. W.4 holds the invert through the bar's
 *  plane and only then lays out, so the hold's exit moved to 0.683 s at 4.60,
 *  0.700 at 4.90, 0.775 at 5.90 and 0.796 at 6.05 (measured) — a 0.35 s clock
 *  spent the whole gate on the signed-off crossing pose (up.y -0.90) and read
 *  it as a front flip. 0.35 stays as the FLOOR (a flight may never be measured
 *  inside the release's own rise); the state gate below is what makes it
 *  honest on every clock. */
export const ARC_LAYOUT_T = 0.35;
/** PASS W.5: the state gate. The front-flip check starts once the trunk has
 *  actually RISEN out of the invert (up.y above -0.55, the lay-out's own
 *  halfway point, measured -0.51 at air 0.70 on the ideal vault) and then runs
 *  to the contact. A fixed clock cannot do this now: the hold is as long as the
 *  crossing takes, and a body that dives back to head-down at any point after
 *  it has risen is caught whatever the clock says. Strictly stronger than the
 *  old fixed 0.35 s window, which started mid-hold and so measured the hold. */
export const ARC_LAYOUT_RISEN = -0.55;
/** The contact's attitude: 11.5-20 deg above level, head pit-side. AIR_ARRIVE
 *  is -78.5 (up.y +0.20); 0.10..0.35 is the brief's "trunk 0-30 deg off
 *  horizontal, chest up" with the sampling clock's slack. */
export const ARC_END_Y_MIN = 0.1;
export const ARC_END_Y_MAX = 0.35;
/** The drawn in-plane pitch, release -> contact. PASS W.3: the release is 166
 *  deg, so 166 -> -78.5 is 244.5 deg one way (the old 195-216 was 127 -> -78.5
 *  = 205.5). 9 deg of slack covers the sampling clock; 230 still fails a body
 *  that under-rotated and 255 fails one that over-rotated. */
export const ARC_SWEEP_MIN = 235;
export const ARC_SWEEP_MAX = 255;
/** Total motion AGAINST the net turn. Pass P has none after the release: the
 *  lay-out is the first half of the same rotation. A degree of slack is the
 *  spine's own bend under the drawn clock. */
export const ARC_BACK_MAX = 3;

export type ArcSample = { y: number; a: number; t: number };

export interface ArcFacts {
  minY: number;
  maxY: number;
  minAt: string;
  maxAt: string;
  /** drawn up.y on the first air frame (the release) */
  startY: number;
  /** drawn up.y over the last air frames (the arrival) */
  endY: number;
  /** the signed in-plane pitch from the release to the last air frame */
  sweepDeg: number;
  /** the drawn up.y's minimum AFTER the lay-out (see arcFaults) */
  minLayOutY: number;
  /** total motion AGAINST the net turn's direction */
  backDeg: number;
  backAt: string;
  /** how much of that back-turn happens after the upright crossing */
  backAfterPassDeg: number;
  reversals: number;
  revAt: string;
}

export function arcFacts(samples: ArcSample[]): ArcFacts {
  const at = (t: number): string => `air@${t.toFixed(2)}`;
  const facts: ArcFacts = {
    minY: 9,
    maxY: -9,
    minAt: '',
    maxAt: '',
    minLayOutY: 9,
    startY: samples.length ? samples[0].y : 9,
    endY: 9,
    sweepDeg: 0,
    backDeg: 0,
    backAt: '',
    backAfterPassDeg: 0,
    reversals: 0,
    revAt: '',
  };
  let prev: number | null = null;
  for (const s of samples) {
    if (s.y < facts.minY) {
      facts.minY = s.y;
      facts.minAt = at(s.t);
    }
    if (s.y > facts.maxY) {
      facts.maxY = s.y;
      facts.maxAt = at(s.t);
    }
    if (prev !== null) {
      const step = Math.atan2(Math.sin(s.a - prev), Math.cos(s.a - prev));
      facts.sweepDeg += (step * 180) / Math.PI;
    }
    prev = s.a;
  }
  // PASS W.3: the front-flip minimum is measured AFTER the lay-out, so a 166
  // deg RELEASE - which is itself within 35 deg of head-down - is not a fault,
  // while a body that climbs back down to head-down is.
  // PASS W.5: "after the lay-out" is a STATE, not a clock: the first sample
  // past ARC_LAYOUT_T where the trunk has risen above ARC_LAYOUT_RISEN. The
  // W.4 hold keeps the trunk at the crossing pose (up.y -0.90) until the bar is
  // cleared, and a fixed 0.35 s clock measured that hold as the fault.
  let laidAt = Infinity;
  for (const s of samples) {
    if (s.t >= ARC_LAYOUT_T && s.y > ARC_LAYOUT_RISEN) {
      laidAt = s.t;
      break;
    }
  }
  for (const s of samples) {
    if (s.t >= laidAt && s.y < facts.minLayOutY) facts.minLayOutY = s.y;
  }
  const dir = Math.sign(facts.sweepDeg) || 1;
  // the upright crossing: the first sample at/above the upright band
  let passAt = -1;
  for (const s of samples) if (s.y >= ARC_UPRIGHT_MIN && passAt < 0) passAt = s.t;
  prev = null;
  let prevT = 0;
  for (const s of samples) {
    if (prev !== null) {
      const step = Math.atan2(Math.sin(s.a - prev), Math.cos(s.a - prev));
      const deg = (step * 180) / Math.PI;
      // W.121: the PREPENDED pole frame (t < 0) carries the release's own line
      // into the sweep; the step across the hand-over is the seam, not a turn
      // back against the roll. It is the pole's last drawn frame and the air's
      // first, and the drawn attitude eases across it by design.
      if (!(samples[0].t < 0 && prevT < 0)) {
        if (Math.abs(deg) > 0.11 && Math.sign(deg) !== dir) {
          facts.reversals++;
          if (!facts.revAt) facts.revAt = at(s.t);
          facts.backDeg += Math.abs(deg);
          if (!facts.backAt) facts.backAt = at(s.t);
          if (passAt >= 0 && s.t >= passAt) facts.backAfterPassDeg += Math.abs(deg);
        }
      }
    }
    prev = s.a;
    prevT = s.t;
  }
  facts.sweepDeg = Math.abs(facts.sweepDeg);
  facts.endY = samples[samples.length - 1].y;
  return facts;
}

export function arcFaults(samples: ArcSample[]): string[] {
  if (samples.length < 10) return [`the post-crossing arc was not sampled (${samples.length} frames)`];
  const f = arcFacts(samples);
  const out: string[] = [];
  if (f.startY > ARC_START_Y) {
    out.push(`the release is not the invert (up.y ${f.startY.toFixed(2)}; want <= ${ARC_START_Y}: hips the highest point, chest down)`);
  }
  if (f.maxY < ARC_UPRIGHT_MIN) {
    out.push(
      `the drawn trunk never comes through upright (up.y peaks at ${f.maxY.toFixed(2)} at ${f.maxAt}; want >= ${ARC_UPRIGHT_MIN}: the backward half-turn onto the back)`,
    );
  }
  if (f.minLayOutY < ARC_HEAD_DOWN) {
    out.push(
      `the drawn trunk comes back within 35 deg of head-down after the lay-out (up.y ${f.minLayOutY.toFixed(2)}; want >= ${ARC_HEAD_DOWN}: the crown leads the descent — the fthe owner's front flip)`,
    );
  }
  if (f.endY < ARC_END_Y_MIN || f.endY > ARC_END_Y_MAX) {
    out.push(`the trunk arrives at the mat at up.y ${f.endY.toFixed(2)} (want ${ARC_END_Y_MIN}..${ARC_END_Y_MAX}: on the back, 0-30 deg off horizontal with the chest up)`);
  }
  if (f.sweepDeg < ARC_SWEEP_MIN || f.sweepDeg > ARC_SWEEP_MAX) {
    out.push(
      `the drawn in-plane pitch is ${f.sweepDeg.toFixed(0)} deg (want ${ARC_SWEEP_MIN}-${ARC_SWEEP_MAX}: release 166 to the arrival -78.5, one backward half-turn)`,
    );
  }
  if (f.backDeg > ARC_BACK_MAX) {
    out.push(`the drawn trunk turns ${f.backDeg.toFixed(0)} deg against its one rotation (${f.backAt}; want <= ${ARC_BACK_MAX}: the lay-out is the first half of the same turn)`);
  }
  if (f.backAfterPassDeg > 2) {
    out.push(`the drawn rotation reverses after the upright pass (${f.backAfterPassDeg.toFixed(0)} deg back; want one way onto the back)`);
  }
  return out;
}
