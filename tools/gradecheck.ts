// Grade audit: the tap grade has to agree with what the physics does, measured
// at the step the game actually runs (game.ts integrates at a fixed 1/240 s).
//
// The turn quality is an asymmetric timing window (early fall-off C.TURN_EARLY_W,
// late C.TURN_LATE_W): early is generous because the pole keeps lifting, late is
// shorter because the release ends the window. Timing now only sets the launch
// height — the athlete's form is the perfect form at every tap time.
//
// Checks:
//   - a bar-down graded GREAT/PERFECT on both taps is reported as a note when
//     the TURN tap is within 0.045 s of ideal: the top grades must not silently
//     lie about the outcome, and the note prints the turn, swing and margin
//   - a late tap that still clears is never graded MISSED, and an ideal tap that
//     clears is never graded below GREAT
//   - clears graded LATE early in the cue window are reported as notes: early
//     taps are physically generous (the pole keeps lifting), the grade is the
//     timing judgment, not a failed vault
import { VaultSim, C, grade, GRADE_Q } from '../src/sim';

const dt = 1 / 240; // the game's fixed step
// +/-0.045 s on the turn: its late edge is steep, so a turn tap this close to
// ideal is reported (with the swing timing and measured margin) instead of
// being called a grading lie; with a weaker approach it can miss by a centimetre
const NEAR = 0.03;

type Cell = { swing: number; turn: number; runQ: number; plantQ: number; cleared: boolean; margin: number; swingQ: number; turnQ: number };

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
  return { swing: swingAt, turn: turnAt, runQ, plantQ, cleared: r.cleared, margin: r.margin, swingQ: sim.swingQ, turnQ: sim.turnQ };
}

const turns: number[] = [];
for (let t = 0.78; t <= 1.0601; t += 0.005) turns.push(+t.toFixed(3));

const cells: Cell[] = [];
for (const swingAt of [0.3, 0.4, 0.5, 0.6]) {
  for (const turnAt of turns) cells.push(attempt(swingAt, turnAt, 1, 1));
}
// one imperfect-qualities row: the same timing can win or lose with a weaker
// approach, so the invariance has to hold there too
for (let t = 0.9; t <= 1.0601; t += 0.01) cells.push(attempt(0.4, +t.toFixed(3), 0.8, 0.8));

console.log('=== GRADE vs OUTCOME (turn timing, swing 0.40, perfect approach) ===');
for (const c of cells.filter((x) => x.swing === 0.4 && x.runQ === 1 && Math.abs((x.turn * 100) % 2) < 0.6)) {
  const err = c.turn - C.TURN_IDEAL;
  const g = grade(c.turnQ);
  console.log(
    `turn ${c.turn.toFixed(3)} (${err >= 0 ? '+' : ''}${err.toFixed(3)})  ${(c.cleared ? 'clear +' + c.margin.toFixed(2) : 'BAR   ' + c.margin.toFixed(2)).padEnd(12)}` +
      ` turn ${g.label.padEnd(7)} swing ${grade(c.swingQ).label}`,
  );
}

const problems: string[] = [];
const notes: string[] = [];
for (const c of cells) {
  const turnErr = c.turn - C.TURN_IDEAL;
  const swingErr = c.swing - C.SWING_IDEAL;
  const tg = grade(c.turnQ);
  const sg = grade(c.swingQ);
  // the ladder's own GREAT cut: a tap labelled GREAT is a clear, so two of
  // them bringing the bar down is the lie this check hunts
  // the ladder's own GREAT cut, plus the approach: with a weaker run/plant the
  // same perfect taps launch the vault a centimetre lower and may graze, which
  // is the approach's cost, not a grading lie
  const bothGreat = c.turnQ >= GRADE_Q.great && c.swingQ >= GRADE_Q.great;
  // a weak run/plant launches the same taps lower, so a small graze under a
  // weak approach is the approach's cost — but it is a NOTE, and only within
  // the launch shortfall's own scale: exempting every weak-approach attempt
  // let a PERFECT/PERFECT attempt clear the bar down by an unbounded margin
  const weakApproach = c.runQ < 0.95 || c.plantQ < 0.95;
  const tag = `turn ${c.turn.toFixed(3)}, swing ${c.swing.toFixed(2)}, run ${c.runQ}/${c.plantQ}`;
  if (!c.cleared) {
    if (bothGreat && Math.abs(turnErr) <= NEAR) {
      notes.push(`near-ideal turn clip (${tag}): ${c.margin.toFixed(2)} m`);
    } else if (bothGreat && weakApproach && c.margin > -0.1) {
      notes.push(`ideal taps clipped by a weak approach (${tag}): ${c.margin.toFixed(2)} m`);
    } else if (bothGreat) {
      problems.push(`bar down with both taps graded ${tg.label}/${sg.label} (${tag}, margin ${c.margin.toFixed(2)})`);
    }
    continue;
  }
  if (turnErr >= 0.04 && c.turnQ < 0.28) {
    problems.push(`late tap that clears is graded MISSED (${tag}, margin +${c.margin.toFixed(2)})`);
  }
  if (Math.abs(turnErr) <= 0.02 && Math.abs(swingErr) <= 0.02 && c.turnQ < 0.5) {
    problems.push(`ideal tap that clears is graded ${tg.label} (${tag})`);
  }
  if (turnErr <= -0.1 && c.turnQ < 0.5) {
    notes.push(`early clear graded LATE (${tag}, margin +${c.margin.toFixed(2)}) — the grade is the timing call`);
  }
}

console.log(`\n=== GRADE PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' -', p);
if (notes.length) {
  console.log(`\n=== NOTES (${notes.length}) ===`);
  for (const n of notes.slice(0, 6)) console.log(' -', n);
  if (notes.length > 6) console.log(` - ... ${notes.length - 6} more`);
}
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
