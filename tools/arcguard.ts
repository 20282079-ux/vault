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
//  * the release is still the invert: a 127, up.y -0.60, chest down, head
//    below the hips and back toward the runway (Pass N/O's release, kept);
//  * the lay-out over the bar is unchanged: a falls to 70 by air 0.35, the
//    crossing pose the bar's clearance is measured on;
//  * and then the SAME rotation continues: one monotone turn from 70 down
//    through upright (a 0, up.y +1.00 at air ~1.0) and past it to the arrival
//    attitude AIR_ARRIVE (-78.5, up.y +0.20), where the BACK takes the foam
//    first and the landing adds only its own 5.5 deg settle.
//
// That is ONE rotation of 205 deg, a falling the whole way, no reversal at all
// (the old head-down dive was 127 -> 70 -> 248, i.e. the second half climbed
// back up through head-down with the crown leading). Measured: up.y -0.60 at
// the release, +0.34 at the crossing, +1.00 upright, +0.20 at the contact; the
// chest front*fwd.y -0.80 -> -0.94 -> +0.98.
//
// Facts:
//  * the release is inverted;
//  * the trunk comes through upright exactly in the one pass the rotation
//    gives it (it must: that pass is the backward half-turn);
//  * it NEVER comes within 35 deg of head-down: up.y stays above -0.82;
//  * it arrives on the back: up.y +0.10..+0.35;
//  * the in-plane pitch is ~205 deg and monotone (no back-turn at all).

/** The release's invert: the drawn chest is down and the head is below the
 *  hips. up.y -0.60 measured; -0.55 is the brief's own invert gate. */
export const ARC_START_Y = -0.55;
/** The upright crossing: the backward half-turn takes the trunk through
 *  vertical (up.y +1.00 measured). A flight that never gets here is still
 *  diving crown-first. */
export const ARC_UPRIGHT_MIN = 0.9;
/** Within 35 deg of head-down is the front flip the owner rejected:
 *  up.y = -cos(35 deg) = -0.82. The drawn minimum is the release's -0.60. */
export const ARC_HEAD_DOWN = -0.82;
/** The contact's attitude: 11.5-20 deg above level, head pit-side. AIR_ARRIVE
 *  is -78.5 (up.y +0.20); 0.10..0.35 is the brief's "trunk 0-30 deg off
 *  horizontal, chest up" with the sampling clock's slack. */
export const ARC_END_Y_MIN = 0.1;
export const ARC_END_Y_MAX = 0.35;
/** The drawn in-plane pitch, release -> contact: 127 -> -78.5 is 205.5 deg,
 *  one way. 12 deg of slack covers the sampling clock; 185 still fails the old
 *  somersault's shape and 225 fails a body that over-rotated. */
export const ARC_SWEEP_MIN = 195;
export const ARC_SWEEP_MAX = 216;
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
  const dir = Math.sign(facts.sweepDeg) || 1;
  // the upright crossing: the first sample at/above the upright band
  let passAt = -1;
  for (const s of samples) if (s.y >= ARC_UPRIGHT_MIN && passAt < 0) passAt = s.t;
  prev = null;
  for (const s of samples) {
    if (prev !== null) {
      const step = Math.atan2(Math.sin(s.a - prev), Math.cos(s.a - prev));
      const deg = (step * 180) / Math.PI;
      if (Math.abs(deg) > 0.11 && Math.sign(deg) !== dir) {
        facts.reversals++;
        if (!facts.revAt) facts.revAt = at(s.t);
        facts.backDeg += Math.abs(deg);
        if (!facts.backAt) facts.backAt = at(s.t);
        if (passAt >= 0 && s.t >= passAt) facts.backAfterPassDeg += Math.abs(deg);
      }
    }
    prev = s.a;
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
  if (f.minY < ARC_HEAD_DOWN) {
    out.push(
      `the drawn trunk comes within 35 deg of head-down (up.y ${f.minY.toFixed(2)} at ${f.minAt}; want >= ${ARC_HEAD_DOWN}: the crown leads the descent — the fthe owner's front flip)`,
    );
  }
  if (f.endY < ARC_END_Y_MIN || f.endY > ARC_END_Y_MAX) {
    out.push(`the trunk arrives at the mat at up.y ${f.endY.toFixed(2)} (want ${ARC_END_Y_MIN}..${ARC_END_Y_MAX}: on the back, 0-30 deg off horizontal with the chest up)`);
  }
  if (f.sweepDeg < ARC_SWEEP_MIN || f.sweepDeg > ARC_SWEEP_MAX) {
    out.push(
      `the drawn in-plane pitch is ${f.sweepDeg.toFixed(0)} deg (want ${ARC_SWEEP_MIN}-${ARC_SWEEP_MAX}: release 127 to the arrival -78.5, one backward half-turn)`,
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
