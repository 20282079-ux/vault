// The post-crossing arc's facts as one predicate, shared by posecheck and
// simcheck so the tool that draws and the tool that measures cannot drift.
//
// The flyaway is a BACKWARD roll onto the back: the drawn up-angle `a`
// (atan2(up.x, up.y)) rises from -CROSS_ANGLE (head back toward the runway,
// chest up) through 0 (upright) to -SUPINE_ANGLE (~+86 deg, head pit-side, on
// the back). The trunk never goes head-down at all — the old long-way
// somersault through 180 deg spent ~0.2 s fully head-down at 3-4 m of CM,
// which read as a nosedive over the pit. It crosses upright exactly once, and
// quickly: the pass is a tuck, not a stand. And it never reverses.
//
// `a` rising is the short way; monotonicity is judged on the unwrapped angle,
// so one sign for every step, not a fixed sign. up.y alone cannot carry the
// "held upright" fact (it is the cosine of that angle), so the upright pass is
// measured as time spent within ARC_UPRIGHT of vertical.

/** The arc's head-down floor: up.y below this is the trunk past level and
 *  head-down, the dive the flyaway must never draw. */
export const ARC_HEAD_DOWN = -0.2;
/** Within this of vertical counts as an upright trunk (up.y > 0.98, ~11 deg). */
export const ARC_UPRIGHT = 0.98;
/** Longest the trunk may hold that upright band: a pass, not a pose. The band
 *  is 0.39 rad wide; the roll eases through it at ~10 rad/s at its peak, so a
 *  clean pass is ~0.04 s (2-3 frames at 60 fps). A faster roll is not free:
 *  motioncheck caps the drawn body at ~8 rad/s and the turn must finish over
 *  the pit, not a metre before it. Anything held near 0.1 s is a stand. */
export const ARC_UPRIGHT_MAX = 0.05;
/** The short-way roll's sweep: 78 -> 0 -> 86 deg = 164 deg. */
export const ARC_SWEEP_MIN = 150;
export const ARC_SWEEP_MAX = 180;

export type ArcSample = { y: number; a: number; t: number };

export interface ArcFacts {
  minY: number;
  maxY: number;
  minAt: string;
  maxAt: string;
  /** longest continuous time spent within ARC_UPRIGHT of vertical */
  upright: number;
  uprightAt: string;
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
    reversals: 0,
    revAt: '',
    sweepDeg: 0,
  };
  let prev: number | null = null;
  let run = 0;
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
  return facts;
}

export function arcFaults(samples: ArcSample[]): string[] {
  if (samples.length < 10) return [`the post-crossing arc was not sampled (${samples.length} frames)`];
  const f = arcFacts(samples);
  const out: string[] = [];
  if (f.minY < ARC_HEAD_DOWN) {
    out.push(`the drawn body goes head-down after the crossing (up.y ${f.minY.toFixed(2)} at ${f.minAt}; want >= ${ARC_HEAD_DOWN}, a fall onto the back)`);
  }
  if (f.upright > ARC_UPRIGHT_MAX) {
    out.push(`the drawn body holds an upright trunk (up.y > ${ARC_UPRIGHT} for ${f.upright.toFixed(2)} s at ${f.uprightAt}; want the upright pass under ${ARC_UPRIGHT_MAX} s, a tuck not a stand)`);
  }
  if (f.reversals > 0) {
    out.push(`the drawn somersault reverses (${f.reversals} frames turn back, first at ${f.revAt})`);
  }
  if (f.sweepDeg < ARC_SWEEP_MIN || f.sweepDeg > ARC_SWEEP_MAX) {
    out.push(`the post-crossing turn sweeps ${f.sweepDeg.toFixed(0)} deg (want the short way onto the back, ${ARC_SWEEP_MIN}-${ARC_SWEEP_MAX})`);
  }
  return out;
}
