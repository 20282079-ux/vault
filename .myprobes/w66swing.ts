import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const D = 180 / Math.PI;
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; const rows: string[] = [];
const flex = (h: any, k: any, a: any) => Math.abs(Math.atan2(a.x - k.x, -(a.y - k.y)) - Math.atan2(k.x - h.x, -(k.y - h.y))) * D;
let prevN = false, prevF = false;
const track: Record<string, { t: number; hipY: number; heelY: number; heelDx: number; thigh: number; flex: number }[]> = { N: [], F: [] };
while (sim.stage === 'run' && i++ < 240 * 20) {
  const f: any = sim.frame(); const j: any = buildRig(f).j;
  const nOn = f.footNear.planted, fOn = f.footFar.planted;
  if (nOn && !prevN) track.N.push({ t: sim.stageTime, hipY: j.hipN.y, heelY: j.ankleN.y, heelDx: j.ankleN.x - j.hipN.x, thigh: Math.atan2(j.kneeN.x - j.hipN.x, -(j.kneeN.y - j.hipN.y)) * D, flex: flex(j.hipN, j.kneeN, j.ankleN) });
  if (fOn && !prevF) track.F.push({ t: sim.stageTime, hipY: j.hipF.y, heelY: j.ankleF.y, heelDx: j.ankleF.x - j.hipF.x, thigh: Math.atan2(j.kneeF.x - j.hipF.x, -(j.kneeF.y - j.hipF.y)) * D, flex: flex(j.hipF, j.kneeF, j.ankleF) });
  prevN = nOn; prevF = fOn;
  sim.step(1 / 240);
}
// sample the drawn swing of the near leg between two of its contacts
const N = track.N;
for (let k = 0; k + 1 < N.length; k++) {
  const a = N[k].t, b = N[k + 1].t;
  const s2 = new VaultSim(); s2.reset(); s2.runQ = 1; s2.plantQ = 1;
  let j2 = 0;
  while (s2.stage === 'run' && j2++ < 240 * 20) {
    if (s2.stageTime >= a && s2.stageTime <= b) {
      const u = (s2.stageTime - a) / (b - a);
      if (Math.abs(u * 20 - Math.round(u * 20)) < 0.03) {
        const fr: any = s2.frame(); const jj: any = buildRig(fr).j;
        rows.push(`u ${u.toFixed(2)} thigh ${(Math.atan2(jj.kneeN.x - jj.hipN.x, -(jj.kneeN.y - jj.hipN.y)) * D).toFixed(0)} flex ${flex(jj.hipN, jj.kneeN, jj.ankleN).toFixed(0)} heelY ${jj.ankleN.y.toFixed(2)} hipY ${jj.hipN.y.toFixed(2)} heelBelowHip ${(jj.hipN.y - jj.ankleN.y).toFixed(2)} heelDx ${(jj.ankleN.x - jj.hipN.x).toFixed(2)}`);
      }
    }
    s2.step(1 / 240);
  }
  break;
}
console.log(rows.join('\n'));
