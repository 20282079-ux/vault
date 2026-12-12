// W.147: THE DRAWN POLE LENGTH, stage by stage.
// The renderer strokes `polePath(tip, hand, bend)` (the box end to the top hand,
// along the bend) and then `poleAbove` past the hand. Measuring the chord alone
// reads 2 cm short whenever the pole is bent; this measures the stroked length.
import { VaultSim, C } from '../src/sim';
import { polePath } from '../src/pole';

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const dt = 1 / 240;
let swingDone = false;
let turnDone = false;
const by: Record<string, { min: number; max: number }> = {};
while (sim.time < 12) {
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) { swingDone = true; sim.swing(); }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) { turnDone = true; sim.turn(); }
  }
  sim.step(dt);
  const f = sim.frame();
  const len = polePath(f.tip, f.poleHand, Math.max(0, f.bend), 26).len + (f.poleAbove ?? C.POLE_ABOVE);
  const b = by[f.stage] ?? { min: 1e9, max: -1e9 };
  b.min = Math.min(b.min, len);
  b.max = Math.max(b.max, len);
  by[f.stage] = b;
  if (sim.stage === 'done' && sim.stageTime > 0.5) break;
}
for (const [k, v] of Object.entries(by)) console.log(`${k.padEnd(5)} ${v.min.toFixed(3)} .. ${v.max.toFixed(3)} m`);
console.log(`GRIP ${C.GRIP} + POLE_ABOVE ${C.POLE_ABOVE} = ${(C.GRIP + C.POLE_ABOVE).toFixed(3)}`);
