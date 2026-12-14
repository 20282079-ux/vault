// W.177: the pole-stage head against the gripping hand, per drawn frame.
// Prints the head's centre, its angle, the near hand's bearing, the
// centre/nose/chin-to-hand distances, the chest->head length and the head's
// height against the shoulder line.
//
//   npx tsx tools/w177head.ts [turnDeg] [liftM]
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
if (process.argv[2]) (C as Record<string, number>).RUN_POLE_HEAD_TURN = (Number(process.argv[2]) * Math.PI) / 180;
if (process.argv[3]) (C as Record<string, number>).RUN_POLE_HEAD_LIFT = Number(process.argv[3]);
const R = 0.112; // the skull's drawn radius (render.ts r)
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false, turn = false;
console.log('  t    | headAng  handBear  d(centre)  d(nose)  d(chin) | chest->head  headY-shY');
let minC = 99, minN = 99, minCh = 99, maxNeck = 0, maxDrop = -99, atC = 0, minCN = 99, maxBone = 0;
while (sim.time < 14) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(DT);
  if (sim.stage !== 'pole') { if (sim.stage === 'air') break; continue; }
  const f: Frame = sim.frame();
  const r = buildRig(f);
  const j = r.j;
  const head = j.head;
  const ang = r.headAng;
  const face = { x: Math.cos(ang), y: Math.sin(ang) };
  const nose = { x: head.x + face.x * R * 1.28, y: head.y + face.y * R * 1.28 };
  const chin = { x: head.x + face.x * R * 1.02 - face.y * R * 0.08, y: head.y + face.y * R * 1.02 + face.x * R * 0.08 };
  const hand = j.handF;
  const handN = j.handN;
  const dC = Math.hypot(hand.x - head.x, hand.y - head.y);
  const dN = Math.hypot(hand.x - nose.x, hand.y - nose.y);
  const dCh = Math.hypot(hand.x - chin.x, hand.y - chin.y);
  const bear = Math.atan2(hand.y - head.y, hand.x - head.x);
  const neckLen = Math.hypot(head.x - j.chest.x, head.y - j.chest.y);
  const neckBone = Math.hypot(head.x - j.neck.x, head.y - j.neck.y);
  const dCN = Math.hypot(handN.x - head.x, handN.y - head.y);
  const shY = (j.shoulderN.y + j.shoulderF.y) / 2;
  const drop = shY - head.y; // + = the head below the shoulders' line
  if (dC < minC) { minC = dC; atC = sim.stageTime; }
  minCN = Math.min(minCN, dCN);
  minN = Math.min(minN, dN);
  minCh = Math.min(minCh, dCh);
  maxNeck = Math.max(maxNeck, neckLen);
  maxBone = Math.max(maxBone, neckBone);
  maxDrop = Math.max(maxDrop, drop);
  if (Math.abs(sim.stageTime - 0.78) < 0.004 || Math.abs(sim.stageTime - 0.86) < 0.004 || Math.abs(sim.stageTime - 0.95) < 0.004)
    console.log(`${sim.stageTime.toFixed(3)} | ${((ang * 180) / Math.PI).toFixed(1)}  ${((bear * 180) / Math.PI).toFixed(1)}  ${dC.toFixed(3)}  ${dN.toFixed(3)}  ${dCh.toFixed(3)} | ${neckLen.toFixed(3)}  ${drop.toFixed(3)}`);
}
console.log(`MIN far-hand centre ${minC.toFixed(3)} at ${atC.toFixed(2)}  nose ${minN.toFixed(3)}  chin ${minCh.toFixed(3)}  near-hand centre ${minCN.toFixed(3)}`);
console.log(`chest->head max ${maxNeck.toFixed(3)}  neck-bone max ${maxBone.toFixed(3)}  head below shoulders max ${maxDrop.toFixed(3)}`);
