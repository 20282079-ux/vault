// Verifies that no joint teleports between frames, especially at phase seams.
import { VaultSim, C, DRAWN_INVERT_ANGLE, DRAWN_TURN } from '../src/sim';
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
  seamOff: 0, midN: 0, turnN: 0,
  lastPoleUp: null as null | { x: number; y: number },
  firstAirUp: null as null | { x: number; y: number },
};
// The flip guard: after the invert the drawn body must be ONE monotonic
// quarter turn off the I onto its back — no reversal off the I, no second
// rotation owner, no wrap, no overshoot. Every air/land frame contributes its
// signed step of the drawn up-vector's angle; a single negative step fails.
const turn = {
  prevAng: null as number | null,
  startAng: 0,
  total: 0,
  dir: 0,
  reversals: 0,
  worstStep: 0,
  n: 0,
  crossed: false,
  cross: { chestY: -9, upX: 9, headX: 9, pelvisX: 9, pelvisY: 0, toeX: -9, upY: 9 },
};
const pike = { peakFold: 0, peakHip: -9, peakN: 0, unwindFold: 180, unwindN: 0 };
// The fall's own pike: after the bar the drawn legs fold up over the body (the
// reference's V on the way down) and open again before contact. A rigid plank
// through the descent would still pass every other joint gate, and a tuck that
// never opens would hand the land IK a folded leg and pop the first mat frame,
// so both halves are locked here.
const fallPike = { n: 0, up: -9, openN: 0, open: 99 };
// the swing's first beat: the trail (takeoff) leg must stay long and low,
// slightly behind the hips, before the body's swing sweeps it up. The drive
// shin hangs higher, so the two shoes must not bunch at the plant's end.
const swingStart = { n: 0, nBehind: 0, trailKnee: 0, trailAhead: -9, gap: 99 };
// the flight's free hands must stay off the face: beside the ribs, not a fist
// at the chin (the pose the owner called out). Locked by hand-to-head distance.
const airArms = { n: 0, minN: 9, minF: 9 };
const ribs = { n: 0, maxSpan: 0, at: '' };
// the pole's top window, the crossing window, and the beat by which the turn
// over the bar must be finished (before the bar plane at ~0.31 s)
const TOP_FROM = 0.9;
const CROSS_FROM = 0.18;
const CROSS_TO = 0.4;
const TURN_BY = 0.31;
// the drawn attitude the crossing must show: supine, chest and face up, the
// head back toward the runway, the feet leading toward the pit, the hips over
// the bar with the bar under the body (the bar plane is where the hips reach
// BAR_X). The old face-down somersault fails every one of these.
const crossing = { chestUp: 0.7, headBack: -0.15, feetAhead: 0.25, hipsOverBar: 0.6, hipsAboveBar: 0.2 };
// the pike at the very top of the flight: the drawn hips are the high point
// and the torso folds toward the legs (the reference's top-of-the-flight V);
// it unwinds before the landing hand-over
const PIKE_PEAK: [number, number] = [0.25, 0.4];
const PIKE_UNWIND: [number, number] = [0.6, 0.75];
// the fall's pike peak and the beat by which the legs must be back in line
const FALL_PIKE: [number, number] = [0.86, 1.02];
const FALL_OPEN = 1.14;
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
    if (f.phaseTime >= FALL_PIKE[0] && f.phaseTime <= FALL_PIKE[1]) {
      fallPike.n++;
      // both legs: the *lower* toe is the one a one-legged pike would hide
      fallPike.up = Math.max(fallPike.up, Math.min(r.j.toeN.y, r.j.toeF.y) - r.j.pelvis.y);
    }
    if (f.phaseTime >= FALL_OPEN) {
      fallPike.openN++;
      fallPike.open = Math.min(fallPike.open, Math.max(
        Math.abs(r.j.ankleN.y - r.j.pelvis.y), Math.abs(r.j.ankleF.y - r.j.pelvis.y)));
    }
  }
  // the turn over the bar, sampled from the release on: the seam must hand the
  // pole's vertical I over without a snap, the drawn body must pass through
  // the intermediate angles (a real turn, not a teleport), and it must be at
  // the crossing before the bar plane
  if (f.stage === 'pole') shoes.lastPoleUp = { x: f.up.x, y: f.up.y };
  // through the turn and the fall only: the landing rolls the arms out for the
  // impact, which is a different pose (the landing stills cover it)
  if (f.stage === 'air' && f.phaseTime > 0.55) {
    // the guard itself: both free hands sit beside/behind the ribs, not out on
    // a straight arm above the shoulders. Joints are read off the drawn rig.
    ribs.n++;
    const sp = Math.max(
      Math.hypot(r.j.handN.x - r.j.shoulderN.x, r.j.handN.y - r.j.shoulderN.y),
      Math.hypot(r.j.handF.x - r.j.shoulderF.x, r.j.handF.y - r.j.shoulderF.y),
    );
    if (sp > ribs.maxSpan) { ribs.maxSpan = sp; ribs.at = `${f.stage}@${f.phaseTime.toFixed(2)}`; }
  }
  if (f.stage === 'air' && f.phaseTime > 0.05 && f.phaseTime < 0.85) {
    // the whole airborne arc, release to mat approach: the lock exists so a
    // hand can never settle at the chin again, so it is not narrowed to the
    // frames that happen to pass today
    airArms.n++;
    airArms.minN = Math.min(airArms.minN, Math.hypot(r.j.handN.x - r.j.head.x, r.j.handN.y - r.j.head.y));
    airArms.minF = Math.min(airArms.minF, Math.hypot(r.j.handF.x - r.j.head.x, r.j.handF.y - r.j.head.y));
  }
  if (f.stage === 'pole' && f.phaseTime >= 0.22 && f.phaseTime <= 0.36) {
    const trailNear = sim.takeoffIsNear;
    const trailToe = trailNear ? r.j.toeN : r.j.toeF;
    const driveToe = trailNear ? r.j.toeF : r.j.toeN;
    swingStart.n++;
    swingStart.trailKnee = Math.max(swingStart.trailKnee, trailNear ? f.kneeNear : f.kneeFar);
    swingStart.gap = Math.min(swingStart.gap, driveToe.y - trailToe.y);
  }
  // the first beat of the swing, before the drive knee has climbed: the trail
  // leg is still long and its shoe behind the hip line. Separate window from the
  // shoe-gap check above, which is about the pose at ~0.3 s.
  if (f.stage === 'pole' && f.phaseTime >= 0.1 && f.phaseTime <= 0.3) {
    const trailNear = sim.takeoffIsNear;
    const trailAnkle = trailNear ? r.j.ankleN : r.j.ankleF;
    swingStart.nBehind++;
    swingStart.trailAhead = Math.max(swingStart.trailAhead, trailAnkle.x - r.j.pelvis.x);
  }
  // the drawn turn's own timeline: unwrap the up angle, accumulate the signed
  // step and remember the first frame whose hips reach the bar plane
  if (f.stage === 'air' || f.stage === 'land') {
    let ang = Math.atan2(f.up.x, f.up.y);
    if (turn.prevAng === null) {
      turn.startAng = ang;
    } else {
      while (ang - turn.prevAng > Math.PI) ang -= 2 * Math.PI;
      while (ang - turn.prevAng < -Math.PI) ang += 2 * Math.PI;
      const step = ang - turn.prevAng;
      turn.total += step;
      if (Math.abs(step) > 0.002) {
        if (turn.dir === 0) turn.dir = Math.sign(step);
        else if (Math.sign(step) !== turn.dir) {
          turn.reversals++;
          turn.worstStep = Math.min(turn.worstStep, Math.abs(step));
        }
      }
      turn.n++;
    }
    turn.prevAng = ang;
    if (f.stage === 'air' && !turn.crossed && r.j.pelvis.x >= C.BAR_X) {
      turn.crossed = true;
      turn.cross = {
        chestY: f.front * f.fwd.y,
        upX: f.up.x,
        upY: f.up.y,
        headX: r.j.head.x,
        pelvisX: r.j.pelvis.x,
        pelvisY: r.j.pelvis.y,
        toeX: Math.max(r.j.toeN.x, r.j.toeF.x),
      };
    }
  }
  if (f.stage === 'air') {
    if (!shoes.firstAirUp) {
      shoes.firstAirUp = { x: f.up.x, y: f.up.y };
      if (shoes.lastPoleUp) {
        shoes.seamOff = Math.hypot(f.up.x - shoes.lastPoleUp.x, f.up.y - shoes.lastPoleUp.y);
      }
    }
    if (f.phaseTime <= TURN_BY) {
      shoes.turnN++;
      const topY = Math.cos(DRAWN_INVERT_ANGLE);
      const crossY = Math.cos(DRAWN_INVERT_ANGLE - DRAWN_TURN);
      if (f.up.y > topY + 0.02 && f.up.y < crossY - 0.02) shoes.midN++;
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
    `unwind (air ${PIKE_UNWIND[0]}..${PIKE_UNWIND[1]}): ${pike.unwindN} frames, worst fold ${pike.unwindFold.toFixed(0)} deg; ` +
    `fall pike (air ${FALL_PIKE[0]}..${FALL_PIKE[1]}): ${fallPike.n} frames, lower toe ${fallPike.up.toFixed(2)} above hips (both legs), ` +
    `open by ${FALL_OPEN}: ${fallPike.openN} frames, worst ${fallPike.open.toFixed(2)} off the hip line`,
);
console.log(
  `pole top (t>=0.9): ${shoes.poleN} frames, up.y ${shoes.poleUpY.toFixed(2)}, worst foot-vs-shin ${shoes.poleAng.toFixed(0)} deg, min toe.y ${shoes.poleToeY.toFixed(2)}; ` +
    `bar crossing (air ${CROSS_FROM}..${CROSS_TO}): ${shoes.airN} frames, worst ${shoes.airAng.toFixed(0)} deg, min toe.x ${shoes.airToeX.toFixed(2)}; ` +
    `turn over the bar: ${shoes.turnN} frames, seam off ${shoes.seamOff.toFixed(2)}, ${shoes.midN} intermediate; ` +
    `drawn turn ${(turn.total * 180 / Math.PI).toFixed(0)} deg over ${turn.n} frames, ${turn.reversals} reversals (worst ${(turn.worstStep * 180 / Math.PI).toFixed(1)} deg); ` +
    `crossing at${turn.crossed ? '' : ' (never)'}up.x ${turn.cross.upX.toFixed(2)} chest.y ${turn.cross.chestY.toFixed(2)} ` +
    `head.x ${turn.cross.headX.toFixed(2)} hips.x ${turn.cross.pelvisX.toFixed(2)} toe.x ${turn.cross.toeX.toFixed(2)}`,
);
console.log(
  `flight arms (air): ${airArms.n} frames, closest hand-to-head ${Math.min(airArms.minN, airArms.minF).toFixed(2)} m; guard span ${ribs.maxSpan.toFixed(2)} m at ${ribs.at} over ${ribs.n} frames`,
);
console.log(
  `swing start (pole 0.22..0.36): ${swingStart.n} frames, trail knee ${(swingStart.trailKnee * 180 / Math.PI).toFixed(0)} deg, ` +
    `trail shoe vs hip line ${swingStart.trailAhead.toFixed(2)} m, shoe gap ${swingStart.gap.toFixed(2)} m`,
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
if (shoes.seamOff > 0.03) problems.push(`the pole-to-air seam snaps the drawn body (off by ${shoes.seamOff.toFixed(2)})`);
if (shoes.midN < 3) problems.push(`the turn over the bar is not drawn (${shoes.midN} intermediate frames)`);
// the flip guard
if (turn.n < 20) problems.push(`the drawn turn has too few frames to judge (${turn.n})`);
if (turn.dir === 0) problems.push('the drawn body never turns after the invert');
if (turn.reversals > 0) problems.push(`the drawn body reverses course after the invert (${turn.reversals} frames, worst ${(turn.worstStep * 180 / Math.PI).toFixed(1)} deg)`);
const totalDeg = Math.abs((turn.total * 180) / Math.PI);
if (totalDeg < 70 || totalDeg > 110) problems.push(`the drawn turn off the I totals ${totalDeg.toFixed(0)} deg (want the quarter turn, 80-110)`);
if (!turn.crossed) problems.push('the drawn hips never reach the bar plane');
if (turn.cross.upX > -0.8) problems.push(`at the crossing the drawn head is not back toward the runway (up.x ${turn.cross.upX.toFixed(2)})`);
if (turn.cross.chestY < crossing.chestUp) problems.push(`at the crossing the chest is not up/ supine (chest.y ${turn.cross.chestY.toFixed(2)})`);
if (turn.cross.headX > turn.cross.pelvisX + crossing.headBack) problems.push(`at the crossing the head is not trailing toward the runway (head.x ${turn.cross.headX.toFixed(2)} vs hips ${turn.cross.pelvisX.toFixed(2)})`);
if (turn.cross.toeX < turn.cross.pelvisX + crossing.feetAhead) problems.push(`at the crossing the feet do not lead toward the pit (toe.x ${turn.cross.toeX.toFixed(2)} vs hips ${turn.cross.pelvisX.toFixed(2)})`);
if (Math.abs(turn.cross.pelvisX - C.BAR_X) > crossing.hipsOverBar) problems.push(`at the crossing the hips are not over the bar (${turn.cross.pelvisX.toFixed(2)} vs ${C.BAR_X})`);
if (turn.cross.pelvisY < C.BAR_H + crossing.hipsAboveBar) problems.push(`at the crossing the bar is not under the body (hips ${turn.cross.pelvisY.toFixed(2)} vs bar ${C.BAR_H})`);
if (pike.peakN < 5 || pike.peakFold > 140) problems.push(`the drawn body does not pike at the top of the flight (fold ${pike.peakFold.toFixed(0)} deg)`);
if (pike.peakHip > 0.02) problems.push(`a drawn foot is above the hips at the top (by ${pike.peakHip.toFixed(2)} m)`);
if (pike.unwindN < 5 || pike.unwindFold < 150) problems.push(`the pike is still folded at the landing hand-over (fold ${pike.unwindFold.toFixed(0)} deg)`);
if (fallPike.n < 5 || fallPike.up < 0.15) problems.push(`the fall is a rigid plank (the lower toe is only ${fallPike.up.toFixed(2)} m above the hips at air ${FALL_PIKE[0]}..${FALL_PIKE[1]}; want both legs in the reference's pike, >=0.15)`);
if (fallPike.openN < 3 || fallPike.open > 0.14) problems.push(`the fall's pike is still folded into the landing hand-over (${fallPike.open.toFixed(2)} m off the hip line at air >=${FALL_OPEN}; the land IK needs the legs in line, <=0.14)`);
if (swingStart.n < 5 || swingStart.nBehind < 5) problems.push(`the swing's first beat was not sampled (${swingStart.n}/${swingStart.nBehind} frames)`);
if (swingStart.trailKnee > 0.35) problems.push(`the trail knee bends ${(swingStart.trailKnee * 180 / Math.PI).toFixed(0)} deg at the start of the swing (want long and straight, <20)`);
if (swingStart.trailAhead > 0.02) problems.push(`the trail shoe is ${swingStart.trailAhead.toFixed(2)} m ahead of the hip line at the swing start (want it long and low behind the hips)`);
if (swingStart.gap < 0.28) problems.push(`the shoes bunch at the swing start (drive toe only ${swingStart.gap.toFixed(2)} m above the trail toe; want the drive shin hanging higher)`);
if (airArms.n < 10) problems.push(`the flight's free arms were not sampled (${airArms.n} air frames)`);
if (ribs.n < 10) problems.push(`the free-arm guard position was not sampled (${ribs.n} frames)`);
// a hand at the ribs sits ~0.25-0.35 m from its shoulder; the gate only has to
// catch a hand that has left the torso (the old pose drew 1.1 m arms there)
if (ribs.maxSpan > 0.40) problems.push(`a free hand is drawn ${ribs.maxSpan.toFixed(2)} m from its shoulder after the turn (want it beside the ribs, <=0.40)`);
if (Math.min(airArms.minN, airArms.minF) < 0.26) problems.push(`a free hand comes within ${Math.min(airArms.minN, airArms.minF).toFixed(2)} m of the head (want the hands beside the ribs, clear of the face (head radius 0.11), >=0.26)`);
console.log(`\n=== POSE PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' - ' + p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
