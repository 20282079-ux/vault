// W.480: drawn far-hand step trace around the air->land seam, four bars.
// Uses the same readLand chain as tools/landsteps.ts. Prints the last 3 air
// frames before land and the first 4 land frames (through land 0.067).
//   npx tsx tools/handtrace.ts
import { readLand } from './landread';
import { C } from '../src/sim';
const BARS = [4.6, 4.9, 5.5, 6.0];
if (!process.argv.includes('--motion')) {
console.log(' bar   frame  stage  phase    handF.x   handF.y   step    source');
for (const bar of BARS) {
  C.BAR_H = bar;
  const rows = readLand(4);
  const li = rows.findIndex((r) => r.stage === 'land');
  if (li < 0) continue;
  const from = Math.max(0, li - 3), to = Math.min(rows.length - 1, li + 3);
  // step for first printed row needs row from-1
  let prevPrint = from > 0 ? rows[from - 1].j.handF : null;
  for (let i = from; i <= to; i++) {
    const r = rows[i];
    const step = prevPrint ? Math.hypot(r.j.handF.x - prevPrint.x, r.j.handF.y - prevPrint.y) : 0;
    console.log(`${bar.toFixed(2)}  ${String(r.frame).padStart(6)}  ${r.stage.padEnd(5)}  ${r.t.toFixed(3)}  ${r.j.handF.x.toFixed(4).padStart(8)}  ${r.j.handF.y.toFixed(4).padStart(8)}  ${step.toFixed(4)}  ${String((r.j as any).handFSource ?? '?')}`);
    prevPrint = r.j.handF;
  }
}
}

// `npx tsx tools/handtrace.ts --motion`: dump the frames around the motioncheck
// pole handN jump (#1159) and the snap handF jump for each motioncheck path.
if (process.argv.includes('--motion')) {
  const { VaultSim } = await import('../src/sim');
  const { buildRig } = await import('../src/rig');
  const { C } = await import('../src/sim');
  const dirOf = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  };
  const PATHS: Array<[string, number, number, number | null, number | null]> = [
    ['ideal', 1, 1, 0.4, 1.0],
    ['early swing 0.25', 1, 1, 0.25, 1.0],
    ['late swing 0.62', 1, 1, 0.62, 1.0],
    ['no swing', 1, 1, null, 1.0],
    ['no turn', 1, 1, 0.4, null],
    ['late turn 1.08', 0.91, 0.81, 0.4, 1.08],
    ['weak plant 0.6', 0.8, 0.6, 0.4, 1.0],
    ['poor plant 0.45', 0.6, 0.45, 0.4, 0.95],
  ];
  type Rec = { i: number; stage: string; t: number; j: any; dN: number; dF: number; snap: boolean; srcN: string; srcF: string };
  for (const [name, runQ, plantQ, swingAt, turnAt] of PATHS) {
    const sim = new VaultSim() as any;
    sim.reset(); sim.runQ = runQ;
    let plantDone = false;
    const clockK = C.TURN_IDEAL;
    let swingDone = swingAt === null, turnDone = turnAt === null;
    let prevArms: any;
    let prevStage: string | undefined, prevFrame: any, prevJoints: any, seamRef: any;
    const recs: Rec[] = [];
    let poleT = 0;
    while (sim.stage !== 'done') {
      if (!plantDone && sim.stage === 'run' && (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed) < 0.23) {
        plantDone = true; sim.plantQ = Math.max(0.08, plantQ);
      }
      sim.step(1 / 240);
      if (sim.stage === 'pole') {
        if (!swingDone && sim.stageTime >= (swingAt ?? 0) * clockK) { swingDone = true; sim.swing(); }
        if (!turnDone && sim.stageTime >= (turnAt ?? 0) * clockK) { turnDone = true; sim.turn(); }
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
      buildRig(f); // motioncheck's kneeAngles(f) bare build each frame
      const rig = buildRig(f, prevArms);
      const j = rig.j as any;
      const rb = rig.j as any; // motioncheck uses ((rJ as any).jBase ?? rigJ), which resolves to rig.j
      if (!prevArms) prevArms = { n: rb.elbowN, f: rb.elbowF, hn: rb.handN, hf: rb.handF };
      else { prevArms.n = rb.elbowN; prevArms.f = rb.elbowF; prevArms.hn = rb.handN; prevArms.hf = rb.handF; }
      prevArms.dn = dirOf(rb.elbowN, rb.shoulderN);
      prevArms.df = dirOf(rb.elbowF, rb.shoulderF);
      prevJoints = rb;
      if (f.stage === 'pole') poleT = Math.max(poleT, sim.stageTime);
      recs.push({ i: recs.length, stage: f.stage, t: sim.stageTime, j, dN: 0, dF: 0, snap: false, srcN: String(j.handNSource ?? '?'), srcF: String(j.handFSource ?? '?') });
    }
    // same hip-relative hand and joint step as motioncheck
    let maxN = { d: 0, i: 0 }, maxFsnap = { d: 0, i: 0 };
    const hipMid = (q: any) => ({ x: (q.hipN.x + q.hipF.x) / 2, y: (q.hipN.y + q.hipF.y) / 2 });
    for (let i = 1; i < recs.length; i++) {
      const a = recs[i - 1].j, b = recs[i].j;
      const hA = hipMid(a), hB = hipMid(b);
      const dn = Math.hypot(b.handN.x - hB.x - (a.handN.x - hA.x), b.handN.y - hB.y - (a.handN.y - hA.y));
      const df = Math.hypot(b.handF.x - hB.x - (a.handF.x - hA.x), b.handF.y - hB.y - (a.handF.y - hA.y));
      recs[i].dN = dn; recs[i].dF = df;
      const inSnap = recs[i].stage === 'pole' && recs[i].t >= 0.46 * poleT && recs[i].t <= 0.64 * poleT;
      recs[i].snap = inSnap;
      if (!inSnap && dn > maxN.d) maxN = { d: dn, i };
      if (inSnap && df > maxFsnap.d) maxFsnap = { d: df, i };
    }
    console.log(`=== motion ${name}: handN max ${(maxN.d * 100).toFixed(1)} cm #${maxN.i} | snap handF max ${(maxFsnap.d * 100).toFixed(1)} cm #${maxFsnap.i} ===`);
    const show = (tag: string, i: number) => {
      console.log(`-- ${tag} around #${i}`);
      console.log('    #  stage   t      handN x,y        dN cm  handNSource   handF x,y        dF cm  handFSource');
      for (let k = Math.max(1, i - 3); k <= Math.min(recs.length - 1, i + 3); k++) {
        const r = recs[k];
        console.log(`${String(r.i).padStart(5)}  ${r.stage.padEnd(5)} ${r.t.toFixed(3)}  ${r.j.handN.x.toFixed(4)},${r.j.handN.y.toFixed(4)}  ${(r.dN * 100).toFixed(1).padStart(5)}  ${r.srcN.padEnd(13)} ${r.j.handF.x.toFixed(4)},${r.j.handF.y.toFixed(4)}  ${(r.dF * 100).toFixed(1).padStart(5)}  ${r.srcF}`);
      }
    };
    if (name === 'ideal') { show('pole #1159', 1159); show('snap #1295', 1295); }
    if (maxN.i > 0) show('handN jump', maxN.i);
    if (maxFsnap.i > 0) show('snap handF jump', maxFsnap.i);
  }
  process.exit(0);
}
