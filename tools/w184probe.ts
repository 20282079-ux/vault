// W.184 probe: the hand-over's seat, frame by frame, and the run's knee step.
//
//   npx tsx tools/w184probe.ts
//
// Part 1: every drawn frame of t 4.48-4.66: the drawn hands, their distance
//         along the drawn shaft (the "seat"), and its step. This is what
//         gripcheck's 0.0168 m per 1/60 s is made of.
// Part 2: the run's near knee around its 0.18 m step (#1122): the drawn knee,
//         the thigh/knee angles and the step.
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
import { polePath } from '../src/pole';
import { C } from '../src/sim';
type Vec = { x: number; y: number };
const GRIP_GAP = C.GRIP_GAP;

const DT = 1 / 240;
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;

type R = { t: number; stage: string; pt: number; n: Vec; f: Vec; along: number; offN: number; offF: number; world: number; tip: Vec; ph: Vec; bend: number };
const rows: R[] = [];
const knees: { t: number; stage: string; n: Vec; f: Vec; thN: number; knN: number; thF: number; knF: number }[] = [];
while (sim.time < 14) {
  sim.step(DT);
  const fr = sim.frame();
  if (fr.stage === 'land') break;
  const j = buildRig(fr).j;
  const path = polePath(fr.tip, fr.poleHand, Math.max(0, fr.bend), 256);
  const near = (p: Vec): { u: number; d: number } => {
    let bu = 0;
    let bd = Infinity;
    const n = path.pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = path.pts[i];
      const b = path.pts[i + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const w = (p.x - a.x) * vx + (p.y - a.y) * vy;
      const tt = Math.max(0, Math.min(1, w / (vx * vx + vy * vy || 1)));
      const q = { x: a.x + vx * tt, y: a.y + vy * tt };
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < bd) {
        bd = d;
        bu = (i + tt) / n;
      }
    }
    return { u: bu, d: bd };
  };
  const a = near(j.handN);
  const b = near(j.handF);
  const along = Math.abs(a.u - b.u) * path.len;
  rows.push({ t: fr.time, stage: fr.stage, pt: fr.phaseTime, n: j.handN, f: j.handF, along, offN: a.d, offF: b.d, world: Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y), tip: fr.tip, ph: fr.poleHand, bend: fr.bend });
  knees.push({ t: fr.time, stage: fr.stage, n: j.kneeN, f: j.kneeF, thN: fr.thighNear, knN: fr.kneeNear, thF: fr.thighFar, knF: fr.kneeFar });
}

console.log(`GRIP_GAP ${GRIP_GAP.toFixed(3)}; the hand-over, one row a 1/240 s frame:`);
console.log('  t      stage pt     handN x,y          handF x,y          along   step    world   offN   offF');
let prev: R | null = null;
for (const r of rows) {
  if (r.t < 4.475 || r.t > 4.665) continue;
  const d = prev ? r.along - prev.along : 0;
  const dd = prev ? Math.hypot(r.tip.x - prev.tip.x, r.tip.y - prev.tip.y) : 0;
  const dp = prev ? Math.hypot(r.ph.x - prev.ph.x, r.ph.y - prev.ph.y) : 0;
  console.log(`  ${r.t.toFixed(4)} ${r.stage.padEnd(4)} ${r.pt.toFixed(2)}  ${r.n.x.toFixed(3)},${r.n.y.toFixed(3)}  ${r.f.x.toFixed(3)},${r.f.y.toFixed(3)}  ${r.along.toFixed(4)}  ${d >= 0 ? '+' : ''}${d.toFixed(4)}  ${r.world.toFixed(4)}  ${r.offN.toFixed(4)} ${r.offF.toFixed(4)}`);
  if (d > 0.004) console.log(`    hand-over: tip moved ${dd.toFixed(4)} m, poleHand ${dp.toFixed(4)} m, bend ${r.bend.toFixed(4)} -> ${prev ? prev.bend.toFixed(4) : ""}`);
  prev = r;
}

// the worst 1/60 s seat step in the whole carry (the run)
let worst = { d: 0, t: 0 };
for (let i = 0; i + 4 < rows.length; i++) {
  const d = Math.abs(rows[i + 4].along - rows[i].along);
  if (d > worst.d) worst = { d, t: rows[i + 4].t };
}
console.log(`\n  worst 1/60 s seat step in the carry: ${worst.d.toFixed(4)} m at t ${worst.t.toFixed(4)}`);

// the run's knee steps, drawn 1/60 s apart (every 4th 1/240 frame)
let kw = { d: 0, i: 0 };
for (let i = 4; i < knees.length; i++) {
  if (knees[i].stage !== 'run' || knees[i - 4].stage !== 'run') continue;
  for (const k of ['n', 'f'] as const) {
    const d = Math.hypot(knees[i][k].x - knees[i - 4][k].x, knees[i][k].y - knees[i - 4][k].y);
    if (d > kw.d) kw = { d, i };
  }
}
console.log(`\n  the run's worst knee step a 1/60 s: ${kw.d.toFixed(4)} m at t ${knees[kw.i].t.toFixed(4)}`);
console.log('  t      thN    knN    kneeN x,y          thF    knF    kneeF x,y          stepN   stepF');
for (let i = Math.max(4, kw.i - 12); i <= Math.min(knees.length - 1, kw.i + 12); i++) {
  const r = knees[i];
  const p = knees[i - 1];
  const sN = p && p.stage === r.stage ? Math.hypot(r.n.x - p.n.x, r.n.y - p.n.y) * 4 : NaN;
  const sF = p && p.stage === r.stage ? Math.hypot(r.f.x - p.f.x, r.f.y - p.f.y) * 4 : NaN;
  console.log(`  ${r.t.toFixed(4)} ${(r.thN * 57.2958).toFixed(1).padStart(6)} ${(r.knN * 57.2958).toFixed(1).padStart(6)} ${r.n.x.toFixed(3)},${r.n.y.toFixed(3)}  ${(r.thF * 57.2958).toFixed(1).padStart(6)} ${(r.knF * 57.2958).toFixed(1).padStart(6)} ${r.f.x.toFixed(3)},${r.f.y.toFixed(3)}  ${sN.toFixed(4)}  ${sF.toFixed(4)}`);
}
console.log(`\n  C: ${JSON.stringify({ gripGap: C.GRIP_GAP })}`);
