// W.281-head: far-arm draw order check (same rule as the W.277-c poleOrder gate).
// On every 60 Hz pole row, poleOrder picks whether the near or far arm is drawn
// over the head from depth; a change is allowed only when the arm covers
// <= POLE_ORDER_RAMP of the head disc. A row where an overlapping arm has the
// wrong order is a conflict; a conflict with coverage <= ramp is unblocked and
// must not occur (coverage > ramp is blocked by the no-pop ramp).
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig, resetDrawLimit, poleOrder, seedPoleOrder, POLE_ORDER_RAMP, type PoleOrderState } from '../src/rig';
const DT = 1 / 240;
let bad = 0;
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar; resetDrawLimit();
  const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, lastTick = -1, k = 0;
  const pst: PoleOrderState = { tick: -1, overN: false, overF: false };
  let overlapRows = 0, badFlips = 0, unblocked = 0;
  const flips: string[] = [], conflicts: string[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(DT); k++;
    if (sim.stage === 'air' || sim.stage === 'done' || sim.stage === 'land') break;
    const f: Frame = sim.frame();
    const rig = buildRig(f);
    if (sim.stage !== 'pole') { seedPoleOrder(pst, -1, rig.front); continue; }
    if (k % 4 !== 0) continue;
    const tk = Math.floor(f.phaseTime * 60 + 1e-6);
    if (tk === lastTick) continue; lastTick = tk;
    const ord = poleOrder(pst, tk, rig.j, rig.fwd, rig.front);
    const nOv = ord.gapN < 0, fOv = ord.gapF < 0;
    if (nOv || fOv) overlapRows++;
    if (ord.flipN || ord.flipF) {
      const which = ord.flipN ? `N cov ${ord.covN.toFixed(3)}` : `F cov ${ord.covF.toFixed(3)}`;
      flips.push(`${f.phaseTime.toFixed(4)} ${which}`);
      if ((ord.flipN && ord.covN > POLE_ORDER_RAMP) || (ord.flipF && ord.covF > POLE_ORDER_RAMP)) badFlips++;
    }
    if (nOv && ord.wantN !== ord.overN) {
      conflicts.push(`N ${f.phaseTime.toFixed(4)} cov ${ord.covN.toFixed(3)} gap ${ord.gapN.toFixed(3)}`);
      if (ord.covN <= POLE_ORDER_RAMP) unblocked++;
    }
    if (fOv && ord.wantF !== ord.overF) {
      conflicts.push(`F ${f.phaseTime.toFixed(4)} cov ${ord.covF.toFixed(3)} gap ${ord.gapF.toFixed(3)}`);
      if (ord.covF <= POLE_ORDER_RAMP) unblocked++;
    }
  }
  console.log(`bar ${bar.toFixed(2)}: overlap rows ${overlapRows}; flips ${flips.length} [${flips.join('; ')}]; conflicts ${conflicts.length} all blocked by ramp > ${POLE_ORDER_RAMP} m: ${unblocked === 0 ? 'yes' : 'NO'}`);
  for (const c of conflicts) console.log(`  conflict ${c}`);
  if (badFlips || unblocked) { bad += badFlips + unblocked; console.log(`  BAD flips over ramp ${badFlips}, unblocked conflicts ${unblocked}`); }
}
if (bad) { console.log(`=== ORDER FAIL (${bad})`); process.exitCode = 1; }
else console.log('=== ORDER PASS: every far/near arm order flip is on a row with coverage <= ramp, no unblocked wrong-order overlap');
