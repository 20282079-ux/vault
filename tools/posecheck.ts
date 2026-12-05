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
console.log(`\n=== POSE PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' - ' + p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
