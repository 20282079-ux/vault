// W.480: drawn far-hand step trace around the air->land seam, four bars.
// Uses the same readLand chain as tools/landsteps.ts. Prints the last 3 air
// frames before land and the first 4 land frames (through land 0.067).
//   npx tsx tools/handtrace.ts
import { readLand } from './landread';
import { C } from '../src/sim';
const BARS = [4.6, 4.9, 5.5, 6.0];
if (!process.argv.includes('--motion') && !process.argv.includes('--head')) {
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


// `npx tsx tools/handtrace.ts --head`: every drawn run, pole and air tick on all
// four bars, with signed clearance of both upper arms, elbows, forearms and
// hands against the drawn head circle (radius 0.169 m) and the writing source of
// each joint. Negative = inside the circle.
if (process.argv.includes('--head')) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { Renderer } = await import('../src/render');
  const { resetDrawLimit } = await import('../src/rig');
  const { C, VaultSim } = await import('../src/sim');
  const HEAD_R = 0.112; // L.headR (was 0.169 in the old dump)
  const W = 840, H = 760;
  (globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
  const extras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 } as any;
  console.log(`head circle radius ${HEAD_R.toFixed(4)} m; clearance = distance - circle radius (negative = inside)`);
  type Rec = { bar: number; stage: string; tick: number; frame: number;
    upF: number; elbF: number; foreF: number; handF: number;
    upN: number; elbN: number; foreN: number; handN: number;
    sFS: string; eFS: string; hFS: string; sNS: string; eNS: string; hNS: string };
  const recs: Rec[] = [];
  for (const bar of [4.6, 4.9, 5.5, 6.0]) {
    C.BAR_H = bar;
    resetDrawLimit();
    const canvas = createCanvas(W, H);
    const rend = new Renderer(canvas as any) as any;
    rend.W = W; rend.H = H; rend.dpr = 1;
    const sim = new VaultSim() as any;
    sim.reset(); sim.runQ = 1; sim.plantQ = 1;
    let swung = false, turned = false, k = 0, frame = 0;
    const tickOf: Record<string, number> = { run: 0, pole: 0, air: 0 };
    const segClr = (p: any, a: any, b: any): number => {
      const abx = b.x - a.x, aby = b.y - a.y;
      const l2 = abx * abx + aby * aby || 1e-12;
      const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
      return Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u)) - HEAD_R;
    };
    const ptClr = (p: any, q: any): number => Math.hypot(q.x - p.x, q.y - p.y) - HEAD_R;
    while (sim.time < 18) {
      if (sim.stage === 'pole') {
        if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
        if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
      }
      sim.step(1 / 240); k++;
      if (sim.stage === 'done') break;
      if (k % 4 !== 0) continue;
      const f = sim.frame();
      const pg = { x: f.root.x, y: f.root.y + 0.25 };
      rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
      const j = rend.drawnJoints ?? rend.prevJoints;
      if (f.stage === 'run' || f.stage === 'pole' || f.stage === 'air') {
        const tick = tickOf[f.stage]++;
        const r: Rec = {
          bar, stage: f.stage, tick, frame,
          upF: segClr(j.head, j.shoulderF, j.elbowF), elbF: ptClr(j.head, j.elbowF), foreF: segClr(j.head, j.elbowF, j.handF), handF: ptClr(j.head, j.handF),
          upN: segClr(j.head, j.shoulderN, j.elbowN), elbN: ptClr(j.head, j.elbowN), foreN: segClr(j.head, j.elbowN, j.handN), handN: ptClr(j.head, j.handN),
          sFS: String(j.shoulderFSource ?? '?'), eFS: String(j.elbowFSource ?? '?'), hFS: String(j.handFSource ?? '?'),
          sNS: String(j.shoulderNSource ?? '?'), eNS: String(j.elbowNSource ?? '?'), hNS: String(j.handNSource ?? '?'),
        };
        recs.push(r);
        const pp = (v: number) => v.toFixed(3).padStart(7);
        console.log(` ${bar.toFixed(2)} ${f.stage.padEnd(4)} ${String(tick).padStart(4)} ${String(frame).padStart(4)} | F up ${pp(r.upF)} el ${pp(r.elbF)} fo ${pp(r.foreF)} ha ${pp(r.handF)} | N up ${pp(r.upN)} el ${pp(r.elbN)} fo ${pp(r.foreN)} ha ${pp(r.handN)} | N ${r.sNS}/${r.eNS}/${r.hNS}`);
      }
      if (f.stage === 'land' && f.phaseTime > 0.51) break;
      frame++;
    }
  }
  const flat: Array<{ bar: number; stage: string; tick: number; frame: number; arm: string; part: string; c: number; w: string }> = [];
  for (const r of recs) {
    const far = `sh=${r.sFS} el=${r.eFS} hand=${r.hFS}`;
    const near = `sh=${r.sNS} el=${r.eNS} hand=${r.hNS}`;
    flat.push(
      { bar: r.bar, stage: r.stage, tick: r.tick, frame: r.frame, arm: 'F', part: 'upperF', c: r.upF, w: far },
      { bar: r.bar, stage: r.stage, tick: r.tick, frame: r.frame, arm: 'F', part: 'elbowF', c: r.elbF, w: far },
      { bar: r.bar, stage: r.stage, tick: r.tick, frame: r.frame, arm: 'F', part: 'foreF', c: r.foreF, w: far },
      { bar: r.bar, stage: r.stage, tick: r.tick, frame: r.frame, arm: 'F', part: 'handF', c: r.handF, w: far },
      { bar: r.bar, stage: r.stage, tick: r.tick, frame: r.frame, arm: 'N', part: 'upperN', c: r.upN, w: near },
      { bar: r.bar, stage: r.stage, tick: r.tick, frame: r.frame, arm: 'N', part: 'elbowN', c: r.elbN, w: near },
      { bar: r.bar, stage: r.stage, tick: r.tick, frame: r.frame, arm: 'N', part: 'foreN', c: r.foreN, w: near },
      { bar: r.bar, stage: r.stage, tick: r.tick, frame: r.frame, arm: 'N', part: 'handN', c: r.handN, w: near },
    );
  }
  flat.sort((a, b) => a.c - b.c);
  console.log(`\nWORST 10 TICKS PER BAR AND STAGE (both arms: bar, stage, tick, frame, part, signed clearance, writer)`);
  for (const bar of [4.6, 4.9, 5.5, 6.0]) {
    for (const stage of ['run', 'pole', 'air']) {
      const mine = flat.filter((x) => x.bar === bar && x.stage === stage);
      if (!mine.length) continue;
      console.log(`BAR ${bar.toFixed(2)} ${stage.toUpperCase()}`);
      for (const r of mine.slice(0, 10)) console.log(`  bar ${r.bar.toFixed(2)}  ${r.stage.padEnd(4)} tick ${String(r.tick).padStart(4)} frame ${String(r.frame).padStart(4)}  ${r.part.padEnd(6)}  ${r.c.toFixed(4).padStart(8)}  ${r.w}`);
    }
  }
  console.log('\nWORST PER BAR AND STAGE (signed clearance):');
  for (const bar of [4.6, 4.9, 5.5, 6.0]) {
    for (const stage of ['run', 'pole', 'air']) {
      const mine = flat.filter((x) => x.bar === bar && x.stage === stage);
      if (!mine.length) continue;
      const w = mine[0];
      const wF = mine.find((x) => x.arm === 'F')!;
      const wN = mine.find((x) => x.arm === 'N')!;
      const badN = new Set(mine.filter((x) => x.arm === 'N' && x.c < -0.03).map((x) => x.tick)).size;
      const badF = new Set(mine.filter((x) => x.arm === 'F' && x.c < -0.03).map((x) => x.tick)).size;
      console.log(`  bar ${bar.toFixed(2)} ${stage.padEnd(4)}: worst ${w.c.toFixed(4)} ${w.part} tick ${w.tick}; far worst ${wF.c.toFixed(4)} ${wF.part} (${badF} ticks >0.03 inside); near worst ${wN.c.toFixed(4)} ${wN.part} (${badN} ticks >0.03 inside)`);
    }
  }
  process.exit(0);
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

// `npx tsx tools/handtrace.ts --clear`: every visible frame over 0.03 m on
// bars 4.90 and 5.50 (same renderer chain as tools/drawnheadarm.ts), with the
// worst penetrating joint and the solver's own move/ring-failure diagnosis.
if (process.argv.includes('--clear')) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { VaultSim } = await import('../src/sim');
  const { Renderer } = await import('../src/render');
  const { LIMB, L, resetDrawLimit } = await import('../src/rig');
  const { solverDebugOut } = await import('../src/rig');
  const W = 840, H = 760;
  (globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
  const extras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 } as any;
  const lerpR = (r: readonly [number, number], u: number): number => r[0] + (r[1] - r[0]) * u;
  const segPen = (p: any, a: any, b: any, rad: readonly [number, number]): number => {
    const abx = b.x - a.x, aby = b.y - a.y;
    const l2 = abx * abx + aby * aby || 1e-12;
    const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
    const d = Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
    return L.headR + lerpR(rad, u) - d;
  };
  console.log(' bar  f   stage t      part    pen    arm mode  rDeg  rBDeg upDeg foreDeg wantUp stepUp cap capHit boundK poses fail  reasons');
  for (const bar of [4.9, 5.5]) {
    C.BAR_H = bar;
    resetDrawLimit();
    const canvas = createCanvas(W, H);
    const rend = new Renderer(canvas as any) as any;
    rend.W = W; rend.H = H; rend.dpr = 1;
    const sim = new VaultSim() as any;
    sim.reset(); sim.runQ = 1; sim.plantQ = 1;
    let swung = false, turned = false, k = 0, frame = 0;
    while (sim.time < 18) {
      if (sim.stage === 'pole') {
        if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
        if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
      }
      sim.step(1 / 240); k++;
      if (sim.stage === 'done') break;
      if (k % 4 !== 0) continue;
      const f = sim.frame();
      const pg = { x: f.root.x, y: f.root.y + 0.25 };
      rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
      const j = rend.drawnJoints ?? rend.prevJoints;
      const arms: [string, any, any, readonly [number, number]][] = [
        ['upperN', j.shoulderN, j.elbowN, LIMB.upperArm],
        ['foreN', j.elbowN, j.handN, LIMB.foreArm],
        ['upperF', j.shoulderF, j.elbowF, LIMB.upperArm],
        ['foreF', j.elbowF, j.handF, LIMB.foreArm],
      ];
      const dr = rend.lastDrawnOver as { N: boolean; F: boolean };
      let visPen = 0, visPart = '';
      for (const [nm, a, b, rad] of arms) {
        const isN = nm.endsWith('N');
        if (!(isN ? dr.N : dr.F)) continue;
        const p = segPen(j.head, a, b, rad);
        if (p > visPen) { visPen = p; visPart = nm; }
      }
      const parked = f.stage === 'land' && f.phaseTime >= 0 && f.phaseTime <= 0.1334 && visPart === 'upperF' && visPen <= 0.045 + 1e-9;
      if (visPen > 0.03 + 1e-9 && !parked) {
        const sd = visPart.endsWith('N') ? 'N' : 'F';
        const dbg = solverDebugOut();
        const s = dbg?.sides?.[sd] ?? {};
        const rs = Object.entries(s.reasons ?? {}).map(([a, b]) => `${a}=${b}`).join(',');
        const n = (v: any, d = 1): string => (typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '-');
        console.log(`${bar.toFixed(2)} ${String(frame).padStart(4)} ${f.stage.padEnd(5)} ${f.phaseTime.toFixed(3)} ${visPart.padEnd(7)} ${visPen.toFixed(3)} ${sd} ring${String(dbg?.ringSize ?? '-')} ${String(s.mode ?? '-').padEnd(5)} ${n(s.rDeg)} ${n(s.rBDeg)} ${n(s.upDeg)} ${n(s.foreDeg)} ${n(s.wantedUpDeg)} ${n(s.stepUpDeg)} ${n(s.capDeg)} ${s.capHit ? 'Y' : 'N'} ${String(s.boundK ?? '-')} ${String(s.poses ?? '-')} ${String(s.failedTicks ?? '-')}   ${rs}`);
      }
      if (f.stage === 'land' && f.phaseTime > 0.51) break;
      frame++;
    }
  }
  process.exit(0);
}
