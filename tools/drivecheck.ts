// PASS W.53, fix 1: THE PERFECT VAULT ON EVERY RUNG.
//
// The owner played W.52 and said the perfect vault "doesn't even get over
// 4.60 m". The sim was right: reset() scales every pole-stage beat by clockK
// (0.871 at the opening bar), so the swing ideal is 0.348 s and the turn window
// SHUTS at 0.932 s. The auto/inspect driver in src/game.ts tapped on literals
// (0.4 / 1.0), so the only rung it hit was the one where clockK happened to be
// ~1.0 (5.90).
//
// This tool drives the REAL game path - the same order game.ts uses: taps are
// read before s.step(), frames are 1/60 s, the sim substeps at its own 240 Hz -
// and prints, per rung, the clockK, the triggers used, the CM's peak, the
// margin and clear/miss. With --literal it reproduces W.52's driver (the
// failure). By default it reads the live constants, which is what a fixed
// driver must do, and it fails unless every rung clears.
//
// The inspector's own peak readout (game.ts updateInspect: max(cm.y - BAR_H))
// is printed beside sim.result.peak, so a mismatch between what the inspector
// shows and what the vault did is a failure here, not a later surprise.
import { VaultSim, C } from '../src/sim';
import { poolMap } from './pool';

const literal = process.argv.includes('--literal');
const DT = 1 / 60; // one rendered frame, exactly as game.ts steps
const OPEN = 4.6;
const TOP = 6.05;
const STEP = 0.05;

interface Row {
  bar: number;
  clockK: number;
  swingAt: number;
  turnAt: number;
  swingWindow: string;
  peak: number;
  insPeak: number;
  margin: number;
  cleared: boolean;
  barHit: boolean;
}

function vault(bar: number): Row {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  // the auto/inspect driver's own preconditions (src/game.ts stepSim)
  sim.runQ = 1;
  sim.plantQ = 1;
  const swingAt = literal ? 0.4 : C.SWING_IDEAL;
  const turnAt = literal ? 1.0 : C.TURN_IDEAL;
  let swung = false;
  let turned = false;
  let insPeak = -9;
  for (let i = 0; i < 60 * 12; i++) {
    if (sim.stage === 'pole' && !swung && sim.stageTime >= swingAt) {
      swung = true;
      sim.swing();
    }
    if (sim.stage === 'pole' && !turned && sim.stageTime >= turnAt) {
      turned = true;
      sim.turn();
    }
    sim.step(DT);
    insPeak = Math.max(insPeak, sim.cm.y - C.BAR_H);
    if (sim.stage === 'done') break;
  }
  const r = sim.result;
  return {
    bar,
    clockK: C.TURN_IDEAL,
    swingAt,
    turnAt,
    swingWindow: `${C.SWING_OPEN.toFixed(3)}-${C.SWING_CLOSE.toFixed(3)} / turn ${C.TURN_OPEN.toFixed(3)}-${C.TURN_CLOSE.toFixed(3)}`,
    peak: r ? r.peak : NaN,
    insPeak,
    margin: r ? r.margin : NaN,
    cleared: !!r?.cleared,
    barHit: !!sim.barHit,
  };
}

// W.280 6.5: the rungs are independent vaults; run them in the pool.
const rungBars: number[] = [];
for (let i = 0; ; i++) {
  const bar = Math.round((OPEN + i * STEP) * 100) / 100;
  if (bar > TOP + 1e-9) break;
  rungBars.push(bar);
}
const rows: Row[] = await poolMap('rungs', './drivecheck.ts', rungBars, (bar) => vault(bar));

console.log(`=== PASS W.53: THE PERFECT VAULT, DRIVEN ON THE GAME PATH (${literal ? 'W.52 literals' : 'live constants'}) ===`);
console.log('  bar   clockK  swing   turn    windows (s)                       peak    inspector  margin   result');
for (const r of rows) {
  // result.peak is the CM's absolute height (what the result card prints);
  // the inspector prints it over the bar, so compare like with like
  console.log(
    `  ${r.bar.toFixed(2)}  ${r.clockK.toFixed(3)}   ${r.swingAt.toFixed(3)}   ${r.turnAt.toFixed(3)}   ${r.swingWindow.padEnd(34)}  ${r.peak.toFixed(2)}    ${r.insPeak.toFixed(2)}      ${r.margin >= 0 ? '+' : ''}${r.margin.toFixed(2)}    ${r.cleared ? 'clear' : r.barHit ? 'bar down' : 'miss'}`,
  );
}

const misses = rows.filter((r) => !r.cleared);
const drift = rows.filter((r) => Math.abs(r.peak - r.bar - r.insPeak) > 0.02);
console.log('');
console.log(`  ${rows.length - misses.length}/${rows.length} rungs clear; ${drift.length} rungs where the inspector's peak differs from the result's by > 2 cm`);
if (misses.length) console.log(`  missed: ${misses.map((r) => r.bar.toFixed(2)).join(', ')}`);
if (literal) {
  console.log('\nW.52 driver (literals 0.4 / 1.0): the reproduction above is the owner\'s report.');
} else {
  let failed = false;
  if (misses.length) {
    failed = true;
    console.log(`\nDRIVECHECK FAIL: ${misses.length} rung(s) do not clear on the live triggers`);
  }
  if (drift.length) {
    failed = true;
    console.log(`DRIVECHECK FAIL: the inspector's peak readout disagrees with the vault on ${drift.length} rung(s)`);
  }
  if (!failed) console.log('\nDRIVECHECK PASS: every rung clears on the live triggers, and the inspector agrees');
  if (failed) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}
