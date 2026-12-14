// W.173: THE CARRY'S SHAPE.
//
// W.172 fixed the far arm by sliding the pair down the shaft, but that slid the
// near carrying hand back into the chest (elbow 47-55 deg, hand at the
// sternum). This tool measures the carry's shape on the DRAWN rig, every 10th
// 60 Hz frame:
//
//   near elbow   the near arm's interior angle
//   hand y       the near hand's height
//   hand front   how far the near hand is IN FRONT of the drawn torso's front
//                edge at the hand's height (negative = inside the chest)
//   shaft clear  the carried shaft's nearest distance to the drawn torso
//                (pelvis->chest capsule, radius LIMB.torso), negative = it
//                crosses the body
//   far elbow    the far arm's interior angle
//   far chord    the far hand's distance from the far shoulder
//
//   npx tsx tools/carryshape.ts            the current constants
//   npx tsx tools/carryshape.ts search     a grid over the real sim
//
// The search runs the REAL sim for each (slide, tilt) so it measures what is
// drawn, not a prediction.
import { VaultSim, C, type Frame, type Vec } from '../src/sim';
import { buildRig, L, LIMB } from '../src/rig';

const DT = 1 / 240;
const DRAW = 4;
// W.173: the steady carry ends where the hand starts its rise to the plant
// (runHand's lift begins at plantT 0.34); the arrival is reported on its own.
const CARRY_END = 0.34;
/** W.173's limits */
const NEAR_ELBOW: [number, number] = [85, 110];
const HAND_FRONT: [number, number] = [0.02, 0.12];
const HAND_Y: [number, number] = [0.75, 1.0];
const FAR_ELBOW: [number, number] = [100, 130];
const FAR_MAX = 0.55;
const PAIR_MIN = 0.3;

const interior = (s: Vec, e: Vec, h: Vec): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)));
  return (Math.acos(c) * 180) / Math.PI;
};
/** distance from segment ab to segment cd */
const segDist = (a: Vec, b: Vec, c: Vec, d: Vec): number => {
  const dot = (p: Vec, q: Vec): number => p.x * q.x + p.y * q.y;
  const sub = (p: Vec, q: Vec): Vec => ({ x: p.x - q.x, y: p.y - q.y });
  const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
  const u = sub(b, a);
  const v = sub(d, c);
  const w = sub(a, c);
  const aa = dot(u, u);
  const bb = dot(u, v);
  const cc = dot(v, v);
  const dd = dot(u, w);
  const ee = dot(v, w);
  const den = aa * cc - bb * bb;
  let sc = 0;
  let tc = 0;
  if (den > 1e-12) {
    sc = clamp01((bb * ee - cc * dd) / den);
  }
  tc = cc > 1e-12 ? clamp01((bb * sc + ee) / cc) : 0;
  sc = aa > 1e-12 ? clamp01((bb * tc - dd) / aa) : 0;
  const p = { x: a.x + u.x * sc, y: a.y + u.y * sc };
  const q = { x: c.x + v.x * tc, y: c.y + v.y * tc };
  return Math.hypot(p.x - q.x, p.y - q.y);
};
/** the drawn torso's front edge x at height y */
const torsoFront = (pelvis: Vec, chest: Vec, y: number): number => {
  const lo = Math.min(pelvis.y, chest.y);
  const hi = Math.max(pelvis.y, chest.y);
  const t = hi - lo > 1e-6 ? Math.max(0, Math.min(1, (y - lo) / (hi - lo))) : 0;
  const k = pelvis.y <= chest.y ? t : 1 - t;
  const x = pelvis.x + (chest.x - pelvis.x) * k;
  const r = LIMB.torso[0] + (LIMB.torso[1] - LIMB.torso[0]) * k;
  return x + r;
};
const f3 = (n: number): string => n.toFixed(3);

type Row = {
  frame: number;
  t: number;
  plantT: number;
  nearElbow: number;
  handY: number;
  front: number;
  shaftClear: number;
  farElbow: number;
  farChord: number;
  pair: number;
  nearChord: number;
  handX: number;
  tiltDeg: number;
};

const measure = (gap: number, slide: number, tilt: number): { rows: Row[]; lo: Row[] } => {
  C.RUN_CARRY_GAP = gap;
  C.RUN_CARRY_SLIDE = slide;
  C.RUN_CARRY_TILT = tilt;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  const rows: Row[] = [];
  let steps = 0;
  let frame = 0;
  while (sim.stage === 'run' && sim.time < 12) {
    sim.step(DT);
    if (sim.stage !== 'run') break;
    if (steps++ % DRAW !== 0) continue;
    const f: Frame = sim.frame();
    const j = buildRig(f).j;
    const shaft = { x: f.tip.x - j.handN.x, y: f.tip.y - j.handN.y };
    rows.push({
      frame,
      t: f.time,
      plantT: sim.plantT(),
      nearElbow: interior(j.shoulderN, j.elbowN, j.handN),
      handY: j.handN.y,
      front: j.handN.x - torsoFront(j.pelvis, j.chest, j.handN.y),
      shaftClear: segDist(j.handN, f.tip, j.pelvis, j.chest) - LIMB.torso[1],
      farElbow: interior(j.shoulderF, j.elbowF, j.handF),
      farChord: Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y),
      pair: Math.hypot(j.handF.x - j.handN.x, j.handF.y - j.handN.y),
      nearChord: Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y),
      handX: j.handN.x - (j.hipN.x + j.hipF.x) / 2,
      tiltDeg: (Math.atan2(shaft.y, shaft.x) * 180) / Math.PI,
    });
    frame++;
  }
  return { rows, lo: rows.filter((r) => r.plantT <= CARRY_END) };
};

const range = (v: number[]): [number, number] => [Math.min(...v), Math.max(...v)];
const ok = (lo: Row[]): boolean => {
  const [el, eh] = range(lo.map((r) => r.nearElbow));
  const [fl, fh] = range(lo.map((r) => r.front));
  const [yl, yh] = range(lo.map((r) => r.handY));
  const [gel, geh] = range(lo.map((r) => r.farElbow));
  return (
    el >= NEAR_ELBOW[0] &&
    eh <= NEAR_ELBOW[1] &&
    fl >= HAND_FRONT[0] &&
    fh <= HAND_FRONT[1] &&
    yl >= HAND_Y[0] &&
    yh <= HAND_Y[1] &&
    Math.min(...lo.map((r) => r.shaftClear)) > 0 &&
    gel >= FAR_ELBOW[0] &&
    geh <= FAR_ELBOW[1] &&
    Math.max(...lo.map((r) => r.farChord)) <= FAR_MAX &&
    Math.min(...lo.map((r) => r.pair)) >= PAIR_MIN
  );
};

const table = (rows: Row[]): void => {
  console.log(' frame    t   plantT | near elbow  near chord  hand x  hand y  hand front  shaft clear | far elbow  far chord  pair');
  for (const r of rows) {
    if (r.frame % 10 !== 0) continue;
    console.log(
      `  ${String(r.frame).padStart(4)} ${r.t.toFixed(2)} ${r.plantT.toFixed(2)}  |   ${r.nearElbow.toFixed(1).padStart(5)}    ${f3(r.nearChord)}     ${f3(r.handX)}  ${f3(r.handY)}    ${(r.front >= 0 ? '+' : '') + f3(r.front)}      ${(r.shaftClear >= 0 ? '+' : '') + f3(r.shaftClear)}  |  ${r.farElbow.toFixed(1).padStart(5)}    ${f3(r.farChord)}  ${f3(r.pair)}`,
    );
  }
  const [el, eh] = range(rows.map((r) => r.nearElbow));
  const [fl, fh] = range(rows.map((r) => r.front));
  const [yl, yh] = range(rows.map((r) => r.handY));
  const [gel, geh] = range(rows.map((r) => r.farElbow));
  console.log(
    `  carry: near elbow ${el.toFixed(1)}-${eh.toFixed(1)}, hand y ${f3(yl)}-${f3(yh)}, hand front ${f3(fl)}..${f3(fh)}, shaft clear min ${f3(Math.min(...rows.map((r) => r.shaftClear)))}, far elbow ${gel.toFixed(1)}-${geh.toFixed(1)}, far chord max ${f3(Math.max(...rows.map((r) => r.farChord)))}, pair min ${f3(Math.min(...rows.map((r) => r.pair)))}`,
  );
};

const args = process.argv.slice(2);
if (args[0] === 'before') {
  // W.172's published carry, reproduced exactly: the grip point at the
  // shoulder's height, the 30 deg shaft, the 0.305/0.165 pair, the 0.5 rad roll
  C.RUN_CARRY_X0 = 0.45;
  C.RUN_CARRY_Y0 = 0.45;
  C.RUN_CARRY_ROLL = 0.5;
  const m = measure(0.305, 0.165, 30);
  console.log('=== W.172 (published): pair 0.305 m, slide 0.165 m, shaft 30 deg, grip 0.45/0.45 ===');
  table(m.lo);
  table(m.rows.filter((r) => r.plantT > CARRY_END));
} else if (args[0] === 'search') {
  console.log(' gap  slide tilt | near elbow | hand y   | front max | shaft min | far elbow | far chord | pair | verdict');
  let n = 0;
  for (const gap of [0.32, 0.34, 0.36, 0.38]) {
  for (let slide = 0.14; slide <= 0.2601; slide += 0.02) {
    for (let tilt = 30; tilt <= 42.0001; tilt += 2) {
      const { lo } = measure(gap, slide, tilt);
      if (!lo.length) continue;
      const [el, eh] = range(lo.map((r) => r.nearElbow));
      const [, fh] = range(lo.map((r) => r.front));
      const [yl, yh] = range(lo.map((r) => r.handY));
      const [gel, geh] = range(lo.map((r) => r.farElbow));
      const pass = ok(lo);
      if (pass) n++;
      console.log(
        ` ${gap.toFixed(3)}  ${slide.toFixed(2)}  ${tilt.toFixed(0)}  | ${el.toFixed(0).padStart(3)}-${eh.toFixed(0).padStart(3)}   | ${f3(yl)}-${f3(yh)} |  ${f3(fh)}    |  ${f3(Math.min(...lo.map((r) => r.shaftClear)))}    | ${gel.toFixed(0).padStart(3)}-${geh.toFixed(0).padStart(3)}   |   ${f3(Math.max(...lo.map((r) => r.farChord)))}   | ${f3(Math.min(...lo.map((r) => r.pair)))} | ${pass ? 'OK' : 'out'}`,
      );
    }
  }
  }
  console.log(`\nfeasible: ${n}`);
} else {
  const gap = args[0] ? Number(args[0]) : C.RUN_CARRY_GAP;
  const slide = args[1] ? Number(args[1]) : C.RUN_CARRY_SLIDE;
  const tilt = args[2] ? Number(args[2]) : C.RUN_CARRY_TILT;
  const m = measure(gap, slide, tilt);
  console.log(`=== the carry: pair ${gap.toFixed(3)} m, slide ${slide.toFixed(3)} m, shaft ${tilt.toFixed(1)} deg ===`);
  table(m.lo);
  const arr = m.rows.filter((r) => r.plantT > CARRY_END);
  if (arr.length) {
    console.log('  the arrival (after the hand starts to rise):');
    table(arr);
  }
}
void L;
