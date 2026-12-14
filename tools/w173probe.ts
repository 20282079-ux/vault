// W.173 debug probe: where the stub, the head, the hand and the near shoulder
// sit over the plant's last beat.  npx tsx tools/w173probe.ts
import { VaultSim, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let steps = 0;
while (sim.stage === 'run' && sim.time < 12) {
  sim.step(1 / 240);
  if (sim.stage !== 'run') break;
  if (steps++ % 4 !== 0) continue;
  const f: Frame = sim.frame();
  const t = sim.plantT();
  if (t < 0.6 || t > 0.9) continue;
  const j = buildRig(f).j;
  const above = f.poleAbove ?? 0;
  const dx = f.poleHand.x - f.tip.x;
  const dy = f.poleHand.y - f.tip.y;
  const ns = Math.hypot(dx, dy) || 1;
  const ex = f.poleHand.x + (dx / ns) * above;
  const ey = f.poleHand.y + (dy / ns) * above;
  const vx = ex - f.poleHand.x;
  const vy = ey - f.poleHand.y;
  const tt = Math.max(0, Math.min(1, ((j.head.x - f.poleHand.x) * vx + (j.head.y - f.poleHand.y) * vy) / (vx * vx + vy * vy || 1)));
  const d = Math.hypot(j.head.x - (f.poleHand.x + vx * tt), j.head.y - (f.poleHand.y + vy * tt));
  console.log(
    `t ${f.time.toFixed(3)} plantT ${t.toFixed(3)} above ${above.toFixed(3)} | hand ${f.poleHand.x.toFixed(3)},${f.poleHand.y.toFixed(3)} | head ${j.head.x.toFixed(3)},${j.head.y.toFixed(3)} | shN ${j.shoulderN.x.toFixed(3)},${j.shoulderN.y.toFixed(3)} chord ${Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y).toFixed(3)} | stubHead ${d.toFixed(3)}`,
  );
}
