// W.308: dump the drawn chain (renderer rend.prevJoints) around a frame range.
//   tsx tools/drawnprobe.ts <bar> <fromFrame> <toFrame> [--strip outdir]
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit, type Joints } from '../src/rig';

const bar = Number(process.argv[2] ?? 5.5);
const from = Number(process.argv[3] ?? 335);
const to = Number(process.argv[4] ?? 360);
const stripAt = process.argv.indexOf('--strip');
const outDir = stripAt >= 0 ? process.argv[stripAt + 1] : '';
const W = 1280, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const D = 180 / Math.PI;
const ang = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }): number => {
  const u = { x: a.x - b.x, y: a.y - b.y }, v = { x: c.x - b.x, y: c.y - b.y };
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)))) * D;
};
const step = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

if (outDir) mkdirSync(outDir, { recursive: true });
C.BAR_H = bar;
resetDrawLimit();
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any);
rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any;
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swung = false, turned = false, k = 0, frame = 0;
let prev: Joints | null = null;
console.log('frame stage  t      elbowN  elbowF  shoulderN-ElbowN-handN  steps: elbowN elbowF handF shoulderN');
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  }
  sim.step(1 / 240);
  k++;
  if (sim.stage === 'done') break;
  if (k % 4 !== 0) continue;
  const f = sim.frame();
  // centre the strip on the athlete's drawn shoulders, zoomed like the stills' close crop
  const pg = { x: f.root.x, y: f.root.y + 0.25 };
  const cam = { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 };
  rend.draw(f, cam, extras);
  const j = (rend as any).prevJoints as Joints;
  if (frame >= from && frame <= to) {
    const eN = ang(j.shoulderN, j.elbowN, j.handN), eF = ang(j.shoulderF, j.elbowF, j.handF);
    const sN = ang(j.chest, j.shoulderN, j.elbowN), sF = ang(j.chest, j.shoulderF, j.elbowF);
    console.log(
      `${String(frame).padStart(4)} ${f.stage.padEnd(5)} ${f.phaseTime.toFixed(3)}  ${eN.toFixed(1).padStart(6)}  ${eF.toFixed(1).padStart(6)}  sN ${sN.toFixed(1).padStart(6)} sF ${sF.toFixed(1).padStart(6)}  steps:` +
        (prev ? ` elN ${(step(prev.elbowN, j.elbowN) * 100).toFixed(1)} elF ${(step(prev.elbowF, j.elbowF) * 100).toFixed(1)} handF ${(step(prev.handF, j.handF) * 100).toFixed(1)} shN ${(step(prev.shoulderN, j.shoulderN) * 100).toFixed(1)} cm` : ''),
    );
    if (outDir) {
      // crop around the shoulders/arms at 3x the game still crop
      const cx = (j.shoulderN.x + j.shoulderF.x + j.elbowN.x + j.elbowF.x + j.handN.x + j.handF.x) / 6;
      const cy = (j.shoulderN.y + j.shoulderF.y + j.elbowN.y + j.elbowF.y + j.handN.y + j.handF.y) / 6;
      rend.draw(f, { x: cx, y: cy, scale: 260, shake: 0 }, extras);
      writeFileSync(`${outDir}/f${frame}.png`, canvas.toBuffer('image/png'));
      rend.draw(f, cam, extras);
    }
  }
  prev = { ...j };
  frame++;
}
