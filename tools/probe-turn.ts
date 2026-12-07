// Probe: the drawn body through the pole's turn-over.
//
// The owner's own probe found two things seamcheck missed on the Pass K build:
//   - the drawn pelvis popped 0.382 m in one 60 Hz frame at pole stageTime
//     0.70 (the frame the turn input is applied), after moving 0.04/0.07 m a
//     frame before it;
//   - from there to 5.617 s it climbed ~11 m/s (0.18-0.19 m/frame), then
//     decelerated to 0.059 / 0.019 / 0.007 m a frame in three frames.
// It also measured the drawn feet moving 1.646 m in one frame at 4.817 s and
// 9.070 m at 7.333 s.
//
// This tool steps the same ideal vault as seamcheck (60 Hz, taps on the ideal
// beats) and prints, per frame, the DRAWN joints from the rig every player
// sees: pelvis, knees, ankles, toes and hands. It answers, with numbers:
//   - where the pelvis's biggest one-frame moves are, and what the hip's
//     vertical speed envelope through the pole looks like;
//   - whether the feet's one-frame moves are a teleport of a drawn point or a
//     change of leg frame.
// Run with `npx tsx tools/probe-turn.ts`.
import { C, VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

const FRAME = 1 / 60;

interface Row {
  i: number;
  t: number;
  stage: string;
  st: number;
  root: { x: number; y: number };
  cm: { x: number; y: number };
  cmv: { x: number; y: number };
  psi: number;
  hangY: number;
  pelvis: { x: number; y: number };
  kneeN: { x: number; y: number };
  kneeF: { x: number; y: number };
  ankleN: { x: number; y: number };
  ankleF: { x: number; y: number };
  toeN: { x: number; y: number };
  toeF: { x: number; y: number };
  handN: { x: number; y: number };
  handF: { x: number; y: number };
  handTop: { x: number; y: number };
  handLow: { x: number; y: number };
  footNearP: number;
  footFarP: number;
  plantedN: boolean;
  plantedF: boolean;
  legIK: boolean;
}

function sample(): Row[] {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swingDone = false;
  let turnDone = false;
  const out: Row[] = [];
  let guard = 0;
  while (sim.stage !== 'done' && guard++ < 4000) {
    sim.step(FRAME);
    if (sim.stage === 'pole') {
      if (!swingDone && sim.stageTime >= C.SWING_IDEAL) {
        swingDone = true;
        sim.swing();
      }
      if (!turnDone && sim.stageTime >= C.TURN_IDEAL) {
        turnDone = true;
        sim.turn();
      }
    }
    const f = sim.frame();
    const r = buildRig(f);
    out.push({
      i: out.length,
      t: sim.time,
      stage: sim.stage,
      st: sim.stageTime,
      root: { ...f.root },
      cm: { ...sim.cm },
      cmv: { ...sim.cmVel },
      psi: sim.psi,
      hangY: f.hang.y,
      pelvis: { ...r.j.pelvis },
      kneeN: { ...r.j.kneeN },
      kneeF: { ...r.j.kneeF },
      ankleN: { ...r.j.ankleN },
      ankleF: { ...r.j.ankleF },
      toeN: { ...r.j.toeN },
      toeF: { ...r.j.toeF },
      handN: { ...r.j.handN },
      handF: { ...r.j.handF },
      handTop: { ...(f.handTop ?? f.root) },
      handLow: { ...(f.handLow ?? f.root) },
      footNearP: f.footNear?.ang ?? 0,
      footFarP: f.footFar?.ang ?? 0,
      plantedN: f.footNear?.planted ?? false,
      plantedF: f.footFar?.planted ?? false,
      legIK: f.legIK,
    });
  }
  return out;
}

const s = sample();
const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

console.log('\n=== THE DRAWN BODY, 60 Hz, ideal vault ===\n');
console.log(`frames ${s.length}, ${s[s.length - 1].t.toFixed(3)} s`);
const stages: string[] = [];
for (let i = 1; i < s.length; i++) if (s[i].stage !== s[i - 1].stage) stages.push(`${s[i - 1].stage}->${s[i].stage} t ${s[i - 1].t.toFixed(3)} (frame ${i - 1}->${i})`);
console.log(stages.join('\n'));

interface Pt { key: string; get: (r: Row) => { x: number; y: number } }
const pts: Pt[] = [
  { key: 'pelvis(root)', get: (r) => r.root },
  { key: 'pelvis(rig)', get: (r) => r.pelvis },
  { key: 'knee near', get: (r) => r.kneeN },
  { key: 'knee far', get: (r) => r.kneeF },
  { key: 'ankle near', get: (r) => r.ankleN },
  { key: 'ankle far', get: (r) => r.ankleF },
  { key: 'toe near', get: (r) => r.toeN },
  { key: 'toe far', get: (r) => r.toeF },
  { key: 'hand near', get: (r) => r.handN },
  { key: 'hand far', get: (r) => r.handF },
  // `handTop`/`handLow` are the POLE's grip points, not drawn hands: the frame
  // hands them back as the root when the arm leaves 'pole', which reads as a
  // 1 m "hand teleport" in a report about teleports. They are in the pole
  // table below (where they are real) and not in this scan.
];

console.log('\n=== BIGGEST ONE-FRAME MOVE OF EVERY DRAWN POINT ===');
for (const p of pts) {
  let best = 0;
  let bi = 0;
  let count = 0;
  for (let i = 1; i < s.length; i++) {
    const j = d(p.get(s[i]), p.get(s[i - 1]));
    if (j > 0.25) count++;
    if (j > best) { best = j; bi = i; }
  }
  console.log(
    `  ${p.key.padEnd(14)} max ${best.toFixed(3)} m at frame ${bi} t ${s[bi].t.toFixed(3)} ${s[bi].stage} st ${s[bi].st.toFixed(2)}` +
      `   frames over 0.25 m: ${count}`,
  );
}

console.log('\n=== EVERY ONE-FRAME MOVE OVER 0.25 m ===');
let over = 0;
for (let i = 1; i < s.length; i++) {
  const hits = pts
    .map((p) => ({ key: p.key, j: d(p.get(s[i]), p.get(s[i - 1])) }))
    .filter((h) => h.j > 0.25);
  if (!hits.length) continue;
  over++;
  const b = s[i];
  console.log(
    `  frame ${i} t ${b.t.toFixed(3)} ${b.stage} st ${b.st.toFixed(2)}: ` +
      hits.map((h) => `${h.key} ${h.j.toFixed(3)}`).join(', '),
  );
}
if (!over) console.log('  (none)');

// ---- the pole phase, frame by frame around the turn-over -------------------
console.log('\n=== THE WHOLE POLE PHASE, drawn root and hip speed ===');
console.log('    t      st    root x   root y   dRoot    root vx  root vy   cm y    cm vy   hand y   hand vy  hang y   ankleN y ankleF y  planted');
let prev: Row | null = null;
for (const r of s) {
  if (r.stage !== 'pole') { prev = r; continue; }
  if (r.st < 0.0) { prev = r; continue; }
  const dr = prev ? d(r.root, prev.root) : 0;
  const vx = prev ? (r.root.x - prev.root.x) / FRAME : 0;
  const vy = prev ? (r.root.y - prev.root.y) / FRAME : 0;
  const hvy = prev ? (r.handTop.y - prev.handTop.y) / FRAME : 0;
  console.log(
    `${r.t.toFixed(3)} ${r.st.toFixed(3)} ${r.root.x.toFixed(3)} ${r.root.y.toFixed(3)} ${dr.toFixed(3)} ${vx.toFixed(2).padStart(8)} ${vy.toFixed(2).padStart(8)} ` +
      `${r.cm.y.toFixed(3)} ${r.cmv.y.toFixed(2).padStart(7)} ${r.handTop.y.toFixed(3)} ${hvy.toFixed(2).padStart(8)} ${r.hangY.toFixed(3).padStart(7)} ${r.ankleN.y.toFixed(3).padStart(8)} ${r.ankleF.y.toFixed(3).padStart(8)}  ${r.plantedN ? 'N' : '-'}${r.plantedF ? 'F' : '-'}`,
  );
  prev = r;
}

// ---- the owner's two foot numbers -----------------------------------------
console.log('\n=== THE TWO FOOT FRAMES ===');
for (const target of [4.817, 7.333] as const) {
  let bi = 0;
  for (let i = 1; i < s.length; i++) if (Math.abs(s[i].t - target) < Math.abs(s[bi].t - target)) bi = i;
  const a = s[bi - 1];
  const b = s[bi];
  console.log(`\n  t ${b.t.toFixed(3)} (frame ${bi}, ${b.stage} st ${b.st.toFixed(2)}), previous t ${a.t.toFixed(3)} (${a.stage} st ${a.st.toFixed(2)}):`);
  console.log(`    legIK ${a.legIK} -> ${b.legIK};  footNear angle ${a.footNearP.toFixed(2)} -> ${b.footNearP.toFixed(2)};  footFar angle ${a.footFarP.toFixed(2)} -> ${b.footFarP.toFixed(2)}`);
  console.log(`    planted N/F ${a.plantedN}/${a.plantedF} -> ${b.plantedN}/${b.plantedF}`);
  for (const p of pts.filter((x) => x.key.includes('foot') || x.key.includes('toe') || x.key.includes('ankle') || x.key.includes('knee'))) {
    const j = d(p.get(b), p.get(a));
    if (j > 0.05) console.log(`    ${p.key.padEnd(12)} ${j.toFixed(3)} m   from (${p.get(a).x.toFixed(3)}, ${p.get(a).y.toFixed(3)}) to (${p.get(b).x.toFixed(3)}, ${p.get(b).y.toFixed(3)})`);
  }
}

// ---- the hip's vertical-speed envelope through the pole --------------------
console.log('\n=== HIP VERTICAL SPEED, POLE STAGE ===');
const pole = s.filter((r) => r.stage === 'pole');
let peakVy = 0, peakT = 0;
for (let i = 1; i < pole.length; i++) {
  const vy = (pole[i].root.y - pole[i - 1].root.y) / FRAME;
  if (vy > peakVy) { peakVy = vy; peakT = pole[i].t; }
}
console.log(`  drawn root y peak climb ${peakVy.toFixed(2)} m/s at t ${peakT.toFixed(3)}; release at st 1.00`);
for (const r of pole) {
  if (r.st < 0.62 || r.st > 1.02) continue;
  if (Math.round(r.st * 60) % 3 !== 0) continue;
  const idx = s.indexOf(r);
  const vy = (r.root.y - s[idx - 1].root.y) / FRAME;
  console.log(`  t ${r.t.toFixed(3)} st ${r.st.toFixed(2)}  hip vy ${vy.toFixed(2).padStart(6)} m/s   cm vy ${r.cmv.y.toFixed(2).padStart(6)}   psi ${(r.psi * 180 / Math.PI).toFixed(1).padStart(6)} deg`);
}

// ---- the 0.02 s strip the owner asked for ---------------------------------
console.log('\n=== THE TURN STRIP (t 5.30..5.70 every 0.02 s) ===');
console.log('    t      st    root x   root y   dRoot    cm x     cm y     head x   head y');
for (const r of s) {
  if (r.t < 5.30 || r.t > 5.705) continue;
  const want = [5.30, 5.32, 5.34, 5.36, 5.38, 5.40, 5.42, 5.44, 5.46, 5.48, 5.50, 5.52, 5.54, 5.56, 5.58, 5.60, 5.62, 5.64, 5.66, 5.68, 5.70];
  if (!want.some((w) => Math.abs(r.t - w) < 0.0084)) continue;
  const idx = s.indexOf(r);
  const dr = d(r.root, s[idx - 1].root);
  const head = { x: r.pelvis.x + 0, y: r.pelvis.y };
  void head;
  console.log(`${r.t.toFixed(3)} ${r.st.toFixed(3)} ${r.root.x.toFixed(3)} ${r.root.y.toFixed(3)} ${dr.toFixed(3)} ${r.cm.x.toFixed(3)} ${r.cm.y.toFixed(3)}`);
}
