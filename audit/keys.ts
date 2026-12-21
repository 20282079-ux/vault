// w277-c pass 12: the authored head keys. Calibrates each stored key until its
// PRINTED offset lands on the target, grid-searches the stalled keys for the
// largest smallest margin, writes HEAD_KEYS back to src/rig.ts and prints the
// margin table. Floors: hh 0.262, capsule 0.160, torso 0.150, shoulders 0.062,
// arm line 0.022, crown 0.625, trunk 35 deg.
import { readFileSync, writeFileSync } from 'node:fs';
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig, resetDrawLimit, HEAD_KEYS, setHeadKeys } from '../src/rig';
const DT = 1 / 240;
const segD = (p: any, a: any, b: any) => {
  const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy || 1;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L));
  return Math.hypot(p.x - (a.x + vx * u), p.y - (a.y + vy * u));
};
const rows: { tp: number; f: Frame }[] = [];
resetDrawLimit();
const sim = new VaultSim() as any;
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swung = false, turned = false, lastTick = -1;
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  }
  sim.step(DT);
  const f: Frame = sim.frame();
  if (sim.stage === 'air' || sim.stage === 'done' || sim.stage === 'land') break;
  if (sim.stage !== 'pole') continue;
  const tk = Math.floor(f.time * 60 + 1e-6);
  if (tk === lastTick) continue;
  lastTick = tk;
  rows.push({ tp: f.phaseTime, f });
}
// printed-offset targets [pole, x, y] for 0.55..0.90; 'search' keys get a grid
const TGT: [number, number, number, boolean][] = [
  [0.50, -0.374, -0.144, false], [0.53, -0.309, -0.192, false], [0.56, -0.245, -0.240, false],
  [0.59, -0.180, -0.288, false], [0.62, -0.115, -0.336, true], [0.66, -0.029, -0.400, true],
  [0.68, -0.098, -0.389, false], [0.70, -0.119, -0.383, false], [0.72, -0.127, -0.380, false],
  [0.75, -0.135, -0.377, false], [0.78, -0.135, -0.378, false], [0.80, -0.135, -0.378, false],
  [0.82, -0.131, -0.372, true], [0.84, -0.118, -0.383, false], [0.86, -0.118, -0.383, false],
  [0.888, -0.171, -0.363, false], [0.90, -0.195, -0.350, false],
];
const keys: [number, number, number][] = TGT.map((t) => [t[0], t[1], t[2]]);
const rowAt = (tp: number) => rows.reduce((a, b) => (Math.abs(b.tp - tp) < Math.abs(a.tp - tp) ? b : a));
const meas = (f: Frame) => {
  const rig = buildRig(f); const j = rig.j as any;
  const head = j.head, ch = j.chest, pv = j.pelvis, up = rig.up, fwd = rig.fwd, sg = rig.front >= 0 ? 1 : -1;
  const x = head.x - ch.x, y = head.y - ch.y;
  const depth = (x * fwd.x + y * fwd.y) * sg;
  const hh = Math.min(Math.hypot(head.x - j.handN.x, head.y - j.handN.y), Math.hypot(head.x - j.handF.x, head.y - j.handF.y));
  const midS = { x: (j.shoulderN.x + j.shoulderF.x) / 2, y: (j.shoulderN.y + j.shoulderF.y) / 2 };
  const torso = Math.min(segD(head, pv, ch), segD(head, ch, midS));
  const sho = Math.min(Math.hypot(head.x - j.shoulderN.x, head.y - j.shoulderN.y), Math.hypot(head.x - j.shoulderF.x, head.y - j.shoulderF.y));
  const arm = Math.min(segD(head, j.shoulderN, j.elbowN), segD(head, j.elbowN, j.handN), segD(head, j.shoulderF, j.elbowF), segD(head, j.elbowF, j.handF));
  const hipMid = { x: pv.x - up.x * 0.03, y: pv.y - up.y * 0.03 };
  const td = Math.atan2(ch.y - pv.y, ch.x - pv.x);
  const ha = Math.atan2(head.y - hipMid.y, head.x - hipMid.x);
  let da = Math.abs(ha - td); if (da > Math.PI) da = 2 * Math.PI - da;
  const m = { x, y, depth, hh: hh - 0.262, cap: hh - 0.160, torso: torso - 0.150, sho: sho - 0.062, arm: arm - 0.022, crown: head.y - 0.625, trunk: da * 180 / Math.PI };
  return m;
};
const calib = (ki: number, tx: number, ty: number, passes: number) => {
  const r = rowAt(keys[ki][0]);
  for (let it = 0; it < passes; it++) {
    setHeadKeys(keys);
    const m = meas(r.f);
    keys[ki][1] += tx - m.x; keys[ki][2] += ty - m.y;
  }
};
const minMargin = (m: any) => Math.min(m.hh, m.cap, m.torso, m.sho, m.arm, m.crown, m.trunk <= 35 ? 1 : -1);
// 1) calibrate the fixed keys
for (let ki = 0; ki < TGT.length; ki++) if (!TGT[ki][3]) calib(ki, TGT[ki][1], TGT[ki][2], 6);
// 2) grid search the stalled keys: +-0.06 m, 5 mm, keep the largest smallest margin
for (let ki = 0; ki < TGT.length; ki++) {
  if (!TGT[ki][3]) continue;
  const r = rowAt(keys[ki][0]);
  setHeadKeys(keys); const m0 = meas(r.f);
  const shx = keys[ki][1] - m0.x, shy = keys[ki][2] - m0.y;
  let best = { mm: -9, x: TGT[ki][1], y: TGT[ki][2], m: m0 as any };
  for (let dx = -0.06; dx <= 0.0601; dx += 0.005) for (let dy = -0.06; dy <= 0.0601; dy += 0.005) {
    const tx = TGT[ki][1] + dx, ty = TGT[ki][2] + dy;
    keys[ki][1] = tx + shx; keys[ki][2] = ty + shy;
    for (let it = 0; it < 2; it++) { setHeadKeys(keys); const m = meas(r.f); keys[ki][1] += tx - m.x; keys[ki][2] += ty - m.y; }
    setHeadKeys(keys); const m = meas(r.f);
    const mm = minMargin(m);
    if (mm > best.mm) best = { mm, x: keys[ki][1], y: keys[ki][2], m };
  }
  keys[ki][1] = best.x; keys[ki][2] = best.y;
  console.log(`SEARCH key ${TGT[ki][0]}: moved to printed (${best.m.x.toFixed(3)}, ${best.m.y.toFixed(3)}) = target + (${(best.m.x - TGT[ki][1]).toFixed(3)}, ${(best.m.y - TGT[ki][2]).toFixed(3)}), smallest margin ${best.mm.toFixed(3)} (was ${minMargin(m0).toFixed(3)})`);
}
setHeadKeys(keys);
{ const rp = new URL('../src/rig.ts', import.meta.url).pathname;
  const src = readFileSync(rp, 'utf8');
  const a = src.indexOf('export const HEAD_KEYS'); const b = src.indexOf('];', a) + 2;
  const blk = 'export const HEAD_KEYS: [number, number, number][] = [\n' + keys.map((k) => `  [${k[0].toFixed(3)}, ${k[1].toFixed(3)}, ${k[2].toFixed(3)}]`).join(',\n') + ',\n];';
  writeFileSync(rp, src.slice(0, a) + blk + src.slice(b));
}
let worst = 9;
for (let ki = 0; ki < keys.length; ki++) {
  const r = rowAt(keys[ki][0]);
  const m = meas(r.f); const mm = minMargin(m); if (mm < worst) worst = mm;
  const neg = (v: number) => (v < 0 ? '*' : ' ');
  console.log(`K ${keys[ki][0].toFixed(3)} (row ${r.tp.toFixed(4)}) stored ${keys[ki][1].toFixed(3)} ${keys[ki][2].toFixed(3)} | printed ${m.x.toFixed(3)} ${m.y.toFixed(3)} d ${m.depth.toFixed(3)} | hh ${neg(m.hh)}${m.hh.toFixed(3)} cap ${neg(m.cap)}${m.cap.toFixed(3)} torso ${neg(m.torso)}${m.torso.toFixed(3)} sho ${neg(m.sho)}${m.sho.toFixed(3)} arm ${neg(m.arm)}${m.arm.toFixed(3)} crown ${neg(m.crown)}${m.crown.toFixed(3)} trunk ${m.trunk > 35 ? '*' : ' '}${m.trunk.toFixed(1)}`);
}
console.log(`WORST margin over the keys ${worst.toFixed(3)} (0 = on a floor; * marks a negative margin)`);
