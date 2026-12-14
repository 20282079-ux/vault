// W.172: THE CARRY'S GRIP PAIR.
//
// The far arm is drawn straight (153-157 deg) for the whole run because the
// plant's 0.44 m carry split puts its hand past the far arm's reach, so the
// seat clamps it. This tool prints the drawn run's carry facts every 10th
// frame:
//
//   far chord   the far hand's distance from the far shoulder
//   far elbow   the far arm's interior angle
//   pair        the two hands' distance apart
//   from butt   each hand's distance along the pole from its top (butt) end
//
// The carry owns two numbers:
//
//   gap   the split: the two hands' distance along the shaft (>= 0.30: W.91's
//         "hands too close" was 0.24)
//   d     how far the WHOLE pair is slid down the shaft toward the butt (both
//         hands together); at the plant both return to the authored pair
//
//   npx tsx tools/carrypair.ts             the current constants
//   npx tsx tools/carrypair.ts 0.44 0      any (gap, d) - here W.171's published pair
//   npx tsx tools/carrypair.ts search      a grid over the real sim
//
// The search runs the REAL sim for each pair (the rig's seat, the pins and the
// hand routing all run), so it measures what will be drawn, not a prediction.
import { VaultSim, C, type Frame, type Vec } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const DRAW = 4;
/** W.172's limits */
const ELBOW_LO = 100;
const ELBOW_HI = 130;
const FAR_MAX = 0.55;
const PAIR_MIN = 0.3;
/** runcheck's own carry window, held so the run keeps 0 problems */
const HAND_FWD: [number, number] = [0.3, 0.55];
const HAND_Y: [number, number] = [1.25, 1.6];
/** the plant's arrival starts here: the pair eases back to the authored grip */
const CARRY_END = 0.55;

const interior = (s: Vec, e: Vec, h: Vec): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)));
  return (Math.acos(c) * 180) / Math.PI;
};
const f3 = (n: number): string => n.toFixed(3);
const pairKnn = (plantT: number): number => {
  const t = Math.max(0, Math.min(1, (plantT - 0.55) / 0.45));
  return t * t * (3 - 2 * t);
};

type Row = {
  frame: number;
  t: number;
  plantT: number;
  farChord: number;
  farElbow: number;
  nearElbow: number;
  pair: number;
  topX: number;
  topY: number;
  buttTop: number;
  buttFar: number;
};

type Stats = {
  farElo: number;
  farEhi: number;
  farChordMax: number;
  pairMin: number;
  nearLo: number;
  nearHi: number;
  xLo: number;
  xHi: number;
  yLo: number;
  yHi: number;
  worst: number;
  rows: Row[];
  lastTop: { x: number; y: number; pair: number; farChord: number; farElbow: number };
};

const measure = (gap: number, d: number): Stats => {
  C.RUN_CARRY_GAP = gap;
  C.RUN_CARRY_SLIDE = d;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  const st: Stats = {
    farElo: 999,
    farEhi: -999,
    farChordMax: -9,
    pairMin: 9,
    nearLo: 999,
    nearHi: -999,
    xLo: 9,
    xHi: -9,
    yLo: 9,
    yHi: -9,
    worst: 0,
    rows: [],
    lastTop: { x: 0, y: 0, pair: 0, farChord: 0, farElbow: 0 },
  };
  let steps = 0;
  let frame = 0;
  while (sim.stage === 'run' && sim.time < 12) {
    sim.step(DT);
    if (sim.stage !== 'run') break;
    if (steps++ % DRAW !== 0) continue;
    const f: Frame = sim.frame();
    const j = buildRig(f).j;
    const top = { x: j.handN.x, y: j.handN.y };
    const far = { x: j.handF.x, y: j.handF.y };
    const dsh = { x: f.tip.x - top.x, y: f.tip.y - top.y };
    const dl = Math.hypot(dsh.x, dsh.y) || 1;
    const along = ((far.x - top.x) * dsh.x + (far.y - top.y) * dsh.y) / dl;
    const above = f.poleAbove ?? 0;
    // the pole's butt end is the plant's grip point + POLE_ABOVE; the carry's
    // slide puts the whole pair that much nearer the butt
    const slide = C.RUN_CARRY_SLIDE * (1 - pairKnn(sim.plantT()));
    const hipX = (j.hipN.x + j.hipF.x) / 2;
    const r: Row = {
      frame,
      t: f.time,
      plantT: sim.plantT(),
      farChord: Math.hypot(far.x - j.shoulderF.x, far.y - j.shoulderF.y),
      farElbow: interior(j.shoulderF, j.elbowF, far),
      nearElbow: interior(j.shoulderN, j.elbowN, top),
      pair: Math.hypot(far.x - top.x, far.y - top.y),
      topX: top.x - hipX,
      topY: top.y,
      buttTop: C.POLE_ABOVE + above - slide,
      buttFar: C.POLE_ABOVE + above - slide + along,
    };
    frame++;
    const t = sim.plantT();
    if (t > 0.999) {
      st.lastTop = { x: r.topX, y: r.topY, pair: r.pair, farChord: r.farChord, farElbow: r.farElbow };
    }
    if (t > CARRY_END) continue;
    st.rows.push(r);
    if (r.farElbow < st.farElo) {
      st.farElo = r.farElbow;
      st.worst = r.frame;
    }
    st.farEhi = Math.max(st.farEhi, r.farElbow);
    st.farChordMax = Math.max(st.farChordMax, r.farChord);
    st.pairMin = Math.min(st.pairMin, r.pair);
    st.nearLo = Math.min(st.nearLo, r.nearElbow);
    st.nearHi = Math.max(st.nearHi, r.nearElbow);
    st.xLo = Math.min(st.xLo, r.topX);
    st.xHi = Math.max(st.xHi, r.topX);
    st.yLo = Math.min(st.yLo, r.topY);
    st.yHi = Math.max(st.yHi, r.topY);
  }
  return st;
};

const ok = (s: Stats): boolean =>
  s.farElo >= ELBOW_LO &&
  s.farEhi <= ELBOW_HI &&
  s.farChordMax <= FAR_MAX &&
  s.pairMin >= PAIR_MIN &&
  s.xLo >= HAND_FWD[0] &&
  s.xHi <= HAND_FWD[1] &&
  s.yLo >= HAND_Y[0] &&
  s.yHi <= HAND_Y[1];

const table = (st: Stats, label: string): void => {
  console.log('');
  console.log(`${label}`);
  console.log(' frame    t   plantT | far chord  far elbow  near elbow  pair m | hand x-hip  hand y | from butt: top   far');
  for (const r of st.rows) {
    if (r.frame % 10 !== 0) continue;
    console.log(
      `  ${String(r.frame).padStart(4)} ${r.t.toFixed(2)} ${r.plantT.toFixed(2)}  |   ${f3(r.farChord)}     ${r.farElbow.toFixed(1).padStart(5)}      ${r.nearElbow.toFixed(1).padStart(5)}    ${f3(r.pair)}  |  ${f3(r.topX)}     ${f3(r.topY)}  |  ${f3(r.buttTop)}  ${f3(r.buttFar)}`,
    );
  }
  console.log(
    `  carry: far elbow ${st.farElo.toFixed(1)}-${st.farEhi.toFixed(1)} (worst #${st.worst}), far chord max ${f3(st.farChordMax)}, pair min ${f3(st.pairMin)}, near elbow ${st.nearLo.toFixed(1)}-${st.nearHi.toFixed(1)}, top hand ${f3(st.xLo)}..${f3(st.xHi)} ahead of hip, ${f3(st.yLo)}..${f3(st.yHi)} high; catch: top hand ${f3(st.lastTop.x)} ahead, ${f3(st.lastTop.y)} high, pair ${f3(st.lastTop.pair)}, far chord ${f3(st.lastTop.farChord)}, far elbow ${st.lastTop.farElbow.toFixed(1)}`,
  );
};

const args = process.argv.slice(2);
if (args[0] === 'search') {
  const gaps = [0.3, 0.31, 0.32, 0.33, 0.34, 0.36, 0.38, 0.4, 0.42, 0.44];
  const ds = [0, 0.05, 0.08, 0.1, 0.12, 0.14, 0.16, 0.18, 0.2, 0.22, 0.25];
  console.log(' gap    d   | far elbow | far chord | pair | near elbow | top hand x-hip  y | catch pair | verdict');
  const good: { g: number; d: number; s: Stats }[] = [];
  for (const g of gaps) {
    for (const d of ds) {
      const s = measure(g, d);
      const pass = ok(s);
      if (pass) good.push({ g, d, s });
      console.log(
        ` ${g.toFixed(2)}  ${d.toFixed(2)} | ${s.farElo.toFixed(1).padStart(5)}-${s.farEhi.toFixed(1).padStart(5)} |  ${f3(s.farChordMax)}   | ${f3(s.pairMin)} | ${s.nearLo.toFixed(1).padStart(5)}-${s.nearHi.toFixed(1).padStart(5)}  | ${f3(s.xLo)}-${f3(s.xHi)}  ${f3(s.yLo)}-${f3(s.yHi)} |   ${f3(s.lastTop.pair)}   | ${pass ? 'OK' : 'out'}${s.xLo < HAND_FWD[0] ? ' (x<0.30)' : ''}${s.xHi > HAND_FWD[1] ? ' (x>0.55)' : ''}${s.yLo < HAND_Y[0] || s.yHi > HAND_Y[1] ? ' (y)' : ''}${s.pairMin < PAIR_MIN ? ' (pair)' : ''}${s.farEhi > ELBOW_HI ? ' (elbow>' + ELBOW_HI + ')' : ''}${s.farElo < ELBOW_LO ? ' (elbow<' + ELBOW_LO + ')' : ''}`,
      );
    }
  }
  console.log('');
  console.log(`feasible: ${good.length}`);
  for (const { g, d, s } of good) {
    console.log(
      `  ${g.toFixed(2)} / ${d.toFixed(2)}: far ${s.farElo.toFixed(1)}-${s.farEhi.toFixed(1)}, chord ${f3(s.farChordMax)}, pair ${f3(s.pairMin)}, near ${s.nearLo.toFixed(1)}-${s.nearHi.toFixed(1)}, x ${f3(s.xLo)}..${f3(s.xHi)}`,
    );
  }
} else {
  const gap = args[0] ? Number(args[0]) : C.RUN_CARRY_GAP;
  const d = args[1] ? Number(args[1]) : C.RUN_CARRY_SLIDE;
  const st = measure(gap, d);
  table(st, `=== THE CARRY: gap ${gap.toFixed(2)} m, pair slid ${d.toFixed(2)} m down the shaft ===`);
}
