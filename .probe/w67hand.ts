import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { VaultSim, type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const W = 900, H = 520, OUT = process.env.OUT ?? 'shots/w67m';
(globalThis as unknown as { window: unknown }).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener(){}, removeEventListener(){} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as unknown as HTMLCanvasElement);
rend.W = W; rend.H = H; rend.dpr = 1;
interface Shot { f: Frame; cam: Cam; label: string; }
type Ctx = ReturnType<ReturnType<typeof createCanvas>['getContext']>;
function drawTo(ctx: Ctx, s: Shot, x: number, y: number, w: number, h: number): void {
  rend.draw(s.f, s.cam, extras);
  ctx.drawImage(canvas as unknown as Parameters<Ctx['drawImage']>[0], x, y, w, h);
  ctx.fillStyle = 'rgba(233,225,205,0.95)'; ctx.font = 'bold 15px monospace';
  ctx.fillText(s.label, x + 10, y + 22);
}
function strip(name: string, shots: Shot[], cols: number, cw = W, ch = H): void {
  const rows = Math.ceil(shots.length / cols);
  const sheet = createCanvas(cw * cols, ch * rows);
  const ctx = sheet.getContext('2d') as unknown as Ctx;
  ctx.fillStyle = '#070d15'; ctx.fillRect(0, 0, cw * cols, ch * rows);
  shots.forEach((s, i) => drawTo(ctx, s, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.png`, sheet.toBuffer('image/png'));
  console.log(`${OUT}/${name}.png ${cw*cols}x${ch*rows} ${shots.length}`);
}
const sideCam = (f: Frame, heightM: number, zoom = 1): Cam => {
  const r = buildRig(f); const p = r.j.pelvis;
  return { x: p.x, y: p.y - heightM * 0.02, scale: (H / heightM) * zoom, shake: 0 };
};

const T0 = Number(process.env.T0 ?? 10.00), SPAN = Number(process.env.SPAN ?? 0.72), N = Number(process.env.N ?? 8);
const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
const shots: Shot[] = []; const close: Shot[] = [];
let i = 0;
let poleFrames = 0;
while ((sim.stage === 'run' || (sim.stage === 'pole' && poleFrames < 14)) && i++ < 240 * 20) {
  if (sim.stage === 'pole') poleFrames++;
  const want = T0 + (shots.length * SPAN) / N;
  if ((sim.stage === 'run' ? sim.stageTime : 10 + sim.stageTime) >= want && shots.length < N) {
    const f = sim.frame(); const fr = structuredClone(f) as Frame;
    shots.push({ f: fr, cam: sideCam(f, 3.4), label: `t ${sim.stageTime.toFixed(3)}` });
    close.push({ f: structuredClone(f), cam: sideCam(f, 1.5, 1.5), label: `t ${sim.stageTime.toFixed(3)}` });
  }
  sim.step(1 / 240);
}
strip('wide', shots, 4);
strip('hip', close, 4);
