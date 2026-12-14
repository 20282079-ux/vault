// W.172: THE CARRY'S GRIP PAIR.
//
// W.171 left the far arm drawn straight (157.4 deg) for the whole run: the
// plant's 0.44 m carry split put its hand 0.78 m from the far shoulder (the
// reach is 0.608 m), so the rig's seat clamped it. The carry now holds its own
// pair and returns to the plant's over the arrival. This tool measures it on
// the DRAWN rig, every 10th 60 Hz frame:
//
//   far chord   the far hand's distance from the far shoulder
//   far elbow   the far arm's interior angle
//   pair        the two hands' distance apart
//   from butt   each hand's distance along the pole from its top (butt) end
//
//   npx tsx tools/carrypair.ts             the current constants
//   npx tsx tools/carrypair.ts 0.44 0      any (gap, d); 0.44/0 is W.171's state
//   npx tsx tools/carrypair.ts search      a grid over the real sim
//
// The search runs the REAL sim for each pair (the seat, the pins and the hand
// routing all run), so it measures what is drawn, not a prediction.
import { VaultSim, C, carrySlideKAt, type Frame, type Vec } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const DRAW = 4;
/** the owner's limits, W.172 */
const ELBOW_LO = 100;
const ELBOW_HI = 130;
const FAR_MAX = 0.55;
const PAIR_MIN = 0.3;
/** runcheck's own carry window, held so the run keeps 0 problems */
const HAND_FWD: [number, number] = [0.3, 0.55];
const HAND_Y: [number, number] = [1.25, 1.6];
const CARRY_END = 0.55;

const interior = (s: Vec, e: Vec, h: Vec): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)));
  return (Math.acos(c) * 180) / Math.PI;
};
const f3 = (n: number): string => n.toFixed(3);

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
  /** every drawn run frame; the last one is the catch */
  rows: Row[];
};

const measure = (gap: number, d: number): Stats => {
  C.RUN_CARRY_GAP = gap;
  C.RUN_CARRY_SLIDE = d;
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
    const top = { x: j.handN.x, y: j.handN.y };
    const far = { x: j.handF.x, y: j.handF.y };
    const shaft = { x: f.tip.x - top.x, y: f.tip.y - top.y };
    const dl = Math.hypot(shaft.x, shaft.y) || 1;
    const along = ((far.x - top.x) * shaft.x + (far.y - top.y) * shaft.y) / dl;
    const above = f.poleAbove ?? 0;
    // the pole's butt end is the plant's grip point + POLE_ABOVE; the carry's
    // slide puts the whole pair that much nearer the butt
    const slide = C.RUN_CARRY_SLIDE * (1 - carrySlideKAt(sim.plantT()));
    rows.push({
      frame,
      t: f.time,
      plantT: sim.plantT(),
      farChord: Math.hypot(far.x - j.shoulderF.x, far.y - j.shoulderF.y),
      farElbow: interior(j.shoulderF, j.elbowF, far),
      nearElbow: interior(j.shoulderN, j.elbowN, top),
      pair: Math.hypot(far.x - top.x, far.y - top.y),
      topX: top.x - (j.hipN.x + j.hipF.x) / 2,
      topY: top.y,
      buttTop: C.POLE_ABOVE + above - slide,
      buttFar: C.POLE_ABOVE + above - slide + along,
    });
    frame++;
  }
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
    rows,
  };
  for (const r of rows) {
    if (r.plantT > CARRY_END) continue;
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

const table = (st: Stats, label: string, from: number, to: number): void => {
  console.log('');
  console.log(`${label}`);
  console.log(' frame    t   plantT | far chord  far elbow  near elbow  pair m | hand x-hip  hand y | from butt: top   far');
  for (const r of st.rows) {
    if (r.frame % 10 !== 0 || r.plantT < from || r.plantT > to) continue;
    console.log(
      `  ${String(r.frame).padStart(4)} ${r.t.toFixed(2)} ${r.plantT.toFixed(2)}  |   ${f3(r.farChord)}     ${r.farElbow.toFixed(1).padStart(5)}      ${r.nearElbow.toFixed(1).padStart(5)}    ${f3(r.pair)}  |  ${f3(r.topX)}     ${f3(r.topY)}  |  ${f3(r.buttTop)}  ${f3(r.buttFar)}`,
    );
  }
};

const summary = (st: Stats, label: string, from: number, to: number): void => {
  const rows = st.rows.filter((r) => r.plantT >= from && r.plantT <= to);
  if (!rows.length) return;
  let eLo = 999;
  let eHi = -999;
  let chord = -9;
  let pair = 9;
  let near = 999;
  let nearHi = -999;
  for (const r of rows) {
    eLo = Math.min(eLo, r.farElbow);
    eHi = Math.max(eHi, r.farElbow);
    chord = Math.max(chord, r.farChord);
    pair = Math.min(pair, r.pair);
    near = Math.min(near, r.nearElbow);
    nearHi = Math.max(nearHi, r.nearElbow);
  }
  console.log(
    `${label}: far elbow ${eLo.toFixed(1)}-${eHi.toFixed(1)} deg, far chord max ${f3(chord)}, pair min ${f3(pair)}, near elbow ${near.toFixed(1)}-${nearHi.toFixed(1)}`,
  );
};

const report = (st: Stats, label: string): void => {
  console.log(`=== ${label} ===`);
  table(st, 'the carry (every 10th frame)', 0, CARRY_END);
  summary(st, 'the carry', 0, CARRY_END);
  table(st, 'the plant arrival (every 10th frame)', CARRY_END + 0.0001, 1);
  summary(st, 'the arrival', CARRY_END + 0.0001, 1);
  summary(st, 'the WHOLE run', 0, 1);
  // where the far arm leaves the owner's band, and the catch itself
  const out = st.rows.find((r) => r.farElbow > ELBOW_HI);
  const last = st.rows[st.rows.length - 1];
  console.log(
    `carry window (plantT <= ${CARRY_END}): top hand ${f3(st.xLo)}..${f3(st.xHi)} ahead of the drawn hip, ${f3(st.yLo)}..${f3(st.yHi)} high, worst far elbow #${st.worst}`,
  );
  console.log(
    `the far elbow leaves ${ELBOW_LO}-${ELBOW_HI} at ${out ? `t ${out.t.toFixed(3)} s (plantT ${out.plantT.toFixed(2)}, ${out.farElbow.toFixed(1)} deg)` : 'no frame'}`,
  );
  console.log(
    `CATCH (the run's last drawn frame, t ${last.t.toFixed(3)} s, plantT ${last.plantT.toFixed(3)}): top hand ${f3(last.topX)} ahead of the hip, ${f3(last.topY)} high, pair ${f3(last.pair)}, far chord ${f3(last.farChord)}, far elbow ${last.farElbow.toFixed(1)} deg, from the butt ${f3(last.buttTop)} / ${f3(last.buttFar)}`,
  );
};

const args = process.argv.slice(2);
if (args[0] === 'search') {
  const gaps = [0.3, 0.31, 0.32, 0.33, 0.34, 0.36, 0.38, 0.4, 0.42, 0.44];
  const ds = [0, 0.05, 0.08, 0.1, 0.12, 0.14, 0.16, 0.18, 0.2, 0.22, 0.25];
  console.log(' gap    d   | far elbow | far chord | pair | near elbow | top hand x-hip  y | verdict');
  let good = 0;
  for (const g of gaps) {
    for (const d of ds) {
      const s = measure(g, d);
      const pass = ok(s);
      if (pass) good++;
      console.log(
        ` ${g.toFixed(2)}  ${d.toFixed(2)} | ${s.farElo.toFixed(1).padStart(5)}-${s.farEhi.toFixed(1).padStart(5)} |  ${f3(s.farChordMax)}   | ${f3(s.pairMin)} | ${s.nearLo.toFixed(1).padStart(5)}-${s.nearHi.toFixed(1).padStart(5)}  | ${f3(s.xLo)}-${f3(s.xHi)}  ${f3(s.yLo)}-${f3(s.yHi)} | ${pass ? 'OK' : 'out'}`,
      );
    }
  }
  console.log(`\nfeasible: ${good} of ${gaps.length * ds.length}`);
} else {
  const gap = args[0] ? Number(args[0]) : C.RUN_CARRY_GAP;
  const d = args[1] ? Number(args[1]) : C.RUN_CARRY_SLIDE;
  report(measure(gap, d), `gap ${gap.toFixed(3)} m, pair slid ${d.toFixed(3)} m down the shaft`);
}
