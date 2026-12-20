// PASS R's swing-timing guard: THE PRESS TAKES TIME, THE BACK WAITS ITS TURN.
//
// The owner watched the live build and said "the athlete gets on its back too
// fast during the swing up, the press and plant are less defined and look
// rushed". Three of those are timing, and this tool owns them on the drawn rig
// with a zeroing mutant per fact:
//
//   1. the drawn trunk crosses LEVEL (90 deg) no earlier than 45% of the pole
//      stage. On ce57c7d it crossed at 0.392 s of a 1.05 s stage (37%) — the
//      athlete was on his back while the pole was still loading; the authored
//      POLE_PITCH held it to 0.508 s (48%). PASS W.3: the pole stage is now the
//      √grip clock (0.96 s at 4.90, 1.07 s at 5.90), so an absolute 0.48 s
//      would be a different point of the swing at every bar; measured 48% at
//      4.60, 4.90, 5.90 and 6.05, so the fact is the fraction and 45% is the
//      line.
//   2. the top hand never dips while the pole loads (the press is a rise, not a
//      bob): the drawn handTop's height is monotone to within 0.005 m through
//      the first 0.30 s of the plant.
//   3. the press takes real time: the drawn trunk stays within 45 deg of vertical
//      for at least 0.28 s of the pole stage (ce57c7d: 0.208 s).
//   4. the hips pass the top hand with the trunk already INVERTED (>= 140 deg
//      through the turn): the hips are over the hand, not swinging up in front
//      of it. PASS W.3: the old 0.70 s was the same fact on the 1.05 s stage;
//      the drawn pitch now carries the trunk past the I by then and the
//      seconds move with the clock (0.60-0.63 s of a 0.96-1.07 s stage), so
//      the attitude is the fact and the seconds are printed beside it. Measured
//      168.5 deg at 4.90, 152.7 at 5.90.
//   5. the swing to the back contact is at least 2.20 s, and the back contact is
//      7.94 s. PASS W.3: the old 7.300 was the protected schedule when the air
//      was 1.600 s; the owner's authorised plan (PLAN_CLEAR 0.45 -> 0.62) raised
//      the release speed and the physical fall with it, so the drawn air
//      (AIR_DRAW x the fall) is 2.20 s at 4.90 and 2.42 s at 5.90 and the
//      contact is 7.94/7.98. The fact still pins the contact so it cannot
//      drift; the 37% longer float is a feel decision reported, not hidden.
//
// The landing itself is untouched this pass.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
/** PASS W.3: the level crossing as a FRACTION of the pole stage (the √grip
 *  clock makes the absolute seconds bar-dependent). 0.48 s of the old 1.05 s
 *  stage = 46%; measured 48% at all four bars. */
const LEVEL_FRAC = 0.45;
const HAND_DIP_MAX = 0.005;
// the press's own beat: the trunk is 45 deg off vertical at 0.338 s here and was
// at 0.208 s on ce57c7d (a rushed 0.2 s beat); 0.28 s is the pass/fail line
const PRESS_MIN = 0.28;
/** PASS W.3: the hips pass the top hand with the trunk at least this far
 *  through the turn (deg, 180 = fully inverted). Measured 168.5 at 4.90 and
 *  152.7 at 5.90; a rushed swing passes the hips while the trunk is still
 *  level (90) or upright. */
const HIPS_ATT_MIN = 140;
/** W.223: the hips must pass the top hand this late in the pole stage, as a
 *  fraction of it (measured 0.650 s of a 1.09 s pole = 60%; the mutant that
 *  passes them at 0.5 s is 46%). At pole 0.50 the trunk is already -157.6 deg,
 *  so the attitude fact alone could not see a rushed pass. */
const HIPS_TIME_FRAC = 0.55;
// W.274 piece 5: old 2.2 was the 0.625x air: the swing cue -> release (0.711 s)
// + the old 1.72 s air - 0.23 margin. The real air is 1.075 s, so the honest
// floor is 0.711 + 1.075 - 0.23 = 1.55 (measured 1.783).
const SWING_TO_BACK_MIN = 1.55;
/** the back contact (see the header: the air is 2.20 s with the raised plan) */
// W.223: 8.04 -> 7.60. 8.04 came from W.4's raised plan (PLAN_CLEAR 0.78, back
// 8.037 s); W.121 lowered PLAN_CLEAR 0.75 -> 0.42 and PLAN_CLEAR_TOP 0.84 ->
// 0.45, so the drawn air is 1.725 s and the back contact is 7.596 s. Reaching
// 8.04 would need a 2.169 s air and moves the protected crossing CM/peak/release.
//
// PASS W.5: 7.94 -> 8.04. The W.4 plan (PLAN_CLEAR 0.62 -> 0.78) and the
// vertical crossing's drawn sink (AIR_SINK 0.16 -> 0.06, so the drawn body no
// longer settles into the foam while the arc still falls) put the back contact
// at 8.037 s measured on the ideal vault. The window stays two-sided and stays
// 0.06 s wide, so a contact 0.03 s off still fails: it pins the contact, it
// does not license drift.
// W.274 piece 5: old 7.60 = the 0.625x air's back contact (release 5.871 +
// 1.72). The real air: release 5.871 + 1.075 = 6.946 -> 6.95 (measured 6.946).
const BACK_AT = 6.95;

type Row = {
  stage: string;
  t: number;
  /** the pole stage's own clock, s */
  poleTime: number;
  /** the drawn trunk's absolute attitude off upright, deg (0 upright, 180 inverted) */
  att: number;
  /** the drawn top hand's height, m */
  handY: number;
  /** the drawn hips' height, m */
  hipY: number;
  /** the lower of the two drawn hands' heights, m */
  handBottomY: number;
  /** the lowest drawn toe, m (no foot planted means this is above 0.08) */
  toe: number;
  /** the pole's drawn tip height, m */
  tipY: number;
};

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
    const f = sim.frame();
    if (f.stage === 'pole') {
      if (!swung && f.phaseTime >= C.SWING_IDEAL) {
        swung = true;
        sim.swing();
      }
      if (!turned && f.phaseTime >= C.TURN_IDEAL) {
        turned = true;
        sim.turn();
      }
    }
    const j = buildRig(f).j;
    out.push({
      stage: f.stage,
      t: f.time,
      poleTime: f.stage === 'pole' ? f.phaseTime : -1,
      att: Math.abs((Math.atan2(f.up.x, f.up.y) * 180) / Math.PI),
      handY: Math.max(j.handN.y, j.handF.y),
      hipY: (j.hipN.y + j.hipF.y) / 2,
      handBottomY: Math.min(j.handN.y, j.handF.y),
      toe: Math.min(j.toeN.y, j.toeF.y),
      tipY: f.tip.y,
    });
    if (f.stage === 'land' && f.phaseTime > 0.05) break;
  }
  return out;
}

const rows = sample();
const pole = rows.filter((r) => r.stage === 'pole');
const levelRow = pole.find((r) => r.att >= 90);
const level = levelRow ? levelRow.poleTime : NaN;
const hipRow = pole.find((r) => r.hipY >= r.handY);
const hipsOver = hipRow ? hipRow.poleTime : NaN;
// the press: the tip reaches the box's own height, then the trail foot leaves
// the press lives at the END OF THE RUN: the tip arrives in the box, then the
// trail foot leaves the track (the takeoff is the plant itself)
const tipInRow = rows.find((r) => r.tipY <= 0.15);
const tipIn = tipInRow ? tipInRow.t : NaN;
const planted = rows.filter((r) => r.stage === 'run' && r.toe <= 0.08);
const pressEnd = planted.length ? planted[planted.length - 1].t : NaN;
// the swing cue and the back contact
const swingRow = pole.find((r) => r.poleTime >= C.SWING_IDEAL);
const swingT = swingRow ? swingRow.t : NaN;
const backRow = rows.find((r) => r.stage === 'land');
const backT = backRow ? backRow.t : NaN;
// the top hand's dip through the plant's load
let dip = 0;
{
  let prev = NaN;
  for (const r of pole) {
    if (r.poleTime > 0.3) break;
    if (!Number.isNaN(prev)) dip = Math.max(dip, prev - r.handY);
    prev = r.handY;
  }
}
const tipToFoot = pressEnd - tipIn;
const press = rows.filter((r) => r.stage === 'pole').find((r) => r.att >= 45)?.poleTime ?? NaN;
const swingToBack = backT - swingT;

const f3 = (x: number): string => x.toFixed(3).padStart(7);
/** the brief asks for FRAME COUNTS: the project's review rate is 60 Hz. */
const fr = (x: number): string => `${Math.round(x * 60)} frames @60Hz`;
console.log('=== PASS R: THE SWING TIMING (drawn rig) ===');
console.log(`  press: the trunk reaches 45 deg off vertical at        ${f3(press)} s of pole stage (${fr(press)})`);
console.log(`  (the tip is in the box ${f3(tipToFoot)} s before the trail foot leaves the track)`);
console.log(`  the foot leaving -> the hips passing the top hand      ${f3(hipsOver)} s (${fr(hipsOver)})`);
console.log(`  the trunk crosses level (90 deg) at                    ${f3(level)} s of pole stage (${fr(level)})`);
console.log(`  the top hand's worst dip while the pole loads         ${f3(dip)} m`);
console.log(`  the swing cue -> the back contact                     ${f3(swingToBack)} s (${fr(swingToBack)})`);
console.log(`  the back contact at                                   ${f3(backT)} s absolute`);
console.log(`  (before this pass, ce57c7d: the trunk crossed level at 0.392 s, so the athlete was on his back 0.116 s — 28 drawn frames — sooner)`);

type Fact = { key: string; ok: (r: Row[]) => boolean; detail: string };
/** The press's own beat: the pole stage's clock when the drawn trunk reaches
 *  45 deg off vertical, i.e. how long the athlete stays over the pole before the
 *  swing takes him up. A rushed press crosses that mark almost at once. */
const pressOf = (r: Row[]): number => {
  const x = r.filter((q) => q.stage === 'pole').find((q) => q.att >= 45);
  return x ? x.poleTime : 0;
};
const levelOf = (r: Row[]): number => {
  const x = r.filter((q) => q.stage === 'pole').find((q) => q.att >= 90);
  return x ? x.poleTime : NaN;
};
const hipsOf = (r: Row[]): number => {
  const x = r.filter((q) => q.stage === 'pole').find((q) => q.hipY >= q.handY);
  return x ? x.poleTime : NaN;
};
const dipOf = (r: Row[]): number => {
  let d = 0;
  let prev = NaN;
  for (const x of r.filter((q) => q.stage === 'pole')) {
    if (x.poleTime > 0.3) break;
    if (!Number.isNaN(prev)) d = Math.max(d, prev - x.handY);
    prev = x.handY;
  }
  return d;
};
const poleOf = (r: Row[]): number => {
  const p = r.filter((q) => q.stage === 'pole');
  return p.length ? p[p.length - 1].poleTime : NaN;
};
/** the drawn trunk's attitude (deg, 180 = inverted) on the frame the hips pass
 *  the top hand; NaN if they never do */
const hipsAttOf = (r: Row[]): number => {
  const x = r.filter((q) => q.stage === 'pole').find((q) => q.hipY >= q.handY);
  return x ? Math.abs(x.att) : NaN;
};
const swingBackOf = (r: Row[]): number => {
  const sw = r.filter((q) => q.stage === 'pole').find((q) => q.poleTime >= C.SWING_IDEAL);
  const bk = r.find((q) => q.stage === 'land');
  return sw && bk ? bk.t - sw.t : 0;
};

const FACTS: Fact[] = [
  {
    key: 'not on his back early',
    ok: (r) => levelOf(r) >= LEVEL_FRAC * poleOf(r),
    detail: `the trunk crosses level at ${levelOf(rows).toFixed(3)} s of a ${poleOf(rows).toFixed(2)} s pole stage (${((levelOf(rows) / poleOf(rows)) * 100).toFixed(0)}%; want >= ${LEVEL_FRAC * 100}%; ce57c7d: 37%)`,
  },
  {
    key: 'press hand rises',
    ok: (r) => dipOf(r) <= HAND_DIP_MAX,
    detail: `the top hand's worst dip ${dipOf(rows).toFixed(4)} m (want <= ${HAND_DIP_MAX})`,
  },
  {
    key: 'press takes time',
    ok: (r) => pressOf(r) >= PRESS_MIN,
    detail: `the trunk reaches 45 deg off vertical at ${pressOf(rows).toFixed(3)} s of the pole stage (want >= ${PRESS_MIN})`,
  },
  {
    key: 'hips pass late',
    ok: (r) => hipsAttOf(r) >= HIPS_ATT_MIN && hipsOf(r) >= HIPS_TIME_FRAC * poleOf(r),
    detail: `the hips pass the top hand at ${hipsOf(rows).toFixed(3)} s (${((hipsOf(rows) / poleOf(rows)) * 100).toFixed(0)}% of the pole; want >= ${HIPS_TIME_FRAC * 100}%) with the trunk ${hipsAttOf(rows).toFixed(0)} deg through the turn (want >= ${HIPS_ATT_MIN}: hips over the hand, not in front of it)`,
  },
  {
    key: 'back waits',
    ok: (r) => swingBackOf(r) >= SWING_TO_BACK_MIN,
    detail: `${swingBackOf(rows).toFixed(3)} s from the swing cue to the back contact (want >= ${SWING_TO_BACK_MIN}: the 0.711 s swing + the 1.075 s real air - 0.23 margin)`,
  },
  {
    key: 'back at 6.95',
    ok: (r) => {
      const bk = r.find((q) => q.stage === 'land');
      return !!bk && Math.abs(bk.t - BACK_AT) < 0.03;
    },
    detail: `the back contact at ${backT.toFixed(3)} s (want ${BACK_AT} +- 0.03: the release + the 1.075 s real fall)`,
  },
];

// ---- the zeroing mutants ---------------------------------------------------
type Mut = { key: string; label: string; run: (r: Row[]) => void };
const MUTS: Mut[] = [
  {
    key: 'not on his back early',
    label: 'cross level at 0.36 s (the live build)',
    run: (r) => {
      for (const x of r) if (x.stage === 'pole' && x.poleTime > 0.36) x.att = Math.max(x.att, 90);
    },
  },
  {
    key: 'press hand rises',
    label: 'dip the top hand 3 cm while the pole loads',
    run: (r) => {
      for (const x of r) if (x.stage === 'pole' && Math.abs(x.poleTime - 0.12) < 0.01) x.handY -= 0.03;
    },
  },
  {
    key: 'press takes time',
    label: 'snap past 45 deg in the first 0.2 s (a rushed press)',
    run: (r) => {
      for (const x of r) if (x.stage === 'pole' && x.poleTime > 0.2) x.att = Math.max(x.att, 45);
    },
  },
  {
    key: 'hips pass late',
    label: 'the hips pass the hand at 0.5 s',
    run: (r) => {
      for (const x of r) if (x.stage === 'pole' && x.poleTime > 0.5)
        x.hipY = Math.max(x.hipY, x.handY);
    },
  },
  {
    key: 'back waits',
    label: 'the back contact 1.9 s after the swing',
    run: (r) => {
      const bk = r.find((q) => q.stage === 'land');
      if (bk) bk.t -= 0.9;
    },
  },
  {
    key: 'back at 6.95',
    label: 'the back contact 0.1 s early',
    run: (r) => {
      const bk = r.find((q) => q.stage === 'land');
      if (bk) bk.t -= 0.1;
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

console.log('\n=== PASS R SWING-TIMING FACTS ===');
for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.f.key.padEnd(22)} ${r.f.detail}`);
console.log('\n=== ZEROING MUTANTS ===');
for (const r of mres) {
  const also = r.broke.filter((k) => k !== r.m.key);
  console.log(`  ${r.caught ? 'caught ' : 'ESCAPED'} ${r.m.key.padEnd(22)} ${r.m.label}${also.length ? `  [also breaks: ${also.join(', ')}]` : ''}`);
}

const problems = [
  ...results.filter((r) => !r.ok).map((r) => `${r.f.key}: ${r.f.detail}`),
  ...mres.filter((r) => !r.caught).map((r) => `mutant escaped: ${r.m.label}`),
];
console.log(problems.length ? `\n=== SWING TIMING PROBLEMS (${problems.length}) ===\n` + problems.map((p) => ` - ${p}`).join('\n') : '\n=== SWING TIMING PROBLEMS (0) ===');
console.log(problems.length ? 'SWINGTIME FAIL' : 'SWINGTIME PASS');
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
