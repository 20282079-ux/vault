// W.281 join probe: print the drawn chain around a sample index for one path.
// Usage: npx tsx tools/w281probe.ts [from] [to] [pathName]
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

type Vec2 = { x: number; y: number };
type SeamRef = { stage: string; pose: Record<string, Vec2>; root?: Vec2; up?: Vec2; fwd?: Vec2; curl?: number };
type PrevArms = { n: Vec2; f: Vec2; hn?: Vec2; hf?: Vec2; dn?: Vec2; df?: Vec2; seam?: SeamRef };
const dirOf = (a: Vec2, b: Vec2): Vec2 => {
  const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};
const STEP = 1 / 240;
const from = Number(process.argv[2] ?? 1300);
const to = Number(process.argv[3] ?? 1330);
const PATHS: Array<[string, { runQ: number; plantQ: number; swingAt: number | null; turnAt: number | null }]> = [
  ['ideal', { runQ: 1, plantQ: 1, swingAt: 0.4, turnAt: 1.0 }],
  ['no swing', { runQ: 1, plantQ: 1, swingAt: null, turnAt: 1.0 }],
  ['weak plant 0.6', { runQ: 0.8, plantQ: 0.6, swingAt: 0.4, turnAt: 1.0 }],
];
const which = process.argv[4] ?? 'ideal';
const p = PATHS.find(([n]) => n === which)![1];
const sim = new VaultSim();
sim.reset();
sim.runQ = p.runQ;
let plantDone = false;
const clockK = C.TURN_IDEAL;
let swingDone = p.swingAt === null;
let turnDone = p.turnAt === null;
let prevArms: PrevArms | undefined;
let prevStage: string | undefined;
let prevFrame: { stage: string; root: Vec2; up: Vec2; fwd: Vec2; curl: number } | undefined;
let prevJoints: Record<string, Vec2> | undefined;
let seamRef: SeamRef | undefined;
let prev: { pts: Record<string, Vec2>; stage: string } | undefined;
let i = 0;
const fmt = (v: Vec2 | undefined) => (v ? `${v.x.toFixed(4)},${v.y.toFixed(4)}` : '--');
while (sim.stage !== 'done' && i <= to + 2) {
  if (!plantDone && sim.stage === 'run' && (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed) < 0.23) {
    plantDone = true;
    sim.plantQ = Math.max(0.08, p.plantQ);
  }
  const before = sim.stage;
  sim.step(STEP);
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= (p.swingAt ?? 0) * clockK) { swingDone = true; sim.swing(); }
    if (!turnDone && sim.stageTime >= (p.turnAt ?? 0) * clockK) { turnDone = true; sim.turn(); }
  }
  const f = sim.frame();
  if (f.stage === 'run' && prevStage !== 'run') {
    prevArms = undefined; prevStage = 'run'; prevFrame = undefined; prevJoints = undefined; seamRef = undefined;
  }
  if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) {
    seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
  }
  prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
  prevStage = f.stage;
  if (prevArms) prevArms.seam = seamRef;
  const rig = buildRig(f, prevArms);
  const j = rig.j;
  const pts: Record<string, Vec2> = {
    pelvis: j.pelvis, chest: j.chest, head: j.head,
    hipN: j.hipN, hipF: j.hipF, kneeN: j.kneeN, kneeF: j.kneeF,
    ankleN: j.ankleN, ankleF: j.ankleF, toeN: j.toeN, toeF: j.toeF,
    handN: j.handN, handF: j.handF, elbowN: j.elbowN, elbowF: j.elbowF,
  };
  if (!prevArms) prevArms = { n: pts.elbowN, f: pts.elbowF, hn: pts.handN, hf: pts.handF };
  else { prevArms.n = pts.elbowN; prevArms.f = pts.elbowF; prevArms.hn = pts.handN; prevArms.hf = pts.handF; }
  prevArms.dn = dirOf(rig.j.elbowN, rig.j.shoulderN);
  prevArms.df = dirOf(rig.j.elbowF, rig.j.shoulderF);
  prevJoints = rig.j as unknown as Record<string, Vec2>;
  if (i >= from && i <= to) {
    const hipMid = (q: Record<string, Vec2>) => ({ x: (q.hipN.x + q.hipF.x) / 2, y: (q.hipN.y + q.hipF.y) / 2 });
    let worst = '', wd = 0;
    const rels: Array<[string, number]> = [];
    if (prev) {
      const hA = hipMid(prev.pts), hB = hipMid(pts);
      for (const k of Object.keys(pts)) {
        const d = Math.hypot(pts[k].x - hB.x - (prev.pts[k].x - hA.x), pts[k].y - hB.y - (prev.pts[k].y - hA.y));
        rels.push([k, d]);
        if (d > wd) { wd = d; worst = k; }
      }
    }
    if (process.argv[5] === 'rel' || process.argv[5] === 'vec') {
      if (wd > 1e-6) {
        const hb = { x: (pts.hipN.x + pts.hipF.x) / 2, y: (pts.hipN.y + pts.hipF.y) / 2 };
        const rf = { x: pts.handF.x - hb.x, y: pts.handF.y - hb.y };
        const rn = { x: pts.handN.x - hb.x, y: pts.handN.y - hb.y };
        if (process.argv[5] === 'vec') {
          console.log(`#${i} st=${sim.stageTime.toFixed(4)} hip=${fmt(hb)} hF=${fmt(pts.handF)} relF=${rf.x.toFixed(3)},${rf.y.toFixed(3)} relN=${rn.x.toFixed(3)},${rn.y.toFixed(3)} tgtF=${fmt(f.handLow)} top=${fmt(f.handTop)}`);
        } else {
          rels.sort((a, b) => b[1] - a[1]);
          console.log(`#${i} st=${sim.stageTime.toFixed(4)} ${worst} ${(wd * 100).toFixed(2)}cm | top: ` + rels.slice(0, 5).map(([k, d]) => `${k} ${(d * 100).toFixed(1)}`).join(', '));
        }
      }
      prev = { pts, stage: f.stage };
      i++;
      continue;
    }
    console.log(
      `#${i} ${f.stage} st=${sim.stageTime.toFixed(4)} t=${(f.time ?? sim.time).toFixed(4)} pt=${(f.phaseTime ?? 0).toFixed(4)} ` +
      `fTop=${fmt(f.handTop)} fLow=${fmt(f.handLow)} fFreeF=${fmt(f.handFreeFar)} | ` +
      `drawn hF=${fmt(j.handF)} hN=${fmt(j.handN)} elF=${fmt(j.elbowF)} elN=${fmt(j.elbowN)} shF=${fmt(j.shoulderF)} ` +
      `pel=${fmt(j.pelvis)} chest=${fmt(j.chest)} hipMid=${fmt(hipMid(pts))} | raw root=${fmt(f.root)} cm=${fmt(f.cm)} up=${fmt(f.up)} curl=${(f.curl ?? 0).toFixed(3)} chestAng=${f.chestAng == null ? '--' : f.chestAng.toFixed(3)} | ` +
      `Δ=${(wd * 100).toFixed(2)}cm ${worst} before=${before}`,
    );
  }
  prev = { pts, stage: f.stage };
  i++;
}
