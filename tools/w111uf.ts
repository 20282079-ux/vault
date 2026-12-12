import { VaultSim, C } from '../src/sim';
const sim = new VaultSim();
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swing = false, turn = false;
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  if (sim.stage === 'land') {
    const fr = sim.frame();
    if (Math.abs(sim.landT - 0.5) < 0.003 || Math.abs(sim.landT - 0.05) < 0.003) {
      console.log(`landT ${sim.landT.toFixed(3)} time ${sim.time.toFixed(3)} up (${fr.up.x.toFixed(3)},${fr.up.y.toFixed(3)}) fwd (${fr.fwd.x.toFixed(3)},${fr.fwd.y.toFixed(3)}) root (${fr.root.x.toFixed(2)},${fr.root.y.toFixed(2)})`);
    }
  }
  if (sim.stage === 'done') break;
  sim.step(1 / 240);
}
