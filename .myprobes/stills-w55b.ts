import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim, type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const W = 560; const H = 480; const OUT = 'shots/w55b';
(globalThis as unknown as { window: unknown }).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as unknown as HTMLCanvasElement);
rend.W = W; rend.H = H; rend.dpr = 1;
type Ctx = ReturnType<ReturnType<typeof createCanvas>['getContext']>;
function strip(name: string, shots: {f: Frame; cam: Cam; label: string}[], cols: number): void {
  const rows = Math.ceil(shots.length / cols);
  const sheet = createCanvas(W * cols, H * rows);
  const ctx = sheet.getContext('2d') as unknown as Ctx;
  ctx.fillStyle = '#070d15'; ctx.fillRect(0, 0, W * cols, H * rows);
  shots.forEach((s, i) => {
    rend.draw(s.f, s.cam, extras);
    ctx.drawImage(canvas as unknown as Parameters<Ctx['drawImage']>[0], (i % cols) * W, Math.floor(i / cols) * H, W, H);
    ctx.fillStyle = 'rgba(233,225,205,0.9)'; ctx.font = '12px monospace';
    ctx.fillText(s.label, (i % cols) * W + 8, Math.floor(i / cols) * H + 16);
  });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.png`, sheet.toBuffer('image/png'));
  console.log(`${OUT}/${name}.png ${W*cols}x${H*rows} ${shots.length}`);
}

const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
const shots: {f: Frame; cam: Cam; label: string}[] = [];
let i = 0; let next = 3.0; const dt = 1/240;
while (sim.stage === 'run' && i++ < 240 * 20) {
  if (sim.stageTime >= next && shots.length < 12) {
    const f = sim.frame();
    const r = buildRig(f);
    // draw with a ground line visible: camera at hip height, 2.2 m tall frame
    const footY = Math.min(r.j.ankleN.y, r.j.ankleF.y);
    shots.push({ f: structuredClone(f), cam: { x: r.j.pelvis.x, y: 1.2, scale: H / 2.2, shake: 0 }, label: `t ${sim.stageTime.toFixed(2)} lowFoot ${footY.toFixed(3)}` });
    next += 0.035;
  }
  sim.step(dt);
}
strip('stride-dense', shots, 4);
