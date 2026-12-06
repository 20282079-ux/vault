// The shared cue contract: one place that turns a timing quality into the
// ring's radius, the gold zone and the live call. game.ts draws from it,
// render.ts reads the booleans it produces, and tools/cuecheck.ts guards it,
// so the ring can never disagree with the grade table.
import { C, GRADE_Q, clamp, timingQuality } from './sim';
import { beatWindow, type Beat } from './taps';

const RING_MIN = 0.14;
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
 *  beat instead of freezing at its outer radius and snapping inward. The
 *  effective window matters: on the wider first-attempt band the drift starts
 *  at that edge too, so the two branches join continuously there as well. */
export const beatDriftR = (t: number, forgive = 1): number => ringR(0) + (t - C.BEAT_SD * forgive) * 1.2;

export type TapPhase = 'ready' | 'tap' | 'late-ok' | 'done';

/** Whether a tap before takeoff would register as the plant right now. */
export const plantLiveAt = (T: number, plantClicked: boolean): boolean => !plantClicked && T < C.PLANT_OPEN;

/** Whether a tap at t would register as this decision right now. One owner for
 *  the drawn ring and the cue card, mirroring game.vaultTap's gates, so the
 *  screen can never invite a tap the input would not take. */
export function ringLiveAt(kind: 'swing' | 'turn', t: number, swingClicked: boolean, turnClicked: boolean): boolean {
  if (kind === 'swing') return !swingClicked && t >= C.SWING_OPEN && t < C.SWING_CLOSE;
  const turnLive = swingClicked || t >= C.SWING_CLOSE;
  return !turnClicked && turnLive && t >= C.TURN_OPEN - C.TURN_LEAD && t < C.TURN_CLOSE;
}

/** The live-call lines. One source for the cue card's sub and the plant's
 *  reticle, so the two surfaces cannot drift. */
export const CALL = {
  tap: 'in the gold zone',
  late: 'late — it still counts',
  wait: 'wait for the gold zone',
  plantApproach: 'as the ring reaches the gold zone',
} as const;

/** The one line of instruction for a live tap window. */
export function cueCall(state: TapWindowState): string {
  switch (state.phase) {
    case 'tap':
      return CALL.tap;
    case 'late-ok':
      return CALL.late;
    default:
      return CALL.wait;
  }
}

/** The four beats' teaching lines and roles: one source for the first-attempt
 *  coach lines in the cue card and the rows in the help overlay, so the two
 *  surfaces cannot drift. */
export const BEAT_COPY: Record<Beat, { label: string; line: string; role: string }> = {
  rhythm: { label: 'RHYTHM', line: 'Tap as your lead foot lands.', role: 'keeps your run speed' },
  plant: { label: 'PLANT', line: 'Pole tip into the box as your chest reaches the pole.', role: 'loads the pole' },
  swing: { label: 'SWING', line: 'Drive your feet past the pole.', role: 'sets the height' },
  turn: { label: 'TURN', line: 'Turn when you feel the peak.', role: 'finishes the vault' },
};

export interface TapWindowState {
  phase: TapPhase;
  q: number;
  inZone: boolean;
  late: boolean;
}

/** The live call for the swing or turn window at time t. The forgiveness is
 *  the first-attempt teaching multiplier, so the ring the player sees is the
 *  window they are scored against: the gold zone widens on attempt one and
 *  narrows back to the sim's window from attempt two on. */
export function tapWindowState(kind: 'swing' | 'turn', t: number, forgive = 1): TapWindowState {
  const ideal = kind === 'swing' ? C.SWING_IDEAL : C.TURN_IDEAL;
  const close = kind === 'swing' ? C.SWING_CLOSE : C.TURN_CLOSE;
  const open = kind === 'swing' ? C.SWING_OPEN : C.TURN_OPEN - C.TURN_LEAD;
  const err = t - ideal;
  const w = beatWindow(kind, err) * forgive;
  const q = timingQuality(err, w);
  const inZone = q >= GRADE_Q.great;
  const late = err > 0;
  if (t >= close) return { phase: 'done', q, inZone, late };
  if (t < open) return { phase: 'ready', q, inZone, late };
  if (inZone) return { phase: 'tap', q, inZone, late };
  // a late tap still in the window always counts (GOOD or LATE); the window
  // closes at the release, so nothing here can be rejected
  if (late) return { phase: 'late-ok', q, inZone, late };
  return { phase: 'ready', q, inZone, late };
}
