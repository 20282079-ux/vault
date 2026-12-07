// The flight's drawn attitude as one predicate, shared by posecheck, simcheck
// and flightcheck so the tool that draws and the tools that measure cannot
// drift.
//
// The vaulter leaves the pole INVERTED — the lab's bar frame: the hips the
// highest point, the head ~0.55 m below them and back toward the runway, the
// chest down toward the bar (up.y -0.60 at the release). From there the drawn
// up-angle `a` (atan2(up.x, up.y)) rises through 0 (upright) to -SUPINE_ANGLE
// (~+86 deg, head pit-side, flat on the back): ONE clockwise turn, never back,
// never a second somersault. It crosses upright exactly TWICE: once over the
// bar into Pass I's authored vertical pass (the lab's 1.9: a tall vertical
// line, up.y >= 0.90 held for ~0.15 s), and once more as the trunk inclines
// head-down toward the pit into the pad (the lab's 2.2, up.y -0.37 at the
// contact, the head 0.2 m below the hips). No frame turns back in between.
//
// The old flight started laid out (up.y +0.21, head level with the hips, chest
// up) and rolled "the short way" from there; that is the swan dive the owner
// rejected, and it is why the floor below is the release's own invert rather
// than level.
//
// `a` rising is the turn's direction; monotonicity is judged on the unwrapped
// angle, so one sign for every step, not a fixed sign. up.y alone cannot carry
// the "held upright" fact (it is the cosine of that angle), so the upright pass
// is measured as time spent within ARC_UPRIGHT of vertical.

/** The arc's invert floor: up.y below this is the trunk deeper into the invert
 *  than the release itself — a nosedive past the lab's bar frame, which the
 *  flight must never draw. -0.68 is a few degrees past the release's -0.60. */
export const ARC_HEAD_DOWN = -0.68;
/** Within this of vertical counts as an upright trunk (up.y > 0.98, ~11 deg). */
export const ARC_UPRIGHT = 0.98;
/** Longest the trunk may hold the STRICT vertical band (up.y > 0.98, within
 *  ~11 deg). Pass J draws ONE even roll at ~167 deg/s, so the 22 deg the band
 *  spans take ~0.13 s and the measured pass is 0.15 s (Pass I's burst crossed it
 *  in 0.07 s, which was the thing the owner could not read). 0.22 s still fails
 *  a stand that parked the trunk at dead vertical. */
export const ARC_UPRIGHT_MAX = 0.22;
/** The authored upright pass: up.y >= 0.90 (within ~26 deg of vertical) held for
 *  this long — the lab's 1.9 is a tall vertical line, not a beat. One even roll
 *  at 167 deg/s spends 2 x 26 / 167 = 0.31 s in this band (measured 0.32); the
 *  old burst spent 0.09. A draw that parked the trunk upright would sit here far
 *  longer, which is what the ceiling still catches. */
export const ARC_VERTICAL = 0.9;
export const ARC_VERTICAL_BAND = [0.12, 0.42] as const;
/** The flight's sweep: 127 -> 0 -> -112 deg = 239 deg, one clockwise turn.
 *  The floor leaves room for the sampling clock: flightcheck samples the
 *  release itself and reads 237, posecheck's 120 Hz loop reads the first air
 *  frame and the last one before the contact. Pass I's dive adds the 26 deg
 *  the trunk tilts past the flat before the shoulders touch; the old swan dive
 *  swept 164 and a plank 78, so 232 still fails either regression. */
export const ARC_SWEEP_MIN = 232;
export const ARC_SWEEP_MAX = 252;

export type ArcSample = { y: number; a: number; t: number };

export interface ArcFacts {
  minY: number;
  maxY: number;
  minAt: string;
  maxAt: string;
  /** longest continuous time spent within ARC_UPRIGHT of vertical */
  upright: number;
  uprightAt: string;
  /** longest continuous time spent within ARC_VERTICAL of vertical (Pass I) */
  vertical: number;
  verticalAt: string;
  /** drawn up.y over the last air frames (the head-down arrival) */
  endY: number;
  reversals: number;
  revAt: string;
  sweepDeg: number;
}

export function arcFacts(samples: ArcSample[]): ArcFacts {
  const at = (t: number): string => `air@${t.toFixed(2)}`;
  const facts: ArcFacts = {
    minY: 9,
    maxY: -9,
    minAt: '',
    maxAt: '',
    upright: 0,
    uprightAt: '',
    vertical: 0,
    verticalAt: '',
    endY: 9,
    reversals: 0,
    revAt: '',
    sweepDeg: 0,
  };
  let prev: number | null = null;
  let run = 0;
  let vrun = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.y < facts.minY) {
      facts.minY = s.y;
      facts.minAt = at(s.t);
    }
    if (s.y > facts.maxY) {
      facts.maxY = s.y;
      facts.maxAt = at(s.t);
    }
    if (s.y > ARC_VERTICAL) {
      vrun = i > 0 ? vrun + Math.max(0, s.t - samples[i - 1].t) : 0;
      if (vrun > facts.vertical) {
        facts.vertical = vrun;
        facts.verticalAt = at(s.t);
      }
    } else {
      vrun = 0;
    }
    if (s.y > ARC_UPRIGHT) {
      run = i > 0 ? run + Math.max(0, s.t - samples[i - 1].t) : 0;
      if (run > facts.upright) {
        facts.upright = run;
        facts.uprightAt = at(s.t);
      }
    } else {
      run = 0;
    }
    if (prev !== null) {
      const step = Math.atan2(Math.sin(s.a - prev), Math.cos(s.a - prev));
      facts.sweepDeg += (step * 180) / Math.PI;
    }
    prev = s.a;
  }
  // second pass for direction, now that the sweep's sign is known
  const dir = Math.sign(facts.sweepDeg);
  prev = null;
  for (const s of samples) {
    if (prev !== null) {
      const step = Math.atan2(Math.sin(s.a - prev), Math.cos(s.a - prev));
      if (Math.abs(step) > 0.002 && Math.sign(step) !== dir) {
        facts.reversals++;
        if (!facts.revAt) facts.revAt = at(s.t);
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
  if (f.minY < ARC_HEAD_DOWN) {
    out.push(`the drawn body goes deeper into the invert than the release (up.y ${f.minY.toFixed(2)} at ${f.minAt}; want >= ${ARC_HEAD_DOWN}, the release's own -0.60)`);
  }
  if (f.upright > ARC_UPRIGHT_MAX) {
    out.push(`the drawn body holds an upright trunk (up.y > ${ARC_UPRIGHT} for ${f.upright.toFixed(2)} s at ${f.uprightAt}; want the upright pass under ${ARC_UPRIGHT_MAX} s, a tuck not a stand)`);
  }
  if (f.reversals > 0) {
    out.push(`the drawn somersault reverses (${f.reversals} frames turn back, first at ${f.revAt})`);
  }
  if (f.vertical < ARC_VERTICAL_BAND[0] || f.vertical > ARC_VERTICAL_BAND[1]) {
    out.push(`the upright pass holds up.y >= ${ARC_VERTICAL} for ${f.vertical.toFixed(2)} s at ${f.verticalAt}; want ${ARC_VERTICAL_BAND[0]}-${ARC_VERTICAL_BAND[1]} s (the lab's 1.9 is a tall vertical line, and a stand must not linger)`);
  }
  if (f.endY > -0.26 || f.endY < -0.58) {
    out.push(`the trunk arrives at the mat at up.y ${f.endY.toFixed(2)} (want -0.26..-0.58: inclined head-down toward the pit, the shoulders leading)`);
  }
  if (f.sweepDeg < ARC_SWEEP_MIN || f.sweepDeg > ARC_SWEEP_MAX) {
    out.push(`the drawn turn sweeps ${f.sweepDeg.toFixed(0)} deg (want the invert -> upright -> back, ${ARC_SWEEP_MIN}-${ARC_SWEEP_MAX})`);
  }
  return out;
}
