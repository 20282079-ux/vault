import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
for (const dt of [1/60]) {
  const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let i = 0; let pn: any = null; let mn = 0, tn = 0;
  while (sim.stage === 'run' && i++ < 60 * 20) {
    const f: any = sim.frame(); const j: any = buildRig(f).j;
    if (pn) { const d = Math.hypot(j.ankleN.x - pn.x, j.ankleN.y - pn.y); if (d > mn) { mn = d; tn = sim.stageTime; } }
    pn = { x: j.ankleN.x, y: j.ankleN.y };
    sim.step(dt);
  }
  console.log(`dt ${dt.toFixed(4)} near ankle max step ${mn.toFixed(3)} m at ${tn.toFixed(2)}`);
}
