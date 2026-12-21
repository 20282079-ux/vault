import { VaultSim, C } from '../src/sim';
import { buildRig, resetDrawLimit, HEAD_TUNE, HEAD_SOLVE_TRACE } from '../src/rig';
const DT = 1 / 240;
HEAD_TUNE.auth = false;
HEAD_TUNE.cap = 0;
resetDrawLimit();
const sim = new VaultSim() as any;
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swung = false, turned = false, lastTick = -1;
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  }
  sim.step(DT);
  const f = sim.frame();
  if (sim.stage === 'air' || sim.stage === 'done' || sim.stage === 'land') break;
  buildRig(f);
}
let mDl = 0, mPh = 0, mN = 0, mO = 0, atDl = 0, atPh = 0;
for (let i = 1; i < HEAD_SOLVE_TRACE.length; i++) {
  const a = HEAD_SOLVE_TRACE[i - 1], b = HEAD_SOLVE_TRACE[i];
  const ddl = Math.abs(b.dl - a.dl), dph = Math.abs(b.ph - a.ph);
  if (ddl > mDl) { mDl = ddl; atDl = b.tp; }
  if (dph > mPh) { mPh = dph; atPh = b.tp; }
  mN = Math.max(mN, Math.hypot(b.nx - a.nx, b.ny - a.ny));
  mO = Math.max(mO, Math.hypot(b.ox - a.ox, b.oy - a.oy));
}
console.log(`rows ${HEAD_SOLVE_TRACE.length}; max |dl| step ${mDl.toFixed(4)} rad at ${atDl.toFixed(3)}; max |ph| step ${mPh.toFixed(4)} rad at ${atPh.toFixed(3)}; max neck step ${mN.toFixed(4)} m; max head step ${mO.toFixed(4)} m`);
