// The one scoring path for a timed tap: the sim's windows and grade table, the
// first-attempt forgiveness, and the consequence line the HUD shows. game.ts
// and tools/playcheck.ts both call this, so the bot scores exactly like the
// player and a tutorial change cannot drift from the check that proves it.
import { C, GRADE_Q, grade, timingQuality } from './sim';

export type Beat = 'rhythm' | 'plant' | 'swing' | 'turn';
export type Tone = 'perfect' | 'good' | 'bad';

/** First-attempt forgiveness: the timing windows are this much wider for the
 *  teaching attempt only. It is applied to the tap's quality, never to the
 *  sim's windows, the grade table or the ladder — a perfect tap is still
 *  perfect, and the same tap scores the same from attempt two on. */
export const TUTORIAL_FORGIVE = 2.2;

/** Each beat's half-window around the ideal (seconds). The turn is asymmetric:
 *  the top passes quickly and a late push is punished harder. */
export function beatWindow(beat: Beat, err: number): number {
  if (beat === 'plant') return C.PLANT_SD;
  if (beat === 'rhythm') return C.BEAT_SD;
  if (beat === 'turn') return err < 0 ? C.TURN_EARLY_W : C.TURN_LATE_W;
  return C.SWING_W;
}

/** The effective quality of a tap at `err` seconds from the ideal. */
export function tapQuality(beat: Beat, err: number, forgive = 1): number {
  return timingQuality(err, beatWindow(beat, err) * forgive);
}

// The verdict strip prints the beat and grade in its header, so the reason
// line carries only the consequence: no "swing late — swing late".

/** How good the timing was, before the copy: PERFECT, GREAT, GOOD or a miss
 *  in one direction. The reason line distinguishes GREAT from PERFECT so a
 *  GREAT tap is never told it hit the peak. */
type Tier = 'perfect' | 'great' | 'good' | 'bad';

export interface Tap {
  beat: Beat;
  /** 0..1, the quality the sim is handed (the tutorial window included) */
  q: number;
  /** seconds from the ideal: negative early, positive late */
  err: number;
  early: boolean;
  label: string;
  tone: Tone;
  /** the consequence, in plain terms */
  reason: string;
}

/** Grade a tap and say what it costs, in consequences rather than jargon. */
export function judge(beat: Beat, err: number, forgive = 1): Tap {
  const q = tapQuality(beat, err, forgive);
  const early = err < 0;
  const tier: Tier = q >= GRADE_Q.perfect ? 'perfect' : q >= GRADE_Q.great ? 'great' : q >= GRADE_Q.good ? 'good' : 'bad';
  return {
    beat,
    q,
    err,
    early,
    label: labelFor(q, early),
    tone: tier === 'good' ? 'good' : tier === 'bad' ? 'bad' : 'perfect',
    reason: reasonFor(beat, tier, early),
  };
}

function reasonFor(beat: Beat, tier: Tier, early: boolean): string {
  if (beat === 'rhythm') {
    if (tier === 'perfect') return 'full run speed';
    if (tier === 'great') return 'a strong beat — almost full speed';
    if (tier === 'good') return early ? 'a little early — some speed lost' : 'a little late — some speed lost';
    return early ? 'you slow the run' : 'you rush the run';
  }
  if (beat === 'plant') {
    if (tier === 'perfect') return 'full load — the pole takes your weight';
    if (tier === 'great') return 'a strong plant — almost full load';
    if (tier === 'good') return 'a little soft — the load is low';
    return early ? 'planted early — the pole never loads' : 'planted late — the load is low, so less height';
  }
  if (beat === 'swing') {
    if (tier === 'perfect') return 'feet past the pole — full swing';
    if (tier === 'great') return 'through the pole — nearly full swing';
    if (tier === 'good') return early ? 'a little less swing' : 'a little less height';
    return early ? 'the pole does not load' : 'you lose the invert, so less height';
  }
  if (tier === 'perfect') return 'turned at the peak — full height';
  if (tier === 'great') return early ? 'just before the peak — almost full height' : 'just past the peak — a little less height';
  if (tier === 'good') return early ? 'a little less push' : 'a little less height';
  return early ? 'you push before the peak' : 'the top has passed, so less height';
}

/** The measured offset as the HUD prints it: −0.18 s early, +0.24 s late,
 *  and a measured 0.00 s at the centre — never a word instead of the number. */
export function formatOffset(err: number): string {
  if (Math.abs(err) < 0.005) return '0.00 s';
  return (err < 0 ? '−' : '+') + Math.abs(err).toFixed(2) + ' s';
}

/** One grade word for a timing quality, shared by the live verdict and the
 *  result card so the two ladders cannot drift. */
export function labelFor(q: number, early: boolean): string {
  if (q >= GRADE_Q.great) return grade(q).label;
  if (q >= GRADE_Q.good) return 'GOOD';
  return q > 0 ? (early ? 'EARLY' : 'LATE') : 'MISSED';
}

/** PASS W.6: the ONE place a timing word becomes a grade the player sees.
 *  Timing alone cannot promise a clearance, so the result card caps the
 *  ladder by the outcome the knock test resolved: PERFECT needs the bar UP and
 *  a margin > +0.02 m, GREAT needs the bar up. Shared with tools/gradecheck.ts
 *  so the tool tests the product instead of a private copy of the rule. */
export const PERFECT_MARGIN = 0.02;
export function capByOutcome(label: string, cleared: boolean, margin: number): string {
  // a fallen bar can never show a top grade, whatever the timing said
  if (!cleared) return label === 'PERFECT' || label === 'GREAT' ? 'GOOD' : label;
  if (label === 'PERFECT' && !(margin > PERFECT_MARGIN)) return 'GREAT';
  return label;
}

/** The plant's timing error in seconds: T counts down to takeoff, so a tap at
 *  T above the ideal is early (negative) and below it is late (positive). One
 *  owner for the ring's late state, the verdict and the bot. */
export function plantErr(T: number): number {
  return C.PLANT_IDEAL - T;
}

/** Seconds to the nearest footfall beat (− = just past it). One owner for the
 *  game's rhythm tap and the bot's cue. */
export function runBeatOffset(hipX: number, speed: number): number {
  const cycleDist = (hipX - C.START_X) / (2 * C.STEP_LEN);
  const idx = Math.ceil(cycleDist + 1e-4);
  const targetX = C.START_X + idx * 2 * C.STEP_LEN;
  const toNext = (targetX - hipX) / Math.max(1, speed);
  const stepT = (2 * C.STEP_LEN) / Math.max(1, speed);
  return Math.abs(toNext) < Math.abs(toNext - stepT) ? toNext : toNext - stepT;
}
