import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; const rows: string[] = []; let prevN = false, t0 = -1;
const D = 180 / Math.PI;
const chord = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);
const flex = (h: any, k: any, a: any) => Math.abs(Math.atan2(a.x - k.x, -(a.y - k.y)) - Math.atan2(k.x - h.x, -(k.y - h.y))) * D;
while (sim.stage === 'run' && i++ < 240 * 20) {
  const f: any = sim.frame(); const j: any = buildRig(f).j;
  const on = f.footNear.planted;
  if (on && !prevN) {
    t0 = sim.stageTime;
    rows.push(`TOUCH t=${sim.stageTime.toFixed(3)} hipY ${j.hipN.y.toFixed(3)} ankY ${j.ankleN.y.toFixed(3)} ahead ${(j.ankleN.x-j.hipN.x).toFixed(3)} chord ${chord(j.hipN,j.ankleN).toFixed(3)} flex ${flex(j.hipN,j.kneeN,j.ankleN).toFixed(0)} thigh ${(Math.atan2(j.kneeN.x-j.hipN.x, -(j.kneeN.y-j.hipN.y))*D).toFixed(0)}`);
  }
  if (on && t0 > 0 && sim.stageTime - t0 > 0.03 && sim.stageTime - t0 < 0.045) {
    rows.push(`MID   t=${sim.stageTime.toFixed(3)} hipY ${j.hipN.y.toFixed(3)} ankY ${j.ankleN.y.toFixed(3)} ahead ${(j.ankleN.x-j.hipN.x).toFixed(3)} chord ${chord(j.hipN,j.ankleN).toFixed(3)} flex ${flex(j.hipN,j.kneeN,j.ankleN).toFixed(0)}`);
  }
  if (!on && prevN && t0 > 0) {
    t0 = -1;
    rows.push(`END   t=${sim.stageTime.toFixed(3)} hipY ${j.hipN.y.toFixed(3)} ankY ${j.ankleN.y.toFixed(3)} behind ${(j.hipN.x-j.ankleN.x).toFixed(3)} chord ${chord(j.hipN,j.ankleN).toFixed(3)} flex ${flex(j.hipN,j.kneeN,j.ankleN).toFixed(0)}`);
  }
  prevN = on;
  sim.step(1 / 240);
}
console.log(rows.filter((_,k)=>k>6&&k<70).join('\n'));
