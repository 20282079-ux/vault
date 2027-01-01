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
const bar = Number(process.argv[2] ?? 4.6);
C.BAR_H = bar; resetDrawLimit();
const canvas = createCanvas(W, H); const rend = new Renderer(canvas as any); rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swung = false, turned = false, k = 0, frame = 0; let prev: any = null;
let worstAir = { p: -9, t: 0 }, worstLand = { p: -9, t: 0 }, maxStep: any = {};
while (sim.time < 18) {
  if (sim.stage === 'pole') { if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); } if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); } }
  sim.step(1 / 240); k++;
  if (sim.stage === 'done') break;
  if (k % 4 !== 0) continue;
  const f = sim.frame();
  rend.draw(f, { x: f.root.x - 0.02, y: f.root.y + 0.30, scale: H / 2.05, shake: 0 }, extras);
  const j = (rend as any).prevJoints;
  const dr = (rend as any).lastDrawnOver as { N: boolean; F: boolean };
  if (f.stage === 'air' || f.stage === 'land') {
    const arms = [['N', j.shoulderN, j.elbowN, j.handN, dr.N], ['F', j.shoulderF, j.elbowF, j.handF, dr.F]] as const;
    let line = `f${frame} ${f.stage} ${f.phaseTime.toFixed(3)}`;
    for (const [nm, S, E, Hh, over] of arms) {
      const p = Math.max(pen(j.head, S, E, LIMB.upperArm), pen(j.head, E, Hh, LIMB.foreArm));
      const dU = Math.hypot(j.pelvis.x - j.chest.x, j.pelvis.y - j.chest.y);
      const down = Math.atan2((j.pelvis.y - j.chest.y) / dU, (j.pelvis.x - j.chest.x) / dU);
      let ang = (Math.atan2(E.y - S.y, E.x - S.x) - down) * 180 / Math.PI; ang = ((ang % 360) + 540) % 360 - 180;
      const bendDeg = 180 - Math.acos(Math.max(-1, Math.min(1, ((E.x - S.x) * (Hh.x - E.x) + (E.y - S.y) * (Hh.y - E.y)) / (0.32 * 0.30)))) * 180 / Math.PI;
      const sk = Math.hypot(Hh.y - (f.stage === 'land' ? (0.52) : 0), 0);
      line += ` | ${nm} pen ${p.toFixed(3)} ${over ? 'V' : 'h'} ang ${ang.toFixed(0)} bend ${bendDeg.toFixed(0)}`;
      if (p > 0.03 && over) { if (f.stage === 'air' && p > worstAir.p) worstAir = { p, t: f.phaseTime }; if (f.stage === 'land' && p > worstLand.p) worstLand = { p, t: f.phaseTime }; }
    }
    if (prev) {
      for (const kk of ['shoulderN', 'elbowN', 'handN', 'shoulderF', 'elbowF', 'handF']) {
        const d = Math.hypot(j[kk].x - prev[kk].x, j[kk].y - prev[kk].y);
        const key = f.stage + ':' + kk;
        if (!maxStep[key] || d > maxStep[key].d) maxStep[key] = { d, t: f.phaseTime };
      }
    }
    if ((f.stage === "air" && f.phaseTime > 0.16 && f.phaseTime < 0.32) || (f.stage === "land" && (f.phaseTime < 0.12 || Math.abs(f.phaseTime - 0.30) < 0.02 || Math.abs(f.phaseTime - 0.55) < 0.02 || Math.abs(f.phaseTime - 0.70) < 0.02 || Math.abs(f.phaseTime - 0.90) < 0.02))) console.log(line);
    prev = { shoulderN: { ...j.shoulderN }, elbowN: { ...j.elbowN }, handN: { ...j.handN }, shoulderF: { ...j.shoulderF }, elbowF: { ...j.elbowF }, handF: { ...j.handF } };
    if (f.stage === "land" && f.phaseTime > 1.05) break;
  }
  frame++;
}
console.log(`bar ${bar} worst VISIBLE air pen ${worstAir.p.toFixed(3)} @air ${worstAir.t.toFixed(3)}; land ${worstLand.p.toFixed(3)} @land ${worstLand.t.toFixed(3)}`);
console.log('maxStep', JSON.stringify(Object.fromEntries(Object.entries(maxStep).map(([k, v]: any) => [k, +v.d.toFixed(3) + '@' + v.t.toFixed(2)]))));
