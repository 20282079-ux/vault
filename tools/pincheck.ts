// PASS W.36: the pinned-grip feasibility ledger.
//
// The hands are clamped to one shaft: both grips are FIXED points on the pole,
// the plant's own separation apart, and the shoulders have to reach them. This
// tool measures, per phase, how far the DRAWN body is from that, and where the
// body would have to sit (a root offset, trunk free) for both shoulders to be
// inside one arm of their grip. It is the pass/fail ledger for the pinned-grip
// rewrite: aim the rewrite at these offsets, not at the bar.
import { VaultSim, C } from '../src/sim';
import { buildRig, gripShoulders, L } from '../src/rig';
import { polePoint } from '../src/pole';

const arm = L.upperArm + L.foreArm;
const D = (r: number): number => (r * 180) / Math.PI;
const interior = (s: any, e: any, h: any): number =>
  D(Math.acos(Math.max(-1, Math.min(1, ((s.x - e.x) * (h.x - e.x) + (s.y - e.y) * (h.y - e.y)) / (Math.hypot(s.x - e.x, s.y - e.y) * Math.hypot(h.x - e.x, h.y - e.y))))));
const PHASES = ['plant', 'invert', 'press', 'release', 'crossing'] as const;
type Phase = (typeof PHASES)[number];

const sim: any = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
sim.onStrideCycle = null;
let prev: any;
let prevStage = '';
const rigOf = (f: any): any => {
  if (f.stage === 'run' && prevStage !== 'run') prev = undefined;
  prevStage = f.stage;
  const r: any = buildRig(f, prev);
  prev = { n: r.j.elbowN, f: r.j.elbowF };
  return r;
};
let swung = false;
let turned = false;
const got: Partial<Record<Phase, any>> = {};
while (sim.stage !== 'done') {
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  }
  const f = sim.frame();
  if (f.handTop) {
    const st = sim.stage;
    const t = sim.stageTime;
    let tag: Phase | '' = '';
    if (st === 'pole') tag = t < 0.12 ? 'plant' : t < 0.84 ? '' : t < 0.92 ? 'invert' : t > 0.95 ? 'crossing' : 'press';
    if (st === 'air' && t < 0.02) tag = 'release';
    if (tag && !got[tag]) {
      const j: any = rigOf(f).j;
      // The pinned grips: the top hand, and the plant's own separation down the
      // shaft from it.
      const u = 1 - 0.566 / C.GRIP;
      const seat = polePoint({ x: C.BOX_X, y: C.BOX_Y }, f.handTop, f.bend, u);
      // Grid search on the DRAWN root (the trunk's up/fwd held): find the
      // smallest root move that puts both shoulders inside the arm of their
      // grip. The trunk's own curl can absorb part of it in the rewrite; this
      // is the honest lower bound on the move.
      let best = { d: Infinity, x: 0, y: 0, span: Infinity };
      for (let dx = -1.2; dx <= 0.61; dx += 0.02) {
        for (let dy = -1.2; dy <= 0.61; dy += 0.02) {
          const d = Math.hypot(dx, dy);
          if (d >= best.d) continue;
          const root = { x: f.root.x + dx, y: f.root.y + dy };
          const sh = gripShoulders(root, f.up, f.fwd, 0.4, 0);
          const a = Math.hypot(sh.n.x - f.handTop.x, sh.n.y - f.handTop.y);
          const b = Math.hypot(sh.f.x - seat.x, sh.f.y - seat.y);
          if (Math.max(a, b) <= arm) best = { d, x: dx, y: dy, span: Math.max(a, b) };
        }
      }
      // the drawn body's perpendicular distance from the shaft's own line
      const di = { x: f.handTop.x - C.BOX_X, y: f.handTop.y - C.BOX_Y };
      const dl = Math.hypot(di.x, di.y) || 1;
      const nx = -di.y / dl, ny = di.x / dl;
      const b2s = Math.abs((f.root.x - C.BOX_X) * nx + (f.root.y - C.BOX_Y) * ny);
      const split = Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y);
      const off = Math.hypot(j.handF.x - seat.x, j.handF.y - seat.y);
      got[tag] = {
        split,
        off,
        top: interior(j.shoulderN, j.elbowN, j.handN),
        b2s,
        best,
      };
    }
  }
  sim.step(1 / 240);
}
console.log('phase      grip    hand-off-pole  topElbow   body-to-shaft  required root move (dx,dy)  max span');
for (const p of PHASES) {
  const r = got[p];
  if (!r) { console.log(`${p.padEnd(10)} -`); continue; }
  const bs = r.best.d === Infinity ? 'unreachable' : `(${r.best.x.toFixed(2)}, ${r.best.y.toFixed(2)})`;
  console.log(
    `${p.padEnd(10)} ${r.split.toFixed(3)}   ${(r.off * 100).toFixed(1)} cm${r.off > 0.02 ? ' !' : '  '}      ${r.top.toFixed(1)}    ${r.b2s.toFixed(3)}           ${bs.padEnd(22)} ${r.best.span === Infinity ? '-' : r.best.span.toFixed(3)}`,
  );
}
