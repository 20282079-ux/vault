// W.279 run gait analysis: per drawn run frame print leg state, angles, steps.
import { VaultSim, type Frame } from '../src/sim';
import { buildRig, type Joints } from '../src/rig';

type V = { x: number; y: number };
const D = (p: V, q: V): number => Math.hypot(p.x - q.x, p.y - q.y);
const ang = (a: V, b: V, c: V): number => {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const d = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / d))) * 180 / Math.PI;
};
const dirOf = (a: V, b: V): V => { const dx = a.x - b.x, dy = a.y - b.y; const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let prev: { n: V; f: V; dn?: V; df?: V } | undefined;
const rows: { f: number; t: number; j: Joints; f0: Frame; pt: number; cyc: number; pn: number; pf: number }[] = [];
let k = 0;
while (sim.stage === 'run') {
  sim.step(1 / 240);
  k++;
  if (k % 4 !== 0) continue;
  if (sim.stage !== 'run') break;
  const f0 = sim.frame();
  const rig = buildRig(f0, prev);
  const j = rig.j;
  prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
  const cyc = (sim as unknown as { gaitCycle(): number }).gaitCycle();
  rows.push({ f: rows.length, t: f0.time, j, f0, pt: sim.plantT(), cyc, pn: ((cyc % 1) + 1) % 1, pf: (((cyc + 0.5) % 1) + 1) % 1 });
}
const a0 = Number(process.env.A0 ?? 0), a1 = Number(process.env.A1 ?? rows.length - 1);
const mode = process.env.MODE ?? 'run';
if (mode === 'run') {
  // foot pitch printed below
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const p = i ? rows[i - 1].j : r.j;
    const j = r.j;
    const thN = Math.atan2(j.kneeN.x - j.hipN.x, j.hipN.y - j.kneeN.y) * 180 / Math.PI;
    const thF = Math.atan2(j.kneeF.x - j.hipF.x, j.hipF.y - j.kneeF.y) * 180 / Math.PI;
    if (r.f < a0 || r.f > a1) continue;
    console.log(
      `f${String(r.f).padStart(3)} t${r.t.toFixed(3)} pt${r.pt.toFixed(2)} cyc${r.cyc.toFixed(2)} pN${r.pn.toFixed(2)} pF${r.pf.toFixed(2)}` +
      ` plN${r.f0.footNear?.planted ? 1 : 0} plF${r.f0.footFar?.planted ? 1 : 0}` +
      ` | thN ${thN.toFixed(0).padStart(4)} knN ${ang(j.hipN, j.kneeN, j.ankleN).toFixed(0).padStart(3)} aNy ${j.ankleN.y.toFixed(2)} tNy ${j.toeN.y.toFixed(2)}` +
      ` | thF ${thF.toFixed(0).padStart(4)} knF ${ang(j.hipF, j.kneeF, j.ankleF).toFixed(0).padStart(3)} aFy ${j.ankleF.y.toFixed(2)} tFy ${j.toeF.y.toFixed(2)}` +
      ` | st kN ${D(j.kneeN, p.kneeN).toFixed(3)} kF ${D(j.kneeF, p.kneeF).toFixed(3)} tN ${D(j.toeN, p.toeN).toFixed(3)} tF ${D(j.toeF, p.toeF).toFixed(3)} | angF ${(r.f0.footFar?.ang!==undefined?(r.f0.footFar.ang*180/Math.PI).toFixed(0):'-')} angN ${(r.f0.footNear?.ang!==undefined?(r.f0.footNear.ang*180/Math.PI).toFixed(0):'-')}`
    );
  }
} else if (mode === 'dbg') {
  for (const r of rows) {
    if (r.f < a0 || r.f > a1) continue;
    const f: any = r.f0;
    const j = r.j;
    const ang=(h:V,k:V)=> (Math.atan2(k.x-h.x,h.y-k.y)*180/Math.PI).toFixed(1);
    console.log(`f${r.f} pN${r.pn.toFixed(2)} pt${r.pt.toFixed(2)} thRig ${ang(j.hipN,j.kneeN)} thF ${ang(j.hipF,j.kneeF)} stepK F${D(j.kneeF, r.f>0?rows[r.f-1].j.kneeF:j.kneeF).toFixed(3)} | legKneeNear ${f.legKneeNear?ang(j.hipN,f.legKneeNear):'-'} legAnkleNear ${f.legAnkleNear?JSON.stringify([+f.legAnkleNear.x.toFixed(2),+f.legAnkleNear.y.toFixed(2)]):'-'} footNear ${f.footNear?JSON.stringify([+f.footNear.x.toFixed(2),+f.footNear.y.toFixed(2),f.footNear.planted]):'-'} | rigAnkle ${JSON.stringify([+j.ankleN.x.toFixed(2),+j.ankleN.y.toFixed(2)])} rigKnee ${JSON.stringify([+j.kneeN.x.toFixed(2),+j.kneeN.y.toFixed(2)])} rigHip ${JSON.stringify([+j.hipN.x.toFixed(2),+j.hipN.y.toFixed(2)])} legKneeN ${f.legKneeNear?JSON.stringify([+f.legKneeNear.x.toFixed(2),+f.legKneeNear.y.toFixed(2)]):'-'} | footFar ${f.footFar?JSON.stringify([+f.footFar.x.toFixed(2),+f.footFar.y.toFixed(2),f.footFar.planted]):'-'} rigHipF ${JSON.stringify([+j.hipF.x.toFixed(2),+j.hipF.y.toFixed(2)])} rigKneeF ${JSON.stringify([+j.kneeF.x.toFixed(2),+j.kneeF.y.toFixed(2)])} rigAnkleF ${JSON.stringify([+j.ankleF.x.toFixed(2),+j.ankleF.y.toFixed(2)])}`);
  }
} else if (mode === 'seam') {
  // pole rows require continuing the sim; just print last run f280.. and first pole via readVault-like loop
  console.log('use probe278 DUMP for seam');
}
