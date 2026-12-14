// W.174: WHAT MOVES THE NEAR ELBOW IN ONE FRAME AT THE PLANT'S PASS.
//
// runarmcheck's step is |elbow - shoulder| between two consecutive drawn 240 Hz
// frames. This tool prints those frames (t 4.40 - 4.75) with every part that
// could move it: the hand's relative position and the chord, the drawn bone
// lengths (a pin or a seat clamp shows as a bone off 0.320/0.300), the interior
// angle, the step, the far hand's chord and the two hands' world distance.
//
//   npx tsx tools/w174step.ts
import { VaultSim, C, carrySlideKAt, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
type V = { x: number; y: number };
type P = { n: V; f: V; dn: V; df: V };
let prev: P | undefined;
let prevRel: V | undefined;
let prevPair = 0;
const dir = (e: V, s: V): V => {
  const d = { x: e.x - s.x, y: e.y - s.y };
  const l = Math.hypot(d.x, d.y) || 1;
  return { x: d.x / l, y: d.y / l };
};
const deg = (c: number): number => (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
const interior = (S: { x: number; y: number }, E: { x: number; y: number }, H: { x: number; y: number }): number => {
  const a = { x: S.x - E.x, y: S.y - E.y };
  const b = { x: H.x - E.x, y: H.y - E.y };
  return deg((a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y) || 1));
};
console.log('   t    plantT | hand rel (x,y)   chord bend | bones U/F int | step  | far chord  pair  pairstep | slide | far rel  shoulders');
while (sim.stage === 'run' && sim.time < 12) {
  sim.step(DT);
  if (sim.stage !== 'run') break;
  const f: Frame = sim.frame();
  const r = buildRig(f, prev as never);
  const j = r.j;
  const rel = { x: j.elbowN.x - j.shoulderN.x, y: j.elbowN.y - j.shoulderN.y };
  const hand = { x: j.handN.x - j.shoulderN.x, y: j.handN.y - j.shoulderN.y };
  const chord = Math.hypot(hand.x, hand.y);
  const u = { x: j.elbowN.x - j.shoulderN.x, y: j.elbowN.y - j.shoulderN.y };
  const v = { x: j.handN.x - j.elbowN.x, y: j.handN.y - j.elbowN.y };
  const bend = deg((u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1));
  const step = prevRel ? Math.hypot(rel.x - prevRel.x, rel.y - prevRel.y) : 0;
  const pair = Math.hypot(j.handF.x - j.handN.x, j.handF.y - j.handN.y);
  const pairStep = pair - prevPair;
  const farChord = Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y);
  const shOff = { x: j.shoulderF.x - j.shoulderN.x, y: j.shoulderF.y - j.shoulderN.y };
  const farRel = { x: j.handF.x - j.shoulderF.x, y: j.handF.y - j.shoulderF.y };
  const tgt = f.handFreeFar ? Math.hypot(f.handFreeFar.x - j.shoulderF.x, f.handFreeFar.y - j.shoulderF.y) : 0;
  const t = sim.plantT();
  if (sim.time > 4.4)
    console.log(
      `  ${f.time.toFixed(3)} ${t.toFixed(3)} | ${hand.x.toFixed(3)},${hand.y.toFixed(3)}  ${chord.toFixed(3)} ${bend.toFixed(0).padStart(4)} | ${Math.hypot(u.x, u.y).toFixed(3)}/${Math.hypot(v.x, v.y).toFixed(3)} ${interior(j.shoulderN, j.elbowN, j.handN).toFixed(0)} | ${step.toFixed(3)} |   ${farChord.toFixed(3)}  ${pair.toFixed(3)}  ${pairStep >= 0 ? '+' : ''}${pairStep.toFixed(4)} | ${(C.RUN_CARRY_SLIDE * (1 - carrySlideKAt(t))).toFixed(3)} | far ${farRel.x.toFixed(3)},${farRel.y.toFixed(3)} sh ${shOff.x.toFixed(2)},${shOff.y.toFixed(2)} tgt ${tgt.toFixed(3)}`,
    );
  prevRel = rel;
  prevPair = pair;
  prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
}
