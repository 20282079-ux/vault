// Verifies that no joint teleports between frames, especially at phase seams.
import { VaultSim } from '../src/sim';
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
const shoes = { poleAng: 0, poleToeY: 99, poleUpY: 0, poleN: 0, airAng: 0, airToeX: 99, airN: 0 };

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
    // the shin; the toe must be ahead of the ankle (+x, toward the pit)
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
    const inPoleLayout = f.stage === 'pole' && sim.stageTime >= 0.9;
    const inAirCrossing = f.stage === 'air' && f.phaseTime >= 0.15 && f.phaseTime <= 0.4;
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

console.log('\n=== SHOES LEAD TOWARD THE MATS ===');
console.log(
  `pole top (t>=0.9): ${shoes.poleN} frames, up.y ${shoes.poleUpY.toFixed(2)}, worst foot-vs-shin ${shoes.poleAng.toFixed(0)} deg, min toe.y ${shoes.poleToeY.toFixed(2)}; ` +
    `bar crossing (air 0.15..0.4): ${shoes.airN} frames, worst ${shoes.airAng.toFixed(0)} deg, min toe.x ${shoes.airToeX.toFixed(2)}`,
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
console.log(`\n=== POSE PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' - ' + p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
