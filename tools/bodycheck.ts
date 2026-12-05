// Body/pole audit: where the athlete is drawn relative to the planted pole.
//
// Real vaulter (Ed Jacoby's "true line"): from the early press through the
// rockback the chest, neck and head stay on the RUNWAY side of the pole - the
// pole is in front of the torso, held in both hands - while the hips may lead
// slightly as the body swings up. The whole body only passes the pole when
// it has to: at the turn, over the bar. The old bug put the shoulders, hips and
// chest a metre past the pole and drew the athlete holding it behind his back.
//
// This check reads the drawn frame (what the player sees), not the physics, and
// takes the pole's x at each joint's own height, so a leaning pole is judged
// against the part of it beside that joint. It fails closed: an attempt that
// never reaches the press or the invert is a problem, not a vacuous pass.
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';
import { polePath, poleTop } from '../src/pole';

// The press has settled by the time both hands are on the pole and the feet
// have left the runway; before that this is the takeoff blend, not a grip pose.
const PRE_START = 0.32;
const PRE_END = C.TURN_OPEN;
const INV_START = PRE_END + 0.02;
const INV_END = C.TURN_IDEAL + 0.02;
// 240 Hz frames: ~130 in the press/rockback window and ~34 in the invert.
const MIN_PRE = 60;
const MIN_INV = 15;

type Attempt = { name: string; swingAt: number; runQ: number; plantQ: number };

const attempts: Attempt[] = [
  { name: 'ideal', swingAt: 0.4, runQ: 1, plantQ: 1 },
  { name: 'early swing', swingAt: 0.25, runQ: 1, plantQ: 1 },
  { name: 'late swing', swingAt: 0.58, runQ: 1, plantQ: 1 },
  { name: 'weak plant', swingAt: 0.4, runQ: 0.8, plantQ: 0.6 },
  { name: 'poor plant', swingAt: 0.4, runQ: 0.7, plantQ: 0.45 },
  { name: 'no swing', swingAt: 99, runQ: 1, plantQ: 1 },
];

/** The drawn pole's x where it passes a given height, or null if it doesn't. */
function poleXAt(f: Frame, y: number): number | null {
  const pts = [...polePath(f.tip, f.poleHand, f.bend, 48).pts, ...poleTop(f.tip, f.poleHand, f.bend, C.POLE_ABOVE, 8)];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if ((a.y - y) * (b.y - y) > 0 || Math.abs(b.y - a.y) < 1e-9) continue;
    return a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
  }
  return null;
}

type Gap = { t: number; chest: number; neck: number; head: number; pelvis: number };
type Key = keyof Omit<Gap, 't'>;

function run(a: Attempt): { gaps: Gap[]; frames: number } {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = a.runQ;
  sim.plantQ = a.plantQ;
  let swung = false;
  let turned = false;
  const dt = 1 / 240;
  const gaps: Gap[] = [];
  let steps = 0;
  let frames = 0;
  while (sim.stage !== 'done' && steps++ < 12 * 240) {
    sim.step(dt);
    if (sim.stage !== 'pole') continue;
    frames++;
    if (!swung && sim.stageTime >= a.swingAt) {
      swung = true;
      sim.swing();
    }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) {
      turned = true;
      sim.turn();
    }
    const t = sim.stageTime;
    if (t < PRE_START || t > INV_END) continue;
    const f = sim.frame();
    const j = buildRig(f).j;
    const gap = (p: { x: number; y: number } | undefined): number => {
      if (!p) return NaN;
      const x = poleXAt(f, p.y);
      return x === null ? NaN : p.x - x;
    };
    gaps.push({
      t,
      chest: gap(j.chest),
      neck: gap(j.neck),
      head: gap(j.head),
      pelvis: gap(j.pelvis),
    });
  }
  // A stage that never produced enough pole frames makes the windows empty;
  // the caller reports that instead of printing a clean result from nothing.
  return { gaps, frames };
}

const problems: string[] = [];
console.log('=== BODY vs POLE (positive = the joint is on the pit side of the pole) ===');
for (const a of attempts) {
  const { gaps, frames } = run(a);
  const pre = gaps.filter((g) => g.t <= PRE_END);
  const inv = gaps.filter((g) => g.t >= INV_START);
  const max = (xs: number[]) => {
    const f = xs.filter(Number.isFinite);
    return f.length ? Math.max(...f) : NaN;
  };
  const atMax = (at: Gap[], key: Key) => {
    const f = at.filter((g) => Number.isFinite(g[key]));
    return f.length ? f.reduce((m, g) => (g[key] > m[key] ? g : m)) : null;
  };
  const fmt = (x: number) => (Number.isFinite(x) ? (x >= 0 ? '+' : '') + x.toFixed(2) : 'n/a');
  const show = (g: Gap | null, key: Key) => (g ? `${fmt(g[key])}@${g.t.toFixed(2)}` : 'n/a');
  const preChest = atMax(pre, 'chest');
  const invChest = atMax(inv, 'chest');
  console.log(
    `${a.name.padEnd(12)} press/rockback chest ${show(preChest, 'chest')} neck ${fmt(max(pre.map((g) => g.neck)))} head ${fmt(max(pre.map((g) => g.head)))} pelvis ${fmt(max(pre.map((g) => g.pelvis)))}` +
      `  invert chest ${show(invChest, 'chest')} neck ${fmt(max(inv.map((g) => g.neck)))} head ${fmt(max(inv.map((g) => g.head)))} pelvis ${fmt(max(inv.map((g) => g.pelvis)))}` +
      `  (${pre.length}/${inv.length} of ${frames} frames)`,
  );

  if (pre.length < MIN_PRE) problems.push(`${a.name}: only ${pre.length} press/rockback frames (need ${MIN_PRE}); the attempt never reached the pole span`);
  if (inv.length < MIN_INV) problems.push(`${a.name}: only ${inv.length} invert frames (need ${MIN_INV}); the attempt never reached the invert`);
  const bad = (at: Gap[], key: Key, limit: number) => {
    const g = at.find((x) => Number.isFinite(x[key]) && x[key] > limit);
    return g ?? null;
  };

  // Through the press and rockback the torso is in front of the pole. A 2 cm
  // tolerance on the chest lets the shirt brush the pole as the body comes in
  // against it; the neck and head must stay clearly behind. The hips lead the
  // swing, but not by more than 0.45 m (the old bug was +0.86 and climbing).
  const chestBad = bad(pre, 'chest', 0.02);
  if (chestBad) problems.push(`${a.name}: chest is ${chestBad.chest.toFixed(2)} m past the pole at t=${chestBad.t.toFixed(2)} during the rockback`);
  const neckBad = bad(pre, 'neck', -0.02);
  if (neckBad) problems.push(`${a.name}: neck is at/past the pole (${neckBad.neck.toFixed(2)} m) at t=${neckBad.t.toFixed(2)}`);
  const headBad = bad(pre, 'head', -0.12);
  if (headBad) problems.push(`${a.name}: head is at/past the pole (${headBad.head.toFixed(2)} m) at t=${headBad.t.toFixed(2)}`);
  const pelvisBad = bad(pre, 'pelvis', 0.45);
  if (pelvisBad) problems.push(`${a.name}: pelvis leads the pole by ${pelvisBad.pelvis.toFixed(2)} m at t=${pelvisBad.t.toFixed(2)} (want <= 0.45)`);

  // Once the swing is up, the pole is along the chest and the body is coming
  // back over it. The hips must not stay ahead of the pole into the release.
  const invChestBad = bad(inv, 'chest', 0.02);
  if (invChestBad) problems.push(`${a.name}: chest is ${invChestBad.chest.toFixed(2)} m past the pole at t=${invChestBad.t.toFixed(2)} in the invert`);
  const invNeckBad = bad(inv, 'neck', -0.02);
  if (invNeckBad) problems.push(`${a.name}: neck is at/past the pole (${invNeckBad.neck.toFixed(2)} m) at t=${invNeckBad.t.toFixed(2)} in the invert`);
  const invHeadBad = bad(inv, 'head', -0.12);
  if (invHeadBad) problems.push(`${a.name}: head is at/past the pole (${invHeadBad.head.toFixed(2)} m) at t=${invHeadBad.t.toFixed(2)} in the invert`);
  const invPelvisBad = bad(inv, 'pelvis', 0.4);
  if (invPelvisBad) problems.push(`${a.name}: pelvis is ${invPelvisBad.pelvis.toFixed(2)} m past the pole at t=${invPelvisBad.t.toFixed(2)} in the invert (want <= 0.40)`);
}

console.log(`\n=== BODY/POLE PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' -', p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
