// The flight's drawn attitude as one predicate, shared by posecheck, simcheck
// and flightcheck so the tool that draws and the tools that measure cannot
// drift.
//
// PASS N. The vaulter leaves the pole inverted — the lab's bar frame: the hips
// the highest point, the head ~0.55 m below them and back toward the runway,
// the chest down toward the bar (up.y -0.60 at the release). From there:
//
//  1. LAY OUT over the bar: the trunk comes up to 20 deg head-up by air 0.35
//     (up.y +0.34). It has to: the head trails the pelvis by 0.55 m along the
//     trunk, and a level trunk puts that trailing crown through the bar on any
//     attempt whose body reaches the plane a beat late (simcheck measured the
//     no-swing and late-turn ladders -0.17 m through it with a level crossing).
//  2. TURN OVER head-down: one way, from the laid-out attitude through the
//     head-down pass (the crown 0.55 m below the hips, up.y -1.00 at air 1.13)
//     and round onto the back, arriving at the mat at up.y -0.37 — the head
//     0.22 m below the hips, the shoulders leading, the crown touching first.
//
// The in-plane pitch from the release to the contact is 121 deg, monotone after
// the lay-out, max 2.70 deg per 60 Hz frame. The old 239 deg somersault went
// 127 -> 0 -> -112, i.e. up through dead vertical, held it there for 0.15 s and
// sat up at up.y +0.56..+0.68 for 0.65 s over the pit: that is the stand-up
// the owner read as the last gymnastics left in the vault. 121 deg is what a
// real vaulter's post-invert rotation is in the picture plane (110-140); the
// rest of the "onto his back" is the barrel roll about the chest normal
// (-0.80 at the release -> +1.00 on the mat), which has its own guard.
//
// So two facts replace the old upright-pass contract:
//  * the trunk must reach the head-down pass (up.y <= ARC_PASS) exactly once —
//    the crown leading the descent is the point of the change, and a body that
//    never gets there is still holding the invert;
//  * the drawn trunk must never come back up toward upright (up.y <=
//    ARC_NO_UPRIGHT, the laid-out crossing's own +0.34 plus margin). The old
//    build parked up.y +0.56..+0.68 for 0.65 s and dead vertical for 0.15 s.
// The lay-out itself is one backwards turn of ~57 deg off the release — the
// head coming up over the bar — so the guard allows that single turn-back and
// nothing after the head-down pass.

/** The laid-out crossing's ceiling. up.y +0.34 is 20 deg head-up; 0.45 is a
 *  few degrees more, and the pass that stood the body up measured +0.68. */
export const ARC_NO_UPRIGHT = 0.45;
/** The head-down pass: within ~14 deg of head-down vertical. The crown leading
 *  the descent is the whole point of Pass N, so the guard requires it. */
export const ARC_PASS = -0.97;
/** The in-plane pitch, release -> contact: 127 -> 107 (lay out) -> 248. The
 *  net is 121; 20 deg of slack covers the sampling clock, and 130 still fails
 *  the old 239 deg somersault. */
export const ARC_SWEEP_MIN = 112;
export const ARC_SWEEP_MAX = 130;
/** The lay-out's own turn-back (127 -> 107 = 20 deg of attitude, 57 deg of
 *  pitch measured through the trunk's bend): one backwards run, nowhere near
 *  the old somersault's direction changes. */
export const ARC_BACK_MAX = 70;

export type ArcSample = { y: number; a: number; t: number };

export interface ArcFacts {
  minY: number;
  maxY: number;
  minAt: string;
  maxAt: string;
  /** drawn up.y over the last air frames (the head-down arrival) */
  endY: number;
  /** the signed in-plane pitch from the release to the last air frame */
  sweepDeg: number;
  /** total motion AGAINST the net turn's direction (the lay-out) */
  backDeg: number;
  backAt: string;
  /** how much of that turn-back happens after the head-down pass */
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
  let passAt = -1;
  for (const s of samples) if (s.y <= ARC_PASS && passAt < 0) passAt = s.t;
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
  if (f.minY > ARC_PASS) {
    out.push(
      `the drawn trunk never reaches the head-down pass (up.y bottoms out at ${f.minY.toFixed(2)} at ${f.minAt}; want <= ${ARC_PASS}: the crown leads the descent)`,
    );
  }
  if (f.maxY > ARC_NO_UPRIGHT) {
    out.push(
      `the drawn trunk comes back up toward upright (up.y ${f.maxY.toFixed(2)} at ${f.maxAt}; want <= ${ARC_NO_UPRIGHT}: laid out over the bar, never a stand)`,
    );
  }
  if (f.endY > -0.26 || f.endY < -0.58) {
    out.push(`the trunk arrives at the mat at up.y ${f.endY.toFixed(2)} (want -0.26..-0.58: inclined head-down toward the pit, the shoulders leading)`);
  }
  if (f.sweepDeg < ARC_SWEEP_MIN || f.sweepDeg > ARC_SWEEP_MAX) {
    out.push(
      `the drawn in-plane pitch is ${f.sweepDeg.toFixed(0)} deg (want ${ARC_SWEEP_MIN}-${ARC_SWEEP_MAX}: release 127 to contact 248, the lay-out plus one head-down turn-over, not the old 239 deg somersault)`,
    );
  }
  if (f.backDeg > ARC_BACK_MAX) {
    out.push(`the drawn trunk turns back ${f.backDeg.toFixed(0)} deg against the fall (want <= ${ARC_BACK_MAX}: the lay-out's head-up over the bar, then one way)`);
  }
  if (f.backAfterPassDeg > 2) {
    out.push(`the drawn somersault reverses after the head-down pass (${f.backAfterPassDeg.toFixed(0)} deg back; the turn-over is one way)`);
  }
  return out;
}
