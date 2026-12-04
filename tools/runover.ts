// How far into the approach the drawn hand leaves the arm's reach.
import { VaultSim } from '../src/sim';
import { buildRig, L } from '../src/rig';
const arms = L.upperArm + L.foreArm;
const sim = new VaultSim();
sim.reset();
const out: string[] = [];
for (let i = 0; i < 60 * 240 && sim.stage === 'run'; i++) {
  const r = buildRig(sim.frame());
  const span = Math.max(
    Math.hypot(r.j.handN.x - r.j.shoulderN.x, r.j.handN.y - r.j.shoulderN.y),
    Math.hypot(r.j.handF.x - r.j.shoulderF.x, r.j.handF.y - r.j.shoulderF.y),
  );
  out.push(`${sim.stageTime.toFixed(2)}:${(span - arms).toFixed(2)}`);
  sim.step(1 / 240);
}
const tail = out.slice(-360);
console.log('run overreach, last 1.5 s (t:over):');
console.log(tail.filter((_, i) => i % 12 === 0).join(' '));
