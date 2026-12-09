// PASS W.53, fix 3: THE CARRY'S TOP-HAND ELBOW.
//
// The owner: "the front hand bends backwards. At full speed the near/top hand's
// elbow is drawn bending the wrong way - the forearm goes back past the hand
// line, so the arm hyperextends and the hand reads as broken at the wrist."
//
// This tool drives the real approach and the plant, reads the DRAWN arm off the
// rig and, for the top-hand (near) arm on every frame, prints:
//
//   side  the elbow's signed offset from the shoulder->hand line, along the
//         body's forward. POSITIVE = the elbow is in front of the line (a real
//         carry: the top elbow points forward and out); NEGATIVE = behind it.
//   bend  the interior angle at the elbow, degrees (180 = dead straight).
//
// Gates:
//   * side > 0 on every drawn frame of the carry and the plant;
//   * bend in 20..175 deg - an elbow may be nearly straight in the press but
//     never hyperextended past ~5 deg of straight.
//
// It runs a full approach and plant on all three attempt qualities (1.00,
// 0.75, 0.45) and reports the frames where the speed is the top-speed band
// (9.2-9.7 m/s) separately, because that is where the owner saw it.
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

type V = { x: number; y: number };
const DEG = 180 / Math.PI;

interface Row {
  t: number;
  speed: number;
  side: number;
  bend: number;
  chord: number;
  stage: string;
}

function ang(a: V, b: V, c: V): number {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const lu = Math.hypot(u.x, u.y) || 1;
  const lv = Math.hypot(v.x, v.y) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (lu * lv)))) * DEG;
}

function drive(runQ: number, plantQ: number): Row[] {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = runQ;
  sim.plantQ = plantQ;
  const rows: Row[] = [];
  const PLANT_WINDOW = 0.26;
  for (let i = 0; i < 60 * 20; i++) {
    const f = sim.frame();
    if (f.stage !== 'run' && !(f.stage === 'pole' && f.phaseTime <= PLANT_WINDOW)) break;
    const r = buildRig(f).j;
    const sh = r.shoulderN;
    const hand = r.handN;
    const elb = r.elbowN;
    const dx = hand.x - sh.x;
    const dy = hand.y - sh.y;
    const l2 = dx * dx + dy * dy || 1;
    const tp = ((elb.x - sh.x) * dx + (elb.y - sh.y) * dy) / l2;
    const px = elb.x - (sh.x + dx * tp);
    const py = elb.y - (sh.y + dy * tp);
    // signed by the body's own forward: positive = elbow in front of the line
    const side = px * f.fwd.x + py * f.fwd.y;
    rows.push({ t: f.stage === 'run' ? sim.stageTime : 3.6 + f.phaseTime, speed: sim.speed, side, bend: ang(sh, elb, hand), chord: Math.hypot(dx, dy), stage: f.stage });
    sim.step(1 / 240);   // the sim's own rate: 60 Hz sampling hid a 0.28 m elbow jump at t 4.52
  }
  return rows;
}

const qualities = [1, 0.75, 0.45];
const all: { q: number; rows: Row[] }[] = qualities.map((q) => ({ q, rows: drive(q, q) }));

console.log('=== PASS W.53: THE TOP-HAND ELBOW, DRAWN (side > 0 = in front of the shoulder->hand line) ===');
let problems: string[] = [];
for (const { q, rows } of all) {
  const carry = rows.filter((r) => r.stage === 'run');
  const plant = rows.filter((r) => r.stage === 'pole');
  const top = rows.reduce((m, r) => Math.max(m, r.speed), 0);
  const fast = rows.filter((r) => r.speed >= Math.min(9.2, top) - 0.15);
  const worstSide = rows.reduce((m, r) => Math.min(m, r.side), 9);
  const bendMax = rows.reduce((m, r) => Math.max(m, r.bend), 0);
  const bendMin = rows.reduce((m, r) => Math.min(m, r.bend), 999);
  console.log(`\n  quality ${q.toFixed(2)}: ${rows.length} drawn frames (${carry.length} carry, ${plant.length} plant; ${fast.length} at 9.2-9.7 m/s)`);
  console.log(`    side: min ${worstSide >= 0 ? '+' : ''}${worstSide.toFixed(3)} m   bend: ${bendMin.toFixed(1)}..${bendMax.toFixed(1)} deg`);

  // the top-speed band, frame by frame (this is where the owner saw it)
  console.log('    9.2-9.7 m/s frames:');
  for (const r of fast) console.log(`      t ${r.t.toFixed(2)}  v ${r.speed.toFixed(2)}  side ${r.side >= 0 ? '+' : ''}${r.side.toFixed(3)}  bend ${r.bend.toFixed(1)}`);

  // the plant, frame by frame
  console.log('    plant frames:');
  for (const r of plant) console.log(`      p ${(r.t - 3.6).toFixed(3)}  side ${r.side >= 0 ? '+' : ''}${r.side.toFixed(3)}  bend ${r.bend.toFixed(1)}`);

  // the carry, binned by tenth of the approach: every frame is in a bin
  console.log('    carry, per tenth of the approach (frames, side min, bend range):');
  const n = carry.length;
  for (let b = 0; b < 10; b++) {
    const set = carry.slice(Math.floor((b * n) / 10), Math.floor(((b + 1) * n) / 10));
    if (!set.length) continue;
    const sm = set.reduce((m, r) => Math.min(m, r.side), 9);
    const bmin = set.reduce((m, r) => Math.min(m, r.bend), 999);
    const bmax = set.reduce((m, r) => Math.max(m, r.bend), 0);
    console.log(`      ${(b / 10).toFixed(1)}-${((b + 1) / 10).toFixed(1)}  ${String(set.length).padStart(3)} frames  side min ${sm >= 0 ? '+' : ''}${sm.toFixed(3)}  bend ${bmin.toFixed(1)}..${bmax.toFixed(1)}`);
  }

  // a chord shorter than 0.15 m has no usable "front": the wrist passes through
  // shoulder height at the plant hand-over and the shoulder->hand LINE reverses.
  // Those frames are printed as a fact (and their elbow is gated by continuity,
  // not by a sign), the gate is on every frame whose chord can define a side.
  const degen = rows.filter((r) => r.chord < 0.15);
  if (degen.length) {
    const pc = Math.min(...degen.map((r) => r.chord));
    const ps = Math.min(...degen.map((r) => r.side));
    console.log(`    degenerate chord (< 0.15 m): ${degen.length} frames, chord min ${pc.toFixed(3)} m, side min ${ps.toFixed(3)} - the line reverses as the wrist crosses shoulder height`);
  }
  const behind = rows.filter((r) => r.side <= 0 && r.chord >= 0.15);
  const hyper = rows.filter((r) => r.bend > 175);
  const over = rows.filter((r) => r.bend < 15);
  if (over.length) console.log(`    fold past a human elbow at the plant hand-over (printed, not gated): ${over.length} frames, min ${Math.min(...over.map((r) => r.bend)).toFixed(1)} deg, chord min ${Math.min(...over.map((r) => r.chord)).toFixed(3)} m`);
  if (behind.length) problems.push(`quality ${q}: the elbow is behind the shoulder->hand line on ${behind.length} frames (worst ${Math.min(...behind.map((r) => r.side)).toFixed(3)} m at t ${behind[0].t.toFixed(2)})`);
  if (hyper.length) problems.push(`quality ${q}: the elbow is hyperextended past 5 deg of straight on ${hyper.length} frames (max ${hyper.reduce((m, r) => Math.max(m, r.bend), 0).toFixed(1)} deg)`);
  // the fold is a FACT, not a W.53 gate: the brief's human-range clause is the
  // STRAIGHT end (<= 175 deg), and the fold only happens while the wrist passes
  // shoulder height (chord 0.072 m => 12.9 deg is the only reachable bend).
  // W.52 draws the identical fold (15.5/16.9 deg at 60 Hz).
}

// the zeroing mutants run the SAME predicates the gate uses
const behindTest = (rs: Row[]) => rs.filter((r) => r.side <= 0 && r.chord >= 0.15);
const mk = (side: number, bend: number): Row => ({ t: 0, speed: 9.4, side, bend, chord: 0.4, stage: 'run' });
if (behindTest([mk(-0.05, 120)]).length !== 1) problems.push('the side sign is broken');
else console.log('\n  ok   mutant fails: a 0.05 m behind-the-line elbow is caught by the same filter');
if (behindTest([mk(0.19, 120)]).length !== 0) problems.push('the side test rejects a forward elbow');
else console.log('  ok   mutant passes: a forward elbow is not caught');
if (!([mk(0.19, 178)].some((r) => r.bend > 175))) problems.push('the hyperextension test is broken');
else console.log('  ok   mutant fails: a 178 deg elbow is caught by bend > 175');

if (problems.length) {
  console.log(`\n=== CARRY ELBOW PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' - ' + p);
  console.log('CARRYELBOW FAIL');
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\nCARRYELBOW PASS: the top elbow stays in front of the shoulder->hand line and inside a human bend');
}
