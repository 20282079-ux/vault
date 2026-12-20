// PASS W.102: THE RELEASE'S ONE-FRAME HOLD.
//
// The W.99 audit measured the hand-over at the release (pole -> air): the
// drawn pelvis moved 0.0049 m in the seam frame while the pole's top moved
// 0.0515 m, and the pelvis then caught up in a surge of about 2.5x its normal
// step. On cca21eb the same fault, measured at 240 Hz: the seam frame steps
// 0.0119 m (the pole's slow tail) and the very next air frame 0.0221 m, 1.86x
// - the body hangs on the pole for one frame and then jumps to catch it.
//
// The cause was in seamBlend's surplus: stepAir builds the frame for its own
// checks and the caller then builds the one it reads, at the same this.time.
// The surplus was captured on that second build against a zero-length step, so
// the flight's own speed read as zero and sv came out as +ref instead of
// ref - own. The seam ADDED the pole's speed a second time (and with it a
// 0.24 m float of the drawn pelvis over the window). PASS W.102 captures the
// surplus on the first build with tau > 0 and returns the same pose on the
// same instant.
//
// This tool draws the vault the way the tools read it (one frame per 240 Hz
// step, the swing and the turn on the sim's own cues). The game's 60 Hz read
// builds one frame per rAF and never built two at the same instant, so its
// frames were already right; W.102 makes the 240 Hz read agree with them.
// It fails on:
//   floor  the seam frame's step is below 0.80 x the pole's own last step:
//          the pelvis hangs on the pole instead of leaving on the pole's own
//          speed. (Before W.274 piece 4B the drawn flight was the 0.625x
//          physics, so the flight's mean ~ the pole's step and the floor read
//          the 20-frame mean after the seam; the real-time flight is 1.6x
//          faster than the pole's drawn line, so the floor is the pole's own
//          step. The surge and factor gates still read the frames after.)
//   surge  a step in the 20 frames after the seam is above 1.45 x the step
//          before it: the one-frame catch-up. On cca21eb 0.0221/0.0119 = 1.86;
//          after W.102 0.0120/0.0119 = 1.01.
//   factor a single step is above 1.30 x its own local mean (the 3 frames
//          either side): a broad guard against a one-frame pop anywhere in the
//          hand-over.
// The mutant: a pelvis artificially held on the pole's last drawn frame at the
// seam (setSeamMutant('hold')), which must go red on the floor.
//
//   npx tsx tools/releasesmooth.ts
import { C, VaultSim, setSeamMutant } from '../src/sim';

const DT = 1 / 240;
const NEAR = 20;
const SEAM_FLOOR = 0.8;
const SURGE_CEIL = 1.45;
const FRAME_CEIL = 1.3;

type V = { x: number; y: number };
type Row = { t: number; stage: string; root: V; step: number };
type Walk = { rows: Row[]; seam: number };

const dist = (a: V, b: V): number => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (a: number[]): number => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

/** One vault, read the way the game reads it: the cue fires before the step,
 *  then the caller builds the frame at the end of it. `mut` is the sim's own
 *  test-only defect at the release seam. */
const walk = (mut: 'hold' | null): Walk => {
  setSeamMutant(mut);
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let sw = false;
  let tu = false;
  const rows: Row[] = [];
  let prev: V | null = null;
  while ((sim.stage as string) !== 'done') {
    if (sim.stage === 'pole') {
      if (!sw && sim.stageTime >= C.SWING_IDEAL) {
        sw = true;
        sim.swing();
      }
      if (!tu && sim.stageTime >= C.TURN_IDEAL) {
        tu = true;
        sim.turn();
      }
    }
    sim.step(DT);
    if ((sim.stage as string) === 'done') break;
    const f = sim.frame();
    const root = f.root as V;
    rows.push({
      t: sim.time,
      stage: f.stage,
      root,
      step: prev ? dist(root, prev) : 0,
    });
    prev = root;
  }
  setSeamMutant(null);
  const seam = rows.findIndex((r, i) => i > 0 && r.stage === 'air' && rows[i - 1].stage === 'pole');
  return { rows, seam };
};

type Facts = {
  seamT: number;
  seamStep: number;
  prevStep: number;
  nextStep: number;
  afterMean: number;
  floorRatio: number;
  min: Row;
  max: Row;
  surge: number;
  surgeAt: Row;
  factor: number;
  factorAt: Row;
};

const facts = (w: Walk): Facts => {
  const { rows, seam } = w;
  const lo = Math.max(1, seam - NEAR);
  const hi = Math.min(rows.length - 1, seam + NEAR);
  const win = rows.slice(lo, hi + 1);
  const after = rows.slice(seam + 1, hi + 1);
  const afterMean = mean(after.map((r) => r.step));
  const min = win.reduce((b, r) => (r.step < b.step ? r : b), win[0]);
  const max = win.reduce((b, r) => (r.step > b.step ? r : b), win[0]);
  let surge = 0;
  let surgeAt = after[0] ?? rows[seam];
  for (let i = seam + 1; i <= hi; i++) {
    const r = rows[i].step / Math.max(1e-9, rows[i - 1].step);
    if (r > surge) {
      surge = r;
      surgeAt = rows[i];
    }
  }
  // each air step against its own local mean (the 3 frames either side)
  let factor = 0;
  let factorAt = rows[seam];
  for (let i = seam; i <= hi; i++) {
    const nb: number[] = [];
    for (let j = Math.max(seam, i - 3); j <= Math.min(hi, i + 3); j++) if (j !== i) nb.push(rows[j].step);
    const r = rows[i].step / Math.max(1e-9, mean(nb));
    if (r > factor) {
      factor = r;
      factorAt = rows[i];
    }
  }
  const seamStep = rows[seam].step;
  const prevStep = rows[seam - 1].step;
  return {
    seamT: rows[seam].t,
    seamStep,
    prevStep,
    nextStep: rows[seam + 1]?.step ?? 0,
    afterMean,
    // W.274 piece 4B: the drawn flight is now the physical flight (1.6x the
    // old drawn rate), so the pole's own drawn step (the unchanged 2.06 m/s
    // line) is no longer ~the flight's mean: the floor is the pole's own last
    // step (the seam frame must leave on the pole's speed, not slower).
    floorRatio: seamStep / Math.max(1e-9, prevStep),
    min,
    max,
    surge,
    surgeAt,
    factor,
    factorAt,
  };
};

const f1 = (x: number): string => x.toFixed(4);

const w = walk(null);
if (w.seam < 0) {
  console.log('=== RELEASESMOOTH FAIL: no pole -> air seam in the walk ===');
  process.exitCode = 1;
} else {
  const F = facts(w);
  const bad: string[] = [];
  if (F.floorRatio < SEAM_FLOOR - 1e-9) {
    bad.push(
      `the seam frame steps ${f1(F.seamStep)} m, ${F.floorRatio.toFixed(2)} x the pole's own last step ${f1(F.prevStep)} m (floor ${SEAM_FLOOR}: the pelvis hangs on the pole)`,
    );
  }
  if (F.surge > SURGE_CEIL + 1e-9) {
    bad.push(
      `the frame at t ${F.surgeAt.t.toFixed(4)} steps ${F.surge.toFixed(2)} x the one before it (ceiling ${SURGE_CEIL}: the one-frame catch-up)`,
    );
  }
  if (F.factor > FRAME_CEIL + 1e-9) {
    bad.push(
      `the frame at t ${F.factorAt.t.toFixed(4)} is ${F.factor.toFixed(2)} x its own local mean (ceiling ${FRAME_CEIL}: a one-frame pop)`,
    );
  }

  console.log('W.102 the drawn pelvis (root) through the release seam, 240 Hz:');
  console.log(`seam           t ${F.seamT.toFixed(4)} s   step ${f1(F.seamStep)} m   (previous ${f1(F.prevStep)}, next ${f1(F.nextStep)})`);
  console.log(`pole last step ${f1(F.prevStep)} m   (floor reference, W.274 piece 4B)   flight mean ${f1(F.afterMean)} m over the ${NEAR} air frames after the seam (info)`);
  console.log(`smallest step  ${f1(F.min.step)} m at t ${F.min.t.toFixed(4)} (${(F.min.t - F.seamT).toFixed(4)} s from the seam)`);
  console.log(`largest step   ${f1(F.max.step)} m at t ${F.max.t.toFixed(4)} (${(F.max.t - F.seamT).toFixed(4)} s from the seam)`);
  console.log(`surge          ${F.surge.toFixed(2)} x at t ${F.surgeAt.t.toFixed(4)};  factor ${F.factor.toFixed(2)} x at t ${F.factorAt.t.toFixed(4)}`);

  console.log();
  console.log('the gates:');
  console.log(`${F.floorRatio >= SEAM_FLOOR ? 'ok  ' : 'FAIL'} floor  the seam frame is ${F.floorRatio.toFixed(2)} x the pole's own last step (floor ${SEAM_FLOOR})`);
  console.log(`${F.surge <= SURGE_CEIL ? 'ok  ' : 'FAIL'} surge  the worst step after the seam is ${F.surge.toFixed(2)} x the one before (ceiling ${SURGE_CEIL})`);
  console.log(`${F.factor <= FRAME_CEIL ? 'ok  ' : 'FAIL'} factor the worst step is ${F.factor.toFixed(2)} x its local mean (ceiling ${FRAME_CEIL})`);

  console.log();
  console.log('the mutant:');
  const m = walk('hold');
  let mutRed = false;
  if (m.seam < 0) {
    console.log('FAIL a held pelvis has no seam to read');
  } else {
    const M = facts(m);
    // relative to the normal run, so a mutant that changes nothing (the base
    // sim knows no 'hold') can never be counted as caught just because the
    // normal seam already fails the floor
    mutRed = M.seamStep < 0.25 * F.seamStep;
    console.log(
      `${mutRed ? 'ok  ' : 'FAIL'} a pelvis held on the pole's last frame: seam step ${f1(M.seamStep)} m, ${(M.seamStep / Math.max(1e-9, F.seamStep)).toFixed(2)} x the normal seam step`,
    );
  }

  const failed = bad.length + (mutRed ? 0 : 1);
  if (failed) {
    console.log();
    console.log(`=== RELEASESMOOTH FAIL: ${bad.length} gate(s), ${mutRed ? 0 : 1} mutant(s) ===`);
    for (const s of bad) console.log(`FAIL ${s}`);
    process.exitCode = 1;
  } else {
    console.log();
    console.log(
      `=== RELEASESMOOTH PASS: the seam frame steps ${f1(F.seamStep)} m (${F.floorRatio.toFixed(2)} x the pole's own last step), no frame after it jumps above ${SURGE_CEIL} x the one before (worst ${F.surge.toFixed(2)}), no frame is above ${FRAME_CEIL} x its local mean, and a pelvis held at the seam goes red ===`,
    );
  }
}
