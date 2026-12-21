// w277-c arm probe: drawn arm chain in the pole and early air (elbow interior angle, reach, hand-head).
import { C, VaultSim } from '../src/sim';
import { buildRig, resetDrawLimit, L, bendBy, armHangW, ARM_HANG_CHEST } from '../src/rig';
const D = 180 / Math.PI;
const dirOf = (a: any, b: any) => ({ x: a.x - b.x, y: a.y - b.y });
const angAt = (a: any, b: any, c: any) => {
  const u = { x: a.x - b.x, y: a.y - b.y }, v = { x: c.x - b.x, y: c.y - b.y };
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)))) * D;
};
resetDrawLimit();
const sim = new VaultSim() as any;
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let planted = false, swung = false, turned = false, prevArms: any = undefined, prevStage: any, prevFrame: any, prevJoints: any, seamRef: any;
let tick = -1;
while (sim.stage !== 'done') {
  const T = (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed);
  if (sim.stage === 'run' && !planted && T < 0.23) { planted = true; sim.plantQ = 1; }
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  }
  sim.step(1 / 240);
  const f = sim.frame();
  if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
  prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
  prevStage = f.stage;
  if (prevArms) prevArms.seam = seamRef;
  const rig = buildRig(f, prevArms);
  const j: any = rig.j;
  if (!prevArms) prevArms = { n: j.elbowN, f: j.elbowF, hn: j.handN, hf: j.handF };
  else { prevArms.n = j.elbowN; prevArms.f = j.elbowF; prevArms.hn = j.handN; prevArms.hf = j.handF; }
  prevArms.dn = dirOf(rig.j.elbowN, rig.j.shoulderN);
  prevArms.df = dirOf(rig.j.elbowF, rig.j.shoulderF);
  prevJoints = j as any;
  const t = Math.floor(f.time * 60 + 1e-6);
  if (t === tick) continue;
  tick = t;
  const inPole = f.stage === 'pole' && sim.stageTime >= 0.70 - 1e-6 && sim.stageTime <= 0.98 + 1e-6;
  const inAir = f.stage === 'air' && f.phaseTime <= 0.30;
  if (!inPole && !inAir) continue;
  const elN = angAt(j.shoulderN, j.elbowN, j.handN), elF = angAt(j.shoulderF, j.elbowF, j.handF);
  const rN = Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y);
  const rF = Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y);
  const hN = Math.hypot(j.handN.x - j.head.x, j.handN.y - j.head.y);
  const hF = Math.hypot(j.handF.x - j.head.x, j.handF.y - j.head.y);
  const st = f.stage === 'pole' ? `pole ${sim.stageTime.toFixed(2)}` : `air ${f.phaseTime.toFixed(2)}`;
  if (inPole) console.log(`  SIMCM ${(sim as any).cm.x.toFixed(2)},${(sim as any).cm.y.toFixed(2)} f.cm ${f.cm.x.toFixed(2)},${f.cm.y.toFixed(2)} f.root ${f.root.x.toFixed(2)},${f.root.y.toFixed(2)} dxS ${(sim as any).dxS?.toFixed?.(3)} needS ${(sim as any).needS?.toFixed?.(3)} clockK ${(sim as any).clockK}`);
  if (inPole) console.log(`  DBG root ${f.root.x.toFixed(2)},${f.root.y.toFixed(2)} cm ${f.cm.x.toFixed(2)},${f.cm.y.toFixed(2)} pelvis ${j.pelvis.x.toFixed(2)},${j.pelvis.y.toFixed(2)} chest ${j.chest.x.toFixed(2)},${j.chest.y.toFixed(2)} head ${j.head.x.toFixed(2)},${j.head.y.toFixed(2)} sim.hang ${JSON.stringify((sim as any).hang)} foll ${JSON.stringify((sim as any).hangFoll)} gripT ${(sim as any).gripTurn} curl ${f.curl?.toFixed?.(2)} up ${f.up.x.toFixed(2)},${f.up.y.toFixed(2)}`);
  if (inPole) console.log(`  CHK chest ${j.chest.x.toFixed(2)},${j.chest.y.toFixed(2)} dHT ${Math.hypot(j.chest.x-j.handN.x,j.chest.y-j.handN.y).toFixed(3)} dHL ${Math.hypot(j.chest.x-j.handF.x,j.chest.y-j.handF.y).toFixed(3)} | shN-chest ${Math.hypot(j.shoulderN.x-j.chest.x,j.shoulderN.y-j.chest.y).toFixed(3)} shF-chest ${Math.hypot(j.shoulderF.x-j.chest.x,j.shoulderF.y-j.chest.y).toFixed(3)} | spanN ${(Math.hypot(j.handN.x-j.shoulderN.x,j.handN.y-j.shoulderN.y)).toFixed(3)} spanF ${(Math.hypot(j.handF.x-j.shoulderF.x,j.handF.y-j.shoulderF.y)).toFixed(3)}`);
  console.log(
    `${st} tick ${t} | elN ${elN.toFixed(0)} elF ${elF.toFixed(0)} | reachN ${rN.toFixed(2)} reachF ${rF.toFixed(2)} | handN ${j.handN.x.toFixed(2)},${j.handN.y.toFixed(2)} shN ${j.shoulderN.x.toFixed(2)},${j.shoulderN.y.toFixed(2)} | handF ${j.handF.x.toFixed(2)},${j.handF.y.toFixed(2)} shF ${j.shoulderF.x.toFixed(2)},${j.shoulderF.y.toFixed(2)} | hd ${hN.toFixed(2)}/${hF.toFixed(2)} | mode ${f.armMode} top ${f.handTop ? f.handTop.x.toFixed(2) + ',' + f.handTop.y.toFixed(2) : '-'} low ${f.handLow ? f.handLow.x.toFixed(2) + ',' + f.handLow.y.toFixed(2) : '-'}`,
  );
}
