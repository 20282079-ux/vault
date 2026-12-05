// The shared cue contract: one place that turns a timing quality into the
// ring's radius, the gold zone and the live call. game.ts draws from it,
// render.ts reads the booleans it produces, and tools/cuecheck.ts guards it,
// so the ring can never disagree with the grade table.
import { C, GRADE_Q, clamp, timingQuality } from './sim';

export const RING_MIN = 0.14;
const RING_SPAN = 0.86;

/** The closing ring's radius for a quality: 1 at the ideal, RING_MIN at q=1. */
export const ringR = (q: number): number => RING_MIN + (1 - clamp(q, 0, 1)) * RING_SPAN;

/** Gold zone radii. The zone is exactly the GREAT+ range of the grade table:
 *  the inner edge is the center the ring reaches at the ideal, the outer edge
 *  is the ring's radius at GRADE_Q.great. The bright core is PERFECT+. */
export const ZONE_IN = ringR(1);
export const ZONE_OUT = ringR(GRADE_Q.great);
export const CORE_OUT = ringR(GRADE_Q.perfect);

/** Before the scoring window opens, the run ring keeps drifting in toward the
 *  beat instead of freezing at its outer radius and snapping inward. At
 *  t = BEAT_SD this equals ringR(0), so the two branches join continuously. */
export const beatDriftR = (t: number): number =>
  Math.min(1.9, ringR(0) + (t - C.BEAT_SD) * 1.2);

export type TapPhase = 'ready' | 'tap' | 'late-ok' | 'too-late' | 'done';

export interface TapWindowState {
  phase: TapPhase;
  q: number;
  inZone: boolean;
  late: boolean;
}

/** The live call for the swing or turn window at time t. */
export function tapWindowState(kind: 'swing' | 'turn', t: number, clicked: boolean): TapWindowState {
  const ideal = kind === 'swing' ? C.SWING_IDEAL : C.TURN_IDEAL;
  const close = kind === 'swing' ? C.SWING_CLOSE : C.TURN_CLOSE;
  const open = kind === 'swing' ? C.SWING_OPEN : C.TURN_OPEN - C.TURN_LEAD;
  const err = t - ideal;
  const w = kind === 'swing' || err < 0 ? (kind === 'swing' ? C.SWING_W : C.TURN_EARLY_W) : C.TURN_LATE_W;
  const q = timingQuality(err, w);
  const inZone = q >= GRADE_Q.great;
  const late = err > 0;
  if (clicked || t >= close) return { phase: 'done', q, inZone, late };
  if (t < open) return { phase: 'ready', q, inZone, late };
  if (inZone) return { phase: 'tap', q, inZone, late };
  if (late) return { phase: q >= GRADE_Q.good ? 'late-ok' : 'too-late', q, inZone, late };
  return { phase: 'ready', q, inZone, late };
}
