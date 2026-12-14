// W.171 ITEM 1: MEASURE THE DRAWN ARM'S BONES.
//
// The owner: "fix the arms stretching". The upper arm (0.32 m) and the forearm
// (0.30 m) are fixed bones; a frame whose drawn segment is longer than its rest
// length by more than 2 mm is the fault. This tool draws the approach and the
// catch exactly as the renderer does - one frame per four 1/240 s sim steps,
// through the renderer's own previous-elbow / previous-direction / hand-guard
// chain - and prints, per drawn frame:
//
//   upper/fore lengths, the interior elbow angle, the shoulder-hand chord,
//   the hand's distance from the sim's own target, and the run solver's bone
//   (which shrinks the drawn forearm to 0.25 m in the carry).
//
//   npx tsx tools/armlen.ts
import { VaultSim, type Frame, type Vec } from '../src/sim';
import { buildRig, L, type Joints } from '../src/rig';

const DT = 1 / 240;
const DRAW_EVERY = 4;
const REST_UP = L.upperArm;
const REST_FORE = L.foreArm;
const TOL = 0.002;
/** the catch is the plant: the first 0.30 s of the pole stage */
const CATCH = 0.3;

type Chain = {
  n: Vec;
  f: Vec;
  dn?: Vec;
  df?: Vec;
  hn?: Vec;
  hf?: Vec;
  hnPrev?: Vec;
  hfPrev?: Vec;
  hnTrue?: Vec;
  hfTrue?: Vec;
  seam?: { stage: string; pose: Record<string, Vec>; root?: Vec; up?: Vec; fwd?: Vec; curl?: number };
};

const dirOf = (to: Vec, from: Vec): Vec => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};

const bendOf = (s: Vec, e: Vec, h: Vec): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return (Math.acos(c) * 180) / Math.PI;
};

/** The run solver's drawn forearm for a shoulder-hand chord (rig.ts runElbow). */
const smoothstep = (x: number): number => x * x * (3 - 2 * x);
const runFore = (chord: number): number => {
  const k = smoothstep(Math.min(1, Math.max(0, (chord - 0.24) / 0.1)));
  const relax = smoothstep(Math.min(1, Math.max(0, (chord - 0.34) / 0.12)));
  return L.foreArm + (0.25 - L.foreArm) * k + (L.foreArm - 0.25) * relax;
};

type Row = {
  frame: number;
  stage: string;
  t: number;
  time: number;
  j: Joints;
  upN: number;
  foreN: number;
  upF: number;
  foreF: number;
  bendN: number;
  bendF: number;
  chordN: number;
  chordF: number;
  tgtMissN: number;
  tgtMissF: number;
  foreBoneN: number;
  foreBoneF: number;
  /** the drawn hands' distance from each other, and each from the drawn shaft */
  pair: number;
  offN: number;
  offF: number;
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let prev: Chain | undefined;
let prevStage: string | undefined;
let prevJoints: Record<string, Vec> | undefined;
let prevFrame: { stage: string; root: Vec; up: Vec; fwd: Vec; curl: number } | undefined;
let seamRef: Chain['seam'];
let steps = 0;
let frame = 0;
const rows: Row[] = [];
while (sim.time < 18) {
  sim.step(DT);
  steps++;
  if (sim.stage === 'done') break;
  if (steps % DRAW_EVERY !== 0) continue;
  const f: Frame = sim.frame();
  if (f.stage === 'run' && prevStage !== 'run') {
    prev = undefined;
    prevStage = 'run';
    prevFrame = undefined;
    prevJoints = undefined;
    seamRef = undefined;
  }
  if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) {
    seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
  }
  prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
  prevStage = f.stage;
  let state: Chain | undefined;
  if (prev) state = { ...prev, seam: seamRef };
  else if (seamRef) state = { n: f.root, f: f.root, seam: seamRef };
  const rig = buildRig(f, state);
  prevJoints = rig.j as unknown as Record<string, Vec>;
  prev = {
    n: rig.j.elbowN,
    f: rig.j.elbowF,
    dn: dirOf(rig.j.elbowN, rig.j.shoulderN),
    df: dirOf(rig.j.elbowF, rig.j.shoulderF),
    hn: state?.hn,
    hf: state?.hf,
    hnPrev: state?.hnPrev,
    hfPrev: state?.hfPrev,
    hnTrue: state?.hnTrue,
    hfTrue: state?.hfTrue,
  };
  if (f.stage !== 'run' && !(f.stage === 'pole' && f.phaseTime <= CATCH + 1e-9)) {
    if (f.stage === 'pole') break;
    continue;
  }
  const j = rig.j;
  const chordN = Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y);
  const chordF = Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y);
  // the drawn shaft's own line (tip -> pole hand) and each drawn hand's
  // distance from it: a hand the seat clamps is drawn OFF the pole
  const ax = f.tip.x, ay = f.tip.y;
  const bx = f.poleHand.x, by = f.poleHand.y;
  const sl = Math.hypot(bx - ax, by - ay) || 1;
  const offOf = (p: { x: number; y: number }): number =>
    Math.abs((p.x - ax) * (by - ay) - (p.y - ay) * (bx - ax)) / sl;
  const pair = Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y);
  const offN = offOf(j.handN);
  const offF = offOf(j.handF);
  const tgtN = f.handFreeNear ?? f.handTop;
  const tgtF = f.handFreeFar ?? f.handLow;
  rows.push({
    frame,
    stage: f.stage,
    t: f.stage === 'run' ? f.time : f.phaseTime,
    time: f.time,
    j,
    upN: Math.hypot(j.elbowN.x - j.shoulderN.x, j.elbowN.y - j.shoulderN.y),
    foreN: Math.hypot(j.handN.x - j.elbowN.x, j.handN.y - j.elbowN.y),
    upF: Math.hypot(j.elbowF.x - j.shoulderF.x, j.elbowF.y - j.shoulderF.y),
    foreF: Math.hypot(j.handF.x - j.elbowF.x, j.handF.y - j.elbowF.y),
    bendN: bendOf(j.shoulderN, j.elbowN, j.handN),
    bendF: bendOf(j.shoulderF, j.elbowF, j.handF),
    chordN,
    chordF,
    tgtMissN: tgtN ? Math.hypot(j.handN.x - tgtN.x, j.handN.y - tgtN.y) : 0,
    tgtMissF: tgtF ? Math.hypot(j.handF.x - tgtF.x, j.handF.y - tgtF.y) : 0,
    foreBoneN: runFore(chordN),
    foreBoneF: runFore(chordF),
    pair,
    offN,
    offF,
  });
  frame++;
}

const segs: { key: 'upN' | 'foreN' | 'upF' | 'foreF'; name: string; rest: number }[] = [
  { key: 'upN', name: 'near upper arm', rest: REST_UP },
  { key: 'foreN', name: 'near forearm', rest: REST_FORE },
  { key: 'upF', name: 'far upper arm', rest: REST_UP },
  { key: 'foreF', name: 'far forearm', rest: REST_FORE },
];

console.log(`=== ARM BONES (drawn 60 Hz, approach start -> catch ${CATCH.toFixed(2)} s) ===`);
console.log(`frames ${rows.length}; rest upper arm ${REST_UP.toFixed(3)} m, forearm ${REST_FORE.toFixed(3)} m; fault = longer than rest + ${(TOL * 1000).toFixed(0)} mm`);
console.log('');
for (const s of segs) {
  let lo = 9;
  let hi = -9;
  let loAt = 0;
  let hiAt = 0;
  const bad: Row[] = [];
  for (const r of rows) {
    const v = r[s.key];
    if (v < lo) { lo = v; loAt = r.frame; }
    if (v > hi) { hi = v; hiAt = r.frame; }
    if (v > s.rest + TOL) bad.push(r);
  }
  console.log(
    `${s.name.padEnd(16)} ${lo.toFixed(3)} .. ${hi.toFixed(3)} m  (${((hi - s.rest) * 1000).toFixed(1)} mm over rest at frame ${hiAt}, ` +
      `${((lo - s.rest) * 1000).toFixed(1)} mm under at frame ${loAt})  fault frames ${bad.length}`,
  );
}
console.log('');
console.log('offending frames (segment longer than rest + 2 mm), first 24 per segment:');
for (const s of segs) {
  const bad = rows.filter((r) => r[s.key] > s.rest + TOL);
  if (!bad.length) continue;
  console.log(`  ${s.name}: ${bad.length} frames`);
  for (const r of bad.slice(0, 24)) {
    console.log(
      `    frame ${String(r.frame).padStart(4)} ${r.stage} t ${r.t.toFixed(3)}  ${s.key} ${r[s.key].toFixed(4)} m (+${((r[s.key] - s.rest) * 1000).toFixed(1)} mm)  ` +
        `chord ${(s.key === 'upN' || s.key === 'foreN' ? r.chordN : r.chordF).toFixed(3)}  tgt miss ${(s.key === 'upN' || s.key === 'foreN' ? r.tgtMissN : r.tgtMissF).toFixed(3)}`,
    );
  }
}

// ---- the elbow angle, and where it goes near-straight --------------------
const straight = (v: number): boolean => v > 150;
console.log('');
console.log('elbow interior angle over the same span (a runner is 70-120 deg; > 150 = near-straight):');
let run: { arm: string; from: Row; to: Row; min: number; minRow: Row } | null = null;
const runs: { arm: string; from: Row; to: Row; min: number; minRow: Row }[] = [];
for (const arm of ['near', 'far'] as const) {
  const key = arm === 'near' ? 'bendN' : 'bendF';
  for (const r of rows) {
    const v = r[key];
    if (straight(v)) {
      if (!run) run = { arm, from: r, to: r, min: v, minRow: r };
      else {
        run.to = r;
        if (v < run.min) { run.min = v; run.minRow = r; }
      }
    } else if (run) {
      runs.push(run);
      run = null;
    }
  }
  if (run) { runs.push(run); run = null; }
}
if (!runs.length) console.log('  none: both elbows stay under 150 deg');
for (const w of runs) {
  const m = w.minRow;
  const chord = w.arm === 'near' ? m.chordN : m.chordF;
  const fore = w.arm === 'near' ? m.foreBoneN : m.foreBoneF;
  const miss = w.arm === 'near' ? m.tgtMissN : m.tgtMissF;
  console.log(
    `  ${w.arm} arm near-straight frames ${w.from.frame}-${w.to.frame} (${w.from.stage} ${w.from.t.toFixed(3)}-${w.to.t.toFixed(3)} s), ` +
      `min ${w.min.toFixed(1)} deg at frame ${m.frame}; chord ${chord.toFixed(3)} m; run bone ${fore.toFixed(3)} m (sum ${(REST_UP + fore).toFixed(3)}); ` +
      `drawn hand ${miss.toFixed(3)} m from its target`,
  );
}

// ---- the hands on the drawn shaft ---------------------------------------
{
  let lo = 9, loT = 0;
  for (const r of rows) if (r.pair < lo) { lo = r.pair; loT = r.frame; }
  console.log('');
  console.log(`hand pair ${lo.toFixed(3)} m at frame ${loT} (the carry's authored split is 0.440)`);
  // the run only: in the pole stage the drawn shaft is bent, so a tip->hand line
  // is not the shaft and its numbers are not this fact
  let oN = 0, oF = 0, oNt = 0, oFt = 0;
  for (const r of rows) {
    if (r.stage !== 'run') continue;
    if (r.offN > oN) { oN = r.offN; oNt = r.frame; }
    if (r.offF > oF) { oF = r.offF; oFt = r.frame; }
  }
  console.log(`drawn hand off the drawn shaft (run): near max ${(oN * 100).toFixed(1)} cm (frame ${oNt}), far max ${(oF * 100).toFixed(1)} cm (frame ${oFt})`);
}

// ---- where the drawn hands sit against the sim's targets -----------------
let missN = 0, missF = 0, missNAt = 0, missFAt = 0;
for (const r of rows) {
  if (r.tgtMissN > missN) { missN = r.tgtMissN; missNAt = r.frame; }
  if (r.tgtMissF > missF) { missF = r.tgtMissF; missFAt = r.frame; }
}
console.log('');
console.log(`drawn hand vs sim target: near max ${missN.toFixed(3)} m (frame ${missNAt}), far max ${missF.toFixed(3)} m (frame ${missFAt})`);
console.log('');
console.log('per-frame table: frame stage t | upN foreN bendN chordN | upF foreF bendF chordF');
for (const r of rows) {
  console.log(
    `  ${String(r.frame).padStart(4)} ${r.stage.padEnd(4)} ${r.t.toFixed(3)} | ` +
      `${r.upN.toFixed(3)} ${r.foreN.toFixed(3)} ${r.bendN.toFixed(1).padStart(5)} ${r.chordN.toFixed(3)} | ` +
      `${r.upF.toFixed(3)} ${r.foreF.toFixed(3)} ${r.bendF.toFixed(1).padStart(5)} ${r.chordF.toFixed(3)}`,
  );
}
