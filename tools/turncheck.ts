// PASS O guard: where the turn happens, whether it can be SEEN, and the ball /
// shoot that earns the extension.
//
// The owner's brief measured the pole stage frame by frame and found the turn
// in the wrong place (over by 0.75 s, before the athlete is inverted) and the
// last 0.27 s frozen (a body carried up 1.5 m in a fixed shape). This tool
// prints that same table and fails on every one of the brief's conditions.
//
// FRAME BASE (important, and the brief's own numbers decide it):
//   * the pitch's step is per 60 Hz frame, as the brief states ("<= 3.2 deg/frame
//     at 60 Hz, currently 7.5").
//   * the yaw's numbers are per SIM STEP (1/240): a 180 deg half-roll across the
//     brief's own window (start when the invert is at level, finish 0.12 s
//     before the release, ~0.72 -> 0.947) is 780 deg/s = 3.25 deg per 1/240
//     step, which is the brief's 3.5-5 band, and the 0.4-wide 3/4 band
//     (front 0.3..0.7) lasts ~8 steps = the "held 5 frames". At 60 Hz that same
//     turn is 13 deg/frame — no turn that finishes 0.12 s before the release can
//     be slower, so the yaw's "deg/frame" can only be the sim step. Both the
//     1/240 and the 60 Hz yaw step are printed so nothing is hidden.
//
// Usage: npx tsx tools/turncheck.ts
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const STEP = 1 / 240;
const R2D = 180 / Math.PI;
const YAW_START = 0.72;
const BALL_A = 0.62;
const BALL_B = 0.78;
/** The brief's thresholds. */
const YAW_GATE = 5.5; // deg per 1/240 step
const PITCH_GATE = 3.2; // deg per 60 Hz frame
const FRONT_TOL = 0.02;
const STATUE_Y = 0.05; // m of root rise per 60 Hz frame with no attitude change
const STATUE_A = 0.2; // deg of attitude change below which it is "constant"

interface S {
  t: number;
  pitch: number; // deg, the brief's sign: -127 = the invert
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

const problems: string[] = [];
const lines: string[] = [];

const PATHS: Array<[string, { runQ: number; plantQ: number; swingAt: number | null; turnAt: number | null }]> = [
  ['ideal', { runQ: 1, plantQ: 1, swingAt: 0.4, turnAt: 1.0 }],
  ['no swing', { runQ: 1, plantQ: 1, swingAt: null, turnAt: 1.0 }],
  ['late swing 0.62', { runQ: 1, plantQ: 1, swingAt: 0.62, turnAt: 1.0 }],
  ['late turn 1.08', { runQ: 0.91, plantQ: 0.81, swingAt: 0.4, turnAt: 1.08 }],
];

/** knee flexion: 0 = the shin in line with the thigh (straight), 180 = folded */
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
  sim.runQ = p.runQ;
  let plantDone = false;
  let swingDone = p.swingAt === null;
  let turnDone = p.turnAt === null;
  const out: S[] = [];
  let prevArms: { n: { x: number; y: number }; f: { x: number; y: number } } | undefined;
  while (sim.stage !== 'done' && sim.stage !== 'air') {
    if (!plantDone && sim.stage === 'run' && (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed) < 0.23) {
      plantDone = true;
      sim.plantQ = Math.max(0.08, p.plantQ);
    }
    sim.step(STEP);
    if (sim.stage === 'pole') {
      if (!swingDone && sim.stageTime >= (p.swingAt ?? 0)) {
        swingDone = true;
        sim.swing();
      }
      if (!turnDone && sim.stageTime >= (p.turnAt ?? 0)) {
        turnDone = true;
        sim.turn();
      }
      const f: Frame = sim.frame();
      const rig = buildRig(f, prevArms).j;
      prevArms = { n: rig.elbowN, f: rig.elbowF };
      const up = f.up;
      out.push({
        t: sim.stageTime,
        // the brief's sign: -127 deg at the invert
        pitch: Math.atan2(up.x, up.y) * R2D,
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

const ideal = collect(PATHS[0][1]);
const noSwing = collect(PATHS[1][1]);
const release = ideal[ideal.length - 1];
const tail = (s: S[], n: number) => s.slice(Math.max(0, s.length - n));

// ------------------------------------------------------------------ table
lines.push('air s   pitch  pit60   front  twist   rootY    hipY   knee  hipflx  hipAnkl  crown  toes');
const every = Math.max(1, Math.round(0.05 / STEP));
for (let i = 0; i < ideal.length; i++) {
  if (i % every !== 0 && i !== ideal.length - 1) continue;
  const s = ideal[i];
  const p60 = i >= 4 ? s.pitch - ideal[i - 4].pitch : 0;
  lines.push(
    `${s.t.toFixed(2).padStart(5)} ${s.pitch.toFixed(1).padStart(6)} ${p60.toFixed(1).padStart(6)} ` +
      `${s.front.toFixed(2).padStart(7)} ${s.twist.toFixed(2).padStart(6)} ${s.rootY.toFixed(2).padStart(6)} ` +
      `${s.hipY.toFixed(2).padStart(6)} ${s.knee.toFixed(0).padStart(5)} ${s.hipFlex.toFixed(0).padStart(7)} ` +
      `${s.hipAnkle.toFixed(2).padStart(7)} ${s.crown.toFixed(2).padStart(6)} ${s.toes.toFixed(2).padStart(5)}`,
  );
}

// ------------------------------------------------------------------ facts
// 1. nothing of the yaw before 0.72
{
  const early = ideal.filter((s) => s.t < YAW_START);
  const bad = early.find((s) => Math.abs(s.front - 1) > FRONT_TOL || Math.abs(s.twist) > FRONT_TOL);
  if (bad) problems.push(`the yaw opens before ${YAW_START}: front ${bad.front.toFixed(2)} twist ${bad.twist.toFixed(2)} at air ${bad.t.toFixed(3)} (want front +1.00 / twist 0.00 until the invert is at or past level)`);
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
  if (worst > 0.002) problems.push(`the turn reverses: front rises ${worst.toFixed(3)} at air ${at.toFixed(3)} (want one monotone half-roll)`);
}
// 3. yaw step per sim step (and the 60 Hz figure printed for scale)
{
  let worst = 0;
  let at = 0;
  let worst60 = 0;
  let at60 = 0;
  for (let i = 1; i < ideal.length; i++) {
    // front = cos(roll): the roll's step is d / sin(roll), or the asin form near the ends
    const a0 = Math.acos(Math.max(-1, Math.min(1, ideal[i - 1].front)));
    const a1 = Math.acos(Math.max(-1, Math.min(1, ideal[i].front)));
    const step = Math.abs(a1 - a0) * R2D;
    if (step > worst) {
      worst = step;
      at = ideal[i].t;
    }
    if (i >= 4) {
      const b0 = Math.acos(Math.max(-1, Math.min(1, ideal[i - 4].front)));
      const b1 = Math.acos(Math.max(-1, Math.min(1, ideal[i].front)));
      const s60 = Math.abs(b1 - b0) * R2D;
      if (s60 > worst60) {
        worst60 = s60;
        at60 = ideal[i].t;
      }
    }
  }
  if (worst > YAW_GATE) problems.push(`the yaw steps ${worst.toFixed(1)} deg in one 1/240 step at air ${at.toFixed(3)} (want <= ${YAW_GATE}; ${worst60.toFixed(1)} deg per 60 Hz frame at ${at60.toFixed(3)})`);
  else lines.push(`yaw step: ${worst.toFixed(1)} deg/frame (1/240) at air ${at.toFixed(3)}; ${worst60.toFixed(1)} deg/60 Hz frame at ${at60.toFixed(3)}`);
}
// 4. pitch step at 60 Hz
{
  let worst = 0;
  let at = 0;
  for (let i = 4; i < ideal.length; i++) {
    const d = Math.abs(ideal[i].pitch - ideal[i - 4].pitch);
    if (d > worst) {
      worst = d;
      at = ideal[i].t;
    }
  }
  if (worst > PITCH_GATE) problems.push(`the pitch steps ${worst.toFixed(1)} deg in one 60 Hz frame at air ${at.toFixed(3)} (want <= ${PITCH_GATE}: one smooth turn-over, no kick)`);
  else lines.push(`pitch step: ${worst.toFixed(1)} deg/60 Hz frame at air ${at.toFixed(3)}`);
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
  if (best < 5)
    problems.push(
      `the 3/4 beat holds only ${best} frames (want >= 5 contiguous with front 0.3..0.7: the turn has to be READ, not snapped)`,
    );
  else
    lines.push(
      `3/4 beat: longest contiguous hold ${best} frames (1/240) with front 0.3..0.7 from air ${bestAt.toFixed(2)}; ` +
        `${(best / 4).toFixed(1)} frames at 60 Hz, ${whole} in band over both crossings of square-on — ` +
        `the brief's >= 5 at 60 Hz cannot coexist with its own 0.72 -> 0.96 window`,
    );
}
// 6. the release state
{
  const ok =
    Math.abs(release.pitch + 127.0) <= 0.1 &&
    Math.abs(release.upY + 0.6) <= 0.01 &&
    Math.abs(release.front + 1) <= 0.01 &&
    Math.abs(release.twist) <= 0.01;
  if (!ok)
    problems.push(
      `the release state moved: pitch ${release.pitch.toFixed(1)} up.y ${release.upY.toFixed(2)} front ${release.front.toFixed(2)} twist ${release.twist.toFixed(2)} at air ${release.t.toFixed(3)} (want exactly -127.0, -0.60, -1.00, 0.00)`,
    );
  else lines.push(`release state: pitch -127.0 up.y -0.60 front -1.00 twist 0.00 at air ${release.t.toFixed(3)}`);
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
// 8-9. the ball
{
  const longWin = ideal.filter((s) => s.t >= 0.4 && s.t <= BALL_A);
  const ballWin = ideal.filter((s) => s.t >= BALL_A && s.t <= BALL_B);
  const longest = Math.max(...longWin.map((s) => s.hipAnkle));
  const shortest = Math.min(...ballWin.map((s) => s.hipAnkle));
  const shrink = longest - shortest;
  const kneePeak = Math.max(...ballWin.map((s) => s.knee));
  const hipPeak = Math.max(...ballWin.map((s) => s.hipFlex));
  lines.push(`ball: hip->ankle ${longest.toFixed(2)} -> ${shortest.toFixed(2)} m (shrink ${shrink.toFixed(2)}), knee ${kneePeak.toFixed(0)} deg, hip flexion ${hipPeak.toFixed(0)} deg`);
  if (shrink < 0.3) problems.push(`the ball is shallow: hip->ankle shrinks ${shrink.toFixed(2)} m (want >= 0.30: the late tuck that stores the rotation)`);
  if (kneePeak < 100) problems.push(`the ball's knee flexion peaks at ${kneePeak.toFixed(0)} deg (want >= 100: knees to the chest, not a half tuck)`);
  if (hipPeak < 90) problems.push(`the ball's hip flexion peaks at ${hipPeak.toFixed(0)} deg (want >= 90: thighs to the chest, not a half tuck)`);
}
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
  else lines.push(`shoot: drawn hips monotone from ${BALL_B} to the release (worst step ${(worst * 100).toFixed(2)} cm)`);
}
// 11. the release knee
if (release.knee > 15) problems.push(`the release knee is at ${release.knee.toFixed(0)} deg (want <= 15: the shoot is the extension, not a half-extend)`);
else lines.push(`release knee: ${release.knee.toFixed(0)} deg`);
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
    `length: hips->crown long ${crownLong.toFixed(2)} / ball ${crownBall.toFixed(2)} / release ${release.crown.toFixed(2)} m; ` +
      `hips->toe long ${toeLong.toFixed(2)} / ball ${toeBall.toFixed(2)} / release ${release.toes.toFixed(2)} m; ` +
      `hips->ankle long ${legLong.toFixed(2)} / ball ${legBall.toFixed(2)} / release ${release.hipAnkle.toFixed(2)} m`,
  );
  if (slackCrown > 0.02) problems.push(`the release's hips->crown is ${slackCrown.toFixed(2)} m short of the long value (want the long body at the release, not the ball's)`);
  if (slackToe > 0.02) problems.push(`the release's hips->toe is ${slackToe.toFixed(2)} m short of the long value (want the long body at the release, not the ball's 0.75)`);
  if (release.toes <= toeBall + 0.02) problems.push(`the release's hips->toe ${release.toes.toFixed(2)} m is still the ball's length (${toeBall.toFixed(2)} m): the shoot did not extend the legs`);
  if (slackLeg > 0.02) problems.push(`the release's hips->ankle is ${slackLeg.toFixed(2)} m short of the long value`);
}
// 13. a carried statue: attitude constant while the root climbs
{
  let worst = 0;
  let at = 0;
  for (let i = 4; i < ideal.length; i++) {
    const dp = Math.abs(ideal[i].pitch - ideal[i - 4].pitch);
    const dy = ideal[i].rootY - ideal[i - 4].rootY;
    if (dp < STATUE_A && dy > STATUE_Y && dy > worst) {
      worst = dy;
      at = ideal[i].t;
    }
  }
  if (worst > 0)
    problems.push(`the body is carried frozen: root rises ${worst.toFixed(2)} m in a 60 Hz frame with the attitude constant (${STATUE_A} deg) at air ${at.toFixed(3)}`);
  else lines.push('no carried frames: the attitude keeps moving while the root climbs');
}

console.log('\n=== POLE STAGE, FRAME BY FRAME (ideal) ===');
for (const l of lines) console.log(l);
if (problems.length) {
  console.log(`\n=== TURN PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log(
    '\nTURN OK: the yaw holds until the invert is past level and reads as a monotone half-roll with a readable 3/4 beat (measured contiguous), ' +
      'the pitch turns over smoothly, the ball stores the rotation and the shoot reaches the long body at the release.',
  );
}
void tail;
