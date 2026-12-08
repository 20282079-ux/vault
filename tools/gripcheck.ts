// PASS R's grip guard: TWO HANDS, ONE SHOULDER APART, ALL THE WAY TO THE PLANT.
//
// The owner watched the live build and said "gripping both hands at the same
// exact point during the run up which is like weird". He was right: Pass P's
// carry solved the lower hand by ray reach (mix of the top hand and the
// shoulder), and that solve collapses onto the top hand whenever the pole is
// carried steep — r50.png (the live frame) has both hands inside 3 cm.
//
// This tool owns the fact on the drawn rig, every frame from the first stride to
// the plant, with a zeroing mutant per fact:
//
//   1. the drawn hands are >= the rig's own shoulder width (2 * 0.082 m) apart
//      measured ALONG THE DRAWN POLE;
//   2. ... and in world space (the straight hand-to-hand distance);
//   3. the top hand is above the bottom hand on the pole, every frame;
//   4. neither hand leaves the drawn shaft (<= 0.02 m off the arc);
//   5. the along-pole split never jumps more than 0.012 m in one 1/240 s frame
//      (the carry hands can slide, but not pop).
//
// PASS T adds the three facts the owner's coaching references give, with the
// same zeroing-mutant convention:
//
//   6. the pole above the top hand (the stub) is 0.25 m +- 0.05 - the 6-18 in
//      the pole guides, 25 cm at the hand;
//   7. the hand separation is the 0.60 m competition grip +- 0.05 on every
//      frame of the carry AND the pole stage up to the grip's own close;
//   8. the separation never collapses across the plant hand-over (the run's
//      last frame to the pole's first).
//
// World Athletics, "Pole vault - the state of the art", NSA 19(3), 2004: "the
// width of the grip should be 60cm - 70cm". Coaching: 15-45 cm of pole above the
// top hand, normally ~25 cm.
import { VaultSim, C } from '../src/sim';
import { buildRig, L } from '../src/rig';
import { polePath, type PolePath } from '../src/pole';

type Vec = { x: number; y: number };

const DT = 1 / 240;
/** One shoulder width: the rig's own, not a guess. */
const SHOULDER = 2 * L.shoulderHalf;
/** The plant is the pole stage's first 0.12 s: the carry must stay split up to
 *  the moment both hands are on the pole's authored grip. */
const PLANT_END = 0.12;
/** PASS T: the pole stage keeps the authored grip until the close starts.
 *  PASS W.3: the close is a TABLE time (src/sim.ts reads `stageTime / clockK`
 *  against C.GRIP_CLOSE_START), so its real start is the table time times the
 *  clock: at 4.90 the grip is 4.10 m and clockK = sqrt(4.10 / 5.08) = 0.899, so
 *  the hands close at 0.647 s, not 0.72. Reading the raw constant sampled 0.07 s
 *  of the close and called the closing pair a collapsed grip (0.355 m).
 *  A function, because C.TURN_IDEAL (= 1.0 * clockK) is only set on reset(). */
const CLOSE_START = (): number => C.GRIP_CLOSE_START * C.TURN_IDEAL;
/** the coaching stub and competition grip, with the owner's tolerances */
const STUB = 0.25;
const STUB_TOL = 0.05;
/**
 * PASS W.3: the reference is the grip the SIM AUTHORS (the plan's own gap), not
 * a literal 0.60. They used to be the same number; the plan now scales the gap
 * with the pole (src/sim.ts: gap = clamp(0.60 * (0.62 + 0.38k), 0.52, 0.68)),
 * so at 4.90 it authors 0.372 m while the rig's two-hand solve draws 0.549 m -
 * the hands miss their authored points by 0.177 m and this guard must say so
 * against the authored value, not against the coaching 0.60 that happens to sit
 * near what the solve draws. Read at run time: reset() sets it.
 */
const GRIP = (): number => C.GRIP_GAP;
const GRIP_TOL = 0.05;
/** the coaching band this guard still reports the drawn grip against */
const COACH = 0.6;

type Row = {
  stage: string;
  /** 'carry' through the run, 'plant' for the pole's first 0.12 s */
  phase: 'carry' | 'plant' | 'pole';
  /** the drawn pole's stub above the top hand, m */
  stub: number;
  /** which rig hand is nearest the pole's tip ('f' = the authored lower hand) */
  tipHand: 'n' | 'f';
  t: number;
  /** hand-to-hand distance measured along the drawn shaft, m */
  along: number;
  /** straight-line hand-to-hand distance, m */
  world: number;
  /** top hand's height minus the bottom hand's, m */
  above: number;
  /** how level the drawn shaft is at the hands (|tip.y - poleHand.y|), m: below
   *  0.35 the two hands are legitimately level and the order carries no meaning */
  shaftRise: number;
  /** the worse of the two hands' distances off the drawn shaft, m */
  offShaft: number;
};

/** The nearest arc fraction (0 tip .. 1 upper hand) and its distance, for a
 *  point against the drawn shaft. */
function nearestOnPath(path: PolePath, p: Vec): { u: number; d: number } {
  let bu = 0;
  let bd = Infinity;
  const n = path.pts.length - 1;
  // project onto every segment, not just the vertices: a vertex-only nearest
  // point quantises u to 1/256 (2.1 cm of a 5.3 m pole) and would read as a
  // hand-pop that is not there
  for (let i = 0; i < n; i++) {
    const a = path.pts[i];
    const b = path.pts[i + 1];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const w = (p.x - a.x) * vx + (p.y - a.y) * vy;
    const t = Math.max(0, Math.min(1, w / (vx * vx + vy * vy || 1)));
    const q = { x: a.x + vx * t, y: a.y + vy * t };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bd) {
      bd = d;
      bu = (i + t) / n;
    }
  }
  return { u: bu, d: bd };
}

function sample(): Row[] {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  const out: Row[] = [];
  while (sim.time < 14) {
    sim.step(DT);
    const f = sim.frame();
    const carrying = f.stage === 'run' || (f.stage === 'pole' && f.phaseTime <= PLANT_END);
    const held = f.stage === 'pole' && f.phaseTime > PLANT_END && f.phaseTime <= CLOSE_START();
    if (!carrying && !held) {
      if (out.length) break;
      continue;
    }
    // the sim poses the pole in the hand over its first frames; the brief counts
    // from the first stride
    if (f.time < 0.05) continue;
    const j = buildRig(f).j;
    const path = polePath(f.tip, f.poleHand, Math.max(0, f.bend), 256);
    const a = nearestOnPath(path, j.handN);
    const b = nearestOnPath(path, j.handF);
    // u is the arc fraction (polePath samples by arc length), so the split is
    // exactly |du| * the drawn pole's length — the same distance the rig uses
    const shaftPts = path.pts;
    const along = Math.abs(a.u - b.u) * path.len;
    // The top hand is the one nearer the shaft's HIGH end: during the carry the
    // pole's free end points up-back (f.tip is 4.5 m up) and the hand nearer it
    // is drawn above the other; at the plant the box end is on the ground and
    // the top hand is the one nearer f.poleHand. Either way the hand nearer the
    // high end must be the higher of the two.
    const tipIsHigh = f.tip.y > f.poleHand.y;
    const nearTip = a.u <= b.u ? j.handN : j.handF;
    const top = tipIsHigh ? nearTip : nearTip === j.handN ? j.handF : j.handN;
    const low = top === j.handN ? j.handF : j.handN;
    // the pole above the top hand is drawn from the shaft's own direction at
    // the hand (render's poleTop), so measure its length there
    const n = shaftPts.length - 1;
    const dxs = shaftPts[n].x - shaftPts[n - 1].x;
    const dys = shaftPts[n].y - shaftPts[n - 1].y;
    const dls = Math.hypot(dxs, dys) || 1;
    const butt = { x: j.handN.x + (dxs / dls) * C.POLE_ABOVE, y: j.handN.y + (dys / dls) * C.POLE_ABOVE };
    const stub = Math.hypot(butt.x - j.handN.x, butt.y - j.handN.y);
    out.push({
      stage: f.stage,
      phase: f.stage === 'run' ? 'carry' : f.phaseTime <= PLANT_END ? 'plant' : 'pole',
      stub,
      tipHand: nearTip === j.handN ? 'n' : 'f',
      t: f.time,
      along,
      world: Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y),
      above: top.y - low.y,
      shaftRise: Math.abs(f.tip.y - f.poleHand.y),
      offShaft: Math.max(a.d, b.d),
    });
  }
  return out;
}

const rows = sample();
const minAlong = rows.reduce((m, r) => (r.along < m.along ? r : m), rows[0]);
const minWorld = rows.reduce((m, r) => (r.world < m.world ? r : m), rows[0]);
const minAbove = rows.reduce((m, r) => (r.above < m.above ? r : m), rows[0]);
const maxOff = rows.reduce((m, r) => (r.offShaft > m.offShaft ? r : m), rows[0]);
let maxJump = { d: 0, t: 0 };
for (let i = 1; i < rows.length; i++) {
  const d = Math.abs(rows[i].along - rows[i - 1].along);
  if (d > maxJump.d) maxJump = { d, t: rows[i].t };
}

const f3 = (x: number): string => x.toFixed(3).padStart(7);
console.log('=== PASS R: THE CARRY GRIP, EVERY FRAME FROM THE FIRST STRIDE TO THE PLANT ===');
console.log(`  frames ${rows.length} (${rows[0]?.t.toFixed(2)} -> ${rows[rows.length - 1]?.t.toFixed(2)} s), one shoulder width = ${SHOULDER.toFixed(3)} m`);
console.log('   t      along-pole   world     top-above   off-shaft');
for (const r of rows.filter((_, i) => i % 30 === 0 || i === rows.length - 1)) {
  console.log(`  ${r.t.toFixed(2)}   ${f3(r.along)}     ${f3(r.world)}   ${f3(r.above)}     ${f3(r.offShaft)}`);
}
console.log(`  worst along-pole split ${f3(minAlong.along)} m at t ${minAlong.t.toFixed(2)} (${minAlong.stage})`);
console.log(`  worst world split      ${f3(minWorld.world)} m at t ${minWorld.t.toFixed(2)} (${minWorld.stage})`);
console.log(`  worst top-above        ${f3(minAbove.above)} m at t ${minAbove.t.toFixed(2)}`);
console.log(`  worst hand off shaft   ${f3(maxOff.offShaft)} m at t ${maxOff.t.toFixed(2)}`);
console.log(`  worst split jump       ${f3(maxJump.d)} m per frame at t ${maxJump.t.toFixed(2)}`);

type Fact = { key: string; ok: (r: Row[]) => boolean; detail: string };
const minOf = (r: Row[], k: 'along' | 'world'): number => Math.min(...r.map((x) => x[k]));
const jump = (r: Row[], phase: 'carry' | 'plant' | 'pole'): number => {
  let d = 0;
  for (let i = 1; i < r.length; i++) {
    if (r[i].phase !== phase || r[i - 1].phase !== phase) continue;
    d = Math.max(d, Math.abs(r[i].along - r[i - 1].along));
  }
  return d;
};
/** the run's last frame to the pole's first: the separation must not collapse */
const seamSplit = (r: Row[]): number => {
  let worst = Infinity;
  for (let i = 1; i < r.length; i++) {
    if (r[i].phase === 'plant' && r[i - 1].phase === 'carry') worst = Math.min(worst, r[i].along, r[i - 1].along);
  }
  return worst;
};
const FACTS: Fact[] = [
  {
    key: 'grip width',
    ok: (r) => Math.abs(minOf(r, 'along') - GRIP()) <= GRIP_TOL && Math.abs(Math.max(...r.map((x) => x.along)) - GRIP()) <= GRIP_TOL,
    detail: `along-pole ${Math.min(...rows.map((x) => x.along)).toFixed(3)}..${Math.max(...rows.map((x) => x.along)).toFixed(3)} m vs the authored ${GRIP().toFixed(3)} +- ${GRIP_TOL.toFixed(2)} m grip (coaching ${COACH.toFixed(2)})`,
  },
  {
    key: 'world split',
    ok: (r) => minOf(r, 'world') >= GRIP() - GRIP_TOL - 0.01,
    detail: `world min ${minOf(rows, 'world').toFixed(3)} m`,
  },
  {
    key: 'hand order',
    ok: (r) => {
      const vals = new Set(r.map((x) => x.tipHand));
      return vals.size === 1 && vals.has('f');
    },
    detail: `${new Set(rows.map((x) => x.tipHand)).size} hand on the tip side: ${[...new Set(rows.map((x) => x.tipHand))].join('/')} (the far hand is the lower one, every frame)`,
  },
  {
    key: 'hands on shaft',
    ok: (r) => Math.max(...r.map((x) => x.offShaft)) <= 0.02,
    detail: `worst off-shaft ${Math.max(...rows.map((x) => x.offShaft)).toFixed(3)} m`,
  },
  { key: 'carry split smooth', ok: (r) => jump(r, 'carry') <= 0.012, detail: `worst carry jump ${jump(rows, 'carry').toFixed(4)} m/frame` },
  {
    key: 'plant hand-over',
    ok: (r) => jump(r, 'plant') <= 0.04 && jump(r, 'pole') <= 0.012,
    detail: `worst plant jump ${jump(rows, 'plant').toFixed(4)} m/frame (the hands re-grip as the pole loads into the box), worst pole jump ${jump(rows, 'pole').toFixed(4)} m/frame`,
  },
  {
    key: 'stub above hand',
    ok: (r) => r.every((x) => Math.abs(x.stub - STUB) <= STUB_TOL),
    detail: `stub ${Math.min(...rows.map((x) => x.stub)).toFixed(3)}..${Math.max(...rows.map((x) => x.stub)).toFixed(3)} m vs the ${STUB.toFixed(2)} +- ${STUB_TOL.toFixed(2)} m coaching stub`,
  },
  {
    key: 'no plant collapse',
    ok: (r) => seamSplit(r) >= GRIP() - 0.10,
    detail: `worst separation across the plant hand-over ${seamSplit(rows).toFixed(3)} m`,
  },
];

// ---- the zeroing mutants ---------------------------------------------------
type Mut = { key: string; label: string; run: (r: Row[]) => void };
const MUTS: Mut[] = [
  {
    key: 'grip width',
    label: 'collapse the grip to a 0.24 m shoulder-width pair for the middle of the carry',
    run: (r) => {
      for (const x of r) if (x.t > 1.0 && x.t < 2.6) x.along = 0.24;
    },
  },
  {
    key: 'world split',
    label: 'draw the hands 4 cm apart in world space (along-pole still wide)',
    run: (r) => {
      for (const x of r) x.world = 0.04;
    },
  },
  {
    key: 'hand order',
    label: 'swap the hands for a second so the top hand rides toward the tip',
    run: (r) => {
      for (const x of r) if (x.t > 1.2 && x.t < 3.0) x.tipHand = x.tipHand === 'f' ? 'n' : 'f';
    },
  },
  {
    key: 'hands on shaft',
    label: 'push the lower hand 4 cm off the drawn shaft',
    run: (r) => {
      for (const x of r) if (x.t > 1.4 && x.t < 2.8) x.offShaft = 0.04;
    },
  },
  {
    key: 'carry split smooth',
    label: 'one 3 cm split jump in a single carry frame',
    run: (r) => {
      for (let i = 1; i < r.length; i++) if (r[i].phase === 'carry' && r[i - 1].phase === 'carry' && r[i].t > 2.0 && r[i - 1].t <= 2.0) r[i].along = r[i - 1].along + 0.03;
    },
  },
  {
    key: 'plant hand-over',
    label: 'a 9 cm split jump across the plant hand-over',
    run: (r) => {
      for (let i = 1; i < r.length; i++) if (r[i].phase === 'plant' && r[i - 1].phase === 'carry') r[i].along = r[i - 1].along + 0.09;
    },
  },
  {
    key: 'stub above hand',
    label: 'hold the pole at its very top (a 0.06 m stub, Pass S)',
    run: (r) => {
      for (const x of r) x.stub = 0.06;
    },
  },
  {
    key: 'no plant collapse',
    label: 'collapse the pair to a clap for the last carry frames',
    run: (r) => {
      // the last six carry frames and the whole plant beat: the pair claps shut
      // exactly where the two stages hand over
      let lastCarry = -1;
      for (let i = 0; i < r.length; i++) if (r[i].phase === 'carry') lastCarry = i;
      for (let i = Math.max(0, lastCarry - 5); i < r.length; i++) r[i].along = 0.12;
    },
  },
];

const clone = (r: Row[]): Row[] => r.map((x) => ({ ...x }));
const results = FACTS.map((f) => ({ f, ok: f.ok(rows) }));
const mres = MUTS.map((m) => {
  const c = clone(rows);
  m.run(c);
  const broke = FACTS.filter((f) => !f.ok(c)).map((f) => f.key);
  return { m, caught: broke.includes(m.key), broke };
});

console.log('\n=== PASS T GRIP FACTS ===');
for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.f.key.padEnd(18)} ${r.f.detail}`);
console.log('\n=== ZEROING MUTANTS ===');
for (const r of mres) {
  const also = r.broke.filter((k) => k !== r.m.key);
  console.log(`  ${r.caught ? 'caught ' : 'ESCAPED'} ${r.m.key.padEnd(18)} ${r.m.label}${also.length ? `  [also breaks: ${also.join(', ')}]` : ''}`);
}

const problems = [
  ...results.filter((r) => !r.ok).map((r) => `${r.f.key}: ${r.f.detail}`),
  ...mres.filter((r) => !r.caught).map((r) => `mutant escaped: ${r.m.label}`),
];
console.log(problems.length ? `\n=== GRIP PROBLEMS (${problems.length}) ===\n` + problems.map((p) => ` - ${p}`).join('\n') : '\n=== GRIP PROBLEMS (0) ===');
console.log(problems.length ? 'GRIPCHECK FAIL' : 'GRIPCHECK PASS');
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
