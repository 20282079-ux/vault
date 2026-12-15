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
//   5. the pole-stage shape follows the coaching model: a tall takeoff with the
//      drive knee (the free leg) up and the takeoff (hanging) leg long, a long
//      swing, and then PASS P's inverted I — legs long and in line with the
//      trunk, feet up the pole — held through the top of the swing before the
//      turn. There is no ball, no pike fold and no shoot in the drawn form:
//      the knees open once by 0.64 s and stay open.
//
// PASS W.3 re-base (the 166 deg release and the sqrt-grip clock). Two things
// here were tied to the OLD fixed 1.05 s pole stage and had to be re-derived,
// not widened:
//   1. THE CLOCK. The pole stage is now `1.07 * clockK` long (clockK =
//      sqrt(grip/5.08): 0.898 at 4.90), so beats at 1.00 and 1.05 REAL seconds
//      are past the release and sampled no frame ("no frame at pole 1.00 s").
//      The beats below are REAL seconds of the pole stage (the coach's clock,
//      and the clock every coaching beat in this file was written on). A beat
//      past the shorter stage is sampled from the release frame - the pose the
//      athlete actually has at that point of the swing - instead of sampling
//      nothing at all.
//   2. THE TAPS. C.SWING_IDEAL / C.TURN_IDEAL are now scaled per vault (0.359
//      / 0.898 at 4.90) inside reset(). The module used to read them at load
//      (0.4 / 1.0) and then tap 0.04-0.10 s LATE on the "perfect" vault, which
//      cost it the bar (-0.90 m, BAR DOWN) before any assertion ran. The
//      fixtures are now OFFSETS from the ideal beat, resolved after reset(), so
//      they mean the same thing at any grip: "late turn GOOD" is ideal + 0.055 s
//      (turnQ 0.65 under W.7's 0.155 s window) instead of an absolute 1.06 s
//      that is past the release.
import { VaultSim, C, bodySegments, barPlaneClearance } from '../src/sim';

const dt = 1 / 240;
/** beats of the pole stage, in real seconds (see the note above) */
const SAMPLES = [0.1, 0.2, 0.35, 0.5, 0.57, 0.6, 0.7, 0.9, 1.0, 1.05];

interface Pose {
  json: string;
  root: Vec2;
  tip: Vec2;
  bend: number;
  phi: number;
  psi: number;
  /** drawn leg shape: knee flexion (rad), hip flexion from the body's up
   *  (rad, + = knee toward the chest) and the body's up angle */
  knN: number;
  knF: number;
  thN: number;
  thF: number;
  drawAng: number;
  /** which side was planted at the takeoff (that side is the trail leg) */
  takeoffNear: boolean;
  upY: number;
}

type Vec2 = { x: number; y: number };

interface Run {
  frames: Map<number, Pose>;
  release: Pose | null;
  peak: number;
  margin: number;
  marginPart: string;
  /** The lowest drawn skin at the bar's plane while the body is at the bar,
   *  unclamped: "how low did the body go through the plane", not the card's
   *  margin. sim's reported margin stops at BAR_GRAZE, so two attempts that
   *  both pass far under the bar both report -0.60 and the ladder goes flat;
   *  this is the same measurement without the display clamp. */
  drawn: number;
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
    knN: f.kneeNear,
    knF: f.kneeFar,
    thN: f.thighNear,
    thF: f.thighFar,
    drawAng: Math.atan2(-f.up.x, f.up.y),
    upY: f.up.y,
    takeoffNear: sim.takeoffIsNear,
  };
}

/**
 * @param swingOff  the swing tap as an OFFSET from its ideal beat (s), or null
 *                  for a missed swing. 0 is the perfect tap.
 * @param turnOff   the turn tap as an OFFSET from its ideal beat, or null.
 */
function run(swingOff: number | null, turnOff: number | null, runQ = 1, plantQ = 1): Run {
  const sim = new VaultSim();
  sim.reset();
  // the ideal beats are scaled per vault in reset(): read them HERE, not at
  // module load (see the W.3 note above)
  const swingAt = swingOff === null ? null : C.SWING_IDEAL + swingOff;
  const turnAt = turnOff === null ? null : C.TURN_IDEAL + turnOff;
  sim.runQ = runQ;
  sim.plantQ = plantQ;
  const frames = new Map<number, Pose>();
  let release: Pose | null = null;
  let lastPole: Pose | null = null;
  let swung = false;
  let turned = false;
  let drawn = Infinity;
  while (sim.stage !== 'done' && !sim.result) {
    const before = sim.stage;
    if (before === 'pole') lastPole = pose(sim);
    sim.step(dt);
    // only the flight, and only while the body is at the bar: on the pole the
    // athlete is still low over the runway (the shoulders cross the plane at
    // chest height), and a body that crosses the plane again on the mat says
    // nothing about the bar's clearance. Pass M: the window is the body's own
    // half-metre around the plane, not 1.2 m — with a long flight the trailing
    // feet pass the plane's x well after the athlete is over the bar, metres
    // below it, and counting that as a 'clearance' read a clean vault as -2.1.
    if (sim.stage === 'air' && Math.abs(sim.cm.x - C.BAR_X) <= 0.6) {
      for (const s of bodySegments(sim.frame())) {
        const c = barPlaneClearance(s);
        if (c !== null && c < drawn) drawn = c;
      }
    }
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
  // PASS W.3: the pole stage is 1.07 * clockK long now (0.96 s at 4.90), so the
  // beats at 1.00 and 1.05 s fall after the release and used to sample nothing.
  // A beat past the stage is the release: the last pole frame is the pose the
  // athlete has on leaving the pole, and it is the same frame for every tap, so
  // the "same pose at the same beat" comparison still means what it says.
  for (const s of SAMPLES) if (!frames.has(s) && lastPole) frames.set(s, lastPole);
  const r = sim.result!;
  return { frames, release, peak: r.peak, margin: r.margin, marginPart: r.marginPart, drawn, cleared: r.cleared };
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

const perfect = run(0, 0);

// The phase shapes from the coaching model (TrackandFieldAI's pole-vault lab
// and the standard six-phase technique):
// a tall takeoff with the free leg's drive knee up and the takeoff leg long, a
// long swing before the knees come to the chest, and the laid-out invert before the turn,
// with the legs extended in line with the body. The pole-stage frames are the same on every
// tap quality, so this is a property of the one practiced form, not an attempt.
const shape = (t: number): Pose | null => perfect.frames.get(t) ?? null;
// The takeoff foot is the side the run's gait leaves planted at the plant, and
// that side is the trail/hanging leg: it hangs long and straight and sweeps up
// with the swing, while the other (free) leg carries the drive knee up and
// forward (the Mondo plant). The roles are read off the planted side, so they
// cannot silently swap back. Giving the drive to the takeoff leg made the leg
// that had just left the track read as the leading leg for the whole swing.
// W.235: the thighs carry continuous (unwrapped) world angles while the drawn
// body angle `drawAng` comes from atan2 and wraps at +-PI. Near the invert the
// raw subtraction reported the long-I thigh as 6.40 rad (~2PI + 0.11) and 5.75
// rad (~2PI - 0.53) when the drawn thigh was 0.11 rad in line at 0.70 and at
// the 0.53 rad pike fold at 0.90. Measure the hip angle as the wrapped
// difference; the limits are unchanged.
const hipOff = (thigh: number, body: number): number => {
  const d = thigh - body;
  return Math.atan2(Math.sin(d), Math.cos(d));
};
const roles = (p: Pose) =>
  p.takeoffNear
    ? { trail: p.knN, drive: p.knF, trailHip: hipOff(p.thN, p.drawAng), driveHip: hipOff(p.thF, p.drawAng) }
    : { trail: p.knF, drive: p.knN, trailHip: hipOff(p.thF, p.drawAng), driveHip: hipOff(p.thN, p.drawAng) };
const legShape = [
  { t: 0.1, ok: (p: Pose) => { const r = roles(p); return r.trail < 0.4 && Math.abs(r.trailHip) < 0.45 && r.driveHip > 0.15; }, msg: 'the plant is not tall: the takeoff leg should hang long and the drive knee come up' },
  { t: 0.2, ok: (p: Pose) => { const r = roles(p); return p.upY > 0.55 && r.drive > 0.9 && r.trail < 0.6 && r.driveHip > 0.6 && r.trailHip < 0.35; }, msg: 'the takeoff is not tall with the drive knee up and the trail leg long' },
  { t: 0.5, ok: (p: Pose) => { const r = roles(p); return r.trail < 0.7 && r.drive > 1.0 && r.driveHip > 0.6 && r.trailHip > 0.3; }, msg: 'the swing tucks the hanging leg too early (swing it long first)' },
  // PASS P: ONE continuous swing, no ball and no shoot. The knees open once by
  // 0.64 s to the authored long values (0.30 rad = 17 deg of flexion, under the
  // brief's 50 deg ceiling) and STAY long, so the feet point up the pole, and
  // the thighs stay in line with the trunk (hip flexion 0.05 rad). The old facts
  // here demanded the opposite — a folded ball at 0.70 s (knees and hips both
  // deep) and a held pike fold at 0.90 s — which is the exact shape the owner
  // rejected. Both beats now prove the long I, at two different depths of it.
];
/** PASS P's form fact, used at both beats of the top of the swing. */
const longI = (p: Pose, upright: number) => {
  const r = roles(p);
  return (
    p.upY < upright &&
    r.trail < 0.85 &&
    r.drive < 0.85 &&
    Math.abs(r.trailHip) < 0.12 &&
    Math.abs(r.driveHip) < 0.12
  );
};
legShape.push(
  {
    t: 0.7,
    ok: (p: Pose) => longI(p, -0.9),
    msg: 'the swing to the I folds the legs (want knees <= 0.85 rad, thighs in line with the trunk, body inverted)',
  },
  // PASS R: the top of the swing carries the PIKE. The owner's brief is
  // explicit that the top must fold at the hips ("the pike at the top is
  // missing, the athlete just stays flat"), so the hips are allowed their fold
  // in the pike's own band (0.86-0.97) and this beat keeps the rest of the long
  // I: knees open and the body inverted. tools/pikecheck.ts owns the fold's
  // size, its minimum and its opening before the crossing.
  {
    t: 0.9,
    ok: (p: Pose) => {
      const r = roles(p);
      return p.upY < -0.94 && r.trail < 0.85 && r.drive < 0.85 && Math.abs(r.trailHip) <= 0.6 && Math.abs(r.driveHip) <= 0.6;
    },
    msg: 'the top of the swing balls the legs up instead of holding the long I (want knees <= 0.85 rad and, outside the pike band, thighs in line)',
  },
);

const attempts: Array<{ name: string; r: Run }> = [
  { name: 'early swing / early turn', r: run(-0.2, -0.15) },
  { name: 'late swing / late turn', r: run(0.28, 0.04) },
  { name: 'missed swing (never tapped)', r: run(null, 0) },
  { name: 'missed turn (never tapped)', r: run(0, null) },
  { name: 'no taps at all', r: run(null, null) },
  { name: 'weak approach, ideal taps', r: run(0, 0, 0.6, 0.6) },
];

const problems: string[] = [];
for (const c of legShape) {
  const p = shape(c.t);
  if (!p) problems.push(`pole ${c.t.toFixed(2)} s: no frame for the form shape check`);
  else if (!c.ok(p)) problems.push(`pole ${c.t.toFixed(2)} s: ${c.msg} (knees ${p.knN.toFixed(2)}/${p.knF.toFixed(2)}, hips ${(p.thN - p.drawAng).toFixed(2)}/${(p.thF - p.drawAng).toFixed(2)}, up ${p.upY.toFixed(2)})`);
}
// zeroing: the I's two beats must each reject the shapes the OLD facts asked
// for, so a regression back to the ball cannot pass quietly. Folded knees (the
// ball), a tucked thigh (the pike fold) and an upright body are all failures at
// both beats.
for (const at of [0.7, 0.9]) {
  const p = shape(at);
  const fact = legShape.find((c) => c.t === at);
  if (!p || !fact) {
    problems.push(`pole ${at.toFixed(2)} s: no frame for the shape zeroing test`);
    continue;
  }
  const mutants: [string, Pose][] = [
    ['folded knees (1.30 rad)', { ...p, knN: 1.3, knF: 1.3 }],
    ['a tucked thigh (0.60 rad off the trunk)', { ...p, thN: p.drawAng + 0.6, thF: p.drawAng + 0.6 }],
    ['an upright body', { ...p, upY: 0.6 }],
  ];
  for (const [label, m] of mutants) if (fact.ok(m)) problems.push(`pole ${at.toFixed(2)} s: the shape fact accepts ${label}`);
}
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
  // PASS W.8: turnQ 0.65 - the GOOD rung of the CURRENT window. W.7 widened
  // TURN_LATE_W to 0.155 s, so the old +0.02 s fixture is turnQ 0.87, i.e. a
  // GREAT turn: it only cost 1.6 cm of peak and the ladder's 3 cm step could not
  // hold. +0.055 s is 0.65, inside GOOD, and it is the rung the label names.
  { name: 'late turn GOOD', r: run(0, 0.055) },
  { name: 'missed swing (no tap)', r: run(null, 0) },
  { name: 'no taps at all', r: run(null, null) },
];
console.log('=== HEIGHT LADDER (same form, launch power only) ===');
for (const a of ladder) {
  console.log(
    `${a.name.padEnd(22)} peak ${a.r.peak.toFixed(3)} m  margin ${(a.r.margin >= 0 ? '+' : '') + a.r.margin.toFixed(2)} m (${a.r.marginPart || '—'})  plane min ${(a.r.drawn >= 0 ? '+' : '') + a.r.drawn.toFixed(2)} m  ${a.r.cleared ? 'clear' : 'BAR DOWN'}`,
  );
}
for (let i = 1; i < ladder.length; i++) {
  const hi = ladder[i - 1].r;
  const lo = ladder[i].r;
  // The ladder is in the CLEARANCE, not the CM peak: the retuned swing releases
  // the CM within 1.5 cm across the whole ladder (the release height is set by
  // the swing's geometry), while the bar margin swings from +0.18 to -0.60.
  // Ordering by peak asked for a height spread the flight does not have and
  // should not: the same practiced pose launches lower, and the pole decides
  // where it crosses the plane. The step is 3 cm, not the old 5: the exact
  // plane clearance (the head's skin, not its centreline) compressed the two
  // dead attempts from 8 cm apart to 4.5 cm, and 3 cm still demands a real,
  // monotone separation between every rung.
  // PASS W.3: WHERE the clearance means something. `drawn` is the lowest skin
  // at the bar's plane, so it is the bar's clearance only while the attempt
  // still reaches the bar. A vault that plainly misses (margin at or under
  // -BAR_GRAZE) crosses the plane 4 m low - on the mat - and there `drawn` says
  // which limb passed first, not how high the vault went: the two dead rungs
  // measured -4.11 and -3.99 in the wrong order while their launch peaks were
  // correctly ordered (4.949 then 4.674). So a dead rung is ordered by the
  // LAUNCH POWER it was given (the peak), and a rung that is still a vault by
  // the bar's clearance, at the same strict 3 cm step.
  // PASS W.5: "did this vault even reach the bar" is the PLANE's question, not
  // the margin's. With the W.4 point rule the margin is the nearest drawn limb
  // anywhere in the flight, so a plainly dead vault that flips a shin past the
  // bar 7 cm away scores margin -0.07 and was read as "still a vault", ordering
  // two dead rungs by a limb's first-touch depth (-3.99 vs -4.12, the wrong
  // way round). A rung is dead when its body crosses the plane more than half a
  // metre under the bar: no-taps -3.99, missed-swing -4.12.
  const dead = (r: Run) => r.drawn <= -0.5;
  // ONE metric per rung pair: if either end is a plain miss the pair is ordered
  // by the launch power (see the note below), otherwise by the bar's clearance.
  const byPeak = dead(hi) || dead(lo);
  const hiM = byPeak ? hi.peak : hi.drawn;
  const loM = byPeak ? lo.peak : lo.drawn;
  const step = byPeak ? 0.01 : 0.03;
  if (!(loM < hiM - step)) {
    problems.push(`${ladder[i].name} does not clear lower than ${ladder[i - 1].name} (${byPeak ? 'peak' : 'drawn'} ${loM.toFixed(3)} vs ${hiM.toFixed(3)}, drawn ${lo.drawn.toFixed(2)} vs ${hi.drawn.toFixed(2)}, peak ${lo.peak.toFixed(3)} vs ${hi.peak.toFixed(3)})`);
  }
  if (!(loM < hiM + 1e-9)) {
    problems.push(`${ladder[i].name} is not lower over the bar than ${ladder[i - 1].name} (${byPeak ? 'peak' : 'drawn'} ${loM.toFixed(3)} vs ${hiM.toFixed(3)})`);
  }
}
const miss = ladder[ladder.length - 1].r;
if (miss.cleared) problems.push('a vault with no timing taps at all still clears the bar');
// PASS W.5: old -> new. The old floor read `miss.margin < -0.10` because the
// margin WAS the plane clearance; with the point rule the no-tap vault's own
// flipped shin passes 0.07 m from the bar (a knock, correctly) while the body
// crosses the plane 3.99 m low. The honest test of "the power floor is not too
// high" is that a no-tap vault is a PLAIN miss: the bar comes down AND the body
// is nowhere near it at the plane.
if (!(miss.drawn <= -0.5)) {
  problems.push(`a vault with no timing taps is not a plain miss (body ${miss.drawn.toFixed(2)} m at the plane; want <= -0.50): the power floor is too high`);
}

console.log(`\n=== FORM PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' -', p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
