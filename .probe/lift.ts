import { VaultSim, type Frame } from '../src/sim';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
const rows: string[] = [];
let i = 0;
while (sim.stage === 'run' && i++ < 240 * 20) {
  if (sim.stageTime > 3.6) rows.push(`${sim.stageTime.toFixed(3)} plantT ${sim.plantT().toFixed(3)} hand ${sim.frame().poleHand.x.toFixed(3)},${sim.frame().poleHand.y.toFixed(3)} hip ${sim.hipX.toFixed(3)}`);
  sim.step(1 / 240);
}
console.log(rows.filter((_, k) => k % 8 === 0).join('\n'));
console.log('run end t', sim.stageTime.toFixed(3), 'plantT', sim.plantT().toFixed(3));
const f: Frame = sim.frame();
console.log('first pole hand', f.poleHand.x.toFixed(3), f.poleHand.y.toFixed(3));
