// W.307: THE DRAWN NEAR LANDING ARM, READ OFF THE RENDERER CHAIN.
//
// The pose-table gates (landelbow, catchshape) read readLand(), which builds the
// drawn 60 Hz chain with no carried arm state. The player sees the chain the
// Renderer builds (rend.prevJoints, with the W.171 hand rate cap in src/rig.ts).
// This gate reads that chain, frame by frame, on 4.60, 4.90, 5.50 and 6.00:
//
//   - near elbow at or below its shoulder on every drawn land frame through
//     land 0.20-0.40 (the W.306 pose rule, now on the screen);
//   - no drawn frame step over 5 deg on the near shoulder->elbow, elbow->hand
//     and shoulder->hand bearings, land 0.15-0.40.
//
//   tsx tools/drawnlandarm.ts [--table]
import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const D = 180 / Math.PI;
const wrap = (x: number): number => {
  while (x > 180) x -= 360;
  while (x <= -180) x += 360;
  return x;
};
const ang = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.atan2(b.y - a.y, b.x - a.x) * D;

const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

type Row = {
  frame: number;
  t: number;
  elbowAbove: number; // m, elbowN.y - shoulderN.y
  dto?: number; // shoulder->elbow bearing step, deg
  dph?: number; // elbow->hand bearing step, deg
  dhd?: number; // shoulder->hand bearing step, deg
};

const showTable = process.argv.includes('--table');
const problems: string[] = [];
console.log('=== DRAWNLANDARM W.307: the renderer chain (rend.prevJoints), near arm ===');
console.log('  bar   land   elbowN-shoulderN (cm)   max |step| 0.15-0.40 deg: shoulder/elbow/hand');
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
  let prev: (Row & { th: number; ph: number; hd: number }) | null = null;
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
    const cam: Cam = { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 };
    rend.draw(f, cam, extras);
    const j = (rend as any).prevJoints;
    if (f.stage === 'land') {
      const th = ang(j.shoulderN, j.elbowN);
      const ph = ang(j.elbowN, j.handN);
      const hd = ang(j.shoulderN, j.handN);
      const row: Row = { frame, t: f.phaseTime, elbowAbove: j.elbowN.y - j.shoulderN.y };
      if (prev && prev.t < row.t) {
        row.dto = wrap(th - prev.th);
        row.dph = wrap(ph - prev.ph);
        row.dhd = wrap(hd - prev.hd);
      }
      rows.push(row);
      prev = { ...row, th, ph, hd };
      if (f.phaseTime > 0.51) break;
    }
    frame++;
  }
  const pick = (t: number): Row => rows.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  const times = [0.1833, 0.2, 0.2167, 0.2333, 0.25, 0.3, 0.35, 0.4];
  console.log(`  ${bar.toFixed(2)}  ` + times.map((t) => `${t.toFixed(3)}:${(pick(t).elbowAbove * 100).toFixed(1)}`).join('  '));
  if (showTable) {
    for (const r of rows) {
      if (r.t < 0.14 - 1e-6 || r.t > 0.41 + 1e-6) continue;
      console.log(
        `    f${r.frame} t ${r.t.toFixed(4)} elbow-shoulder ${(r.elbowAbove * 100).toFixed(2)} cm  step: ` +
          `sh ${(r.dto ?? 0).toFixed(2)}  el ${(r.dph ?? 0).toFixed(2)}  hand ${(r.dhd ?? 0).toFixed(2)} deg`,
      );
    }
  }
  const win = rows.filter((r) => r.t >= 0.20 - 1e-6 && r.t <= 0.40 + 1e-6);
  for (const r of win) {
    if (r.elbowAbove > 0)
      problems.push(`bar ${bar.toFixed(2)} land ${r.t.toFixed(3)}: near elbow ${(r.elbowAbove * 100).toFixed(1)} cm above its shoulder (want at/below 0.20-0.40)`);
  }
  const steps = rows.filter((r) => r.t > 0.15 + 1e-6 && r.t <= 0.40 + 1e-6);
  const mx = (key: 'dto' | 'dph' | 'dhd'): { v: number; r: Row } =>
    steps.reduce((a, b) => (Math.abs(b[key] ?? 0) > Math.abs(a.v) ? { v: b[key] ?? 0, r: b } : a), { v: 0, r: steps[0] });
  const ms = mx('dto'), me = mx('dph'), mh = mx('dhd');
  console.log(`        worst step: shoulder ${ms.v.toFixed(2)} (t ${ms.r.t.toFixed(3)})  elbow ${me.v.toFixed(2)} (t ${me.r.t.toFixed(3)})  hand ${mh.v.toFixed(2)} (t ${mh.r.t.toFixed(3)}) deg; worst elbow above ${(Math.max(...win.map((r) => r.elbowAbove)) * 100).toFixed(1)} cm`);
  for (const [name, m] of [['shoulder', ms], ['elbow', me], ['hand', mh]] as const) {
    if (Math.abs(m.v) > 5)
      problems.push(`bar ${bar.toFixed(2)} land ${m.r.t.toFixed(3)}: near ${name} bearing step ${m.v.toFixed(2)} deg (want <= 5)`);
  }
}
if (problems.length) {
  console.log(`\n=== DRAWNLANDARM FAIL (${problems.length}) ===`);
  for (const p of problems) console.log(` - ${p}`);
  process.exitCode = 1;
} else {
  console.log('\n=== DRAWNLANDARM PASS: the drawn near landing arm holds on the renderer chain ===');
}
