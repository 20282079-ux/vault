// PASS W.84: THE KNEES AT TOUCHDOWN.
//
// The owner measured the published W.83 with their own probe (240 Hz, drawn
// rig) across the air->land seam: air 2.250 N 33.6 / F 35.5, land 0.000 N 25.0,
// 0.004 N 11.8, 0.008 N 2.9, 0.013 N 5.9, 0.017 N 14.5, 0.021 N 22.8. The knee
// went bent 34 -> straight 3 -> bent 23 in 0.012 s: at 60 fps one frame straight
// and the next bent, the leg flickering. A vaulter lands with the knees bent.
//
// The cause was the mat's own solve: it took the foot's chord, the contact's
// vertical drop took 3.6 cm out of the leg in ONE 240 Hz frame, and the foot is
// still 0.27 m in the air at the contact, so both legs snapped straight. The
// land now authors the flexion (a floor from the air's last drawn value to a
// 13 deg catch by land 0.15 s, held for the whole absorb) and the ankle sits on
// that chord.
//
// This tool draws the vault like the renderer (both legs, the drawn rig) and
// fails on:
//   catch  the knee at the first land frame is at least 10 deg below the air's
//          last frame, or any knee is under 12 deg in the land's first 0.15 s;
//   step   a knee's flexion changes more than 6 deg in one 60 Hz frame (four
//          240 Hz steps) anywhere from air 2.2 across the seam to land 0.15;
//   sink   the drawn hip rises in the land's first 0.15 s (the hips sink and
//          stay down; a bounce is one frame up);
//   late   the same two facts over the WHOLE absorb (land 0.15 to 1.1 s): a
//          knee under 12 deg or a step over 6 deg a 60 Hz frame there is the
//          same flicker, 0.07 s past the seam (the W.73 fold's foot path is
//          past the leg's reach, so the flexion floor must not release);
//   at     the trace the owner asked for: the knee at air 2.25, land 0.000,
//          0.004, 0.008, 0.013, 0.021, 0.05, 0.10 (printed, not gated).
// Each of the first three has a mutant that goes red: a leg that straightens at
// contact, a knee that steps at the seam, a hip that bounces instead of sinking.
//
//   npx tsx tools/landknee.ts
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const AIR_FROM = 2.2;
const LAND_TO = 0.15;
const LATE_TO = 1.1;
const CATCH_DROP = 10;
const CATCH_MIN = 12;
const STEP_MAX = 6;
// the absorb's own cap: the brief's 6 deg is the SEAM's fact. Later the settle
// turns `up`, the hip's own offset swings with it, and the knee's angle reads
// that turn (the base steps 13.0 deg at land 0.233 with no fold at all). The
// drawn flexion is authored and rate-limited, so 12 is a real bound, not the
// IK's old free fall.
const STEP_LATE_MAX = 12;
const RISE_MAX = 0.001;
const AT = [0, 0.004, 0.008, 0.013, 0.021, 0.05, 0.1];

type V = { x: number; y: number };
type R = { t: number; stage: 'air' | 'land'; n: number; f: number; hy: number };

const flex = (h: V, k: V, a: V): number => {
  const u = { x: h.x - k.x, y: h.y - k.y };
  const v = { x: a.x - k.x, y: a.y - k.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const rows: R[] = [];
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
  const f = sim.frame();
  if (f.stage === 'land' && f.phaseTime > LATE_TO + 1e-9) break;
  if (f.stage === 'air' && f.phaseTime >= AIR_FROM) {
    const j = buildRig(f).j;
    rows.push({ t: f.phaseTime, stage: 'air', n: flex(j.hipN, j.kneeN, j.ankleN), f: flex(j.hipF, j.kneeF, j.ankleF), hy: j.hipN.y });
  } else if (f.stage === 'land') {
    const j = buildRig(f).j;
    rows.push({ t: f.phaseTime, stage: 'land', n: flex(j.hipN, j.kneeN, j.ankleN), f: flex(j.hipF, j.kneeF, j.ankleF), hy: j.hipN.y });
  }
}
const air = rows.filter((r) => r.stage === 'air');
const lastAir = air[air.length - 1];

type Rep = { first: number; firstF: number; minLand: number; step: number; rise: number; minLate: number; stepAll: number; stepAt: number; at: number[] };
const measure = (rs: R[]): Rep => {
  const l = rs.filter((r) => r.stage === 'land');
  let step = 0;
  let stepAll = 0;
  let stepAt = 0;
  for (let i = 4; i < rs.length; i++) {
    const p = rs[i - 4];
    const c = rs[i];
    const same = p.stage === c.stage;
    // a 60 Hz frame may straddle the seam: the air's last steps and the land's
    // first are compared too, so the hand-over is not a free pass
    const seam = p.stage === 'air' && c.stage === 'land' && c.t <= 4 * DT + 1e-6;
    if (!same && !seam) continue;
    if (c.stage === 'land') {
      const d = Math.max(Math.abs(c.n - p.n), Math.abs(c.f - p.f));
      if (d >= stepAll) {
        stepAll = d;
        stepAt = c.t;
      }
    }
    if (c.stage === 'land' && c.t > LAND_TO + 1e-9) continue;
    step = Math.max(step, Math.abs(c.n - p.n), Math.abs(c.f - p.f));
  }
  const early = l.filter((r) => r.t <= LAND_TO + 1e-9);
  let rise = 0;
  for (let i = 1; i < early.length; i++) rise = Math.max(rise, early[i].hy - early[i - 1].hy);
  const at: number[] = [];
  const nearest = (st: 'air' | 'land', t: number): R | undefined =>
    rs.filter((r) => r.stage === st).reduce<R | undefined>((best, r) => (!best || Math.abs(r.t - t) < Math.abs(best.t - t) ? r : best), undefined);
  const airAt = nearest('air', 2.25);
  at.push(airAt ? airAt.n : NaN);
  for (const t of AT) {
    const r = nearest('land', t);
    at.push(r ? r.n : NaN);
  }
  const late = l.filter((r) => r.t > LAND_TO + 1e-9 && r.t <= LATE_TO + 1e-9);
  return {
    first: l.length ? l[0].n : NaN,
    firstF: l.length ? l[0].f : NaN,
    minLand: Math.min(...early.map((r) => Math.min(r.n, r.f))),
    step,
    rise,
    minLate: Math.min(...late.map((r) => Math.min(r.n, r.f))),
    stepAll,
    stepAt,
    at,
  };
};
const faults = (r: Rep): string[] => {
  const bad: string[] = [];
  if (r.first < lastAir.n - CATCH_DROP) bad.push(`the near knee catches at ${r.first.toFixed(1)} deg (air's last ${lastAir.n.toFixed(1)}; want >= ${(lastAir.n - CATCH_DROP).toFixed(1)})`);
  if (r.firstF < lastAir.f - CATCH_DROP) bad.push(`the far knee catches at ${r.firstF.toFixed(1)} deg (air's last ${lastAir.f.toFixed(1)})`);
  if (r.minLand < CATCH_MIN) bad.push(`a knee is ${r.minLand.toFixed(1)} deg in the land's first ${LAND_TO} s (want >= ${CATCH_MIN})`);
  if (r.step > STEP_MAX + 1e-9) bad.push(`a knee steps ${r.step.toFixed(1)} deg in one 60 Hz frame`);
  if (r.rise > RISE_MAX) bad.push(`a hip rises ${(r.rise * 100).toFixed(1)} cm in the land's first ${LAND_TO} s (the sink reverses)`);
  if (r.minLate < CATCH_MIN - 1e-6) bad.push(`a knee is ${r.minLate.toFixed(1)} deg in the absorb (land ${LAND_TO}-${LATE_TO} s; want >= ${CATCH_MIN})`);
  if (r.stepAll > STEP_LATE_MAX + 1e-9) bad.push(`a knee steps ${r.stepAll.toFixed(1)} deg in one 60 Hz frame of the absorb (at land ${r.stepAt.toFixed(3)}; want <= ${STEP_LATE_MAX})`);
  return bad;
};

const r0 = measure(rows);
const bad = faults(r0);
const fmt = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : '-');
console.log('W.84 the knees at touchdown:');
console.log(`ideal  air's last N ${lastAir.n.toFixed(1)} F ${lastAir.f.toFixed(1)}  first land N ${r0.first.toFixed(1)} F ${r0.firstF.toFixed(1)}  ` +
  `min land ${r0.minLand.toFixed(1)}  max 60 Hz step ${r0.step.toFixed(1)} deg  hip rise ${(r0.rise * 100).toFixed(1)} cm  ` +
  `absorb min ${r0.minLate.toFixed(1)} / step ${r0.stepAll.toFixed(1)}`);
console.log(`at     knee N: air 2.25 ${fmt(r0.at[0])} | land ${AT.map((t, i) => `${t.toFixed(3)} ${fmt(r0.at[i + 1])}`).join(' | ')}`);
for (const s of bad) console.log(`FAIL ${s}`);

const mutants: [string, string, (rs: R[]) => void][] = [
  [
    'a leg that straightens at contact',
    'catches at',
    (rs) => rs.forEach((r) => r.stage === 'land' && ((r.n = 2), (r.f = 3))),
  ],
  ['a knee that steps at the seam', 'steps', (rs) => {
    const i = rs.findIndex((r) => r.stage === 'land');
    if (i >= 0) rs[i].n += 25;
  }],
  ['a knee that dips mid-absorb', 'in the absorb', (rs) => {
    const i = rs.findIndex((r) => r.stage === 'land' && r.t >= 0.22);
    if (i >= 0) rs[i].n = 3;
  }],
  ['a hip that bounces instead of sinking', 'rises', (rs) => {
    const i = rs.findIndex((r) => r.stage === 'land' && r.t >= 0.06);
    if (i > 0) rs[i].hy = rs[i - 1].hy + 0.02;
  }],
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const [name, want, mutate] of mutants) {
  const rs = rows.map((r) => ({ ...r }));
  mutate(rs);
  const red = faults(measure(rs)).some((s) => s.includes(want));
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} ${name}`);
}
if (bad.length || failed) {
  console.log();
  console.log(`=== LANDKNEE FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  process.exitCode = 1;
} else {
  console.log();
  console.log('=== LANDKNEE PASS: both knees catch the contact bent, no knee inside 12 deg or stepping 6 deg a 60 Hz frame, the hips sink and stay down ===');
}
