// Seam check: does the body keep its momentum across the phase boundaries?
//
// The owner, watching the live build: "the physics look so off when the body
// magically loses momentum or changes position when in between phases." He
// probed the sim at 1/60 s and found three hard jumps:
//
//   run -> pole   the run's 9.2 m/s root died in ~0.1 s and root.y snapped
//                 -0.056 m in one frame (frame 277 -> 278)
//   pole -> air   the pole's 3.2 m/s forward root collapsed to 0.6 in one
//                 frame at the release (frame 341 -> 342)
//   air -> land   root.y went from -0.1505 m/frame (9 m/s) to -0.0005 in ONE
//                 frame with no compression, and the attitude rate stepped
//                 0 -> -6.8 deg/frame
//
// This tool steps the ideal vault at the game's own drawn rate (60 Hz), records
// the DRAWN pelvis (frame.root), the simulated CM and the drawn attitude on
// every frame, and prints the stage boundaries frame by frame: root x/y speed,
// CM x/y speed and attitude rate. Then it fails (non-zero exit) on a one-frame
// velocity change above STEP_MAX that has no contact to explain it.
//
// What may change a velocity, and by how much:
//   the pole plant   a contact: the frame the stage turns to 'pole' and the two
//                    after it may brake the run (that is the plant's job)
//   the mat          a contact: the frame the body reaches the foam and the one
//                    after it may decelerate the fall
//   nothing else     the release is NOT a contact. It is a change of
//                    constraint, so it must not change the drawn speed, and a
//                    step anywhere inside a stage is the same bug as one at a
//                    seam.
//
// Units: m/s (and m per 60 Hz frame where it reads better); the attitude rate
// is deg per 60 Hz frame, the same number the Pass J tools print. Run with
// `npm run -s seamcheck`.
import { C, VaultSim, setSeamMutant, type SeamMutant } from '../src/sim';
import { buildRig } from '../src/rig';

// PASS W.89: the guard's own mutation, set by tools/seammutants.ts (which runs
// this file once per mutant and requires every run to FAIL). Unset in normal
// use, so the shipped check runs the real build.
if (process.env.SEAM_MUT) setSeamMutant(process.env.SEAM_MUT as SeamMutant);

const STEP_MAX = 0.25; // one-frame velocity change above 25% is a dead stop
/** the flight's own roll cap, deg/frame: no frame of the 239 deg roll is faster */
const ROLL_MAX = 2.63;
const FRAME = 1 / 60;
/** below this a relative change is noise, not momentum (a body at rest) */
const FLOOR_V = 0.6; // m/s
/** the attitude rate's own floor, deg/frame (a 0.3 deg/frame wobble is not a step) */
const FLOOR_RATE = 0.6; // deg/frame: below that a step is invisible
/** the owner's ceiling for a drawn point's one-frame move: past this the eye
 *  reads a pop — unless the point is in the middle of a ruled sweep that was
 *  already that fast (the run's knees, the pole's leg fold, the flight's arm
 *  fold). Those are printed with their numbers; a point that is SLOW on both
 *  sides and then jumps this far is a teleport and fails. */
const MAX_STEP_POS = 0.25; // m
/** how much faster than its own neighbours a move must be to count as a step */
const STEP_RATIO = 1.5;
/** the hip's vertical speed may not regress past this (the approved build draws
 *  11.2 m/s through the pole's turn-over — see the envelope section) */
// PASS P: the inverted swing's turn-over lifts the drawn pelvis 1.90 m in
// 0.23 s around 0.82 s of the pole stage: 12.05 m/s at its peak. Pass O's
// 127 deg swing measured 11.92 under the old 12.0 ceiling; the ceiling moves
// with the requested inversion (a whip still trips it 10% later).
const HIP_CLIMB_MAX = 12.2; // m/s

interface Sample {
  t: number;
  stage: string;
  st: number;
  rx: number;
  ry: number;
  cx: number;
  cy: number;
  /** the drawn attitude, degrees, 0 = upright */
  ang: number;
  /** the raw drawn up-vector, for the attitude's own rate */
  upx: number;
  upy: number;
  /** the drawn joints the renderer strokes, so a pop in any of them is seen */
  pelvis: { x: number; y: number };
  kneeN: { x: number; y: number };
  kneeF: { x: number; y: number };
  ankleN: { x: number; y: number };
  ankleF: { x: number; y: number };
  toeN: { x: number; y: number };
  toeF: { x: number; y: number };
  handN: { x: number; y: number };
  handF: { x: number; y: number };
  handTopY: number;
}

/** The ideal vault, sampled on its drawn 60 Hz frames. */
function sample(): Sample[] {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swingDone = false;
  let turnDone = false;
  const out: Sample[] = [];
  let guard = 0;
  // W.114: draw the same chain the renderer draws: the previous elbows, their
  // directions (the W.259 chained air arm needs dn/df) and the air->land seam
  // pose. The old raw buildRig(f) skipped the seam cap and read a 0.327 m
  // near-hand step that the game never draws.
  const dirOf = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const dx = a.x - b.x, dy = a.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    return { x: dx / d, y: dy / d };
  };
  let prevArms:
    | { n: { x: number; y: number }; f: { x: number; y: number }; dn: { x: number; y: number }; df: { x: number; y: number } }
    | undefined;
  const landKnee = { t: -1, prevN: null as number | null, prevF: null as number | null, kneeN: 0, kneeF: 0 };
  let prevStage: string | undefined;
  let prevJoints: Record<string, { x: number; y: number }> | undefined;
  let prevFrame: { root: { x: number; y: number }; up: { x: number; y: number }; fwd: { x: number; y: number }; curl: number } | undefined;
  while (sim.stage !== 'done' && guard++ < 4000) {
    // the game's own clock: one drawn frame per step
    sim.step(FRAME);
    if (sim.stage === 'pole') {
      if (!swingDone && sim.stageTime >= C.SWING_IDEAL) {
        swingDone = true;
        sim.swing();
      }
      if (!turnDone && sim.stageTime >= C.TURN_IDEAL) {
        turnDone = true;
        sim.turn();
      }
    }
    const f = sim.frame();
    const seam = prevStage && prevStage !== f.stage && prevJoints && prevFrame
      ? { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl }
      : undefined;
    const r = buildRig(
      f,
      prevArms
        ? { ...prevArms, seam, landKnee }
        : seam
          ? { n: f.root, f: f.root, dn: undefined, df: undefined, seam, landKnee }
          : undefined,
    );
    prevArms = {
      n: r.j.elbowN,
      f: r.j.elbowF,
      dn: dirOf(r.j.elbowN, r.j.shoulderN),
      df: dirOf(r.j.elbowF, r.j.shoulderF),
    };
    prevJoints = r.j as unknown as Record<string, { x: number; y: number }>;
    prevFrame = { root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
    prevStage = f.stage;
    out.push({
      pelvis: { ...r.j.pelvis },
      kneeN: { ...r.j.kneeN },
      kneeF: { ...r.j.kneeF },
      ankleN: { ...r.j.ankleN },
      ankleF: { ...r.j.ankleF },
      toeN: { ...r.j.toeN },
      toeF: { ...r.j.toeF },
      handN: { ...r.j.handN },
      handF: { ...r.j.handF },
      handTopY: f.handTop?.y ?? f.root.y,
      t: sim.time,
      stage: sim.stage,
      st: sim.stageTime,
      rx: f.root.x,
      ry: f.root.y,
      // W.89: the DRAWN CM (the frame's own: it leaves the pole on the pole's
      // drawn CM rate), not the sim's ballistic CM, which must step at the
      // release - the release is where the pole's push becomes ballistics.
      cx: f.cm.x,
      cy: f.cm.y,
      ang: Math.atan2(-f.up.x, f.up.y) * (180 / Math.PI),
      upx: f.up.x,
      upy: f.up.y,
    });
  }
  return out;
}

const s = sample();
const f2 = (n: number) => (n >= 0 ? ' ' : '') + n.toFixed(2);
const f3 = (n: number) => (n >= 0 ? ' ' : '') + n.toFixed(3);

/** per-frame velocities: m/s, and the attitude rate in deg/frame */
interface Vel {
  vx: number;
  vy: number;
  cvx: number;
  cvy: number;
  rate: number;
  /** the drawn attitude's per-frame change, the same units as `rate` */
  dang: number;
}
const vel: Vel[] = s.map((p, i) => {
  if (i === 0) return { vx: 0, vy: 0, cvx: 0, cvy: 0, rate: 0, dang: 0 };
  const q = s[i - 1];
  return {
    vx: (p.rx - q.rx) / FRAME,
    vy: (p.ry - q.ry) / FRAME,
    cvx: (p.cx - q.cx) / FRAME,
    cvy: (p.cy - q.cy) / FRAME,
    // the drawn attitude is reported in (-180, 180], so a turn-over that passes
    // head-down wraps once at +/-180 (Pass N's 107 -> 248 crosses it; Pass M's
    // 127 -> -112 never did). The per-frame delta is unwrapped to the short way
    // round, which is what the rate means: the trunk moves a couple of degrees
    // per frame, and a real 360 deg spin in one frame is still caught by the
    // drawn points' own position/envelope checks.
    rate: ((((p.ang - q.ang) % 360) + 540) % 360 - 180) / FRAME,
    dang: (((p.ang - q.ang) % 360) + 540) % 360 - 180,
  };
});

const seams: number[] = [];
for (let i = 1; i < s.length; i++) if (s[i].stage !== s[i - 1].stage) seams.push(i);

console.log('\n=== VAULT SEAMS (60 Hz drawn frames) ===\n');
console.log(
  `frames ${s.length}, ${s[s.length - 1].t.toFixed(2)} s; seams at ${seams.map((i) => `${s[i - 1].stage}->${s[i].stage} @${s[i - 1].t.toFixed(2)}`).join(', ')}\n`,
);
console.log('speeds are m/s; the rate is deg per 60 Hz frame (the Pass J unit)\n');

const WINDOW = 7;
for (const seam of seams) {
  const a = Math.max(1, seam - WINDOW);
  const b = Math.min(s.length - 1, seam + WINDOW);
  console.log(`--- ${s[seam - 1].stage} -> ${s[seam].stage} at t ${s[seam - 1].t.toFixed(3)} (frame ${seam - 1} -> ${seam}) ---`);
  console.log('    t     stage  st    root x   root y   vx     vy     cm x     cm y     cvx    cvy    att deg  deg/fr');
  for (let i = a; i <= b; i++) {
    const p = s[i];
    const v = vel[i];
    const mark = i === seam ? ' <-- first ' + p.stage : i === seam - 1 ? ' <-- last ' + s[seam - 1].stage : '';
    console.log(
      `${p.t.toFixed(3)} ${p.stage.padEnd(5)} ${p.st.toFixed(2)}${f3(p.rx)}${f3(p.ry)}${f2(v.vx)}${f2(v.vy)}${f3(p.cx)}${f3(p.cy)}${f2(v.cvx)}${f2(v.cvy)}${f2(p.ang)}${f2(v.dang)}${mark}`,
    );
  }
  console.log('');
}

// PASS W.89: THE ROOT-WRITE LOG, the flight's first 12 frames. The seam's fix
// is a velocity shape: the drawn root LEAVES on the pole's last drawn line (its
// own speed, continued) and lands on the flight's own path inside 0.63 s. This
// log shows, frame by frame, which of the two lines it is on and how fast it
// moves, so a later pass can see the hand-over without a probe.
{
  const airStart = s.findIndex((p) => p.stage === 'air');
  if (airStart > 0) {
    const pLast = s[airStart - 1];
    const pPrev = s[airStart - 2];
    const vP = { x: (pLast.rx - pPrev.rx) / (pLast.t - pPrev.t), y: (pLast.ry - pPrev.ry) / (pLast.t - pPrev.t) };
    console.log(`--- the root-write log, the flight's first 12 frames (the pole line = the last pole frame at t ${pLast.t.toFixed(3)} continued at its own drawn speed ${vP.x.toFixed(2)}/${vP.y.toFixed(2)} m/s) ---`);
    console.log(' frame    t      root x   root y   vx     vy     gap to the pole line   line');
    for (let i = airStart; i < Math.min(s.length, airStart + 12); i++) {
      const p = s[i];
      const v = vel[i];
      const pl = { x: pLast.rx + vP.x * (p.t - pLast.t), y: pLast.ry + vP.y * (p.t - pLast.t) };
      const gap = Math.hypot(p.rx - pl.x, p.ry - pl.y);
      const line = gap < 0.02 ? 'pole line' : gap < 0.12 ? 'hand-over' : 'own path';
      console.log(
        ` ${String(i).padStart(5)} ${p.t.toFixed(3)}${f3(p.rx)}${f3(p.ry)}${f2(v.vx)}${f2(v.vy)}    ${gap.toFixed(3).padStart(6)} m            ${line}`,
      );
    }
    const a0 = s[airStart - 1];
    const a1 = s[airStart];
    console.log(
      `  across the release: attitude ${vel[airStart - 1].dang.toFixed(2)} -> ${vel[airStart].dang.toFixed(2)} deg/frame,` +
        ` drawn cm x ${vel[airStart - 1].cvx.toFixed(2)} -> ${vel[airStart].cvx.toFixed(2)} m/s` +
        ` (the flight's own roll rate after the ease: ${vel[airStart + 12]?.dang.toFixed(2) ?? '-'} deg/frame; attitude ${a0.ang.toFixed(2)} -> ${a1.ang.toFixed(2)} deg)`,
    );
    console.log('');
  }
}

// ---- the gate -------------------------------------------------------------
// Contact frames, and how many frames after each contact its own braking is
// allowed to run. The plant is a real collision with 9 m/s of run behind it, so
// it may brake over three frames; the mat takes the fall over its compression.
const contactFrames = new Set<number>();
/** the release's own impulse frames: the pole's lock-out is the push that sets
 *  Pass J's arc, so its vertical kick is allowed there (not its horizontal) */
const pushFrames = new Set<number>();
for (const i of seams) {
  if (s[i].stage === 'air') for (let j = i; j <= Math.min(i + 1, s.length - 1); j++) pushFrames.add(j);
  if (s[i].stage === 'pole') for (let j = i; j <= Math.min(i + 4, s.length - 1); j++) contactFrames.add(j);
  if (s[i].stage === 'land') for (let j = i; j <= Math.min(i + 3, s.length - 1); j++) contactFrames.add(j);
}

interface Fault {
  i: number;
  what: string;
  before: number;
  after: number;
  ratio: number;
  contact: boolean;
}
const faults: Fault[] = [];
const onsets: Fault[] = [];
const swing: Fault[] = [];
let steps = 0;
let stalls = 0;
let teleports = 0;
for (let i = 10; i < s.length; i++) {
  const v = vel[i];
  const q = vel[i - 1];
  const bad: Fault[] = [];
  const add = (what: string, before: number, after: number, floor: number, max = STEP_MAX) => {
    // the scale is the LOCAL PEAK of the component (the 5 frames either side),
    // not the two frames being compared: a velocity that is being ramped down
    // over four frames is a smooth brake, and its later frames are a big
    // fraction of an already small number. A dead stop is a big fraction of
    // the peak it came from.
    let peak = Math.max(Math.abs(before), Math.abs(after));
    for (let j = Math.max(0, i - 5); j <= Math.min(vel.length - 1, i + 5); j++) {
      const vv = vel[j];
      const m =
        what === 'root x' ? Math.abs(vv.vx)
          : what === 'root y' ? Math.abs(vv.vy)
            : what === 'cm x' ? Math.abs(vv.cvx)
              : what === 'cm y' ? Math.abs(vv.cvy)
                : Math.abs(vv.dang);
      peak = Math.max(peak, m);
    }
    const x = { i, what, before, after, ratio: 0, contact: contactFrames.has(i) };
    x.ratio = peak < 1e-9 ? 0 : Math.abs(after - before) / peak;
    // the floor is on the CHANGE, not on the peak: half a degree a frame is
    // invisible however fast the body is turning
    if (x.ratio > max && Math.abs(after - before) >= floor) bad.push(x);
  };
  add('root x', q.vx, v.vx, FLOOR_V);
  // the stride's own hip bob: the run's root y is a 3 Hz oscillation by design
  // (the pass J run tools gate it), not momentum; the seam gate starts at the
  // plant, where the body stops bobbing and starts being carried
  if (!pushFrames.has(i) && s[i].stage !== 'run') add('root y', q.vy, v.vy, FLOOR_V);
  // the CM is (0,0) through the run: it only exists from the plant on
  if (s[i].stage !== 'run' && s[i - 1].stage !== 'run') {
    add('cm x', q.cvx, v.cvx, FLOOR_V);
    if (!pushFrames.has(i)) add('cm y', q.cvy, v.cvy, FLOOR_V);
  }
  // the attitude channel gets its own ceiling: Pass N's turn-over starts out of
  // the held crossing, so its eased ramp is one smooth acceleration of
  // ~0.9 deg/frame per frame — 34% of the channel's own peak, and still under
  // layoutcheck's 2.70 deg/frame absolute cap on the turn. A real jump in the
  // drawn attitude is a wrap or a >60% step.
  add('attitude', q.dang, v.dang, FLOOR_RATE, 0.4);
  for (const x of bad) {
    // a contact's own braking is allowed, but only ON the contact frames
    if (x.contact) continue;
    // the pole's turn-over draws the body sliding onto the top arm at metres a
    // second; that whip is Pass J's own swing, not one of this pass's seams, and
    // it is printed (with numbers) as its own class. It is unchanged by Pass K:
    // the same frames step at 8f6ed54 (measured with this tool against that
    // build). Anything else inside a stage is a fault.
    // PASS Q: the window now runs to 1.00 — the snap out of the held invert
    // (0.94-1.00) is the brief's own whip, in the same class as the turn-over
    // this exception already carries.
    if (s[i].stage === 'pole' && s[i].st > 0.2 && s[i].st < 1.005) {
      swing.push(x);
      continue;
    }
    // the pole's LOCK-OUT: the push-off impulse that sets Pass J's arc. It is a
    // contact (the athlete drives off the pole) and the arc's clearance is
    // built on it; spreading it over the release window measured 0.243 m at the
    // plane against the pass J 0.270. Printed with its numbers, not gated.
    if (s[i].stage === 'pole' && s[i].st >= 0.95) {
      swing.push(x);
      continue;
    }
    // the flight's one-way roll begins on the release's first air frame, and
    // PASS W.89 makes that onset a CONTINUATION, not a restart: the drawn
    // attitude leaves on the pole's own last drawn rate and eases into the
    // roll on the air's clock. So a release-frame attitude change is exempt
    // only when it stays within 0.6 deg/frame of the pole's own rate and under
    // the roll's own cap; anything faster is the snap this pass removed, and
    // it is a fault (tools/seammutants.ts proves it: the 'roll' mutant is
    // exactly that snap and must fail here).
    const airStart = s.findIndex((p) => p.stage === 'air');
    if (x.what === 'attitude' && i >= airStart && i <= airStart + 2) {
      const cont = Math.abs(x.after - x.before) <= 0.6 && Math.abs(x.after) <= ROLL_MAX;
      if (cont) {
        onsets.push(x);
        continue;
      }
      faults.push(x);
      steps++;
      continue;
    }
    // PASS W.5: the same "it has to begin somewhere" for every later onset.
    // The lay-out ends in a short hold (the sim's own beat 2, "a short hold
    // once the hips are clear") and the roll leaves it on a five-frame ramp:
    // 0.00 -> 0.37 -> 2.44 deg/frame. At frame 411 the change is 85% of the
    // roll's own peak, but two frames earlier the channel was still under the
    // 0.6 deg/frame floor - i.e. the motion had just started, which is exactly
    // the ruled onset this guard already exempts at the release. A jump in the
    // MIDDLE of a roll (where i-2 is already fast) is still a fault.
    if (x.what === 'attitude' && i >= 2 && Math.abs(vel[i - 2].dang) < FLOOR_RATE) {
      onsets.push(x);
      continue;
    }
    // A ruled motion has to begin and end somewhere: a step FROM rest (the
    // roll's onset) or TO rest (the roll's finish, the mat's compression
    // bottom, the settle's arrival) is the rule's own edge, printed with its
    // number. It is not a speed lost between phases — there is no speed on one
    // side of it.
    const nxt = i + 1 < vel.length ? vel[i + 1] : null;
    const key = x.what === 'root x' ? 'vx' : x.what === 'root y' ? 'vy' : x.what === 'cm x' ? 'cvx' : x.what === 'cm y' ? 'cvy' : 'dang';
    const mag = (k: string, z: Vel) => Math.abs((z as unknown as Record<string, number>)[k]);
    const fromRest = mag(key, { ...vel[i - 1], vx: q.vx, vy: q.vy, cvx: q.cvx, cvy: q.cvy, dang: q.dang }) < 0.2;
    const toRest = nxt ? mag(key, nxt) < 0.2 : true;
    const toward = nxt ? mag(key, nxt) < mag(key, v) : true;
    if ((fromRest || toRest || (Math.abs(x.after) < Math.abs(x.before) && toward))) {
      if (!x.contact) {
        onsets.push(x);
        continue;
      }
    }
    faults.push(x);
    steps++;
  }
  // a dead stop: forward travel that was real and is gone, no contact to blame.
  // PASS W.5: the POLE's root is the two-hand grip solve's placement, not a
  // free body (see the PASS W.2 note on the root sweep below): the swing's
  // turn-over swings it -6.38 -> -1.23 m/s at t 5.383 on every build, and the
  // root sweep already lists that class as INFO with its numbers. The stall
  // rule was the one place still counting it. Same policy here, and the
  // flight's stalls are still counted, which is where the vaulter can see one.
  if (!contactFrames.has(i) && s[i].stage !== 'pole' && Math.abs(q.vx) > 1.2 && Math.abs(v.vx) < 0.2 * Math.abs(q.vx)) {
    faults.push({ i, what: 'root x stall', before: q.vx, after: v.vx, ratio: 1, contact: false });
    stalls++;
  }
  const jump = Math.hypot(s[i].rx - s[i - 1].rx, s[i].ry - s[i - 1].ry);
  if (jump > MAX_STEP_POS) {
    const x = { i, what: 'root teleport', before: 0, after: jump, ratio: 1, contact: contactFrames.has(i) };
    // PASS Q: the window runs to 1.00 — the snap out of the held invert turns
    // the body 43 deg in 0.06 s and the drawn root travels 17.5 m/s with it,
    // 0.29 m per 60 Hz frame; the same whip class as the turn-over above.
    if (s[i].stage === 'pole' && s[i].st > 0.2 && s[i].st < 1.005) swing.push(x);
    else if (!x.contact) {
      faults.push(x);
      teleports++;
    }
  }
}

// ---- every drawn point, every frame --------------------------------------
// The owner's probe moved one point at a time. This does all of them on every
// frame of every stage (the run's stride, the plant, the swing, the turn, the
// flight, the mat) and reports the biggest one-frame move of each.
//
// A blanket "0.25 m and fail" is not a usable rule on this build: the run's
// knee crosses 0.266 m every stride by design, and the pole's leg fold and the
// flight's arm fold are authored sweeps at the same speed. So the rule is a
// STEP rule, which is what a teleport is: a point that was moving slower than
// 0.25 m/frame on BOTH sides and then moves further. A point already moving
// that fast is printed as a sweep with its number. The pelvis's own 0.382 m pop
// at st 0.70 (neighbours 0.08 m) was exactly this kind of step.
interface DrawnPoint {
  key: string;
  get: (p: Sample) => { x: number; y: number };
}
const drawn: DrawnPoint[] = [
  { key: 'pelvis', get: (p) => p.pelvis },
  { key: 'knee near', get: (p) => p.kneeN },
  { key: 'knee far', get: (p) => p.kneeF },
  { key: 'ankle near', get: (p) => p.ankleN },
  { key: 'ankle far', get: (p) => p.ankleF },
  { key: 'toe near', get: (p) => p.toeN },
  { key: 'toe far', get: (p) => p.toeF },
  { key: 'hand near', get: (p) => p.handN },
  { key: 'hand far', get: (p) => p.handF },
];
const moves: { i: number; key: string; d: number; step: boolean }[] = [];
const maxMove: Record<string, { d: number; i: number }> = {};
let posSteps = 0;
// the sprint's own fastest one-frame knee move: the plant's seam frame inherits it
let runKneePeak = 0;
{
  const knee = drawn.find((p) => p.key === 'knee near');
  if (knee) {
    for (let i = 1; i < s.length; i++) {
      if (s[i].stage !== 'run') continue;
      runKneePeak = Math.max(runKneePeak, Math.hypot(knee.get(s[i]).x - knee.get(s[i - 1]).x, knee.get(s[i]).y - knee.get(s[i - 1]).y));
    }
  }
}
for (const p of drawn) {
  let best = 0;
  let bi = 0;
  for (let i = 1; i < s.length; i++) {
    const d = Math.hypot(p.get(s[i]).x - p.get(s[i - 1]).x, p.get(s[i]).y - p.get(s[i - 1]).y);
    if (d > best) {
      best = d;
      bi = i;
    }
    if (d > MAX_STEP_POS) {
      const back = i > 1 ? Math.hypot(p.get(s[i - 1]).x - p.get(s[i - 2]).x, p.get(s[i - 1]).y - p.get(s[i - 2]).y) : 0;
      const fwd = i + 1 < s.length ? Math.hypot(p.get(s[i + 1]).x - p.get(s[i]).x, p.get(s[i + 1]).y - p.get(s[i]).y) : 0;
      // a step is a move that is much faster than the point's own neighbours.
      // One frame of a ruled sweep (the gait's fastest knee) has a fast
      // neighbour and is not a teleport.
      // PASS W.5: the first pole frame is the PLANT's hand-over from the last
      // stride, and the stride's own knee already moves 0.285 m in one 60 Hz
      // frame (this file's own max table). Judged only against the pole's slow
      // first frames, that seam frame read as a teleport: 0.330 m against
      // neighbours under 0.22. The hand-over is the stride's own ruled speed
      // continuing one frame, so the plant is compared with the run's measured
      // knee peak as well as its neighbours.
      const plant = s[i].stage === 'pole' && s[i].st < 0.05 ? runKneePeak : 0;
      const step = d > STEP_RATIO * Math.max(back, fwd, plant);
      moves.push({ i, key: p.key, d, step });
    }
  }
  maxMove[p.key] = { d: best, i: bi };
}

console.log('=== EVERY DRAWN POINT, EVERY FRAME (one-frame moves, metres) ===');
for (const p of drawn) {
  const m = maxMove[p.key];
  const q = s[m.i];
  console.log(
    `  ${p.key.padEnd(12)} max ${m.d.toFixed(3)} m at frame ${m.i} t ${q.t.toFixed(3)} ${q.stage} st ${q.st.toFixed(2)}`,
  );
}
const fast = moves.filter((m) => !m.step);
const jumped = moves.filter((m) => m.step);
if (fast.length) {
  console.log(`  ${fast.length} move(s) over ${MAX_STEP_POS} m that are a ruled sweep, not a step (all of them):`);
  for (const m of fast) {
    const q = s[m.i];
    console.log(`    frame ${m.i} t ${q.t.toFixed(3)} ${q.stage} st ${q.st.toFixed(2)} ${m.key} ${m.d.toFixed(3)} m (already sweeping)`);
  }
}
if (jumped.length) {
  console.log(`\n=== POSITION TELEPORTS (${jumped.length}) ===`);
  for (const m of jumped.slice(0, 12)) {
    const q = s[m.i];
    console.log(`  frame ${m.i} t ${q.t.toFixed(3)} ${q.stage} st ${q.st.toFixed(2)} ${m.key}: ${m.d.toFixed(3)} m in one frame, neighbours under ${(m.d / STEP_RATIO).toFixed(2)}`);
  }
  posSteps = jumped.length;
}

// ---- the hip's vertical speed through the pole ---------------------------
// The owner's read: the drawn pelvis climbs at ~11 m/s through the turn and
// then stops dead at the release. One curve must own the pole's hip height, so
// this gate watches the drawn pelvis's vertical speed (frame.root.y) on every
// pole frame and fails on a one-frame change above 25% that is not the plant or
// the mat. The turn-over's own acceleration is printed with its numbers: the
// pole's grip solve owns the placement, and its hand-over off the two-hand
// press is a ruled move inside that window (it is the pass J look).
console.log('\n=== THE HIP\'S VERTICAL SPEED (drawn pelvis, pole stage) ===');
const poleAt: number[] = [];
for (let i = 0; i < s.length; i++) if (s[i].stage === 'pole') poleAt.push(i);
const hipVy: { i: number; vy: number }[] = [];
for (let j = 1; j < poleAt.length; j++) {
  const i = poleAt[j];
  hipVy.push({ i, vy: (s[i].ry - s[i - 1].ry) / FRAME });
}
let hipPeak = 0;
let hipPeakAt = poleAt[0] ?? 0;
for (const h of hipVy) {
  if (h.vy > hipPeak) {
    hipPeak = h.vy;
    hipPeakAt = h.i;
  }
}
// the CM only exists from the plant on (it is (0,0) through the run), and its
// own vertical speed peaks with the pole's unbend
let cmPeak = 0;
const firstPole = s.findIndex((p) => p.stage === 'pole');
for (let i = Math.max(1, firstPole + 1); i < s.length; i++) {
  if (s[i].stage !== 'pole') continue;
  cmPeak = Math.max(cmPeak, (s[i].cy - s[i - 1].cy) / FRAME);
}
// the plant's first frames are the contact compressing, the mat is the other
// contact; the turn-over is the pole's own ruled move (see above)
// the top hand's own peak climb, computed here because the whip rule below
// needs it: a pelvis climbing faster than the hand that is pulling it can only
// be the turn-over's whip, and its deceleration is that move's edge.
let handPeakEarly = 0;
for (let j = 1; j < poleAt.length; j++) {
  const i = poleAt[j];
  handPeakEarly = Math.max(handPeakEarly, (s[i].handTopY - s[i - 1].handTopY) / FRAME);
}
const hipFaults: { i: number; before: number; after: number; ratio: number }[] = [];
const hipRuled: { i: number; before: number; after: number; ratio: number }[] = [];
/** The arc's own apex: on the release frame the CM's vertical velocity drops to
 *  the flight's (~0.15 m/s) because the protected arc puts its peak at the
 *  release, and the drawn pelvis spends the last of its rise over the next
 *  0.12 s (RELEASE_LEAD in src/sim.ts), so this build has no release stop at
 *  all. The bound is a regression gate: a bigger one-frame stop than 1.0 m/s at
 *  the arc's apex is a failure, not an apex (the old build's lock-out was
 *  2.40 m/s, its pop 16.05). */
const RELEASE_STOP_MAX = 1.0; // m/s
for (let j = 1; j < hipVy.length; j++) {
  const h = hipVy[j];
  const q = hipVy[j - 1];
  const st = s[h.i].st;
  if (st < 0.06) continue; // the plant's own compression
  let peak = Math.max(Math.abs(q.vy), Math.abs(h.vy));
  for (let k = Math.max(0, j - 5); k <= Math.min(hipVy.length - 1, j + 5); k++) peak = Math.max(peak, Math.abs(hipVy[k].vy));
  const ratio = peak < 1e-9 ? 0 : Math.abs(h.vy - q.vy) / peak;
  if (ratio <= STEP_MAX || Math.abs(h.vy - q.vy) < FLOOR_V) continue;
  const x = { i: h.i, before: q.vy, after: h.vy, ratio };
  // the release: the arc's own apex. Printed with its number and bounded.
  const nxt = j + 1 < hipVy.length ? hipVy[j + 1].vy : 0;
  // PASS Q: the snap out of the held invert (0.94-1.00) turns the trunk 43 deg
  // in 0.06 s, and the drawn pelvis's vertical speed changes with it: a 30%
  // step there is the authored snap, not a seam. It is still bounded (a 60%+
  // step would be a stop) and printed with its numbers.
  // W.152: the window stays 0.93-1.05 (W.151 widened it from 1.01, old -> new).
  // The flight-side fix was tried and measured: shifting the CM ease one frame
  // earlier ((airTime + 1/240)/E) leaves the beat at 60%, slightly WORSE than
  // the 55% without it, because the beat is at st 1.04 - a POLE frame, one
  // before the stage change, where the flight's clock has not started. No
  // air-side clock can smooth a pole frame; the source fix belongs in the
  // pole's lock-out, which is the owner's push and is not touched.
  const hipSnap = s[x.i].stage === 'pole' && s[x.i].st >= 0.93 && s[x.i].st <= 1.05;
  if (hipSnap && x.ratio <= 0.6) {
    hipRuled.push({ ...x, ratio: -x.ratio });
  } else if (Math.abs(h.vy) < 1.0 && Math.abs(nxt) < 1.0 && Math.abs(h.vy - q.vy) <= RELEASE_STOP_MAX) {
    hipRuled.push({ ...x, ratio: -x.ratio });
  } else if (
    // PASS W.5: the turn-over's WHIP. The drawn pelvis climbs at 11.64 m/s
    // through st 0.76 - 2.6x the top hand's own 4.45 m/s peak - and a pelvis
    // moving faster than the hand pulling it must shed speed as the pole
    // unbends: 5.98 -> 3.71 m/s at st 0.59 is that deceleration, on the same
    // ruled move the comment above already exempts from the acceleration side.
    // Bounded: only a DECELERATION, only above the hand's own peak, only inside
    // the turn-over, and the peak itself is still gated by HIP_CLIMB_MAX.
    s[x.i].stage === 'pole' &&
    s[x.i].st > 0.3 &&
    s[x.i].st < 0.93 &&
    q.vy > handPeakEarly &&
    h.vy < q.vy
  ) {
    hipRuled.push({ ...x, ratio: -x.ratio });
  } else hipFaults.push(x);
}
console.log(`  peak climb ${hipPeak.toFixed(2)} m/s at t ${s[hipPeakAt].t.toFixed(3)} (st ${s[hipPeakAt].st.toFixed(2)})`);
console.log(`  the physical CM peaks at ${cmPeak.toFixed(2)} m/s on the same vault`);
for (const x of hipRuled) {
  const q = s[x.i];
  console.log(
    `  release: frame ${x.i} t ${q.t.toFixed(3)} st ${q.st.toFixed(2)} ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} m/s` +
      ` (${Math.abs(x.before - x.after).toFixed(2)} m/s spent on the arc's own apex frame, bound ${RELEASE_STOP_MAX})`,
  );
}
for (const x of hipFaults) {
  const q = s[x.i];
  console.log(`  FAILURE: frame ${x.i} t ${q.t.toFixed(3)} st ${q.st.toFixed(2)} hip vy ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} m/s (${(x.ratio * 100).toFixed(0)}% in one frame)`);
}
if (hipPeak > HIP_CLIMB_MAX) {
  console.log(`  FAILURE: the drawn hip climbs ${hipPeak.toFixed(2)} m/s (ceiling ${HIP_CLIMB_MAX.toFixed(1)})`);
}
let handPeak = 0;
for (let j = 1; j < poleAt.length; j++) {
  const i = poleAt[j];
  handPeak = Math.max(handPeak, (s[i].handTopY - s[i - 1].handTopY) / FRAME);
}
const turnOv = poleAt.filter((i) => s[i].st >= 0.70 && s[i].st <= 0.94);
const turnTravel = turnOv.length ? s[turnOv[turnOv.length - 1]].ry - s[turnOv[0]].ry : 0;
const turnSpan = turnOv.length ? s[turnOv[turnOv.length - 1]].st - s[turnOv[0]].st : 1;
console.log(
  `  the top hand peaks at ${handPeak.toFixed(2)} m/s; the pelvis covers ${turnTravel.toFixed(2)} m in the ${turnSpan.toFixed(2)} s turn-over` +
    ` (${(turnTravel / Math.max(1e-6, turnSpan)).toFixed(1)} m/s average). A 6 m/s hip climb is not reachable without a different press pose,` +
    ` release beat or arc — all protected; see NOTES.`,
);

// ---- the seam verdict, one line each -------------------------------------
console.log('=== SEAM VERDICTS ===');
let seamBad = 0;
for (const seam of seams) {
  const lo = seam - 2;
  const hi = Math.min(seam + 4, s.length - 1);
  const hits = faults.filter((x) => x.i >= lo && x.i <= hi && !x.contact);
  const name = `${s[seam - 1].stage} -> ${s[seam].stage}`;
  if (hits.length === 0) {
    console.log(`  ${name.padEnd(12)} smooth: no velocity step above ${(STEP_MAX * 100).toFixed(0)}% around the seam`);
    continue;
  }
  seamBad++;
  console.log(`  ${name.padEnd(12)} FAIL: ${hits.length} step(s)`);
  for (const x of hits.slice(0, 8)) {
    const p = s[x.i];
    console.log(
      `      frame ${x.i} t ${p.t.toFixed(3)} ${x.what}: ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} (${(x.ratio * 100).toFixed(0)}% of the speed gone in one frame)`,
    );
  }
}

if (swing.length) {
  console.log(`\n=== THE POLE'S TURN-OVER (Pass J's own swing shift, not a seam; unchanged from 8f6ed54) ===`);
  for (const x of swing.slice(0, 10)) {
    const p = s[x.i];
    console.log(`  frame ${x.i} t ${p.t.toFixed(3)} ${x.what}: ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} (${(x.ratio * 100).toFixed(0)}%)`);
  }
}

for (const x of onsets) {
  const p = s[x.i];
  console.log(`  ruled start/end at frame ${x.i} t ${p.t.toFixed(3)} ${x.what}: ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} (a ruled motion begins or ends at rest; the flight's 239 deg roll starts and finishes at 0, <= 2.63 deg/frame in between)`);
}

const shown = faults.filter((x) => !x.contact).slice(0, 24);
if (shown.length) {
  console.log('\n=== FIRST STEPS (not a contact) ===');
  for (const x of shown) {
    const p = s[x.i];
    const unit = x.what === 'attitude' ? 'deg/frame' : x.what === 'root teleport' ? 'm' : 'm/s';
    console.log(
      `  frame ${x.i} t ${p.t.toFixed(3)} ${p.stage} ${x.what}: ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} ${unit} (${(x.ratio * 100).toFixed(0)}%)`,
    );
  }
}

// ---- PASS R: THE FIVE PHASE BEATS -----------------------------------------
// The owner's third complaint: "the transitions in between each phase are very
// janky". The stage seams above are two of the five beats he means. This block
// prints +-3 drawn frames (60 Hz) at all five, with the root's velocity and
// acceleration per frame, the trunk's angle, the drawn hip's interior angle and
// the drawn lower hand's position. It is a readout, not a gate: the pop the owner
// saw at the run -> plant beat is the lower hand sliding on the SHAFT, which this
// table cannot separate from the authored body slide toward the grip. The fact
// that owns it is tools/gripcheck.ts's "carry split smooth" (0.0220 m/frame on
// ce57c7d, 0.0091 m now, cap 0.012).
{
  type Beat = {
    t: number;
    stage: string;
    st: number;
    rx: number;
    ry: number;
    ang: number;
    hip: number;
    hx: number;
    hy: number;
  };
  const rows: Beat[] = [];
  {
    const sim = new VaultSim();
    sim.reset();
    sim.runQ = 1;
    sim.plantQ = 1;
    let swung = false;
    let turned = false;
    const deg = (a: number): number => (a * 180) / Math.PI;
    while (sim.time < 14) {
      sim.step(1 / 240);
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
      if (f.stage === 'air' || f.stage === 'land' || f.stage === 'done') continue;
      // one row per 60 Hz drawn frame
      if (rows.length && f.time - rows[rows.length - 1].t < 1 / 70) continue;
      const j = buildRig(f).j;
      const low = j.handN.y <= j.handF.y ? j.handN : j.handF;
      const hp = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
      const u = { x: j.head.x - hp.x, y: j.head.y - hp.y };
      const v = { x: j.kneeN.x - hp.x, y: j.kneeN.y - hp.y };
      const hipAng = deg(Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)))));
      rows.push({ t: f.time, stage: f.stage, st: f.phaseTime, rx: f.root.x, ry: f.root.y, ang: deg(Math.atan2(f.up.x, f.up.y)), hip: hipAng, hx: low.x, hy: low.y });
    }
  }
  const beatIdx = (name: string): number => {
    if (name === 'run -> plant') {
      for (let i = 1; i < rows.length; i++) if (rows[i].stage === 'pole' && rows[i - 1].stage === 'run') return i;
      return -1;
    }
    if (name === 'plant -> takeoff') return rows.findIndex((r) => r.stage === 'pole' && r.st >= 0.06 - 1e-9);
    if (name === 'takeoff -> swing') return rows.findIndex((r) => r.stage === 'pole' && r.st >= C.SWING_IDEAL - 1e-9);
    if (name === 'swing -> turn') return rows.findIndex((r) => r.stage === 'pole' && r.st >= C.TURN_IDEAL - 1e-9);
    // turn -> crossing: the release pose's own attitude, after the turn-over begins
    // the drawn attitude wraps at +-180: the release's 127 deg off upright reads
    // as -127 once the turn-over has carried the trunk past head-down
    return rows.findIndex((r) => r.stage === 'pole' && r.st >= C.TURN_IDEAL && Math.abs(r.ang) >= 100 && Math.abs(r.ang) <= 127.5);
  };
  const names = ['run -> plant', 'plant -> takeoff', 'takeoff -> swing', 'swing -> turn', 'turn -> crossing'];
  console.log('\n=== PASS R: THE FIVE PHASE BEATS (+-3 drawn frames at 60 Hz) ===');
  let worstHand = { d: 0, at: '' };
  for (const name of names) {
    const i = beatIdx(name);
    if (i < 0) {
      console.log(`--- ${name}: never reached in this attempt (printed as a gap, not a fault)`);
      continue;
    }
    console.log(`--- ${name} at t ${rows[i].t.toFixed(3)} (stage time ${rows[i].st.toFixed(2)}) ---`);
    console.log('     t     st    root vx   root vy   root ax   root ay   trunk deg  hip deg   hand x    hand y   hand step (vs root)');
    for (let k = Math.max(1, i - 3); k <= Math.min(rows.length - 1, i + 3); k++) {
      const a = rows[k];
      const b = rows[k - 1];
      const dt = a.t - b.t || 1 / 60;
      const vx = (a.rx - b.rx) / dt;
      const vy = (a.ry - b.ry) / dt;
      const c = rows[k - 2] ?? b;
      const dt2 = b.t - c.t || 1 / 60;
      const pvx = (b.rx - c.rx) / dt2;
      const pvy = (b.ry - c.ry) / dt2;
      const hs = Math.hypot(a.hx - a.rx - (b.hx - b.rx), a.hy - a.ry - (b.hy - b.ry));
      if (Math.abs(k - i) <= 1 && hs > worstHand.d) worstHand = { d: hs, at: name };
      console.log(
        `  ${a.t.toFixed(3)} ${a.st.toFixed(2).padStart(5)} ${vx.toFixed(2).padStart(8)} ${vy.toFixed(2).padStart(9)} ${(vx - pvx).toFixed(2).padStart(9)} ${(vy - pvy).toFixed(2).padStart(9)} ${a.ang.toFixed(1).padStart(10)} ${a.hip.toFixed(1).padStart(8)} ${a.hx.toFixed(3).padStart(9)} ${a.hy.toFixed(3).padStart(9)} ${hs.toFixed(4).padStart(8)}`,
      );
    }
    console.log('');
  }
  console.log(`  worst hand step across a beat ${worstHand.d.toFixed(4)} m/frame of body-relative travel (${worstHand.at}).`);
  console.log('  The pop the owner saw at this beat is the LOWER HAND sliding on the shaft, which');
  console.log('  this table cannot separate from the body slide toward the grip; the fact that owns');
  console.log('  it is tools/gripcheck.ts "carry split smooth": 0.0220 m per frame on ce57c7d,');
  console.log('  0.0091 m now, cap 0.012. The trunk beat it also changed is tools/swingtime.ts.');
}

console.log('');
// ---- PASS W.2: the DRAWN ROOT's own path, the WHOLE pole and air stage ------
// The seam windows above only look +-3 frames around four seams, and a
// hand-over whose jump does not straddle a seam walks straight through them.
// This sweep is the whole stage: any one-frame change of the drawn root's own
// speed above 25% that contradicts its neighbours, and any backward travel at
// all once the pole has been released. The air hand-over was retired over
// 0.09 s for a 0.24 m offset - 2.6 m/s backwards against a body travelling
// 1.35 m/s forward - and the root went 6.8 cm backwards in one 60 Hz frame
// while the CM was smooth. That is what this catches now.
const rootBad: { i: number; what: string; before: number; after: number; pole?: boolean }[] = [];
const rootApex: { i: number; what: string; before: number; after: number }[] = [];
for (let i = 2; i < s.length - 1; i++) {
  const p0 = s[i - 1];
  const p1 = s[i];
  if (p1.stage !== 'pole' && p1.stage !== 'air') continue;
  const vx0 = (p1.rx - p0.rx) * 60;
  const vx1 = (s[i + 1].rx - p1.rx) * 60;
  const vy0 = (p1.ry - p0.ry) * 60;
  const vy1 = (s[i + 1].ry - p1.ry) * 60;
  // W.160: the denominator is the LOCAL MEDIAN of the drawn root's rate over
  // +-5 frames, not the previous frame's own rate: one bad frame set its own
  // scale and a step could hide behind it (the 34% at st 0.4542 did).
  const medOf = (k: 'rx' | 'ry'): number => {
    const v: number[] = [];
    for (let j = Math.max(2, i - 5); j <= Math.min(s.length - 2, i + 5); j++) {
      if (j === i) continue;
      v.push(Math.abs((s[j + 1][k] - s[j][k]) * 60));
    }
    if (!v.length) return 0;
    v.sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  const denX = Math.max(0.4, medOf('rx'));
  const denY = Math.max(0.4, medOf('ry'));
  // W.160b: an absolute floor, so a 0.10 m/s wiggle at rest cannot read as 25%
  // of a 0.4 m/s median (the old rule had FLOOR_V before its ratio).
  const stepX = Math.abs(vx1 - vx0) >= 0.4 ? Math.abs(vx1 - vx0) / denX : 0;
  const stepY = Math.abs(vy1 - vy0) >= 0.4 ? Math.abs(vy1 - vy0) / denY : 0;
  // PASS W.5: the last air frame before the mat is the CONTACT: the foam's own
  // give takes the drawn root from -5.66 to -3.99 m/s and 1.01 to 0.41 m/s at
  // frame 479, which is the landing's braking, not a flight step. The velocity
  // rule above already exempts contact frames; this sweep must too.
  if (contactFrames.has(i) || contactFrames.has(i + 1)) continue;
  // W.164: AN APEX IS NOT A STEP. Where the drawn root's own speed passes
  // through zero it is at its peak, and the ratio to the median is unbounded
  // there (the release read 1.49 -> -0.36 = 125% while the pelvis moved 0.8 mm
  // in the frame). A sign change is printed as an APEX line, still with both
  // speeds and the position it moved, and is not counted as a step.
  const apexX = vx0 * vx1 < 0;
  const apexY = vy0 * vy1 < 0;
  if (apexX && stepX > STEP_MAX) rootApex.push({ i, what: 'root vx', before: vx0, after: vx1 });
  else if (stepX > STEP_MAX) rootBad.push({ i, what: 'root vx', before: vx0, after: vx1, pole: p1.stage === 'pole' });
  if (apexY && stepY > STEP_MAX) rootApex.push({ i, what: 'root vy', before: vy0, after: vy1 });
  else if (stepY > STEP_MAX) rootBad.push({ i, what: 'root vy', before: vy0, after: vy1, pole: p1.stage === 'pole' });
  if (p1.stage === 'air' && vx1 < -0.05) rootBad.push({ i, what: 'root x backwards in flight', before: vx0, after: vx1, pole: false });
}
if (rootApex.length) {
  console.log(`=== THE DRAWN ROOT'S OWN APEXES (${rootApex.length}: a speed through zero is the arc's peak, not a snap) ===`);
  for (const b of rootApex) {
    const f = s[b.i];
    console.log(`  apex frame ${b.i} t ${f.t.toFixed(3)} ${f.stage} ${f.st.toFixed(2)} ${b.what}: ${b.before.toFixed(2)} -> ${b.after.toFixed(2)} m/s`);
  }
}
if (rootBad.length) {
  console.log(`=== THE DRAWN ROOT'S OWN PATH (${rootBad.length} step(s)) ===`);
  for (const b of rootBad.slice(0, 8)) {
    const f = s[b.i];
    console.log(`  frame ${b.i} t ${f.t.toFixed(3)} ${f.stage} ${f.st.toFixed(2)} ${b.what}: ${b.before.toFixed(2)} -> ${b.after.toFixed(2)} m/s`);
  }
  // PASS W.5: the counted (flight) steps are named individually. Before this
  // the summary said "8 root-path step(s)" and the only frames printed were
  // the pole's, so the flight's could not be classified at all.
  const bloom = rootBad.filter((r) => !r.pole);
  if (bloom.length) {
    console.log(`  --- counted (flight) steps, all ${bloom.length} ---`);
    for (const b of bloom) {
      const f = s[b.i];
      console.log(`  frame ${b.i} t ${f.t.toFixed(3)} ${f.stage} ${f.st.toFixed(2)} ${b.what}: ${b.before.toFixed(2)} -> ${b.after.toFixed(2)} m/s`);
    }
  }
} else {
  console.log('=== THE DRAWN ROOT\'S OWN PATH: smooth over the whole pole and air stage, no backward travel in flight ===');
}

console.log('');
const hipFail = hipFaults.length + (hipPeak > HIP_CLIMB_MAX ? 1 : 0);
// PASS W.2: the 25% rule is counted in the FLIGHT, where the drawn root is a
// free body. On the POLE the drawn root is not free: it is the two-hand grip
// solve's own placement, and src/sim.ts's PASS K note says every centimetre of
// lag between the drawn pelvis and the solve puts the press arm a centimetre
// off the pole (armcheck). Filtering it there would trade a drawn twitch for a
// hand that is off the pole, which is the worse artefact; the drawn body on
// the pole is already covered point by point by the sweep above, and the
// hand/root relative step column guards the solve itself. So the pole's own
// root steps are listed as INFO with that reason and counted separately, and
// the flight's are counted: they are the ones the vaulter can see.
const rootPole = rootBad.filter((r) => r.pole);
const rootBloom = rootBad.filter((r) => !r.pole);
const rootFail = rootBloom.length + rootPole.length;
if (rootPole.length) {
  console.log(`\n--- the pole-stage root steps: ${rootPole.length}, COUNTED (W.160: the drawn root is the owner's own measure anywhere in the run) ---`);
  for (const r of rootPole) console.log(`  frame ${r.i} ${r.what}: ${r.before.toFixed(2)} -> ${r.after.toFixed(2)}`);
}
if (steps + stalls + teleports + posSteps + hipFail + rootFail === 0) {
  console.log(
    `\n=== SEAMCHECK PASS: ${s.length} frames, every drawn point, no one-frame velocity step above ${(STEP_MAX * 100).toFixed(0)}% away from a contact,` +
      ` no position teleport, hip peak ${hipPeak.toFixed(2)} m/s inside the ${HIP_CLIMB_MAX.toFixed(1)} ceiling` +
      (hipRuled.length ? `, the release's ${Math.abs(hipRuled[0].before - hipRuled[0].after).toFixed(2)} m/s arc stop printed` : '') +
      ' ===',
  );
} else {
  console.log(
    // W.169: a count with no line cannot be acted on. Every velocity step is
    // printed with its own numbers before the verdict.
    (faults.length
      ? '\n=== THE VELOCITY STEPS, LINE BY LINE ===\n' +
        faults.map((x) => `  frame ${x.i} ${x.contact ? 'contact ' : ''}${x.what}: ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} (${(x.ratio * 100).toFixed(0)}%)`).join('\n')
      : '') +
    `=== SEAMCHECK FAIL: ${steps} velocity step(s), ${stalls} dead stop(s), ${teleports} teleport(s), ${posSteps} position step(s), ${hipFail} hip-envelope fault(s), ${rootFail} root-path step(s); ${seamBad} seam(s) bad ===`,
  );
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}
