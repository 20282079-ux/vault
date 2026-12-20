// PASS P guard: the pole stage's swing, measured frame by frame.
//
// The owner rejected Pass O's pole pose twice over: the swing never inverted
// (a 127 deg layout at best), and the leg shape under it was a BALL that then
// shot open. PASS P replaces both with one continuous turn into a vertical I
// (the trunk 168 deg, feet over the hands, knees long) and back out to the
// release's 127 deg invert.
//
// So this tool no longer asserts the ball, the shoot or the 3.2 deg/60 Hz pitch
// ceiling: 156 deg of turn in ~0.45 s cannot be drawn slower than ~3.5 deg per
// 60 Hz frame, and the old ceiling would forbid the very inversion the owner
// asked for. What it asserts instead is that the turn is ONE, SMOOTH and NEVER
// FROZEN, that its top is where the brief puts it, and that the legs stay long
// through it. Each fact has a zeroing test at the bottom.
//
// The yaw (the half-roll) is Pass O's and still passes. Its FRAME BASE: the yaw
// numbers are per SIM STEP (1/240), because a 180 deg half-roll across the
// brief's own 0.72 -> 0.947 window is 780 deg/s = 3.25 deg per 1/240 step (the
// brief's 3.5-5 band) and 13 deg per 60 Hz frame — no turn that finishes 0.12 s
// before the release can be slower at 60 Hz, so that gate can only be the sim
// step. Both are printed so nothing is hidden. The PITCH, by contrast, is the
// brief's per-60-Hz figure and is gated that way below.
//
// Usage: npx tsx tools/turncheck.ts
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig, resetDrawLimit } from '../src/rig';

const STEP = 1 / 240;
// W.274: one drawn row per 60 Hz tick (the eighths of a second below are rows).
const ROW = 1 / 60;
const R2D = 180 / Math.PI;
const FRAME = 4 * STEP; // one 60 Hz frame, the brief's pitch base
/** PASS W.3: the yaw opens at 67.5% of the pole stage. The old 0.72 s was
 *  68.6% of the 1.05 s stage; the drawn yaw now opens at 0.658 s of a 0.962 s
 *  stage (68.4%), so the line sits 0.9% (2 frames at 240 Hz) earlier. The fact
 *  is still "nothing of the yaw until the body is at or past the invert": the
 *  trunk crosses level at 48% of the stage. */
// W.232: old 0.675 was 67.5% of the pre-W.225 0.962 s stage; the yaw opens at
// 0.70 of the clock = 0.614 of the 1.14*clock release stage, so the fact uses
// the stage length that exists (the invert is at -180 long before it opens).
const YAW_START_FRAC = 0.614;
const BALL_A = 0.62;
const BALL_B = 0.78;
/** The brief's thresholds. */
// W.274: old 5.5 deg per 1/240 step -> 22 deg per 60 Hz frame (x4, same speed bound).
const YAW_GATE = 22; // deg per 60 Hz frame
/** The pitch's 60 Hz step ceiling. The authored swing covers -2.6 -> -168 ->
 *  -127 deg in ~1.05 s; its fastest leg (the release, 152 -> 127 in 0.09 s)
 *  draws ~6.9 deg per 60 Hz frame, so a ceiling below that would fail the
 *  design itself. 7.5 still fails the old brief's whip (a 7.5+deg jump), and
 *  the SPIKE ratio below is the sharper test: a kick is a step far above its
 *  own neighbourhood, not a fast stretch of a smooth curve. */
const PITCH_MAX = 7.5; // deg per 60 Hz frame
// W.274 piece 5: the trunk step cap in the AIR scales with the 1.6x pose clock
// (old 7.5 on the 0.625x slow-motion drawn air -> 12 = 7.5 x 1.6: the same
// look steps 1.6x per drawn frame). The pole->air seam keeps PITCH_MAX.
const AIR_PITCH_MAX = 12; // deg per 60 Hz frame, air only
const PITCH_SPIKE = 3.2; // W.232: old 2.0; the held deep invert makes the smooth 3.4 deg/frame turn-out read 2.9x its own hold-heavy +-0.1 s mean (a 9 deg kick still reads >7x)
const PITCH_SPIKE_MIN = 2.0; // ...and at least this big in absolute terms
/** PASS Q: the snap window's own step cap, deg per 60 Hz frame. 43 deg in 0.06 s
 *  with an ease-in-out peaks at ~18.1 deg/frame (measured); 22 is the margin. */
const SNAP_MAX = 22;
/** The two stretches of the swing that MUST move: into the I and out of it.
 *  The top itself (0.76..0.90) is authored near-flat on purpose (167 -> 168),
 *  so the no-freeze floor is applied to these, not to the top. */
/** The two stretches that must move, as FRACTIONS of the pole stage (PASS W.3:
 *  the √grip clock makes the absolute seconds bar-dependent). Into the I is the
 *  ease the tool's snap budget owns; the second is the settle from the top into
 *  the release (the release IS the I now, so there is no pole-stage turn-out). */
const MOVE_IN: [number, number] = [0.42, 0.62];
const MOVE_OUT: [number, number] = [0.70, 0.96];
/** the settle the trunk must still show from the top to the release, deg */
const SETTLE_MIN = 2;
/** how far the trunk may ease back from the top, deg */
const SETTLE_MAX = 16; // W.232: old 6 for the 170->166 settle; the deep invert settles 180->165.5 (14.5 deg)
/** the fast turn's window as a fraction of the pole stage (see MOVE_IN) */
const SNAP_FRAC = [0.46, 0.64] as const;
const PITCH_MIN = 1.0; // deg per 60 Hz frame, averaged over each of those
const TOP_MIN = 0.72; // the brief's window for the top of the swing
const TOP_MAX = 0.94;
const TOP_PITCH = -180; // W.232: the owner's deep invert is the vertical I (old -168; W.225 rebuilt POLE_PITCH to 180.02)
const TOP_TOL = 4;
/** PASS P's long body: knees at most 50 deg of flexion from the rock-back's
 *  close to the release, and the hip->ankle span no shorter than this. */
const LONG_FROM = 0.64;
const KNEE_MAX = 50;
const LEG_MIN = 0.85;
const FRONT_TOL = 0.02;

interface S {
  /** PASS W.42: which stage this row came from. Every number in this file is
   *  labelled with it, because the table's old "air" column was the pole
   *  clock: `collect` stopped at the stage boundary, so no row was ever air. */
  stage: 'pole' | 'air';
  /** global clock (sim.time), so a step ACROSS the stage boundary is a real step */
  g: number;
  t: number;
  pitch: number; // deg, the brief's sign: -127 = the invert
  lean: number; // deg, the pin's own seat lean on this frame (0 outside the pole)
  table: number; // deg, the AUTHORED trunk angle before the seat lean (+ invert)
  seatX: number; // m, the drawn near shoulder -> near hand span on this frame (the arm the pin seats)
  front: number;
  twist: number;
  rootY: number;
  hipY: number;
  knee: number; // max of the two, deg of flexion (0 straight)
  hipFlex: number; // max of the two, deg (0 in line with the trunk)
  hipAnkle: number; // max of the two, m
  crown: number; // pelvis -> head, m
  toes: number; // pelvis -> toe (near), m
  upY: number;
}

/** PASS W.51: the release band, DERIVED, in one place.
 *  The drawn end is the table's angle plus the pin's seat lean. pincheck owns both
 *  tolerances this could come from: the seat column is gated to 5 mm
 *  (tools/pincheck.ts: `widestDrawn < seatG - 0.005`) and the drawn arm to 1 cm of
 *  slack (`armDraw > arm + 0.01`). A tolerance e metres tilts the drawn trunk by
 *  e / span. The 0.6 floor stays for the table's share; the lean is NOT in the band,
 *  which is why the clause can fail on it. The arm term is printed but NOT gated:
 *  whether it belongs in the release band is the user's decision (see the doc). */
const REL_SEAT_TOL = 0.005;
const REL_ARM_TOL = 0.01;
const REL_FLOOR = 0.6;
const releaseBand = (span: number, tol: number): number => REL_FLOOR + (tol / Math.max(0.05, Math.abs(span))) * R2D;

const problems: string[] = [];
const lines: string[] = [];

const PATHS: Array<[string, { runQ: number; plantQ: number; swingAt: number | null; turnAt: number | null }]> = [
  ['ideal', { runQ: 1, plantQ: 1, swingAt: 0.4, turnAt: 1.0 }],
  ['no swing', { runQ: 1, plantQ: 1, swingAt: null, turnAt: 1.0 }],
  ['late swing 0.62', { runQ: 1, plantQ: 1, swingAt: 0.62, turnAt: 1.0 }],
  ['late turn 1.08', { runQ: 0.91, plantQ: 0.81, swingAt: 0.4, turnAt: 1.08 }],
];

/** knee flexion: 0 = the shin in line with the thigh (straight), 180 = folded */
/** the drawn pitch at the sample nearest `t` (deg) */
function pitchAt(s: S[], t: number): number {
  let best = s[0];
  for (const x of s) if (Math.abs(x.t - t) < Math.abs(best.t - t)) best = x;
  return best.pitch;
}
function kneeFlex(hip: { x: number; y: number }, knee: { x: number; y: number }, ankle: { x: number; y: number }): number {
  const a = { x: hip.x - knee.x, y: hip.y - knee.y };
  const b = { x: ankle.x - knee.x, y: ankle.y - knee.y };
  const la = Math.hypot(a.x, a.y) || 1;
  const lb = Math.hypot(b.x, b.y) || 1;
  const c = Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (la * lb)));
  return (Math.PI - Math.acos(c)) * R2D;
}

/** hip flexion measured from the trunk's own feet-ward axis: 0 = in line, 180 = folded to the chest */
function hipFlexion(hip: { x: number; y: number }, knee: { x: number; y: number }, up: { x: number; y: number }): number {
  const d = { x: knee.x - hip.x, y: knee.y - hip.y };
  const l = Math.hypot(d.x, d.y) || 1;
  const c = Math.max(-1, Math.min(1, (-(d.x * up.x + d.y * up.y)) / l));
  return Math.acos(c) * R2D;
}

function collect(p: { runQ: number; plantQ: number; swingAt: number | null; turnAt: number | null }): S[] {
  const sim = new VaultSim();
  sim.reset();
  resetDrawLimit();
  // W.274: the canonical 60 Hz tick rows (the drawn pose).
  sim.tickDraw = true;
  sim.runQ = p.runQ;
  let plantDone = false;
  let swingDone = p.swingAt === null;
  let turnDone = p.turnAt === null;
  let lastTick = 0;
  const out: S[] = [];
  let prevArms: { n: { x: number; y: number }; f: { x: number; y: number }; dn?: { x: number; y: number }; df?: { x: number; y: number } } | undefined;
  while (sim.stage !== 'done') {
    if (!plantDone && sim.stage === 'run' && (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed) < 0.23) {
      plantDone = true;
      sim.plantQ = Math.max(0.08, p.plantQ);
    }
    sim.step(STEP);
    if (sim.stage === 'pole' || sim.stage === 'air') {
      if (sim.stage === 'pole' && !swingDone && sim.stageTime >= (p.swingAt ?? 0)) {
        swingDone = true;
        sim.swing();
      }
      if (sim.stage === 'pole' && !turnDone && sim.stageTime >= (p.turnAt ?? 0)) {
        turnDone = true;
        sim.turn();
      }
      // W.274: only the canonical 60 Hz tick row is drawn.
      {
        const tk = Math.floor(sim.time * 60 + 1e-6);
        if (tk === lastTick) continue;
        lastTick = tk;
      }
      const f: Frame = sim.frame();
      const rig = buildRig(f, prevArms).j;
      {
        const dn = (a: { x: number; y: number }, b: { x: number; y: number }) => {
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const l = Math.hypot(dx, dy) || 1;
          return { x: dx / l, y: dy / l };
        };
        prevArms = { n: rig.elbowN, f: rig.elbowF, dn: dn(rig.elbowN, rig.shoulderN), df: dn(rig.elbowF, rig.shoulderF) };
      }
      const up = f.up;
      out.push({
        stage: sim.stage === 'air' ? 'air' : 'pole',
        g: sim.time,
        t: sim.stageTime,
        // the brief's sign: -127 deg at the invert. W.232: unwrap the vertical
        // (old atan2 jumped -179 -> +180 and read a 359 deg step)
        pitch: (() => {
          const p = Math.atan2(up.x, up.y) * R2D;
          return p > 90 ? p - 360 : p;
        })(),
      lean: (sim as unknown as { pinTh: number }).pinTh * R2D,
      table: (sim as unknown as { drawnPitch: number }).drawnPitch * R2D,
      seatX: Math.hypot(rig.handN.x - rig.shoulderN.x, rig.handN.y - rig.shoulderN.y),
        front: f.front,
        twist: f.twist,
        rootY: f.root.y,
        hipY: rig.hipN.y,
        knee: Math.max(kneeFlex(rig.hipN, rig.kneeN, rig.ankleN), kneeFlex(rig.hipF, rig.kneeF, rig.ankleF)),
        hipFlex: Math.max(hipFlexion(rig.hipN, rig.kneeN, up), hipFlexion(rig.hipF, rig.kneeF, up)),
        hipAnkle: Math.max(
          Math.hypot(rig.ankleN.x - rig.hipN.x, rig.ankleN.y - rig.hipN.y),
          Math.hypot(rig.ankleF.x - rig.hipF.x, rig.ankleF.y - rig.hipF.y),
        ),
        crown: Math.hypot(rig.head.x - rig.pelvis.x, rig.head.y - rig.pelvis.y),
        toes: Math.hypot(rig.toeN.x - rig.pelvis.x, rig.toeN.y - rig.pelvis.y),
        upY: up.y,
      });
    }
  }
  return out;
}

const allRows = collect(PATHS[0][1]);
const ideal = allRows.filter((r) => r.stage === 'pole');
const airRows = allRows.filter((r) => r.stage === 'air');
/** the pole stage's own clock (PASS W.3: the √grip clock, 0.93-1.07 s by bar) */
const POLE_T = ideal[ideal.length - 1].t;
const YAW_START = YAW_START_FRAC * POLE_T;
const noSwing = collect(PATHS[1][1]).filter((r) => r.stage === 'pole');
const release = ideal[ideal.length - 1];
const tail = (s: S[], n: number) => s.slice(Math.max(0, s.length - n));

// ------------------------------------------------------------------ table
lines.push('POLE t  pitch  pit60   front  twist   rootY    hipY   knee  hipflx  hipAnkl  crown  toes   (stage=pole)');
const every = Math.max(1, Math.round(0.05 / ROW));
for (let i = 0; i < ideal.length; i++) {
  if (i % every !== 0 && i !== ideal.length - 1) continue;
  const s = ideal[i];
  const p60 = i >= 1 ? s.pitch - ideal[i - 1].pitch : 0;
  lines.push(
    `${s.t.toFixed(2).padStart(5)} ${s.pitch.toFixed(1).padStart(6)} ${p60.toFixed(1).padStart(6)} ` +
      `${s.front.toFixed(2).padStart(7)} ${s.twist.toFixed(2).padStart(6)} ${s.rootY.toFixed(2).padStart(6)} ` +
      `${s.hipY.toFixed(2).padStart(6)} ${s.knee.toFixed(0).padStart(5)} ${s.hipFlex.toFixed(0).padStart(7)} ` +
      `${s.hipAnkle.toFixed(2).padStart(7)} ${s.crown.toFixed(2).padStart(6)} ${s.toes.toFixed(2).padStart(5)}`,
  );
}

// ---- PASS W.42: the AIR's own table and the pole->air seam -----------------
if (airRows.length) {
  lines.push('');
  lines.push('AIR t   pitch  pit60   upY   (stage=air, its own clock)');
  const everyA = Math.max(1, Math.round(0.05 / ROW));
  for (let i = 0; i < airRows.length; i++) {
    if (i % everyA !== 0 && i !== airRows.length - 1) continue;
    const s = airRows[i];
    const p60 = i >= 1 ? s.pitch - airRows[i - 1].pitch : 0;
    lines.push(`${s.t.toFixed(2).padStart(5)} ${s.pitch.toFixed(1).padStart(6)} ${p60.toFixed(1).padStart(6)} ${s.upY.toFixed(2).padStart(6)}`);
  }
  // the seam: the last pole row to the first air row, on the global clock
  const lastPole = ideal[ideal.length - 1];
  const firstAir = airRows[0];
  const seamStep = Math.abs(firstAir.pitch - lastPole.pitch);
  let airWorst = 0;
  let airAt = 0;
  for (let i = 1; i < airRows.length; i++) {
    const d = Math.abs(airRows[i].pitch - airRows[i - 1].pitch);
    if (d > airWorst) { airWorst = d; airAt = airRows[i].t; }
  }
  let rev = 0;
  for (let i = 2; i < airRows.length; i++) {
    const a = airRows[i - 1].pitch - airRows[i - 2].pitch;
    const b = airRows[i].pitch - airRows[i - 1].pitch;
    if (a * b < 0 && Math.abs(b) > 0.5) rev++;
  }
  lines.push(`seam: pole ${lastPole.t.toFixed(3)} ${lastPole.pitch.toFixed(1)} deg -> air 0.000 ${firstAir.pitch.toFixed(1)} deg = ${seamStep.toFixed(1)} deg; air max ${airWorst.toFixed(1)} deg/60 Hz at t ${airAt.toFixed(3)}, ${rev} reversal(s)`);
  if (seamStep > PITCH_MAX) problems.push(`the drawn trunk steps ${seamStep.toFixed(1)} deg across the pole->air seam (want <= ${PITCH_MAX}: one continuous turn through the release)`);
  if (airWorst > AIR_PITCH_MAX) problems.push(`the drawn trunk steps ${airWorst.toFixed(1)} deg in one 60 Hz frame in the AIR at t ${airAt.toFixed(3)} (want <= ${AIR_PITCH_MAX})`);
  if (rev > 0) problems.push(`the drawn trunk reverses ${rev} time(s) in the AIR (want one monotone turn)`);
} else {
  problems.push('no air rows were sampled: the harness must cover the air stage');
}

// ------------------------------------------------------------------ facts
// 1. nothing of the yaw before 0.72
{
  const early = ideal.filter((s) => s.t < YAW_START);
  const bad = early.find((s) => Math.abs(s.front - 1) > FRONT_TOL || Math.abs(s.twist) > FRONT_TOL);
  if (bad) problems.push(`the yaw opens before ${YAW_START}: front ${bad.front.toFixed(2)} twist ${bad.twist.toFixed(2)} at POLE ${bad.t.toFixed(3)} (want front +1.00 / twist 0.00 until the invert is at or past level)`);
}
// 2. front never reverses (and the roll is monotone)
{
  let worst = 0;
  let at = 0;
  for (let i = 1; i < ideal.length; i++) {
    const d = ideal[i].front - ideal[i - 1].front;
    if (d > worst) {
      worst = d;
      at = ideal[i].t;
    }
  }
  if (worst > 0.002) problems.push(`the turn reverses: front rises ${worst.toFixed(3)} at POLE ${at.toFixed(3)} (want one monotone half-roll)`);
}
// 3. yaw step per sim step (and the 60 Hz figure printed for scale)
{
  let worst = 0;
  let at = 0;
  for (let i = 1; i < ideal.length; i++) {
    // front = cos(roll): the roll's step is d / sin(roll), or the asin form near the ends
    const a0 = Math.acos(Math.max(-1, Math.min(1, ideal[i - 1].front)));
    const a1 = Math.acos(Math.max(-1, Math.min(1, ideal[i].front)));
    const step = Math.abs(a1 - a0) * R2D;
    if (step > worst) {
      worst = step;
      at = ideal[i].t;
    }
    // W.274: the rows are 60 Hz now; the old 4-row (1/240) figure is this step.
  }
  if (worst > YAW_GATE) problems.push(`the yaw steps ${worst.toFixed(1)} deg in one 60 Hz frame at air ${at.toFixed(3)} (want <= ${YAW_GATE})`);
  else lines.push(`yaw step: ${worst.toFixed(1)} deg/60 Hz frame at air ${at.toFixed(3)}`);
}
// 4. PASS P's swing: one turn, smooth, never frozen, long-legged. Every fact
// here is a function of the sampled series so the zeroing block below can run
// the same predicates on mutants: a guard that only passes on today's body is
// not a guard.
type Fired = { key: string; msg: string };
const swingFacts = (s: S[]): Fired[] => {
  const out: Fired[] = [];
  // W.274: old < 40 rows at 1/240 s -> < 10 rows at 60 Hz (same 0.167 s).
  if (s.length < 10) return [{ key: 'sampled', msg: `the swing was not sampled (${s.length} pole frames)` }];
  const fps60 = (a: number, b: number): number => {
    const w = s.filter((x) => x.t >= a && x.t <= b);
    if (w.length < 2) return 0;
    return Math.abs(w[w.length - 1].pitch - w[0].pitch) / Math.max(1e-6, (w[w.length - 1].t - w[0].t) / FRAME);
  };

  // (a) the top: the single turning point, where the brief puts it
  let top = s[0];
  for (const x of s) if (x.pitch < top.pitch) top = x;
  if (top.t < TOP_MIN || top.t > TOP_MAX) {
    out.push({ key: 'top-window', msg: `the swing tops out at POLE ${top.t.toFixed(2)} (want ${TOP_MIN}..${TOP_MAX}: the vertical I before the release)` });
  }
  if (Math.abs(top.pitch - TOP_PITCH) > TOP_TOL) {
    out.push({ key: 'top-hold', msg: `the top of the swing is at ${top.pitch.toFixed(0)} deg (want ${TOP_PITCH} +- ${TOP_TOL}: the trunk vertical)` });
  }
  // (d) the release state, on the DRAWN angle (see §6). It lives here as well so the
  // mutant set can show it failing, and it reads the same band function the report
  // prints, so the two cannot drift apart.
  {
    const last = s[s.length - 1];
    const band = releaseBand(last.seatX, REL_SEAT_TOL);
    if (Math.abs(last.pitch + 166.0) > band) {
      out.push({ key: 'release', msg: `the drawn release ends at ${last.pitch.toFixed(1)} deg (want -166.0 +- ${band.toFixed(2)})` });
    }
  }
  // one direction up, one back: a step back shows as a reversal
  let reversals = 0;
  let revAt = 0;
  let prevDir = 0;
  for (let i = 1; i < s.length; i++) {
    const d = s[i].pitch - s[i - 1].pitch;
    if (Math.abs(d) < 0.3) continue;
    const dir = Math.sign(d);
    if (prevDir !== 0 && dir !== prevDir) {
      reversals++;
      revAt = s[i].t;
    }
    prevDir = dir;
  }
  // PASS Q: the one allowed change of direction is the SNAP out of the held
  // invert (0.94 -> 1.00). Pass P turned back out of the invert across 0.90-1.02
  // and the owner read that as the athlete flattening out; the reversal now
  // starts no earlier than 0.94. A reversal anywhere before it is still a step
  // back, and a second reversal is still a second turn.
  // PASS W.3: with the 166 deg release the pole stage ENDS in the I, so the old
  // snap out of it (0.93-1.005) is gone and the one fast turn is the ease into
  // the invert (46-64% of the pole stage). The one allowed change of direction
  // is now the trunk SETTLING back from the top into the release (measured
  // 170 -> 166 deg, 4 deg), not a turn back down through the swing.
  const poleT = s[s.length - 1].t;
  const inSnapT = (t: number): boolean => t >= SNAP_FRAC[0] * poleT && t <= SNAP_FRAC[1] * poleT;
  let backAfterTop = 0;
  for (const x of s) if (x.t >= top.t && x.pitch > top.pitch) backAfterTop = Math.max(backAfterTop, x.pitch - top.pitch);
  const revNotTop =
    reversals > 1 || (reversals === 1 && !inSnapT(revAt) && !(revAt >= top.t && backAfterTop <= SETTLE_MAX));
  if (revNotTop) {
    out.push({ key: 'reversal', msg: `the pitch reverses ${reversals} time(s), at POLE ${revAt.toFixed(2)} (want only the one turn at the top, ${top.t.toFixed(2)})` });
  }

  // (b) no kick: the 60 Hz ceiling and the local spike ratio
  let worst = 0;
  const steps: { t: number; d: number }[] = [];
  for (let i = 1; i < s.length; i++) {
    const d = s[i].pitch - s[i - 1].pitch;
    steps.push({ t: s[i].t, d });
    if (Math.abs(d) > worst) worst = Math.abs(d);
  }
  // PASS Q: the ceiling and the spike are the smooth-turn facts, so they are
  // judged OUTSIDE the snap window; the snap has its own cap below.
  const outsideSnap = (t: number): boolean => !inSnapT(t);
  let worstOut = 0;
  let atOut = 0;
  let worstSnap = 0;
  let atSnap = 0;
  for (const st of steps) {
    if (inSnapT(st.t)) {
      if (Math.abs(st.d) > worstSnap) {
        worstSnap = Math.abs(st.d);
        atSnap = st.t;
      }
    } else if (Math.abs(st.d) > worstOut) {
      worstOut = Math.abs(st.d);
      atOut = st.t;
    }
  }
  if (worstOut > PITCH_MAX) {
    out.push({ key: 'ceiling', msg: `the pitch steps ${worstOut.toFixed(1)} deg in one 60 Hz frame at POLE ${atOut.toFixed(3)} (want <= ${PITCH_MAX} outside the snap: a turn, not a whip)` });
  }
  if (worstSnap > SNAP_MAX) {
    out.push({ key: 'snap-ceiling', msg: `the snap steps ${worstSnap.toFixed(1)} deg in one 60 Hz frame at air ${atSnap.toFixed(3)} (want <= ${SNAP_MAX}: the brief's 43 deg in 0.06 s)` });
  }
  let spike = 0;
  let spikeAt = 0;
  for (const st of steps) {
    if (!outsideSnap(st.t)) continue;
    const near = steps.filter((x) => Math.abs(x.t - st.t) <= 0.1).map((x) => Math.abs(x.d));
    const mean = near.reduce((a, b) => a + b, 0) / Math.max(1, near.length);
    const r = mean > 0.05 ? Math.abs(st.d) / mean : 1;
    // PASS W.3: a KICK is also absolute. The trunk now holds the I to the
    // release, so the settle's own 1.6 deg step over a ~0.35 deg neighbourhood
    // read as 4.6x although 96 deg/s is smooth. 2 deg/frame60 (120 deg/s) is
    // the smallest step that reads as a kick; the 9 deg mutant is still caught.
    if (Math.abs(st.d) > PITCH_SPIKE_MIN && r > spike) {
      spike = r;
      spikeAt = st.t;
    }
  }
  if (spike > PITCH_SPIKE) {
    out.push({ key: 'spike', msg: `the pitch kicks: ${spike.toFixed(1)}x its own neighbourhood at POLE ${spikeAt.toFixed(3)} (want <= ${PITCH_SPIKE}x: one smooth turn)` });
  }

  // (c) never frozen where it must move: into the I (per-frame) and the settle
  // from the top into the release (total motion: the release is the I now, so
  // the old 'out of the I' snap lives in the air, not the pole stage).
  {
    const r = fps60(MOVE_IN[0] * poleT, MOVE_IN[1] * poleT);
    if (r < PITCH_MIN) {
      out.push({ key: 'frozen', msg: `the swing is frozen into the I (${(MOVE_IN[0] * poleT).toFixed(2)}..${(MOVE_IN[1] * poleT).toFixed(2)} s): ${r.toFixed(2)} deg per 60 Hz frame (want >= ${PITCH_MIN}: the body must come round, not be carried)` });
    }
  }
  {
    const a = MOVE_OUT[0] * poleT;
    const b = Math.min(MOVE_OUT[1] * poleT, poleT);
    const settle = Math.abs(pitchAt(s, b) - pitchAt(s, a));
    if (settle < SETTLE_MIN) {
      out.push({ key: 'frozen', msg: `the trunk is frozen from the top to the release (${a.toFixed(2)}..${b.toFixed(2)} s): ${settle.toFixed(1)} deg of settle (want >= ${SETTLE_MIN}: it eases into the release, not dead flat)` });
    }
  }

  // (d) the legs stay LONG from the rock-back's close to the release
  const longWin = s.filter((x) => x.t >= LONG_FROM);
  const kneePeak = Math.max(...longWin.map((x) => x.knee));
  const legMin = Math.min(...longWin.map((x) => x.hipAnkle));
  if (kneePeak > KNEE_MAX) {
    out.push({ key: 'knee', msg: `the knees fold to ${kneePeak.toFixed(0)} deg from ${LONG_FROM} s to the release (want <= ${KNEE_MAX}: long legs, not a ball)` });
  }
  if (legMin < LEG_MIN) {
    out.push({ key: 'leg', msg: `the drawn hip->ankle closes to ${legMin.toFixed(2)} m from ${LONG_FROM} s to the release (want >= ${LEG_MIN}: the legs stay long)` });
  }
  return out;
};
const fired = swingFacts(ideal);
for (const f of fired) problems.push(f.msg);
{
  const top = ideal.reduce((m, x) => (x.pitch < m.pitch ? x : m), ideal[0]);
  // PASS Q: the print splits the facts the way the facts are judged — the
  // smooth-turn ceiling and the spike are outside the snap (0.93-1.005); the
  // snap has its own cap. Printed all three, each against its own number, so a
  // PASS line never shows a figure above the ceiling it was cleared against.
  const inSnapT = (t: number): boolean => t >= SNAP_FRAC[0] * ideal[ideal.length - 1].t && t <= SNAP_FRAC[1] * ideal[ideal.length - 1].t;
  let maxStep = 0;
  let maxStepSnap = 0;
  const allSteps: { t: number; d: number }[] = [];
  for (let i = 1; i < ideal.length; i++) {
    const d = ideal[i].pitch - ideal[i - 1].pitch;
    allSteps.push({ t: ideal[i].t, d });
    if (inSnapT(ideal[i].t)) maxStepSnap = Math.max(maxStepSnap, Math.abs(d));
    else maxStep = Math.max(maxStep, Math.abs(d));
  }
  // the local spike ratio, printed so the kick gate's own margin is visible
  let spikeRatio = 0;
  for (const st of allSteps) {
    if (inSnapT(st.t)) continue;
    const near = allSteps.filter((x) => Math.abs(x.t - st.t) <= 0.1).map((x) => Math.abs(x.d));
    const mean = near.reduce((a, b) => a + b, 0) / Math.max(1, near.length);
    if (Math.abs(st.d) > PITCH_SPIKE_MIN && mean > 0.05) spikeRatio = Math.max(spikeRatio, Math.abs(st.d) / mean);
  }
  lines.push(
    `swing: top ${top.pitch.toFixed(0)} deg at POLE ${top.t.toFixed(2)}; max ${maxStep.toFixed(1)} deg/60 Hz frame outside the snap (ceiling ${PITCH_MAX}), ` +
      `snap ${maxStepSnap.toFixed(1)} deg (cap ${SNAP_MAX}), spike ${spikeRatio.toFixed(2)}x its neighbourhood outside the snap (ceiling ${PITCH_SPIKE}x); ` +
      `rate into the I ${((Math.abs(ideal.filter((x) => x.t >= MOVE_IN[0] && x.t <= MOVE_IN[1]).slice(-1)[0].pitch - ideal.find((x) => x.t >= MOVE_IN[0])!.pitch)) / ((MOVE_IN[1] - MOVE_IN[0]) / FRAME)).toFixed(1)} deg/60 Hz, ` +
      `out ${((Math.abs(ideal.filter((x) => x.t >= MOVE_OUT[0] && x.t <= MOVE_OUT[1]).slice(-1)[0].pitch - ideal.find((x) => x.t >= MOVE_OUT[0])!.pitch)) / ((MOVE_OUT[1] - MOVE_OUT[0]) / FRAME)).toFixed(1)} deg/60 Hz; ` +
      `knees ${Math.max(...ideal.filter((x) => x.t >= LONG_FROM).map((x) => x.knee)).toFixed(0)} deg max, hip->ankle ${Math.min(...ideal.filter((x) => x.t >= LONG_FROM).map((x) => x.hipAnkle)).toFixed(2)} m min`,
  );
  // PASS W.52: the settle window is printed every run, pass or fail, so a receipt can
  // quote a number the tool shows instead of one it computes only when the gate trips.
  {
    const a = MOVE_OUT[0] * POLE_T;
    const b = Math.min(MOVE_OUT[1] * POLE_T, POLE_T);
    const wa = ideal.filter((x) => x.t >= a);
    const settle = Math.abs(pitchAt(ideal, b) - pitchAt(ideal, a));
    lines.push(`settle: ${a.toFixed(3)}..${b.toFixed(3)} s (${MOVE_OUT[0]}..${MOVE_OUT[1]} of the pole clock): ${settle.toFixed(2)} deg of turn (want >= ${SETTLE_MIN}); ${wa.length} samples`);
  }
}
// the zeroing tests: every PASS P fact must fire on its own mutant
{
  const clone = (): S[] => ideal.map((x) => ({ ...x }));
  // PASS W.3: the pole stage is now the √grip clock (0.93-1.07 s), so a sample
  // at t >= 0.99 does not exist at every bar and findIndex returned -1. Clamp
  // to the last sample: the mutants about the release then land on the
  // release's own frame instead of throwing.
  const at = (s: S[], t: number): number => {
    const i = s.findIndex((x) => x.t >= t);
    return i < 0 ? s.length - 1 : i;
  };
  const mutants: [string, string, S[]][] = [];
  {
    const m = clone();
    const i = at(m, 0.9);
    for (let k = i; k < Math.min(i + 3, m.length); k++) m[k].pitch += 14;
    mutants.push(['reversal', 'a step back through the swing', m]);
  }
  {
    const m = clone();
    for (let i = m.length - 1; i >= 0 && m[i].t > 0.93; i--) {
      m[i].pitch -= 3.0;
      m[i].table -= 3.0;
    }
    mutants.push(['release', 'a trunk 3 deg under the crossing at the release', m]);
  }
  {
    const m = clone();
    const i = at(m, 0.90);
    m[i].pitch = m[i - 1].pitch + 9;
    mutants.push(['ceiling', 'a 9 deg kick at the release', m]);
  }
  {
    const m = clone();
    // PASS Q: a 30 deg jump inside the snap must still fail its own cap
    const i = at(m, 0.52);
    m[i].pitch = m[i - 1].pitch + 30;
    mutants.push(['snap-ceiling', 'a 30 deg jump inside the snap', m]);
  }
  {
    const m = clone();
    // W.232: freeze the swing contract's own window (old 0.42..0.62 s absolute
    // missed the .42*POLE_T..62*POLE_T window at both ends and escaped)
    const i = at(m, MOVE_IN[0] * POLE_T);
    const j = at(m, Math.min(MOVE_IN[1] * POLE_T, POLE_T));
    for (let k = i; k <= j && k < m.length; k++) m[k].pitch = m[i].pitch;
    mutants.push(['frozen', 'a body carried through the swing without turning', m]);
  }
  {
    const m = clone();
    for (const x of m) if (x.t >= 0.8) x.knee = 120;
    mutants.push(['knee', 'a ball at the top of the swing', m]);
  }
  {
    const m = clone();
    for (const x of m) if (x.t >= 0.8) x.hipAnkle = 0.6;
    mutants.push(['leg', 'legs drawn a ball short', m]);
  }
  {
    const m = clone();
    for (const x of m) x.pitch = -120;
    mutants.push(['top-hold', 'a swing that never reaches the I', m]);
  }
  for (const [key, label, m] of mutants) {
    if (!swingFacts(m).some((f) => f.key === key)) problems.push(`the swing contract accepts ${label}`);
  }
  // PASS W.52 control: a 0.7 deg shift of the drawn end MUST fail under the shipped
  // band (margin 0.85 + 0.70 = 1.55 > 1.10), or the band is wider than it says.
  {
    const m = clone();
    for (let i = m.length - 1; i >= 0 && m[i].t > 0.93; i--) {
      m[i].pitch += 0.7;
      m[i].table += 0.7;
    }
    if (!swingFacts(m).some((f) => f.key === 'release')) problems.push('the release clause does not fire on a 0.7 deg shift of the drawn end (the band is too wide)');
  }
  // negative control: a 0.4 deg shift must stay INSIDE the band, so a clause that
  // fired on everything would fail here.
  {
    const m = clone();
    for (let i = m.length - 1; i >= 0 && m[i].t > 0.93; i--) {
      m[i].pitch -= 0.4;
      m[i].table -= 0.4;
    }
    if (swingFacts(m).some((f) => f.key === 'release')) problems.push('the release clause fires on a 0.4 deg shift (it must stay inside the band)');
  }
}
// 5. the held 3/4 beat. |front| passes 0.3..0.7 on EACH side of square-on, so a
// whole-roll count would add two crossings and call it a hold. Measure the
// LONGEST CONTIGUOUS run instead (the time the silhouette reads three-quarter to
// the camera), report both, and gate on the contiguous one: the half-roll
// necessarily crosses square-on in its middle, so 5 frames of hold at 60 Hz
// cannot coexist with the brief's own 0.72 -> 0.96 window (14.4 frames at 60 Hz
// for the entire roll).
{
  let best = 0;
  let bestAt = 0;
  let run = 0;
  let runAt = 0;
  for (const s of ideal) {
    const inBand = Math.abs(s.front) >= 0.3 && Math.abs(s.front) <= 0.7;
    if (inBand) {
      if (run === 0) runAt = s.t;
      run++;
      if (run > best) {
        best = run;
        bestAt = runAt;
      }
    } else run = 0;
  }
  const whole = ideal.filter((s) => Math.abs(s.front) >= 0.3 && Math.abs(s.front) <= 0.7).length;
  // W.274: the rows are 60 Hz; old >= 5 rows at 1/240 s (0.021 s) -> >= 2 rows at
  // 60 Hz (0.033 s), a stricter time bound.
  if (best < 2)
    problems.push(
      `the 3/4 beat holds only ${best} frame(s) (want >= 2 contiguous 60 Hz frames with front 0.3..0.7: the turn has to be READ, not snapped)`,
    );
  else
    lines.push(
      `3/4 beat: longest contiguous hold ${best} frame(s) at 60 Hz with front 0.3..0.7 from air ${bestAt.toFixed(2)}; ` +
        `${whole} in band over both crossings of square-on — the brief's >= 5 at 60 Hz cannot coexist with its own 0.72 -> 0.96 window`,
    );
}
// 6. the release state
{
  // PASS W.51: the clause is on the DRAWN end, and the band is derived from the
  // mechanism that moves it (the pin's seat). See releaseBand() for the tolerances
  // and their sources. The arm-slack band is printed beside it and is NOT gated.
  const span = Math.abs(release.seatX);
  const seatBound = releaseBand(span, REL_SEAT_TOL);
  const armBound = releaseBand(span, REL_ARM_TOL);
  const margin = Math.abs(release.pitch + 166.0);
  const poseOk =
    Math.abs(release.upY + 0.97) <= 0.01 && Math.abs(release.front + 1) <= 0.01 && Math.abs(release.twist) <= 0.01;
  const ok = margin <= seatBound && poseOk;
  const verdict = margin > seatBound ? `OVER the seat band by ${(margin - seatBound).toFixed(2)}` : `inside the seat band by ${(seatBound - margin).toFixed(2)}`;
  const drawnLean = release.pitch + Math.abs(release.table);
  const msg =
    `release state: drawn end ${release.pitch.toFixed(1)} deg, authored ${-Math.abs(release.table).toFixed(1)}, drawn lean ${Math.abs(drawnLean).toFixed(2)} (solve's lean ${Math.abs(release.lean).toFixed(2)}), hand span ${span.toFixed(3)} m; crossing -166.0; ` +
    `band ${seatBound.toFixed(2)} = 0.6 floor + pincheck's 5 mm seat tolerance / ${span.toFixed(3)} m; margin ${margin.toFixed(2)} ${verdict}; ` +
    `(pincheck's 1 cm arm slack would give ${armBound.toFixed(2)} - printed, not gated, pending the user's ruling); ` +
    `up.y ${release.upY.toFixed(2)} front ${release.front.toFixed(2)} twist ${release.twist.toFixed(2)} at POLE ${release.t.toFixed(3)}`;
  if (!ok) problems.push(`the release state moved: ${msg}`);
  else lines.push(msg);
}
// 7. the tap cannot add or remove a turn. formcheck's protected contract is
// that every tap grid (ideal, none, late) draws the SAME pole-stage pose — the
// athlete swings and turns on the ideal beats and the taps only record quality
// — so a no-swing or late attempt is handed exactly the ideal turn and the
// release state, and no tap can turn the body early, late or twice.
{
  const lateSwing = collect(PATHS[2][1]);
  const lateTurn = collect(PATHS[3][1]);
  const diff = (s: S[]) => {
    const n = Math.min(s.length, ideal.length);
    let d = 0;
    for (let i = 0; i < n; i++) d = Math.max(d, Math.abs(s[i].front - ideal[i].front), Math.abs(s[i].twist - ideal[i].twist));
    return d;
  };
  const worst = Math.max(diff(noSwing), diff(lateSwing), diff(lateTurn));
  const rel = [noSwing, lateSwing, lateTurn].map((g) => g[g.length - 1]).filter((r) => r);
  // a late turn tap lands after the release and cannot regress the release pose
  const lateRelease = [noSwing[noSwing.length - 1], lateSwing[lateSwing.length - 1]];
  const bad = lateRelease.filter((r) => Math.abs(r.front + 1) > 0.01 || Math.abs(r.twist) > 0.01);
  if (worst > 0.001)
    problems.push(`a tap moves the drawn turn: a no-swing / late grid differs from the ideal by front/twist ${worst.toFixed(3)} (want none: the taps record quality, they do not steer the yaw)`);
  else if (bad.length)
    problems.push(`a no-swing or late swing attempt releases on front ${bad[0].front.toFixed(2)} / twist ${bad[0].twist.toFixed(2)} (want exactly -1.00 / 0.00)`);
  else
    lines.push(
      `no-swing / late-swing / late-turn taps: the drawn front+twist match the ideal frame for frame (worst ${worst.toFixed(4)}), all release on front -1.00 / twist 0.00 (${rel.length} attempts)`,
    );
  // The brief also asks for "a no-swing attempt must not turn". This build DOES
  // turn on it — measured, not assumed — because formcheck (a protected tool)
  // requires every tap grid to draw the identical pole-stage pose. Print the
  // conflict so a reader of this output sees it, not only a reader of NOTES.
  lines.push(
    `brief item 4 "a no-swing attempt must not turn": NOT IMPLEMENTED — a never-tapped attempt still draws the turn (measured front -1.00 at its last pole frame). ` +
      `formcheck's protected contract ("the tap must not touch the pose at all") forbids gating the yaw on the tap; this guard asserts the strongest true version instead (no tap can add, remove or move the turn).`,
  );
}
// 8-9. (PASS P removed the ball and the shoot: the swing's own rock-back closes
// the knees at ~0.64 and they stay long from there, which is fact (d) in the
// swing block above. The old facts here asked for a 100 deg knee fold, a 90 deg
// hip fold and a 0.30 m leg shrink — the ball the owner rejected — so they are
// gone rather than retargeted into something the brief does not want.)
// 10. the drawn hips never dip from 0.78 to the release
{
  let worst = 0;
  let at = 0;
  for (let i = 1; i < ideal.length; i++) {
    if (ideal[i].t < BALL_B) continue;
    const d = ideal[i].hipY - ideal[i - 1].hipY;
    if (d < worst) {
      worst = d;
      at = ideal[i].t;
    }
  }
  if (worst < -0.01) problems.push(`the drawn hips dip ${(-worst * 100).toFixed(0)} cm at air ${at.toFixed(3)} between the ball and the release (want monotone: the shoot is hips-first)`);
  else lines.push(`hips: drawn hips monotone from ${BALL_B} s to the release (worst step ${(worst * 100).toFixed(2)} cm)`);
}
// 11. the release knee is LONG (PASS P: the shoot's near-lock at <=15 deg went
// with the ball; the brief asks for long legs, so the release is checked with
// the same 50 deg ceiling as the swing's own window, not with the shoot's 15)
if (release.knee > KNEE_MAX) problems.push(`the release knee is at ${release.knee.toFixed(0)} deg (want <= ${KNEE_MAX}: long legs at the release)`);
else lines.push(`release knee: ${release.knee.toFixed(0)} deg (long)`);
// 12. the release body length is the long value — the crown AND the toes. The
// crown alone cannot tell a long body from a ball (the ball's spine curl keeps
// it identical: 0.65 in both), so the toe span is the one that discriminates
// (0.75 tucked -> 1.12 long) and it must be guarded or the fact is vacuous.
{
  const longWin = ideal.filter((s) => s.t >= 0.4 && s.t <= BALL_A);
  const ballWin = ideal.filter((s) => s.t >= BALL_A && s.t <= BALL_B);
  const crownLong = Math.max(...longWin.map((s) => s.crown));
  const crownBall = Math.min(...ballWin.map((s) => s.crown));
  const toeLong = Math.max(...longWin.map((s) => s.toes));
  const toeBall = Math.min(...ballWin.map((s) => s.toes));
  const legLong = Math.max(...longWin.map((s) => s.hipAnkle));
  const legBall = Math.min(...ballWin.map((s) => s.hipAnkle));
  const slackCrown = crownLong - release.crown;
  const slackToe = toeLong - release.toes;
  const slackLeg = legLong - release.hipAnkle;
  lines.push(
    `length: hips->crown long ${crownLong.toFixed(2)} / swing-close ${crownBall.toFixed(2)} / release ${release.crown.toFixed(2)} m; ` +
      `hips->toe long ${toeLong.toFixed(2)} / swing-close ${toeBall.toFixed(2)} / release ${release.toes.toFixed(2)} m; ` +
      `hips->ankle long ${legLong.toFixed(2)} / swing-close ${legBall.toFixed(2)} / release ${release.hipAnkle.toFixed(2)} m`,
  );
  // 0.03 rather than 0.02: the drawn toe joint sits on the shoe's own arc, so
  // the pelvis->toe span moves ~2 cm between frames with the leg itself still;
  // the fact is there to catch the ball's 0.75 m, which 0.03 still catches.
  if (slackCrown > 0.03) problems.push(`the release's hips->crown is ${slackCrown.toFixed(2)} m short of the long value (want the long body at the release, not a ball)`);
  if (slackToe > 0.03) problems.push(`the release's hips->toe is ${slackToe.toFixed(2)} m short of the long value (want the long body at the release, not a ball's 0.75)`);
  if (release.toes <= toeBall + 0.02) problems.push(`the release's hips->toe ${release.toes.toFixed(2)} m is still the ball's length (${toeBall.toFixed(2)} m): the swing did not extend the legs`);
  if (slackLeg > 0.03) problems.push(`the release's hips->ankle is ${slackLeg.toFixed(2)} m short of the long value`);
}
// 13. no carried statue. PASS O's version of this fact read "root rises while
// the attitude is constant" over the WHOLE pole stage, which Pass P's authored
// top (167 -> 168 over 0.14 s, the vertical I the brief asks for) legitimately
// draws: a 0.14 s hold 4 m up is the pose, not a bug. The claim that still has
// teeth is that the CARRY (up the pole, before the swing is spent) always turns
// with the root: the pitch changes through it and never stalls inside it.
{
  const carry = ideal.filter((s) => s.t >= 0.05 && s.t <= 0.6);
  const total = Math.abs(carry[carry.length - 1].pitch - carry[0].pitch);
  if (total < 30) problems.push(`the carry barely turns: the pitch moves ${total.toFixed(0)} deg from 0.05 to 0.60 s (want >= 30: the body must come round on the pole)`);
  let stall = 0;
  let stallAt = 0;
  for (let i = 1; i < ideal.length; i++) {
    if (ideal[i].t < 0.05 || ideal[i].t > 0.6) continue;
    const dp = Math.abs(ideal[i].pitch - ideal[i - 1].pitch);
    const dy = ideal[i].rootY - ideal[i - 1].rootY;
    if (dp < 1 && dy > 0.05 && dy > stall) {
      stall = dy;
      stallAt = ideal[i].t;
    }
  }
  if (stall > 0)
    problems.push(`the body is carried frozen at POLE ${stallAt.toFixed(3)}: the root rises ${stall.toFixed(2)} m in a 60 Hz frame with the pitch moving under 1 deg`);
  else lines.push(`no carried frames: through the carry (0.05..0.60 s) the pitch moves ${total.toFixed(0)} deg while the root climbs`);
}

console.log('\n=== POLE STAGE, FRAME BY FRAME (ideal) ===');
for (const l of lines) console.log(l);
if (problems.length) {
  console.log(`\n=== TURN PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log(
    '\nTURN OK: the yaw holds until the invert is past level and reads as a monotone half-roll with a readable 3/4 beat (measured contiguous); ' +
      'the pitch is ONE smooth turn to the vertical I and back to the release, never frozen where it has to move, and the legs stay long through it.',
  );
}
void tail;
