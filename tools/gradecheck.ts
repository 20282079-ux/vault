// Grade audit: the tap grade has to agree with what the physics does, measured
// at the step the game actually runs (game.ts integrates at a fixed 1/240 s).
//
// The turn quality is an asymmetric timing window (early fall-off C.TURN_EARLY_W,
// late C.TURN_LATE_W): early is generous because the pole keeps lifting, late is
// shorter because the release ends the window. Timing sets the launch quality.
//
// PASS W.6 — THE GRADE MUST NEVER LIE. The owner's rule, verbatim: "Either the
// grade reads the same margin the knock test reads, or PERFECT only exists where
// margin > +0.02." W.5 excused a near-ideal turn that took the bar down as a
// NOTE, which is exactly the thing a player reads as the game cheating. The
// grade below is therefore OUTCOME-AWARE, and this tool enforces it:
//
//   PERFECT  requires the bar UP and the resolved capsule-to-bar margin > +0.02
//   GREAT    requires the bar UP
//   GOOD / LATE / MISSED  are the timing ladder, unchanged
//
// Every cap the outcome applies is counted and printed, so a grade that was
// downgraded is visible instead of silent. Checks:
//   - no tap is ever reported PERFECT with the bar down or a margin <= +0.02
//   - a bar-down attempt is never reported GREAT or PERFECT
//   - a late tap that still clears is never graded MISSED, and an ideal tap that
//     clears is never graded below GREAT
//   - clears graded LATE early in the cue window stay notes (the grade is the
//     timing judgment, not a failed vault)
import { readFileSync } from 'node:fs';
import { VaultSim, C, grade } from '../src/sim';
import { capByOutcome, PERFECT_MARGIN } from '../src/taps';
import { poolMap } from './pool';

const dt = 1 / 240; // the game's fixed step
// the margin a PERFECT may not fall below (the owner's number)

type Cell = {
  swing: number;
  turn: number;
  runQ: number;
  plantQ: number;
  cleared: boolean;
  margin: number;
  swingQ: number;
  turnQ: number;
  /** W.280 6.5: the ideal beats the cell was tapped against (reset() scales
   *  them per bar; the pooled parent never resets a sim, so the cell carries
   *  its own reference instead of reading the global later) */
  swingIdeal: number;
  turnIdeal: number;
  /** PASS W.6: the drawn point of the closest pass, for the report */
  marginAt: { x: number; y: number; air: number; stage: string } | null;
};

function attempt(swingAt: number, turnAt: number, runQ: number, plantQ: number): Cell {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = runQ;
  sim.plantQ = plantQ;
  let swung = false;
  let turned = false;
  while (sim.stage !== 'done' && !sim.result) {
    sim.step(dt);
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= swingAt) {
        swung = true;
        sim.swing();
      }
      if (!turned && sim.stageTime >= turnAt) {
        turned = true;
        sim.turn();
      }
    }
  }
  const r = sim.result!;
  return {
    swing: swingAt,
    turn: turnAt,
    runQ,
    plantQ,
    cleared: r.cleared,
    margin: r.margin,
    swingQ: sim.swingQ,
    turnQ: sim.turnQ,
    swingIdeal: C.SWING_IDEAL,
    turnIdeal: C.TURN_IDEAL,
    marginAt: sim.marginAt,
  };
}

/** PASS W.6: the grade the player is shown — the timing ladder, capped by the
 *  outcome the knock test measured. */
function effective(c: Cell): { label: string; raw: string; capped: string } {
  const raw = grade(c.turnQ).label;
  const label = capByOutcome(raw, c.cleared, c.margin);
  if (label !== raw) {
    return { label, raw, capped: c.cleared ? `margin ${c.margin.toFixed(3)} <= +${PERFECT_MARGIN}` : 'bar down' };
  }
  return { label, raw, capped: '' };
}

const turns: number[] = [];
for (let t = 0.78; t <= 1.0601; t += 0.005) turns.push(+t.toFixed(3));

// W.280 6.5: the cells are independent vaults; build the plan in the original
// order and run it in the pool.
const plan: [number, number, number, number][] = [];
for (const swingAt of [0.3, 0.4, 0.5, 0.6]) {
  for (const turnAt of turns) plan.push([swingAt, turnAt, 1, 1]);
}
// one imperfect-qualities row: the same timing can win or lose with a weaker
// approach, so the invariance has to hold there too
for (let t = 0.9; t <= 1.0601; t += 0.01) plan.push([0.4, +t.toFixed(3), 0.8, 0.8]);
const cells: Cell[] = await poolMap('cells', './gradecheck.ts', plan, (p) => attempt(p[0], p[1], p[2], p[3]));

console.log('=== GRADE vs OUTCOME (turn timing, swing 0.40, perfect approach) ===');
for (const c of cells.filter((x) => x.swing === 0.4 && x.runQ === 1 && Math.abs((x.turn * 100) % 2) < 0.6)) {
  const err = c.turn - C.TURN_IDEAL;
  const e = effective(c);
  console.log(
    `turn ${c.turn.toFixed(3)} (${err >= 0 ? '+' : ''}${err.toFixed(3)})  ${(c.cleared ? 'clear +' + c.margin.toFixed(2) : 'BAR   ' + c.margin.toFixed(2)).padEnd(12)}` +
      ` turn ${e.label.padEnd(7)} swing ${grade(c.swingQ).label}` +
      (e.capped ? `   (capped from ${e.raw}: ${e.capped})` : ''),
  );
}

const problems: string[] = [];
// PASS W.6: the rule is the PRODUCT's (src/taps.ts capByOutcome), not this
// file's private copy - so test its boundaries, and test that the result card
// actually calls it. A tool that caps the label itself would agree with itself
// while the player still read PERFECT over a fallen bar.
for (const [label, cleared, margin, want] of [
  ['PERFECT', false, 5, 'GOOD'],
  ['PERFECT', true, 0.019, 'GREAT'],
  ['PERFECT', true, 0.021, 'PERFECT'],
  ['GREAT', false, 5, 'GOOD'],
  ['GREAT', true, 0, 'GREAT'],
] as [string, boolean, number, string][]) {
  const got = capByOutcome(label, cleared, margin);
  if (got !== want) problems.push(`capByOutcome('${label}', ${cleared}, ${margin}) -> '${got}', want '${want}'`);
}
if (!readFileSync(new URL('../src/game.ts', import.meta.url), 'utf8').includes('capByOutcome(raw, cleared, r.margin)')) {
  problems.push('src/game.ts does not cap the result card by the outcome (the player would still read the raw ladder)');
}

const notes: string[] = [];
const perfects: Cell[] = [];
let cappedCount = 0;
for (const c of cells) {
  const turnErr = c.turn - c.turnIdeal;
  const swingErr = c.swing - c.swingIdeal;
  const e = effective(c);
  const sg = grade(c.swingQ).label;
  if (e.capped) cappedCount++;
  if (e.label === 'PERFECT') perfects.push(c);
  const tag = `turn ${c.turn.toFixed(3)}, swing ${c.swing.toFixed(2)}, run ${c.runQ}/${c.plantQ}`;
  // 1. THE RULE: a PERFECT may not exist without a real margin, and a bar-down
  //    attempt may not claim a top grade.
  if (e.label === 'PERFECT' && (!c.cleared || !(c.margin > PERFECT_MARGIN))) {
    problems.push(`PERFECT with ${c.cleared ? `margin ${c.margin.toFixed(3)}` : 'the bar down'} (${tag})`);
  }
  if (!c.cleared && (e.label === 'PERFECT' || e.label === 'GREAT')) {
    problems.push(`bar down with the tap graded ${e.label} (${tag}, margin ${c.margin.toFixed(2)})`);
  }
  if (!c.cleared) continue;
  // 2. a clear is never graded as a miss, an ideal tap never below GREAT
  if (turnErr >= 0.04 && e.label === 'MISSED') {
    problems.push(`late tap that clears is graded MISSED (${tag}, margin +${c.margin.toFixed(2)})`);
  }
  if (Math.abs(turnErr) <= 0.02 && Math.abs(swingErr) <= 0.02 && (e.label === 'GOOD' || e.label === 'LATE' || e.label === 'MISSED')) {
    problems.push(`ideal tap that clears is graded ${e.label} (${tag})`);
  }
  if (turnErr <= -0.1 && c.turnQ < 0.5) {
    notes.push(`early clear graded LATE (${tag}, margin +${c.margin.toFixed(2)}) — the grade is the timing call`);
  }
  if (sg === 'PERFECT' && !(c.margin > PERFECT_MARGIN)) {
    notes.push(`swing tap PERFECT on a clear with margin +${c.margin.toFixed(3)} (${tag})`);
  }
}

console.log(`\n=== PERFECT TAPS (${perfects.length}) — every one with the margin the knock test read ===`);
for (const c of perfects.slice(0, 8)) {
  const at = c.marginAt;
  console.log(
    `  turn ${c.turn.toFixed(3)} swing ${c.swing.toFixed(2)} run ${c.runQ}/${c.plantQ}: margin +${c.margin.toFixed(3)} m` +
      (at ? ` (closest ${at.stage} air ${at.air.toFixed(2)} at ${at.x.toFixed(2)}, ${at.y.toFixed(2)})` : ''),
  );
}
if (perfects.length > 8) console.log(`  - ... ${perfects.length - 8} more`);
const worstPerfect = perfects.reduce((m, c) => Math.min(m, c.margin), Infinity);
console.log(
  perfects.length
    ? `  worst PERFECT margin +${worstPerfect.toFixed(3)} m (floor +${PERFECT_MARGIN}); ${cappedCount} tap(s) capped by the outcome`
    : `  none; ${cappedCount} tap(s) capped by the outcome`,
);

console.log(`\n=== GRADE PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' -', p);
if (notes.length) {
  console.log(`\n=== NOTES (${notes.length}) ===`);
  for (const n of notes.slice(0, 6)) console.log(' -', n);
  if (notes.length > 6) console.log(` - ... ${notes.length - 6} more`);
}
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
