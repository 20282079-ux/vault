import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { VaultSim, type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';
const W = 520, H = 460, OUT = 'shots/w56b';
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any); rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
const shots: { f: Frame; cam: Cam; label: string }[] = [];
let i = 0, next = 2.55;
while (sim.stage === 'run' && i++ < 4800 && shots.length < 12) {
  if (sim.stageTime >= next) {
    const f = sim.frame(); const r = buildRig(f); const j: any = r.j;
    shots.push({ f: structuredClone(f), cam: { x: j.pelvis.x + 0.35, y: 1.05, scale: H / 2.3, shake: 0 }, label: `t ${sim.stageTime.toFixed(2)} hip ${j.pelvis.y.toFixed(2)} low ${Math.min(j.ankleN.y, j.ankleF.y).toFixed(2)}` });
    next += 0.04;
  }
  sim.step(1 / 240);
}
const sheet = createCanvas(W * 4, H * 3); const ctx = sheet.getContext('2d') as any;
ctx.fillStyle = '#070d15'; ctx.fillRect(0, 0, W * 4, H * 3);
shots.forEach((s, k) => { rend.draw(s.f, s.cam, extras); ctx.drawImage(canvas as any, (k % 4) * W, Math.floor(k / 4) * H, W, H); ctx.fillStyle = 'rgba(233,225,205,0.9)'; ctx.font = '12px monospace'; ctx.fillText(s.label, (k % 4) * W + 8, Math.floor(k / 4) * H + 16); });
mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/stride.png`, sheet.toBuffer('image/png'));
console.log('done', shots.length);
