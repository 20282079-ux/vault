// W.176: sweep the head's draw offsets in the pole stage against headcheck's
// four clear facts. Sets the runtime knobs, so the tree can reproduce every row.
//
//   npx tsx tools/w176head.ts
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
type V = { x: number; y: number };
const segD = (p: V, a: V, b: V): number => {
  const vx = b.x - a.x, vy = b.y - a.y;
  const tt = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(p.x - (a.x + vx * tt), p.y - (a.y + vy * tt));
};

const run = (upExtra: number, fwdExtra: number): { hh: number; tor: number; sh: number; arm: number } => {
  (C as Record<string, number>).RUN_POLE_HEAD_UP = upExtra;
  (C as Record<string, number>).RUN_POLE_HEAD_FWD = fwdExtra;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let hh = 99, tor = 99, sh = 99, arm = 99;
  while (sim.time < 14) {
    if (sim.stage === 'pole') {
      if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
      if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
    }
    sim.step(DT);
    const f: Frame = sim.frame();
    if (sim.stage !== 'pole') { if (sim.stage === 'air') break; continue; }
    const j = buildRig(f).j;
    const head = j.head;
    const mid = { x: (j.shoulderN.x + j.shoulderF.x) / 2, y: (j.shoulderN.y + j.shoulderF.y) / 2 };
    hh = Math.min(hh, Math.hypot(j.handN.x - head.x, j.handN.y - head.y), Math.hypot(j.handF.x - head.x, j.handF.y - head.y));
    tor = Math.min(tor, segD(head, j.pelvis, j.chest), segD(head, j.chest, mid));
    sh = Math.min(sh, Math.hypot(head.x - j.shoulderN.x, head.y - j.shoulderN.y), Math.hypot(head.x - j.shoulderF.x, head.y - j.shoulderF.y));
    arm = Math.min(arm, segD(head, j.shoulderN, j.elbowN), segD(head, j.elbowN, j.handN), segD(head, j.shoulderF, j.elbowF), segD(head, j.elbowF, j.handF));
  }
  return { hh, tor, sh, arm };
};

console.log(' headUp  headFwd | hand-head  torso  shoulder  arm   (want 0.26 / 0.14 / 0.06 / 0.01)');
for (const up of [0.08, 0.1, 0.12, 0.14, 0.16])
  for (const fwd of [0]) {
    const r = run(up, fwd);
    const ok = r.hh >= 0.26 && r.tor >= 0.14 && r.sh >= 0.06 && r.arm >= 0.01;
    console.log(`  ${up.toFixed(2)}    ${fwd.toFixed(2)}  |  ${r.hh.toFixed(3)}   ${r.tor.toFixed(3)}   ${r.sh.toFixed(3)}   ${r.arm.toFixed(3)}  ${ok ? 'CLEAR' : ''}`);
  }
