// W.176 route D: the shaft's own angle through the pass.
//
// Prints the pass's numbers per drawn frame: the shaft's angle, the near
// elbow's interior, the drawn pair, the far hand's chord (0.608 = its arm's
// reach = the clip), the near elbow's step and the tip's height and speed.
//
//   npx tsx tools/w176d.ts
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
// argv: [steep top deg] [bow]  (defaults = the published 32 / 0.16)
if (process.argv[2]) (C as Record<string, number>).RUN_CARRY_STEEP = Number(process.argv[2]);
if (process.argv[3]) (C as Record<string, number>).RUN_CARRY_BOW = Number(process.argv[3]);
console.log(`steep ${C.RUN_CARRY_STEEP} deg by plantT ${C.RUN_CARRY_STEEP_START + C.RUN_CARRY_STEEP_SPAN}, bow ${C.RUN_CARRY_BOW}`);
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
type V = { x: number; y: number };
const dirOf = (e: V, s: V): V => {
  const d = { x: e.x - s.x, y: e.y - s.y };
  const l = Math.hypot(d.x, d.y) || 1;
  return { x: d.x / l, y: d.y / l };
};
const deg = (c: number): number => (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
const interior = (S: V, E: V, H: V): number =>
  deg(((S.x - E.x) * (H.x - E.x) + (S.y - E.y) * (H.y - E.y)) / ((Math.hypot(S.x - E.x, S.y - E.y) * Math.hypot(H.x - E.x, H.y - E.y)) || 1));
let prev: { n: V; f: V; dn: V; df: V } | undefined;
let prevRel: V | undefined;
let prevTip: V | undefined;
let minInt = 999, atInt = 0, minPair = 999, minTipY = 999, maxTipStep = 0, maxFar = 0, maxStep = 0, over = 0;
console.log('   t    | shaft  near-int pair  far-chord step  | tip y  tip speed');
while (sim.stage === 'run' && sim.time < 12) {
  sim.step(DT);
  if (sim.stage !== 'run') break;
  const f = sim.frame();
  const r = buildRig(f, prev);
  const j = r.j;
  const int = interior(j.shoulderN, j.elbowN, j.handN);
  const rel = { x: j.elbowN.x - j.shoulderN.x, y: j.elbowN.y - j.shoulderN.y };
  const step = prevRel ? Math.hypot(rel.x - prevRel.x, rel.y - prevRel.y) : 0;
  const pair = Math.hypot(j.handF.x - j.handN.x, j.handF.y - j.handN.y);
  const far = Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y);
  const tip = f.tip;
  const tipStep = prevTip ? Math.hypot(tip.x - prevTip.x, tip.y - prevTip.y) : 0;
  const shaft = (Math.atan2(tip.y - f.poleHand.y, tip.x - f.poleHand.x) * 180) / Math.PI;
  if (sim.time >= 4.37 && sim.time <= 4.59) {
    if (int < minInt) { minInt = int; atInt = sim.time; }
    minPair = Math.min(minPair, pair);
    if (step > maxStep) maxStep = step;
    if (step > 0.03) over++;
  }
  minTipY = Math.min(minTipY, tip.y);
  maxTipStep = Math.max(maxTipStep, tipStep);
  maxFar = Math.max(maxFar, far);
  if (sim.time > 4.28 && sim.time < 4.66 && Math.round(sim.time * 240) % 8 === 0)
    console.log(`  ${f.time.toFixed(3)} | ${shaft.toFixed(0).padStart(5)}  ${int.toFixed(0).padStart(3)}   ${pair.toFixed(3)} ${far.toFixed(3)} ${step.toFixed(3)} | ${tip.y.toFixed(2)}  ${(tipStep * 240).toFixed(1)}`);
  prevRel = rel;
  prevTip = tip;
  prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
}
console.log(`WINDOW 4.37-4.59: near interior min ${minInt.toFixed(1)} at ${atInt.toFixed(3)}  pair min ${minPair.toFixed(3)}  step max ${maxStep.toFixed(3)} (${over} frames > 0.03)`);
console.log(`TIP: min height ${minTipY.toFixed(2)}  worst speed ${(maxTipStep * 240).toFixed(1)} m/s  | far chord max ${maxFar.toFixed(3)}`);
