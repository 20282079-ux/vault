// PASS W.91: THE GRIP. TWO HANDS ON THE SHAFT, A REAL 0.44 m SEAT, PLAIN ORDER.
//
// The owner's W.91 probe of W.90 reads five wrong facts, two of them visible in
// the game: the hands leave the pole in the carry (0.47 m off the shaft), the
// along-pole grip collapses to 0 (the swinging free hand projects onto the top
// hand's own point - a clap), the pair's world split falls to 0.156 m, the
// tip-side hand changes from the near to the far hand at the plant, and the
// carry's split jumps 0.0166 m/frame.
//
// The facts this tool now owns, all on the DRAWN rig at the game's 1/240 s:
//
//   1. grip width: the along-pole seat is 0.44 +- 0.02 m on EVERY frame from
//      the first stride through the plant and the swing to the close (0.70 s,
//      where the authored row begins). It never collapses.
//   2. hands on shaft: both hands are within 0.02 m of the drawn shaft on every
//      frame from the first stride to the release (the row keeps the lower hand
//      on the rod, so this covers the close too).
//   3. world split: the straight hand-to-hand distance is >= 0.30 m while both
//      hands hold the pole.
//   4. hand order: the SAME hand is the tip-side one on every frame (no swap at
//      the plant), and where the shaft is clearly carried tip-up (the carry)
//      that tip-side hand is the drawn TOP one - the hand nearer the tip is
//      above the other, and the lower hand is the one nearer the runner.
//      At the pole stage the tip is in the box, so the tip-side hand is the
//      lower one by geometry; the fact still pins WHICH hand it is.
//   5. carry split smooth: the along-pole seat moves at most 0.005 m in any
//      1/60 s of the carry (and at most 0.005 m in any 1/240 s frame).
//   6. plant hand-over: the seat across the run->pole seam moves at most 0.02 m,
//      and at most 0.005 m in any 1/60 s of the pole stage.
//
// The zeroing mutants include the three the owner named: a 3 cm split jump in
// one carry frame, a 9 cm split jump at the hand-over, and the grip collapsed
// to a clap for the last carry frames.
//
// World Athletics, "Pole vault - the state of the art", NSA 19(3), 2004: "the
// width of the grip should be 60cm - 70cm". Coaching: 15-45 cm of pole above the
// top hand, normally ~25 cm.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';
import { polePath, type PolePath } from '../src/pole';

type Vec = { x: number; y: number };

const DT = 1 / 240;
/** The plant is the pole stage's first 0.12 s. */
const PLANT_END = 0.12;
/** The authored row starts at raw stageTime 0.70 (src/sim.ts: rowK): up to it
 *  the seat is the 0.44 m two-hand grip. */
const CLOSE_AT = 0.7;
/** the authored seat and the owner's tolerance */
const SEAT = (): number => C.GRIP_GAP;
const SEAT_TOL = 0.02;
const WORLD_MIN = 0.3;
const OFF_SHAFT_MAX = 0.02;
/** the owner's smoothness: 0.005 m per 1/60 s */
const JUMP60 = 0.005;
/** the seam hand-over: 0.02 m */
const SEAM_MAX = 0.02;

type Row = {
  stage: string;
  /** 'carry' through the run, 'plant' for the pole's first 0.12 s, else 'pole' */
  phase: 'carry' | 'plant' | 'pole';
  t: number;
  /** the pole stage's own clock, s (0 in the run) */
  pt: number;
  /** the pole would be held as a two-hand grip on this frame */
  held: boolean;
  /** hand-to-hand distance measured along the drawn shaft, m */
  along: number;
  /** straight-line hand-to-hand distance, m */
  world: number;
  /** the tip-side hand's height minus the other hand's, m */
  tipAbove: number;
  /** the shaft is clearly tip-up (the carry) */
  tipUp: boolean;
  /** which rig hand is nearest the pole's tip: 'n' near, 'f' far */
  tipHand: 'n' | 'f';
  /** the worse of the two hands' distances off the drawn shaft, m */
  offShaft: number;
};

/** The nearest arc fraction (0 tip .. 1 upper hand) and its distance. */
function nearestOnPath(path: PolePath, p: Vec): { u: number; d: number } {
  let bu = 0;
  let bd = Infinity;
  const n = path.pts.length - 1;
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
    const run = f.stage === 'run';
    const pole = f.stage === 'pole';
    if (!run && !pole) {
      if (out.length) break;
      continue;
    }
    if (f.stage === 'run' && f.time < 0.05) continue;
    // the pole stage is sampled to the release; the run from the first stride
    const j = buildRig(f).j;
    const path = polePath(f.tip, f.poleHand, Math.max(0, f.bend), 256);
    const a = nearestOnPath(path, j.handN);
    const b = nearestOnPath(path, j.handF);
    // u is the arc fraction, so the split is |du| * the drawn pole's length
    const along = Math.abs(a.u - b.u) * path.len;
    const nearTip = a.u <= b.u ? j.handN : j.handF;
    const other = nearTip === j.handN ? j.handF : j.handN;
    const nearIsN = nearTip === j.handN;
    // During the carry the pole's free end points up-forward (f.tip is metres
    // above the hand) and the hand nearer it must be the drawn top one. At the
    // pole stage the tip is in the box, so the tip-side hand is the lower one.
    const tipUp = f.tip.y > f.poleHand.y + 0.35;
    out.push({
      stage: f.stage,
      phase: run ? 'carry' : f.phaseTime <= PLANT_END ? 'plant' : 'pole',
      t: f.time,
      pt: pole ? f.phaseTime : 0,
      held: run || (pole && f.phaseTime < CLOSE_AT),
      along,
      world: Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y),
      tipAbove: nearTip.y - other.y,
      tipUp,
      tipHand: nearIsN ? 'n' : 'f',
      offShaft: Math.max(a.d, b.d),
    });
  }
  return out;
}

const rows = sample();
const heldRows = rows.filter((r) => r.held);
const worst = (r: Row[], k: 'along' | 'world' | 'offShaft' | 'tipAbove', mode: 'min' | 'max'): Row =>
  r.reduce((m, x) => ((mode === 'min' ? x[k] < m[k] : x[k] > m[k]) ? x : m), r[0]);

/** The largest change in the along-pole seat over a window of `steps` rows that
 *  stay inside one phase (the rows are one 1/240 s frame apart). */
const jumpSteps = (r: Row[], steps: number): { d: number; t: number } => {
  let best = { d: 0, t: r[0]?.t ?? 0 };
  for (let i = 0; i + steps < r.length; i++) {
    let same = true;
    for (let k = 1; k <= steps; k++) if (r[i + k].phase !== r[i].phase) same = false;
    if (!same) continue;
    const d = Math.abs(r[i + steps].along - r[i].along);
    if (d > best.d) best = { d, t: r[i + steps].t };
  }
  return best;
};
/** The run's last frame to the pole's first: the seat must not move. */
const seamJump = (r: Row[]): { d: number; t: number } => {
  let best = { d: 0, t: 0 };
  for (let i = 1; i < r.length; i++) {
    if (r[i].phase === 'plant' && r[i - 1].phase === 'carry') {
      const d = Math.abs(r[i].along - r[i - 1].along);
      if (d > best.d) best = { d, t: r[i].t };
    }
  }
  return best;
};

const f3 = (x: number): string => x.toFixed(3).padStart(7);
const minAlong = worst(heldRows, 'along', 'min');
const maxAlong = worst(heldRows, 'along', 'max');
const minWorld = worst(heldRows, 'world', 'min');
const maxOff = worst(rows, 'offShaft', 'max');
const tipHands = [...new Set(rows.map((r) => r.tipHand))];
const carryUp = rows.filter((r) => r.tipUp);
const minTipAbove = carryUp.length ? worst(carryUp, 'tipAbove', 'min') : rows[0];
const carry = rows.filter((r) => r.phase === 'carry');
const poleHeld = heldRows.filter((r) => r.phase !== 'carry');
const jump60Carry = jumpSteps(carry, 4);
const jump240Carry = jumpSteps(carry, 1);
const jump60Pole = jumpSteps(poleHeld, 4);
const seam = seamJump(rows);

console.log('=== PASS W.91: THE GRIP, EVERY DRAWN FRAME FROM THE FIRST STRIDE TO THE RELEASE ===');
console.log(
  `  frames ${rows.length} (${rows[0]?.t.toFixed(2)} -> ${rows[rows.length - 1]?.t.toFixed(2)} s), seat ${SEAT().toFixed(3)} m, held to stageTime ${CLOSE_AT.toFixed(2)} s`,
);
console.log('   t      phase  tipHand  along    world    off-shaft  tip-above');
for (const r of rows.filter((_, i) => i % 60 === 0 || i === rows.length - 1)) {
  console.log(
    `  ${r.t.toFixed(2)}  ${r.phase.padEnd(6)}   ${r.tipHand}     ${f3(r.along)}  ${f3(r.world)}   ${f3(r.offShaft)}     ${f3(r.tipAbove)}`,
  );
}
console.log(`  seat  ${minAlong.along.toFixed(3)}..${maxAlong.along.toFixed(3)} m (${minAlong.t.toFixed(2)} / ${maxAlong.t.toFixed(2)} s)`);
console.log(`  world split min ${minWorld.world.toFixed(3)} m at t ${minWorld.t.toFixed(2)}`);
console.log(`  worst hand off shaft ${maxOff.offShaft.toFixed(3)} m at t ${maxOff.t.toFixed(2)}`);
console.log(`  tip-side hand ${tipHands.join('/')}; worst tip-side-above in the carry ${minTipAbove.tipAbove.toFixed(3)} m at t ${minTipAbove.t.toFixed(2)}`);
console.log(
  `  worst seat jump ${jump240Carry.d.toFixed(4)} m/frame, ${jump60Carry.d.toFixed(4)} m per 1/60 s at t ${jump60Carry.t.toFixed(2)}; seam ${seam.d.toFixed(4)} m at t ${seam.t.toFixed(2)}; pole (held) ${jump60Pole.d.toFixed(4)} m per 1/60 s`,
);

// every fact reads its own window: the width and the world split only where the
// pair is a two-hand grip (up to the close), the seam/off-shaft frames included.
type Fact = { key: string; ok: (r: Row[]) => boolean; detail: string };
const FACTS: Fact[] = [
  {
    key: 'grip width',
    ok: (r) => {
      const a = r.filter((x) => x.held);
      return Math.min(...a.map((x) => x.along)) >= SEAT() - SEAT_TOL && Math.max(...a.map((x) => x.along)) <= SEAT() + SEAT_TOL;
    },
    detail: `seat ${minAlong.along.toFixed(3)}..${maxAlong.along.toFixed(3)} m vs the authored ${SEAT().toFixed(2)} +- ${SEAT_TOL.toFixed(2)} m, every held frame (it never collapses to a clap)`,
  },
  {
    key: 'hands on shaft',
    ok: (r) => Math.max(...r.map((x) => x.offShaft)) <= OFF_SHAFT_MAX,
    detail: `worst off-shaft ${maxOff.offShaft.toFixed(3)} m at t ${maxOff.t.toFixed(2)} (want <= ${OFF_SHAFT_MAX.toFixed(2)}, first stride to the release)`,
  },
  {
    key: 'world split',
    ok: (r) => Math.min(...r.filter((x) => x.held).map((x) => x.world)) >= WORLD_MIN,
    detail: `world min ${minWorld.world.toFixed(3)} m at t ${minWorld.t.toFixed(2)} (want >= ${WORLD_MIN.toFixed(2)})`,
  },
  {
    key: 'hand order',
    ok: (r) => {
      const set = new Set(r.map((x) => x.tipHand));
      if (set.size !== 1) return false;
      // the carry's tip-side hand is the top one (the tip points up-forward)
      return r.every((x) => !x.tipUp || x.tipAbove > 0.02);
    },
    detail: `${tipHands.length} hand on the tip side: ${tipHands.join('/')} (want one); worst tip-side-above in the carry ${minTipAbove.tipAbove.toFixed(3)} m (want > 0.02: the hand nearer the tip is the top hand, the lower hand is nearer the runner)`,
  },
  {
    key: 'carry split smooth',
    ok: (r) => {
      const a = r.filter((x) => x.phase === 'carry');
      return jumpSteps(a, 4).d <= JUMP60 && jumpSteps(a, 1).d <= JUMP60;
    },
    detail: `worst carry jump ${jump60Carry.d.toFixed(4)} m per 1/60 s (${jump240Carry.d.toFixed(4)} m/frame) at t ${jump60Carry.t.toFixed(2)} (want <= ${JUMP60.toFixed(3)} per 1/60 s)`,
  },
  {
    key: 'plant hand-over',
    ok: (r) => {
      const pole = r.filter((x) => x.phase !== 'carry' && x.held);
      return seamJump(r).d <= SEAM_MAX && jumpSteps(pole, 4).d <= JUMP60;
    },
    detail: `worst seat move across the hand-over ${seam.d.toFixed(4)} m (want <= ${SEAM_MAX.toFixed(2)}); worst held pole-stage jump ${jump60Pole.d.toFixed(4)} m per 1/60 s (want <= ${JUMP60.toFixed(3)})`,
  },
];

// ---- the zeroing mutants ---------------------------------------------------
type Mut = { key: string; label: string; run: (r: Row[]) => void };
const MUTS: Mut[] = [
  {
    key: 'grip width',
    label: 'hold a 0.24 m shoulder-width pair through the middle of the carry',
    run: (r) => {
      for (const x of r) if (x.t > 1.0 && x.t < 2.6) x.along = 0.24;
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
    key: 'carry split smooth',
    label: 'one 3 cm split jump in a single carry frame',
    run: (r) => {
      for (let i = 1; i < r.length; i++)
        if (r[i].phase === 'carry' && r[i - 1].phase === 'carry' && r[i].t > 2.0 && r[i - 1].t <= 2.0) r[i].along = r[i - 1].along + 0.03;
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
    key: 'grip width',
    label: 'collapse the pair to a clap for the last carry frames',
    run: (r) => {
      let lastCarry = -1;
      for (let i = 0; i < r.length; i++) if (r[i].phase === 'carry') lastCarry = i;
      for (let i = Math.max(0, lastCarry - 5); i < r.length; i++) r[i].along = 0.02;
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

console.log('\n=== W.91 GRIP FACTS ===');
for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.f.key.padEnd(18)} ${r.f.detail}`);
console.log('\n=== ZEROING MUTANTS ===');
for (const r of mres) {
  const also = r.broke.filter((k) => k !== r.m.key);
  console.log(`  ${r.caught ? 'caught ' : 'ESCAPED'} ${r.m.label}${also.length ? `  [also breaks: ${also.join(', ')}]` : ''}`);
}

const problems = [
  ...results.filter((r) => !r.ok).map((r) => `${r.f.key}: ${r.f.detail}`),
  ...mres.filter((r) => !r.caught).map((r) => `mutant escaped: ${r.m.label}`),
];
console.log(problems.length ? `\n=== GRIP PROBLEMS (${problems.length}) ===\n` + problems.map((p) => ` - ${p}`).join('\n') : '\n=== GRIP PROBLEMS (0) ===');
console.log(problems.length ? 'GRIPCHECK FAIL' : 'GRIPCHECK PASS');
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
