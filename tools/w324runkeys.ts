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
import { resetDrawLimit } from '../src/rig';
const BARS = [4.6, 4.9, 5.5, 6.0];
const F0 = 240, F1 = 286, FEND = 290;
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
const defAtRaw = (fr: number): Vec => { const m = data.get(fr)!; let sx = 0, sy = 0; for (const r of m.values()) { sx += r.head.x - r.chest.x; sy += r.head.y - r.chest.y; } return { x: sx / m.size, y: sy / m.size }; };
const frames: number[] = []; for (let fr = F0; fr <= F1; fr++) if (data.has(fr)) frames.push(fr);
console.log(`w324runkeys: frames ${frames[0]}..${frames[frames.length - 1]} (${frames.length}); bars per frame ${data.get(266)!.size}`);
const TARGET = 0.17, S = 0.045, ANG = 7.0, BEND = 0.9, SMOOTH = 0.002;
// W.325: the branch. The default drawn run chain is on the psi - al branch
// (neck 84.7 deg, head 86.5 deg); the two-link pose for an offset is
//   tn = psi - al, th = tn + beta   (carried from key to key).
const RN = 0.169, RH = 0.232;
const RAW = (ox0: number, oy0: number): { tn: number; th: number; ox: number; oy: number } => {
  const d0 = Math.hypot(ox0, oy0) || 1;
  const d = Math.max(Math.abs(RN - RH) + 1e-4, Math.min(RN + RH - 1e-4, d0));
  const ox = (ox0 * d) / d0, oy = (oy0 * d) / d0;
  const cb = Math.max(-1, Math.min(1, (d * d - RN * RN - RH * RH) / (2 * RN * RH)));
  const beta = Math.acos(cb);
  const al = Math.asin(Math.max(-1, Math.min(1, (RH * Math.sin(beta)) / d)));
  const tn = Math.atan2(oy, ox) - al;
  return { tn, th: tn + beta, ox, oy };
};
const wA = (u: number) => { while (u > Math.PI) u -= 2 * Math.PI; while (u < -Math.PI) u += 2 * Math.PI; return u; };
const defAt = defAtRaw;
const nodes: Vec[] = [];
const rings = [0.05, 0.06, 0.07, 0.08, 0.09, 0.10, 0.11, 0.12, 0.13, 0.14, 0.15, 0.16, 0.17, 0.18, 0.19, 0.20, 0.21, 0.22, 0.23, 0.24, 0.25, 0.26, 0.27, 0.28, 0.29, 0.30, 0.31, 0.32, 0.33, 0.34, 0.35, 0.36, 0.37, 0.38, 0.385, 0.39, 0.393, 0.3955, 0.397, 0.398, 0.3988, 0.3994, 0.3998, 0.4001, 0.4003, 0.4005, 0.4007, 0.4009, 0.401];
for (const r of rings) for (let a = 0; a < 360; a += 2.5) nodes.push({ x: r * Math.cos(a * Math.PI / 180), y: r * Math.sin(a * Math.PI / 180) });
const DEF0 = defAt(frames[0]), DEF1 = defAt(frames[frames.length - 1]);
nodes.push({ x: DEF0.x, y: DEF0.y }); const I0 = nodes.length - 1;
nodes.push({ x: DEF1.x, y: DEF1.y });
const NN = nodes.length;
const POSE = nodes.map((o) => RAW(o.x, o.y));
const BETA = POSE.map((p) => p.th - p.tn);
const near: number[][] = nodes.map((o, i) => { const l: number[] = []; for (let j = 0; j < NN; j++) { if (j === i) continue; if (Math.hypot(nodes[j].x - o.x, nodes[j].y - o.y) > S + 1e-9) continue; if (Math.abs(wA(POSE[j].tn - POSE[i].tn)) * 180 / Math.PI > ANG || Math.abs(wA(POSE[j].th - POSE[i].th)) * 180 / Math.PI > ANG) continue; if (Math.abs(BETA[j] - BETA[i]) * 180 / Math.PI > BEND) continue; l.push(j); } return l; });
const INF = 1e9;
if (process.argv.includes('--env')) {
  for (const fr of frames) {
    let mb = 999, mo: Vec = { x: 0, y: 0 };
    for (let i = 0; i < NN; i++) { if (clr(fr, nodes[i]).min < TARGET) continue; const p = RAW(nodes[i].x, nodes[i].y); const b = p.th - p.tn; if (b < mb) { mb = b; mo = nodes[i]; } }
    console.log(`env f${fr} min bend ${(mb * 180 / Math.PI).toFixed(1)} at (${mo.x.toFixed(3)},${mo.y.toFixed(3)}) d ${Math.hypot(mo.x, mo.y).toFixed(3)}`);
  }
  process.exit(0);
}
const okF: Uint8Array[] = frames.map((fr) => { const ok = new Uint8Array(NN); for (let i = 0; i < NN; i++) ok[i] = clr(fr, nodes[i]).min >= TARGET ? 1 : 0; return ok; });
let cur = new Float64Array(NN).fill(INF);
const par: Int32Array[] = [];
for (let fi = 0; fi < frames.length; fi++) {
  const fr = frames[fi], dflt = defAt(fr), ok = okF[fi];
  const nx = new Float64Array(NN).fill(INF), pr = new Int32Array(NN).fill(-1);
  if (fi === 0) { nx[I0] = 0; }
  else {
    for (let i = 0; i < NN; i++) {
      const v = cur[i]; if (v >= INF) continue;
      for (const j of near[i]) { if (!ok[j]) continue; const dn = Math.abs(wA(POSE[j].tn - POSE[i].tn)) * 180 / Math.PI, dh = Math.abs(wA(POSE[j].th - POSE[i].th)) * 180 / Math.PI; const c = v + Math.hypot(nodes[j].x - dflt.x, nodes[j].y - dflt.y) + SMOOTH * (dn * dn + dh * dh); if (c < nx[j]) { nx[j] = c; pr[j] = i; } }
    }
  }
  par.push(pr); cur = nx;  if (fi === frames.length - 1) {
    const P1 = RAW(DEF1.x, DEF1.y);
    let bi = -1, bc = INF;
    for (let i = 0; i < NN; i++) {
      if (cur[i] >= bc) continue;
      // end key: within 6 mm of the default offset and within 2.5 deg of the
      // default's own neck/head angles (no pop at the window end either)
      if (Math.hypot(nodes[i].x - DEF1.x, nodes[i].y - DEF1.y) > 0.006) continue;
      if (Math.abs(wA(POSE[i].tn - P1.tn)) * 180 / Math.PI > 2.5 || Math.abs(wA(POSE[i].th - P1.th)) * 180 / Math.PI > 2.5) continue;
      bi = i; bc = cur[i];
    }
    if (bc >= INF) {
      let md = 9, mdi = -1; for (let i = 0; i < NN; i++) if (cur[i] < INF) { const dd = Math.hypot(nodes[i].x - DEF1.x, nodes[i].y - DEF1.y); if (dd < md) { md = dd; mdi = i; } } console.log(`w324runkeys: NO PATH to the default at f${fr}: reachable ${cur.reduce((a, v) => a + (v < INF ? 1 : 0), 0)}, nearest reachable node ${md.toFixed(4)} m from the default at (${nodes[mdi].x.toFixed(3)},${nodes[mdi].y.toFixed(3)}) neck ${(POSE[mdi].tn * 180 / Math.PI).toFixed(1)} head ${(POSE[mdi].th * 180 / Math.PI).toFixed(1)} vs default ${(P1.tn * 180 / Math.PI).toFixed(1)}/${(P1.th * 180 / Math.PI).toFixed(1)}`); process.exit(1);
    }
    const pathIdx: number[] = new Array(frames.length).fill(-1);
    pathIdx[fi] = bi;
    for (let q = fi; q > 0; q--) { pathIdx[q - 1] = par[q][pathIdx[q]]; }
    const path = new Map<number, Vec>();
    frames.forEach((f2, q) => path.set(f2, { x: nodes[pathIdx[q]].x, y: nodes[pathIdx[q]].y }));
    let maxStep = 0, maxStepAt = 0, worst = 9, worstAt = 0, worstB = 0, maxN = 0, maxH = 0, maxNAt = 0, maxHAt = 0, maxB = 0, maxBAt = 0;
    for (let q = 1; q < frames.length; q++) {
      const a = path.get(frames[q - 1])!, b = path.get(frames[q])!;
      const st = Math.hypot(b.x - a.x, b.y - a.y); if (st > maxStep) { maxStep = st; maxStepAt = frames[q]; }
      const pa = RAW(a.x, a.y), pb = RAW(b.x, b.y);
      const dn = Math.abs(wA(pb.tn - pa.tn)) * 180 / Math.PI, dh = Math.abs(wA(pb.th - pa.th)) * 180 / Math.PI;
      if (dn > maxN) { maxN = dn; maxNAt = frames[q]; }
      if (dh > maxH) { maxH = dh; maxHAt = frames[q]; }
      const db = Math.abs((pb.th - pb.tn) - (pa.th - pa.tn)) * 180 / Math.PI; if (db > maxB) { maxB = db; maxBAt = frames[q]; }
    }
    for (const f2 of frames) { const c = clr(f2, path.get(f2)!); if (c.min < worst) { worst = c.min; worstAt = f2; worstB = c.bar; } }
    const xs = frames.map((f2) => f2 / 60), ysx = frames.map((f2) => path.get(f2)!.x), ysy = frames.map((f2) => path.get(f2)!.y);
    const pc = (xs2: number[], ys: number[], x: number) => {
      const n = xs2.length; if (x <= xs2[0]) return ys[0]; if (x >= xs2[n - 1]) return ys[n - 1];
      const h: number[] = [], d: number[] = [];
      for (let i = 0; i < n - 1; i++) { h.push(xs2[i + 1] - xs2[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
      const m: number[] = new Array(n).fill(0); m[0] = d[0]; m[n - 1] = d[n - 2];
      for (let i = 1; i < n - 1; i++) { if (d[i - 1] * d[i] <= 0) m[i] = 0; else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); } }
      let k = 0; while (k < n - 2 && x > xs2[k + 1]) k++;
      const t = (x - xs2[k]) / h[k], t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h[k] * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h[k] * m[k + 1];
    };
    let prev = RAW(pc(xs, ysx, xs[0]), pc(xs, ysy, xs[0]));
    let rowN = 0, rowH = 0, rowB = 0, rowBAt = 0;
    for (let q = 1; q <= (F1 - F0) * 4; q++) {
      const t = xs[0] + q / 240;
      const o = { x: pc(xs, ysx, t), y: pc(xs, ysy, t) };
      const p = RAW(o.x, o.y);
      const dn = Math.abs(wA(p.tn - prev.tn)) * 180 / Math.PI, dh = Math.abs(wA(p.th - prev.th)) * 180 / Math.PI;
      const db = Math.abs((p.th - p.tn) - (prev.th - prev.tn)) * 180 / Math.PI;
      if (dn > rowN) { rowN = dn; } if (dh > rowH) { rowH = dh; } if (db > rowB) { rowB = db; rowBAt = t; }
      prev = p;
    }
    const fmt = (u: number) => (u * 60).toFixed(2);
    console.log(`w324runkeys: path cost ${bc.toFixed(3)}; max offset step ${maxStep.toFixed(4)} m/frame at f${maxStepAt} (cap 0.05); worst clearance at the keys ${worst.toFixed(3)} m at f${worstAt} bar ${worstB} (target ${TARGET}, gate 0.16)`);
    console.log(`w324runkeys: max NECK bend (chest-neck-head) step ${maxB.toFixed(3)} deg/frame at f${maxBAt} (cap ${BEND}; governor 0.875 deg/row = 3.5 deg/frame); max bone turn: neck ${maxN.toFixed(2)} deg/frame at f${maxNAt}, head ${maxH.toFixed(2)} at f${maxHAt}`);
    console.log(`w324runkeys: pchip at 240 Hz: max NECK bend step ${rowB.toFixed(3)} deg/row at f${fmt(rowBAt)} (governor 0.875 deg/row), max bone turn neck ${rowN.toFixed(3)}, head ${rowH.toFixed(3)} deg/row`);
    for (const f2 of frames) {
      if (f2 < 262 || f2 % 2 === 0) continue;
      const o = path.get(f2)!;
      const row = [...data.get(f2)!.entries()].map(([bar, r]) => { const h = { x: r.chest.x + o.x, y: r.chest.y + o.y }; return `${bar}:${segD(h, r.hN, r.hF).toFixed(3)}`; }).join(' ');
      const pv = RAW(o.x, o.y);
      console.log(`f${f2} off (${o.x.toFixed(3)},${o.y.toFixed(3)}) d ${Math.hypot(o.x, o.y).toFixed(3)} neck ${(pv.tn * 180 / Math.PI).toFixed(1)} head ${(pv.th * 180 / Math.PI).toFixed(1)} clr ${row}`);
    }
    (globalThis as any).__w324res = { path, maxStep, maxAng: Math.max(maxN, maxH), rowN, rowH };
  }
}
const RES = (globalThis as any).__w324res as { path: Map<number, Vec>; maxStep: number; maxAng: number; rowN: number; rowH: number };
const path = RES.path, maxStep = RES.maxStep, maxAng = RES.maxAng;
if (process.argv.includes('--write')) {
  const keys = frames.map((fr) => [fr / 60, path.get(fr)!.x, path.get(fr)!.y] as [number, number, number]);
  const body = keys.map((k) => `  [${k[0].toFixed(6)}, ${k[1].toFixed(6)}, ${k[2].toFixed(6)}],`).join('\n');
  writeFileSync('src/runheadkeys.ts', `// W.324: the RUN-stage head keys: the head's OFFSET from the chest (world axes), dense over\n// ${keys[0][0].toFixed(6)}..${keys[keys.length - 1][0].toFixed(6)} (f${F0}..f${F1}, one key per 60 Hz run frame). Generated by\n// tools/w324runkeys.ts on the DRAWN chain: the head passes beside the carried shaft (the in-plane\n// normal) so the head centre to the shaft segment (hand-hand chord) is >= ${TARGET} m on all four bars;\n// max offset step ${maxStep.toFixed(4)} m/frame, max neck/head angle step ${maxAng.toFixed(2)} deg/frame (the psi - al run branch; pchip neck ${RES.rowN.toFixed(3)}, head ${RES.rowH.toFixed(3)} deg/row at 240 Hz).\n// Do not hand-edit: regenerate.\nexport const RUN_HEAD_KEYS_AUTHORED: [number, number, number][] = [\n${body}\n];\n`);
  console.log(`w324runkeys: wrote src/runheadkeys.ts with ${keys.length} keys`);
}
