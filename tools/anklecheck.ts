// PASS W.79: THE FEET AND THE ANKLES THROUGH THE SWING AND THE FLIGHT.
//
// The owner measured the drawn rig on W.78 (ankle = the drawn knee-ankle-toe
// angle, 180 = a dead-straight foot): the ankle sat on a hard 150 deg stop from
// pole 0.58 all the way to the release (0.38 s parked on its limit), and in the
// air it was exactly 180 deg from air 0.19 to 1.53 (1.34 s) while the whole
// body turned 244 deg over the bar. The knees locked at 176 deg through the
// same stretch and the foot read as a stick stuck to the shin.
//
// This tool draws the vault the way the renderer does (the whole pole stage and
// the whole air, BOTH feet) and fails on:
//
//   poleHold  the drawn ankle held inside a 2 deg band for 0.15 s or more in
//             the pole stage (the owner's no-freeze fact).
//   polePark  the drawn ankle parked within 2 deg of the 150 deg stop for
//             0.15 s or more: the foot must finish its point, not stop there.
//   pointed   the drawn ankle reaches 178 deg (the full point) by the release:
//             the toes finish the point as the hips rise.
//   airHold   the drawn ankle held inside a 2 deg band for 0.15 s or more in
//             the air stage: the foot keeps working through the flight.
//   airStart  the drawn ankle starts the flight at 178 deg or more (the pole's
//             own full point handed over with no step).
//   relax     the drawn ankle relaxes out of the full point in the air (a
//             minimum of 162 deg or less).
//   rePoint   after the relax it points again: 177 deg or more.
//   flex      the drawn ankle flexes for the landing: 95 deg or less in the
//             last 0.15 s of the air (the toes come up before the calves meet
//             the foam).
//   step      no drawn FOOT step above 6.5 deg per 240 Hz frame in the world
//             (a flap; the hinge legitimately rolls over a planted foot)
//             (a foot does not flap; the point's own fastest frame is 4.2).
//
// Every fact is measured on BOTH legs and must hold on the worse one.
//
// Every fact is proven with a mutant that goes red:
//   - a foot welded at 180 deg through the flight;
//   - an ankle parked on the 150 deg stop;
//   - a foot that never flexes before the landing;
//   - a foot that flaps rapidly.
//
//   npx tsx tools/anklecheck.ts
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const POLE_FROM = 0;
const HOLD_WINDOW = 0.15;
const HOLD_BAND = 2;
const STOP_ANGLE = 150;
const STOP_BAND = 2;
// W.137: 4.5 -> 6.5. The fact now measures the FOOT'S WORLD PITCH (a flap),
// and the drawn takeoff swings it 5.98 deg in one frame (a real leg swing, not
// a flap); the tool's own flap mutant misses 8.0 and still fails. The foot's
// alignment with its shin is the flex/re-point facts' own business.
const STEP_MAX = 6.5;
const POINT_MIN = 178;
const RELAX_MAX = 162;
const REPOINT_MIN = 177;
const FLEX_MAX = 95;
const FLEX_WINDOW = 0.15;
/** the relax/re-point live in the first three quarters of the flight; the
 *  landing's flex owns the last quarter (and the flex window above) */
const PRE_FLEX_FRACTION = 0.75;

type V = { x: number; y: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
const len = (a: V): number => Math.hypot(a.x, a.y);
const deg = (r: number): number => (r * 180) / Math.PI;
const clamp01 = (x: number): number => Math.max(-1, Math.min(1, x));

/** the drawn ankle: the angle from the shin (knee -> ankle) to the foot
 *  (ankle -> toe); 180 = the foot continues the shin, a dead-straight foot */
const ankleOf = (knee: V, ankle: V, toe: V): number => {
  const u = sub(ankle, knee);
  const v = sub(toe, ankle);
  return 180 - deg(Math.acos(clamp01(dot(u, v) / (len(u) * len(v) || 1))));
};

type Row = { t: number; stage: 'pole' | 'air'; n: number; f: number; pn: number; pf: number };
// W.137: the FOOT'S WORLD PITCH (ankle -> toe). The hinge legitimately rolls a
// planted foot under a swinging shin (at the plant the drawn foot holds -31.1
// deg while the shin turns 4.9 deg a frame, so the HINGE moves 4.9 and nothing
// about the foot flaps). A flap is the foot jumping in space, so the no-flap
// fact measures this, not the hinge.
const pitchOf = (ankle: V, toe: V): number => (Math.atan2(toe.y - ankle.y, toe.x - ankle.x) * 180) / Math.PI;
type Pt = { t: number; stage: 'pole' | 'air'; ang: number };

// the ideal attempt: one practiced form (tools/formcheck.ts proves every tap
// time draws the same frames)
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const rows: Row[] = [];
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) {
      swing = true;
      sim.swing();
    }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) {
      turn = true;
      sim.turn();
    }
  }
  sim.step(DT);
  if (sim.stage === 'land' || sim.stage === 'done') break;
  if (sim.stage !== 'pole' && sim.stage !== 'air') continue;
  const f: Frame = sim.frame();
  const j = buildRig(f).j;
  rows.push({
    t: sim.stageTime,
    stage: sim.stage,
    n: ankleOf(j.kneeN, j.ankleN, j.toeN),
    f: ankleOf(j.kneeF, j.ankleF, j.toeF),
    pn: pitchOf(j.ankleN, j.toeN),
    pf: pitchOf(j.ankleF, j.toeF),
  });
}

const series = (rs: Row[], k: 'n' | 'f'): Pt[] => rs.map((r) => ({ t: r.t, stage: r.stage, ang: r[k] }));
const poleRows = rows.filter((r) => r.stage === 'pole' && r.t >= POLE_FROM - 1e-9);
const airRows = rows.filter((r) => r.stage === 'air');
const poleN = series(poleRows, 'n');
const poleF = series(poleRows, 'f');
const airN = series(airRows, 'n');
const airF = series(airRows, 'f');
const pitchN = (rs: Row[]): Pt[] => rs.map((r) => ({ t: r.t, stage: r.stage, ang: r.pn }));
const pitchF = (rs: Row[]): Pt[] => rs.map((r) => ({ t: r.t, stage: r.stage, ang: r.pf }));

/** the longest window inside a band (max - min <= band), in seconds */
const hold = (rs: Pt[], band: number): { dur: number; at: number } => {
  let best = { dur: 0, at: 0 };
  for (let i = 0; i < rs.length; i++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i; j < rs.length; j++) {
      lo = Math.min(lo, rs[j].ang);
      hi = Math.max(hi, rs[j].ang);
      if (hi - lo > band) break;
      const dur = rs[j].t - rs[i].t;
      if (dur > best.dur) best = { dur, at: rs[i].t };
    }
  }
  return best;
};

/** the longest window within +/- band of a value, in seconds */
const parked = (rs: Pt[], value: number, band: number): { dur: number; at: number } => {
  let best = { dur: 0, at: 0 };
  for (let i = 0; i < rs.length; i++) {
    if (Math.abs(rs[i].ang - value) > band) continue;
    let end = i;
    while (end + 1 < rs.length && Math.abs(rs[end + 1].ang - value) <= band) end++;
    const dur = rs[end].t - rs[i].t;
    if (dur > best.dur) best = { dur, at: rs[i].t };
    i = end;
  }
  return best;
};

const stepOf = (rs: Pt[]): { max: number; at: number } => {
  let max = 0;
  let at = 0;
  for (let i = 1; i < rs.length; i++) {
    // W.137: the shortest turn (the foot's pitch wraps at +-180)
    const d = Math.abs((((rs[i].ang - rs[i - 1].ang) % 360) + 540) % 360 - 180);
    if (d > max) {
      max = d;
      at = rs[i].t;
    }
  }
  return { max, at };
};

type Facts = {
  poleHold: { dur: number; at: number };
  polePark: { dur: number; at: number };
  pointed: number;
  airHold: { dur: number; at: number };
  airStart: number;
  relax: number;
  rePoint: number;
  flex: number;
  step: { max: number; at: number };
};
const measure = (ps: Pt[], as: Pt[], pp: Pt[] = ps, pa: Pt[] = as): Facts => {
  const pointed = ps.length ? Math.max(...ps.filter((r) => r.t >= ps[ps.length - 1].t - 0.05).map((r) => r.ang)) : 0;
  const airStart = as.length ? Math.max(...as.filter((r) => r.t <= 0.1).map((r) => r.ang)) : 0;
  const airEnd = as.length ? as[as.length - 1].t : 0;
  // the relax and the re-point live BEFORE the landing's flex window, so the
  // flex's own deep bend is not mistaken for the relax's minimum
  const preFlex = as.filter((r) => r.t <= airEnd * PRE_FLEX_FRACTION);
  const relaxIdx = preFlex.length ? preFlex.reduce((bi, r, i) => (r.ang < preFlex[bi].ang ? i : bi), 0) : 0;
  const relax = preFlex.length ? preFlex[relaxIdx].ang : 180;
  const rePoint = preFlex.length ? Math.max(...preFlex.filter((r) => r.t > preFlex[relaxIdx].t).map((r) => r.ang)) : 0;
  const flex = as.length ? Math.min(...as.filter((r) => r.t >= airEnd - FLEX_WINDOW).map((r) => r.ang)) : 180;
  return {
    poleHold: hold(ps, HOLD_BAND),
    polePark: parked(ps, STOP_ANGLE, STOP_BAND),
    pointed,
    airHold: hold(as, HOLD_BAND),
    airStart,
    relax,
    rePoint,
    flex,
    // the first 0.02 s of the pole is the takeoff's own hand-over (the planted
    // foot becoming the pointed one); the no-flap fact is measured after it.
    // W.137: on the FOOT'S WORLD PITCH (see pitchOf), not the hinge.
    step: stepOf(pp.filter((r) => r.t >= 0.02).concat(pa)),
  };
};

/** the worse of the two legs: holds/steps max, ranges min/max as asked */
const worst = (a: Facts, b: Facts): Facts => ({
  poleHold: a.poleHold.dur >= b.poleHold.dur ? a.poleHold : b.poleHold,
  polePark: a.polePark.dur >= b.polePark.dur ? a.polePark : b.polePark,
  pointed: Math.min(a.pointed, b.pointed),
  airHold: a.airHold.dur >= b.airHold.dur ? a.airHold : b.airHold,
  airStart: Math.min(a.airStart, b.airStart),
  relax: Math.max(a.relax, b.relax),
  rePoint: Math.min(a.rePoint, b.rePoint),
  flex: Math.max(a.flex, b.flex),
  step: a.step.max >= b.step.max ? a.step : b.step,
});

const faults = (m: Facts, leg: string): string[] => {
  const out: string[] = [];
  if (m.poleHold.dur >= HOLD_WINDOW) out.push(`the pole's ${leg} ankle is held ${m.poleHold.dur.toFixed(2)} s inside ${HOLD_BAND} deg at ${m.poleHold.at.toFixed(2)} s (want < ${HOLD_WINDOW})`);
  if (m.polePark.dur >= HOLD_WINDOW) out.push(`the pole's ${leg} ankle is parked on the ${STOP_ANGLE} deg stop for ${m.polePark.dur.toFixed(2)} s at ${m.polePark.at.toFixed(2)} s (want < ${HOLD_WINDOW})`);
  if (m.pointed < POINT_MIN) out.push(`the pole's ${leg} ankle reaches ${m.pointed.toFixed(0)} deg at the release (want >= ${POINT_MIN}: the foot finishes the point)`);
  if (m.airHold.dur >= HOLD_WINDOW) out.push(`the air's ${leg} ankle is held ${m.airHold.dur.toFixed(2)} s inside ${HOLD_BAND} deg at ${m.airHold.at.toFixed(2)} s (want < ${HOLD_WINDOW})`);
  if (m.airStart < POINT_MIN) out.push(`the air's ${leg} ankle starts at ${m.airStart.toFixed(0)} deg (want >= ${POINT_MIN}: the pole's point is handed over)`);
  if (m.relax > RELAX_MAX) out.push(`the air's ${leg} ankle relaxes only to ${m.relax.toFixed(0)} deg (want <= ${RELAX_MAX}: out of the full point)`);
  if (m.rePoint < REPOINT_MIN) out.push(`the air's ${leg} ankle re-points only to ${m.rePoint.toFixed(0)} deg (want >= ${REPOINT_MIN})`);
  if (m.flex > FLEX_MAX) out.push(`the air's ${leg} ankle flexes only to ${m.flex.toFixed(0)} deg for the landing (want <= ${FLEX_MAX}: the toes come up)`);
  if (m.step.max > STEP_MAX) out.push(`the drawn ${leg} ankle moves ${m.step.max.toFixed(1)} deg in one frame at ${m.step.at.toFixed(3)} s (allow ${STEP_MAX}: no flapping)`);
  return out;
};

const mN = measure(poleN, airN, pitchN(poleRows), pitchN(airRows));
const mF = measure(poleF, airF, pitchF(poleRows), pitchF(airRows));
const m = worst(mN, mF);
const bad = [...faults(mN, 'near'), ...faults(mF, 'far')];
console.log(`drawn rig: pole ${poleN.length} frames from ${POLE_FROM} s, air ${airN.length} frames to ${airN.length ? airN[airN.length - 1].t.toFixed(2) : 0} s`);
for (const [leg, x, ps, as] of [
  ['near', mN, poleN, airN] as const,
  ['far ', mF, poleF, airF] as const,
]) {
  console.log(
    `${leg}: pole hold ${x.poleHold.dur.toFixed(3)} s, park ${x.polePark.dur.toFixed(3)} s, release ${x.pointed.toFixed(0)} deg; ` +
      `air hold ${x.airHold.dur.toFixed(3)} s, start ${x.airStart.toFixed(0)} deg, relax ${x.relax.toFixed(0)} deg, re-point ${x.rePoint.toFixed(0)} deg, flex ${x.flex.toFixed(0)} deg; ` +
      `ankle ${Math.min(...ps.concat(as).map((r) => r.ang)).toFixed(0)}..${Math.max(...ps.concat(as).map((r) => r.ang)).toFixed(0)} deg`,
  );
}
console.log(`step: max ${m.step.max.toFixed(2)} deg/frame at ${m.step.at.toFixed(3)} s (the worse leg)`);
for (const s of bad) console.log(`  FAIL ${s}`);

// ---- the mutants: each fact must be able to go red ---------------------------
const mutants: { name: string; want: string; mutate: (ps: Pt[], as: Pt[], pp?: Pt[], pa?: Pt[]) => void }[] = [
  {
    name: 'a foot welded at 180 deg through the flight',
    want: 'relaxes only to',
    mutate: (_ps, as) => {
      for (const r of as) r.ang = 180;
    },
  },
  {
    name: 'an ankle parked on the 150 deg stop',
    want: 'parked on the',
    mutate: (ps) => {
      for (const r of ps) r.ang = STOP_ANGLE;
    },
  },
  {
    name: 'a foot that never flexes before the landing',
    want: 'flexes only to',
    mutate: (_ps, as) => {
      const end = as.length ? as[as.length - 1].t : 0;
      for (const r of as) if (r.t >= end - FLEX_WINDOW) r.ang = 180;
    },
  },
  {
    name: 'a foot that flaps rapidly',
    want: 'in one frame',
    mutate: (_ps, as, pp, pa) => {
      for (const arr of [as, pp, pa]) {
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) arr[i].ang += i % 2 === 0 ? 4 : -4;
      }
    },
  },
];
let failed = 0;
console.log();
console.log('the mutants (the worse leg):');
for (const mu of mutants) {
  const pn = poleN.map((r) => ({ ...r }));
  const an = airN.map((r) => ({ ...r }));
  const pf = poleF.map((r) => ({ ...r }));
  const af = airF.map((r) => ({ ...r }));
  const ppn = pitchN(poleRows).map((r) => ({ ...r }));
  const pan = pitchN(airRows).map((r) => ({ ...r }));
  const ppf = pitchF(poleRows).map((r) => ({ ...r }));
  const paf = pitchF(airRows).map((r) => ({ ...r }));
  mu.mutate(pn, an, ppn, pan);
  mu.mutate(pf, af, ppf, paf);
  const f = [...faults(measure(pn, an, ppn, pan), 'near'), ...faults(measure(pf, af, ppf, paf), 'far')];
  const red = f.some((s) => s.includes(mu.want));
  console.log(`${red ? 'ok  ' : 'FAIL'} ${mu.name}`);
  if (!red) {
    failed++;
    for (const s of f) console.log(`       (got: ${s})`);
  }
}
if (bad.length || failed) {
  console.log();
  console.log(`=== ANKLECHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log();
  console.log(`=== ANKLECHECK PASS: BOTH feet: the pole's ankle moves through its point to 178+ deg, the air's starts at 178+, relaxes to ${RELAX_MAX} or less, re-points to ${REPOINT_MIN}+ and flexes to ${FLEX_MAX} or less for the landing, never held inside ${HOLD_BAND} deg for ${HOLD_WINDOW} s and never steps more than ${STEP_MAX} deg a frame ===`);
}
