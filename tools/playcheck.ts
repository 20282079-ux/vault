// Playcheck: can a player who only reads the cue clear the bar?
//
// The bot lives in tools/bot.ts (shared with runloop.ts): it plays the real
// sim through the same scoring path as the game (src/taps.ts), using only the
// cue information the screen shows, with a 120-180 ms human reaction and
// motor timing error. The same bot plays with and without the first-attempt
// forgiveness: the difference is the tutorial's measured value.
//
// Assertions (exit 1 on failure):
//   1. with the tutorial, >= 70% of first attempts clear
//   2. the tutorial never costs a clear in either read (practised or cue-lag)
//   3. zeroing the band (forgive = 0) clears (almost) none: the check can fail
//   4. the tutorial moves what it can move: taps in the perfect band, summed
//      over both reads
//   5. waiting too long (0.25 s late: the turn is missed) loses the bar
//
// W.280 H: WHY #4 IS TAPS AND NOT CLEARS (measured, 2026-12-23, 30 seeds each):
//   practised, no tutorial : 30/30 clear, 172/364 taps in the perfect band
//   practised, tutorial    : 30/30 clear, 282/364
//   cue-lag, no tutorial   : 30/30 clear,  81/326
//   cue-lag, tutorial      : 30/30 clear, 255/343
// Both bots land every beat on every seed without the band (practised:
// rhythm 120 PERFECT + 72 GREAT + 59 GOOD + 15 LATE + 8 EARLY, no MISSED; turn
// 15 PERFECT + 8 GREAT + 5 GOOD + 2 LATE; cue-lag: turn 16/6/6/2, only 2
// missed rhythm taps). In this sim a landed tap always clears 4.60-6.00
// (measured worst margins at 6.00: run missed +0.007, plant q 0.10 +0.024,
// turn q 0.10 +0.024; at 4.90 everything landed is >= +0.074), and only a
// missed swing or missed turn loses the bar. So the tutorial band -- which
// widens the grading window (TUTORIAL_FORGIVE 2.2), never the sim -- cannot
// change a clear for a bot that lands every beat. The old cross-read assertion
// "tutorial improves clears across both reads (30+30 -> 30+30)" was therefore
// measuring a quantity the band cannot move with this bot. The clears are
// still guarded (assertions 2, 3, 5 and the two >= 70% checks); the band's
// value is measured where it exists, the perfect band (253 -> 537 across the
// two reads; a band that did nothing would move neither). The cross-read
// clears are still printed below for the reader.
// Also measured: the tutorial's wider turn window (TURN_LATE_W 0.155 * 2.2 =
// 0.341 s late) is cut at +0.134 s by the stage itself (the pole ends at
// TURN_IDEAL + RELEASE_DELAY 0.134 s and game.vaultTap ignores a tap after it),
// so no tap later than +0.134 s is ever registered, with or without the band.
import { BEATS, playAttempt, type Attempt, type Labels } from './bot';
import { TUTORIAL_FORGIVE } from '../src/taps';
import { poolMap } from './pool';

const SEEDS = 30;

function summarise(attempts: Attempt[]): { clears: number; perfect: number; taps: number; grades: string } {
  let clears = 0;
  let perfect = 0;
  let taps = 0;
  const total: Record<string, Partial<Record<Labels, number>>> = { rhythm: {}, plant: {}, swing: {}, turn: {} };
  for (const a of attempts) {
    if (a.cleared) clears++;
    perfect += a.allPerfect;
    taps += a.allTaps;
    for (const b of BEATS) {
      for (const [label, n] of Object.entries(a.grades[b])) {
        total[b][label as Labels] = (total[b][label as Labels] ?? 0) + (n ?? 0);
      }
    }
  }
  const order: Labels[] = ['PERFECT', 'GREAT', 'GOOD', 'LATE', 'EARLY', 'MISSED'];
  const rows = BEATS.map((b) => {
    const parts = order.filter((l) => total[b][l]).map((l) => `${l} ${total[b][l]}`);
    return `  ${b.padEnd(6)} ${parts.join(' · ') || 'no taps'}`;
  });
  return { clears, perfect, taps, grades: rows.join('\n') };
}

interface RunOptions {
  late?: number;
  sigma?: number;
  cueLag?: boolean;
}

// W.280 6.5: the 6 x 30 attempts are independent vaults; run them in the pool.
const RUNS: Array<{ label: string; forgive: number; opts: RunOptions }> = [
  { label: 'practised, no tutorial', forgive: 1, opts: {} },
  { label: 'practised, tutorial', forgive: TUTORIAL_FORGIVE, opts: {} },
  { label: 'cue-lag, no tutorial', forgive: 1, opts: { cueLag: true } },
  { label: 'cue-lag, tutorial', forgive: TUTORIAL_FORGIVE, opts: { cueLag: true } },
  { label: 'sabotage: band = 0', forgive: 0, opts: {} },
  { label: 'late (waits too long)', forgive: TUTORIAL_FORGIVE, opts: { late: 0.25 } },
];
const jobs = RUNS.flatMap((_, ri) => Array.from({ length: SEEDS }, (_, k) => ({ ri, seed: k + 1 })));
const results = await poolMap('attempts', './playcheck.ts', jobs, (j) => playAttempt(j.seed, RUNS[j.ri].forgive, RUNS[j.ri].opts));
const attemptsByRun: Attempt[][] = RUNS.map((_, ri) => results.filter((__, k) => jobs[k].ri === ri));

function run(ri: number, blank = true): { clears: number; perfect: number; taps: number; grades: string; attempts: Attempt[] } {
  const { label } = RUNS[ri];
  if (blank) console.log('');
  const attempts = attemptsByRun[ri];
  const s = summarise(attempts);
  console.log(
    `${label.padEnd(22)} ${String(s.clears).padStart(2)}/${SEEDS} cleared · ${s.perfect}/${s.taps} taps in the perfect band`,
  );
  console.log(s.grades);
  return { ...s, attempts };
}

console.log(`Playcheck — ${SEEDS} seeds, cue-reading bot (reaction 120-180 ms, motor sigma 55 ms)`);
console.log('');
const before = run(0, false);
const after = run(1);
const naiveBefore = run(2);
const naiveAfter = run(3);
const zero = run(4);
const late = run(5);

const target = 0.7 * SEEDS;
let failed = false;
const check = (ok: boolean, msg: string): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failed = true;
};
console.log('');
check(naiveAfter.clears >= target, `naive cue-lag clears >= 70% (${naiveAfter.clears}/${SEEDS}, need ${target})`);
check(after.clears >= target, `practised tutorial clears >= 70% (${after.clears}/${SEEDS}, need ${target})`);
// The tutorial's value is measured across BOTH player models (see the header
// note: the band moves tap quality, not clears, for bots that land every
// beat). Clears are guarded three ways: the band may never cost a clear in
// either read, zeroing it must clear almost none, and waiting too long must
// lose the bar.
console.log(
  `tutorial clears across both reads: ${before.clears}+${naiveBefore.clears} -> ${after.clears}+${naiveAfter.clears} (saturates: both bots land every beat; the band moves the perfect band, not the clear)`,
);
check(after.clears >= before.clears, `tutorial never costs the practised read clears (${before.clears} -> ${after.clears})`);
check(naiveAfter.clears >= naiveBefore.clears, `tutorial never hurts the naive read (${naiveBefore.clears} -> ${naiveAfter.clears})`);
check(
  after.perfect + naiveAfter.perfect > before.perfect + naiveBefore.perfect,
  `tutorial moves the perfect band across both reads (${before.perfect}+${naiveBefore.perfect} -> ${after.perfect}+${naiveAfter.perfect})`,
);
check(after.perfect > before.perfect, `tutorial puts more taps in the perfect band (${before.perfect} -> ${after.perfect})`);
check(zero.clears <= 1, `zeroing the band fails (${zero.clears} clears)`);
check(late.clears < after.clears, `waiting too long fails (${late.clears} < ${after.clears})`);

const first = after.attempts[0];
console.log('');
console.log(
  `first seed: ${first.cleared ? 'cleared' : 'missed'} ${first.margin.toFixed(2)} m · peak ${first.peak.toFixed(2)} m`,
);
if (failed) {
  console.error('\nPLAYCHECK FAILED');
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}
if (!failed) console.log("\nPASS: the cues teach a naive player to clear the bar");
