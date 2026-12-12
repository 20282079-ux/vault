// W.119j diagnostic: the 240 Hz frames inside the 0.50-0.55 blend.
import { C, VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
import { landPose, lastAirSeam, freeTriple50 } from '../src/landpose';

type V = { x: number; y: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: V): number => Math.hypot(a.x, a.y) || 1;
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
const angle = (a: V, b: V, c: V): number => {
  const u = sub(a, b), v = sub(c, b);
  return (Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (len(u) * len(v))))) * 180) / Math.PI;
};
const sim = new VaultSim();
sim.reset(); sim.runQ = 1; sim.plantQ = 1; sim.onStrideCycle = null;
let swing = false, turn = false, prev: any;
const airJoints: any[] = [];
const DT = 1 / 240;
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(DT);
  if (sim.stage === 'done') break;
  const fr = sim.frame();
  const j = buildRig(fr, prev).j;
  if (fr.stage === 'air') airJoints.push(j);
  prev = { n: j.elbowN, f: j.elbowF, dn: { x: 0, y: 0 }, df: { x: 0, y: 0 } };
}
const seam = lastAirSeam()!;
{
  // W.119n: is the 26.8 deg/frame the air's own rotation? world directions of
  // the drawn shoulderF bone (chest->shoulderF) and chest bone (pelvis->chest).
  const dir = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.atan2(b.y - a.y, b.x - a.x);
  const wrap = (x: number): number => Math.atan2(Math.sin(x), Math.cos(x));
  const pts: { air: boolean; sh: number; ch: number }[] = [];
  for (const j of airJoints.slice(-8)) pts.push({ air: true, sh: dir(j.chest, j.shoulderF), ch: dir(j.pelvis, j.chest) });
  for (let i = 0; i <= 7; i++) {
    const j = landPose(i / 240, seam).joints!;
    pts.push({ air: false, sh: dir(j.chest, j.shoulderF), ch: dir(j.pelvis, j.chest) });
  }
  console.log('\nseam check: drawn world directions, deg, 240 Hz');
  console.log('  frame        shoulderF    chest    sh step  ch step');
  let prev: { sh: number; ch: number } | null = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const sh = (p.sh * 180) / Math.PI, ch = (p.ch * 180) / Math.PI;
    const ds = prev ? (wrap(p.sh - prev.sh) * 180) / Math.PI : 0;
    const dc = prev ? (wrap(p.ch - prev.ch) * 180) / Math.PI : 0;
    console.log(`  ${p.air ? 'air ' : 'land'} ${p.air ? `${airJoints.length - pts.slice(0, i).filter((q) => q.air).length}` : `${i - 8}`}  ${sh.toFixed(2).padStart(8)}  ${ch.toFixed(2).padStart(8)}  ${ds.toFixed(2).padStart(7)}  ${dc.toFixed(2).padStart(7)}`);
    prev = { sh: p.sh, ch: p.ch };
  }
}
{
  const tri = freeTriple50(seam);
  const dg = (r: number): string => ((r * 180) / Math.PI).toFixed(1);
  const pt = (p: { x: number; y: number }): string => `(${p.x.toFixed(3)}, ${p.y.toFixed(3)})`;
  if (tri) {
    for (const [k, name] of [['absN', 'near'], ['absF', 'far']] as const) {
      const a = tri[k];
      const r = k === 'absN' ? tri.restN : tri.restF;
      console.log(`${name} keys: ` + a.map((q) => `t${q.t} u${dg(q.u)} f${dg(q.f)}`).join(' | ') + `; rest sh ${pt(r.sh)} el ${pt(r.el)} ha ${pt(r.ha)}`);
    }
  }
}
{
  // W.119p: hand target vs drawn y at three land times, both hands.
  const sm = (k: number): number => { const x = Math.max(0, Math.min(1, k)); return x * x * (3 - 2 * x); };
  const padHandY = (x: number): number => seam.padAt(x, seam.root.x) + 0.048 + 0.016;
  const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
  for (const t of [0.1, 0.3, 0.5]) {
    const j = landPose(t, seam).joints!;
    const s = seam.joints, c = seam.contacts, kH = sm(t / 0.083);
    const xN = lerp(s.handN.x, c.nearHandX, kH);
    const xF = lerp(s.handF.x, c.farHandX, kH);
    console.log(`t ${t.toFixed(3)} near: xN ${xN.toFixed(3)} padHandY ${padHandY(xN).toFixed(3)} handNY ${padHandY(xN).toFixed(3)} drawn ${j.handN.y.toFixed(3)} branch ${t <= 0.5 ? 'IK' : 'FREE'}`);
    console.log(`t ${t.toFixed(3)} far : xF ${xF.toFixed(3)} padHandY ${padHandY(xF).toFixed(3)} handFY ${padHandY(xF).toFixed(3)} drawn ${j.handF.y.toFixed(3)} branch ${t <= 0.5 ? 'IK' : 'FREE'}`);
  }
}
console.log('\nangles 0.000-0.050 at 240 Hz');
for (let i = 0; i <= 12; i++) {
  const t = i / 240;
  const a = landPose(t, seam).angles;
  console.log(`  ${t.toFixed(4)}  shN ${a.shoulderN.toFixed(2)}  elN ${a.elbowN.toFixed(2)}  shF ${a.shoulderF.toFixed(2)}  elF ${a.elbowF.toFixed(2)}`);
}
for (const h of ['F', 'N'] as const) {
  console.log(`\n${h === 'F' ? 'far' : 'near'} arm, 240 Hz inside the blend`);
  console.log('   t     upper   elbow   hand  |  drawn elbow (x,y)        drawn hand (x,y)          elbow deg');
  for (const t of [0.4958, 0.5, 0.5042, 0.5083]) {
    const p = landPose(t, seam);
    const j = p.joints!;
    const a = p.angles;
    const sh = h === 'F' ? j.shoulderF : j.shoulderN;
    const el = h === 'F' ? j.elbowF : j.elbowN;
    const ha = h === 'F' ? j.handF : j.handN;
    const aUp = h === 'F' ? a.shoulderF : a.shoulderN;
    const aEl = h === 'F' ? a.elbowF : a.elbowN;
    const aHa = h === 'F' ? a.handF : a.handN;
    console.log(
      `  ${t.toFixed(4)}  ${aUp.toFixed(3)}  ${aEl.toFixed(3)}  ${aHa.toFixed(3)}  |  (${el.x.toFixed(3)}, ${el.y.toFixed(3)})  (${ha.x.toFixed(3)}, ${ha.y.toFixed(3)})  ${angle(sh, el, ha).toFixed(2)}`,
    );
  }
}
