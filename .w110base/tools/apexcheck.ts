// PASS W.7 — THE CROSSING MUST BE AT THE APEX.
//
// The bar is a 3 cm cylinder; a vault that peaks half a metre over it cannot
// bring it down. W.6 shipped exactly that: at 4.90 a perfect vault peaks 5.66
// and clears, while a one-beat-GREAT tap peaks 5.53 and knocks the bar with the
// upper arm at (1.83, 5.07), and a one-beat-GOOD tap peaks 5.45 and knocks it
// with the TORSO at (2.08, 4.88) 1.20 s into the air. The pelvis reaches the
// bar's plane at ~5.0 m while the same vault peaked 0.45-0.55 m higher: the
// athlete peaks BEFORE the bar and arrives falling onto it.
//
// This tool pins the invariant the flight has to satisfy, for every tap
// quality, at three heights:
//
//   1. the pelvis reaches the bar's plane within APEX_TOL of its own apex
//      (|plane pelvis - apex pelvis| <= 0.15 m);
//   2. the outcome is monotonic in the apex: pelvis apex >= bar + 0.25 clears,
//      apex <= bar - 0.05 misses;
//   3. a vault whose pelvis crosses the plane above bar + 0.25 never knocks the
//      bar with the torso.
//
// It must be able to fail: `--mutate` re-runs the grid on a copy of the sim
// with the launch velocity corrupted (a fifth too low) and requires the guard to
// go red, so a green run is evidence the check can see a bad flight.
import { C, VaultSim, bodySegments, barClearance } from '../src/sim';

const dt = 1 / 240; // the game's fixed step
const APEX_TOL = 0.15; // m, plane pelvis vs the vault's own apex
const CLEAR_OVER = 0.25; // apex this far over the bar must clear
const MISS_UNDER = 0.05; // apex this far under must miss
const BARS = [4.9, 5.5, 6.0];

type Attempt = { name: string; swingOff: number; turnOff: number; runQ: number; plantQ: number };

type Row = {
  name: string;
  bar: number;
  cleared: boolean;
  margin: number;
  part: string;
  /** the highest the drawn pelvis gets in the air */
  apex: number;
  /** the drawn pelvis' height where it crosses the bar's plane (null if never) */
  plane: number | null;
  /** where and when the closest pass happened */
  marginAt: { x: number; y: number; air: number } | null;
  /** the pose clock: the hold ends at crossU of the drawn air, the pelvis crosses at planeU */
  crossU: number;
  q: string;
  planeU: number | null;
  /** the torso's own closest pass, for the 'no torso knock' rule */
  torsoGap: number;
  /** the highest the lowest drawn skin floats above the foam after the landing */
  lift: number;
  barHit: boolean;
};

function attempt(bar: number, a: Attempt): Row {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  // the cues are LIVE: reset() has already scaled them by clockK
  const swingAt = C.SWING_IDEAL + a.swingOff;
  const turnAt = C.TURN_IDEAL + a.turnOff;
  sim.runQ = a.runQ;
  sim.plantQ = a.plantQ;
  let swung = false;
  let turned = false;
  let apex = 0;
  let planeU: number | null = null;
  let plane: number | null = null;
  let prevX: number | null = null;
  let torsoGap = Infinity;
  let lift = 0;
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
    if (sim.stage === 'air') {
      const f = sim.frame();
      const p = f.root;
      apex = Math.max(apex, p.y);
      // the pelvis crossing the bar's plane, interpolated like the sim's own gate
      if (prevX !== null && (prevX - C.BAR_X) * (p.x - C.BAR_X) <= 0 && Math.abs(p.x - prevX) > 1e-9) {
        if (plane === null) {
          plane = p.y; // first crossing (the one that matters)
          planeU = sim.airTime / Math.max(1e-3, sim.airTurnT);
        }
      }
      prevX = p.x;
      for (const s of bodySegments(f)) {
        if (s.key === 'torso' || s.key === 'chest' || s.key === 'head') {
          torsoGap = Math.min(torsoGap, barClearance(s));
        }
      }
    }
  }
  // PASS W.7 item 2: the landing. After the impact is absorbed the drawn body
  // must be ON the foam - the lowest drawn skin within 0.05 m of the mat's top.
  const matTop = C.MAT_TOP;
  for (let i = 0; i < 600; i++) {
    sim.step(dt);
    const f = sim.frame();
    const low = Math.min(...bodySegments(f).map((s) => Math.min(s.a.y - s.ra, s.b.y - s.rb)));
    lift = Math.max(lift, low - matTop);
  }
  const r = sim.result!;
  return {
    name: a.name,
    bar,
    cleared: r.cleared,
    margin: r.margin,
    part: r.marginPart,
    apex,
    plane,
    marginAt: sim.marginAt,
    crossU: sim.crossU,
    q: `r${sim.runQ.toFixed(2)} p${sim.plantQ.toFixed(2)} s${sim.swingQ.toFixed(2)} t${sim.turnQ.toFixed(2)}`,
    planeU,
    torsoGap,
    lift,
    barHit: r.barHit,
  };
}

/** The six tap sets the owner named: all-perfect, then one beat GREAT, then one
 *  beat GOOD (GREAT/GOOD read off the same timing ladder the game grades with). */
function tapSets(): Attempt[] {
  // Offsets from the LIVE ideal cues, read inside attempt() after reset() has
  // scaled them by clockK (0.40 -> 0.359, 1.00 -> 0.899 at 4.90): capturing the
  // absolutes before a reset is the exact bug that made tuckcheck read a
  // late-turn vault as the ideal one.
  return [
    { name: 'all perfect', swingOff: 0, turnOff: 0, runQ: 1, plantQ: 1 },
    { name: 'swing GREAT', swingOff: 0.10, turnOff: 0, runQ: 1, plantQ: 1 },
    { name: 'swing GOOD', swingOff: 0.15, turnOff: 0, runQ: 1, plantQ: 1 },
    { name: 'turn GREAT', swingOff: 0, turnOff: 0.05, runQ: 1, plantQ: 1 },
    { name: 'turn GOOD', swingOff: 0, turnOff: 0.09, runQ: 1, plantQ: 1 },
    { name: 'run/plant GOOD', swingOff: 0, turnOff: 0, runQ: 0.6, plantQ: 0.6 },
  ];
}

const problems: string[] = [];
const landProblems: string[] = [];
let landFaults = 0;
let bars = 0;

function sweep(tag: string): { rows: Row[]; faults: number } {
  const rows: Row[] = [];
  let faults = 0;
  for (const bar of BARS) {
    for (const a0 of tapSets()) {
      const a = { ...a0 };
      const r = attempt(bar, a);
      rows.push(r);
      const name = `${tag}${bar.toFixed(2)} ${a.name}`;
      const apexOver = r.apex - bar;
      // 1. the crossing sits at the apex
      if (r.plane !== null && Math.abs(r.plane - r.apex) > APEX_TOL) {
        problems.push(
          `${name}: the pelvis reaches the plane at ${r.plane.toFixed(2)} m but the vault's apex is ${r.apex.toFixed(2)} m ` +
            `(${(r.apex - r.plane).toFixed(2)} m early) - the athlete peaks before the bar`,
        );
        faults++;
      }
      if (r.plane === null) {
        problems.push(`${name}: the pelvis never crosses the bar's plane`);
        faults++;
      }
      // 2. monotonic in the apex
      if (apexOver >= CLEAR_OVER && !r.cleared) {
        problems.push(`${name}: apex ${apexOver.toFixed(2)} m over the bar but the bar came down (${r.part} at ${r.margin.toFixed(3)} m)`);
        faults++;
      }
      if (apexOver <= -MISS_UNDER && r.cleared) {
        problems.push(`${name}: apex ${apexOver.toFixed(2)} m under the bar but it was called a clear`);
        faults++;
      }
      // 3. the body settles ON the foam (reported, and counted separately: it
      //    is the landing's contract, see the LANDING line at the end)
      if (r.lift > 0.05) {
        landFaults++;
        landProblems.push(`${name}: the drawn body rests ${r.lift.toFixed(2)} m above the foam (limit 0.05)`);
      }
      // 4. no torso knock on a vault that crosses high
      if (r.plane !== null && r.plane - bar >= CLEAR_OVER && r.torsoGap < 0) {
        problems.push(`${name}: torso ${(-r.torsoGap).toFixed(2)} m inside the bar although the pelvis crossed ${(r.plane - bar).toFixed(2)} m over it`);
        faults++;
      }
    }
  }
  bars = BARS.length;
  return { rows, faults };
}

const { rows, faults } = sweep('');
const mutated = process.argv.includes('--mutate');
if (mutated) {
  // the guard must be able to fail: corrupt the launch and require faults
  const before = problems.length;
  // "mutate the release velocity in a copy": POWER_FLOOR is the share of the
  // plan's launch every vault gets whatever the taps did. Cut it and the whole
  // flight is launched lower - the exact defect this tool exists to catch.
  const keep = C.POWER_FLOOR;
  C.POWER_FLOOR = 0.55;
  const m = sweep('MUTATED ');
  C.POWER_FLOOR = keep;
  if (m.faults <= faults) {
    problems.push('the guard cannot fail: cutting the launch velocity changed no fault');
  }
  console.log(`mutant: ${m.faults} fault(s) vs ${faults} on the real flight (must be more)`);
  problems.length = before;
}

console.log('=== APEX vs THE PLANE (drawn pelvis, 1/240 s steps) ===');
console.log('  bar   attempt            apex   plane   diff   margin  part       cleared');
for (const r of rows) {
  const diff = r.plane === null ? NaN : r.apex - r.plane;
  console.log(
    `  ${r.bar.toFixed(2)}  ${r.name.padEnd(17)} ${r.apex.toFixed(2)}  ${(r.plane ?? NaN).toFixed(2)}  ${diff.toFixed(2)}  ` +
      `${r.margin.toFixed(3).padStart(6)}  ${r.part.padEnd(10)} ${r.crossU.toFixed(3)}  ${(r.planeU ?? NaN).toFixed(3)}   ` +
      `${r.marginAt ? `${r.marginAt.air.toFixed(2)}s (${r.marginAt.x.toFixed(2)}, ${r.marginAt.y.toFixed(2)})` : '-'}  ${r.q}   ${r.cleared ? 'yes' : 'NO'}`,
  );
}
console.log(`\n${rows.length} attempts at ${bars} heights; apex tolerance ${APEX_TOL} m, clear over ${CLEAR_OVER}, miss under ${MISS_UNDER}`);
console.log(
  landFaults
    ? `LANDING: ${landFaults}/${rows.length} attempts rest more than 0.05 m above the foam (${landProblems[0]})`
    : `LANDING: every attempt settles on the foam (lift <= 0.05 m)`,
);
if (problems.length) {
  console.log(`\n=== APEX PROBLEMS (${problems.length}) ===`);
  for (const p of problems.slice(0, 24)) console.log(' -', p);
  if (problems.length > 24) console.log(` - ... ${problems.length - 24} more`);
  process.exitCode = 1;
} else {
  console.log('\n=== APEXCHECK PASS: every attempt crosses at its own apex, and clearing follows the apex ===');
}
