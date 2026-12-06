// The post-crossing arc's three facts as one predicate, shared by posecheck and
// simcheck so the tool that draws and the tool that measures cannot drift.
//
// `a` is atan2(up.x, up.y); the drawn roll makes it fall from -CROSS_ANGLE
// toward -(FLYAWAY + 2PI), so a positive unwrapped step is a reversal.
// Monotonicity is judged on that angle, not on up.y itself: a somersault
// through inverted has exactly one minimum in up.y by construction (it is the
// cosine of that angle), so up.y's derivative necessarily changes sign there;
// the unwrapped angle is the same fact in a coordinate with no turning point.

/** The arc's upright ceiling: up.y above this is the athlete standing over the
 *  pit (the owner's probe read +1.00 where the old guard read 0). */
export const ARC_MAX_Y = 0.35;
/** The arc must actually go inverted: up.y at or below this somewhere. */
export const ARC_MIN_Y = -0.85;

export type ArcSample = { y: number; a: number; t: number };

export function arcFaults(samples: ArcSample[]): string[] {
  if (samples.length < 10) return [`the post-crossing arc was not sampled (${samples.length} frames)`];
  const out: string[] = [];
  let maxY = -9, minY = 9, maxAt = '', minAt = '', prev: number | null = null, rev = 0, revAt = '';
  for (const s of samples) {
    if (s.y > maxY) { maxY = s.y; maxAt = `air@${s.t.toFixed(2)}`; }
    if (s.y < minY) { minY = s.y; minAt = `air@${s.t.toFixed(2)}`; }
    if (prev !== null) {
      const step = Math.atan2(Math.sin(s.a - prev), Math.cos(s.a - prev));
      if (step > 0.002) {
        rev++;
        if (!revAt) revAt = `air@${s.t.toFixed(2)}`;
      }
    }
    prev = s.a;
  }
  if (maxY > ARC_MAX_Y) out.push(`the drawn body stands up after the crossing (up.y ${maxY.toFixed(2)} at ${maxAt}; want <= ${ARC_MAX_Y})`);
  if (minY > ARC_MIN_Y) out.push(`the drawn body never goes inverted (lowest up.y ${minY.toFixed(2)} at ${minAt}; want <= ${ARC_MIN_Y})`);
  if (rev > 0) out.push(`the drawn somersault reverses (${rev} frames turn back, first at ${revAt})`);
  return out;
}
