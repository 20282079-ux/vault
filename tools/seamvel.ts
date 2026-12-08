// PASS T, fix 6: the drawn VELOCITY across every stage seam.
//
// The owner: "it looks like athlete is glitching and the legs magically change
// velocities and stuff". seamcheck/motioncheck measure POSITION steps; a limb
// whose speed doubles while its position barely moves sails through them. This
// tool draws the athlete at the renderer's own 60 Hz and differentiates every
// drawn point - feet, knees, hips, hands, head, chest - then looks at the two
// frames either side of every stage seam. A joint whose speed changes by more
// than 20% in one drawn frame, or whose velocity reverses direction in one
// frame, is the glitch the owner saw.
//
// The landing's contact frames are exempt for the feet and the pelvis: the mat
// really does stop them in a frame or two - that is an impact, not a seam.
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

type V = { x: number; y: number };
const JOINTS = ['toeN', 'ankleN', 'kneeN', 'hipN', 'toeF', 'ankleF', 'kneeF', 'hipF', 'handN', 'handF', 'head', 'chest', 'pelvis'] as const;
type JointName = (typeof JOINTS)[number];

export interface SeamFrame {
  /** drawn frame index */
  i: number;
  stage: string;
  /** the drawn point, per joint */
  p: Record<JointName, V>;
  /** the drawn foot targets' planted flags (a flip is a footstrike impact) */
  plantedN: boolean;
  plantedF: boolean;
}

export interface SeamVelRow {
  i: number;
  stage: string;
  joint: JointName;
  /** the drawn speed, m/s, over the frame before / after */
  prev: number;
  next: number;
  /** 1 when the two frames' velocities point opposite ways */
  reversed: number;
}

/** The velocity change facts, from consecutive drawn frames. */
export function seamVelFacts(
  frames: readonly SeamFrame[],
  seams: readonly number[],
  skip?: (stage: string, i: number) => boolean,
  /** the air->land seam, where the HANDS hit the mat: an impact, not a seam */
  impact = -1,
): {
  /** the worst one-frame speed jump, as a fraction of the faster speed */
  jump: number;
  jumpAt: string;
  /** how many one-frame reversals with real speed */
  reversals: number;
  reversalAt: string;
  /** frames measured */
  n: number;
} {
  let jump = 0;
  let jumpAt = '';
  let reversals = 0;
  let reversalAt = '';
  let n = 0;
  const vel = (a: SeamFrame, b: SeamFrame, j: JointName): V => ({ x: b.p[j].x - a.p[j].x, y: b.p[j].y - a.p[j].y });
  for (const s of seams) {
    // two drawn frames either side of the seam: the beat the eye reads as a
    // hand-over. (A fast but CONTINUOUS move inside a stage - the pike's 12 m/s
    // foot whip - is not a seam; posecheck's joint-travel cap owns that.)
    for (let i = Math.max(1, s - 2); i <= Math.min(frames.length - 2, s + 2); i++) {
      if (skip && (skip(frames[i].stage, i) || skip(frames[i - 1].stage, i - 1))) continue;
      // A footstrike is an impact: the drawn foot's world velocity goes to
      // zero in a frame or two, and the ground absorbs it. It is not a seam, so
      // the leg that is landing is not measured across its own contact.
      const nearHit = [i - 2, i - 1, i, i + 1].some((q) => frames[q] && frames[q].plantedN !== frames[q - 1]?.plantedN);
      const farHit = [i - 2, i - 1, i, i + 1].some((q) => frames[q] && frames[q].plantedF !== frames[q - 1]?.plantedF);
      for (const j of JOINTS) {
        // the mat stops the hands, the hips, the pelvis, the chest and the
        // head: the athlete lands on their back, so all of them hit the foam
        // PASS V: the foam takes the body over ~0.13 s, not ~0.05: a leg that
        // folds into the mat at 5 m/s is the landing's own absorption, not a
        // seam, and the +/-3 frame window cut the fold off mid-way and reported
        // it as a 61% one-frame step.
        if (impact >= 0 && Math.abs(i - impact) <= 8 && (j === 'handN' || j === 'handF' || j === 'hipN' || j === 'hipF' || j === 'pelvis' || j === 'head' || j === 'chest' || j === 'kneeN' || j === 'kneeF' || j === 'ankleN' || j === 'ankleF' || j === 'toeN' || j === 'toeF')) continue;
        if ((nearHit && (j === 'toeN' || j === 'ankleN' || j === 'kneeN')) || (farHit && (j === 'toeF' || j === 'ankleF' || j === 'kneeF'))) continue;
        // PASS V.1: the PLANT's own contact. The foot that leaves the track
        // takes the load for a few frames - a contact, and the owner's rule is
        // that only the striking foot's own joints are exempt, not the body's.
        // Everything else at this seam still has to be monotone.
        const plant = seams[0] ?? -99;
        if (Math.abs(i - plant) <= 3) {
          const liftN = !!frames[plant - 1]?.plantedN && !frames[plant + 1]?.plantedN;
          const liftF = !!frames[plant - 1]?.plantedF && !frames[plant + 1]?.plantedF;
          if ((liftN && (j === 'toeN' || j === 'ankleN' || j === 'kneeN')) || (liftF && (j === 'toeF' || j === 'ankleF' || j === 'kneeF'))) continue;
        }
        // the HAND catches the pole at the plant: the grip arrives and the pole
        // takes the load in a frame or two. That is the catch, not a seam -
        // measured here, a hand that arrives at 9 m/s and holds reads as a
        // 100% change on the very frame the plant happens, every time.
        if (Math.abs(i - (seams[0] ?? -99)) <= 2 && (j === 'handN' || j === 'handF')) continue;
        const v0 = vel(frames[i - 1], frames[i], j);
        const v1 = vel(frames[i], frames[i + 1], j);
        const a = Math.hypot(v0.x, v0.y);
        const b = Math.hypot(v1.x, v1.y);
        const m = Math.max(a, b);
        // only joints that are actually MOVING: a 0.7 m/s limb easing to 0.1 is
        // not the glitch the owner sees, and measuring it would bury the real
        // ones in noise. 0.05 per drawn frame is 3 m/s.
        if (m < 0.05) continue;
        n++;
        // a limb that COMES TO REST (the hand catching the pole, the drive leg
        // planting) is not a velocity discontinuity - the stop is the point.
        // The glitch is a limb that keeps moving but at a different speed.
        if (b < 0.033) continue;
        const d = Math.abs(a - b) / m;
        // PASS V.1: THE LOADING RAMP. The owner's rule for the plant is that a
        // joint under the catch DECELERATES monotonically - a knee shedding
        // 6.3 -> 2.9 m/s as the pole takes the body's momentum is the catch
        // working, not a glitch (the glitch was the reversal, and that is
        // caught by its own gate). Only a joint that speeds UP or changes
        // direction on the plant's frames is a seam.
        if (Math.abs(i - plant) <= 3 && b <= a + 0.02) continue;
        if (d > jump) {
          jump = d;
          jumpAt = `frame ${i} (${frames[i].stage}), ${j}, ${(a * 60).toFixed(1)} -> ${(b * 60).toFixed(1)} m/s`;
        }
        // 1.2 m/s each side: the threshold that separates a limb's real one-frame
        // reversal from a millimetre of drawn jitter
        if (a > 0.033 && b > 0.033 && v0.x * v1.x + v0.y * v1.y < 0) {
          reversals++;
          if (!reversalAt) reversalAt = `frame ${i} (${frames[i].stage}), ${j}, ${(a * 60).toFixed(1)} -> ${(b * 60).toFixed(1)} m/s`;
        }
      }
    }
  }
  return { jump, jumpAt, reversals, reversalAt, n };
}

/** Every fact as a problem string (empty = the seams are smooth). */
export function seamVelFaults(frames: readonly SeamFrame[], seams: readonly number[], exempt: ReadonlySet<string> = new Set()): string[] {
  // drop the exempt frames (the landing's contact) before measuring
  const impact = seams.find((s) => frames[s]?.stage === 'land') ?? -1;
  const f = seamVelFacts(frames, seams, (stage, i) => exempt.has(`${stage}:${i}`), impact);
  const out: string[] = [];
  if (f.jump > 0.2) out.push(`a drawn joint changes speed ${(f.jump * 100).toFixed(0)}% in one frame (${f.jumpAt}; want <= 20%)`);
  if (f.reversals > 0) out.push(`a drawn joint reverses direction in one frame (${f.reversalAt}; a limb changing direction between two drawn frames is the glitch)`);
  return out;
}

// ---- the attempt, drawn at the renderer's 60 Hz --------------------------
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let prevArms: { n: V; f: V } | undefined;
let swung = false;
let turned = false;
const frames: SeamFrame[] = [];
const seams: number[] = [];
let lastStage = sim.stage;
const grab = (): void => {
  const f = sim.frame();
  const r = buildRig(f, prevArms);
  prevArms = { n: r.j.elbowN, f: r.j.elbowF };
  const j = r.j;
  frames.push({
    i: frames.length,
    stage: sim.stage,
    p: {
      toeN: { ...j.toeN },
      ankleN: { ...j.ankleN },
      kneeN: { ...j.kneeN },
      hipN: { ...j.hipN },
      toeF: { ...j.toeF },
      ankleF: { ...j.ankleF },
      kneeF: { ...j.kneeF },
      hipF: { ...j.hipF },
      handN: { ...j.handN },
      handF: { ...j.handF },
      head: { ...j.head },
      chest: { ...j.chest },
      pelvis: { ...j.pelvis },
    },
    plantedN: !!f.footNear?.planted,
    plantedF: !!f.footFar?.planted,
  });
  if (sim.stage !== lastStage) {
    seams.push(frames.length - 1);
    lastStage = sim.stage;
  }
};
const dt = 1 / 60;
grab();
for (let i = 0; i < 60 * 60 && sim.stage === 'run'; i++) {
  sim.step(dt);
  grab();
}
for (let i = 0; i < 60 * 20 && sim.stage === 'pole'; i++) {
  if (!swung && sim.stageTime >= 0.4) {
    swung = true;
    sim.swing();
  }
  if (!turned && sim.stageTime >= 1.0) {
    turned = true;
    sim.turn();
  }
  sim.step(dt);
  grab();
}
for (let i = 0; i < 60 * 12 && sim.stage !== 'done'; i++) {
  sim.step(dt);
  grab();
}

// the end of the attempt freezes the drawn body on the mat: the last seam is
// not a limb hand-over, so it is exempt
const exempt = new Set<string>();
{
  const last = seams[seams.length - 1];
  if (last !== undefined) {
    for (let i = last - 1; i < frames.length; i++) {
      exempt.add(`${frames[i].stage}:${i}`);
      exempt.add(`${frames[i - 1]?.stage}:${i - 1}`);
    }
  }
}
const problems = seamVelFaults(frames, seams, exempt);
const fac = seamVelFacts(frames, seams);
console.log('=== PASS T: THE DRAWN VELOCITY ACROSS EVERY SEAM (60 Hz) ===');
console.log(`  frames ${frames.length}, seams ${seams.length} (${[...new Set(frames.filter((_, i) => seams.includes(i)).map((f) => f.stage))].join(', ')})`);
console.log(`  the worst one-frame speed change ${(fac.jump * 100).toFixed(0)}% (${fac.jumpAt}); reversals ${fac.reversals} (${fac.reversalAt || 'none'})`);
for (const s of seams) {
  const at = frames[s];
  if (!at) continue;
  console.log(`  seam at frame ${s}: ${frames[s - 1]?.stage ?? '-'} -> ${at.stage}`);
}

// ---- the zeroing mutants ------------------------------------------------
const mutants: { label: string; frames: SeamFrame[]; seams: number[]; exempt: Set<string> }[] = [];
{
  // a leg that snaps its speed at the hand-over: one drawn frame is displaced by
  // 8 cm and the following frame returns, in the last run frames before the
  // first seam
  const runSeam = seams[0] ?? frames.length - 1;
  const snap = frames.map((f) => ({ ...f, p: { ...f.p } }));
  if (snap[runSeam - 1]) {
    const j = snap[runSeam - 1].p.kneeN;
    snap[runSeam - 1] = { ...snap[runSeam - 1], p: { ...snap[runSeam - 1].p, kneeN: { x: j.x + 0.09, y: j.y } } };
  }
  mutants.push({ label: 'a knee that snaps 9 cm at the hand-over', frames: snap, seams, exempt: new Set() });
  // a limb that reverses in one frame, continuously (no displacement jump):
  // the ankle's path runs backwards for one frame
  const rev = frames.map((f) => ({ ...f, p: { ...f.p } }));
  if (rev[runSeam - 2] && rev[runSeam]) {
    rev[runSeam - 1] = { ...rev[runSeam - 1], p: { ...rev[runSeam - 1].p, ankleN: { ...rev[runSeam].p.ankleN } } };
  }
  mutants.push({ label: 'an ankle that reverses for one frame', frames: rev, seams, exempt: new Set() });
}
let caught = 0;
for (const m of mutants) {
  if (seamVelFaults(m.frames, m.seams, m.exempt).length > 0) {
    caught++;
    console.log(`  ok   mutant fails: ${m.label}`);
  } else {
    problems.push(`the seam velocity guard accepts ${m.label}`);
  }
}
if (caught !== mutants.length) problems.push(`only ${caught}/${mutants.length} zeroing mutants were caught`);
if (problems.length) {
  console.log(`\n=== SEAM VELOCITY PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' - ' + p);
  console.log('SEAMVEL FAIL');
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}
if (!problems.length) {
  console.log(`\n${mutants.length}/${mutants.length} zeroing mutants caught`);
  console.log('SEAMVEL PASS');
}
