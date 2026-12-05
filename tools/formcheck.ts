// Form contract for the actual game (not the inspector):
//
//   "the athlete holds all of the positions of the perfect vault, just goes
//    less high when the timing is worse"
//
// The timing taps are recorders: swing()/turn() store the quality and the
// athlete swings and turns on the ideal beats in stepPole. So every attempt
// draws the SAME pole-stage motion, frame for frame, and only the release
// launch power (built from the four taps) changes the height.
//
// Checks:
//   1. pole-stage frames are identical to the perfect vault at the same stage
//      times for early, late, missed and combined tap grids (exact equality:
//      the tap must not touch the pose at all)
//   2. the release frame (the pose the vault leaves the pole in) is identical
//   3. the peak and the bar margin fall monotonically as the timing worsens
//   4. a fully missed set of taps still holds every position and ends clearly
//      lower than the perfect vault
import { VaultSim, C } from '../src/sim';

const dt = 1 / 240;
const SAMPLES = [0.5, 0.57, 0.6, 0.7, 0.9, 1.0, 1.05];

interface Pose {
  json: string;
  root: Vec2;
  tip: Vec2;
  bend: number;
  phi: number;
  psi: number;
}

type Vec2 = { x: number; y: number };

interface Run {
  frames: Map<number, Pose>;
  release: Pose | null;
  peak: number;
  margin: number;
  cleared: boolean;
}

function pose(sim: VaultSim): Pose {
  const f = sim.frame();
  return {
    json: JSON.stringify(f),
    root: { x: f.root.x, y: f.root.y },
    tip: { x: f.tip.x, y: f.tip.y },
    bend: f.bend,
    phi: sim.phi,
    psi: sim.psi,
  };
}

function run(swingAt: number | null, turnAt: number | null, runQ = 1, plantQ = 1): Run {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = runQ;
  sim.plantQ = plantQ;
  const frames = new Map<number, Pose>();
  let release: Pose | null = null;
  let lastPole: Pose | null = null;
  let swung = false;
  let turned = false;
  while (sim.stage !== 'done' && !sim.result) {
    const before = sim.stage;
    if (before === 'pole') lastPole = pose(sim);
    sim.step(dt);
    if (before === 'pole' && sim.stage !== 'pole' && lastPole) release = lastPole;
    if (sim.stage === 'pole') {
      if (!swung && swingAt !== null && sim.stageTime >= swingAt) {
        swung = true;
        sim.swing();
      }
      if (!turned && turnAt !== null && sim.stageTime >= turnAt) {
        turned = true;
        sim.turn();
      }
      for (const s of SAMPLES) if (!frames.has(s) && sim.stageTime >= s) frames.set(s, pose(sim));
    }
  }
  const r = sim.result!;
  return { frames, release, peak: r.peak, margin: r.margin, cleared: r.cleared };
}

function diff(a: Pose, b: Pose): string | null {
  if (a.json === b.json) return null;
  const eq = (x: number, y: number): boolean => Math.abs(x - y) < 1e-9;
  if (!eq(a.root.x, b.root.x) || !eq(a.root.y, b.root.y)) return `root ${JSON.stringify(a.root)} vs ${JSON.stringify(b.root)}`;
  if (!eq(a.tip.x, b.tip.x) || !eq(a.tip.y, b.tip.y)) return `tip ${JSON.stringify(a.tip)} vs ${JSON.stringify(b.tip)}`;
  if (!eq(a.bend, b.bend)) return `bend ${a.bend} vs ${b.bend}`;
  if (!eq(a.phi, b.phi)) return `phi ${a.phi} vs ${b.phi}`;
  if (!eq(a.psi, b.psi)) return `psi ${a.psi} vs ${b.psi}`;
  // some other drawn parameter differs: find the first one
  const walk = (x: unknown, y: unknown, path: string): string | null => {
    if (typeof x === 'number' && typeof y === 'number') return eq(x, y) ? null : `${path}: ${x} vs ${y}`;
    if (typeof x === 'string' || typeof x === 'boolean' || x == null || y == null) return x === y ? null : `${path}: ${String(x)} vs ${String(y)}`;
    if (Array.isArray(x) && Array.isArray(y)) {
      if (x.length !== y.length) return `${path}: length ${x.length} vs ${y.length}`;
      for (let i = 0; i < x.length; i++) {
        const d = walk(x[i], y[i], `${path}[${i}]`);
        if (d) return d;
      }
      return null;
    }
    if (typeof x === 'object' && typeof y === 'object') {
      for (const k of Object.keys(x as object)) {
        const d = walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
        if (d) return d;
      }
      return null;
    }
    return null;
  };
  return walk(JSON.parse(a.json), JSON.parse(b.json), 'frame');
}

const perfect = run(C.SWING_IDEAL, C.TURN_IDEAL);

const attempts: Array<{ name: string; r: Run }> = [
  { name: 'early swing / early turn', r: run(0.2, 0.85) },
  { name: 'late swing / late turn', r: run(0.68, 1.05) },
  { name: 'missed swing (never tapped)', r: run(null, 1.0) },
  { name: 'missed turn (never tapped)', r: run(0.4, null) },
  { name: 'no taps at all', r: run(null, null) },
  { name: 'weak approach, ideal taps', r: run(0.4, 1.0, 0.6, 0.6) },
];

const problems: string[] = [];
for (const a of attempts) {
  for (const s of SAMPLES) {
    const base = perfect.frames.get(s);
    const got = a.r.frames.get(s);
    if (!base || !got) {
      problems.push(`${a.name}: no frame at pole ${s.toFixed(2)} s`);
      continue;
    }
    const d = diff(base, got);
    if (d) problems.push(`${a.name}: pose changed at pole ${s.toFixed(2)} s — ${d}`);
  }
  if (!a.r.release || !perfect.release) problems.push(`${a.name}: no release frame`);
  else {
    const d = diff(perfect.release, a.r.release);
    if (d) problems.push(`${a.name}: release pose changed — ${d}`);
  }
}

// height ladder: every upward step in timing quality must be the higher vault
const ladder: Array<{ name: string; r: Run }> = [
  { name: 'perfect', r: perfect },
  { name: 'late turn GOOD', r: run(0.4, 1.06) },
  { name: 'missed swing (no tap)', r: run(null, 1.0) },
  { name: 'no taps at all', r: run(null, null) },
];
console.log('=== HEIGHT LADDER (same form, launch power only) ===');
for (const a of ladder) {
  console.log(
    `${a.name.padEnd(22)} peak ${a.r.peak.toFixed(3)} m  margin ${(a.r.margin >= 0 ? '+' : '') + a.r.margin.toFixed(2)} m  ${a.r.cleared ? 'clear' : 'BAR DOWN'}`,
  );
}
for (let i = 1; i < ladder.length; i++) {
  const hi = ladder[i - 1].r;
  const lo = ladder[i].r;
  if (!(lo.peak < hi.peak - 0.02)) {
    problems.push(`${ladder[i].name} is not clearly lower than ${ladder[i - 1].name} (${lo.peak.toFixed(3)} vs ${hi.peak.toFixed(3)})`);
  }
  if (!(lo.margin < hi.margin + 1e-9)) {
    problems.push(`${ladder[i].name} is not lower over the bar than ${ladder[i - 1].name} (${lo.margin.toFixed(3)} vs ${hi.margin.toFixed(3)})`);
  }
}
const miss = ladder[ladder.length - 1].r;
if (miss.cleared) problems.push('a vault with no timing taps at all still clears the bar');
if (!(miss.margin < -0.10)) {
  problems.push(`a vault with no timing taps only grazes the bar (${miss.margin.toFixed(2)} m): the power floor is too high`);
}

console.log(`\n=== FORM PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' -', p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
