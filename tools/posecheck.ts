// Verifies that no joint teleports between frames, especially at phase seams.
import { VaultSim, CROSS_ANGLE, DRAWN_INVERT_ANGLE } from '../src/sim';
import { buildRig } from '../src/rig';

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const dt = 1 / 120;
let swingDone = false;
let turnDone = false;
let prev: Record<string, { x: number; y: number }> | null = null;
// same elbow continuity the renderer keeps, so the table measures the drawn arm
let prevArms: { n: { x: number; y: number }; f: { x: number; y: number } } | undefined;
const worst: Record<string, { d: number; stage: string; t: number }> = {};
// planted feet must stay under the athlete: a foot planted a stride ahead or
// behind means the gait base index is wrong, and the leg IK then clamps and
// the shoe floats. This is the failure the joint-travel table cannot see.
const stance = { ahead: -99, behind: 99, bad: 0, t: 0 };
// The shoes must point with the swing: at the pole's top the feet line up with
// the vertical legs and the toes point up (the reference's pointed shoes),
// and through the bar crossing they lead toward the mats (+x). Without this
// guard the ankles could flex back on the runway side and no other tool would
// notice.
const shoes = {
  poleAng: 0, poleToeY: 99, poleUpY: 0, poleN: 0,
  airAng: 0, airToeX: 99, airN: 0,
  seamOff: 0, midN: 0, airUpOff: 0, turnN: 0,
  lastPoleUp: null as null | { x: number; y: number },
  firstAirUp: null as null | { x: number; y: number },
};
const pike = { peakFold: 0, peakHip: -9, peakN: 0, unwindFold: 180, unwindN: 0 };
// the pole's top window, the crossing window, and the beat by which the turn
// over the bar must be finished (before the bar plane at ~0.31 s)
const TOP_FROM = 0.9;
const CROSS_FROM = 0.18;
const CROSS_TO = 0.4;
const TURN_BY = 0.31;
// the pike at the very top of the flight: the drawn hips are the high point
// and the torso folds toward the legs (the reference's top-of-the-flight V);
// it unwinds before the landing hand-over
const PIKE_PEAK: [number, number] = [0.25, 0.4];
const PIKE_UNWIND: [number, number] = [0.6, 0.75];
// The apex fold before the pike was ~153 deg at the pelvis, and PIKE_DEPTH
// (0.36 rad = 21 deg) takes it to ~132, so 140 leaves ~8 deg of headroom while
// still failing a straight layout; the unwind's 150 matches the landing
// hand-over's near-straight legs (the rig needs them on the right side of the
// chord before the IK takes over).

while (sim.time < 14) {
  sim.step(dt);
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= 0.4) {
      swingDone = true;
      sim.swing();
    }
    if (!turnDone && sim.stageTime >= 1.0) {
      turnDone = true;
      sim.turn();
    }
  }
  const f = sim.frame();
  if (f.stage === 'run') {
    for (const ft of [f.footNear, f.footFar]) {
      if (!ft?.planted) continue;
      const ahead = ft.x - sim.hipX;
      if (ahead > stance.ahead) { stance.ahead = ahead; stance.t = sim.stageTime; }
      if (ahead < stance.behind) stance.behind = ahead;
      // a trailing planted foot is behind the hip at push-off (the body has
      // passed over it); a wrong gait base would put it a whole stride (~1.95 m)
      // off, so 0.75 m is still far inside that failure
      if (ahead > 0.6 || ahead < -0.75) stance.bad++;
    }
  }
  const r = buildRig(f, prevArms);
  prevArms = { n: r.j.elbowN, f: r.j.elbowF };
  {
    // foot direction vs the shin (knee -> ankle): 0 deg = toes in line with
    // the shin. The toe's direction is reported in the body frame: up the pole
    // at the top, toward the pit (+x) at the crossing.
    const shoe = (knee: { x: number; y: number }, ankle: { x: number; y: number }, toe: { x: number; y: number }) => {
      const sx = ankle.x - knee.x;
      const sy = ankle.y - knee.y;
      const fx = toe.x - ankle.x;
      const fy = toe.y - ankle.y;
      const sl = Math.hypot(sx, sy) || 1;
      const fl = Math.hypot(fx, fy) || 1;
      return {
        ang: Math.acos(Math.max(-1, Math.min(1, (sx * fx + sy * fy) / (sl * fl)))) * 180 / Math.PI,
        toeX: fx / fl,
        toeY: fy / fl,
      };
    };
    const sides = [
      shoe(r.j.kneeN, r.j.ankleN, r.j.toeN),
      shoe(r.j.kneeF, r.j.ankleF, r.j.toeF),
    ];
    const inPoleLayout = f.stage === 'pole' && sim.stageTime >= TOP_FROM;
    const inAirCrossing = f.stage === 'air' && f.phaseTime >= CROSS_FROM && f.phaseTime <= CROSS_TO;
    if (inPoleLayout || inAirCrossing) {
      const ang = Math.max(...sides.map((s) => s.ang));
      const toeX = Math.min(...sides.map((s) => s.toeX));
      const toeY = Math.min(...sides.map((s) => s.toeY));
      if (inPoleLayout) {
        shoes.poleN++;
        shoes.poleAng = Math.max(shoes.poleAng, ang);
        shoes.poleToeY = Math.min(shoes.poleToeY, toeY);
        if (f.up.y < shoes.poleUpY) shoes.poleUpY = f.up.y;
      } else {
        shoes.airN++;
        shoes.airAng = Math.max(shoes.airAng, ang);
        shoes.airToeX = Math.min(shoes.airToeX, toeX);
      }
    }
  }
  // the pike at the top: the drawn body folds at the hips (the near torso->
  // thigh angle well under straight), the hips are the highest joint, and the
  // fold is gone again by the landing hand-over
  if (f.stage === 'air') {
    const foldAt = (knee: { x: number; y: number }) => {
      const dir = (b: { x: number; y: number }) => Math.atan2(b.y - r.j.pelvis.y, b.x - r.j.pelvis.x) * 180 / Math.PI;
      let fold = Math.abs(dir(r.j.head) - dir(knee));
      if (fold > 180) fold = 360 - fold;
      return fold;
    };
    // both legs count: the far leg's depth-split angle must not hide a straight
    // one, and the *higher* foot is the one that must stay under the hips
    // (the pair may split, so a one-foot-up pike fails)
    const fold = Math.max(foldAt(r.j.kneeN), foldAt(r.j.kneeF));
    const highToe = Math.max(r.j.toeN.y, r.j.toeF.y);
    if (f.phaseTime >= PIKE_PEAK[0] && f.phaseTime <= PIKE_PEAK[1]) {
      pike.peakN++;
      pike.peakFold = Math.max(pike.peakFold, fold);
      pike.peakHip = Math.max(pike.peakHip, highToe - r.j.pelvis.y);
    }
    if (f.phaseTime >= PIKE_UNWIND[0] && f.phaseTime <= PIKE_UNWIND[1]) {
      pike.unwindN++;
      pike.unwindFold = Math.min(pike.unwindFold, fold);
    }
  }
  // the turn over the bar, sampled from the release on: the seam must hand the
  // pole's vertical I over without a snap, the drawn body must pass through
  // the intermediate angles (a real turn, not a teleport), and it must be at
  // the crossing before the bar plane
  if (f.stage === 'pole') shoes.lastPoleUp = { x: f.up.x, y: f.up.y };
  if (f.stage === 'air') {
    if (!shoes.firstAirUp) {
      shoes.firstAirUp = { x: f.up.x, y: f.up.y };
      if (shoes.lastPoleUp) {
        shoes.seamOff = Math.hypot(f.up.x - shoes.lastPoleUp.x, f.up.y - shoes.lastPoleUp.y);
      }
    }
    if (f.phaseTime <= TURN_BY) {
      shoes.turnN++;
      if (f.phaseTime >= CROSS_FROM) {
        shoes.airUpOff = Math.max(shoes.airUpOff, Math.abs(f.up.y - Math.cos(CROSS_ANGLE)));
      }
      const topY = Math.cos(DRAWN_INVERT_ANGLE);
      if (f.up.y > topY + 0.02 && f.up.y < Math.cos(CROSS_ANGLE) - 0.02) shoes.midN++;
    }
  }
  const cur: Record<string, { x: number; y: number }> = {
    pelvis: r.j.pelvis,
    head: r.j.head,
    handN: r.j.handN,
    handF: r.j.handF,
    ankleN: r.j.ankleN,
    ankleF: r.j.ankleF,
    toeN: r.j.toeN,
    toeF: r.j.toeF,
  };
  // elbows are judged on the mat, where the landing arm's authored arc owns the
  // elbow side; through the grip the shoulder can fold onto the hand and at the
  // release the drawn anchor changes, where no elbow side is meaningful.
  if (f.onMat) {
    cur.elbowN = r.j.elbowN;
    cur.elbowF = r.j.elbowF;
  }
  if (prev) {
    for (const k of Object.keys(cur)) {
      if (!prev[k]) continue;
      const d = Math.hypot(cur[k].x - prev[k].x, cur[k].y - prev[k].y);
      if (!worst[k] || d > worst[k].d) worst[k] = { d, stage: sim.stage, t: sim.stageTime };
    }
  }
  prev = cur;
  if (sim.stage === 'done') break;
}

console.log('\n=== MAX JOINT TRAVEL PER 1/120 s FRAME ===');
for (const [k, v] of Object.entries(worst)) {
  console.log(`${k.padEnd(8)} ${v.d.toFixed(3).padStart(6)} m   at ${v.stage} t=${v.t.toFixed(2)}`);
}

console.log('\n=== SWING SHAPES (vertical I, pointed shoes, feet-first crossing) ===');
console.log(
  `pike (air ${PIKE_PEAK[0]}..${PIKE_PEAK[1]}): ${pike.peakN} frames, worst fold ${pike.peakFold.toFixed(0)} deg, hips-vs-high-toe ${pike.peakHip.toFixed(2)}; ` +
    `unwind (air ${PIKE_UNWIND[0]}..${PIKE_UNWIND[1]}): ${pike.unwindN} frames, worst fold ${pike.unwindFold.toFixed(0)} deg`,
);
console.log(
  `pole top (t>=0.9): ${shoes.poleN} frames, up.y ${shoes.poleUpY.toFixed(2)}, worst foot-vs-shin ${shoes.poleAng.toFixed(0)} deg, min toe.y ${shoes.poleToeY.toFixed(2)}; ` +
    `bar crossing (air ${CROSS_FROM}..${CROSS_TO}): ${shoes.airN} frames, worst ${shoes.airAng.toFixed(0)} deg, min toe.x ${shoes.airToeX.toFixed(2)}; ` +
    `turn over the bar: ${shoes.turnN} frames, seam off ${shoes.seamOff.toFixed(2)}, ${shoes.midN} intermediate, worst off the crossing by ${shoes.airUpOff.toFixed(2)}`,
);
console.log('\n=== PLANTED FEET (run) ===');
console.log(
  `plant x offset from hip: ${stance.behind.toFixed(2)} .. +${stance.ahead.toFixed(2)} m, out of range: ${stance.bad} frames`,
);

const problems: string[] = [];
if (sim.stage !== 'done') problems.push(`the attempt never reached its done stage (stopped in ${sim.stage})`);
const worstEntry = Object.entries(worst).reduce((m, e) => (e[1].d > m[1].d ? e : m), Object.entries(worst)[0]);
// at 1/120 s sampling the normal worst joint is ~0.13 m per frame; a 0.2 m
// cap keeps real headroom for a fast limb while still catching a teleport (the
// old run->pole hang shift moved joints 0.33 m in one frame)
if (worstEntry[1].d > 0.2) problems.push(`a joint moves ${worstEntry[1].d.toFixed(2)} m in one frame (${worstEntry[0]})`);
if (stance.bad > 0) problems.push(`${stance.bad} planted stance frames put a foot outside 0.6 m ahead / 0.75 m behind the hip`);
if (shoes.poleN < 5 || shoes.airN < 5) problems.push(`the shoe orientation was not sampled through the top/crossing (${shoes.poleN}/${shoes.airN} frames)`);
if (shoes.poleUpY > -0.95) problems.push(`the drawn swing does not finish in a vertical I (up.y ${shoes.poleUpY.toFixed(2)})`);
if (shoes.poleAng > 25 || shoes.poleToeY <= 0.5) problems.push(`at the pole top the pointed shoes do not line up with the legs (${shoes.poleAng.toFixed(0)} deg off the shin, toe.y ${shoes.poleToeY.toFixed(2)})`);
if (shoes.airAng > 30 || shoes.airToeX <= 0.2) problems.push(`across the bar the shoes do not lead toward the mats (${shoes.airAng.toFixed(0)} deg off the shin, toe.x ${shoes.airToeX.toFixed(2)})`);
if (shoes.turnN < 5 || shoes.airUpOff > 0.05) problems.push(`the turn over the bar is not finished before the bar (off by ${shoes.airUpOff.toFixed(2)} at t<=${TURN_BY})`);
if (shoes.seamOff > 0.03) problems.push(`the pole-to-air seam snaps the drawn body (off by ${shoes.seamOff.toFixed(2)})`);
if (shoes.midN < 3) problems.push(`the turn over the bar is not drawn (${shoes.midN} intermediate frames)`);
if (pike.peakN < 5 || pike.peakFold > 140) problems.push(`the drawn body does not pike at the top of the flight (fold ${pike.peakFold.toFixed(0)} deg)`);
if (pike.peakHip > 0.02) problems.push(`a drawn foot is above the hips at the top (by ${pike.peakHip.toFixed(2)} m)`);
if (pike.unwindN < 5 || pike.unwindFold < 150) problems.push(`the pike is still folded at the landing hand-over (fold ${pike.unwindFold.toFixed(0)} deg)`);
console.log(`\n=== POSE PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' - ' + p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
