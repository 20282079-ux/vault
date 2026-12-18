// W.274: ONE DRAWN POSE CHAIN - the cadence check.
//
// The pose is a function of the 60 Hz tick (tick = floor(time * 60)), not of the
// display cadence. This tool draws the same vault at 60, 120, 144 and 240 Hz
// through the renderer's own chain (the sim at its fixed 1/240 s step, the
// persistent elbow state, the stage seam pose) and compares every row with the
// 60 Hz row of its tick: all 18 joints must agree to 1e-9 m, with the same
// stage and the same set of ticks drawn.
//
//   npx tsx tools/chaincheck.ts
// Exits non-zero on failure.
import { C, VaultSim, type Frame, type Vec } from '../src/sim';
import { buildRig, resetDrawLimit } from '../src/rig';

const KEYS = ['pelvis', 'chest', 'neck', 'head', 'shoulderN', 'elbowN', 'handN', 'shoulderF', 'elbowF', 'handF', 'hipN', 'kneeN', 'ankleN', 'toeN', 'hipF', 'kneeF', 'ankleF', 'toeF'] as const;
const TOL = 1e-9;
const dirOf = (to: Vec, from: Vec): Vec => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};
type Row = { tick: number; stage: string; t: number; j: Record<string, [number, number]> };

/** Draw the whole vault with the sim on its fixed 1/240 s step and a draw every 1/fps. */
function drawChain(fps: number, fresh = false): Row[] {
  const sim = new VaultSim();
  sim.reset();
  resetDrawLimit();
  sim.tickDraw = true;
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let lastIdx = -1;
  let prev: { n: Vec; f: Vec; dn?: Vec; df?: Vec; seam?: { stage: string; pose: Record<string, Vec>; root?: Vec; up?: Vec; fwd?: Vec; curl?: number } } | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: Vec; up: Vec; fwd: Vec; curl: number } | undefined;
  let prevJoints: Record<string, Vec> | undefined;
  let seamRef: { stage: string; pose: Record<string, Vec>; root?: Vec; up?: Vec; fwd?: Vec; curl?: number } | undefined;
  const landKnee = { t: -1, prevN: null as number | null, prevF: null as number | null, kneeN: 0, kneeF: 0 };
  const out: Row[] = [];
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
    sim.step(1 / 240);
    if (sim.stage === 'done') break;
    const idx = Math.floor(sim.time * fps + 1e-6);
    if (idx === lastIdx) continue;
    lastIdx = idx;
    if (sim.time * 60 < 1 - 1e-6) continue;
    // a mutant: a fresh chain every draw (no persistent elbow state)
    if (fresh) resetDrawLimit();
    const f: Frame = sim.frame();
    if (f.stage === 'run' && prevStage !== 'run') {
      prev = undefined;
      prevStage = 'run';
      prevFrame = undefined;
      prevJoints = undefined;
      seamRef = undefined;
    }
    if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
    prevStage = f.stage;
    const rig = buildRig(
      f,
      prev
        ? { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df, seam: seamRef, landKnee }
        : seamRef
          ? { n: f.root, f: f.root, dn: undefined, df: undefined, seam: seamRef, landKnee }
          : undefined,
      true,
    );
    prevJoints = rig.j as unknown as Record<string, Vec>;
    prev = { n: rig.j.elbowN, f: rig.j.elbowF, dn: dirOf(rig.j.elbowN, rig.j.shoulderN), df: dirOf(rig.j.elbowF, rig.j.shoulderF) };
    out.push({
      tick: Math.floor(f.time * 60 + 1e-6),
      stage: f.stage,
      t: f.time,
      j: Object.fromEntries(KEYS.map((k) => [k, [(rig.j as unknown as Record<string, Vec>)[k].x, (rig.j as unknown as Record<string, Vec>)[k].y]])),
    });
  }
  return out;
}

type Cmp = { ref: Row[]; rows: Row[]; max: number; worst: string; stageBad: number; missing: number; extra: number };
function compare(ref: Row[], rows: Row[], nudge = 0): Cmp {
  const by = new Map(ref.map((r) => [r.tick, r]));
  const seen = new Set<number>();
  let max = 0;
  let worst = '';
  let stageBad = 0;
  for (const r of rows) {
    seen.add(r.tick);
    const o = by.get(r.tick);
    if (!o) continue;
    if (o.stage !== r.stage) stageBad++;
    for (const k of KEYS) {
      const d = Math.hypot(o.j[k][0] - r.j[k][0], o.j[k][1] - r.j[k][1]) + (nudge && r.tick === 300 && k === 'pelvis' ? nudge : 0);
      if (d > max) {
        max = d;
        worst = `${k} at tick ${r.tick} (${r.stage})`;
      }
    }
  }
  const missing = ref.filter((r) => !seen.has(r.tick)).length;
  const extra = rows.filter((r) => !by.has(r.tick)).length;
  return { ref, rows, max, worst, stageBad, missing, extra };
}
const ok = (c: Cmp): boolean => c.max <= TOL && c.stageBad === 0 && c.missing === 0 && c.extra === 0;

type Fact = { key: string; c: Cmp; fps: number };
const ref60 = drawChain(60);

let problems = 0;
const facts: Fact[] = [];
for (const fps of [120, 144, 240]) facts.push({ key: `drawn at ${fps} Hz`, c: compare(ref60, drawChain(fps)), fps });
console.log('=== W.274 CHAINCHECK: ONE POSE CHAIN (60 Hz reference) ===');
for (const f of facts) {
  const passed = ok(f.c);
  if (!passed) problems++;
  console.log(
    `  ${passed ? 'ok  ' : 'FAIL'} ${f.key.padEnd(20)} ${f.c.rows.length} rows / ${new Set(f.c.rows.map((r) => r.tick)).size} ticks: max joint diff ${f.c.max.toExponential(2)} m${f.c.worst ? ` (${f.c.worst})` : ''}, stage mismatches ${f.c.stageBad}, missing ticks ${f.c.missing}, extra ticks ${f.c.extra} (want <= ${TOL.toExponential(0)})`,
  );
}
console.log(`  info: 60 Hz reference ${ref60.length} rows, ${new Set(ref60.map((r) => r.tick)).size} ticks, ticks ${ref60[0].tick}..${ref60[ref60.length - 1].tick}`);

// zeroing mutants: each must fail the comparison it is aimed at
let mutBad = 0;
const mut = (label: string, broke: boolean): void => {
  if (!broke) mutBad++;
  console.log(`  ${broke ? 'ok  ' : 'FAIL'} mutant ${label}`);
};
console.log('\n=== ZEROING MUTANTS ===');
mut('a chain without the persistent elbow state at 120 Hz', !ok(compare(ref60, drawChain(120, true))));
mut('one joint off by 1 mm at one tick', !ok(compare(ref60, drawChain(120), 0.001)));
mut('a tick dropped from the 120 Hz chain', !ok(compare(ref60, drawChain(120).filter((r) => r.tick !== 300))));

console.log(`\n=== CHAINCHECK ${problems === 0 && mutBad === 0 ? 'PASS' : `FAIL: ${problems} fact(s), ${mutBad} mutant(s)`} ===`);
process.exit(problems === 0 && mutBad === 0 ? 0 : 1);
