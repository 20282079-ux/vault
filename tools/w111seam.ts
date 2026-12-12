// W.111 seam probe: the near/far hand offsets from their shoulders across the
// air->land seam, drawn, with the per-frame step.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
type V = { x: number; y: number };
const dir = (e: V, s: V): V => {
  const dx = e.x - s.x; const dy = e.y - s.y; const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};
const sim = new VaultSim();
sim.reset(); sim.runQ = 1; sim.plantQ = 1; sim.onStrideCycle = null;
let swing = false, turn = false;
let prev: { n: V; f: V; dn?: V; df?: V } | undefined;
type Row = { t: number; stage: string; n: V; f: V; shN: V; shF: V; root: V; hNraw: V; hFraw: V };
const rows: Row[] = [];
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(DT);
  if (sim.stage === 'done') break;
  const fr = sim.frame();
  const j = buildRig(fr, prev).j;
  prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
  if (sim.time > 7.30 && sim.time < 7.47) {
    rows.push({ t: sim.time, stage: fr.stage, n: j.handN, f: j.handF, shN: j.shoulderN, shF: j.shoulderF, root: fr.root, hNraw: fr.handFreeNear ?? j.handN, hFraw: fr.handFreeFar ?? j.handF });
  }
  if (sim.time >= 7.47) break;
}
let worstN = { d: 0, t: 0 }, worstF = { d: 0, t: 0 };
for (let i = 1; i < rows.length; i++) {
  const dn = Math.hypot(rows[i].n.x - rows[i - 1].n.x, rows[i].n.y - rows[i - 1].n.y);
  const df = Math.hypot(rows[i].f.x - rows[i - 1].f.x, rows[i].f.y - rows[i - 1].f.y);
  if (dn > worstN.d) worstN = { d: dn, t: rows[i].t };
  if (df > worstF.d) worstF = { d: df, t: rows[i].t };
  console.log(`t ${rows[i].t.toFixed(4)} sim=${(sim as any).stage} ${rows[i].stage}  stepN ${dn.toFixed(3)} stepF ${df.toFixed(3)}  offN (${(rows[i].n.x - rows[i].shN.x).toFixed(3)},${(rows[i].n.y - rows[i].shN.y).toFixed(3)})  offF (${(rows[i].f.x - rows[i].shF.x).toFixed(3)},${(rows[i].f.y - rows[i].shF.y).toFixed(3)})`);
}
console.log(`worst stepN ${worstN.d.toFixed(3)} at ${worstN.t.toFixed(4)}  stepF ${worstF.d.toFixed(3)} at ${worstF.t.toFixed(4)}`);
const lastAir = rows.filter((r) => r.stage === 'air').slice(-1)[0];
const firstLand = rows.find((r) => r.stage === 'land');
if (lastAir && firstLand) {
  const oaN = { x: lastAir.n.x - lastAir.shN.x, y: lastAir.n.y - lastAir.shN.y };
  const olN = { x: firstLand.n.x - firstLand.shN.x, y: firstLand.n.y - firstLand.shN.y };
  const oaF = { x: lastAir.f.x - lastAir.shF.x, y: lastAir.f.y - lastAir.shF.y };
  const olF = { x: firstLand.f.x - firstLand.shF.x, y: firstLand.f.y - firstLand.shF.y };
  console.log(`seam near: air (${oaN.x.toFixed(3)},${oaN.y.toFixed(3)}) len ${Math.hypot(oaN.x, oaN.y).toFixed(3)} | land (${olN.x.toFixed(3)},${olN.y.toFixed(3)}) len ${Math.hypot(olN.x, olN.y).toFixed(3)} | dlen ${Math.abs(Math.hypot(oaN.x, oaN.y) - Math.hypot(olN.x, olN.y)).toFixed(3)} ddir ${Math.hypot(oaN.x / Math.hypot(oaN.x, oaN.y) - olN.x / Math.hypot(olN.x, olN.y), oaN.y / Math.hypot(oaN.x, oaN.y) - olN.y / Math.hypot(olN.x, olN.y)).toFixed(3)}`);
  console.log(`seam far:  air (${oaF.x.toFixed(3)},${oaF.y.toFixed(3)}) len ${Math.hypot(oaF.x, oaF.y).toFixed(3)} | land (${olF.x.toFixed(3)},${olF.y.toFixed(3)}) len ${Math.hypot(olF.x, olF.y).toFixed(3)} | dlen ${Math.abs(Math.hypot(oaF.x, oaF.y) - Math.hypot(olF.x, olF.y)).toFixed(3)} ddir ${Math.hypot(oaF.x / Math.hypot(oaF.x, oaF.y) - olF.x / Math.hypot(olF.x, olF.y), oaF.y / Math.hypot(oaF.x, oaF.y) - olF.y / Math.hypot(olF.x, olF.y)).toFixed(3)}`);
}
