// W.309: THE DRAWN AIR FEET ON THE RENDERER CHAIN (fault #4).
//
// airfootcheck walks the sim's tickDraw chain on the default bar. The player
// sees the chain the Renderer builds (rend.prevJoints, with the carried
// W.171 hand state and the W.274/W.284 drawn-air guards in src/rig.ts). This
// gate reads THAT chain, frame by frame, on 4.60, 4.90, 5.50 and 6.00 and
// applies airfootcheck's own limits (unchanged):
//
//   apart  the drawn ankle separation is above 0.30 m on any air frame;
//   above  the far ankle is drawn more than 0.12 m above the near one in the
//          fall (air <= 1.9 s);
//   step   a drawn ankle moves more than 0.40 m in one 60 Hz drawn frame of
//          the air (the release row from the pole included);
//   snap   the ankle separation closes by more than 0.10 m in one drawn row
//          (W.310: a scissor that snaps shut between two rows; base 4.60 reads
//          0.096 m a row at air 1.529).
//
// It also prints the closing rate of the separation (metres per row) so a
// scissor that snaps shut between two rows is visible.
//
//   tsx tools/drawnairfeet.ts [--table]
import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim, type Vec } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const SEP_MAX = 0.3;
const STEP_MAX = 0.4;
const FAR_MAX = 0.12;
const SNAP_MAX = 0.1;
const FALL_END = 1.9;

const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

type Row = { frame: number; t: number; sep: number; above: number; step: number; close: number; who: string };

const showTable = process.argv.includes('--table');
const problems: string[] = [];
console.log('=== DRAWN AIR FEET: the renderer chain (rend.prevJoints), 60 Hz, 4 bars ===');
console.log('  bar   sep max (m) at t     step max (m) at t   far above max (m) at t   close max (m/row) at t   air rows');
for (const bar of BARS) {
  C.BAR_H = bar;
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W;
  rend.H = H;
  rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swung = false, turned = false, k = 0, frame = 0;
  const rows: Row[] = [];
  let prev: (Row & { an: Vec; af: Vec }) | null = null;
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    k++;
    if (sim.stage === 'done') break;
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    const pg = { x: f.root.x, y: f.root.y + 0.25 };
    rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
    const j = (rend as any).prevJoints;
    if (f.stage === 'air') {
      const an: Vec = j.ankleN, af: Vec = j.ankleF;
      const sep = Math.hypot(an.x - af.x, an.y - af.y);
      const row: Row = { frame, t: f.phaseTime, sep, above: af.y - an.y, step: 0, close: 0, who: '' };
      if (prev && prev.t < row.t) {
        const dn = Math.hypot(an.x - prev.an.x, an.y - prev.an.y);
        const df = Math.hypot(af.x - prev.af.x, af.y - prev.af.y);
        row.step = Math.max(dn, df);
        row.who = dn >= df ? 'ankleN' : 'ankleF';
        row.close = prev.sep - sep;
      }
      rows.push(row);
      prev = { ...row, an, af };
    } else {
      prev = null;
    }
    if (f.stage === 'land') break;
    frame++;
  }
  const pick = (key: 'sep' | 'above' | 'step' | 'close'): Row =>
    rows.reduce((a, b) => (b[key] > a[key] ? b : a), rows[0]);
  const mSep = pick('sep'), mAbove = pick('above'), mStep = pick('step'), mClose = pick('close');
  console.log(
    `  ${bar.toFixed(2)}  ${mSep.sep.toFixed(3)} @${mSep.t.toFixed(3)}      ${mStep.step.toFixed(3)} @${mStep.t.toFixed(3)} (${mStep.who})   ${mAbove.above.toFixed(3)} @${mAbove.t.toFixed(3)}      ${mClose.close.toFixed(3)} @${mClose.t.toFixed(3)}      ${rows.length}`,
  );
  if (showTable) {
    for (const r of rows) {
      if (r.sep < 0.30 && r.above < 0.05 && r.step < 0.25 && r.close < 0.10) continue;
      console.log(`    f${r.frame} air ${r.t.toFixed(3)} sep ${r.sep.toFixed(3)} far-above ${r.above.toFixed(3)} step ${r.step.toFixed(3)} ${r.who} close ${r.close.toFixed(3)}`);
    }
  }
  const fall = rows.filter((r) => r.t <= FALL_END);
  for (const r of rows) {
    if (r.sep > SEP_MAX + 1e-9) problems.push(`bar ${bar.toFixed(2)} air ${r.t.toFixed(3)}: drawn ankles ${r.sep.toFixed(3)} m apart (limit ${SEP_MAX})`);
  }
  for (const r of fall) {
    if (r.above > FAR_MAX + 1e-9) problems.push(`bar ${bar.toFixed(2)} air ${r.t.toFixed(3)}: far ankle ${r.above.toFixed(3)} m above the near (limit ${FAR_MAX})`);
  }
  for (const r of rows) {
    if (r.step > STEP_MAX + 1e-9) problems.push(`bar ${bar.toFixed(2)} air ${r.t.toFixed(3)}: a drawn ankle steps ${r.step.toFixed(3)} m in one row (limit ${STEP_MAX})`);
  }
  for (const r of rows) {
    if (r.close > SNAP_MAX + 1e-9) problems.push(`bar ${bar.toFixed(2)} air ${r.t.toFixed(3)}: the ankles close ${r.close.toFixed(3)} m in one row (limit ${SNAP_MAX})`);
  }
}
const byKind = (s: string): number => problems.filter((p) => p.includes(s)).length;
console.log(`\n apart ${byKind('m apart')}  above ${byKind('m above the near')}  step ${byKind('step ')}  snap ${byKind('close ')}`);
if (problems.length) {
  console.log(`\n=== DRAWN AIR FEET FAIL (${problems.length} problem(s)) ===`);
  const shown: Record<string, number> = {};
  for (const p of problems) {
    const k = p.includes('m apart') ? 'apart' : p.includes('above the near') ? 'above' : p.includes('steps ') ? 'step' : 'snap';
    shown[k] = (shown[k] ?? 0) + 1;
    if (shown[k] <= 6) console.log(` - ${p}`);
  }
  for (const [k, n] of Object.entries(shown)) if (n > 6) console.log(`   ... ${k}: ${n} frames`);
  process.exitCode = 1;
} else {
  console.log('=== DRAWN AIR FEET PASS: the drawn ankles stay together and level through the air on the renderer chain ===');
}
