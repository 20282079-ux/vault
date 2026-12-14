// W.174: SEARCH THE UPPERCUT'S OWN CURVES for a continuous plant's pass.
//
// runarmcheck's near elbow breaks 0.03 m on 12 frames (max 0.041) and
// gripcheck's drawn pair moves 0.0053 m per 1/60 s. w174step.ts shows both are
// the same geometry: the near hand passes from beside to above the shoulder in
// 0.06 s, so the shoulder-hand chord turns ~70 deg, and the far hand sits at
// its arm's reach (the seat clamps it at 0.608). This tool runs the real sim
// over the three curves that shape that pass (the bow, the rise's mix, the
// back's mix) and prints the four numbers the two gates read.
//
//   npx tsx tools/w174search.ts
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
type V = { x: number; y: number };
const dirOf = (e: V, s: V): V => {
  const d = { x: e.x - s.x, y: e.y - s.y };
  const l = Math.hypot(d.x, d.y) || 1;
  return { x: d.x / l, y: d.y / l };
};

type Res = {
  a: number;
  r: number;
  b: number;
  ls: number;
  ln: number;
  am: number;
  stepMax: number;
  over: number;
  pairMax: number; // per 1/60 s
  farMax: number;
  stub: number;
  nearMin: number;
  nearMax: number;
};

const run = (a: number, r: number, b: number, ls = 0.34, ln = 0.62, am = 0.45): Res => {
  (C as Record<string, number>).RUN_CARRY_BOW = a;
  (C as Record<string, number>).RUN_CARRY_RISE_MIX = r;
  (C as Record<string, number>).RUN_CARRY_BACK_MIX = b;
  (C as Record<string, number>).RUN_CARRY_LIFT_START = ls;
  (C as Record<string, number>).RUN_CARRY_LIFT_SPAN = ln;
  (C as Record<string, number>).RUN_AIM_START = am;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let prev:
    | { n: V; f: V; dn: V; df: V }
    | undefined;
  let prevRel: V | undefined;
  const pairs: number[] = [];
  const steps: number[] = [];
  const fars: number[] = [];
  const near: number[] = [];
  let stub = 99;
  while (sim.stage === 'run' && sim.time < 12) {
    sim.step(DT);
    if (sim.stage !== 'run') break;
    const f = sim.frame();
    const rig = buildRig(f, prev);
    const j = rig.j;
    const rel = { x: j.elbowN.x - j.shoulderN.x, y: j.elbowN.y - j.shoulderN.y };
    if (prevRel) steps.push(Math.hypot(rel.x - prevRel.x, rel.y - prevRel.y));
    prevRel = rel;
    pairs.push(Math.hypot(j.handF.x - j.handN.x, j.handF.y - j.handN.y));
    fars.push(Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y));
    const u = { x: j.elbowN.x - j.shoulderN.x, y: j.elbowN.y - j.shoulderN.y };
    const v = { x: j.handN.x - j.elbowN.x, y: j.handN.y - j.elbowN.y };
    const interior = 180 - (Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)))) * 180) / Math.PI;
    if (sim.plantT() <= 0.34) near.push(interior);
    const above = f.poleAbove ?? C.POLE_ABOVE;
    if (above > 0.02) {
      const hand = f.poleHand;
      const tip = { x: hand.x + (f.poleHand.x - j.head.x) * 0, y: hand.y };
      void tip;
      const dxs = hand.x - f.tip.x, dys = hand.y - f.tip.y;
      const ns = Math.hypot(dxs, dys) || 1;
      const vx = (dxs / ns) * above, vy = (dys / ns) * above;
      const tt = Math.max(0, Math.min(1, ((j.head.x - hand.x) * vx + (j.head.y - hand.y) * vy) / (vx * vx + vy * vy || 1)));
      const d = Math.hypot(j.head.x - (hand.x + vx * tt), j.head.y - (hand.y + vy * tt));
      if (d < stub) stub = d;
    }
    prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
  }
  let pairMax = 0;
  for (let i = 4; i < pairs.length; i++) pairMax = Math.max(pairMax, Math.abs(pairs[i] - pairs[i - 4]));
  return {
    a,
    r,
    b,
    ls,
    ln,
    am,
    stepMax: Math.max(...steps),
    over: steps.filter((s) => s > 0.03).length,
    pairMax,
    farMax: Math.max(...fars),
    stub,
    nearMin: Math.min(...near),
    nearMax: Math.max(...near),
  };
};

const rows: Res[] = [];
for (const [ls, ln] of [[0.2, 0.8], [0.22, 0.78], [0.24, 0.76]])
  for (const am of [0.4])
    for (const r of [0.1, 0.25, 0.5]) rows.push(run(0.16, r, 0, ls, ln, am));
rows.sort((p, q) => p.stepMax - q.stepMax || p.over - q.over);
console.log('  lift   aim | stepMax  >0.03 | pairMax/60 farMax  stub | near elbow');
for (const r of rows)
  console.log(
    `  ${r.ls.toFixed(2)}-${(r.ls + r.ln).toFixed(2)} ${r.am.toFixed(2)} | ${r.stepMax.toFixed(3)}   ${String(r.over).padStart(3)} |  ${r.pairMax.toFixed(4)}   ${r.farMax.toFixed(3)}  ${r.stub.toFixed(3)} | ${r.nearMin.toFixed(1)}-${r.nearMax.toFixed(1)}`,
  );
