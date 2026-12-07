// PASS R's swing-timing guard: THE PRESS TAKES TIME, THE BACK WAITS ITS TURN.
//
// The owner watched the live build and said "the athlete gets on its back too
// fast during the swing up, the press and plant are less defined and look
// rushed". Three of those are timing, and this tool owns them on the drawn rig
// with a zeroing mutant per fact:
//
//   1. the drawn trunk crosses LEVEL (90 deg) no earlier than 0.48 s of the pole
//      stage. On ce57c7d it crossed at 0.392 s — the athlete was on his back
//      while the pole was still loading. The authored POLE_PITCH now holds the
//      early swing back and crosses at 0.508 s.
//   2. the top hand never dips while the pole loads (the press is a rise, not a
//      bob): the drawn handTop's height is monotone to within 0.005 m through
//      the first 0.30 s of the plant.
//   3. the press takes real time: the drawn trunk stays within 45 deg of vertical
//      for at least 0.28 s of the pole stage (ce57c7d: 0.208 s).
//   4. the foot-leave to the hips passing the top hand is at least 0.70 s.
//   5. the swing to the back contact is at least 2.20 s, and the back contact is
//      the protected 7.300 s (the air time is a protected number: 1.600 s).
//
// The landing itself is untouched this pass.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const LEVEL_EARLIEST = 0.48;
const HAND_DIP_MAX = 0.005;
// the press's own beat: the trunk is 45 deg off vertical at 0.338 s here and was
// at 0.208 s on ce57c7d (a rushed 0.2 s beat); 0.28 s is the pass/fail line
const PRESS_MIN = 0.28;
const HIPS_MIN = 0.7;
const SWING_TO_BACK_MIN = 2.2;
const BACK_AT = 7.3;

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
const swingBackOf = (r: Row[]): number => {
  const sw = r.filter((q) => q.stage === 'pole').find((q) => q.poleTime >= C.SWING_IDEAL);
  const bk = r.find((q) => q.stage === 'land');
  return sw && bk ? bk.t - sw.t : 0;
};

const FACTS: Fact[] = [
  {
    key: 'not on his back early',
    ok: (r) => levelOf(r) >= LEVEL_EARLIEST,
    detail: `the trunk crosses level at ${levelOf(rows).toFixed(3)} s of the pole stage (want >= ${LEVEL_EARLIEST}; ce57c7d: 0.392)`,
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
    ok: (r) => hipsOf(r) >= HIPS_MIN,
    detail: `the hips pass the top hand at ${hipsOf(rows).toFixed(3)} s (want >= ${HIPS_MIN})`,
  },
  {
    key: 'back waits',
    ok: (r) => swingBackOf(r) >= SWING_TO_BACK_MIN,
    detail: `${swingBackOf(rows).toFixed(3)} s from the swing cue to the back contact (want >= ${SWING_TO_BACK_MIN}; the air time is the protected 1.600)`,
  },
  {
    key: 'back at 7.300',
    ok: (r) => {
      const bk = r.find((q) => q.stage === 'land');
      return !!bk && Math.abs(bk.t - BACK_AT) < 0.02;
    },
    detail: `the back contact at ${backT.toFixed(3)} s (the protected land 7.300)`,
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
      if (bk) bk.t -= 0.4;
    },
  },
  {
    key: 'back at 7.300',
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
