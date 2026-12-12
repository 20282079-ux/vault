import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';
const DT = 1 / 240;
type V = { x: number; y: number };
const dir = (e: V, s: V): V => { const dx = e.x - s.x; const dy = e.y - s.y; const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
const sim = new VaultSim();
sim.reset(); sim.runQ = 1; sim.plantQ = 1; sim.onStrideCycle = null;
let swing = false, turn = false;
let prev: { n: V; f: V; dn?: V; df?: V } | undefined;
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  if (sim.stage === 'land') {
    const fr = sim.frame();
    const j = buildRig(fr, prev).j;
    prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
    if (sim.landT < 0.16) {
      console.log(`landT ${sim.landT.toFixed(3)} rawN (${(fr.handFreeNear?.x ?? 0).toFixed(3)},${(fr.handFreeNear?.y ?? 0).toFixed(3)}) drawnN (${j.handN.x.toFixed(3)},${j.handN.y.toFixed(3)}) shN (${j.shoulderN.x.toFixed(3)},${j.shoulderN.y.toFixed(3)}) elN (${j.elbowN.x.toFixed(3)},${j.elbowN.y.toFixed(3)})`);
    }
  }
  if (sim.stage === 'done') break;
  sim.step(DT);
}
