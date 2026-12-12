// PASS W.26: the drawn VELOCITY across every stage seam, measured the way the
// player sees it.
//
// The owner's instrument (PASS W.25): "the furthest any drawn joint travels in
// one 60 Hz frame, in the seam window (air 0 - 0.4)". The game integrates the
// sim at 240 Hz and draws every 4th step through buildRig, so that is the frame
// this tool samples: 1/240 s physics, one grab per 4 steps, every joint read off
// the rig the renderer uses. The old version stepped the physics at 1/60 s,
// which is a different vault (stage-time scaling and the taps differ) and made
// a one-substep velocity spike look like a display-frame jump.
//
// The clause, in the owner's words: no joint may jump more than 1.2x the
// fastest continuous per-frame travel it makes elsewhere in that phase, and no
// joint may reverse direction in a single frame. The 240 Hz substep speed is
// printed for information; it is not the criterion.
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

type V = { x: number; y: number };
const JOINTS = ['toeN', 'toeF', 'ankleN', 'ankleF', 'kneeN', 'kneeF', 'handN', 'handF', 'head', 'pelvis'] as const;
type JointName = (typeof JOINTS)[number];

const HZ = 240;
/** the display's own rate: every 4th simulation step */
const SUB = 4;
const DISPLAY_HZ = HZ / SUB;
/** the seam window the owner named, in the new phase's clock */
const SEAM_WINDOW = 0.4;
/** a jump is a seam fault past this multiple of the phase's own fastest travel */
const JUMP_LIMIT = 1.2;
/** below this a displacement has no direction worth calling a reversal */
const STILL = 0.004;

interface Frame {
  i: number;
  stage: string;
  /** the new phase's own clock (air/land time); the pole's stageTime before it */
  t: number;
  p: Record<JointName, V>;
}

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let prevArms: { n: V; f: V } | undefined;
let swung = false;
let turned = false;
const frames: Frame[] = [];
const grab = (): void => {
  const f = sim.frame();
  const r = buildRig(f, prevArms);
  prevArms = { n: r.j.elbowN, f: r.j.elbowF };
  const p = {} as Record<JointName, V>;
  for (const k of JOINTS) p[k] = { x: (r.j as unknown as Record<string, V>)[k].x, y: (r.j as unknown as Record<string, V>)[k].y };
  frames.push({ i: frames.length, stage: sim.stage, t: f.phaseTime, p });
};
let step = 0;
const advance = (n: number): void => {
  for (let i = 0; i < n; i++) {
    sim.step(1 / HZ);
    step++;
    if (step % SUB === 0) grab();
  }
};
grab();
for (let i = 0; i < 60 * HZ && sim.stage === 'run'; i++) advance(1);
for (let i = 0; i < 20 * HZ && sim.stage === 'pole'; i++) {
  if (!swung && sim.stageTime >= 0.4) {
    swung = true;
    sim.swing();
  }
  if (!turned && sim.stageTime >= 1.0) {
    turned = true;
    sim.turn();
  }
  advance(1);
}
for (let i = 0; i < 12 * HZ && sim.stage !== 'done'; i++) advance(1);

const d = (i: number, k: JointName): V => ({ x: frames[i].p[k].x - frames[i - 1].p[k].x, y: frames[i].p[k].y - frames[i - 1].p[k].y });
const len = (v: V): number => Math.hypot(v.x, v.y);

// ---- the seams: the frame each new stage starts on
const seams: number[] = [];
for (let i = 1; i < frames.length; i++) if (frames[i].stage !== frames[i - 1].stage) seams.push(i);
const airSeam = seams.find((i) => frames[i].stage === 'air') ?? -1;
const landSeam = seams.find((i) => frames[i].stage === 'land') ?? frames.length;

// ---- the seam window and the phase's own reference travel
const inWindow = (i: number): boolean => airSeam >= 0 && i >= airSeam - 2 && i <= airSeam + Math.round(SEAM_WINDOW * DISPLAY_HZ);
const inPhase = (i: number): boolean => i > airSeam + Math.round(SEAM_WINDOW * DISPLAY_HZ) && i < landSeam - 1;

interface Row {
  k: JointName;
  peak: number;
  peakAt: number;
  ref: number;
  ratio: number;
  reversals: number;
}
const rows: Row[] = JOINTS.map((k) => {
  let peak = 0;
  let peakAt = -1;
  let ref = 0;
  let reversals = 0;
  for (let i = 1; i < frames.length; i++) {
    const v = d(i, k);
    const m = len(v);
    if (inWindow(i)) {
      if (m > peak) {
        peak = m;
        peakAt = i;
      }
      const prev = d(i - 1, k);
      if (m > STILL && len(prev) > STILL && prev.x * v.x + prev.y * v.y < 0) reversals++;
    } else if (inPhase(i) && frames[i].stage === 'air') {
      ref = Math.max(ref, m);
    }
  }
  return { k, peak, peakAt, ref, ratio: ref > 0 ? peak / ref : peak > 0 ? Infinity : 0, reversals };
});

const bad = rows.filter((r) => r.ratio > JUMP_LIMIT || r.reversals > 0);
console.log('=== PASS W.26: THE DRAWN TRAVEL PER DISPLAYED FRAME (60 Hz) ===');
console.log(`  the display: physics at ${HZ} Hz, one drawn frame every ${SUB} steps = ${DISPLAY_HZ} Hz, through buildRig (what the player sees)`);
console.log(`  frames ${frames.length}; the pole->air seam at drawn frame ${airSeam} (air t ${frames[airSeam]?.t.toFixed(3) ?? '-'})`);
console.log(`  window: air 0.00-${SEAM_WINDOW.toFixed(2)} (${Math.round(SEAM_WINDOW * DISPLAY_HZ)} frames); reference: the joint's own fastest continuous travel in the rest of the flight`);
console.log(`  clause: peak <= ${JUMP_LIMIT} x that reference, and no reversal inside the window`);
for (const r of rows) {
  console.log(
    `  ${r.k.padEnd(7)} peak ${r.peak.toFixed(3)} m at air ${frames[r.peakAt]?.t.toFixed(3) ?? '-'}  flight ref ${r.ref.toFixed(3)}  ratio ${r.ratio.toFixed(2)}${r.reversals ? `  REVERSALS ${r.reversals}` : ''}`,
  );
}
const worst = rows.reduce((b, r) => (r.ratio > b.ratio ? r : b), rows[0]);
if (airSeam >= 0) {
  console.log('  --- the seam, frame by frame ---');
  for (let i = airSeam - 2; i <= airSeam + 10 && i < frames.length; i++) {
    if (i < 1) continue;
    const cols = (['toeN', 'toeF', 'ankleN', 'kneeN', 'handN'] as const).map((k) => `${k} ${len(d(i, k)).toFixed(3)}`);
    const r0 = frames[i - 1];
    const r1 = frames[i];
    console.log(
      `  i ${r1.i} ${r1.stage} air ${r1.t.toFixed(3)} rootvx ${((r1.p.pelvis.x - r0.p.pelvis.x) * DISPLAY_HZ).toFixed(2)} | ${cols.join('  ')}`,
    );
  }
}
console.log(`  the 240 Hz substep speed, for information: ${(worst.peak * DISPLAY_HZ).toFixed(1)} m/s at the peak`);
if (bad.length) {
  console.log(`=== SEAMVEL FAIL: ${bad.length} joint(s) over the ${JUMP_LIMIT}x travel clause or reversing in the seam window ===`);
  for (const r of bad) {
    if (r.ratio > JUMP_LIMIT)
      console.log(
        ` - ${r.k} travels ${r.peak.toFixed(3)} m in one displayed frame at air ${frames[r.peakAt]?.t.toFixed(3)} - ${r.ratio.toFixed(2)}x its own fastest continuous travel elsewhere in the flight (${r.ref.toFixed(3)} m; want <= ${JUMP_LIMIT}x)`,
      );
    if (r.reversals) console.log(` - ${r.k} reverses direction ${r.reversals} time(s) in one displayed frame inside the seam window (want 0)`);
  }
  process.exitCode = 1;
} else {
  console.log(`=== SEAMVEL PASS: every joint within ${JUMP_LIMIT}x its own flight travel, no reversals, at ${DISPLAY_HZ} Hz ===`);
  console.log(`  worst ${worst.k} ${worst.peak.toFixed(3)} m a frame = ${worst.ratio.toFixed(2)}x (flight reference ${worst.ref.toFixed(3)} m)`);
}
