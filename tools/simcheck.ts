import { VaultSim, C, bodySegments } from '../src/sim';

interface RunOpts {
  swingDelay?: number;
  turnDelay?: number;
  plantQ?: number;
  runQ?: number;
}

function attempt(o: RunOpts = {}) {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = o.runQ ?? 1;
  sim.plantQ = o.plantQ ?? 1;
  const dt = 1 / 240;
  let swingDone = false;
  let turnDone = false;
  let tTakeoff = 0;
  let tRelease = 0;
  let tLand = 0;
  let cmPeak = 0;
  // the CM's height where the CM itself passes the bar plane: the number the
  // owner asked to sit 0.25-0.45 above the bar. It is a ballistic number and no
  // drawn attitude can move it.
  let cmPlane = 0;
  let cmPlaneD = 99;
  // The drawn clearance, with ONE definition, stated here and used everywhere:
  // a capsule "can be at the bar's plane" iff its swept x extent (± its own
  // skin radius) contains BAR_X; then its clearance is the capsule's skin
  // height at that plane's x, minus the bar's top surface (BAR_H + BAR_R).
  // Points merely NEAR the plane (0.6 m past it, below the bar's top) are not
  // at the plane and are not counted: a body already past the bar cannot hit a
  // 6 cm bar it has left behind.
  let barClear = 99;
  let worstPt = '';
  let clearT = 0;
  let crossX = 0;
  // the post-crossing arc, on the DRAWN up-vector of every air frame after the
  // head (with its crown) has passed the plane
  const arcSamples: { y: number; a: number; t: number }[] = [];
  let headCrossed = false;
  const trajectory: number[][] = [];

  while (sim.time < 14) {
    const prevStage = sim.stage;
    sim.step(dt);
    if (prevStage === 'run' && sim.stage === 'pole') tTakeoff = sim.time;
    if (sim.stage === 'air' || sim.stage === 'land') cmPeak = Math.max(cmPeak, sim.cm.y);
    if (sim.stage === 'pole') {
      const t = sim.stageTime;
      if (!swingDone && o.swingDelay !== undefined && t >= o.swingDelay) {
        swingDone = true;
        sim.swing();
      }
      if (!turnDone && o.turnDelay !== undefined && t >= o.turnDelay) {
        turnDone = true;
        sim.turn();
      }
    }
    if (prevStage === 'pole' && sim.stage === 'air') tRelease = sim.time;
    if (prevStage === 'air' && sim.stage === 'land') tLand = sim.time;
    if (sim.stage === 'air') {
      // the CM's own plane: its height where the CM's x passes the bar, which
      // is the number the owner's 0.25-0.45 band is about
      const d = Math.abs(sim.cm.x - C.BAR_X);
      if (d < cmPlaneD) {
        cmPlaneD = d;
        cmPlane = sim.cm.y;
      }
      const f = sim.frame();
      for (const sg of bodySegments(f)) {
        const x0 = Math.min(sg.a.x - sg.ra, sg.b.x - sg.rb);
        const x1 = Math.max(sg.a.x + sg.ra, sg.b.x + sg.rb);
        if (x0 > C.BAR_X || x1 < C.BAR_X) continue;
        const dx = sg.b.x - sg.a.x;
        const k = Math.abs(dx) < 1e-9 ? 0 : Math.max(0, Math.min(1, (C.BAR_X - sg.a.x) / dx));
        const r = sg.ra + (sg.rb - sg.ra) * k;
        const cy = sg.a.y + (sg.b.y - sg.a.y) * k;
        const m = cy - r - (C.BAR_H + C.BAR_R);
        if (m < barClear) {
          barClear = m;
          worstPt = sg.key;
          clearT = sim.airTime;
          crossX = f.root.x;
        }
      }
      // the post-crossing arc: the head and its crown both past the plane
      if (!headCrossed) {
        const hx = f.root.x + f.up.x * 0.655;
        if (hx > C.BAR_X && hx + f.up.x * 0.1 > C.BAR_X) headCrossed = true;
      }
      if (headCrossed) arcSamples.push({ y: f.up.y, a: Math.atan2(f.up.x, f.up.y), t: sim.airTime });
    }
    if (sim.stage === 'pole' && Math.floor(sim.stageTime * 10) !== Math.floor((sim.stageTime - dt) * 10)) {
      trajectory.push([sim.stageTime, sim.cm.y, sim.phi, sim.psi, sim.bend, sim.handTop.y, sim.cm.x, sim.phiDot, sim.psiDot]);
    }
    if (sim.stage === 'done') break;
  }
  return { sim, tTakeoff, tRelease, tLand, airTime: tRelease && tLand ? tLand - tRelease : 0, barCrossMargin: barClear, worstPt, clearT, crossX, cmPeak, cmPlane, arcSamples, trajectory };
}

/** The post-crossing arc's three facts as a predicate, so the zeroing test can
 *  feed it broken arcs and require the same guard to reject them. `a` is
 *  atan2(up.x, up.y); the drawn roll makes it fall from -CROSS_ANGLE toward
 *  -(FLYAWAY + 2PI), so a positive step is a reversal. Monotonicity is judged
 *  on that angle, not on up.y itself: a somersault through inverted has exactly
 *  one minimum in up.y by construction, so up.y's derivative necessarily
 *  changes sign there; the unwrapped angle is the same fact without a turning
 *  point. */
const ARC_MAX_Y = 0.35;
const ARC_MIN_Y = -0.85;
function arcFaults(samples: { y: number; a: number; t: number }[]): string[] {
  if (samples.length < 10) return [`the post-crossing arc was not sampled (${samples.length} frames)`];
  const out: string[] = [];
  let maxY = -9, minY = 9, maxAt = '', minAt = '', prev: number | null = null, rev = 0, revAt = '';
  for (const s of samples) {
    if (s.y > maxY) { maxY = s.y; maxAt = `air@${s.t.toFixed(2)}`; }
    if (s.y < minY) { minY = s.y; minAt = `air@${s.t.toFixed(2)}`; }
    if (prev !== null) {
      const step = Math.atan2(Math.sin(s.a - prev), Math.cos(s.a - prev));
      if (step > 0.002) {
        rev++;
        if (!revAt) revAt = `air@${s.t.toFixed(2)}`;
      }
    }
    prev = s.a;
  }
  if (maxY > ARC_MAX_Y) out.push(`the drawn body stands up after the crossing (up.y ${maxY.toFixed(2)} at ${maxAt}; want <= ${ARC_MAX_Y})`);
  if (minY > ARC_MIN_Y) out.push(`the drawn body never goes inverted (lowest up.y ${minY.toFixed(2)} at ${minAt}; want <= ${ARC_MIN_Y})`);
  if (rev > 0) out.push(`the drawn somersault reverses (${rev} frames turn back, first at ${revAt})`);
  return out;
}

const f = (n: number, d = 2) => n.toFixed(d).padStart(6);

const cases: [string, RunOpts][] = [
  ['ideal          ', { swingDelay: 0.4, turnDelay: 1.0 }],
  ['no swing input ', { turnDelay: 1.0 }],
  ['early swing    ', { swingDelay: 0.12, turnDelay: 1.0 }],
  ['late swing     ', { swingDelay: 0.72, turnDelay: 1.0 }],
  ['early turn     ', { swingDelay: 0.4, turnDelay: 0.84 }],
  ['late turn      ', { swingDelay: 0.4, turnDelay: 1.18 }],
  ['no turn        ', { swingDelay: 0.4 }],
  ['bad plant      ', { swingDelay: 0.4, turnDelay: 1.0, plantQ: 0.25 }],
  ['slower run     ', { swingDelay: 0.4, turnDelay: 1.0, runQ: 0.35 }],
  ['all mediocre   ', { swingDelay: 0.62, turnDelay: 1.2, plantQ: 0.55, runQ: 0.55 }],
];

console.log('\n=== VAULT PHYSICS TUNING ===\n');
console.log('case                 peak  peakH  margin   bar  airT landSpd  reason  lowpt (at the plane)');
let noEnd = 0;
for (const [name, opts] of cases) {
  const r = attempt(opts);
  const s = r.sim;
  const res = s.result;
  if (!res) noEnd++;
  console.log(
    name +
      f(res ? res.peak : s.peak) +
      f(res ? res.peakHand : s.peakHand) +
      f(res ? res.margin : r.barCrossMargin) +
      (s.barHit ? '   HIT ' : '    ok ') +
      f(r.airTime) +
      f(s.landingSpeed, 1) +
      '   ' + (res ? res.reason : 'NOEND').padEnd(6) +
      ' ' + r.worstPt + '@air' + r.clearT.toFixed(2) + ' (' + r.barCrossMargin.toFixed(2) + ' m, pelvis x ' + r.crossX.toFixed(2) + ')',
  );
}

// A restart must be a true reset. Abort a vault after the pole is loaded and
// the turn is pressed, restart, and run the ideal inputs: every result field
// must equal a fresh attempt's (the stored push/pole load used to leak through
// reset and made the replay clear with a different margin).
// no quality is set here: reset itself has to restore the defaults, or the
// restart test would mask the leak it exists to catch
function scripted(sim: VaultSim) {
  let swingDone = false;
  let turnDone = false;
  let guard = 0;
  while (!sim.result && guard++ < 20_000) {
    sim.step(1 / 240);
    if (sim.stage === 'pole') {
      if (!swingDone && sim.stageTime >= 0.4) { swingDone = true; sim.swing(); }
      if (!turnDone && sim.stageTime >= 1.0) { turnDone = true; sim.turn(); }
    }
  }
  return sim.result;
}
const fresh = new VaultSim();
fresh.reset();
const freshResult = scripted(fresh);
const aborted = new VaultSim();
aborted.reset();
let guard = 0;
while (aborted.stage !== 'pole' && guard++ < 20_000) aborted.step(1 / 240);
while (aborted.stageTime < 1.02 && guard++ < 20_000) aborted.step(1 / 240);
// leave the aborted attempt with a poor approach and plant as well as stored
// push: the reset has to clear all of it
aborted.runQ = 0.25;
aborted.plantQ = 0.3;
aborted.swing();
aborted.turn();
aborted.reset();
const replayResult = scripted(aborted);
const restartClean = JSON.stringify(freshResult) === JSON.stringify(replayResult);
console.log('\n=== RESTART ===');
console.log(
  restartClean
    ? 'aborted attempt, then the same vault: identical to a fresh vault'
    : 'aborted attempt, then the same vault: DIFFERENT — state leaked through reset',
);
if (!restartClean) {
  console.log(' fresh ', JSON.stringify(freshResult));
  console.log(' replay', JSON.stringify(replayResult));
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}

const r = attempt({ swingDelay: C.SWING_IDEAL, turnDelay: C.TURN_IDEAL });
if (noEnd) {
  console.log(`\n=== SIM PROBLEMS (${noEnd}) ===`);
  console.log(` - ${noEnd} attempt(s) never reached a result`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}
// The retuned flight's own contract: the drawn body clears the plane by a hand
// to a forearm (0.12..0.30 m) and the CM peaks in 5.15..5.45. These are the two
// numbers the arc was retuned against, so they are guards, not notes. The
// clearance is measured on the capsules that can actually be AT the plane (see
// the definition in attempt()); a point 0.6 m past the bar is not one of them.
const CLEAR_BAND = [0.12, 0.3] as const;
const PEAK_BAND = [5.15, 5.45] as const;
// The owner's ceiling for the CM at its own plane crossing, 0.25-0.45 above
// the bar. It is a ballistic number: the drawn roll cannot move it, so the
// plant sits 4 cm deeper (C.BOX_Y) and the whole arc is 4 cm lower. The drawn
// clearance comes down with it and still holds its band.
const CM_PLANE_BAND = [0.25, 0.45] as const;
const inBand = (v: number, band: readonly [number, number]) => v >= band[0] && v <= band[1];
const arcProblems: string[] = [];
if (!inBand(r.barCrossMargin, CLEAR_BAND)) {
  arcProblems.push(`the drawn body clears the plane by ${r.barCrossMargin.toFixed(3)} m (${r.worstPt} at air ${r.clearT.toFixed(3)}, pelvis x ${r.crossX.toFixed(2)}); want ${CLEAR_BAND[0]}..${CLEAR_BAND[1]}`);
}
// The post-crossing arc: never upright, genuinely inverted, one monotonous
// somersault. Same three facts posecheck asserts on its own sampling.
for (const p of arcFaults(r.arcSamples)) arcProblems.push(p);
if (!inBand(r.cmPlane - C.BAR_H, CM_PLANE_BAND)) {
  arcProblems.push(`the CM is ${(r.cmPlane - C.BAR_H).toFixed(3)} m above the bar at the plane; want ${CM_PLANE_BAND[0]}..${CM_PLANE_BAND[1]}`);
}
if (!inBand(r.cmPeak, PEAK_BAND)) {
  arcProblems.push(`the CM peaks at ${r.cmPeak.toFixed(3)} m; want ${PEAK_BAND[0]}..${PEAK_BAND[1]}`);
}
// zeroing test: the same predicate must reject values either side of both bands,
// so a flight that drifted out of the contract cannot pass silently
const zeroed = [
  ['clearance 0.11', inBand(0.11, CLEAR_BAND)],
  ['clearance 0.40', inBand(0.4, CLEAR_BAND)],
  ['cm at plane 4.95', inBand(4.95 - C.BAR_H, CM_PLANE_BAND)],
  ['cm at plane 5.40', inBand(5.4 - C.BAR_H, CM_PLANE_BAND)],
  ['peak 5.00', inBand(5.0, PEAK_BAND)],
  ['peak 5.60', inBand(5.6, PEAK_BAND)],
] as const;
for (const [label, ok] of zeroed) {
  if (ok) arcProblems.push(`the arc guard accepts a zeroed value (${label})`);
}
// ...and zeroing each of the arc's three facts must fail too. These are
// hand-made arcs, so the predicate's teeth are tested, not today's numbers.
{
  const fromCross = Array.from({ length: 20 }, (_, i) => {
    const a = -1.3614 - i * 0.09;
    return { y: Math.cos(a), a, t: i / 120 };
  });
  const zeroedArcs: [string, typeof fromCross][] = [
    ['a flat arc that never inverts', fromCross.map((s) => ({ ...s, y: 0.1 }))],
    ['an upright frame after the crossing', fromCross.map((s, i) => (i === 10 ? { ...s, y: 1 } : s))],
    ['a reversal after the crossing', fromCross.map((s, i) => ({ ...s, a: i < 10 ? s.a : -1.3614 + i * 0.09 }))],
  ];
  if (arcFaults(fromCross).length) arcProblems.push(`the arc guard rejects a valid long-way somersault (${arcFaults(fromCross)[0]})`);
  for (const [label, samples] of zeroedArcs) {
    if (!arcFaults(samples).length) arcProblems.push(`the arc guard accepts ${label}`);
  }
}
if (arcProblems.length) {
  console.log(`\n=== ARC PROBLEMS (${arcProblems.length}) ===`);
  for (const p of arcProblems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  const ys = r.arcSamples.map((s) => s.y);
  console.log(
    `\nARC BANDS OK: plane clearance ${r.barCrossMargin.toFixed(3)} m (${r.worstPt}, air ${r.clearT.toFixed(3)}, pelvis x ${r.crossX.toFixed(2)}) in [${CLEAR_BAND[0]}, ${CLEAR_BAND[1]}], ` +
      `CM ${(r.cmPlane - C.BAR_H).toFixed(3)} m above the bar at the plane in [${CM_PLANE_BAND[0]}, ${CM_PLANE_BAND[1]}], peak ${r.cmPeak.toFixed(3)} m in [${PEAK_BAND[0]}, ${PEAK_BAND[1]}]; ` +
      `post-cross arc ${r.arcSamples.length} fr up.y ${Math.min(...ys).toFixed(2)}..${Math.max(...ys).toFixed(2)}, no reversal; zeroing each band and each arc fact rejects`,
  );
}
console.log('\nIdeal pole phase (t, cmY, phi, psi, bend, handY):');
for (const row of r.trajectory) {
  console.log(
    ' t=' + row[0].toFixed(2) +
    ' y=' + row[1].toFixed(2) +
    ' phi=' + ((row[2] * 180) / Math.PI).toFixed(0).padStart(4) +
    ' psi=' + ((row[3] * 180) / Math.PI).toFixed(0).padStart(4) +
    ' bend=' + row[4].toFixed(2) +
    ' hand=' + row[5].toFixed(2),
  );
}
console.log('\nTakeoff t=', r.tTakeoff.toFixed(2), ' release=', r.tRelease.toFixed(2), ' land=', r.tLand.toFixed(2));
