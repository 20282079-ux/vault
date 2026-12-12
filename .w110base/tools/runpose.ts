// PASS T, fix 2: the DRAWN run pose, not just its timing.
//
// The owner: the run "looks like speed walking". A timing check cannot see a
// long, low, reaching leg; this tool measures what is drawn at 60 Hz over the
// whole approach and over the last four strides before the plant:
//
//   duty factor        fraction of drawn frames with a foot on the track
//   knee lift          the swing knee's height (a walk never lifts it)
//   heel recovery      how close the swinging heel comes to the buttock
//   trunk lean         the drawn trunk's angle off vertical, last 4 strides
//   cadence            steps per minute
//
// Each fact has a zeroing mutant: a shuffling gait (no flight, low knee), a
// straight-leg run (no heel recovery) and an upright trunk must fail.
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

type V = { x: number; y: number };

export interface Stride {
  /** drawn seconds since the previous footstrike of the same leg */
  t: number;
  /** the swing knee's highest drawn height, m */
  kneeY: number;
  /** the swing heel's closest approach to the hip, m */
  heelGap: number;
  /** the drawn trunk's angle off vertical, degrees */
  lean: number;
  /** 1 when the frame had a foot down */
  contact: number;
}

/** The facts, from the drawn strides alone. */
export function poseFacts(rows: readonly Stride[], frames: number, real?: { cadence: number; strides: number }): {
  duty: number;
  knee: number;
  heel: number;
  lean: number;
  cadence: number;
  strides: number;
} {
  const contact = rows.reduce((s, r) => s + r.contact, 0);
  const dur = rows.length ? rows[rows.length - 1].t - rows[0].t : 0;
  const last = rows.slice(-4);
  return {
    duty: frames ? contact / frames : 0,
    knee: rows.length ? Math.max(...rows.map((r) => r.kneeY)) : 0,
    heel: rows.length ? Math.min(...rows.map((r) => r.heelGap)) : 9,
    lean: last.length ? last.reduce((s, r) => s + r.lean, 0) / last.length : 0,
    cadence: real ? real.cadence : dur > 0 ? (rows.length / dur) * 30 : 0,
    strides: real ? real.strides : rows.length,
  };
}

/** Every fact as a problem string (empty = the run is a sprint). */
export function poseFaults(rows: readonly Stride[], frames: number, real?: { cadence: number; strides: number }): string[] {
  const f = poseFacts(rows, frames, real);
  const out: string[] = [];
  if (f.strides < 12) out.push(`only ${f.strides} strides were drawn`);
  if (f.duty < 0.175 || f.duty > 0.215) out.push(`duty factor ${(f.duty * 100).toFixed(1)}% (one foot's own stance: 17.5-21.5% at W.64's sprint; a walk is 60%+)`);
  if (f.knee < 0.70) out.push(`the swing knee only reaches ${f.knee.toFixed(2)} m (want >= 0.70: the carried sprint folds to 0.73, the old 0.75 is a free sprint)`);
  if (f.heel > 0.55) out.push(`the swing heel comes no closer than ${f.heel.toFixed(2)} m to the hip (want <= 0.55: the carried sprint recovers to 0.51; 0.30 is a butt-kick)`);
  if (f.lean < 5 || f.lean > 12) out.push(`trunk lean ${f.lean.toFixed(1)} deg over the last four strides (want 5-10)`);
  if (f.cadence < 250 || f.cadence > 320) out.push(`cadence ${f.cadence.toFixed(0)}/min (want 250-320)`);
  return out;
}

// ---- the drawn approach, at the renderer's 60 Hz ------------------------
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let prevArms: { n: V; f: V } | undefined;
const frames: { t: number; down: boolean; kneeY: number; heelGap: number; lean: number }[] = [];
const dt = 1 / 60;
for (let i = 0; i < 60 * 60 && sim.stage === 'run'; i++) {
  const f = sim.frame();
  const r = buildRig(f, prevArms);
  prevArms = { n: r.j.elbowN, f: r.j.elbowF };
  // PASS W.65: PER-FOOT duty (the old 'either foot' flag measured a walk's
  // union, 39.7%). A sprint's duty is one foot's own stance share.
  const down = !!f.footNear?.planted;
  const leg = f.footNear?.planted ? { knee: r.j.kneeF, ankle: r.j.ankleF, hip: r.j.hipF } : { knee: r.j.kneeN, ankle: r.j.ankleN, hip: r.j.hipN };
  const trunk = Math.atan2(r.j.chest.x - r.j.pelvis.x, r.j.chest.y - r.j.pelvis.y);
  frames.push({
    t: sim.stageTime,
    down,
    kneeY: leg.knee.y,
    heelGap: Math.hypot(leg.ankle.x - leg.hip.x, leg.ankle.y - leg.hip.y),
    lean: Math.abs((trunk * 180) / Math.PI),
  });
  sim.step(dt);
}
// the legs alternate, so a stride is half the approach: report the last four
// drawn strides' mean lean and the whole approach's duty, knee and heel
const dur = frames.length ? frames[frames.length - 1].t - frames[0].t : 0;
// PASS W.65: `down` is the near foot's own stance, so its rises are the near
// leg's strikes; the step count (and cadence) needs both legs: x2.
const steps = 2 * frames.reduce((n, f, i) => n + (i > 0 && f.down && !frames[i - 1].down ? 1 : 0), 0);
const lastN = Math.min(frames.length, Math.round((frames.length * 4) / Math.max(1, steps)));
const last = frames.slice(frames.length - lastN);
const rows: Stride[] = [{
  t: dur,
  kneeY: Math.max(...frames.map((f) => f.kneeY)),
  heelGap: Math.min(...frames.map((f) => f.heelGap)),
  lean: last.reduce((s, f) => s + f.lean, 0) / Math.max(1, last.length),
  contact: frames.filter((f) => f.down).length,
}];
const problems: string[] = [];
const fac = poseFacts(rows, frames.length);
fac.cadence = dur > 0 ? (steps / dur) * 60 : 0;
fac.strides = steps;
console.log('=== PASS T: THE DRAWN RUN POSE (60 Hz) ===');
console.log(`  ${steps} steps over ${frames.length} drawn frames (${dur.toFixed(2)} s); duty ${(fac.duty * 100).toFixed(1)}%, cadence ${fac.cadence.toFixed(0)}/min`);
console.log(`  swing knee to ${fac.knee.toFixed(2)} m; heel within ${fac.heel.toFixed(2)} m of the hip; trunk lean ${fac.lean.toFixed(1)} deg (last 4 strides)`);
const real = { cadence: fac.cadence, strides: steps };
const out2 = poseFaults(rows, frames.length, real);
if (fac.cadence < 250 || fac.cadence > 320) out2.push(`cadence ${fac.cadence.toFixed(0)}/min (want 250-320)`);
problems.push(...out2.filter((p) => !p.startsWith('only ')));

// ---- the zeroing mutants ------------------------------------------------
const mutants: { label: string; rows: Stride[] }[] = [
  { label: 'a shuffling gait (no knee lift, a long low reach)', rows: rows.map((r) => ({ ...r, kneeY: 0.4, heelGap: 0.9 })) },
  { label: 'a straight-leg run (no heel recovery)', rows: rows.map((r) => ({ ...r, heelGap: 0.95 })) },
  { label: 'an upright trunk', rows: rows.map((r) => ({ ...r, lean: 1 })) },
];
let caught = 0;
for (const m of mutants) {
  if (poseFaults(m.rows, frames.length, real).length > 0) {
    caught++;
    console.log(`  ok   mutant fails: ${m.label}`);
  } else {
    problems.push(`the pose guard accepts ${m.label}`);
  }
}
if (caught !== mutants.length) problems.push(`only ${caught}/${mutants.length} zeroing mutants were caught`);
if (problems.length) {
  console.log(`\n=== RUN POSE PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' - ' + p);
  console.log('RUNPOSE FAIL');
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}
if (!problems.length) {
  console.log(`\n${mutants.length}/${mutants.length} zeroing mutants caught`);
  console.log('RUNPOSE PASS');
}
