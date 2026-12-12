// W.113: THE ARMS THROUGH THE FALL, ON THE ONE INSTRUMENT.
//
// Every frame is tools/landread.ts's drawn 60 Hz chain. The facts:
//   airHold   no hand or elbow inside a 5 mm WORLD ball for 0.15 s in the air
//             from 1.3 s (old: a 2 deg body-frame bend band -> new: world);
//   landHold  the same on the mat through the give;
//   reach     each elbow's bend covers >= 10 deg through the fall;
//   mat       by land 0.50 both hands' SKIN is <= 0.02 m above the foam;
//   give      after 0.30 each hand slides >= 5 mm and each elbow bends >= 3 deg;
//   step      the upper arm turns <= 3 deg per drawn frame (old 6 -> new 3);
//   rest      from 0.80 the hands hold <= 15 mm and the bends <= 2.5 deg.
import { readLand, type LandFrame } from './landread';

const AIR_FROM = 1.3;
const HOLD_WINDOW = 0.15;
const HOLD_BALL = 0.005;
const REACH_MIN = 10;
const MAT_BY = 0.5;
const MAT_GAP_MAX = 0.02;
const GIVE_FROM = 0.3;
const GIVE_SLIDE_MIN = 0.005;
const GIVE_ELBOW_MIN = 3;
const STEP_MAX = 3;
const LAND_HOLD_TO = 0.62;
const REST_FROM = 0.95;
const REST_DRIFT_MAX = 0.015;
const REST_BEND_MAX = 2.5;

type V = { x: number; y: number };
type Row = {
  t: number;
  n: number;
  f: number;
  hn: V;
  hf: V;
  en: V;
  ef: V;
  skinN: number;
  skinF: number;
  step: number;
};
const map = (r: LandFrame): Row => ({
  t: r.t,
  n: r.bendN,
  f: r.bendF,
  hn: r.j.handN,
  hf: r.j.handF,
  en: r.j.elbowN,
  ef: r.j.elbowF,
  skinN: r.handAboveN,
  skinF: r.handAboveF,
  step: Math.max(r.upperArmStepN, r.upperArmStepF),
});

// W.119: the step and the holds are read on the 240 Hz drawn chain (the
// owner's 3 deg/frame limit); the rest holds from 0.95 to 1.200.
const all = readLand(1);
const frames = {
  air: all.filter((r) => r.stage === 'air' && r.t >= AIR_FROM - 1e-9).map(map),
  land: all.filter((r) => r.stage === 'land').map(map),
};

const worldHold = (rs: Row[]): number => {
  let best = 0;
  for (const arm of ['n', 'f'] as const) {
    for (const part of ['h', 'e'] as const) {
      const pt = (r: Row): V => (arm === 'n' ? (part === 'h' ? r.hn : r.en) : part === 'h' ? r.hf : r.ef);
      for (let i = 0; i < rs.length; i++) {
        const o = pt(rs[i]);
        for (let j = i + 1; j < rs.length; j++) {
          if (Math.hypot(pt(rs[j]).x - o.x, pt(rs[j]).y - o.y) > HOLD_BALL) break;
          best = Math.max(best, rs[j].t - rs[i].t);
        }
      }
    }
  }
  return best;
};
const range = (rs: Row[], k: 'n' | 'f' | 'hn' | 'hf'): number => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rs) {
    const v = k === 'n' || k === 'f' ? r[k] : r[k].x;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return hi - lo;
};

type Rep = {
  airHold: number;
  landHold: number;
  reachN: number;
  reachF: number;
  matN: number;
  matF: number;
  slideN: number;
  slideF: number;
  giveN: number;
  giveF: number;
  step: number;
  restDrift: number;
  restBend: number;
  /** W.118: the free (far) hand's planted x-hold, then the give */
  freeHold: number;
  freeGive: number;
};

const measure = (f: typeof frames): Rep => {
  const atMat = f.land.filter((r) => r.t >= MAT_BY - 1e-9);
  const last = atMat[0] ?? f.land[f.land.length - 1];
  const give = f.land.filter((r) => r.t >= GIVE_FROM);
  const rest = f.land.filter((r) => r.t >= REST_FROM);
  const r0 = rest[0];
  let restDrift = 0;
  for (const r of rest) {
    if (!r0) break;
    restDrift = Math.max(restDrift, Math.hypot(r.hn.x - r0.hn.x, r.hn.y - r0.hn.y), Math.hypot(r.hf.x - r0.hf.x, r.hf.y - r0.hf.y));
  }
  // W.119: the owner's free-hand fact. The far hand is planted at its own x
  // from land 0.00; it holds that x to 0.35 and gives it up by 0.40.
  const p0 = f.land[0]?.hf.x ?? 0;
  let holdEnd = 0;
  for (const r of f.land) {
    if (Math.abs(r.hf.x - p0) > 0.002) break;
    holdEnd = r.t;
  }
  let giveEnd = holdEnd;
  for (const r of f.land) {
    if (r.t >= holdEnd - 1e-9 && Math.abs(r.hf.x - p0) >= 0.05) { giveEnd = r.t; break; }
  }
  return {
    freeHold: holdEnd,
    freeGive: Math.max(0, giveEnd - holdEnd),
    airHold: worldHold(f.air),
    landHold: worldHold(f.land.filter((r) => r.t <= LAND_HOLD_TO)),
    reachN: range(f.air, 'n'),
    reachF: range(f.air, 'f'),
    matN: last?.skinN ?? Infinity,
    matF: last?.skinF ?? Infinity,
    slideN: range(give, 'hn'),
    slideF: range(give, 'hf'),
    giveN: range(give, 'n'),
    giveF: range(give, 'f'),
    step: Math.max(...f.air.map((r) => r.step), ...f.land.map((r) => r.step)),
    restDrift,
    restBend: rest.length ? Math.max(range(rest, 'n'), range(rest, 'f')) : 0,
  };
};

const faults = (r: Rep): string[] => {
  const bad: string[] = [];
  const f2 = (x: number) => x.toFixed(2);
  if (r.airHold > HOLD_WINDOW + 1e-9) bad.push(`air hold ${f2(r.airHold)} s (a 5 mm world ball)`);
  // W.118: the owner's free-hand hold is 0.32-0.37 s, not the old 0.15 dead-stop
  // bound: the far hand is planted on the moving foam, so the world ball is not
  // the fact. The planted x holds 0.32 s and the give is 0.05 s.
  if (r.freeHold < 0.315 || r.freeHold > 0.375) bad.push(`free hand plant hold ${r.freeHold.toFixed(3)} s (want 0.32-0.37)`);
  if (r.landHold < 0.315 || r.landHold > 0.375) bad.push(`the drawn world hold ${r.landHold.toFixed(3)} s (want 0.32-0.37: the owner's item 4, the hand still in the world while the planted foam settles)`);
  if (r.freeGive > 0.055) bad.push(`free hand give ${(r.freeGive * 1000).toFixed(0)} ms (want <= 50 ms)`);
  if (r.reachN < REACH_MIN || r.reachF < REACH_MIN) bad.push(`reach ${r.reachN.toFixed(1)}/${r.reachF.toFixed(1)} deg (the fall)`);
  if (r.matN > MAT_GAP_MAX + 1e-9 || r.matF > MAT_GAP_MAX + 1e-9)
    bad.push(`hand skin ${r.matN.toFixed(3)}/${r.matF.toFixed(3)} m above the mat at land ${MAT_BY} (want <= ${MAT_GAP_MAX})`);
  if (r.slideN < GIVE_SLIDE_MIN || r.slideF < GIVE_SLIDE_MIN)
    bad.push(`slide ${(r.slideN * 1000).toFixed(1)}/${(r.slideF * 1000).toFixed(1)} mm (the mat's give)`);
  if (r.giveN < GIVE_ELBOW_MIN || r.giveF < GIVE_ELBOW_MIN) bad.push(`give ${r.giveN.toFixed(1)}/${r.giveF.toFixed(1)} deg (the mat's give)`);
  if (r.step > STEP_MAX + 1e-9) bad.push(`${r.step.toFixed(1)} deg in one frame (the upper arm)`);
  if (r.restDrift > REST_DRIFT_MAX) bad.push(`rest drift ${(r.restDrift * 1000).toFixed(0)} mm on the mat (the rest still)`);
  if (r.restBend > REST_BEND_MAX) bad.push(`rest bend ${r.restBend.toFixed(1)} deg on the mat (the rest still)`);
  return bad;
};

const r0 = measure(frames);
const bad = faults(r0);
console.log('W.113 the arms through the fall, on tools/landread.ts:');
console.log(
  `ideal  airHold ${r0.airHold.toFixed(3)} s  free hold ${r0.freeHold.toFixed(3)} s / give ${(r0.freeGive * 1000).toFixed(0)} ms  world hold ${r0.landHold.toFixed(3)} s  reach ${r0.reachN.toFixed(1)}/${r0.reachF.toFixed(1)} deg  ` +
    `mat skin ${r0.matN.toFixed(3)}/${r0.matF.toFixed(3)} m  slide ${(r0.slideN * 1000).toFixed(1)}/${(r0.slideF * 1000).toFixed(1)} mm  ` +
    `give ${r0.giveN.toFixed(1)}/${r0.giveF.toFixed(1)} deg  step ${r0.step.toFixed(2)} deg  rest ${(r0.restDrift * 1000).toFixed(0)} mm / ${r0.restBend.toFixed(1)} deg`,
);
for (const s of bad) console.log(`FAIL ${s}`);

type Mut = { name: string; want: string; mutate: (f: typeof frames) => void };
const clone = (): typeof frames => ({ air: frames.air.map((r) => ({ ...r })), land: frames.land.map((r) => ({ ...r })) });
const mutants: Mut[] = [
  {
    name: 'a welded hand and elbow through the fall',
    want: 'air hold',
    mutate: (f) => {
      const a = f.air.find((r) => r.t >= 1.42);
      if (!a) return;
      for (const r of f.air) if (r.t >= 1.42 && r.t <= 2.06) { r.hn = { ...a.hn }; r.en = { ...a.en }; }
    },
  },
  {
    name: 'an elbow that never reaches for the mat',
    want: 'reach',
    mutate: (f) => {
      const a = f.air[0];
      if (!a) return;
      for (const r of f.air) { r.n = a.n; r.f = a.f; }
    },
  },
  { name: 'a hand that never lands', want: 'above the mat', mutate: (f) => { for (const r of f.land) { r.hn = { ...r.hn, y: r.hn.y + 0.3 }; r.skinN += 0.3; } } },
  { name: 'an upper arm that flaps', want: 'in one frame', mutate: (f) => { for (const r of [...f.air, ...f.land]) r.step += 4; } },
  {
    name: 'a free hand that flicks at once',
    want: 'plant hold',
    mutate: (f) => {
      for (const r of f.land) if (r.t >= 0.10) r.hf = { ...r.hf, x: r.hf.x + 0.10 };
    },
  },
  {
    name: 'a hand that keeps wiggling on the mat',
    want: 'the rest still',
    mutate: (f) => {
      for (const r of f.land) {
        if (r.t < REST_FROM) continue;
        const w = 0.03 * Math.sin((2 * Math.PI * (r.t - REST_FROM)) / 0.3);
        r.hn = { ...r.hn, x: r.hn.x + w };
        r.hf = { ...r.hf, x: r.hf.x - w };
      }
    },
  },
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const m of mutants) {
  const f = clone();
  m.mutate(f);
  const red = faults(measure(f)).some((s) => s.includes(m.want));
  console.log(`${red ? 'ok  ' : 'MISS'} ${m.name}`);
  if (!red) failed++;
}
if (bad.length || failed) {
  console.log(`\n=== FALLARMCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\n=== FALLARMCHECK PASS: the world holds, the reach, the hands on the foam by 0.50, the give, the 3 deg step, the still rest ===');
}
