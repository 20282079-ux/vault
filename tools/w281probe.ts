// W.281 join probe: print the drawn chain around a sample index for one path.
// Usage: npx tsx tools/w281probe.ts [from] [to] [pathName]
import { VaultSim, C, barClearance, bodySegments } from '../src/sim';
import { buildRig } from '../src/rig';

if (process.argv[2] === 'traj') {
  const D2R = Math.PI / 180;
  const bar = Number(process.argv[3]);
  const ts: number[] = [];
  for (let t = 0.20; t <= 0.481; t += 0.02) ts.push(Math.round(t * 1000) / 1000);
  for (const target of ts) {
    C.BAR_H = bar;
    const s = new VaultSim(); s.reset(); s.runQ = 1; s.plantQ = 1;
    let swung = false, turned = false, guard = 0;
    while (s.stage !== 'done' && guard++ < 5000) {
      if (s.stage === 'pole') {
        if (!swung && s.stageTime >= C.SWING_IDEAL) { swung = true; s.swing(); }
        if (!turned && s.stageTime >= C.TURN_IDEAL) { turned = true; s.turn(); }
      }
      s.step(1 / 240);
      if (s.stage === 'air' && s.airTime >= target - 1e-6) break;
    }
    const f = s.frame();
    const segs = bodySegments(f);
    let best = { gap: Infinity, key: '' };
    const gaps: Record<string, number> = {};
    for (const g of segs) { const v = barClearance(g); gaps[g.key] = v; if (v < best.gap) best = { gap: v, key: g.key }; }
    const ang = Math.atan2(-f.up.x, f.up.y) / D2R;
    const si = s as unknown as { airTurnT: number; crossU: number; bodyAng: number };
    console.log(`bar ${bar} air=${target.toFixed(2)} att=${ang.toFixed(1)} bodyAng=${(si.bodyAng * 180 / Math.PI).toFixed(1)} turnT=${si.airTurnT.toFixed(3)} crossU=${si.crossU.toFixed(3)} root=(${f.root.x.toFixed(2)},${f.root.y.toFixed(2)}) min=${best.gap.toFixed(3)}@${best.key} torso=${gaps.torso?.toFixed(3)} uarmN=${gaps.upperarmn?.toFixed(3)} thN=${f.thighNear.toFixed(2)} knN=${f.kneeNear.toFixed(2)}`);
  }
  process.exit(0);
}

if (process.argv[2] === 'bar') {
  const D2R = Math.PI / 180;
  const bars = [4.6, 4.9, 5.3, 5.5, 5.6, 5.8, 5.9, 6.0, 6.31, 6.4];
  for (const bar of bars) {
    C.BAR_H = bar;
    const sim = new VaultSim();
    sim.reset();
    sim.runQ = 1; sim.plantQ = 1;
        const make = () => { const s = new VaultSim(); s.reset(); s.runQ = 1; s.plantQ = 1; return s; };
    const run = (s: VaultSim, stopAir = Infinity) => {
      let swung = false, turned = false, guard = 0;
      while (s.stage !== 'done' && guard++ < 5000) {
        if (s.stage === 'pole') {
          if (!swung && s.stageTime >= C.SWING_IDEAL) { swung = true; s.swing(); }
          if (!turned && s.stageTime >= C.TURN_IDEAL) { turned = true; s.turn(); }
        }
        s.step(1 / 240);
        if (stopAir < Infinity && s.stage === 'air' && s.airTime >= stopAir - 1e-6) break;
      }
    };
    const s1 = make();
    void sim;
    run(s1);
    const ma = s1.marginAt;
    const margin = s1.margin;
    const part = s1.marginPart;
    const s2 = make();
    run(s2, ma ? ma.air : 0);
    const f = s2.frame();
    const segs = bodySegments(f);
    let best = { gap: Infinity, key: '' };
    for (const s of segs) { const g = barClearance(s); if (g < best.gap) best = { gap: g, key: s.key }; }
    const rig = buildRig(f).j;
    const ang = Math.atan2(-f.up.x, f.up.y) / D2R;
    const near = [...segs].map((s) => ({ k: s.key, g: barClearance(s), y: (s.a.y + s.b.y) / 2, x: (s.a.x + s.b.x) / 2 }))
      .sort((a, b) => a.g - b.g).slice(0, 5);
    console.log(`bar ${bar.toFixed(2)} margin ${margin.toFixed(3)} part ${part} at ${ma ? `${ma.stage} air=${ma.air.toFixed(3)} (${ma.x.toFixed(2)},${ma.y.toFixed(2)})` : '-'} | frame ${f.stage} at ${best.key} gap ${best.gap.toFixed(3)} phase=${f.phaseTime.toFixed(3)} att=${ang.toFixed(1)}deg`);
    console.log(`  frame: up=(${f.up.x.toFixed(3)},${f.up.y.toFixed(3)}) root=(${f.root.x.toFixed(3)},${f.root.y.toFixed(3)}) pelvis=(${rig.pelvis.x.toFixed(3)},${rig.pelvis.y.toFixed(3)}) chest=(${rig.chest.x.toFixed(3)},${rig.chest.y.toFixed(3)}) head=(${rig.head.x.toFixed(3)},${rig.head.y.toFixed(3)}) shN=(${rig.shoulderN.x.toFixed(3)},${rig.shoulderN.y.toFixed(3)}) elN=(${rig.elbowN.x.toFixed(3)},${rig.elbowN.y.toFixed(3)}) haN=(${rig.handN.x.toFixed(3)},${rig.handN.y.toFixed(3)}) thN=${f.thighNear.toFixed(2)} knN=${f.kneeNear.toFixed(2)} thF=${f.thighFar.toFixed(2)} knF=${f.kneeFar.toFixed(2)}`);
    console.log('  closest: ' + near.map((n) => `${n.k} ${n.g.toFixed(3)}@(${n.x.toFixed(2)},${n.y.toFixed(2)})`).join(' | '));
  }
  process.exit(0);
}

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
