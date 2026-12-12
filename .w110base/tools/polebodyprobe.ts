// Is the drawn body on the wrong side of the pole?
// Read in world x at each joint's own height: the pole at that height is the
// reference. dX = joint.x - poleX(joint.y).
//   dX < 0 -> the joint is BEHIND the pole (runway side)  <- correct while the
//             pole is bending and the athlete is swinging
//   dX > 0 -> the joint is IN FRONT of / past the pole
// A real vault: while the pole loads and the athlete swings, the torso hangs
// behind the pole (only the arms reach across to the hands). The hips cross in
// front of the pole only near the top, as the hips rise to hand height, and the
// whole body is in front only once he is over the bar at the release.
import { VaultSim, C, type Vec } from '../src/sim';
import { buildRig } from '../src/rig';
import { polePath } from '../src/pole';

const D = 180 / Math.PI;
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;

function segCross(a: Vec, b: Vec, c: Vec, d: Vec): boolean {
  const cr = (o: Vec, u: Vec, v: Vec) => (u.x - o.x) * (v.y - o.y) - (u.y - o.y) * (v.x - o.x);
  const d1 = cr(c, d, a);
  const d2 = cr(c, d, b);
  const d3 = cr(a, b, c);
  const d4 = cr(a, b, d);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

function poleXatY(pts: Vec[], y: number): number | null {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const lo = Math.min(a.y, b.y);
    const hi = Math.max(a.y, b.y);
    if (y < lo || y > hi) continue;
    const k = hi - lo < 1e-9 ? 0 : (y - a.y) / (b.y - a.y);
    return a.x + (b.x - a.x) * k;
  }
  return null;
}

let swingDone = false;
let turnDone = false;
let lastPrint = -1;
let guard = 0;
const rows: string[] = [];
const torsoEarly: string[] = [];
let fullyPast: string[] = [];
let firstHipCross = -1;
const throughPole: string[] = [];

while (sim.stage !== 'done' && guard++ < 6000) {
  sim.step(1 / 60);
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) { swingDone = true; sim.swing(); }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) { turnDone = true; sim.turn(); }
  }
  if (sim.stage !== 'pole') continue;
  const f = sim.frame();
  const pts = polePath(f.tip, f.poleHand, f.bend, 60).pts;
  const rig = buildRig(f);
  const j = rig.j;
  const named: [string, Vec][] = [
    ['hip', j.pelvis], ['chest', j.chest], ['head', j.head],
    ['knee', j.kneeN], ['ankle', j.ankleN], ['toe', j.toeN],
    ['shldr', j.shoulderN], ['elbow', j.elbowN], ['hand', j.handN],
  ];
  const dx = new Map<string, number>();
  for (const [n, p] of named) {
    const px = poleXatY(pts, p.y);
    if (px === null) continue;
    dx.set(n, p.x - px);
  }
  // does any drawn body bone pass through the drawn pole?
  const bones: [string, Vec, Vec][] = [
    ['hip-chest', j.pelvis, j.chest], ['chest-neck', j.chest, j.neck], ['neck-head', j.neck, j.head],
    ['hip-knee', j.hipN, j.kneeN], ['knee-ankle', j.kneeN, j.ankleN], ['ankle-toe', j.ankleN, j.toeN],
    ['hip-kneeF', j.hipF, j.kneeF], ['knee-ankleF', j.kneeF, j.ankleF], ['ankle-toeF', j.ankleF, j.toeF],
    ['shldr-elbow', j.shoulderN, j.elbowN], ['elbow-hand', j.elbowN, j.handN],
  ];
  for (const [n, a, b] of bones) {
    for (let i = 1; i < pts.length; i++) {
      if (segCross(a, b, pts[i - 1], pts[i])) {
        throughPole.push(`${n} crosses the pole at t=${sim.stageTime.toFixed(3)}`);
        break;
      }
    }
  }
  const t = sim.stageTime;
  const ang = Math.atan2(f.up.x, f.up.y) * D;
  const body = named.map(([n]) => n).filter((n) => dx.has(n) && n !== 'hand' && n !== 'elbow');
  const inFront = body.filter((n) => dx.get(n)! > 0.02).length;
  if (inFront === body.length) fullyPast.push(t.toFixed(3));
  if (firstHipCross < 0 && (dx.get('hip') ?? -1) > 0) firstHipCross = t;
  if (ang > -90 && (dx.get('hip') ?? -1) > 0.02) {
    torsoEarly.push(`hip in front of the pole at t=${t.toFixed(3)} pitch ${ang.toFixed(0)} dX ${dx.get('hip')!.toFixed(2)}`);
  }
  if (ang > -60 && (dx.get('chest') ?? -1) > 0.02) {
    torsoEarly.push(`chest in front of the pole at t=${t.toFixed(3)} pitch ${ang.toFixed(0)} dX ${dx.get('chest')!.toFixed(2)}`);
  }
  if (t - lastPrint >= 0.0499) {
    lastPrint = t;
    const g = (n: string) => (dx.has(n) ? dx.get(n)!.toFixed(2).padStart(6) : '   -- ');
    rows.push(`t ${t.toFixed(3)} pitch ${ang.toFixed(1).padStart(7)} bend ${f.bend.toFixed(2)} | behind(-)/in front(+) of the pole: hip ${g('hip')} chest ${g('chest')} head ${g('head')} knee ${g('knee')} toe ${g('toe')} | in front ${inFront}/${body.length} rootY ${f.root.y.toFixed(2)}`);
  }
}
console.log('=== drawn body vs the pole (world x at the joint\'s own height) ===');
for (const r of rows) console.log(r);
console.log(`\nfirst hip in front of the pole: ${firstHipCross < 0 ? 'never' : firstHipCross.toFixed(3)}`);
console.log(`whole body in front of the pole on ${fullyPast.length} frames${fullyPast.length ? ` (first ${fullyPast[0]}, last ${fullyPast[fullyPast.length - 1]})` : ''}`);
console.log(torsoEarly.length ? `\nSUSPECT (${torsoEarly.length}):\n${torsoEarly.slice(0, 14).join('\n')}` : '\ntorso stays behind the pole through the bend and the swing');
// guard: the torso may not be in front of the pole before the invert is level,
// and the whole body may not be in front until just before the release
const fails = [...torsoEarly];
if (fullyPast.length && Number(fullyPast[0]) < 0.95) {
  fails.push(`whole body in front of the pole from t=${fullyPast[0]} (before the release)`);
}
console.log(throughPole.length ? `\nbones through the pole (${throughPole.length}):\n${throughPole.slice(0, 20).join('\n')}` : '\nno drawn bone crosses the drawn pole');
console.log(fails.length || throughPole.length ? `\nFAIL (${fails.length + throughPole.length})` : '\nPASS');
