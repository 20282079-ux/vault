import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
import * as C from '../src/const';

const sim = new VaultSim() as any;
sim.reset(); sim.auto = true; sim.runQ = 1; sim.plantQ = 1;
let n = 0, lastAir: any = null, firstLand: any = null, upY = 0, upAt = '';
const mat: any[] = [];
while (sim.stage !== 'done' && n++ < 5000) {
  sim.step(1 / 120);
  if (sim.stage === 'pole') {
    if (!sim.autoSwing && sim.stageTime >= 0.4) { sim.autoSwing = 1; sim.swingQ = 1; sim.swing(); }
    if (!sim.autoTurn && sim.stageTime >= 1.0) { sim.autoTurn = 1; sim.turnQ = 1; sim.turn(); }
  }
  const f = sim.frame(); const r = buildRig(f);
  const rec = { stage: sim.stage, t: sim.stage === 'land' ? sim.landT : sim.airTime, up: { ...f.up }, j: r.j };
  if (sim.stage === 'air') { lastAir = rec; if (Math.abs(f.up.y) > upY) { upY = Math.abs(f.up.y); upAt = `air@${sim.airTime.toFixed(2)}`; } }
  if (sim.stage === 'land') { if (!firstLand) firstLand = rec; mat.push(rec); }
}
const fmt = (r: any) => `head ${(r.j.head.x - r.j.pelvis.x).toFixed(2)} toe ${((r.j.toeN.x + r.j.toeF.x) / 2 - r.j.pelvis.x).toFixed(2)} up (${r.up.x.toFixed(2)},${r.up.y.toFixed(2)}) lowest ${Math.min(r.j.pelvis.y, r.j.head.y, r.j.kneeN.y, r.j.ankleN.y).toFixed(2)}`;
console.log('LAST AIR   ', fmt(lastAir));
console.log('FIRST LAND ', fmt(firstLand));
// torso capsule vs legs across every mat frame
function segD(a: any, b: any, p: any) { const dx=b.x-a.x, dy=b.y-a.y, l2=dx*dx+dy*dy||1; const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l2)); return Math.hypot(p.x-(a.x+dx*t), p.y-(a.y+dy*t)); }
let worst = 9, worstAt = '';
for (const r of mat) {
  const caps = [[r.j.pelvis, r.j.chest, 0.11], [r.j.chest, r.j.neck, 0.09], [r.j.neck, r.j.head, 0.112]];
  for (const [hip, knee, ankle] of [[r.j.hipN, r.j.kneeN, r.j.ankleN], [r.j.hipF, r.j.kneeF, r.j.ankleF]] as any) {
    const pts: any[] = [];
    for (const t of [0.2, 0.45, 0.7, 1]) pts.push({ x: hip.x + (knee.x-hip.x)*t, y: hip.y + (knee.y-hip.y)*t });
    for (const t of [0.33, 0.66, 1]) pts.push({ x: knee.x + (ankle.x-knee.x)*t, y: knee.y + (ankle.y-knee.y)*t });
    for (const p of pts) for (const [c, d, rr] of caps as any) { const g = segD(c, d, p) - rr - 0.062; if (g < worst) { worst = g; worstAt = `land@${r.t.toFixed(2)}`; } }
  }
}
console.log('WORST LEG-vs-TORSO', worst.toFixed(3), worstAt);
// upright on the mat?
let upMat = 0, upMatAt = '';
for (const r of mat) { if (Math.abs(r.up.y) > 0.94 && r.t > 0.05) { upMat++; if (!upMatAt) upMatAt = `land@${r.t.toFixed(2)}`; } }
console.log('UPRIGHT MAT FRAMES', upMat, upMatAt);
console.log('MAT up.y at 0.00/0.05/0.10/0.20/0.30/0.50:', [0,0.05,0.10,0.20,0.30,0.50].map(q => { const r = mat.find((x:any)=>Math.abs(x.t-q)<0.006); return r ? r.up.y.toFixed(2) : '-'; }).join(' '));
console.log('worst |up.y| in air', upY.toFixed(2), upAt);
