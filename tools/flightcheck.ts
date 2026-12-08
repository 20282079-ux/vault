// The flyaway's two ends, measured on the drawn body at 240 Hz, as PASS P
// draws them: the body LEAVES the bar inverted (hips the highest point, head
// ~0.5 m below and back toward the runway, chest down), lays out over the bar,
// then turns BACKWARDS once — through upright, onto the back — and arrives on
// the mat with the head on the pit side, the chest to the sky, the knees bent
// and the feet raised. The old contract here wanted a head-down arrival (the
// crown leading), which is the front flip the owner rejected.
//
// PASS W.3: the release is the 166 deg invert now (it was 127), so the head's
// own offset from the hips at the release is 0.12 m back, not 0.25 (the head is
// 14 deg off straight-down when the trunk is at 166), and the chest normal's y
// is -0.24 by construction. The arc's shared facts live in arcguard.ts.
//
// The old contract here was the opposite (a chest-up, laid-out release), which
// is the swan dive the owner rejected: this tool would have kept it. The
// per-frame inversion/chest/limb detail lives in tools/tuckcheck.ts; this one
// owns the ends and the arc, and the arc's shared facts live in arcguard.ts.
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
import { arcFacts, arcFaults, ARC_END_Y_MAX, ARC_END_Y_MIN, ARC_UPRIGHT_MIN, type ArcSample } from './arcguard';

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
  if (release.headBack > -0.08) problems.push(`the head is ${release.headBack.toFixed(2)} m off the hips toward the pit at the release (want <= -0.08, back toward the runway)`);
  // PASS W.3: the release is 166 deg, so the trunk's own perpendicular is 14 deg
  // above horizontal and the chest normal's y is -0.24 BY CONSTRUCTION (it was
  // -0.60 at the old 127 deg release). The gate is still "the chest faces down,
  // never up": at 166 deg that is <= -0.20, not the 127 deg's <= -0.50.
  if (release.chest > -0.2) problems.push(`the release is not chest-down (chest.y ${release.chest.toFixed(2)}; want <= -0.20 at the 166 deg release)`);
  // B. and it lands on the BACK, chest to the sky (PASS P)
  // The air arrives ON the back: the trunk 11.5-20 deg above level with the
  // head on the pit side, the chest to the sky, the knees bent and the feet
  // raised. The old contract wanted the last air frame inclined HEAD-DOWN
  // (up.y -0.26..-0.58, the shoulders leading): that is the crown-first dive
  // the owner rejected, and the pad then had to add 30 deg of its own to get
  // the athlete onto his back.
  if (last.upY < ARC_END_Y_MIN || last.upY > ARC_END_Y_MAX) problems.push(`the last air frame is not on the back (up.y ${last.upY.toFixed(2)}; want ${ARC_END_Y_MIN}..${ARC_END_Y_MAX}, 0-30 deg above level with the head pit-side)`);
  if (last.headPel < 0.4) problems.push(`the last air frame has the head ${last.headPel.toFixed(2)} m east of the hips (want the head on the pit side, >= 0.40)`);
  // the knees arrive bent (the brief's 20-45 deg) with the feet raised: the
  // knees near hip level, the ankles above them and trailing at the runway.
  if (last.kneeUp < -0.15) problems.push(`the last air frame has the knees ${last.kneeUp.toFixed(2)} m above the hips (want the knees near hip level, >= -0.15: the feet are raised at the contact)`);
  // PASS P: the drawn ankle sits ~0.19 m above the pelvis at the contact while
  // the FEET are 0.44 m above the foam (the brief's own 0.25-0.60 fact, owned by
  // tools/flightpathcheck.ts); this line is the drawn ankle vs the hips.
  if (last.ankleUp < 0.12) problems.push(`the last air frame's ankles are only ${last.ankleUp.toFixed(2)} m above the hips (want the feet raised at the contact, >= 0.12)`);
  if (last.ankleBehind < 0.3) problems.push(`the last air frame's ankles trail only ${last.ankleBehind.toFixed(2)} m back at the runway (want the legs extended behind the torso line, >= 0.30)`);
  if (last.chest < 0.6) problems.push(`the last air frame is not chest-up on the back (chest.y ${last.chest.toFixed(2)}; want >= 0.60)`);
}
// PASS P: the trunk crosses level ONCE — the lay-out over the bar — and then
// stays on the upright/back side of level for the rest of the backward turn.
if (zeroCross !== 1) problems.push(`up.y crosses zero ${zeroCross} times (want exactly one: the lay-out over the bar)`);
// PASS P: the trunk must come through upright (the backward half-turn). The
// old guard forbade exactly this pass, because the old upright was the
// stand-up somersault; in Pass P it is the turn itself.
if (tuck && tuck.upY < ARC_UPRIGHT_MIN) problems.push(`the drawn trunk never comes through upright (up.y peaks at ${tuck.upY.toFixed(2)} at air ${tuck.t.toFixed(2)}; want >= ${ARC_UPRIGHT_MIN}: the backward half-turn onto the back)`);
for (const p of arcFaults(samples)) if (!problems.includes(p)) problems.push(p);

// the zeroing tests: each fact must be able to fail
{
  const good: ArcSample[] = samples.map((s) => ({ ...s }));
  const zeroed: [string, ArcSample[]][] = [
    ['a flat arc that never turns onto the back', good.map((s) => ({ ...s, y: 0.1, a: good[0].a }))],
    ['a frame past the release invert', good.map((s) => ({ ...s, y: -0.95 }))],
    // PASS P: the flight legitimately comes through upright, so the mutant is
    // the old front flip — the crown leading, head-down mid-flight.
    // PASS W.5: it dives AFTER the lay-out (the state gate starts when the
    // trunk has risen above ARC_LAYOUT_RISEN), not during the signed-off hold:
    // a dive inside the hold is the crossing pose, not a front flip.
    ['a front flip (head-down over the pit)', good.map((s, i) => (i > 200 ? { ...s, y: -1 } : s))],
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
console.log(`flight: ${facts.sweepDeg.toFixed(0)} deg one-way turn, up.y min ${facts.minY.toFixed(2)}, head-down pass ${facts.minY.toFixed(2)} at ${facts.minAt}, backward ${facts.backDeg.toFixed(0)} deg, zero crossings ${zeroCross}`);
if (problems.length) {
  console.log(`\n=== FLIGHT PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\nFLIGHT OK: inverted at the release, chest down over the bar, one turn through the upright crossing onto the back with the legs long, chest to the sky on the mat.');
}
