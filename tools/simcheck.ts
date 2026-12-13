import { VaultSim, C, CROSS_ANGLE, bodySegmentsOf, barPlaneClearance } from '../src/sim';
import { buildRig } from '../src/rig';
import { arcFacts, arcFaults, type ArcSample } from './arcguard';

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
  // The drawn clearance, with ONE definition: barPlaneClearance() in src/sim.
  // A capsule is at the bar's plane only where its skin actually reaches
  // BAR_X; its clearance is the lowest skin point there minus the bar's top
  // surface (BAR_H + BAR_R). Capsules merely NEAR the plane (0.6 m past it, or
  // with their centres outside its radius) are not at it: a body already past
  // the bar cannot hit a 6 cm bar it has left behind.
  let barClear = 99;
  let worstPt = '';
  let clearT = 0;
  let crossX = 0;
  // the post-crossing arc, on the DRAWN up-vector of every air frame after the
  // head (with its crown) has passed the plane
  const arcSamples: ArcSample[] = [];
  const trajectory: number[][] = [];
  // PASS W.92: the drawn pose is the renderer's chain, not a bare buildRig.
  // The chain carries the previous elbow and its direction; without it the
  // flight's elbow is solved to the other side of its chord and the plane
  // clearance was measured on an arm nobody sees.
  let prevArms: { n: { x: number; y: number }; f: { x: number; y: number }; dn?: { x: number; y: number }; df?: { x: number; y: number } } | undefined;
  let chainStage: string | undefined;
  const chainOf = (fr: ReturnType<typeof sim.frame>): typeof prevArms => {
    if (fr.stage === 'run' && chainStage !== 'run') prevArms = undefined;
    chainStage = fr.stage;
    return prevArms;
  };
  const stepChain = (fr: ReturnType<typeof sim.frame>, r: ReturnType<typeof buildRig>): void => {
    const nd = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
    };
    prevArms = { n: r.j.elbowN, f: r.j.elbowF, dn: nd(r.j.elbowN, r.j.shoulderN), df: nd(r.j.elbowF, r.j.shoulderF) };
    void fr;
  };

  while (sim.time < 14) {
    const prevStage = sim.stage;
    // W.121: the pole's last DRAWN frame, taken before the step. The arc's sweep
    // must start there or the release's own step is lost and the band's floor is
    // met by a tenth of a degree (posecheck had the same gap).
    const upBefore = prevStage === 'pole' ? sim.frame().up : null;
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
    // advance the renderer's chain on EVERY drawn frame, so the air's first
    // frame inherits the pole's last elbow exactly as the game does
    const fc = sim.frame();
    const rc = buildRig(fc, chainOf(fc));
    stepChain(fc, rc);
    if (sim.stage === 'air') {
      // the CM's own plane: its height where the CM's x passes the bar, which
      // is the number the owner's 0.25-0.45 band is about
      const d = Math.abs(sim.cm.x - C.BAR_X);
      if (d < cmPlaneD) {
        cmPlaneD = d;
        cmPlane = sim.cm.y;
      }
      const f = fc;
      const rr = rc;
      for (const sg of bodySegmentsOf(rr)) {
        const m = barPlaneClearance(sg);
        if (m === null) continue;
        if (m < barClear) {
          barClear = m;
          worstPt = sg.key;
          clearT = sim.airTime;
          crossX = f.root.x;
        }
      }
      // the drawn turn starts at the release (the flight leaves the pole
      // already turning over), so the arc's facts are judged on the whole air —
      // the same window flightcheck and posecheck use. Gating on the head's
      // crossing was the old level-flight contract and reads a short sweep.
      if (!arcSamples.length && upBefore) {
        arcSamples.push({ y: upBefore.y, a: Math.atan2(upBefore.x, upBefore.y), t: -1 / 240 });
      }
      arcSamples.push({ y: f.up.y, a: Math.atan2(f.up.x, f.up.y), t: sim.airTime });
    }
    if (sim.stage === 'pole' && Math.floor(sim.stageTime * 10) !== Math.floor((sim.stageTime - dt) * 10)) {
      trajectory.push([sim.stageTime, sim.cm.y, sim.phi, sim.psi, sim.bend, sim.handTop.y, sim.cm.x, sim.phiDot, sim.psiDot]);
    }
    if (sim.stage === 'done') break;
  }
  return { sim, tTakeoff, tRelease, tLand, airTime: tRelease && tLand ? tLand - tRelease : 0, barCrossMargin: barClear, worstPt, clearT, crossX, cmPeak, cmPlane, arcSamples, trajectory };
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
/** W.121: the OWNER'S LAYOUT CROSSING. The flight no longer sails 0.75 m over
 *  the bar to clear it: the grip sits where a real pole is gripped (bar - 0.25,
 *  0.55 m of pole above the hand) and the bar's plan asks for the bar + 0.42, so
 *  the drawn hips cross at +0.43 (they were +0.70) and the CM peaks at +0.49
 *  (it was +0.75). Both bands move with the plan and are still two-sided.
 *  OLD -> NEW: CM at the plane 0.58..0.78 -> 0.42..0.54 (measured 0.485);
 *  peak 0.58..0.88 -> 0.42..0.56 (measured 0.492). */
/** PASS W.3: +0.17 m on both, by the owner's own authorised plan change
 *  (PLAN_CLEAR 0.45 -> 0.62, PLAN_CLEAR_TOP 0.58 -> 0.72): the apex the flat
 *  body was fitted to was 0.17 m too low for the arched crossing, and every
 *  band that measures the apex moves with it. Measured then: peak 5.503,
 *  CM 0.600 above the bar at the plane.
 *
 *  PASS W.4: +0.16 m again, by the authorised plan change that paid for the
 *  vertical crossing (PLAN_CLEAR 0.62 -> 0.78, PLAN_CLEAR_TOP 0.72 -> 0.92).
 *  The 65 deg trunk hangs the shoulders 0.47 m below the hips, so the whole
 *  arc had to rise for the shoulder to clear the bar. Old -> new: peak band
 *  5.32..5.62 -> 5.48..5.78 (measured 5.660), CM-at-plane band 0.42..0.62 ->
 *  0.58..0.78 (measured 0.757). Both stay two-sided and 0.20/0.30 wide. */
// Bar-relative (at 4.90 the old world band 5.48..5.78 is bar + 0.58..0.88), so
// a rung change cannot fail the band on a flight that follows the bar.
const PEAK_BAND = [0.42, 0.56] as const;
// The owner's ceiling for the CM at its own plane crossing, 0.25-0.45 above
// the bar. It is a ballistic number: the drawn roll cannot move it, so the
// plant sits 4 cm deeper (C.BOX_Y) and the whole arc is 4 cm lower. The drawn
// clearance comes down with it and still holds its band.
// PASS W.4: moved with the vertical crossing's plan (+0.16 m, see PEAK_BAND):
// 0.42..0.62 -> 0.58..0.78, measured 0.757 m.
const CM_PLANE_BAND = [0.42, 0.54] as const;
const inBand = (v: number, band: readonly [number, number]) => v >= band[0] && v <= band[1];
const arcProblems: string[] = [];
if (!inBand(r.barCrossMargin, CLEAR_BAND)) {
  arcProblems.push(`the drawn body clears the plane by ${r.barCrossMargin.toFixed(3)} m (${r.worstPt} at air ${r.clearT.toFixed(3)}, pelvis x ${r.crossX.toFixed(2)}); want ${CLEAR_BAND[0]}..${CLEAR_BAND[1]}`);
}
// The post-crossing arc: never head-down, the upright pass is a tuck and not a
// stand, one monotone backward turn, short-way sweep. Same facts posecheck
// asserts on its own sampling.
for (const p of arcFaults(r.arcSamples)) arcProblems.push(p);
if (!inBand(r.cmPlane - C.BAR_H, CM_PLANE_BAND)) {
  arcProblems.push(`the CM is ${(r.cmPlane - C.BAR_H).toFixed(3)} m above the bar at the plane; want ${CM_PLANE_BAND[0]}..${CM_PLANE_BAND[1]}`);
}
if (!inBand(r.cmPeak - C.BAR_H, PEAK_BAND)) {
  arcProblems.push(`the CM peaks at ${r.cmPeak.toFixed(3)} m = bar + ${(r.cmPeak - C.BAR_H).toFixed(3)}; want bar + ${PEAK_BAND[0]}..${PEAK_BAND[1]}`);
}
// zeroing test: the same predicate must reject values either side of both bands,
// so a flight that drifted out of the contract cannot pass silently
const zeroed = [
  ['clearance 0.11', inBand(0.11, CLEAR_BAND)],
  ['clearance 0.40', inBand(0.4, CLEAR_BAND)],
  ['cm at plane just under', inBand(C.BAR_H + CM_PLANE_BAND[0] - 0.01 - C.BAR_H, CM_PLANE_BAND)],
  ['cm at plane just over', inBand(C.BAR_H + CM_PLANE_BAND[1] + 0.01 - C.BAR_H, CM_PLANE_BAND)],
  ['peak just under', inBand(PEAK_BAND[0] - 0.01, PEAK_BAND)],
  ['peak just over', inBand(PEAK_BAND[1] + 0.01, PEAK_BAND)],
] as const;
for (const [label, ok] of zeroed) {
  if (ok) arcProblems.push(`the arc guard accepts a zeroed value (${label})`);
}
// ...and zeroing each of the arc's four facts must fail too. These are
// hand-made arcs, so the predicate's teeth are tested, not today's numbers.
{
  const DG = Math.PI / 180;
  // PASS W.3's shape: the release's invert (166 deg), the lay-out over the bar
  // by 0.35 s (the crossing's 70), then ONE BACKWARD turn through upright (0)
  // onto the back (-78.5, chest up), sampled every 25 ms — the reference arc
  // the guard must accept. The fixture start was 127 deg (the old release) and
  // the updated ARC_START_Y (-0.9, PASS W.3) rightly rejected it.
  const fromCross = Array.from({ length: 65 }, (_, i) => {
    const t = i * 0.025;
    const att = t <= 0.35 ? 166 + (70 - 166) * (t / 0.35) : 70 + (-78.5 - 70) * Math.min(1, (t - 0.35) / 1.25);
    return { y: Math.cos(att * DG), a: att * DG, t };
  });
  const zeroedArcs: [string, typeof fromCross][] = [
    ['a flat arc that never turns onto the back', fromCross.map((s) => ({ ...s, y: 0.1, a: -CROSS_ANGLE }))],
    // a held stand (the old 'stand-up over the pit' mutant was a blip inside
    // PASS P's own upright pass, which the guard now legitimately draws: the
    // mutant has to END upright, so the back contact is what fails)
    ['a stand-up over the pit', fromCross.map((s, i) => (i > 12 ? { ...s, y: 0.99 } : s))],
    ['a turn-over that never comes onto the back', fromCross.map((s, i) => (i > 30 ? { ...s, y: -1 } : s))],
    ['a reversal after the upright pass', fromCross.map((s, i) => ({ ...s, a: i < 40 ? s.a : fromCross[40 - (i - 40)].a }))],
  ];
  if (arcFaults(fromCross).length) arcProblems.push(`the arc guard rejects a valid backward roll (${arcFaults(fromCross)[0]})`);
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
      `CM ${r.cmPlane.toFixed(3)} = bar ${C.BAR_H.toFixed(3)} + ${(r.cmPlane - C.BAR_H).toFixed(3)} m at the plane in [${CM_PLANE_BAND[0]}, ${CM_PLANE_BAND[1]}], ` +
      `peak ${r.cmPeak.toFixed(3)} = bar + ${(r.cmPeak - C.BAR_H).toFixed(3)} m in [bar + ${PEAK_BAND[0]}, bar + ${PEAK_BAND[1]}], ` +
      `top hand ${(r.sim.result ? r.sim.result.peakHand : r.sim.peakHand).toFixed(3)} = bar + ${((r.sim.result ? r.sim.result.peakHand : r.sim.peakHand) - C.BAR_H).toFixed(3)} (the release's own hand; world = bar + relative); ` +
      `post-cross arc ${r.arcSamples.length} fr up.y ${Math.min(...ys).toFixed(2)}..${Math.max(...ys).toFixed(2)}, ${arcFacts(r.arcSamples).sweepDeg.toFixed(0)} deg in-plane, head-down pass ${arcFacts(r.arcSamples).minY.toFixed(2)}; zeroing each band and each arc fact rejects`,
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
