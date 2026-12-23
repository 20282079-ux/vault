// PASS V.1: the ladder, reproducible.
//
// Runs the perfect attempt on every rung from 4.60 to 6.00 in 0.10 m steps and
// prints the margin table shots/PASS-V.md quotes. The ideal driver is the one
// seamcheck/seamvel/stills use: runQ and plantQ at 1, the swing taken at
// C.SWING_IDEAL, the turn at C.TURN_IDEAL, the sim at a fixed 1/240 s.
//
// W.280 6.3: the sweep is 4.60-6.00 (the 6.05 rung is removed), the exit floor
// is 0.08 m (old 0.05), and a CEILING CHECK asserts that bars above 6.30 m
// (6.31, 6.40, 6.50, 6.80, 7.00) MISS: the ladder has a ceiling now (W.280 1.1).
// Old floor, for the record: 0.05 m (PASS W.5 comment said 0.04, the code used
// 0.05). Worst rung measured on this tree: 6.00 at +0.108 m.
//
//   npx tsx tools/ladder.ts
//
import { C, VaultSim } from '../src/sim';

// W.280 6.3: the valid ladder is 4.60-6.00 (the 6.05 rung is gone: the plan's
// grip caps at 6.15 and a 6.05 bar is not a modelled height), the exit floor is
// 0.08 m (old 0.05), and a ceiling check asserts that bars ABOVE 6.30 m miss.
const D2R = Math.PI / 180;
const bars: number[] = [];
for (let b = 4.6; b <= 6.0 + 1e-9; b += 0.1) bars.push(Math.round(b * 100) / 100);
/** W.280 6.3: no real vaulter clears 6.30 m; every bar above it must miss. */
const CEILING = [6.31, 6.4, 6.5, 6.8, 7.0];
const FLOOR = 0.08;

let worst = Infinity;
let worstAt = 0;
const vault = (bar: number, print: boolean) => {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swung = false;
  let turned = false;
  let psi = 0;
  let gap = 0;
  let vy = 0;
  let guard = 0;
  while (sim.stage !== 'done' && guard++ < 5000) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) {
        swung = true;
        sim.swing();
      }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) {
        turned = true;
        sim.turn();
      }
    }
    const wasPole = sim.stage === 'pole';
    sim.step(1 / 240);
    if (wasPole && sim.stage === 'air' && psi === 0) {
      const s = sim as unknown as { drawnPitch: number; cm: { y: number }; handTop: { y: number }; cmVel: { y: number } };
      psi = s.drawnPitch / D2R;
      gap = s.cm.y - s.handTop.y;
      vy = s.cmVel.y;
    }
  }
  const r = sim.result;
  const margin = r ? r.margin : NaN;
  const grip = C.GRIP;
  if (print) {
    console.log(
      `${bar.toFixed(2)}  ${grip.toFixed(2)}  ${(bar - grip).toFixed(2).padStart(7)}  ${C.RUN_TOP.toFixed(2)}` +
        `  ${psi.toFixed(0).padStart(6)}  ${gap.toFixed(2).padStart(9)}  ${vy.toFixed(2).padStart(4)}` +
        `  ${(margin >= 0 ? '+' : '') + margin.toFixed(3)}  ${r?.marginPart ?? '-'}`,
    );
  }
  return r;
};
console.log('  bar   grip  bar-grip   run   rel psi  d(CM-hand)  v.y    margin  part');
for (const bar of bars) {
  const r = vault(bar, true);
  const margin = r ? r.margin : NaN;
  if (margin < worst) {
    worst = margin;
    worstAt = bar;
  }
}
// The exit floor is FLOOR (0.08 m, W.280 6.3; old 0.05): the worst rung's
// margin (measured at 6.00: +0.108 m) must clear it and the ceiling bars must
// all miss.
console.log(`\nworst rung ${worstAt.toFixed(2)} m at ${worst >= 0 ? '+' : ''}${worst.toFixed(3)} m (floor +${FLOOR.toFixed(2)})`);

// W.280 6.3: THE CEILING. A bar above 6.30 m must never clear, whatever the
// ideal taps do: the plan's grip caps at 6.15 m and no modelled vault gets over
// a 6.30 m bar. Any clear up here is the old unbounded ladder bug.
console.log('\nceiling check (bars above 6.30 m must MISS):');
let ceilingBad = 0;
for (const bar of CEILING) {
  C.BAR_H = bar;
  const r = vault(bar, false);
  const cleared = !!r?.cleared;
  if (cleared) ceilingBad++;
  const margin = r ? r.margin : NaN;
  const grip = C.GRIP;
  console.log(
    `  ${bar.toFixed(2)}  grip ${grip.toFixed(2)}  bar-grip ${(bar - grip).toFixed(2).padStart(6)}  margin ${(margin >= 0 ? '+' : '') + margin.toFixed(3)}  ${cleared ? 'CLEARED (impossible)' : 'miss'}`,
  );
}
const ok = worst >= FLOOR && ceilingBad === 0;
console.log(
  ok
    ? `\nLADDER PASS: every rung ${bars[0].toFixed(2)}-${bars[bars.length - 1].toFixed(2)} clears by >= ${FLOOR.toFixed(2)} m and every bar above 6.30 m misses`
    : `\nLADDER FAIL: ${worst < FLOOR ? `worst rung ${worstAt.toFixed(2)} at ${worst.toFixed(3)} m < ${FLOOR.toFixed(2)}` : ''}${worst < FLOOR && ceilingBad ? '; ' : ''}${ceilingBad ? `${ceilingBad} bar(s) above 6.30 m cleared` : ''}`,
);
process.exit(ok ? 0 : 1);
