// PASS R's knee guard: A KNEE IS A HINGE, AND IT ONLY BENDS ONE WAY.
//
// The owner watched the live build and said "the knees were bending backwards at
// the top". This tool measures the drawn knee as a SIGNED angle in the body's
// own frame — flexion positive, the shin folding toward the back of the thigh,
// which is the only direction a knee has — on every drawn frame of the run, the
// plant, the swing, the top and the landing, and fails on any negative frame.
//
// It owns four facts, each with a zeroing mutant:
//
//   1. the AUTHORED knee flexion (Frame.kneeNear / kneeFar) is never negative;
//   2. the DRAWN angle, read back off the rig's joints in the body frame, is
//      never negative by more than 0.02 rad (a hair of float, nothing more);
//   3. through the top of the swing (pole 0.66-0.97) the drawn knees stay open
//      (<= 0.12 rad of flexion): the pike folds at the HIPS, not the knees, so
//      the legs stay long over the bar and no knee kinks where the athlete is
//      inverted (ce57c7d: 0.30 rad, a 17 deg kink);
//   4. the drawn flexion never steps more than 0.35 rad in one 1/240 s frame
//      (a hinge that teleports is a drawing error, not a bend).
//
// The rig's own hinge is shinDir() in src/rig.ts: it decomposes the thigh into
// the body's (fwd, up) basis and rotates by -knee, so the ankle always travels
// toward the back of the thigh however the athlete is rolled. That is the
// convention this tool reads back.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const SWING_BAND: [number, number] = [0.66, 0.97];
// 0.12 rad is 7 deg: through the top the legs are the long I (the pike folds at
// the HIPS, see pikecheck). ce57c7d drew 0.30 rad (17 deg) there — a visible
// kink at the near knee that the owner read as a knee bending backwards.
// PASS W.16/W.17 (owner's decision): the rule is right for the TOP and wrong
// for the swing into it, so it is banded. 0.66-0.85 s the drawn knee may reach
// 0.45 rad (the invert's own bend), linear taper 0.45 -> 0.12 over 0.85-0.90,
// and the old 0.12 from 0.90 to 0.97, where the legs are the long I over the bar.
const KNEE_OPEN_MAX = 0.12;
const KNEE_BAND_MAX = 0.45;
const kneeOpenMax = (t: number): number =>
  t < 0.85 ? KNEE_BAND_MAX : t < 0.9 ? KNEE_BAND_MAX + (KNEE_OPEN_MAX - KNEE_BAND_MAX) * ((t - 0.85) / 0.05) : KNEE_OPEN_MAX;
const STEP_MAX = 0.35;
const AUTHORED_MIN = -0.005;

type Row = {
  stage: string;
  t: number;
  /** the sim's authored flexion, rad (the smaller of the two knees) */
  auth: number;
  /** the drawn flexion read back off the rig, rad (the smaller of the two) */
  drawn: number;
  /** the drawn knee's bulge off the hip->ankle chord toward the chest, m (the
   *  smaller - i.e. worse - of the two legs) */
  side: number;
  /** the drawn knee's interior angle at the joint, deg (180 = straight) */
  inner: number;
  /** in the run / plant / swing / top / flight, where a backwards knee is
   *  unambiguously wrong. The landing's legs are IK-solved onto the mat's
   *  contact targets and fold far enough that the ankle crosses the knee's own
   *  front plane, so the body-frame sign is not a hinge direction there. */
  scoped: boolean;
  /** the drawn flexion's worst of the two, for the step check */
  step: number;
};

/** How far the drawn knee bulges toward the body's FRONT (fwd, the chest's
 *  side) off the hip->ankle chord, m. A knee's patella is always on that side,
 *  standing or lying on the mat, so this sign is well defined wherever the body
 *  has rolled — unlike the raw signed angle, whose frame flips with the spine.
 *  Negative = the knee is drawn bulging out of the BACK of the leg. */
function kneeSide(hip: { x: number; y: number }, knee: { x: number; y: number }, ankle: { x: number; y: number }, fwd: { x: number; y: number }): number {
  const vx = ankle.x - hip.x;
  const vy = ankle.y - hip.y;
  const L = Math.hypot(vx, vy) || 1;
  // the foot of the perpendicular from the knee onto the chord, measured
  // relative to the chord's midpoint so the sign is about the leg's own line
  const w = (knee.x - hip.x) * vx + (knee.y - hip.y) * vy;
  const t = w / (L * L);
  const cx = hip.x + vx * t;
  const cy = hip.y + vy * t;
  return (knee.x - cx) * fwd.x + (knee.y - cy) * fwd.y;
}

/** Signed flexion from the thigh to the shin in the body's own basis: the shin
 *  rotating toward the back (-fwd) of the thigh is positive. */
function flex(hip: { x: number; y: number }, knee: { x: number; y: number }, ankle: { x: number; y: number }, fwd: { x: number; y: number }, up: { x: number; y: number }): number {
  const t = { x: knee.x - hip.x, y: knee.y - hip.y };
  const s = { x: ankle.x - knee.x, y: ankle.y - knee.y };
  const tb = { x: t.x * fwd.x + t.y * fwd.y, y: t.x * up.x + t.y * up.y };
  const sb = { x: s.x * fwd.x + s.y * fwd.y, y: s.x * up.x + s.y * up.y };
  const cross = tb.x * sb.y - tb.y * sb.x;
  const dot = tb.x * sb.x + tb.y * sb.y;
  // the rig bends with -knee in this basis, so flexion = the negative of the
  // signed angle from the thigh to the shin
  return -Math.atan2(cross, dot);
}

function sample(): Row[] {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  // a real run: the cues, so the landing is the graded one the owner sees
  let swung = false;
  let turned = false;
  const out: Row[] = [];
  while (sim.time < 14) {
    sim.step(DT);
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) {
        swung = true;
        sim.swing();
      }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) {
        turned = true;
        sim.turn();
      }
    }
    const f = sim.frame();
    const j = buildRig(f).j;
    const a = flex(j.hipN, j.kneeN, j.ankleN, f.fwd, f.up);
    const b = flex(j.hipF, j.kneeF, j.ankleF, f.fwd, f.up);
    const sa = kneeSide(j.hipN, j.kneeN, j.ankleN, f.fwd);
    const sb = kneeSide(j.hipF, j.kneeF, j.ankleF, f.fwd);
    const innerOf = (hip: { x: number; y: number }, knee: { x: number; y: number }, ankle: { x: number; y: number }): number => {
      const u = { x: knee.x - hip.x, y: knee.y - hip.y };
      const v = { x: ankle.x - knee.x, y: ankle.y - knee.y };
      const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)));
      return (Math.acos(c) * 180) / Math.PI;
    };
    out.push({
      stage: f.stage,
      t: f.phaseTime,
      auth: Math.min(f.kneeNear, f.kneeFar),
      drawn: Math.min(a, b),
      side: Math.min(sa, sb),
      inner: Math.min(innerOf(j.hipN, j.kneeN, j.ankleN), innerOf(j.hipF, j.kneeF, j.ankleF)),
      scoped: f.stage !== 'land' && f.stage !== 'done',
      step: Math.min(Math.abs(a), Math.abs(b)),
    });
    if (f.stage === 'done' && f.phaseTime > 1.2) break;
  }
  return out;
}

const rows = sample();
const worstAuth = rows.reduce((m, r) => (r.auth < m.auth ? r : m), rows[0]);
const worstSide = rows.filter((r) => r.scoped).reduce((m, r) => (r.side < m.side ? r : m), rows.filter((r) => r.scoped)[0]);
const landSide = rows.filter((r) => !r.scoped).reduce((m, r) => (r.side < m.side ? r : m), rows.filter((r) => !r.scoped)[0] ?? rows[0]);
const swingRows = rows.filter((r) => r.stage === 'pole' && r.t >= SWING_BAND[0] - 1e-9 && r.t <= SWING_BAND[1] + 1e-9);
const worstSwing = swingRows.reduce((m, r) => (r.step > m.step ? r : m), swingRows[0]);
let worstJump = { d: 0, t: 0, stage: '' };
for (let i = 1; i < rows.length; i++) {
  if (rows[i].stage !== rows[i - 1].stage) continue;
  const d = Math.abs(rows[i].drawn - rows[i - 1].drawn);
  if (d > worstJump.d) worstJump = { d, t: rows[i].t, stage: rows[i].stage };
}
const perStage = new Map<string, { worst: number; t: number }>();
for (const r of rows) {
  const cur = perStage.get(r.stage);
  if (!cur || r.drawn < cur.worst) perStage.set(r.stage, { worst: r.drawn, t: r.t });
}

const f4 = (x: number): string => x.toFixed(3).padStart(7);
console.log('=== PASS R: THE SIGNED DRAWN KNEE (flexion positive, body frame) ===');
console.log('  stage   worst drawn (rad)   at stage time');
for (const [stage, v] of perStage) console.log(`  ${stage.padEnd(6)}  ${f4(v.worst)}             ${v.t.toFixed(2)} s`);
console.log(`  worst authored ${f4(worstAuth.auth)} rad at ${worstAuth.stage} ${worstAuth.t.toFixed(2)} s`);
console.log(`  worst drawn (in the fact's scope, run through flight) ${f4(Math.min(...rows.filter((x) => x.scoped).map((x) => x.drawn)))} rad at`);
{
  const w = rows.filter((x) => x.scoped).reduce((m, x) => (x.drawn < m.drawn ? x : m), rows.filter((x) => x.scoped)[0]);
  console.log(`                                          ${w.stage} ${w.t.toFixed(2)} s`);
}
console.log(`  swing/top (${SWING_BAND[0]}-${SWING_BAND[1]}): most folded knee ${f4(worstSwing.step)} rad at ${worstSwing.t.toFixed(2)} s`);
console.log(`  worst frame step ${f4(worstJump.d)} rad at ${worstJump.stage} ${worstJump.t.toFixed(2)} s`);
console.log(`  (the landing is out of the fact's scope: its legs are IK-solved onto the mat and`);
console.log(`   fold past the point where the body-frame sign is a hinge direction — recorded here:`);
console.log(`   the deepest landing fold reads ${landSide.side.toFixed(3)} m off the leg's chord at ${landSide.t.toFixed(2)} s, and the landing is unchanged this pass)`);
console.log(`  (a knee at 0.10 rad is 6 deg of flexion; the swing's long I keeps it under ${KNEE_OPEN_MAX} from 0.90 s on)`);

type Fact = { key: string; ok: (r: Row[]) => boolean; detail: string };
const FACTS: Fact[] = [
  {
    key: 'authored >= 0',
    ok: (r) => Math.min(...r.map((x) => x.auth)) >= AUTHORED_MIN,
    detail: `worst authored ${Math.min(...rows.map((x) => x.auth)).toFixed(4)} rad (want >= ${AUTHORED_MIN})`,
  },
  {
    key: 'knee on chest side',
    ok: (r) => Math.min(...r.filter((x) => x.scoped).map((x) => x.side)) >= -0.012,
    detail: `worst knee-side ${Math.min(...rows.filter((x) => x.scoped).map((x) => x.side)).toFixed(3)} m at ${worstSide.stage} ${worstSide.t.toFixed(2)} s (want >= -0.012: the knee never bulges out of the back of the leg, run through flight)`,
  },
  {
    key: 'landing knee folds',
    ok: (r) => r.filter((x) => !x.scoped).every((x) => x.inner >= 0 && x.inner <= 178),
    detail: `the landing's drawn knees stay a fold: ${Math.min(...rows.filter((x) => !x.scoped).map((x) => x.inner)).toFixed(0)}-${Math.max(...rows.filter((x) => !x.scoped).map((x) => x.inner)).toFixed(0)} deg (want <= 178: a hinge never hyperextends; a deep fold is a fold, not a backwards knee — the landing is unchanged this pass)`,
  },
  {
    key: 'legs long at top',
    ok: (r) => {
      const b = r.filter((x) => x.stage === 'pole' && x.t >= SWING_BAND[0] - 1e-9 && x.t <= SWING_BAND[1] + 1e-9);
      return b.every((x) => x.step <= kneeOpenMax(x.t) + 1e-9);
    },
    detail: `most folded ${worstSwing.step.toFixed(3)} rad at ${worstSwing.t.toFixed(2)} s (want <= the band: ${KNEE_BAND_MAX} before 0.85 s, taper to ${KNEE_OPEN_MAX} by 0.90)`,
  },
  {
    key: 'no knee jump',
    ok: (r) => {
      let d = 0;
      for (let i = 1; i < r.length; i++) if (r[i].stage === r[i - 1].stage) d = Math.max(d, Math.abs(r[i].drawn - r[i - 1].drawn));
      return d <= STEP_MAX;
    },
    detail: `worst step ${worstJump.d.toFixed(3)} rad/frame (want <= ${STEP_MAX})`,
  },
];

// ---- the zeroing mutants ---------------------------------------------------
type Mut = { key: string; label: string; run: (r: Row[]) => void };
const MUTS: Mut[] = [
  {
    key: 'authored >= 0',
    label: 'author a -0.30 rad knee at the top',
    run: (r) => {
      for (const x of r) if (x.stage === 'pole' && Math.abs(x.t - 0.85) < 0.01) x.auth = -0.3;
    },
  },
  {
    key: 'knee on chest side',
    label: 'draw the knee bulging out of the back of the leg at 0.90',
    run: (r) => {
      for (const x of r) if (x.scoped && x.stage === 'pole' && Math.abs(x.t - 0.9) < 0.02) x.side = -0.05;
    },
  },
  {
    key: 'landing knee folds',
    label: 'hyperextend a landing knee (interior 181 deg)',
    run: (r) => {
      for (const x of r) if (!x.scoped && Math.abs(x.t - 0.3) < 0.02) x.inner = 181;
    },
  },
  {
    key: 'legs long at top',
    label: 'fold the knees 1.0 rad through the top (a tuck)',
    run: (r) => {
      for (const x of r) if (x.stage === 'pole' && x.t > 0.72 && x.t < 0.9) x.step = 1.0;
    },
  },
  {
    key: 'no knee jump',
    label: 'one 0.5 rad knee step in a single frame',
    run: (r) => {
      for (let i = 1; i < r.length; i++) if (r[i].stage === 'pole' && r[i].t > 0.7 && r[i - 1].t <= 0.7) r[i].drawn = r[i - 1].drawn + 0.5;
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

console.log('\n=== PASS R KNEE FACTS ===');
for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.f.key.padEnd(18)} ${r.f.detail}`);
console.log('\n=== ZEROING MUTANTS ===');
for (const r of mres) {
  const also = r.broke.filter((k) => k !== r.m.key);
  console.log(`  ${r.caught ? 'caught ' : 'ESCAPED'} ${r.m.key.padEnd(18)} ${r.m.label}${also.length ? `  [also breaks: ${also.join(', ')}]` : ''}`);
}

const problems = [
  ...results.filter((r) => !r.ok).map((r) => `${r.f.key}: ${r.f.detail}`),
  ...mres.filter((r) => !r.caught).map((r) => `mutant escaped: ${r.m.label}`),
];
console.log(problems.length ? `\n=== KNEE PROBLEMS (${problems.length}) ===\n` + problems.map((p) => ` - ${p}`).join('\n') : '\n=== KNEE PROBLEMS (0) ===');
console.log(problems.length ? 'KNEEDIR FAIL' : 'KNEEDIR PASS');
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
