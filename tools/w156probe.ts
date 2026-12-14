// W.158 probe: the release's terms, the press window's exit, and the mutants'
// hand steps beside the pipeline's.
import { VaultSim, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
type Path = { runQ: number; plantQ: number; swingAt: number | null; turnAt: number | null; name: string };
const PATHS: Path[] = [
  { name: 'ideal', runQ: 1, plantQ: 1, swingAt: 0.4, turnAt: 1.0 },
  { name: 'no swing', runQ: 1, plantQ: 1, swingAt: null, turnAt: 1.0 },
  { name: 'no turn', runQ: 1, plantQ: 1, swingAt: 0.4, turnAt: null },
];

const out: string[] = [];
for (const p of PATHS) {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = p.runQ;
  sim.plantQ = p.plantQ;
  let swing = false;
  let turn = false;
  let prevRoot: { x: number; y: number } | null = null;
  let prevHandF: { x: number; y: number } | null = null;
  let prevTgtF: { x: number; y: number } | null = null;
  let prevCm: { x: number; y: number } | null = null;
  let n = 0;
  while (sim.stage !== 'done' && n++ < 3000) {
    sim.step(DT);
    if (sim.stage === 'pole') {
      if (!swing && p.swingAt !== null && sim.stageTime >= p.swingAt) {
        swing = true;
        sim.swing();
      }
      if (!turn && p.turnAt !== null && sim.stageTime >= p.turnAt) {
        turn = true;
        sim.turn();
      }
    }
    const f: Frame = sim.frame();
    const j = buildRig(f).j;
    const rootVy = prevRoot ? (f.root.y - prevRoot.y) / DT : 0;
    const stepF = prevHandF ? (Math.hypot(j.handF.x - prevHandF.x, j.handF.y - prevHandF.y) * 100) : 0;
    const stepT = prevTgtF && f.handFreeFar ? (Math.hypot(f.handFreeFar.x - prevTgtF.x, f.handFreeFar.y - prevTgtF.y) * 100) : 0;
    const relF = Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y) * 100;
    if (f.stage === 'air' && f.phaseTime >= 0.845 && f.phaseTime <= 0.9) {
      out.push(`H ${p.name} air ${f.phaseTime.toFixed(4)} drawnF step ${stepF.toFixed(2)} cm (rel ${relF.toFixed(2)}) pipeline step ${stepT.toFixed(2)} cm`);
    }
    if (p.name === 'ideal' && f.stage === 'pole' && f.phaseTime >= 0.96 && f.phaseTime <= 1.1) {
      const cmVy = prevCm ? (sim.cm.y - prevCm.y) / DT : 0;
      out.push(`R st ${f.phaseTime.toFixed(4)} cm vy ${cmVy.toFixed(2)} root vy ${rootVy.toFixed(2)} handTop.y ${sim.handTop ? sim.handTop.y.toFixed(4) : '-'} cm.y ${sim.cm.y.toFixed(4)} d ${sim.d.toFixed(4)} psi ${sim.psi.toFixed(4)} phiDot ${sim.phiDot.toFixed(4)}`);
    }
    if (p.name === 'ideal' && f.stage === 'pole' && f.phaseTime >= 0.44 && f.phaseTime <= 0.48) {
      out.push(`X st ${f.phaseTime.toFixed(4)} root vy ${rootVy.toFixed(2)}`);
    }
    prevRoot = { ...f.root };
    prevHandF = { ...j.handF };
    prevTgtF = f.handFreeFar ? { ...f.handFreeFar } : null;
    prevCm = { ...sim.cm };
  }
}
console.log(out.join('\n'));
