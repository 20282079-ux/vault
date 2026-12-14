// W.156 probe: the three sequences the owner asked for.
//   A. the drawn hand at air 0.850-0.870 (the pole->grip hand-over)
//   B. the drawn root's vy and the CM's vy through the press, st 0.24-0.42
//   C. d, dTarget, phiDot and the hip's vy at st 0.96-1.12 (the release beat)
import { C, VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
let prevRoot: { x: number; y: number } | null = null;
let prevCm: { x: number; y: number } | null = null;
let prevHandN: { x: number; y: number } | null = null;
let prevHandF: { x: number; y: number } | null = null;
const out: string[] = [];
let n = 0;
while (sim.stage !== 'done' && n++ < 2000) {
  sim.step(DT);
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) {
      swing = true;
      sim.swing();
    }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) {
      turn = true;
      sim.turn();
    }
  }
  const f = sim.frame();
  const j = buildRig(f).j;
  const rootVy = prevRoot ? (f.root.y - prevRoot.y) / DT : 0;
  const cmVy = prevCm ? (sim.cm.y - prevCm.y) / DT : 0;
  const stepN = prevHandN ? Math.hypot(j.handN.x - prevHandN.x, j.handN.y - prevHandN.y) : 0;
  const stepF = prevHandF ? Math.hypot(j.handF.x - prevHandF.x, j.handF.y - prevHandF.y) : 0;
  if (f.stage === 'air' && f.phaseTime >= 0.84 && f.phaseTime <= 0.88) {
    const tN = f.handFreeNear ? ` tgtN (${f.handFreeNear.x.toFixed(3)},${f.handFreeNear.y.toFixed(3)})` : '';
    const tF = f.handFreeFar ? ` tgtF (${f.handFreeFar.x.toFixed(3)},${f.handFreeFar.y.toFixed(3)})` : '';
    out.push(`A2 air ${f.phaseTime.toFixed(4)} drawnN (${j.handN.x.toFixed(3)},${j.handN.y.toFixed(3)}) drawnF (${j.handF.x.toFixed(3)},${j.handF.y.toFixed(3)})${tN}${tF} stepF ${(stepF * 100).toFixed(2)} cm`);
  }
  if (f.stage === 'air' && f.phaseTime <= 0.02) {
    out.push(`A air ${f.phaseTime.toFixed(4)} handN (${j.handN.x.toFixed(3)},${j.handN.y.toFixed(3)}) handF (${j.handF.x.toFixed(3)},${j.handF.y.toFixed(3)}) stepN ${(stepN * 100).toFixed(2)} stepF ${(stepF * 100).toFixed(2)} cm`);
  }
  if (f.stage === 'pole' && f.phaseTime >= 0.24 && f.phaseTime <= 0.42) {
    out.push(`B st ${f.phaseTime.toFixed(4)} root vy ${rootVy.toFixed(2)} cm vy ${cmVy.toFixed(2)} up.y ${f.up.y.toFixed(4)}`);
  }
  if (f.stage === 'pole' && f.phaseTime >= 0.96 && f.phaseTime <= 1.12) {
    out.push(`C st ${f.phaseTime.toFixed(4)} d ${sim.d.toFixed(3)} dTarget ${sim.dTarget.toFixed(3)} phiDot ${sim.phiDot.toFixed(3)} phi ${sim.phi.toFixed(3)} root vy ${rootVy.toFixed(2)}`);
  }
  prevRoot = { ...f.root };
  prevCm = { ...sim.cm };
  prevHandN = { ...j.handN };
  prevHandF = { ...j.handF };
}
console.log(out.join('\n'));
