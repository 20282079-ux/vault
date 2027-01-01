// drawn root and hip midpoint: run f270-f295 and first 20 pole frames, base vs solver; -m disables the run lead margin
import { C, VaultSim, type Frame } from '../src/sim';
import { buildRig, setW469 } from '../src/rig';
const dirOf = (a: any, b: any) => { const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
const base = process.argv.includes('-b');
setW469(!base);
C.BAR_H = 4.6;
const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1;
let plantDone = false, swing = false, turn = false; let prevArms: any = undefined; let prevStage: string | undefined;
let prevFrame: any; let prevJoints: any; let seamRef: any; let n = 0; const rows: string[] = [];
while (sim.stage !== 'done' && sim.time < 18) {
  if (!plantDone && sim.stage === 'run' && (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed) < 0.23) { plantDone = true; sim.plantQ = 1; }
  sim.step(1 / 240);
  const f: Frame = sim.frame();
  if (f.stage === 'pole') { if (!swing && f.phaseTime >= C.SWING_IDEAL) { swing = true; sim.swing(); } if (!turn && f.phaseTime >= C.TURN_IDEAL) { turn = true; sim.turn(); } }
  if (f.stage === 'run' && prevStage !== 'run') { prevArms = undefined; prevStage = 'run'; prevFrame = undefined; prevJoints = undefined; seamRef = undefined; }
  if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
  prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl }; prevStage = f.stage;
  if (prevArms) prevArms.seam = seamRef;
  const rig = buildRig(f, prevArms); const j: any = rig.j; const jb: any = (rig as any).jBase ?? j;
  if (!prevArms) prevArms = { n: jb.elbowN, f: jb.elbowF, hn: jb.handN, hf: jb.handF };
  else { prevArms.n = jb.elbowN; prevArms.f = jb.elbowF; prevArms.hn = jb.handN; prevArms.hf = jb.handF; }
  prevArms.dn = dirOf(jb.elbowN, jb.shoulderN); prevArms.df = dirOf(jb.elbowF, jb.shoulderF); prevJoints = jb;
  const mid = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
  const fr = n++;
  if ((f.stage === 'run' && fr >= 1125 && f.stage === "run") || (f.stage === 'pole' && f.phaseTime < 0.085))
    rows.push(`${f.stage === 'run' ? 'run f' + fr : 'pole ' + f.phaseTime.toFixed(3)} root ${f.root.x.toFixed(4)},${f.root.y.toFixed(4)} mid ${mid.x.toFixed(4)},${mid.y.toFixed(4)}`);
}
console.log(`## ${base ? 'W464' : 'W471'}`); for (const r of rows) console.log(r);
