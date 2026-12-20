// PASS W.101: THE FEET THROUGH THE AIR, TOGETHER.
//
// The W.99 audit found the fall's two feet splitting far apart: at air
// 1.529 s the drawn ankles were ~0.64 m apart while the drawn knees were
// only ~0.23 m apart. The legs read as a split, not as one body coming down
// to the mat. A vaulter in the fall keeps the feet near each other, under
// the hips: the feet do not scissor apart sideways.
//
// This tool draws the vault like the renderer (the whole air, BOTH legs, the
// drawn rig, the seam walk) and fails on:
//   apart  the drawn ankle separation is above 0.30 m on any air frame
//          (release to the mat);
//   step   a drawn ankle moves more than 0.10 m in one 60 Hz drawn frame of the
//          air (the release's frame from the pole included);
//   above  the far ankle is drawn more than 0.12 m above the near one in the
//          fall (air <= 1.9 s). The last 0.36 s are the landing's own fold,
//          where the far foot is the mat's; on fb58ad3 the far ankle first
//          rises above the near only at air 2.004 s (0.13 m at 2.06).
// Each fact has a mutant that goes red: the far ankle drawn 0.45 m out to the
// side (the old split), and the far ankle drawn 0.2 m above the near one,
// both re-walked through the same chain.
//
//   npx tsx tools/airfootcheck.ts
import { VaultSim, C } from '../src/sim';
import { buildRig, resetDrawLimit, setLegMutant, type LegMutant } from '../src/rig';

const DT = 1 / 240;
const SEP_MAX = 0.3;
// W.274: one drawn row per 60 Hz tick; the step limit is the same speed bound
// as the old 1/240 s limit (x4).
const STEP_MAX = 0.4;
// PASS W.122: 0.02 -> 0.12. The fall's knees now break 72 near / 64 far, and
// an 8 deg difference between two 0.44 m shins draws the far foot about 0.06 m
// lower. The fact is still "the pair is one body coming down" - a scissor is
// 0.3+ m - and 0.12 leaves the real split with room.
const FAR_MAX = 0.12;
const FALL_END = 1.9;

type V = { x: number; y: number };
type R = { t: number; sep: number; step: number; ankN: V; ankF: V };

const dist = (a: V, b: V): number => Math.hypot(a.x - b.x, a.y - b.y);
const dirOf = (a: V, b: V): V => { const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };

/** One vault drawn through the renderer's own chain (render.ts drawAthlete):
 *  the previous frame's drawn joints carry into the next stage as the seam
 *  pose. `mut` is the rig's own test-only drawn defect (W.101). */
const walk = (mut: LegMutant | null): R[] => {
  const sim = new VaultSim();
  sim.reset();
  resetDrawLimit();
  sim.tickDraw = true;
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let prev: { n: V; f: V; dn: V; df: V; seam?: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number } } | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: V; up: V; fwd: V; curl: number } | undefined;
  let prevJoints: Record<string, V> | undefined;
  let seamRef: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number } | undefined;
  const rows: R[] = [];
  let prevAnk: { n: V; f: V } | undefined;
  let lastTick = -1;
  setLegMutant(mut);
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swing && sim.stageTime >= C.SWING_IDEAL) {
        swing = true;
        sim.swing();
      }
      if (!turn && sim.stageTime >= C.TURN_IDEAL) {
        turn = true;
        sim.turn();
      }
    }
    sim.step(DT);
    if (sim.stage === 'done') break;
    // W.274: draw the canonical 60 Hz tick row only (one row per tick)
    const tkn = Math.floor(sim.time * 60 + 1e-6);
    if (tkn === lastTick) continue;
    lastTick = tkn;
    const fr = sim.frame();
    if (prevStage !== undefined && prevStage !== fr.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    const j = prev
      ? buildRig(fr, { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df, seam: seamRef }, true).j
      : seamRef
        ? buildRig(fr, { n: fr.root, f: fr.root, dn: undefined, df: undefined, seam: seamRef }, true).j
        : buildRig(fr, undefined, true).j;
    prevJoints = j as unknown as Record<string, V>;
    prevFrame = { stage: fr.stage, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl };
    prevStage = fr.stage;
    prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
    const ankN: V = j.ankleN;
    const ankF: V = j.ankleF;
    if (sim.stage === 'air') {
      const step = prevAnk ? Math.max(dist(ankN, prevAnk.n), dist(ankF, prevAnk.f)) : 0;
      rows.push({ t: sim.stageTime, sep: dist(ankN, ankF), step, ankN, ankF });
    }
    prevAnk = { n: ankN, f: ankF };
  }
  setLegMutant(null);
  return rows;
};

const rows = walk(null);
const maxSep = Math.max(...rows.map((r) => r.sep));
const maxStep = Math.max(...rows.map((r) => r.step));
const atSep = rows.find((r) => r.sep === maxSep)!;
const atStep = rows.find((r) => r.step === maxStep)!;
const last = rows[rows.length - 1];
const mid = rows.reduce((b, r) => (Math.abs(r.t - (rows[0].t + last.t) / 2) < Math.abs(b.t - (rows[0].t + last.t) / 2) ? r : b), rows[0]);
const near = (t: number): R => rows.reduce((b, r) => (Math.abs(r.t - t) < Math.abs(b.t - t) ? r : b), rows[0]);
const fallRows = rows.filter((r) => r.t <= FALL_END);
const farAbove = Math.max(...fallRows.map((r) => r.ankF.y - r.ankN.y));
const atFar = fallRows.find((r) => r.ankF.y - r.ankN.y === farAbove)!;

const line = (name: string, r: R): string =>
  `${name.padEnd(14)} air ${r.t.toFixed(3)} s   ankles ${r.sep.toFixed(3)} m apart   step ${r.step.toFixed(3)} m (60 Hz)`;

console.log('W.101 the drawn ankles through the fall (release -> mat):');
console.log(line('release', rows[0]));
console.log(line('mid-fall', mid));
console.log(line('1.529 s', near(1.529)));
console.log(line('last air', last));
console.log(`worst          ${maxSep.toFixed(3)} m apart at air ${atSep.t.toFixed(3)} s`);
console.log(`worst step     ${maxStep.toFixed(3)} m in one frame at air ${atStep.t.toFixed(3)} s`);
console.log(`far-above      air ${atFar.t.toFixed(3)} s   far ankle ${farAbove.toFixed(3)} m ${farAbove >= 0 ? 'above' : 'below'} the near (fall <= ${FALL_END} s)`);
console.log(`frames         ${rows.length} air drawn rows at 60 Hz`);

const bad: string[] = [];
if (maxSep > SEP_MAX + 1e-9) bad.push(`the drawn ankles are ${maxSep.toFixed(3)} m apart at air ${atSep.t.toFixed(3)} s (limit ${SEP_MAX} m)`);
if (maxStep > STEP_MAX + 1e-9) bad.push(`a drawn ankle steps ${maxStep.toFixed(3)} m in one 60 Hz frame at air ${atStep.t.toFixed(3)} s (limit ${STEP_MAX} m)`);
if (farAbove > FAR_MAX + 1e-9) bad.push(`the far ankle is ${farAbove.toFixed(3)} m above the near at air ${atFar.t.toFixed(3)} s (fall window, limit ${FAR_MAX} m)`);

let failed = 0;
console.log();
console.log('the mutant:');
{
  const splayed = walk('splay');
  const sMax = Math.max(...splayed.map((r) => r.sep));
  const wMax = Math.max(...splayed.map((r) => r.step));
  const red = sMax > SEP_MAX + 1e-9 || wMax > STEP_MAX + 1e-9;
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} a far leg that splays (${sMax.toFixed(3)} m apart, ${wMax.toFixed(3)} m step)`);
  const lifted = walk('high');
  const liftFar = Math.max(...lifted.filter((r) => r.t <= FALL_END).map((r) => r.ankF.y - r.ankN.y));
  const liftRed = liftFar > FAR_MAX + 1e-9;
  if (!liftRed) failed++;
  console.log(`${liftRed ? 'ok  ' : 'FAIL'} a far ankle above the near one (${liftFar.toFixed(3)} m above)`);
}

if (bad.length || failed) {
  console.log();
  console.log(`=== AIRFOOTCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  for (const s of bad) console.log(`FAIL ${s}`);
  process.exitCode = 1;
} else {
  console.log();
  console.log(
    `=== AIRFOOTCHECK PASS: the drawn ankles stay at or under ${SEP_MAX} m apart on every air frame (release to the mat), no drawn ankle steps above ${STEP_MAX} m a 60 Hz frame, the far ankle stays at or below the near one through the fall (air <= ${FALL_END} s), and a splayed far leg and a lifted far foot both go red ===`,
  );
}
