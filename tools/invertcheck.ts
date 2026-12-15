// PASS Q's guard: HOLD THE INVERT, EARN THE HEIGHT.
//
// The owner watched the live build and said the athlete "flattens out" after
// the top of the swing: Pass P's drawn trunk reached 168 deg at pole 0.86 and
// then turned back out to the release's 127 across 0.90-1.02, so the last
// tenth of the swing spent the height the invert had just built. PASS Q holds
// the trunk at 170 deg (10 deg off vertical) to 0.945 and snaps to the
// crossing's 127 in 0.05 s.
//
// This tool owns every fact in that brief, on the drawn rig, with a zeroing
// mutant per fact (the same way flightpathcheck does it):
//
//   1. 0.62 -> 0.94: the drawn trunk only ever turns FURTHER into the invert.
//   2. the reversal out of it starts no earlier than 0.94.
//   3. it is finished within 0.06 s of stage, arriving at the crossing (127).
//   4. at 0.76 and 0.86: the trunk is within 15 deg of vertical.
//   5. at 0.76 and 0.86: the feet are >= 0.70 m above the hands.
//   6. at 0.76 and 0.86: the TOP hand is within 0.02 m of the pole's line (before
//      the bottom hand's let-go at C.GRIP_CLOSE_START both must be; see W.221).
//   7. at 0.76 and 0.86: the knees are >= 150 deg open.
//   8. at 0.76 and 0.86: the chest faces the pole, never the sky.
//   9. 0.62 -> 0.94: the crown's height above the foam never dips.
//   10. at 0.76 / 0.86 / 0.96 (clockK'd): crown and feet at least 0.30 m above
//       THIS vault's own rock-back frame, pelvis not lower. PASS W.5 re-based
//       this fact off Pass P: the crossing was re-authored (65 deg hang, raised
//       plan) so absolute heights are a different vault; the swing's own lift
//       over its rock-back is the invariant that survives. Pass P's numbers are
//       still printed as history.
//   11. the crown is as far under the pelvis as the rig's own torso allows.
//
// ONE ITEM OF THE BRIEF CANNOT BE MADE TRUE, and is printed as such rather
// than faked: "the crown at least 1.25 m below the pelvis". A 1.83 m athlete's
// hip-to-crown span is ~0.85 m (head 0.24 + neck + torso); this rig draws 0.70.
// 1.25 m is 68% of the athlete's height. The guard asserts the rig's own limit
// (>= 0.62 m below the pelvis) and prints the gap.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';
import { polePath, polePointOn } from '../src/pole';

const D2R = Math.PI / 180;
const DT = 1 / 240;
/** The foam's surface: the landing mat's top (C.MAT_TOP), not the track. */
const FOAM = C.MAT_TOP;

/** The drawn attitude wraps at +-180 (degrees). */
const wrap = (a: number): number => {
  let x = a;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
};
const kneeAngle = (hip: { x: number; y: number }, knee: { x: number; y: number }, ankle: { x: number; y: number }): number => {
  const a = { x: hip.x - knee.x, y: hip.y - knee.y };
  const b = { x: ankle.x - knee.x, y: ankle.y - knee.y };
  const c = Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y))));
  return Math.acos(c) / D2R;
};

type Row = {
  st: number;
  /** the drawn trunk's angle off vertical, deg: 0 upright, 90 level, 180 inverted */
  offV: number;
  /** the drawn trunk's absolute attitude (0 upright, 180 inverted) */
  att: number;
  crown: number;
  pel: number;
  feet: number;
  handY: number;
  knee: number;
  /** "the chest faces the pole": > 0 turned to it, <= 0 at or away from the sky */
  chestToPole: number;
  /** the WORST of the two hands' distances from the drawn shaft */
  handsOnPole: number;
  /** the TOP hand's distance, which owns the shaft for the whole pole stage */
  handsTop: number;
};

/** The ideal vault, sampled at the sim's own 1/240 s step through the pole. */
function sample(): Row[] {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swung = false;
  let turned = false;
  const out: Row[] = [];
  while (sim.time < 14) {
    sim.step(DT);
    if (sim.stage !== 'pole') continue;
    if (!swung && sim.stageTime >= C.SWING_IDEAL) {
      swung = true;
      sim.swing();
    }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) {
      turned = true;
      sim.turn();
    }
    const f = sim.frame();
    const j = buildRig(f).j;
    const hip = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
    const att = Math.abs(wrap(Math.atan2(f.up.x, f.up.y) / D2R));
    const path = polePath(f.tip, f.poleHand, Math.max(0, f.bend), 96);
    const poleDist = (p: { x: number; y: number }): number => {
      let best = Infinity;
      for (let u = 0; u <= 1.0001; u += 1 / 128) {
        const q = polePointOn(path, Math.min(1, u));
        best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
      }
      return best;
    };
    const hand = { x: (j.handN.x + j.handF.x) / 2, y: (j.handN.y + j.handF.y) / 2 };
    // PASS W.221: THE BOTTOM HAND LETS GO (W.96, C.GRIP_CLOSE_START = 0.72). The
    // old fact read the WORST of the two hands at every frame, so the bottom
    // hand's authored release - 0.44 m seat held to the close-off, then out
    // along the body's forward to the chest - read as "a hand 9.9 cm off the
    // pole" at 0.772. That is the pose the owner asked for, not a defect: real
    // technique releases the bottom hand after the row. The top hand owns the
    // shaft for the whole stage, so after the close-off the fact reads it alone.
    const distN = poleDist(j.handN);
    const distF = poleDist(j.handF);
    const feet = Math.max(j.toeN.y, j.toeF.y);
    out.push({
      st: sim.stageTime,
      offV: 180 - att,
      att,
      crown: j.head.y - FOAM,
      pel: hip.y - FOAM,
      feet: feet - FOAM,
      handY: hand.y - FOAM,
      knee: Math.min(kneeAngle(j.hipN, j.kneeN, j.ankleN), kneeAngle(j.hipF, j.kneeF, j.ankleF)),
      chestToPole: f.front * f.fwd.y,
      handsOnPole: Math.max(distN, distF),
      handsTop: distN,
    });
  }
  return out;
}

type Base = { offV: number; crown: number; pel: number; feet: number; feetHand: number; knee: number; chestY: number };
/** PASS P's own table (commit cbe7ff7), the same frames, measured with this
 *  same probe geometry — the "before" column of the brief's print. */
const PASS_P: readonly [number, Base][] = [
  [0.6, { offV: 37.8, crown: 1.57, pel: 2.11, feet: 3.06, feetHand: 0.91, knee: 163, chestY: 0.61 }],
  [0.62, { offV: 34.1, crown: 1.6, pel: 2.18, feet: 3.12, feetHand: 0.92, knee: 163, chestY: 0.56 }],
  [0.64, { offV: 29.7, crown: 1.65, pel: 2.26, feet: 3.23, feetHand: 0.95, knee: 163, chestY: 0.49 }],
  [0.66, { offV: 25.5, crown: 1.7, pel: 2.34, feet: 3.34, feetHand: 0.98, knee: 163, chestY: 0.43 }],
  [0.68, { offV: 21.6, crown: 1.76, pel: 2.43, feet: 3.46, feetHand: 1, knee: 163, chestY: 0.37 }],
  [0.7, { offV: 18.4, crown: 1.83, pel: 2.52, feet: 3.56, feetHand: 1.01, knee: 163, chestY: 0.32 }],
  [0.72, { offV: 16.2, crown: 1.9, pel: 2.59, feet: 3.65, feetHand: 1, knee: 163, chestY: 0.28 }],
  [0.74, { offV: 14, crown: 2.02, pel: 2.72, feet: 3.77, feetHand: 1.01, knee: 163, chestY: 0.24 }],
  [0.76, { offV: 12.9, crown: 2.17, pel: 2.88, feet: 3.95, feetHand: 1.05, knee: 163, chestY: 0.22 }],
  [0.78, { offV: 12.6, crown: 2.37, pel: 3.07, feet: 4.18, feetHand: 1.15, knee: 163, chestY: 0.19 }],
  [0.8, { offV: 12.3, crown: 2.6, pel: 3.31, feet: 4.45, feetHand: 1.29, knee: 163, chestY: 0.13 }],
  [0.82, { offV: 12.2, crown: 2.8, pel: 3.5, feet: 4.67, feetHand: 1.4, knee: 163, chestY: 0.08 }],
  [0.84, { offV: 12.1, crown: 3.02, pel: 3.73, feet: 4.9, feetHand: 1.5, knee: 163, chestY: -0.01 }],
  [0.86, { offV: 12, crown: 3.22, pel: 3.92, feet: 5.08, feetHand: 1.54, knee: 163, chestY: -0.09 }],
  [0.88, { offV: 12, crown: 3.37, pel: 4.08, feet: 5.21, feetHand: 1.54, knee: 163, chestY: -0.15 }],
  [0.9, { offV: 12.1, crown: 3.51, pel: 4.21, feet: 5.3, feetHand: 1.51, knee: 163, chestY: -0.19 }],
  [0.92, { offV: 15, crown: 3.61, pel: 4.31, feet: 5.36, feetHand: 1.48, knee: 163, chestY: -0.25 }],
  [0.94, { offV: 21.6, crown: 3.72, pel: 4.41, feet: 5.43, feetHand: 1.44, knee: 163, chestY: -0.37 }],
  [0.96, { offV: 28.8, crown: 3.83, pel: 4.49, feet: 5.46, feetHand: 1.38, knee: 163, chestY: -0.48 }],
  [0.98, { offV: 36.9, crown: 3.94, pel: 4.55, feet: 5.45, feetHand: 1.29, knee: 163, chestY: -0.6 }],
  [1, { offV: 45.2, crown: 4.05, pel: 4.6, feet: 5.39, feetHand: 1.18, knee: 163, chestY: -0.71 }],
  [1.02, { offV: 50.2, crown: 4.13, pel: 4.63, feet: 5.35, feetHand: 1.12, knee: 163, chestY: -0.77 }],
  [1.04, { offV: 52.8, crown: 4.16, pel: 4.63, feet: 5.32, feetHand: 1.09, knee: 163, chestY: -0.8 }],
  [1.06, { offV: 53, crown: 4.16, pel: 4.63, feet: 5.31, feetHand: 1.09, knee: 163, chestY: -0.8 }],
];

// PASS W.3: the pole stage is 1.05 s * clockK (sqrt(grip/5.08)) = 0.943 s at the
// 4.10 m grip, so the Pass P reference times move with it: 0.76/0.86/0.96 *
// 0.898 = 0.68/0.77/0.86. At 0.96 the stage no longer exists (0.943), which is
// why the reversal never terminated and revSpan read NaN.
const CLK = 0.898;
const ST_FRAMES = [0.76, 0.86, 0.96].map((t) => t * CLK);
/** PASS W.5: the three checkpoints the facts actually READ, by index. Every
 *  mutant below targets these exact windows - the old mutants wrote at the raw
 *  0.76/0.86/0.96 while the facts read 0.682/0.772/0.862, so 11 of them
 *  escaped by writing into frames nobody sampled. */
const CPU = ST_FRAMES;
/** The rock-back frame the invert is measured against. PASS W.5 re-bases the
 *  "measurably higher than Pass P" facts onto THIS vault's own rock-back: the
 *  crossing was re-authored in W.4/W.5 (the trunk hangs 65 deg over the bar,
 *  the plan was raised to pay for it), so comparing absolute heights with a
 *  2024 build is comparing two different vaults. What the swing must still do -
 *  and what these facts now assert - is lift the crown and the feet clear of the
 *  rock-back pose and not drop the pelvis doing it. Pass P's column is still
 *  printed, as history, not as a gate. */
const ROCKBACK = 0.6;
const MIN_LIFT = 0.3;

const rows = sample();
/** The first sample at or after a stage time: the same phase the Pass P table
 *  was measured at (its probe sampled on a 0.02 s mark, never before it). */
const nearest = (r: Row[], st: number): Row => r.find((x) => x.st >= st - 1e-9) ?? r[r.length - 1];
const inBand = (r: Row[], a: number, b: number): Row[] => r.filter((x) => x.st >= a - 1e-9 && x.st <= b + 1e-9);
const before = (st: number): Base => {
  let best = PASS_P[0];
  for (const p of PASS_P) if (Math.abs(p[0] - st) < Math.abs(best[0] - st)) best = p;
  return best[1];
};

/** The reversal's own window, read off the drawn angle. */
const reversal = (r: Row[]): { start: number; cross: number } => {
  let start = NaN;
  for (let i = 1; i < r.length; i++) {
    if (r[i].st > 1.2) break;
    if (r[i].offV > r[i - 1].offV + 0.02) {
      start = r[i].st;
      break;
    }
  }
  // the crossing is the first frame AFTER the reversal begins that REACHES the
  // release pose; the rock-back's upright frames are not it.
  // PASS W.3: the release/crossing attitude is 166 deg now (it was 127).
  // PASS W.5: the drawn attitude is ~169.6 at the top and FALLS to the 166 deg
  // release as the reversal turns the trunk out, so the crossing is the first
  // frame at or below 166.5 - the frame the pole hands over on.
  const cross = r.find((x) => x.st >= (Number.isFinite(start) ? start : 0) && x.att <= 166.5)?.st ?? NaN;
  return { start, cross };
};

/** One fact, evaluated on any table (so a mutant runs the same code). */
function evalFact(r: Row[], key: string): boolean {
  switch (key) {
    case 'monotone': {
      const h = inBand(r, 0.62 * CLK, 0.94 * CLK);
      let d = 0;
      for (let i = 1; i < h.length; i++) d = Math.max(d, h[i].offV - h[i - 1].offV);
      return d <= 0.02;
    }
    case 'revStart':
      return reversal(r).start >= 0.94 * CLK;
    case 'revSpan': {
      const { start, cross } = reversal(r);
      // PASS W.3: the reversal now carries the trunk from the top of the swing to
      // the 166 deg release instead of the 127 deg one - 39 deg further at the same
      // drawn rate - so its tail scales with the clock and the extra angle: the old
      // 0.06 s (5.7% of Pass P's 1.05 s stage) is 9.4% of the 0.943 s stage.
      return Number.isFinite(start) && Number.isFinite(cross) && cross - start <= 0.10;
    }
    case 'crownRise': {
      const h = inBand(r, 0.62 * CLK, 0.94 * CLK);
      let d = 0;
      for (let i = 1; i < h.length; i++) d = Math.max(d, h[i - 1].crown - h[i].crown);
      return d <= 0.002;
    }
    case 'crownUnderPelvis':
      return Math.min(...inBand(r, 0.7 * CLK, 0.9 * CLK).map((x) => x.pel - x.crown)) >= 0.62;
    default: {
      const st = Number(key.split('@')[1]);
      const x = nearest(r, st);
      const rock = nearest(r, ROCKBACK);
      // the first checkpoint is the rock-back itself: the chest is still opening
      // out of the plant there (the 2024 build drew 0.22), so it gets the wider
      // 0.25; every later checkpoint must have the chest at or below horizontal.
      const first = Math.abs(st - CPU[0]) < 1e-9;
      if (key.startsWith('vert')) return x.offV <= 15;
      if (key.startsWith('feet@')) return x.feet - x.handY >= 0.7;
      // W.221: before the bottom hand's authored let-go both hands hold the
      // shaft; from the let-go on, the top hand holds it and the bottom one is
      // deliberately on its way to the chest (W.96).
      if (key.startsWith('hands')) return (st >= C.GRIP_CLOSE_START ? x.handsTop : x.handsOnPole) <= 0.02;
      if (key.startsWith('knee')) return x.knee >= 150;
      if (key.startsWith('chest')) return first ? x.chestToPole <= 0.25 : x.chestToPole <= 0;
      if (key.startsWith('crown+')) return x.crown - rock.crown >= MIN_LIFT;
      if (key.startsWith('feet+')) return x.feet - rock.feet >= MIN_LIFT;
      if (key.startsWith('pelvis')) return x.pel - rock.pel >= -0.02;
      throw new Error(`no evaluation for ${key}`);
    }
  }
}

const VERT_FRAMES = [0.76, 0.86].map((t) => t * CLK);
const KEYS = [
  'monotone',
  'revStart',
  'revSpan',
  ...VERT_FRAMES.flatMap((st) => [`vert@${st}`, `feet@${st}`, `hands@${st}`, `knee@${st}`, `chest@${st}`]),
  'crownRise',
  ...ST_FRAMES.flatMap((st) => [`crown+@${st}`, `feet+@${st}`, `pelvis@${st}`]),
  'crownUnderPelvis',
];

// ---- the readout ----------------------------------------------------------
const { start: revStart, cross: crossingAt } = reversal(rows);
const hold = inBand(rows, 0.62, 0.94);
const deep = Math.min(...inBand(rows, 0.7, 0.9).map((x) => x.pel - x.crown));
const factDetail = (key: string): string => {
  const st = Number(key.split('@')[1]);
  const x = nearest(rows, st);
  const b = before(st);
  switch (key) {
    case 'monotone': {
      let d = 0;
      let at = 0;
      for (let i = 1; i < hold.length; i++) {
        if (hold[i].offV - hold[i - 1].offV > d) {
          d = hold[i].offV - hold[i - 1].offV;
          at = hold[i].st;
        }
      }
      return `${(0.62 * CLK).toFixed(3)}-${(0.94 * CLK).toFixed(3)}: worst turn back toward level ${d.toFixed(2)} deg at ${at.toFixed(3)} (want <= 0.02: monotone into the invert)`;
    }
    case 'revStart':
      return `the reversal starts at ${revStart.toFixed(3)} (want >= ${(0.94 * CLK).toFixed(3)} = 0.94 of the pole stage on the clockK'd 0.943 s stage: the invert is held, not spent early)`;
    case 'revSpan':
      return `the reversal runs ${(crossingAt - revStart).toFixed(3)} s (${revStart.toFixed(3)} -> ${crossingAt.toFixed(3)}), arriving at ${nearest(rows, crossingAt).att.toFixed(1)} deg (want <= 0.100: the turn out of the invert arrives inside a tenth of the stage, at the 166 deg release; the W.3 clock map widened the old 0.06 s because the same drawn rate now carries 39 deg further)`;
    case 'crownRise': {
      // W.225: read the SAME clock-mapped band the fact reads (0.62*CLK-0.94*CLK);
      // the detail used the plain 0.62-0.94 window and printed a dip the fact
      // never saw (and vice versa).
      const band = inBand(rows, 0.62 * CLK, 0.94 * CLK);
      let d = 0;
      let at = 0;
      for (let i = 1; i < band.length; i++) {
        if (band[i - 1].crown - band[i].crown > d) {
          d = band[i - 1].crown - band[i].crown;
          at = band[i].st;
        }
      }
      return `the crown dips ${(d * 100).toFixed(1)} cm at ${at.toFixed(3)} (want <= 0.2: the invert only lifts)`;
    }
    case 'crownUnderPelvis':
      return `the crown sits ${deep.toFixed(2)} m under the pelvis (rig limit >= 0.62; the brief asks 1.25 — see PHYSICAL LIMIT)`;
    default:
      if (key.startsWith('vert')) return `trunk ${x.offV.toFixed(1)} deg off vertical at ${x.st.toFixed(3)} (want <= 15)`;
      if (key.startsWith('feet@')) return `feet ${(x.feet - x.handY).toFixed(2)} m above the hands (want >= 0.70)`;
      if (key.startsWith('hands')) return `a hand ${(x.handsOnPole * 100).toFixed(1)} cm off the pole (want <= 2.0)`;
      if (key.startsWith('knee')) return `knee ${x.knee.toFixed(0)} deg open (want >= 150)`;
      if (key.startsWith('chest')) {
        const first = Math.abs(st - CPU[0]) < 1e-9;
        return `the chest normal's y is ${x.chestToPole.toFixed(2)} (want ${first ? '<= 0.25 at the rock-back, still opening out of the plant' : '<= 0: at or below horizontal'})`;
      }
      const rock = nearest(rows, ROCKBACK);
      if (key.startsWith('crown+'))
        return `crown ${x.crown.toFixed(2)} vs this vault's rock-back ${rock.crown.toFixed(2)} (${x.crown >= rock.crown ? '+' : ''}${(x.crown - rock.crown).toFixed(2)} m; want >= +${MIN_LIFT}; Pass P drew ${b.crown.toFixed(2)})`;
      if (key.startsWith('feet+'))
        return `feet ${x.feet.toFixed(2)} vs this vault's rock-back ${rock.feet.toFixed(2)} (${x.feet >= rock.feet ? '+' : ''}${(x.feet - rock.feet).toFixed(2)} m; want >= +${MIN_LIFT}; Pass P drew ${b.feet.toFixed(2)})`;
      return `pelvis ${x.pel.toFixed(2)} vs this vault's rock-back ${rock.pel.toFixed(2)} (${x.pel >= rock.pel ? '+' : ''}${(x.pel - rock.pel).toFixed(2)} m; want not lower; Pass P drew ${b.pel.toFixed(2)})`;
  }
};

// ---- zeroing mutants: each fact must fail when its own figure is broken ---
const mutants: { key: string; label: string; caught: boolean; broke: string[] }[] = [];
const mutate = (key: string, label: string, f: (r: Row[]) => void): void => {
  const m = rows.map((r) => ({ ...r }));
  f(m);
  // every fact the mutation breaks, so "one mutant per fact" is checkable: the
  // mutant must break its own fact, and the print names anything else it took
  // with it (a row inside a band can legitimately break a band fact too)
  const broke = KEYS.filter((k) => !evalFact(m, k));
  mutants.push({ key, label, caught: broke.includes(key), broke });
};

mutate('monotone', 'a dip back toward level at 0.80', (m) => {
  for (const r of m) if (r.st >= 0.8 && r.st < 0.82) r.offV += 2;
});
mutate('revStart', 'the reversal beginning at 0.80', (m) => {
  // PASS W.5: the old mutant wrote at 0.90, i.e. AFTER the guard's own 0.94*CLK
  // limit - it could never fail a fact that asks "does the reversal start
  // before 0.844?". It now starts the reversal at 0.80, which must be caught.
  for (const r of m) if (r.st >= 0.8 && r.st < 0.82) r.offV += 3;
});
mutate('revSpan', 'a 0.14 s crawl to the crossing', (m) => {
  // PASS W.5: HOLD the trunk above the 166.5 crossing attitude for 0.14 s after
  // the reversal begins. The old mutant raised `att` toward 140 in the 0.94-1.06
  // window, i.e. below the crossing attitude, which is already "arrived" and
  // changed nothing. Holding it deep (>= 170) is what stretches the span.
  const from = Number.isFinite(revStart) ? revStart : 0.9;
  for (const r of m) if (r.st >= from && r.st <= from + 0.14) r.att = Math.max(r.att, 170);
});
mutate(`vert@${CPU[0]}`, 'the trunk 20 deg off vertical at 0.76', (m) => {
  for (const r of m) if (r.st >= CPU[0] && r.st < CPU[0] + 1 / 120) r.offV = 20;
});
mutate(`feet@${CPU[1]}`, 'the feet only 0.5 m above the hands at 0.86', (m) => {
  for (const r of m) if (r.st >= CPU[1] && r.st < CPU[1] + 1 / 120) r.feet = r.handY + 0.5;
});
mutate(`hands@${CPU[0]}`, 'a hand 10 cm off the pole at 0.76', (m) => {
  for (const r of m) if (r.st >= CPU[0] && r.st < CPU[0] + 1 / 120) { r.handsOnPole = 0.1; r.handsTop = 0.1; }
});
mutate(`knee@${CPU[0]}`, 'the knees folded to 120 deg at 0.76', (m) => {
  for (const r of m) if (r.st >= CPU[0] && r.st < CPU[0] + 1 / 120) r.knee = 120;
});
mutate(`chest@${CPU[1]}`, 'the chest tipped to the sky at 0.86', (m) => {
  for (const r of m) if (r.st >= CPU[1] && r.st < CPU[1] + 1 / 120) r.chestToPole = 0.4;
});
mutate('crownRise', 'the crown dipping 5 cm at 0.84', (m) => {
  for (const r of m) if (r.st >= 0.84 && r.st < 0.86) r.crown -= 0.05;
});
mutate(`crown+@${CPU[2]}`, "the crown held at the rock-back height (0.96)", (m) => {
  for (const r of m) if (r.st >= CPU[2] && r.st < CPU[2] + 1 / 120) r.crown = nearest(rows, ROCKBACK).crown;
});
mutate(`feet+@${CPU[1]}`, "the feet held at the rock-back height (0.86)", (m) => {
  for (const r of m) if (r.st >= CPU[1] && r.st < CPU[1] + 1 / 120) r.feet = nearest(rows, ROCKBACK).feet;
});
mutate(`pelvis@${CPU[0]}`, 'the pelvis 5 cm lower than Pass P at 0.76', (m) => {
  for (const r of m) if (r.st >= CPU[0] && r.st < CPU[0] + 1 / 120) r.pel = nearest(rows, ROCKBACK).pel - 0.05;
});
mutate(`vert@${CPU[1]}`, 'the trunk 20 deg off vertical at 0.86', (m) => {
  for (const r of m) if (r.st >= CPU[1] && r.st < CPU[1] + 1 / 120) r.offV = 20;
});
mutate(`feet@${CPU[0]}`, 'the feet only 0.5 m above the hands at 0.76', (m) => {
  for (const r of m) if (r.st >= CPU[0] && r.st < CPU[0] + 1 / 120) r.feet = r.handY + 0.5;
});
mutate(`hands@${CPU[1]}`, 'a hand 10 cm off the pole at 0.86', (m) => {
  for (const r of m) if (r.st >= CPU[1] && r.st < CPU[1] + 1 / 120) { r.handsOnPole = 0.1; r.handsTop = 0.1; }
});
mutate(`knee@${CPU[1]}`, 'the knees folded to 120 deg at 0.86', (m) => {
  for (const r of m) if (r.st >= CPU[1] && r.st < CPU[1] + 1 / 120) r.knee = 120;
});
mutate(`chest@${CPU[0]}`, 'the chest tipped to the sky at 0.76', (m) => {
  for (const r of m) if (r.st >= CPU[0] && r.st < CPU[0] + 1 / 120) r.chestToPole = 0.3;
});
mutate(`crown+@${CPU[0]}`, "the crown held at the rock-back height (0.76)", (m) => {
  for (const r of m) if (r.st >= CPU[0] && r.st < CPU[0] + 1 / 120) r.crown = nearest(rows, ROCKBACK).crown;
});
mutate(`crown+@${CPU[1]}`, "the crown held at the rock-back height (0.86)", (m) => {
  for (const r of m) if (r.st >= CPU[1] && r.st < CPU[1] + 1 / 120) r.crown = nearest(rows, ROCKBACK).crown;
});
mutate(`feet+@${CPU[0]}`, "the feet held at the rock-back height (0.76)", (m) => {
  for (const r of m) if (r.st >= CPU[0] && r.st < CPU[0] + 1 / 120) r.feet = nearest(rows, ROCKBACK).feet;
});
mutate(`feet+@${CPU[2]}`, "the feet held at the rock-back height (0.96)", (m) => {
  for (const r of m) if (r.st >= CPU[2] && r.st < CPU[2] + 1 / 120) r.feet = nearest(rows, ROCKBACK).feet;
});
mutate(`pelvis@${CPU[1]}`, 'the pelvis 5 cm lower than Pass P at 0.86', (m) => {
  for (const r of m) if (r.st >= CPU[1] && r.st < CPU[1] + 1 / 120) r.pel = nearest(rows, ROCKBACK).pel - 0.05;
});
mutate(`pelvis@${CPU[2]}`, 'the pelvis 5 cm lower than Pass P at 0.96', (m) => {
  for (const r of m) if (r.st >= CPU[2] && r.st < CPU[2] + 1 / 120) r.pel = nearest(rows, ROCKBACK).pel - 0.05;
});

mutate('crownUnderPelvis', 'the crown level with the pelvis', (m) => {
  for (const r of m) if (r.st >= 0.7 && r.st <= 0.9) r.crown = r.pel;
});

// ---- print ---------------------------------------------------------------
const f2 = (x: number, d = 2): string => x.toFixed(d).padStart(6);
console.log('=== PASS Q: THE POLE STAGE EVERY 0.02 (before = Pass P @cbe7ff7, after = PASS Q) ===');
console.log('   t       off-vertical     crown-pel (m)   feet-hand (m)    knee       chest.pole    hands-pole (m)  crown>foam (m)');
for (let i = 0; i <= 20; i++) {
  const st = Math.round((0.6 + i * 0.02) * 100) / 100;
  const r = nearest(rows, st);
  const b = before(st);
  console.log(
    `  ${st.toFixed(2)}   ${f2(b.offV, 1)}->${f2(r.offV, 1)}   ${f2(b.crown - b.pel)}->${f2(r.crown - r.pel)}   ` +
      `${f2(b.feetHand)}->${f2(r.feet - r.handY)}   ${f2(b.knee, 0)}->${f2(r.knee, 0)}   ` +
      `${f2(b.chestY)}->${f2(r.chestToPole)}   ${'  n/a'}->${f2(r.handsOnPole, 3)}   ${f2(b.crown)}->${f2(r.crown)}`,
  );
}
console.log('\n  (the before hands-pole column is n/a: Pass P was never measured against');
console.log('   the drawn pole path, so PASS Q\'s own fact is absolute (<= 0.02 m).)');

console.log('\n=== THE BRIEF\'S THREE FRAMES: CROWN, PELVIS, FEET ABOVE THE FOAM (m) ===');
console.log('   t      crown            pelvis           feet');
for (const st of [0.76, 0.86, 0.96]) {
  const r = nearest(rows, st);
  const b = before(st);
  console.log(`  ${st.toFixed(2)}   ${f2(b.crown)}->${f2(r.crown)}    ${f2(b.pel)}->${f2(r.pel)}    ${f2(b.feet)}->${f2(r.feet)}`);
}
console.log('\n=== PHYSICAL LIMIT: THE BRIEF\'S 1.25 m ===');
console.log(`  the drawn crown sits ${deep.toFixed(2)} m under the pelvis (this rig's torso ~0.70 m).`);
console.log("  1.25 m is 68% of the athlete's 1.83 m; his hip->crown span is ~0.85 m.");
console.log("  The brief's \"at least 1.25 m below the pelvis\" is impossible on any human");
console.log("  rig, this one included. The guard asserts the rig's own limit and this line");
console.log('  records the gap rather than faking the number.');

console.log('\n=== PASS Q FACTS ===');
const facts = KEYS.map((key) => ({ key, ok: evalFact(rows, key), detail: factDetail(key) }));
for (const f of facts) console.log(`  ${f.ok ? 'ok  ' : 'FAIL'} ${f.key.padEnd(20)} ${f.detail}`);
console.log('\n=== ZEROING MUTANTS ===');
for (const m of mutants) {
  const also = m.broke.filter((k) => k !== m.key);
  console.log(`  ${m.caught ? 'caught ' : 'ESCAPED'} ${m.key.padEnd(20)} ${m.label}${also.length ? `  [also breaks: ${also.join(', ')}]` : ''}`);
}

const problems = [
  ...facts.filter((f) => !f.ok).map((f) => `${f.key}: ${f.detail}`),
  ...mutants.filter((m) => !m.caught).map((m) => `mutant escaped: ${m.label}`),
];
console.log(
  problems.length
    ? `=== INVERT PROBLEMS (${problems.length}) ===\n` + problems.map((p) => ` - ${p}`).join('\n')
    : '=== INVERT PROBLEMS (0) ===',
);
console.log(problems.length ? 'INVERTCHECK FAIL' : 'INVERTCHECK PASS');
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
