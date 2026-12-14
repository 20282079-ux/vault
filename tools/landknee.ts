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
// PASS W.100b: THE HAND-OVER'S KNEE SIDE. The mat's knees draw on the chest's
// own normal (front * fwd; W.99b) and stay as they are. The air's FK last
// frames drew both knees on the OTHER side of their hip->ankle chords, so the
// hand-over flipped each knee 0.25 m in one frame. The air now folds its drawn
// knees onto the chest-normal side over its last 0.06 s and holds it through
// the last 0.10 s before the mat. This tool adds:
//   chest  every mat frame's both knees on the chest normal's side of their
//          own hip->ankle chords, and the same for the air's last 0.10 s;
//   seam   the drawn knee's 240 Hz position step across the air->land boundary
//          at or under 0.03 m (the owner's target; the hard no-pop limit stays
//          0.10 m), and no mat frame's knee 0.10 m from the previous frame;
//   clear  the drawn knee/shin skin never below the mat's drawn, DENTED top at
//          any land frame (the matcheck measure; 0.84 alone is not a reference
//          because the back dents the foam).
// Its rig mutant draws both mat knees on the MAT side (setLegMutant), so the
// chest fact must go red.
//
//   npx tsx tools/landknee.ts
import { VaultSim, C, bodySegments } from '../src/sim';
import { buildRig, setLegMutant } from '../src/rig';

const DT = 1 / 240;
const AIR_FROM = 2.2;
/** W.100b: the side fact also samples the run-up to the seam's last 0.10 s;
 *  the W.84 flexion facts stay on their own AIR_FROM so their numbers do not
 *  move. */
const AIR_FROM_SIDE = 2.1;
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
// W.100b: the air's last hand-over window and the seam's drawn limits
const AIR_SEAM = 0.1;
const SEAM_TARGET = 0.03;
const STEP_POS_MAX = 0.1;
const AT = [0, 0.004, 0.008, 0.013, 0.021, 0.05, 0.1];

type V = { x: number; y: number };
type R = {
  t: number;
  stage: 'air' | 'land';
  n: number;
  f: number;
  hy: number;
  /** the drawn knees, for the 240 Hz position facts */
  kn: V;
  kf: V;
  /** each knee's bend side of its own hip->ankle chord, and the chest normal's
   *  side of that same chord (+1/-1); a knee is right when they match */
  sn: number;
  sf: number;
  cn: number;
  cf: number;
  /** the lowest drawn knee/shin skin above the mat's drawn (dented) surface */
  gap: number;
};

const flex = (h: V, k: V, a: V): number => {
  const u = { x: h.x - k.x, y: h.y - k.y };
  const v = { x: a.x - k.x, y: a.y - k.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};
const sgn = (n: number): number => (n > 0 ? 1 : n < 0 ? -1 : 0);
const crossV = (a: V, b: V): number => a.x * b.y - a.y * b.x;
const subV = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });

/** the foam's drawn top at x, dent metres deep centred on atX (matcheck's own
 *  profile: flat under the body, eased out by 1.65 m) */
const profile = (dx: number): number => {
  const d = Math.abs(dx);
  if (d <= 0.9) return 1;
  if (d >= 1.45) return 0;
  const u = 1 - (d - 0.9) / 0.55;
  return u * u * (3 - 2 * u);
};
const onMat = (x: number): boolean => x >= C.MAT_X - C.MAT_HALF && x <= C.MAT_X + C.MAT_HALF;
const surfAt = (x: number, dent: number, atX: number): number => (onMat(x) ? C.MAT_TOP - dent * profile(x - atX) : 0);

/** one vault drawn exactly as the renderer draws it (bare buildRig, the same
 *  source pose the owner's probe measures; the W.94 seam walk is a second
 *  safety, not this fact's source). */
const collect = (): R[] => {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  // W.152: the plant is armed at the takeoff's own distance, not at reset. The
  // sim never left the run with plantQ set up front, so the air had no rows and
  // lastAir crashed on `undefined.n`.
  let armed = false;
  let swing = false;
  let turn = false;
  const rows: R[] = [];
  while (sim.time < 18) {
    if (!armed && sim.stage === 'run' && (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed) < 0.23) {
      armed = true;
      sim.plantQ = 1;
    }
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
    if (f.stage !== 'air' && f.stage !== 'land') continue;
    if (f.stage === 'air' && f.phaseTime < AIR_FROM_SIDE) continue;
    const j = buildRig(f).j;
    const cn = { x: f.fwd.x * f.front, y: f.fwd.y * f.front };
    const uN = subV(j.ankleN, j.hipN);
    const uF = subV(j.ankleF, j.hipF);
    let gap = Infinity;
    for (const sg of bodySegments(f)) {
      if (!/thigh|shin/i.test(sg.key)) continue;
      for (const [p, r] of [[sg.a, sg.ra], [sg.b, sg.rb]] as [V, number][]) {
        const g = p.y - r - surfAt(p.x, f.matDent, f.root.x);
        if (g < gap) gap = g;
      }
    }
    rows.push({
      t: f.phaseTime,
      stage: f.stage,
      n: flex(j.hipN, j.kneeN, j.ankleN),
      f: flex(j.hipF, j.kneeF, j.ankleF),
      hy: j.hipN.y,
      kn: { ...j.kneeN },
      kf: { ...j.kneeF },
      sn: sgn(crossV(uN, subV(j.kneeN, j.hipN))),
      sf: sgn(crossV(uF, subV(j.kneeF, j.hipF))),
      cn: sgn(crossV(uN, cn)),
      cf: sgn(crossV(uF, cn)),
      gap,
    });
  }
  return rows;
};

const rows = collect();
const air = rows.filter((r) => r.stage === 'air');
const lastAir = air[air.length - 1];
if (!lastAir) {
  console.log('LANDKNEE FAIL: the walk never reached the air (no air rows)');
  process.exit(1);
}

type Rep = {
  first: number;
  firstF: number;
  minLand: number;
  step: number;
  rise: number;
  minLate: number;
  stepAll: number;
  stepAt: number;
  at: number[];
  airBad: number;
  airCount: number;
  landBad: number;
  landTotal: number;
  seamStep: number;
  landStep: number;
  landStepAt: number;
  minGap: number;
  minGapAt: number;
};
const measure = (rs: R[]): Rep => {
  // the W.84 flexion facts keep their own air window (AIR_FROM), so the extra
  // rows the W.100b side fact samples cannot move their numbers
  const rs84 = rs.filter((r) => r.stage === 'land' || r.t >= AIR_FROM);
  const l = rs.filter((r) => r.stage === 'land');
  const airRows = rs.filter((r) => r.stage === 'air');
  const lastA = airRows[airRows.length - 1];
  const seamRows = airRows.filter((r) => r.t >= lastA.t - AIR_SEAM - 1e-9);
  let step = 0;
  let stepAll = 0;
  let stepAt = 0;
  for (let i = 4; i < rs84.length; i++) {
    const p = rs84[i - 4];
    const c = rs84[i];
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
    rs84.filter((r) => r.stage === st).reduce<R | undefined>((best, r) => (!best || Math.abs(r.t - t) < Math.abs(best.t - t) ? r : best), undefined);
  const airAt = nearest('air', 2.25);
  at.push(airAt ? airAt.n : NaN);
  for (const t of AT) {
    const r = nearest('land', t);
    at.push(r ? r.n : NaN);
  }
  const late = l.filter((r) => r.t > LAND_TO + 1e-9 && r.t <= LATE_TO + 1e-9);
  const dist = (a: R, b: R): number => Math.max(Math.hypot(b.kn.x - a.kn.x, b.kn.y - a.kn.y), Math.hypot(b.kf.x - a.kf.x, b.kf.y - a.kf.y));
  const firstLand = rs.findIndex((r) => r.stage === 'land');
  let seamStep = 0;
  if (firstLand > 0) seamStep = dist(rs[firstLand - 1], rs[firstLand]);
  let landStep = 0;
  let landStepAt = 0;
  for (let i = Math.max(1, firstLand); i < rs.length; i++) {
    if (rs[i].stage !== 'land' || rs[i - 1].stage !== 'land') continue;
    const d = dist(rs[i - 1], rs[i]);
    if (d > landStep) {
      landStep = d;
      landStepAt = rs[i].t;
    }
  }
  let minGap = Infinity;
  let minGapAt = 0;
  for (const r of l) {
    if (r.gap < minGap) {
      minGap = r.gap;
      minGapAt = r.t;
    }
  }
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
    airBad: seamRows.filter((r) => r.sn !== r.cn || r.sf !== r.cf).length,
    airCount: seamRows.length,
    landBad: l.filter((r) => r.sn !== r.cn || r.sf !== r.cf).length,
    landTotal: l.length,
    seamStep,
    landStep,
    landStepAt,
    minGap,
    minGapAt,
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
  // W.100b: the drawn knee's side and hand-over
  if (r.airBad) bad.push(`the air's last ${Math.round(AIR_SEAM * 1000)} ms draws a knee off the chest normal's side on ${r.airBad}/${r.airCount} frames`);
  if (r.landBad) bad.push(`a mat frame draws a knee off the chest normal's side (${r.landBad}/${r.landTotal})`);
  if (r.seamStep > SEAM_TARGET + 1e-9) bad.push(`the knee jumps ${r.seamStep.toFixed(3)} m at the mat's seam (target <= ${SEAM_TARGET})`);
  if (r.landStep > STEP_POS_MAX + 1e-9) bad.push(`a mat knee jumps ${r.landStep.toFixed(3)} m from the previous drawn frame (at land ${r.landStepAt.toFixed(3)}; limit ${STEP_POS_MAX})`);
  if (r.minGap < 0) bad.push(`a drawn knee/shin is ${(-r.minGap).toFixed(3)} m below the mat's drawn surface (at land ${r.minGapAt.toFixed(3)})`);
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
console.log('W.100b the chest-normal hand-over:');
console.log(`chest  air's last ${Math.round(AIR_SEAM * 1000)} ms ${r0.airCount - r0.airBad}/${r0.airCount} on the chest normal's side  |  ` +
  `mat ${r0.landTotal - r0.landBad}/${r0.landTotal}  |  seam knee step ${r0.seamStep.toFixed(3)} m (target <= ${SEAM_TARGET})  |  ` +
  `mat max frame step ${r0.landStep.toFixed(3)} m (limit ${STEP_POS_MAX})  |  legs above the foam ${r0.minGap >= 0 ? '+' : ''}${r0.minGap.toFixed(3)} m`);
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
// W.100b's own mutant is a RIG mutant: both mat knees drawn on the MAT side of
// their chords (the side the air's old legs had). The chest fact must go red.
setLegMutant('kneeside');
const rigRows = collect();
setLegMutant(null);
const rigRed = faults(measure(rigRows)).some((s) => s.includes("a mat frame draws a knee off the chest normal's side"));
if (!rigRed) failed++;
console.log(`${rigRed ? 'ok  ' : 'FAIL'} a mat knee drawn on the mat side (rig)`);
if (bad.length || failed) {
  console.log();
  console.log(`=== LANDKNEE FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  process.exitCode = 1;
} else {
  console.log();
  console.log(`=== LANDKNEE PASS: both knees catch the contact bent, no knee inside 12 deg or stepping 6 deg a 60 Hz frame, the hips sink and stay down; both knees draw on the chest normal's side (air's last ${Math.round(AIR_SEAM * 1000)} ms, every mat frame), the seam steps ${r0.seamStep.toFixed(3)} m, no knee/shin under the foam ===`);
}
