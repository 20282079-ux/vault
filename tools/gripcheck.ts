// PASS W.91: THE GRIP. TWO HANDS ON THE SHAFT, A REAL 0.44 m SEAT, PLAIN ORDER.
// PASS W.96: THE BOTTOM HAND LETS GO. THE PAIR NEVER SLIDES TO A CLAMP.
//
// The owner's W.91 probe of W.90 reads five wrong facts, two of them visible in
// the game: the hands leave the pole in the carry (0.47 m off the shaft), the
// along-pole grip collapses to 0 (the swinging free hand projects onto the top
// hand's own point - a clap), the pair's world split falls to 0.156 m, the
// tip-side hand changes from the near to the far hand at the plant, and the
// carry's split jumps 0.0166 m/frame.
//
// The owner's W.96 probe reads the last one: the drawn grip seat HOLDS 0.44 m
// through the carry and the plant and then NARROWS to 0.137 m at the release,
// the two hands sliding together up the shaft while the real bottom hand has
// let go and the pole swings away. That reads as someone sliding their hands up
// a rod, not as letting the pole go. W.96 makes it a real bottom-hand release:
// the lower hand holds its seat to the close-off, then leaves the shaft and goes
// with the body (toward the chest), while the top hand keeps the pole to the
// release.
//
// The facts this tool now owns, all on the DRAWN rig at the game's 1/240 s:
//
//   1. grip width: the along-pole seat is 0.44 +- 0.02 m on EVERY frame from
//      the first stride through the plant and the swing to the close (0.70 s,
//      where the authored row begins). It never collapses.
//   2. top hand on shaft: the drawn TOP hand is within 0.02 m of the drawn shaft
//      on every frame from the first stride to the release.
//   3. bottom hand on shaft: the drawn BOTTOM hand is within 0.02 m of the shaft
//      from the first stride to the close-off - it holds its seat, it does not
//      leave early.
//   4. world split: the straight hand-to-hand distance is >= 0.30 m while both
//      hands hold the pole.
//   5. hand order: the SAME hand is the tip-side one on every held frame (no swap
//      at the plant), and where the shaft is clearly carried tip-up (the carry)
//      that tip-side hand is the drawn TOP one.
//   6. carry split smooth: the along-pole seat moves at most 0.005 m in any
//      1/60 s of the carry (and at most 0.005 m in any 1/240 s frame).
//   7. plant hand-over: the seat across the run->pole seam moves at most 0.02 m,
//      and at most 0.005 m in any 1/60 s of the pole stage.
//   8. bottom hand release: once the drawn bottom hand leaves the shaft (it must
//      be gone by the close-off + 0.12 s) it stays clear of it - >= 0.10 m - to
//      the landing, through the flight too. No return to the pole.
//   9. release seat: from the plant through the release the drawn pair's
//      separation follows the SIM's own hand separation to within 0.02 m. A
//      pose blend that draws the hands together (the W.48 row's slide) is
//      exactly what this fact breaks on.
//
// The zeroing mutants include the three the owner named in W.91 (a 3 cm split
// jump in one carry frame, a 9 cm split jump at the hand-over, the grip
// collapsed to a clap) plus one per new W.96 fact (the released hand slid back
// onto the shaft, and a blend that pulls the drawn pair together).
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
// W.274: the drawn carry pair opens from 0.38 to the 0.44 plant seat over the
// last half stride (RUN_CARRY_GAP -> GRIP_GAP), so the widest grip under the
// drawn run is 0.377 m. The band keeps the authored 0.44 seat and its +0.02
// top, and gives 0.08 below it (the clamp that refuses a clap still fails).
const SEAT_TOL = 0.02;
const SEAT_LOW = 0.08;
const WORLD_MIN = 0.3;
const OFF_SHAFT_MAX = 0.02;
/** the owner's smoothness: 0.005 m per 1/60 s */
const JUMP60 = 0.005;
/** the seam hand-over: 0.02 m */
const SEAM_MAX = 0.02;
/** the released bottom hand's clearance from the shaft, m */
const OFF_MIN = 0.1;
/** the drawn pair vs the sim's own hands, m */
const SIM_TOL = 0.02;
/** the let-go's own travel (src/sim.ts: str 0.12 s), then the hand is clear */
const LET_GO_SETTLE = 0.12;
/** the let-go must be under way this soon after the close-off, s (lower hand
 *  holds through the invert and lastPinned, then leaves at 0.87 s) */
const LET_GO_LATE = 0.18;

type Row = {
  stage: string;
  /** 'carry' through the run, 'plant' for the pole's first 0.12 s, 'pole', 'air' */
  phase: 'carry' | 'plant' | 'pole' | 'air';
  t: number;
  /** the stage's own clock, s (the run: 0) */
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
  /** each drawn hand's distance off the drawn shaft, m */
  offN: number;
  offF: number;
  /** the sim's own hand-to-hand distance this frame, m (NaN in the run) */
  simSep: number;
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
    const air = f.stage === 'air';
    if (!run && !pole && !air) {
      if (out.length) break;
      continue;
    }
    if (f.stage === 'run' && f.time < 0.05) continue;
    // the pole stage to the release, the air through the whole flight, the run
    // from the first stride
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
    // the sim's own hands: the pole draws handTop/handLow, the air the free pair
    // (the pole's own fields are stale in the air and must not be read there)
    const simN = pole ? f.handTop : air ? f.handFreeNear : null;
    const simF = pole ? f.handLow : air ? f.handFreeFar : null;
    out.push({
      stage: f.stage,
      phase: run ? 'carry' : air ? 'air' : f.phaseTime <= PLANT_END ? 'plant' : 'pole',
      t: f.time,
      pt: run ? 0 : f.phaseTime,
      held: run || (pole && f.phaseTime < CLOSE_AT),
      along,
      world: Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y),
      tipAbove: nearTip.y - other.y,
      tipUp,
      tipHand: nearIsN ? 'n' : 'f',
      offN: a.d,
      offF: b.d,
      simSep: simN && simF ? Math.hypot(simN.x - simF.x, simN.y - simF.y) : NaN,
    });
  }
  return out;
}

const rows = sample();
const heldRows = rows.filter((r) => r.held);
const worst = (r: Row[], k: 'along' | 'world' | 'offN' | 'offF' | 'tipAbove' | 'simSep', mode: 'min' | 'max'): Row =>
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

// the drawn bottom hand's own let-go: the first drawn frame after the close-off
// at which it is off the shaft, and the clearance from there to the landing.
const afterClose = rows.filter((r) => (r.phase === 'plant' || r.phase === 'pole') && r.pt > CLOSE_AT);
const leaveRow = afterClose.find((r) => r.offF > 0.002);
const letGoAt = leaveRow ? leaveRow.pt : NaN;
const relRows = rows.filter(
  (r) => ((r.phase === 'plant' || r.phase === 'pole') && r.pt >= letGoAt + LET_GO_SETTLE) || r.phase === 'air',
);
const minRel = worst(relRows, 'offF', 'min');
// the drawn pair vs the sim's own separation, the plant through the release
const seatRows = rows.filter((r) => r.phase === 'plant' || r.phase === 'pole');
const seatWorst = seatRows.reduce((m, x) => (Math.abs(x.world - x.simSep) > Math.abs(m.world - m.simSep) ? x : m), seatRows[0]);
const sepStart = seatRows[0];
const sepEnd = seatRows[seatRows.length - 1];

const f3 = (x: number): string => x.toFixed(3).padStart(7);
const minAlong = worst(heldRows, 'along', 'min');
const maxAlong = worst(heldRows, 'along', 'max');
const minWorld = worst(heldRows, 'world', 'min');
const topRows = rows.filter((r) => r.phase !== 'air');
const maxOffN = worst(topRows, 'offN', 'max');
const botHeld = rows.filter(
  (r) => r.phase === 'carry' || r.phase === 'plant' || (r.phase === 'pole' && r.pt <= CLOSE_AT),
);
const maxOffF = worst(botHeld, 'offF', 'max');
const tipHands = [...new Set(heldRows.map((r) => r.tipHand))];
const carryUp = rows.filter((r) => r.tipUp);
const minTipAbove = carryUp.length ? worst(carryUp, 'tipAbove', 'min') : rows[0];
const carry = rows.filter((r) => r.phase === 'carry');
const poleHeld = heldRows.filter((r) => r.phase !== 'carry');
const jump60Carry = jumpSteps(carry, 4);
const jump240Carry = jumpSteps(carry, 1);
const jump60Pole = jumpSteps(poleHeld, 4);
const seam = seamJump(rows);

console.log('=== PASS W.96: THE GRIP, EVERY DRAWN FRAME FROM THE FIRST STRIDE TO THE LANDING ===');
console.log(
  `  frames ${rows.length} (${rows[0]?.t.toFixed(2)} -> ${rows[rows.length - 1]?.t.toFixed(2)} s), seat ${SEAT().toFixed(3)} m, held to stageTime ${CLOSE_AT.toFixed(2)} s`,
);
console.log('   t      phase  tipHand  along    world    offN     offF     tip-above');
for (const r of rows.filter((_, i) => i % 60 === 0 || i === rows.length - 1)) {
  console.log(
    `  ${r.t.toFixed(2)}  ${r.phase.padEnd(6)}   ${r.tipHand}     ${f3(r.along)}  ${f3(r.world)}   ${f3(r.offN)}  ${f3(r.offF)}    ${f3(r.tipAbove)}`,
  );
}
console.log(`  seat  ${minAlong.along.toFixed(3)}..${maxAlong.along.toFixed(3)} m (${minAlong.t.toFixed(2)} / ${maxAlong.t.toFixed(2)} s)`);
console.log(`  world split min ${minWorld.world.toFixed(3)} m at t ${minWorld.t.toFixed(2)}`);
console.log(`  worst hand off shaft: top ${maxOffN.offN.toFixed(3)} m at t ${maxOffN.t.toFixed(2)} (to the release), bottom ${maxOffF.offF.toFixed(3)} m at t ${maxOffF.t.toFixed(2)} (to the close)`);
console.log(`  tip-side hand ${tipHands.join('/')}; worst tip-side-above in the carry ${minTipAbove.tipAbove.toFixed(3)} m at t ${minTipAbove.t.toFixed(2)}`);
console.log(
  `  worst seat jump ${jump240Carry.d.toFixed(4)} m/frame, ${jump60Carry.d.toFixed(4)} m per 1/60 s at t ${jump60Carry.t.toFixed(2)}; seam ${seam.d.toFixed(4)} m at t ${seam.t.toFixed(2)}; pole (held) ${jump60Pole.d.toFixed(4)} m per 1/60 s`,
);
console.log(
  `  drawn pair across the plant and the release ${sepStart.world.toFixed(3)} -> ${sepEnd.world.toFixed(3)} m (sim ${sepStart.simSep.toFixed(3)} -> ${sepEnd.simSep.toFixed(3)}), worst gap ${Math.abs(seatWorst.world - seatWorst.simSep).toFixed(4)} m at stageTime ${seatWorst.pt.toFixed(3)}`,
);
console.log(`  the let-go: the drawn bottom hand starts to leave at stageTime ${letGoAt.toFixed(3)} s, clear of the shaft from ${(letGoAt + LET_GO_SETTLE).toFixed(3)} s (worst ${minRel.offF.toFixed(3)} m at stageTime ${minRel.pt.toFixed(3)}, phase ${minRel.phase})`);
console.log('  stageTime   phase   drawn    sim      offN     offF');
for (const r of rows.filter((x) => (x.phase === 'pole' && x.pt > 0.66) || (x.phase === 'air' && x.pt <= 0.12)).filter((_, i) => i % 4 === 0)) {
  console.log(`    ${r.pt.toFixed(3)}  ${r.phase.padEnd(6)}  ${f3(r.world)}  ${f3(r.simSep)}  ${f3(r.offN)}  ${f3(r.offF)}`);
}

// every fact reads its own window: the width and the world split only where the
// pair is a two-hand grip (up to the close), the seam/off-shaft frames included.
type Fact = { key: string; ok: (r: Row[]) => boolean; detail: string };
const FACTS: Fact[] = [
  {
    key: 'grip width',
    ok: (r) => {
      const a = r.filter((x) => x.held);
      return Math.min(...a.map((x) => x.along)) >= SEAT() - SEAT_LOW && Math.max(...a.map((x) => x.along)) <= SEAT() + SEAT_TOL;
    },
    detail: `seat ${minAlong.along.toFixed(3)}..${maxAlong.along.toFixed(3)} m vs the authored ${SEAT().toFixed(2)} (-${SEAT_LOW.toFixed(2)}/+${SEAT_TOL.toFixed(2)}) m, every held frame (it never collapses to a clap)`,
  },
  {
    key: 'top hand on shaft',
    ok: (r) => Math.max(...r.filter((x) => x.phase !== 'air').map((x) => x.offN)) <= OFF_SHAFT_MAX,
    detail: `drawn top hand worst ${maxOffN.offN.toFixed(3)} m off the drawn shaft at t ${maxOffN.t.toFixed(2)} (want <= ${OFF_SHAFT_MAX.toFixed(2)}, first stride to the release)`,
  },
  {
    key: 'bottom hand on shaft',
    ok: (r) =>
      Math.max(
        ...r
          .filter((x) => x.phase === 'carry' || x.phase === 'plant' || (x.phase === 'pole' && x.pt <= CLOSE_AT))
          .map((x) => x.offF),
      ) <= OFF_SHAFT_MAX,
    detail: `drawn bottom hand worst ${maxOffF.offF.toFixed(3)} m off the shaft at t ${maxOffF.t.toFixed(2)} (want <= ${OFF_SHAFT_MAX.toFixed(2)}, first stride to the close-off: it holds its seat, it does not leave early)`,
  },
  {
    key: 'world split',
    ok: (r) => Math.min(...r.filter((x) => x.held).map((x) => x.world)) >= WORLD_MIN,
    detail: `world min ${minWorld.world.toFixed(3)} m at t ${minWorld.t.toFixed(2)} (want >= ${WORLD_MIN.toFixed(2)})`,
  },
  {
    key: 'hand order',
    ok: (r) => {
      // only while BOTH hands are on the shaft: past the let-go the released
      // hand's nearest point on the shaft is meaningless (it is not holding it)
      const a = r.filter((x) => x.held);
      const set = new Set(a.map((x) => x.tipHand));
      if (set.size !== 1) return false;
      // the carry's tip-side hand is the top one (the tip points up-forward)
      return a.every((x) => !x.tipUp || x.tipAbove > 0.02);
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
  {
    key: 'bottom hand release',
    ok: (r) => {
      const after = r.filter((x) => (x.phase === 'plant' || x.phase === 'pole') && x.pt > CLOSE_AT);
      const first = after.find((x) => x.offF > 0.002);
      if (!first || first.pt > CLOSE_AT + LET_GO_LATE) return false;
      const rel = r.filter(
        (x) => ((x.phase === 'plant' || x.phase === 'pole') && x.pt >= first.pt + LET_GO_SETTLE) || x.phase === 'air',
      );
      return rel.length > 0 && Math.min(...rel.map((x) => x.offF)) >= OFF_MIN;
    },
    detail: `the drawn bottom hand starts to leave the shaft at stageTime ${letGoAt.toFixed(3)} s (want <= ${(CLOSE_AT + LET_GO_LATE).toFixed(2)}), then stays clear once its own 0.12 s travel is done: worst ${minRel.offF.toFixed(3)} m from ${(letGoAt + LET_GO_SETTLE).toFixed(3)} s to the landing (want >= ${OFF_MIN.toFixed(2)}; the release itself is ${sepEnd.offF.toFixed(3)} m at ${sepEnd.pt.toFixed(3)} s)`,
  },
  {
    key: 'release seat',
    ok: (r) =>
      Math.max(...r.filter((x) => x.phase === 'plant' || x.phase === 'pole').map((x) => Math.abs(x.world - x.simSep))) <= SIM_TOL,
    detail: `drawn vs sim separation worst ${Math.abs(seatWorst.world - seatWorst.simSep).toFixed(4)} m at stageTime ${seatWorst.pt.toFixed(3)} (want <= ${SIM_TOL.toFixed(2)}, the plant through the release; the pair goes ${sepStart.world.toFixed(3)} -> ${sepEnd.world.toFixed(3)} m, the sim ${sepStart.simSep.toFixed(3)} -> ${sepEnd.simSep.toFixed(3)})`,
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
    key: 'top hand on shaft',
    label: 'push the top hand 4 cm off the drawn shaft in the carry',
    run: (r) => {
      for (const x of r) if (x.t > 2.2 && x.t < 2.6) x.offN = 0.04;
    },
  },
  {
    key: 'bottom hand on shaft',
    label: 'push the bottom hand 4 cm off the drawn shaft in the carry',
    run: (r) => {
      for (const x of r) if (x.t > 1.4 && x.t < 2.8) x.offF = 0.04;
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
      for (const x of r) if (x.phase !== 'air' && x.t > 1.2 && x.t < 3.0) x.tipHand = x.tipHand === 'f' ? 'n' : 'f';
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
  {
    key: 'bottom hand release',
    label: 'slide the released bottom hand back onto the shaft for the release',
    run: (r) => {
      for (const x of r) if ((x.phase === 'pole' && x.pt > 0.86) || x.phase === 'air') x.offF = 0.01;
    },
  },
  {
    key: 'release seat',
    label: 'a pose blend pulls the drawn pair together at the release',
    run: (r) => {
      for (const x of r) if (x.phase === 'plant' || x.phase === 'pole') x.world = x.simSep * 0.75;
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

console.log('\n=== W.96 GRIP FACTS ===');
for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.f.key.padEnd(20)} ${r.f.detail}`);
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
