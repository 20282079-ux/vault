// W.111 probe: the land pose, both arms, every 0.05 s.
import { VaultSim, C, foamTopAt } from '../src/sim';
import { buildRig } from '../src/rig';

type V = { x: number; y: number };
const DT = 1 / 240;
const d = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y);
const side = (s: V, e: V, h: V) => {
  const cx = h.x - s.x, cy = h.y - s.y;
  const l = Math.hypot(cx, cy) || 1;
  return (cx * (e.y - s.y) - cy * (e.x - s.x)) / l;
};
const bend = (s: V, e: V, h: V) => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
sim.onStrideCycle = null;
let swing = false, turn = false;
let prev: { n: V; f: V; dn?: V; df?: V } | undefined;
const dir = (e: V, s: V): V => { const dx = e.x - s.x, dy = e.y - s.y, l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
let lastMark = -1;
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  if (sim.stage === 'land') {
    const f = sim.frame();
    const j = buildRig(f, prev).j;
    prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
    const mark = Math.floor(sim.landT / 0.05 + 1e-6);
    if (mark !== lastMark && sim.landT <= 0.70) {
      lastMark = mark;
      const ftN = foamTopAt(j.elbowN.x, f.matDent, f.root.x);
      const ftF = foamTopAt(j.elbowF.x, f.matDent, f.root.x);
      console.log(
        `t ${sim.landT.toFixed(3)}  N sh(${j.shoulderN.x.toFixed(2)},${j.shoulderN.y.toFixed(3)}) el(${j.elbowN.x.toFixed(2)},${j.elbowN.y.toFixed(3)}) ha(${j.handN.x.toFixed(2)},${j.handN.y.toFixed(3)})  ` +
        `F sh(${j.shoulderF.x.toFixed(2)},${j.shoulderF.y.toFixed(3)}) el(${j.elbowF.x.toFixed(2)},${j.elbowF.y.toFixed(3)}) ha(${j.handF.x.toFixed(2)},${j.handF.y.toFixed(3)})  ` +
        `foam ${ftN.toFixed(3)}/${ftF.toFixed(3)}  side ${side(j.shoulderN, j.elbowN, j.handN).toFixed(3)}/${side(j.shoulderF, j.elbowF, j.handF).toFixed(3)}  ` +
        `bend ${bend(j.shoulderN, j.elbowN, j.handN).toFixed(0)}/${bend(j.shoulderF, j.elbowF, j.handF).toFixed(0)}  ` +
        `fwd ${(j.handN.x - j.shoulderN.x).toFixed(2)}/${(j.handF.x - j.shoulderF.x).toFixed(2)}  gap ${d(j.handN, j.handF).toFixed(2)}`,
      );
    }
  }
  if (sim.stage === 'done') break;
  sim.step(DT);
}
