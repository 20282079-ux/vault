// W.324: generate the RUN-stage head keys (the chin window): the head passes
// beside the carried shaft (the in-plane normal to the shaft, toward the chest
// side) from f240 to f286. The rig is 2D (x, y): "beside the shaft" is the
// normal in that plane. Hard: head centre to the shaft segment (hand-hand
// chord) >= 0.16 m for all four bars at every frame; speed <= S per 60 Hz frame
// (the governor 0.875 deg/row = 3.5 deg/frame, kept under the 0.05 headhop cap).
//   tsx tools/w324runkeys.ts [--write]
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
import { C, VaultSim, type Vec } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit, headKeyPose } from '../src/rig';
const BARS = [4.6, 4.9, 5.5, 6.0];
const F0 = 240, F1 = 286, FEND = 290;
const TARGET = 0.165, REACH = 0.395, S = 0.045, END_NEAR = 0.04;
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
type Row = { chest: Vec; hN: Vec; hF: Vec; head: Vec };
const data = new Map<number, Map<number, Row>>();
for (const bar of BARS) {
  C.BAR_H = bar; resetDrawLimit();
  const canvas = createCanvas(W, H); const rend = new Renderer(canvas as any); rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let k = 0;
  while (sim.time < 18) {
    sim.step(1 / 240); k++;
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    const fr = Math.round(k / 4);
    if (f.stage === 'pole' && fr > FEND) break;
    if (fr < F0 - 4 || fr > FEND + 2) continue;
    if (f.stage !== 'run') continue;
    const pg = { x: f.root.x, y: f.root.y + 0.25 };
    rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
    const j = (rend as any).prevJoints;
    if (!data.has(fr)) data.set(fr, new Map());
    data.get(fr)!.set(bar, { chest: j.chest, hN: j.handN, hF: j.handF, head: j.head });
  }
}
const segD = (p: Vec, a: Vec, b: Vec): number => { const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1; const u = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2)); return Math.hypot(p.x - (a.x + vx * u), p.y - (a.y + vy * u)); };
const clr = (fr: number, o: Vec): { min: number; bar: number } => {
  let m = 9, b = 0;
  for (const [bar, r] of data.get(fr)!) { const d = segD({ x: r.chest.x + o.x, y: r.chest.y + o.y }, r.hN, r.hF); if (d < m) { m = d; b = bar; } }
  return { min: m, bar: b };
};
const defAt = (fr: number): Vec => { const m = data.get(fr)!; let sx = 0, sy = 0; for (const r of m.values()) { sx += r.head.x - r.chest.x; sy += r.head.y - r.chest.y; } return { x: sx / m.size, y: sy / m.size }; };
const frames: number[] = []; for (let fr = F0; fr <= F1; fr++) if (data.has(fr)) frames.push(fr);
console.log(`w324runkeys: frames ${frames[0]}..${frames[frames.length - 1]} (${frames.length}); bars per frame ${data.get(266)!.size}`);
// DP over offsets (polar grid, |o| <= REACH): hard clearance >= TARGET at each
// frame for all bars, |step| <= S per frame, start and end at the default pose,
// cost = distance to the default (so the head does not leave the run pose more
// than it must).
const nodes: Vec[] = [];
for (let r = 0.05; r <= REACH + 1e-9; r += 0.01) for (let a = 0; a < 360; a += 5) nodes.push({ x: r * Math.cos(a * Math.PI / 180), y: r * Math.sin(a * Math.PI / 180) });
const NN = nodes.length;
const near: number[][] = nodes.map((o) => { const l: number[] = []; for (let j = 0; j < NN; j++) if (Math.hypot(nodes[j].x - o.x, nodes[j].y - o.y) <= S + 1e-9) l.push(j); return l; });
const dnom = (fr: number): Vec => { const d = defAt(fr); let bi = 0, bd = 1e9; for (let i = 0; i < NN; i++) { const q = Math.hypot(nodes[i].x - d.x, nodes[i].y - d.y); if (q < bd) { bd = q; bi = i; } } return nodes[bi]; };
const INF = 1e9;
const okF: Uint8Array[] = frames.map((fr) => { const ok = new Uint8Array(NN); for (let i = 0; i < NN; i++) ok[i] = clr(fr, nodes[i]).min >= TARGET ? 1 : 0; return ok; });
const st1 = dnom(frames[frames.length - 1]);
const DEF0 = defAt(frames[0]);
let cur = new Float64Array(NN).fill(INF);
const par: Int32Array[] = [];
for (let fi = 0; fi < frames.length; fi++) {
  const fr = frames[fi], dflt = defAt(fr), ok = okF[fi];
  const nx = new Float64Array(NN).fill(INF), pr = new Int32Array(NN).fill(-1);
  if (fi === 0) {
    // W.324: the first key is the EXACT default pose at f240 (no grid snap: the
    // neck angle is singular at the reach circle); the DP starts at f241 on a
    // node within 0.04 m and 6 deg of the default (no pop at the window edge).
    const d0 = defAt(fr), pa0 = headKeyPose(d0.x, d0.y);
    for (let i = 0; i < NN; i++) {
      if (!ok[i] || Math.hypot(nodes[i].x - d0.x, nodes[i].y - d0.y) > 0.04) continue;
      const pb0 = headKeyPose(nodes[i].x, nodes[i].y);
      const ang = (u: number) => { while (u > Math.PI) u -= 2 * Math.PI; while (u < -Math.PI) u += 2 * Math.PI; return Math.abs(u); };
      if (Math.max(ang(pb0.tn - pa0.tn), ang(pb0.th - pa0.th)) * 180 / Math.PI > 6) continue;
      nx[i] = Math.hypot(nodes[i].x - d0.x, nodes[i].y - d0.y);
    }
  }
  else {
    for (let i = 0; i < NN; i++) {
      const v = cur[i]; if (v >= INF) continue;
      for (const j of near[i]) { if (!ok[j]) continue; const c = v + Math.hypot(nodes[j].x - dflt.x, nodes[j].y - dflt.y); if (c < nx[j]) { nx[j] = c; pr[j] = i; } }
    }
  }
  par.push(pr); cur = nx;
  if (fi === frames.length - 1) {
    // end at the default node
    let bi = -1, bc = INF; for (let i = 0; i < NN; i++) if (Math.hypot(nodes[i].x - st1.x, nodes[i].y - st1.y) <= END_NEAR && cur[i] < bc) { bc = cur[i]; bi = i; }
    if (bi < 0 || cur[bi] >= INF) { console.log(`w324runkeys: NO PATH: frame ${fr} (t ${(fr / 60).toFixed(3)}), reachable ${cur.reduce((a, v) => a + (v < INF ? 1 : 0), 0)}`); process.exit(1); }
    const pathIdx: number[] = new Array(frames.length).fill(-1);
    pathIdx[fi] = bi;
    for (let q = fi; q > 0; q--) { pathIdx[q - 1] = par[q][pathIdx[q]]; }
    pathIdx[0] = 0; // replaced by the exact default below
    const path = new Map<number, Vec>();
    frames.forEach((f2, q) => path.set(f2, nodes[pathIdx[q]]));
    path.set(frames[0], { x: DEF0.x, y: DEF0.y });
    let maxStep = 0, maxStepAt = 0, worst = 9, worstAt = 0, worstB = 0;
    for (let q = 1; q < frames.length; q++) { const a = path.get(frames[q - 1])!, b = path.get(frames[q])!; const st = Math.hypot(b.x - a.x, b.y - a.y); if (st > maxStep) { maxStep = st; maxStepAt = frames[q]; } }
    for (const f2 of frames) { const c = clr(f2, path.get(f2)!); if (c.min < worst) { worst = c.min; worstAt = f2; worstB = c.bar; } }
    console.log(`w324runkeys: path cost ${cur[bi].toFixed(3)}; max offset step ${maxStep.toFixed(4)} m/frame at f${maxStepAt} (cap 0.05); worst clearance in window ${worst.toFixed(3)} m at f${worstAt} bar ${worstB} (target ${TARGET}, gate 0.16)`);
    let maxAng = 0, maxAngAt = 0;
    const w = (u: number) => { while (u > Math.PI) u -= 2 * Math.PI; while (u < -Math.PI) u += 2 * Math.PI; return u; };
    for (let q = 1; q < frames.length; q++) { const a = path.get(frames[q - 1])!, b = path.get(frames[q])!; const pa = headKeyPose(a.x, a.y), pb = headKeyPose(b.x, b.y); const an = Math.max(Math.abs(w(pb.tn - pa.tn)), Math.abs(w(pb.th - pa.th))) * 180 / Math.PI; if (an > maxAng) { maxAng = an; maxAngAt = frames[q]; } }
    console.log(`w324runkeys: max neck/head angle step ${maxAng.toFixed(2)} deg/frame at f${maxAngAt} (the pole plan's governor rate is 3.5; the run has no governor, headhop reads offsets <= 0.05)`);
    for (const f2 of frames) {
      if (f2 < 262 || f2 % 2 === 0) continue;
      const o = path.get(f2)!;
      const row = [...data.get(f2)!.entries()].map(([bar, r]) => { const h = { x: r.chest.x + o.x, y: r.chest.y + o.y }; return `${bar}:${segD(h, r.hN, r.hF).toFixed(3)}`; }).join(' ');
      console.log(`f${f2} off (${o.x.toFixed(3)},${o.y.toFixed(3)}) d ${Math.hypot(o.x, o.y).toFixed(3)} clr ${row}`);
    }
    (globalThis as any).__w324res = { path, maxStep, maxAng };
  }
}
const RES = (globalThis as any).__w324res as { path: Map<number, Vec>; maxStep: number; maxAng: number };
const path = RES.path, maxStep = RES.maxStep, maxAng = RES.maxAng;
if (process.argv.includes('--write')) {
  const keys = frames.map((fr) => [fr / 60, path.get(fr)!.x, path.get(fr)!.y] as [number, number, number]);
  const body = keys.map((k) => `  [${k[0].toFixed(6)}, ${k[1].toFixed(6)}, ${k[2].toFixed(6)}],`).join('\n');
  writeFileSync('src/runheadkeys.ts', `// W.324: the RUN-stage head keys: the head's OFFSET from the chest (world axes), dense over\n// ${keys[0][0].toFixed(6)}..${keys[keys.length - 1][0].toFixed(6)} (f${F0}..f${F1}, one key per 60 Hz run frame). Generated by\n// tools/w324runkeys.ts on the DRAWN chain: the head passes beside the carried shaft (the in-plane\n// normal) so the head centre to the shaft segment (hand-hand chord) is >= ${TARGET} m on all four bars;\n// max offset step ${maxStep.toFixed(4)} m/frame, max neck/head angle step ${maxAng.toFixed(2)} deg/frame.\n// Do not hand-edit: regenerate.\nexport const RUN_HEAD_KEYS_AUTHORED: [number, number, number][] = [\n${body}\n];\n`);
  console.log(`w324runkeys: wrote src/runheadkeys.ts with ${keys.length} keys`);
}
