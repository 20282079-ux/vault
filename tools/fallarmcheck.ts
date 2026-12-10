// PASS W.80: THE ARMS THROUGH THE FALL TO THE MAT.
//
// The owner measured the drawn rig on W.79 (the air stage 2.25 s, the probe
// reads the drawn joints): the elbows froze in the air. The near elbow sat at
// 105 deg and the far at 82 deg from air 1.44 to 2.06 (0.62 s; the longest
// window within 2 deg was 0.617 s near and 0.633 s far) while the hands
// travelled 1.9 m down with the falling body, so the arms rode the fall as one
// rigid frame. On the mat both elbows sat at 55/53 deg for the whole land stage
// (0.88 s) with the hands frozen at the same spot.
//
// This tool draws the vault the way the renderer does (the air from 1.3 s to
// the contact and the whole land, BOTH arms) and fails on:
//
//   airHold   the drawn elbow held inside a 2 deg band for 0.15 s or more
//             anywhere in the air from 1.3 s (the owner's no-freeze fact).
//   landHold  the same on the mat through the give (land 0.30 to 0.70).
//   reach     the elbow keeps working through the fall: its bend covers
//             10 deg or more from air 1.3 to the contact (both arms).
//   mat       the hands land on the mat: both hands are within 0.09 m of the
//             foam's top by land 0.30 s.
//   give      the hands give a little after the landing: each hand slides
//             5 mm or more and each elbow moves 3 deg or more after land 0.30.
//   step      no drawn elbow step above 6 deg per 240 Hz frame, either way
//             (an arm does not flap).
//
// Every fact is proven with a mutant that goes red:
//   - a welded elbow (the air's 105/82 deg frozen through the fall);
//   - an elbow that never reaches for the mat (the open held flat);
//   - a hand that never lands (held 0.30 m above the foam);
//   - an arm that flaps (a +-4 deg alternate every frame);
//
//   npx tsx tools/fallarmcheck.ts
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const AIR_FROM = 1.3;
const HOLD_WINDOW = 0.15;
const HOLD_BAND = 2;
const REACH_MIN = 10;
const MAT_GAP_MAX = 0.09;
const MAT_BY = 0.3;
const GIVE_FROM = 0.3;
const GIVE_SLIDE_MIN = 0.005;
const GIVE_ELBOW_MIN = 3;
const STEP_MAX = 6;
/** the no-freeze fact runs from air 1.3 through the mat's give, not through a
 *  rest that must be still: W.80's first cut kept a 3.3 Hz breath to the end
 *  of the land to satisfy it and the drawn hand vibrated 39 mm on the foam
 *  for the whole rest (W.79's rest was still to 4 mm). The rest is held by its
 *  own fact below: the arms give once with the chest, then lie still. */
const LAND_HOLD_TO = 0.62;
/** the rest: from here to the end of the stage the hands and elbows hold */
const REST_FROM = 0.8;
const REST_DRIFT_MAX = 0.015;
const REST_BEND_MAX = 2.5;

type V = { x: number; y: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
const len = (a: V): number => Math.hypot(a.x, a.y);
const clamp01 = (x: number): number => Math.max(-1, Math.min(1, x));

/** the drawn elbow's bend: the deviation from a straight arm, 0 = straight
 *  (the owner's convention: 105 deg is a deeply bent elbow) */
const bendOf = (S: V, E: V, H: V): number => {
  const u = sub(S, E);
  const v = sub(H, E);
  return 180 - (Math.acos(clamp01(dot(u, v) / (len(u) * len(v) || 1))) * 180) / Math.PI;
};

type Row = { t: number; n: number; f: number; hnx: number; hny: number; hfx: number; hfy: number; dent: number };
type F = { air: Row[]; land: Row[] };

// the ideal attempt: one practiced form (tools/formcheck.ts proves every tap
// time draws the same frames)
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const frames: F = { air: [], land: [] };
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
  if (sim.stage === 'done') break;
  if (sim.stage !== 'air' && sim.stage !== 'land') continue;
  if (sim.stage === 'air' && sim.stageTime < AIR_FROM) continue;
  const j = buildRig(sim.frame()).j;
  frames[sim.stage].push({
    t: sim.stageTime,
    n: bendOf(j.shoulderN, j.elbowN, j.handN),
    f: bendOf(j.shoulderF, j.elbowF, j.handF),
    hnx: j.handN.x,
    hny: j.handN.y,
    hfx: j.handF.x,
    hfy: j.handF.y,
    // PASS W.90: the mat's drawn surface under the hands is the dented one, not
    // the mat's flat line (the body rests 0.22-0.30 m into the foam)
    dent: sim.frame().matDent,
  });
}

/** the longest time inside a 2 deg band (the worse of the two arms) */
const hold = (rows: Row[]): number => {
  let worst = 0;
  for (const k of ['n', 'f'] as const) {
    for (let i = 0; i < rows.length; i++) {
      let lo = rows[i][k];
      let hi = rows[i][k];
      for (let j = i + 1; j < rows.length; j++) {
        lo = Math.min(lo, rows[j][k]);
        hi = Math.max(hi, rows[j][k]);
        if (hi - lo > HOLD_BAND) break;
        worst = Math.max(worst, rows[j].t - rows[i].t);
      }
    }
  }
  return worst;
};

const range = (rows: Row[], k: 'n' | 'f' | 'hnx' | 'hny' | 'hfx' | 'hfy'): number => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rows) {
    lo = Math.min(lo, r[k]);
    hi = Math.max(hi, r[k]);
  }
  return hi - lo;
};

const step = (rows: Row[]): number => {
  let worst = 0;
  for (let i = 1; i < rows.length; i++) {
    worst = Math.max(worst, Math.abs(rows[i].n - rows[i - 1].n), Math.abs(rows[i].f - rows[i - 1].f));
  }
  return worst;
};

type Rep = {
  airHold: number;
  landHold: number;
  reachN: number;
  reachF: number;
  matGapN: number;
  matGapF: number;
  slideN: number;
  slideF: number;
  giveN: number;
  giveF: number;
  stepMax: number;
  restDrift: number;
  restBend: number;
};

const measure = (fr: F): Rep => {
  const lastLand = fr.land[fr.land.length - 1];
  const atMat = fr.land.filter((r) => r.t >= MAT_BY);
  const giveRows = fr.land.filter((r) => r.t >= GIVE_FROM);
  const matRow = atMat.length ? atMat[atMat.length - 1] : lastLand;
  const rest = fr.land.filter((r) => r.t >= REST_FROM);
  const r0 = rest[0];
  let restDrift = 0;
  for (const r of rest) {
    if (!r0) break;
    restDrift = Math.max(
      restDrift,
      Math.hypot(r.hnx - r0.hnx, r.hny - r0.hny),
      Math.hypot(r.hfx - r0.hfx, r.hfy - r0.hfy),
    );
  }
  const restBend = rest.length ? Math.max(range(rest, 'n'), range(rest, 'f')) : 0;
  return {
    airHold: hold(fr.air),
    landHold: hold(fr.land.filter((r) => r.t <= LAND_HOLD_TO)),
    reachN: range(fr.air, 'n'),
    reachF: range(fr.air, 'f'),
    matGapN: matRow ? matRow.hny - (C.MAT_TOP - matRow.dent) : Infinity,
    matGapF: matRow ? matRow.hfy - (C.MAT_TOP - matRow.dent) : Infinity,
    slideN: range(giveRows, 'hnx'),
    slideF: range(giveRows, 'hfx'),
    giveN: range(giveRows, 'n'),
    giveF: range(giveRows, 'f'),
    stepMax: Math.max(step(fr.air), step(fr.land)),
    restDrift,
    restBend,
  };
};

const faults = (r: Rep): string[] => {
  const bad: string[] = [];
  const f2 = (x: number): string => x.toFixed(2);
  if (r.airHold > HOLD_WINDOW + 1e-9) bad.push(`air hold ${f2(r.airHold)} s (air, 1.3 s on)`);
  if (r.landHold > HOLD_WINDOW + 1e-9) bad.push(`land hold ${f2(r.landHold)} s (the mat)`);
  if (r.reachN < REACH_MIN || r.reachF < REACH_MIN)
    bad.push(`reach ${r.reachN.toFixed(1)}/${r.reachF.toFixed(1)} deg (the fall)`);
  if (r.matGapN > MAT_GAP_MAX || r.matGapF > MAT_GAP_MAX)
    bad.push(`hand ${r.matGapN.toFixed(2)}/${r.matGapF.toFixed(2)} m above the mat (land 0.30)`);
  if (r.slideN < GIVE_SLIDE_MIN || r.slideF < GIVE_SLIDE_MIN)
    bad.push(`slide ${(r.slideN * 1000).toFixed(1)}/${(r.slideF * 1000).toFixed(1)} mm (the mat's give)`);
  if (r.giveN < GIVE_ELBOW_MIN || r.giveF < GIVE_ELBOW_MIN)
    bad.push(`give ${r.giveN.toFixed(1)}/${r.giveF.toFixed(1)} deg (the mat's give)`);
  if (r.stepMax > STEP_MAX + 1e-9) bad.push(`${r.stepMax.toFixed(1)} deg in one frame (a flap)`);
  if (r.restDrift > REST_DRIFT_MAX)
    bad.push(`rest drift ${(r.restDrift * 1000).toFixed(0)} mm on the mat (the rest still)`);
  if (r.restBend > REST_BEND_MAX)
    bad.push(`rest bend ${r.restBend.toFixed(1)} deg on the mat (the rest still)`);
  return bad;
};

const r0 = measure(frames);
const bad = faults(r0);
const f1 = (x: number): string => x.toFixed(1);
const print = (tag: string, r: Rep): void => {
  console.log(
    `${tag} airHold ${r.airHold.toFixed(3)} s  landHold ${r.landHold.toFixed(3)} s  ` +
      `reach ${f1(r.reachN)}/${f1(r.reachF)} deg  mat ${((r.matGapN) * 100).toFixed(1)}/${((r.matGapF) * 100).toFixed(1)} cm  ` +
      `slide ${(r.slideN * 1000).toFixed(1)}/${(r.slideF * 1000).toFixed(1)} mm  give ${f1(r.giveN)}/${f1(r.giveF)} deg  ` +
      `step ${r.stepMax.toFixed(2)} deg  rest ${(r.restDrift * 1000).toFixed(0)} mm / ${f1(r.restBend)} deg`,
  );
};
console.log('W.80 the arms through the fall to the mat:');
print('ideal', r0);
if (bad.length) {
  console.log();
  for (const s of bad) console.log(`FAIL ${s}`);
}

type Mut = { name: string; want: string; mutate: (fr: F) => void };

const welded = (fr: F): void => {
  for (const r of fr.air) {
    if (r.t >= 1.42 && r.t <= 2.06) {
      r.n = 105;
      r.f = 82;
    }
  }
};
const noReach = (fr: F): void => {
  const first = fr.air.find((r) => r.t >= 1.4) ?? fr.air[0];
  if (!first) return;
  for (const r of fr.air) {
    r.n = first.n;
    r.f = first.f;
  }
};
const neverLand = (fr: F): void => {
  for (const r of fr.land) {
    r.hny += 0.3;
    r.hfy += 0.3;
  }
};
/** a hand that keeps wiggling on the mat after it has landed (W.80's first cut) */
const vibrate = (fr: F): void => {
  for (const r of fr.land) {
    if (r.t < REST_FROM) continue;
    const w = 0.03 * Math.sin((2 * Math.PI * (r.t - REST_FROM)) / 0.3);
    r.hnx += w;
    r.hfx -= w;
  }
};
const flap = (fr: F): void => {
  for (let i = 0; i < fr.air.length; i++) {
    fr.air[i].n += i % 2 === 0 ? 4 : -4;
    fr.air[i].f += i % 2 === 0 ? 4 : -4;
  }
  for (let i = 0; i < fr.land.length; i++) {
    fr.land[i].n += i % 2 === 0 ? 4 : -4;
    fr.land[i].f += i % 2 === 0 ? 4 : -4;
  }
};

const mutants: Mut[] = [
  { name: 'a welded elbow through the fall', want: 'air hold', mutate: welded },
  { name: 'an elbow that never reaches for the mat', want: 'reach', mutate: noReach },
  { name: 'a hand that never lands', want: 'above the mat', mutate: neverLand },
  { name: 'an arm that flaps', want: 'in one frame', mutate: flap },
  { name: 'a hand that keeps wiggling on the mat', want: 'the rest still', mutate: vibrate },
];

let failed = 0;
console.log();
console.log('the mutants:');
for (const mu of mutants) {
  const fr: F = { air: frames.air.map((r) => ({ ...r })), land: frames.land.map((r) => ({ ...r })) };
  mu.mutate(fr);
  const fs = faults(measure(fr));
  const red = fs.some((s) => s.includes(mu.want));
  console.log(`${red ? 'ok  ' : 'FAIL'} ${mu.name}`);
  if (!red) {
    failed++;
    for (const s of fs) console.log(`       (got: ${s})`);
  }
}
if (bad.length || failed) {
  console.log();
  console.log(`=== FALLARMCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log();
  console.log(
    `=== FALLARMCHECK PASS: BOTH arms: no elbow held inside ${HOLD_BAND} deg for ${HOLD_WINDOW} s from air ${AIR_FROM} s through the mat's give, ` +
      `the fall's bend covers ${REACH_MIN}+ deg, both hands are on the mat by ${MAT_BY} s and give ${GIVE_SLIDE_MIN * 1000}+ mm and ${GIVE_ELBOW_MIN}+ deg, ` +
      `no elbow steps more than ${STEP_MAX} deg a frame, and the rest lies still to ${REST_DRIFT_MAX * 1000} mm and ${REST_BEND_MAX} deg ===`,
  );
}
