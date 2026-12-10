// PASS W.70: THE REACH GUARD. A drawn hip-to-ankle distance longer than the
// bones it spans is a lie the pose cannot tell (W.68 drew a 0.95-1.02 m leg for
// a 0.90 m one and every other guard passed). This fails if any drawn leg in
// the run and the first 12 pole frames is longer than 0.900 m + 1 cm, at either
// leg, at plantQ 1.0, 0.75 and 0.45. Fix the pose, never the guard.
import { VaultSim, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const LEG = 0.90; // L.thigh 0.46 + L.shin 0.44 (rig.ts)
const SLACK = 0.01;
const POLE_FRAMES = 12;
const TOL = 0.0005;

// the RIG's own joints: the exact drawn hip and ankle, not a re-derivation
function joints(f: Frame) {
  const j = buildRig(f).j;
  return { near: { hip: j.hipN, ankle: j.ankleN }, far: { hip: j.hipF, ankle: j.ankleF } };
}

let bad = 0;
for (const plantQ of [1, 0.45, 0.75]) {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = plantQ;
  let guard = 0;
  let worst = 0;
  let worstAt = '';
  const check = (tag: string) => {
    const js = joints(sim.frame());
    for (const name of ['near', 'far'] as const) {
      const an = js[name].ankle;
      const hp = js[name].hip;
      if (!an || !hp) continue;
      const d = Math.hypot(an.x - hp.x, an.y - hp.y);
      if (d > worst) {
        worst = d;
        worstAt = `${tag} ${name} t=${sim.time.toFixed(2)}`;
      }
      if (d > LEG + SLACK + TOL) {
        bad += 1;
        console.log(`LEG PROBLEM  ${tag} ${name}: drawn hip-ankle ${d.toFixed(3)} m at t=${sim.time.toFixed(2)} (max ${(LEG + SLACK).toFixed(2)})`);
      }
    }
  };
  while (sim.stage === 'run') {
    sim.step(1 / 240);
    check('run');
    guard += 1;
    if (guard > 3000) break;
  }
  for (let i = 0; i < POLE_FRAMES; i++) {
    check(`pole${i}`);
    sim.step(1 / 240);
  }
  console.log(`plantQ ${plantQ.toFixed(2)}  worst drawn leg ${worst.toFixed(3)} m (${worstAt})  limit ${(LEG + SLACK).toFixed(2)}`);
}
console.log(bad ? `=== LEG PROBLEMS (${bad}) ===` : 'LEGCHECK PASS');
process.exit(bad ? 1 : 0);
