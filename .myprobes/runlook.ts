
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let i = 0; const rows: string[] = []; let t0 = 2.50; let prevX: number|null = null; let prevT = 0;
function deg(k:any, h:any){ const dx = k.x-h.x, dy = k.y-h.y; return Math.atan2(dx, -dy)*180/Math.PI; }
function flex(hip:any,knee:any,ank:any){
  const a = Math.atan2(knee.x-hip.x, -(knee.y-hip.y));
  const b = Math.atan2(ank.x-knee.x, -(ank.y-knee.y));
  return Math.abs((b-a))*180/Math.PI;
}
while (sim.stage === 'run' && i++ < 240*20) {
  if (sim.stageTime >= t0) {
    const f = sim.frame(); const r = buildRig(f); const j: any = r.j;
    const vx = prevX===null?0:(j.pelvis.x-prevX)/(sim.stageTime-prevT); prevX=j.pelvis.x; prevT=sim.stageTime;
    const trunk = Math.atan2(j.chest.x-j.pelvis.x, j.chest.y-j.pelvis.y)*180/Math.PI;
    rows.push([sim.stageTime.toFixed(3), j.pelvis.y.toFixed(3), trunk.toFixed(1), vx.toFixed(2),
      deg(j.kneeN,j.hipN).toFixed(0), flex(j.hipN,j.kneeN,j.ankleN).toFixed(0),
      deg(j.kneeF,j.hipF).toFixed(0), flex(j.hipF,j.kneeF,j.ankleF).toFixed(0),
      j.ankleN.y.toFixed(3), j.toeN.y.toFixed(3), j.ankleF.y.toFixed(3), j.toeF.y.toFixed(3),
      (j.head.x-j.pelvis.x).toFixed(3)].join('\t'));
    t0 += 1/60;
  }
  sim.step(1/240);
}
console.log('t\tpelvisY\ttrunkLean\tvx\tthighN\tkneeNflex\tthighF\tkneeFflex\tanN\ttoeN\tanF\ttoeF\theadX-pelvisX');
console.log(rows.join('\n'));
