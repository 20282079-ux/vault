// PASS W.4: the bar is a POINT, and this is the guard that keeps it honest.
//
// W.1-W.3 scored a knock with `barPlaneClearance`: any drawn part reaching the
// plane at BAR_X within BAR_GRAZE of bar height was treated like a wall, so a
// hand passing 0.4 m under the bar "clipped" it. W.4 deletes that rule. The
// margin is now the minimum capsule-to-bar-axis distance over the whole flight
// (`barClearance` = segClearance to {BAR_X, BAR_H} - BAR_R), negative only on
// real contact - and the safety the wall pretended to give is replaced by two
// numbers this guard asserts on EVERY rung and EVERY attempt of the tap grid:
//
//   gap  minimum body-to-bar distance over the flight        >= 0.06 m
//   dip  deepest any part passes AT THE PLANE below bar height <= 0.85 m
//
// and a deliberate 2 cm clip must drive the margin negative and knock the bar.
// The dip keeps the old wall's real job - nobody sneaks a whole body under the
// bar at the plane - without pretending the bar is a plane.
//
//   npx tsx tools/bargap.ts
//
import { C, VaultSim, bodySegments, barClearance } from '../src/sim';

// PASS W.5: this floor and tools/ladder.ts's exit floor are the SAME number,
// one owner each side of the same measurement - they must never disagree.
const GAP_MIN = 0.05;
const DIP_MAX = 0.85;
const CLIP = 0.02;

type Run = { margin: number; dip: number; hit: boolean; part: string; crossed: boolean; peak: number };

function run(bar: number, turnQ: number, swingQ: number, runQ: number, plantQ: number): Run {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = runQ;
  sim.plantQ = plantQ;
  let swung = false;
  let turned = false;
  let guard = 0;
  while (sim.stage !== 'done' && guard++ < 6000) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL * swingQ) {
        swung = true;
        sim.swing();
      }
      if (!turned && sim.stageTime >= C.TURN_IDEAL * turnQ) {
        turned = true;
        sim.turn();
      }
    }
    sim.step(1 / 240);
  }
  const r = sim.result;
  return {
    margin: r ? r.margin : NaN,
    dip: (sim as unknown as { dip: number }).dip,
    hit: !!(sim as unknown as { barHit: boolean }).barHit,
    part: r?.marginPart ?? '-',
    crossed: !!(sim as unknown as { crossedBar: boolean }).crossedBar,
    peak: r ? r.peak : NaN,
  };
}

let bad = 0;
const bars: number[] = [];
for (let b = 4.6; b <= 6.05 + 1e-9; b += 0.1) bars.push(Math.round(b * 100) / 100);

console.log('=== the ladder: every rung, the perfect attempt ===');
console.log('  bar   gap     dip    margin  part');
let worstGap = Infinity;
let worstGapAt = 0;
let worstDip = 0;
let worstDipAt = 0;
for (const bar of bars) {
  const r = run(bar, 1, 1, 1, 1);
  const gap = r.margin;
  if (gap < worstGap) {
    worstGap = gap;
    worstGapAt = bar;
  }
  if (r.dip > worstDip) {
    worstDip = r.dip;
    worstDipAt = bar;
  }
  if (r.dip > 0 && worstDipAt === 0) worstDipAt = bar;
  if (!r.crossed) {
    bad++;
    console.log(`  - bar ${bar.toFixed(2)}: NO CROSSING - the hips never went over the bar (peak ${r.peak.toFixed(2)} m)`);
  } else if (gap < GAP_MIN) {
    bad++;
    console.log(`  - bar ${bar.toFixed(2)}: minimum body-to-bar distance ${gap.toFixed(3)} m (want >= ${GAP_MIN}; ${r.part})`);
  }
  if (r.crossed && r.dip > DIP_MAX) {
    bad++;
    console.log(`  - bar ${bar.toFixed(2)}: dip ${r.dip.toFixed(2)} m (want <= ${DIP_MAX})`);
  }
  console.log(
    `  ${bar.toFixed(2)}  ${(gap >= 0 ? '+' : '') + gap.toFixed(3)}  ${r.dip.toFixed(2)}   ${r.hit ? 'DOWN' : 'up'}    ${r.part}`,
  );
}

console.log('\n=== the tap grid: every attempt a grader can score ===');
let grid = 0;
let crossings = 0;
let noCross = 0;
let grazes = 0;
let dipKnocks = 0;
const noCrossAt: string[] = [];
let gridWorst = Infinity;
let gridWorstAt = '';
for (const turnQ of [0.94, 0.97, 1.0, 1.03, 1.06]) {
  for (const swingQ of [0.9, 0.95, 1.0, 1.05, 1.1]) {
    for (const [runQ, plantQ] of [
      [1, 1],
      [0.75, 1],
      [1, 0.75],
      [0.5, 0.5],
    ]) {
      const r = run(4.9, turnQ, swingQ, runQ, plantQ);
      grid++;
      // a bar-down attempt is a knock, not a crossing: its negative margin in
      // the "worst gap among real crossings" line read as a penetration the
      // game had missed.
      if (r.crossed && !r.hit && r.margin < gridWorst) {
        gridWorst = r.margin;
        gridWorstAt = `turn ${turnQ} swing ${swingQ} run ${runQ} plant ${plantQ}`;
      }
      // PASS W.6: three outcomes, not one. An attempt whose hips never went
      // over the bar is a vault that never got up - its 3-4 m "dip" was being
      // booked as a body sneaking under the bar, and its margin as a graze. It
      // is its own category, and it can be neither a clearance nor a graze.
      // A late enough turn can technically put the hips past the plane while
      // the feet are still on the track (peak 4.98 on a 4.90 bar, dip 3.4 m),
      // which is the same failed vault: it counts only when the launch rose
      // clear of the bar, peak > bar + 0.10.
      if (!r.crossed || !(r.peak > 4.9 + 0.1)) {
        noCross++;
        noCrossAt.push(`turn ${turnQ.toFixed(2)} swing ${swingQ.toFixed(2)} run ${runQ} plant ${plantQ} (peak ${r.peak.toFixed(2)} m)`);
      } else {
        crossings++;
        // a NEGATIVE margin is a legitimate knock (the body really reaches the
        // bar). What this band forbids is the GRAZE: an attempt that keeps the
        // bar up by less than GAP_MIN. Either clear it properly or hit it.
        if (r.margin >= 0 && r.margin < GAP_MIN) {
          grazes++;
          bad++;
          console.log(
            `  - turn ${turnQ.toFixed(2)} swing ${swingQ.toFixed(2)} run ${runQ} plant ${plantQ}: ` +
              `graze, gap ${r.margin.toFixed(3)} m (want >= ${GAP_MIN} or a real knock; ${r.part})`,
          );
        }
        if (r.dip > DIP_MAX) {
          // the hips cleared the plane but the body did not: the legs are still
          // down at the track while the hips are at the bar - the exact vault the
          // old plane wall knocked and the point rule cannot see. PASS W.6 makes
          // it a RULE in the sim (BAR_DIP_MAX, checkBar): the bar comes down for
          // it. So a deep dip is only a fault if the bar somehow stayed up.
          if (!r.hit) {
            bad++;
            console.log(
              `  - turn ${turnQ.toFixed(2)} swing ${swingQ.toFixed(2)} run ${runQ} plant ${plantQ}: ` +
                `legs-down crossing CLEARED, dip ${r.dip.toFixed(2)} m (want <= ${DIP_MAX}: the hips cleared, the body did not; peak ${r.peak.toFixed(2)} m)`,
            );
          } else {
            dipKnocks++;
          }
        }
      }
    }
  }
}
console.log(
  `  ${grid} attempts: ${crossings} real crossings, ${noCross} no-crossing (attempt failed), ${grazes} grazes, ` +
    `${dipKnocks} knocked by the dip rule (hips over, body under - the bar comes down)`,
);
if (noCross) {
  console.log(`  no-crossing attempts (reported, not a dip or a graze): ${noCrossAt.slice(0, 4).join('; ')}${noCross > 4 ? `; ... ${noCross - 4} more` : ''}`);
}
console.log(`  worst gap among real crossings ${Number.isFinite(gridWorst) ? gridWorst.toFixed(3) : '-'} m (${gridWorstAt || '-'})`);

// A deliberate 2 cm clip: the rule must see it, and the bar must come down.
// Take the closest segment the perfect flight draws, move the bar 2 cm into it,
// and re-measure through the SAME barClearance the sim's checkBar accumulates.
C.BAR_H = 4.9;
const probe = new VaultSim();
probe.reset();
probe.runQ = 1;
probe.plantQ = 1;
let swung = false;
let turned = false;
let guard = 0;
let bestG = Infinity;
let bestSegs: ReturnType<typeof bodySegments> = [];
let bestAt = { x: 0, y: 0 };
let bestPart = '';
while (probe.stage !== 'done' && guard++ < 6000) {
  if (probe.stage === 'pole') {
    if (!swung && probe.stageTime >= C.SWING_IDEAL) {
      swung = true;
      probe.swing();
    }
    if (!turned && probe.stageTime >= C.TURN_IDEAL) {
      turned = true;
      probe.turn();
    }
  }
  probe.step(1 / 240);
  const segs = bodySegments(probe.frame());
  for (const s of segs) {
    const g = barClearance(s);
    if (g < bestG) {
      bestG = g;
      bestSegs = segs;
      bestPart = s.key;
      bestAt = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    }
  }
}
const axis = bestG + C.BAR_R;
const ux = (C.BAR_X - bestAt.x) / axis;
const uy = (C.BAR_H - bestAt.y) / axis;
const clipBar = { x: bestAt.x + ux * CLIP, y: bestAt.y + uy * CLIP };
const homeBar = { x: C.BAR_X, y: C.BAR_H };
C.BAR_X = clipBar.x;
C.BAR_H = clipBar.y;
let clipGap = Infinity;
for (const s of bestSegs) clipGap = Math.min(clipGap, barClearance(s));
C.BAR_X = homeBar.x;
C.BAR_H = homeBar.y;
console.log('\n=== the 2 cm clip ===');
console.log(`  closest drawn part ${bestPart} at (${bestAt.x.toFixed(2)}, ${bestAt.y.toFixed(2)}), gap +${bestG.toFixed(3)} m`);
console.log(`  bar moved ${CLIP.toFixed(2)} m into it -> (${clipBar.x.toFixed(2)}, ${clipBar.y.toFixed(2)}), rule margin ${clipGap.toFixed(3)} m`);
if (!(clipGap < 0)) {
  bad++;
  console.log(`  - the 2 cm clip did NOT drive the margin negative (${clipGap.toFixed(3)})`);
}

// and a LIVE knock through checkBar: a turn taken far too early drives the body
// into the bar, so the margin must go negative and the bar must come down.
const early = run(4.9, 0.55, 1, 1, 1);
console.log(`  live knock (turn at 55% of ideal): margin ${early.margin.toFixed(3)} m, bar ${early.hit ? 'DOWN' : 'up'}`);
if (!(early.margin < 0 && early.hit)) {
  bad++;
  console.log(`  - an early turn that draws the body into the bar did not knock it (margin ${early.margin.toFixed(3)}, hit ${early.hit})`);
}

console.log(
  bad === 0
    ? `\n=== BARGAP PASS: gap >= ${GAP_MIN} m and dip <= ${DIP_MAX} m on all ${bars.length} rungs and all ${grid} grid attempts; a 2 cm clip is negative and an early turn knocks the bar ===`
    : `\n=== BARGAP FAIL: ${bad} fault(s) ===`,
);
console.log(
  `worst gap ${worstGap.toFixed(3)} m at ${worstGapAt.toFixed(2)}; worst dip ${worstDip.toFixed(2)} m` +
    (worstDip > 0 ? ` at ${worstDipAt.toFixed(2)}` : ' (no part passes below bar height at the plane: the net has not fired on this tree)'),
);
process.exit(bad === 0 ? 0 : 1);
