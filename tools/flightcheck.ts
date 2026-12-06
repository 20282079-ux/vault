// The flyaway contract, measured on the drawn body at 240 Hz: the vaulter
// leaves the bar chest-up with the hips leading, never goes head-down, crosses
// upright once and only as a tuck, and arrives on the upper back with the head
// on the pit side and the legs back toward the runway. The flight's arc and CM
// are not this tool's bands (simcheck owns those); this is the attitude.
import { VaultSim, CROSS_ANGLE, SUPINE_ANGLE } from '../src/sim';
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
let release: { upY: number; headPel: number; chestUp: number } | null = null;
let pass: { upY: number; kneeUp: number; t: number } | null = null;
let last: { upY: number; headPel: number; toe: number; chest: number } | null = null;
let headDownAt = 0;
let prev: number | null = null;

while (sim.time < 14) {
  sim.step(dt);
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= 0.4) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= 1.0) { turn = true; sim.turn(); }
  }
  if (sim.stage === 'air') {
    if (!released) {
      released = true;
      const f = sim.buildFrame();
      const j = buildRig(f).j;
      release = { upY: f.up.y, headPel: j.head.x - j.pelvis.x, chestUp: -f.fwd.y * f.front };
    }
    const f = sim.buildFrame();
    const j = buildRig(f).j;
    const a = Math.atan2(f.up.x, f.up.y);
    samples.push({ y: f.up.y, a, t: sim.stageTime });
    if (f.up.y < ARC_HEAD_DOWN && !headDownAt) headDownAt = sim.stageTime;
    if (prev !== null) {
      const step = Math.atan2(Math.sin(a - prev), Math.cos(a - prev));
      if (Math.abs(step) > 0.002 && Math.abs(step) < 3) {
        // no direction assumption here: count direction changes after the sweep sign is known
      }
    }
    prev = a;
    if (!pass && Math.abs(f.up.y) > 0.999) {
      pass = {
        upY: f.up.y,
        kneeUp: Math.min(j.kneeN.y - j.hipN.y, j.kneeF.y - j.hipF.y),
        t: sim.stageTime,
      };
    }
    last = {
      upY: f.up.y,
      headPel: (j.head.x + j.neck.x) / 2 - j.pelvis.x,
      toe: Math.max(j.toeN.x, j.toeF.x) - j.pelvis.x,
      chest: f.fwd.y * f.front,
    };
  }
  if (sim.stage === 'land' || sim.stage === 'done') break;
}

const facts = arcFacts(samples);
const problems: string[] = [];

if (!release || !last) {
  problems.push('the flight was never drawn');
} else {
  if (release.upY < 0.1) problems.push(`the release is not chest-up (up.y ${release.upY.toFixed(2)}; want >= 0.10)`);
  if (release.headPel > -0.4) problems.push(`the hips do not lead the head off the bar (head is ${release.headPel.toFixed(2)} m from the pelvis; want <= -0.40)`);
  if (last.upY < -0.1 || last.upY > 0.3) problems.push(`the last air frame is not onto the back (up.y ${last.upY.toFixed(2)}; want the back, up.y ~0.07)`);
  if (last.headPel < 0.4) problems.push(`the last air frame has the head ${last.headPel.toFixed(2)} m east of the pelvis (want the head on the pit side, >= 0.40)`);
  if (last.toe > -0.7) problems.push(`the last air frame has the toes ${last.toe.toFixed(2)} m from the pelvis, not back toward the runway (want <= -0.70)`);
  if (last.chest < 0.6) problems.push(`the last air frame is not chest-up on the back (chest.y ${last.chest.toFixed(2)}; want >= 0.60)`);
}
if (headDownAt) problems.push(`a head-down frame is drawn at air ${headDownAt.toFixed(2)} (up.y below ${ARC_HEAD_DOWN})`);
if (facts.upright > ARC_UPRIGHT_MAX) problems.push(`the upright pass is held for ${facts.upright.toFixed(2)} s (want <= ${ARC_UPRIGHT_MAX}); the trunk has to cross vertical once, but only as a tuck`);
if (facts.sweepDeg < 150 || facts.sweepDeg > 180) problems.push(`the drawn roll sweeps ${facts.sweepDeg.toFixed(0)} deg (want the short way, 150-180)`);
if (facts.reversals) problems.push(`the drawn roll reverses ${facts.reversals} times (first at ${facts.revAt})`);
if (pass && pass.kneeUp < 0.02) problems.push(`at the upright pass the knees are ${pass.kneeUp.toFixed(2)} m below the hips (want knees up, >= 0.02 m above)`);

// the zeroing tests: each fact must be able to fail
const span = CROSS_ANGLE - SUPINE_ANGLE;
const good = Array.from({ length: 24 }, (_, i) => {
  const a = -CROSS_ANGLE + (i * span) / 23;
  return { y: Math.cos(a), a, t: i / 120 };
});
const zeroed: [string, typeof good][] = [
  ['a flat arc that never turns onto the back', good.map((s) => ({ ...s, y: 0.1, a: -CROSS_ANGLE }))],
  ['a fully head-down frame', good.map((s, i) => (i === 12 ? { ...s, y: -1 } : s))],
  ['a held upright trunk', good.map((s, i) => (s.y > 0.9 || (i > 8 && i < 20) ? { ...s, y: 1 } : s))],
  ['a reversal', good.map((s, i) => ({ ...s, a: i < 12 ? s.a : good[23 - i].a }))],
];
if (arcFaults(good).length) problems.push(`the arc guard rejects a valid backward roll (${arcFaults(good)[0]})`);
for (const [label, s] of zeroed) if (!arcFaults(s).length) problems.push(`the arc guard accepts ${label}`);

console.log('flight table (air s, up.y, body angle from upright, CM y):');
for (const t of [0.3, 0.45, 0.56, 0.62, 0.67, 0.72, 0.79, 0.9]) {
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
    if (f.stage === 'air' && f.stageTime >= t) break;
    if (f.stage === 'land') break;
  }
  const fr = f.buildFrame();
  console.log(
    `  ${f.stageTime.toFixed(2)}  up.y ${fr.up.y.toFixed(2).padStart(5)}  body ${((f.bodyAng * 180) / Math.PI).toFixed(0).padStart(4)} deg  CM ${f.cm.y.toFixed(2)} m`,
  );
}
console.log(`release chest-up up.y ${release?.upY.toFixed(2)}, head ${release?.headPel.toFixed(2)} m behind the hips`);
console.log(`post-cross: ${facts.sweepDeg.toFixed(0)} deg, up.y min ${facts.minY.toFixed(2)}, upright ${facts.upright.toFixed(2)} s, reversals ${facts.reversals}`);
if (problems.length) {
  console.log(`\n=== FLIGHT PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\nFLIGHT OK: chest-up release, hips leading, no head-down, one tucked upright pass, onto the back head-first.');
}
