// W.113: THE AIR'S ARMS, ON THE ONE INSTRUMENT.
//
// Every frame is tools/landread.ts's drawn 60 Hz chain: the previous-elbow +
// seam chain the game renders. This file keeps the owner's limits:
//   oneSide  the drawn elbow does not cross its shoulder-hand chord;
//   step     the upper arm turns <= 13 deg per drawn frame (old 6 -> 3 -> attempt 4
//            owner raise 8 -> piece 4B owner raise 13: the drawn air is the
//            physical air, 1.6x faster, so the same look steps 1.6x per frame);
//   contact  no elbow >= 0.25 m above its shoulder at the contact;
//   hold     no hand or elbow inside a 5 mm WORLD ball for 0.15 s from air 1.3
//            (old body-frame bend band -> new world-space ball);
//   seam     the upper arm does not step > 3 deg at the air->land seam (5.7);
//   hands    the two drawn hand centres stay >= 0.10 m apart (old 0.05; the
//            owner's 0.112 is the kept pass);
//   range    both drawn elbows stay inside 5-150 deg.
import { readLand, summarize, type LandFrame } from './landread';
import { setAirMutant, type AirMutant } from '../src/rig';

const AIR = 0;
const CONTACT = 2.1;
const STEP_MAX = 13; // attempt 4: owner raised 3 -> 8; piece 4B: 8 -> 13 deg/frame, air only
const ABOVE_MAX = 0.25;
const HOLD_MAX = 0.15;
const HOLD_BALL = 0.005;
const SEAM_MAX = 3;
const HAND_MIN = 0.1;
const ELBOW_MIN = 5;
const ELBOW_MAX = 150;

type V = { x: number; y: number };
type R = {
  t: number;
  n: number;
  f: number;
  sn: number;
  sf: number;
  dn: number;
  df: number;
  en: number;
  ef: number;
  g: number;
  handN: V;
  handF: V;
  elbowN: V;
  elbowF: V;
};

const map = (r: LandFrame): R => ({
  t: r.t,
  n: r.bendN,
  f: r.bendF,
  sn: r.sideN,
  sf: r.sideF,
  dn: r.upperArmStepN,
  df: r.upperArmStepF,
  en: r.elbowAboveN,
  ef: r.elbowAboveF,
  g: r.handGap,
  handN: r.j.handN,
  handF: r.j.handF,
  elbowN: r.j.elbowN,
  elbowF: r.j.elbowF,
});

const air = (): R[] => readLand().filter((r) => r.stage === 'air' && r.t >= AIR - 1e-9).map(map);
const seamOf = (): number => summarize(readLand()).seamStep.deg;

/** the longest time a hand or elbow stays inside a 5 mm WORLD ball */
const worldHold = (rs: R[]): { s: number; arm: string; part: string; t: number } => {
  let best = { s: 0, arm: '', part: '', t: 0 };
  for (const arm of ['near', 'far'] as const) {
    for (const part of ['hand', 'elbow'] as const) {
      const pt = (r: R): V => (arm === 'near' ? (part === 'hand' ? r.handN : r.elbowN) : part === 'hand' ? r.handF : r.elbowF);
      for (let i = 0; i < rs.length; i++) {
        const o = pt(rs[i]);
        for (let j = i + 1; j < rs.length; j++) {
          const d = Math.hypot(pt(rs[j]).x - o.x, pt(rs[j]).y - o.y);
          if (d > HOLD_BALL) break;
          if (rs[j].t - rs[i].t > best.s) best = { s: rs[j].t - rs[i].t, arm, part, t: rs[i].t };
        }
      }
    }
  }
  return best;
};

const at = (rs: R[], t: number): R => rs.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));

type Rep = {
  flips: number;
  step: number;
  contact: number;
  hold: number;
  seam: number;
  gap: number;
  gapT: number;
  bmin: number;
  bmax: number;
};

const measure = (rs: R[], seam: number): Rep => {
  let flips = 0;
  for (let i = 1; i < rs.length; i++) flips += (rs[i].sn !== rs[i - 1].sn ? 1 : 0) + (rs[i].sf !== rs[i - 1].sf ? 1 : 0);
  const last = rs[rs.length - 1];
  const c = at(rs, CONTACT);
  let gap = Infinity;
  let gapT = 0;
  let bmin = Infinity;
  let bmax = -Infinity;
  for (const r of rs) {
    if (r.g < gap) {
      gap = r.g;
      gapT = r.t;
    }
    bmin = Math.min(bmin, r.n, r.f);
    bmax = Math.max(bmax, r.n, r.f);
  }
  return {
    flips,
    step: Math.max(...rs.map((r) => Math.max(r.dn, r.df))),
    contact: Math.max(c.en, c.ef, last.en, last.ef),
    hold: worldHold(rs).s,
    seam,
    gap,
    gapT,
    bmin,
    bmax,
  };
};

const faults = (r: Rep): string[] => {
  const bad: string[] = [];
  if (r.flips) bad.push(`the elbow crosses the chord ${r.flips} times (air)`);
  if (r.step > STEP_MAX + 1e-9) bad.push(`${r.step.toFixed(1)} deg in one frame (the upper arm)`);
  if (r.contact > ABOVE_MAX) bad.push(`the elbow sits ${r.contact.toFixed(2)} m above the shoulder at the contact`);
  if (r.hold > HOLD_MAX + 1e-9) bad.push(`hold ${r.hold.toFixed(2)} s (a hand or elbow inside ${HOLD_BALL * 1000} mm, air)`);
  if (r.seam > SEAM_MAX + 1e-9) bad.push(`the upper arm jumps ${r.seam.toFixed(1)} deg at the mat's seam`);
  if (r.gap < HAND_MIN - 1e-9) bad.push(`the hands come within ${r.gap.toFixed(3)} m at air ${r.gapT.toFixed(2)} (want > ${HAND_MIN})`);
  if (r.bmin < ELBOW_MIN - 1e-9 || r.bmax > ELBOW_MAX + 1e-9)
    bad.push(`an elbow bends ${r.bmin.toFixed(1)}..${r.bmax.toFixed(1)} deg (want ${ELBOW_MIN}-${ELBOW_MAX}, a real arm)`);
  return bad;
};

const rows = air();
const seam = seamOf();
const r0 = measure(rows, seam);
const bad = faults(r0);
const hold = worldHold(rows);
console.log('W.113 the elbows through the air, on tools/landread.ts:');
console.log(
  `ideal  flips ${r0.flips}  step ${r0.step.toFixed(2)} deg  seam ${r0.seam.toFixed(2)} deg  elbow-shoulder ${r0.contact.toFixed(2)} m  ` +
    `hold ${r0.hold.toFixed(3)} s (${hold.arm} ${hold.part} at air ${hold.t.toFixed(2)})  hands ${r0.gap.toFixed(3)} m at ${r0.gapT.toFixed(2)}  elbows ${r0.bmin.toFixed(1)}-${r0.bmax.toFixed(1)} deg`,
);
for (const s of bad) console.log(`FAIL ${s}`);

const rmut = (name: string, want: string, mutate: (rs: R[]) => void): boolean => {
  const rs = rows.map((r) => ({ ...r }));
  mutate(rs);
  const red = faults(measure(rs, seam)).some((s) => s.includes(want));
  console.log(`${red ? 'ok  ' : 'MISS'} ${name}`);
  return red;
};

let failed = 0;
console.log();
console.log('the mutants:');
if (!rmut('a flipping elbow', 'crosses the chord', (rs) => rs.forEach((r, i) => ((r.sn = i % 2 ? 1 : -1), (r.sf = i % 2 ? -1 : 1))))) failed++;
// W.114: the flip must start AFTER the first sampled row, or the mutated list
// is one constant side and counts 0 crossings (the old 1.4 start was the first
// row: a false MISS, not a passing gate).
if (!rmut('an elbow that crosses the chord', 'crosses the chord', (rs) => { const h = rs.findIndex((r) => r.t >= 1.6); for (let i = h; i < rs.length; i++) { rs[i].sn = -rs[i].sn; rs[i].sf = -rs[i].sf; } })) failed++;
if (!rmut('an elbow held above the shoulder at the contact', 'above the shoulder', (rs) => rs.forEach((r) => Math.abs(r.t - CONTACT) < 0.45 && ((r.en = 0.45), (r.ef = 0.45))))) failed++;
if (!rmut('a frozen hand in the air', 'hold', (rs) => { const a = rs.find((r) => r.t >= AIR)!; for (const r of rs) if (r.t >= a.t) { r.handN = { ...a.handN }; r.elbowN = { ...a.elbowN }; } })) failed++;
{
  const red = faults({ ...r0, seam: 91 }).some((s) => s.includes("mat's seam"));
  console.log(`${red ? 'ok  ' : 'MISS'} an upper-arm jump at the mat's seam`);
  if (!red) failed++;
}
const rigCases: [string, string, AirMutant][] = [
  ['the far hand drawn inside the near one', 'want > 0.1', 'hands'],
  ['an elbow folded past a real arm', 'a real arm', 'fold'],
];
for (const [name, want, m] of rigCases) {
  setAirMutant(m);
  const rs = air();
  setAirMutant(null);
  const red = faults(measure(rs, seam)).some((s) => s.includes(want));
  console.log(`${red ? 'ok  ' : 'MISS'} ${name}`);
  if (!red) failed++;
}
if (bad.length || failed) {
  console.log(`\n=== AIRARMCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log(
    `\n=== AIRARMCHECK PASS: one elbow side, upper arm <= ${STEP_MAX} deg/frame and <= ${SEAM_MAX} deg at the seam, no elbow above ${ABOVE_MAX} m at the contact, no 5 mm hold over ${HOLD_MAX} s, hands > ${HAND_MIN} m apart, elbows ${ELBOW_MIN}-${ELBOW_MAX} deg ===`,
  );
}
