// The flyaway's two ends, measured on the drawn body at 240 Hz: it LEAVES the
// bar inverted — the lab's bar frame, hips the highest point, head ~0.55 m
// below and back toward the runway, chest down toward the bar — turns over
// once (invert -> upright crossing -> onto the back, no reversal), and arrives
// flat on the back with the head on the pit side, the chest to the sky and the
// legs LONG, extended up and back at the runway (Pass M).
//
// The old contract here was the opposite (a chest-up, laid-out release), which
// is the swan dive the owner rejected: this tool would have kept it. The
// per-frame inversion/chest/limb detail lives in tools/tuckcheck.ts; this one
// owns the ends and the arc, and the arc's shared facts live in arcguard.ts.
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
import { arcFacts, arcFaults, ARC_HEAD_DOWN, ARC_UPRIGHT_MAX, type ArcSample } from './arcguard';

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const dt = 1 / 240;
const samples: ArcSample[] = [];
let released = false;
let release: { upY: number; headDown: number; headBack: number; chest: number } | null = null;
let last: { upY: number; headPel: number; toe: number; kneeUp: number; ankleUp: number; ankleBehind: number; chest: number; t: number } | null = null;
let headDownAt = 0;
let zeroCross = 0;
let prevY: number | null = null;
let tuck: { upY: number; t: number } | null = null;

while (sim.time < 14) {
  sim.step(dt);
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= 0.4) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= 1.0) { turn = true; sim.turn(); }
  }
  if (sim.stage === 'air') {
    const f = sim.frame();
    const j = buildRig(f).j;
    const hip = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
    if (!released) {
      released = true;
      release = { upY: f.up.y, headDown: j.head.y - hip.y, headBack: j.head.x - hip.x, chest: f.front * f.fwd.y };
    }
    samples.push({ y: f.up.y, a: Math.atan2(f.up.x, f.up.y), t: sim.airTime });
    if (f.up.y < ARC_HEAD_DOWN && !headDownAt) headDownAt = sim.airTime;
    if (prevY !== null && (prevY <= 0) !== (f.up.y <= 0)) zeroCross++;
    prevY = f.up.y;
    // the upright tuck: sampled where the trunk IS most upright in the drawn
    // flight, not at a fixed air time — Pass J draws the air 1.6x longer, so
    // the vertical crossing moved from ~0.55 to ~0.76.
    if (!tuck || f.up.y > tuck.upY) tuck = { upY: f.up.y, t: sim.airTime };
    last = {
      upY: f.up.y,
      headPel: (j.head.x + j.neck.x) / 2 - hip.x,
      toe: Math.max(j.toeN.x, j.toeF.x) - hip.x,
      kneeUp: Math.min(j.kneeN.y, j.kneeF.y) - hip.y,
      ankleUp: Math.max(j.ankleN.y, j.ankleF.y) - hip.y,
      ankleBehind: -(Math.min(j.ankleN.x, j.ankleF.x) - hip.x),
      chest: f.front * f.fwd.y,
      t: sim.airTime,
    };
  }
  if (sim.stage === 'land' || sim.stage === 'done') break;
}

const facts = arcFacts(samples);
const problems: string[] = [];

if (!release || !last) {
  problems.push('the flight was never drawn');
} else {
  // A. the release is the lab's invert, not a layout
  if (release.upY > -0.55) problems.push(`the release is not inverted (up.y ${release.upY.toFixed(2)}; want <= -0.55, hips the highest point)`);
  if (release.headDown > -0.4) problems.push(`the head is only ${release.headDown.toFixed(2)} m below the hips at the release (want <= -0.40)`);
  if (release.headBack > -0.25) problems.push(`the head is ${release.headBack.toFixed(2)} m off the hips toward the pit at the release (want <= -0.25, back toward the runway)`);
  if (release.chest > -0.5) problems.push(`the release is not chest-down (chest.y ${release.chest.toFixed(2)}; want <= -0.50)`);
  // B. and it lands on the back, chest to the sky
  // Pass I: the air arrives INCLINED head-down toward the pit (the lab's 2.2),
  // the shoulders leading and the hips still up; the pad's own settle turns the
  // body flat onto the back (posecheck's mat-rest gate), so the dive -- not a
  // flat back -- is what the last air frame must show.
  if (last.upY < -0.58 || last.upY > -0.26) problems.push(`the last air frame is not inclined head-down toward the pit (up.y ${last.upY.toFixed(2)}; want -0.26..-0.58, the shoulders leading)`);
  if (last.headPel < 0.4) problems.push(`the last air frame has the head ${last.headPel.toFixed(2)} m east of the hips (want the head on the pit side, >= 0.40)`);
  // Pass M: the legs arrive LONG — the knees at/above the hips, the ankles
  // extended up over them and trailing back at the runway — not the ball's
  // knees-to-the-chest with the feet tucked under the hips.
  if (last.kneeUp < 0.15) problems.push(`the last air frame has the knees ${last.kneeUp.toFixed(2)} m above the hips (want the knees at/above hip level, >= 0.15)`);
  if (last.ankleUp < 0.3) problems.push(`the last air frame's ankles are only ${last.ankleUp.toFixed(2)} m above the hips (want the legs extended up, >= 0.30)`);
  if (last.ankleBehind < 0.3) problems.push(`the last air frame's ankles trail only ${last.ankleBehind.toFixed(2)} m back at the runway (want the legs extended behind the torso line, >= 0.30)`);
  if (last.chest < 0.6) problems.push(`the last air frame is not chest-up on the back (chest.y ${last.chest.toFixed(2)}; want >= 0.60)`);
}
if (zeroCross !== 2) problems.push(`up.y crosses zero ${zeroCross} times (want exactly two: over the bar, then the dive into the pad)`);
if (tuck && tuck.upY < 0.85) problems.push(`the upright tuck is not upright (up.y ${tuck.upY.toFixed(2)} at air ${tuck.t.toFixed(2)}; want >= 0.85)`);
if (headDownAt) problems.push(`a frame deeper into the invert than the release is drawn at air ${headDownAt.toFixed(2)} (up.y below ${ARC_HEAD_DOWN})`);
if (facts.upright > ARC_UPRIGHT_MAX) problems.push(`the upright pass is held for ${facts.upright.toFixed(2)} s (want <= ${ARC_UPRIGHT_MAX}); the trunk has to cross vertical once, but only as a tuck`);
for (const p of arcFaults(samples)) if (!problems.includes(p)) problems.push(p);

// the zeroing tests: each fact must be able to fail
{
  const good: ArcSample[] = samples.map((s) => ({ ...s }));
  const zeroed: [string, ArcSample[]][] = [
    ['a flat arc that never turns onto the back', good.map((s) => ({ ...s, y: 0.1, a: good[0].a }))],
    ['a frame past the release invert', good.map((s) => ({ ...s, y: -0.95 }))],
    // 0.58 s parked at dead vertical — clearly a stand, not Pass J's 0.15 s
    // crossing of the strict band
    ['a held upright trunk', good.map((s, i) => (i > 20 && i < 160 ? { ...s, y: 1 } : s))],
    ['a reversal', good.map((s, i) => ({ ...s, a: i < good.length / 2 ? s.a : good[good.length - 1 - i].a }))],
    ['a turn that never reaches the back', good.map((s) => ({ ...s, y: -0.6, a: good[0].a }))],
  ];
  for (const [label, s] of zeroed) if (!arcFaults(s).length) problems.push(`the arc guard accepts ${label}`);
}

console.log('flight table (air s, up.y, drawn attitude deg, chest.y, CM y):');
for (const t of [0.0, 0.1, 0.2, 0.3, 0.45, 0.55, 0.7, 0.85, 0.95]) {
  const f = new VaultSim();
  f.reset();
  f.runQ = 1;
  f.plantQ = 1;
  let sw = false;
  let tu = false;
  while (f.time < 14) {
    f.step(dt);
    if (f.stage === 'pole') {
      if (!sw && f.stageTime >= 0.4) { sw = true; f.swing(); }
      if (!tu && f.stageTime >= 1.0) { tu = true; f.turn(); }
    }
    const fr = f.buildFrame();
    if (fr.stage === 'air' && f.airTime >= t) break;
    if (fr.stage === 'land') break;
  }
  const fr = f.buildFrame();
  console.log(
    `  ${f.airTime.toFixed(2)}  up.y ${fr.up.y.toFixed(2).padStart(5)}  body ${((Math.atan2(-fr.up.x, fr.up.y) * 180) / Math.PI).toFixed(0).padStart(4)} deg  chest ${(fr.front * fr.fwd.y).toFixed(2).padStart(5)}  CM ${f.cm.y.toFixed(2)} m`,
  );
}
console.log(`release: up.y ${release?.upY.toFixed(2)}, head ${release?.headDown.toFixed(2)} m below the hips and ${release?.headBack.toFixed(2)} m back, chest ${release?.chest.toFixed(2)}`);
console.log(`mat: up.y ${last?.upY.toFixed(2)}, chest ${last?.chest.toFixed(2)}, head ${last?.headPel.toFixed(2)} m pit-side, toes ${last?.toe.toFixed(2)} m back, ankles ${last?.ankleUp.toFixed(2)} up / ${last?.ankleBehind.toFixed(2)} back`);
console.log(`flight: ${facts.sweepDeg.toFixed(0)} deg one-way turn, up.y min ${facts.minY.toFixed(2)}, upright ${facts.upright.toFixed(2)} s, reversals ${facts.reversals}, zero crossings ${zeroCross}`);
if (problems.length) {
  console.log(`\n=== FLIGHT PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\nFLIGHT OK: inverted at the release, chest down over the bar, one turn through the upright crossing onto the back with the legs long, chest to the sky on the mat.');
}
