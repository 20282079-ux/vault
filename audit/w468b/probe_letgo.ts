import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim, type Vec } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { LIMB, L, resetDrawLimit } from '../src/rig';
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const lerpR = (r: readonly [number, number], u: number): number => r[0] + (r[1] - r[0]) * u;
const pen = (p: Vec, a: Vec, b: Vec, rad: readonly [number, number]): number => {
  const abx = b.x - a.x, aby = b.y - a.y; const l2 = abx * abx + aby * aby || 1e-12;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
  return L.headR + lerpR(rad, u) - Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
};
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar; resetDrawLimit();
  const canvas = createCanvas(W, H); const rend = new Renderer(canvas as any); rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, k = 0, frame = 0; let prev: any = null;
  const tRel = C.TURN_IDEAL + C.RELEASE_DELAY;
  let wAir = { p: -9, t: 0 }, wLand = { p: -9, t: 0 }, wPoleV = { p: -9, t: 0 };
  const step: any = {}; const seam: any = {}; let lg: any = null, pStep = 0, aStep = 0, prevStage = '';
  while (sim.time < 18) {
    if (sim.stage === 'pole') { if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); } if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); } }
    sim.step(1 / 240); k++;
    if (sim.stage === 'done') break;
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    rend.draw(f, { x: f.root.x - 0.02, y: f.root.y + 0.30, scale: H / 2.05, shake: 0 }, extras);
    const j = (rend as any).prevJoints;
    const dr = (rend as any).lastDrawnOver as { N: boolean; F: boolean };
    const down = Math.atan2(j.pelvis.y - j.chest.y, j.pelvis.x - j.chest.x);
    const rel = (S: Vec, E: Vec) => { let a = (Math.atan2(E.y - S.y, E.x - S.x) - down) * 180 / Math.PI; return ((a % 360) + 540) % 360 - 180; };
    const pN = Math.max(pen(j.head, j.shoulderN, j.elbowN, LIMB.upperArm), pen(j.head, j.elbowN, j.handN, LIMB.foreArm));
    const pF = Math.max(pen(j.head, j.shoulderF, j.elbowF, LIMB.upperArm), pen(j.head, j.elbowF, j.handF, LIMB.foreArm));
    if (f.stage === 'pole' && f.phaseTime > tRel - 0.50) {
      if (f.phaseTime <= tRel + 0.001) lg = { t: f.phaseTime, dn: rel(j.shoulderN, j.elbowN), df: rel(j.shoulderF, j.elbowF) };
      if (dr.F && pF > wPoleV.p) wPoleV = { p: pF, t: f.phaseTime };
      if (dr.N && pN > wPoleV.p) wPoleV = { p: pN, t: f.phaseTime };
    }
    if (f.stage === 'air' || f.stage === 'land') {
      if (f.stage === 'air' && dr.F && pF > wAir.p) wAir = { p: pF, t: f.phaseTime };
      if (f.stage === 'air' && dr.N && pN > wAir.p) wAir = { p: pN, t: f.phaseTime };
      if (f.stage === 'land' && dr.F && pF > wLand.p) wLand = { p: pF, t: f.phaseTime };
      if (f.stage === 'land' && dr.N && pN > wLand.p) wLand = { p: pN, t: f.phaseTime };
      if (prev) {
        for (const kk of ['shoulderN', 'elbowN', 'handN', 'shoulderF', 'elbowF', 'handF']) {
          const d = Math.hypot(j[kk].x - prev[kk].x, j[kk].y - prev[kk].y);
          const key = f.stage + ':' + kk;
          if (!step[key] || d > step[key].d) step[key] = { d, t: f.phaseTime };
        }
        if (f.stage === 'land' && prevStage === 'air') {
          for (const kk of ['elbowN', 'handN', 'elbowF', 'handF', 'shoulderN', 'shoulderF']) seam[kk] = Math.hypot(j[kk].x - prev[kk].x, j[kk].y - prev[kk].y);
        }
      }
      prev = { shoulderN: { ...j.shoulderN }, elbowN: { ...j.elbowN }, handN: { ...j.handN }, shoulderF: { ...j.shoulderF }, elbowF: { ...j.elbowF }, handF: { ...j.handF } };
    } else if (prev) prev = null;
    prevStage = f.stage;
    if (f.stage === 'land' && f.phaseTime > 1.06) break;
    frame++;
  }
  const fmt = (o: any) => Object.entries(o).map(([k, v]: any) => `${k.slice(0, 6)}${k.slice(-1)} ${v.d ?? v}@${(v.t ?? 0).toFixed(2)}`).join(' ');
  console.log(`bar ${bar}: let-go F ${lg?.df.toFixed(0)} N ${lg?.dn.toFixed(0)} | VIS pole ${wPoleV.p.toFixed(3)}@${wPoleV.t.toFixed(3)} air ${wAir.p.toFixed(3)}@${wAir.t.toFixed(3)} land ${wLand.p.toFixed(3)}@${wLand.t.toFixed(3)}`);
  console.log(`  steps ${fmt(step)}`);
  console.log(`  seam ${Object.entries(seam).map(([k, v]: any) => k + ' ' + v.toFixed(3)).join(' ')}`);
}
