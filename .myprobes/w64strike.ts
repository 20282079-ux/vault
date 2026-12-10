import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; let prevN = false, prevF = false; const rows: string[] = [];
const D = 180 / Math.PI;
const flex = (h: any, k: any, a: any) => Math.abs(Math.atan2(a.x - k.x, -(a.y - k.y)) - Math.atan2(k.x - h.x, -(k.y - h.y))) * D;
while (sim.stage === 'run' && i++ < 240 * 20) {
  const f: any = sim.frame(); const j: any = buildRig(f).j;
  const nOn = f.footNear.planted, fOn = f.footFar.planted;
  if (nOn && !prevN) rows.push(`N t=${sim.stageTime.toFixed(3)} hip ${j.pelvis.x.toFixed(3)} ${j.hipN.y.toFixed(3)} ank ${j.ankleN.x.toFixed(3)} ${j.ankleN.y.toFixed(3)} chord ${Math.hypot(j.ankleN.x-j.hipN.x, j.ankleN.y-j.hipN.y).toFixed(3)} ahead ${(j.ankleN.x-j.hipN.x).toFixed(3)} flex ${flex(j.hipN,j.kneeN,j.ankleN).toFixed(0)} thigh ${(Math.atan2(j.kneeN.x-j.hipN.x, -(j.kneeN.y-j.hipN.y))*D).toFixed(0)} tgt ${f.footNear.x.toFixed(3)}`);
  if (fOn && !prevF) rows.push(`F t=${sim.stageTime.toFixed(3)} hip ${j.pelvis.x.toFixed(3)} ${j.hipF.y.toFixed(3)} ank ${j.ankleF.x.toFixed(3)} ${j.ankleF.y.toFixed(3)} chord ${Math.hypot(j.ankleF.x-j.hipF.x, j.ankleF.y-j.hipF.y).toFixed(3)} ahead ${(j.ankleF.x-j.hipF.x).toFixed(3)} flex ${flex(j.hipF,j.kneeF,j.ankleF).toFixed(0)} thigh ${(Math.atan2(j.kneeF.x-j.hipF.x, -(j.kneeF.y-j.hipF.y))*D).toFixed(0)} tgt ${f.footFar.x.toFixed(3)}`);
  prevN = nOn; prevF = fOn;
  sim.step(1 / 240);
}
console.log(rows.join('\n'));
