// W.111: seamarm's walk verbatim, then variants, to find why its vault plants
// with the pelvis at x -3.02 and lands at 5.27 instead of 3.62.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

type Vec = { x: number; y: number };
const DT = 1 / 240;
const dirOf = (a: Vec, b: Vec): Vec => {
  const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
};

const variant = (tag: string, opts: { q?: boolean; stride?: boolean; stepFirst?: boolean; rig?: boolean }) => {
  const sim = new VaultSim();
  sim.reset();
  if (opts.q) {
    sim.runQ = 1;
    sim.plantQ = 1;
  }
  if (opts.stride) sim.onStrideCycle = null;
  let prev: { n: Vec; f: Vec; dn?: Vec; df?: Vec } | undefined;
  let prevStage: string | undefined;
  let swung = false;
  let turned = false;
  let seamP: Vec | null = null;
  let landP: Vec | null = null;
  let landT = -1;
  for (let g = 0; g < 60 * 240; g++) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    if (opts.stepFirst) sim.step(DT);
    const f = sim.frame();
    if (f.stage === 'run' && prevStage !== 'run') prev = undefined;
    prevStage = f.stage;
    let j: { pelvis: Vec } & Record<string, unknown>;
    if (opts.rig === false) {
      j = { pelvis: { x: sim.stage === 'land' ? sim.time : 0, y: 0 } } as unknown as { pelvis: Vec } & Record<string, unknown>;
    } else {
      const jj = buildRig(f, prev).j;
      j = jj as unknown as { pelvis: Vec } & Record<string, unknown>;
      prev = { n: jj.elbowN, f: jj.elbowF, dn: dirOf(jj.elbowN, jj.shoulderN), df: dirOf(jj.elbowF, jj.shoulderF) };
    }
    if (f.stage === 'pole' && !seamP) seamP = j.pelvis;
    if (f.stage === 'land' && !landP && opts.rig !== false) { landP = j.pelvis; landT = f.time; }
    if (f.stage === 'land' && !landP && opts.rig === false) { landT = f.time; }
    if (!opts.stepFirst) sim.step(DT);
    if (sim.stage === 'done') break;
  }
  console.log(`${tag.padEnd(34)} landT ${landT.toFixed(4)} seam pelvis ${seamP ? `(${seamP.x.toFixed(2)},${seamP.y.toFixed(2)})` : '-'}  land ${landT.toFixed(4)} pelvis ${landP ? `(${landP.x.toFixed(2)},${landP.y.toFixed(2)})` : '-'}`);
};

variant('verbatim (q+stride, frame+rig)', { q: true, stride: true });
variant('no onStrideCycle=null', { q: true });
variant('no runQ/plantQ', { stride: true });
variant('plain sim', {});
variant('step first, q+stride', { q: true, stride: true, stepFirst: true });
variant('verbatim but NO buildRig', { q: true, stride: true, rig: false });
