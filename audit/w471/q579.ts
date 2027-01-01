// 240 Hz far-hand step in the first pole frames on the motioncheck chain (buildRig + prevArms + seam), base vs solver
import { C, VaultSim, type Frame } from '../src/sim';
import { buildRig, setW469 } from '../src/rig';
const dirOf = (a: any, b: any) => { const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
const base = process.argv.includes('-b');
setW469(!base);
C.BAR_H = 4.6;
const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1;
let plantDone = false, swing = false, turn = false;
let prevArms: any = undefined; let prevStage: string | undefined; let prevFrame: any; let prevJoints: any; let seamRef: any;
const rows: string[] = []; let prevHF: any = undefined; let kmid: any = undefined; let n = 0;
while (sim.stage !== 'done' && sim.time < 18) {
  if (!plantDone && sim.stage === 'run' && (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed) < 0.23) { plantDone = true; sim.plantQ = 1; }
  sim.step(1 / 240);
  const f: Frame = sim.frame();
  if (f.stage === 'pole') { if (!swing && f.phaseTime >= C.SWING_IDEAL) { swing = true; sim.swing(); } if (!turn && f.phaseTime >= C.TURN_IDEAL) { turn = true; sim.turn(); } }
  if (f.stage === 'run' && prevStage !== 'run') { prevArms = undefined; prevStage = 'run'; prevFrame = undefined; prevJoints = undefined; seamRef = undefined; }
  if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
  prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
  prevStage = f.stage;
  if (prevArms) prevArms.seam = seamRef;
  const rig = buildRig(f, prevArms);
  const j: any = rig.j; const jb: any = (rig as any).jBase ?? j;
  if (!prevArms) prevArms = { n: jb.elbowN, f: jb.elbowF, hn: jb.handN, hf: jb.handF };
  else { prevArms.n = jb.elbowN; prevArms.f = jb.elbowF; prevArms.hn = jb.handN; prevArms.hf = jb.handF; }
  prevArms.dn = dirOf(jb.elbowN, jb.shoulderN); prevArms.df = dirOf(jb.elbowF, jb.shoulderF);
  prevJoints = jb;
  const mid = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
  if (f.stage === 'pole' && f.phaseTime < 0.13) {
    n++;
    if (prevHF) {
      const w = Math.hypot(j.handF.x - prevHF.x, j.handF.y - prevHF.y);
      const h = Math.hypot((j.handF.x - mid.x) - (prevHF.x - kmid.x), (j.handF.y - mid.y) - (prevHF.y - kmid.y));
      rows.push(`${f.phaseTime.toFixed(3)} n${n} world ${(w * 100).toFixed(1)} hiprel ${(h * 100).toFixed(1)} mid ${mid.x.toFixed(2)},${mid.y.toFixed(2)} handF ${j.handF.x.toFixed(2)},${j.handF.y.toFixed(2)}`);
    }
  }
  prevHF = { x: j.handF.x, y: j.handF.y }; kmid = mid;
}
console.log(`${base ? 'W464' : 'W471'} motioncheck chain, handF step per 240 Hz frame, first pole frames:`);
for (const r of rows.filter((_, i) => i % 1 === 0)) console.log(' ', r);
