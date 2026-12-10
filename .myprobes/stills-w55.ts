import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim, type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const W = 720;
const H = 620;
const OUT = 'shots/w55b';
(globalThis as unknown as { window: unknown }).window = {
  devicePixelRatio: 1, innerWidth: W, innerHeight: H,
  addEventListener() {}, removeEventListener() {},
};

const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as unknown as HTMLCanvasElement);
rend.W = W; rend.H = H; rend.dpr = 1;

interface Shot { f: Frame; cam: Cam; label: string; }
type Ctx = ReturnType<ReturnType<typeof createCanvas>['getContext']>;
function drawTo(ctx: Ctx, s: Shot, x: number, y: number, w: number, h: number): void {
  rend.draw(s.f, s.cam, extras);
  ctx.drawImage(canvas as unknown as Parameters<Ctx['drawImage']>[0], x, y, w, h);
  ctx.fillStyle = 'rgba(233,225,205,0.9)';
  ctx.font = '13px monospace';
  ctx.fillText(s.label, x + 10, y + 20);
}
function strip(name: string, shots: Shot[], cols: number, cw = W, ch = H): void {
  const rows = Math.ceil(shots.length / cols);
  const sheet = createCanvas(cw * cols, ch * rows);
  const ctx = sheet.getContext('2d') as unknown as Ctx;
  ctx.fillStyle = '#070d15';
  ctx.fillRect(0, 0, cw * cols, ch * rows);
  shots.forEach((s, i) => drawTo(ctx, s, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.png`, sheet.toBuffer('image/png'));
  console.log(`${OUT}/${name}.png ${cw*cols}x${ch*rows} ${shots.length}`);
}

const sideCam = (f: Frame, heightM: number): Cam => {
  const r = buildRig(f);
  const p = r.j.pelvis;
  return { x: p.x, y: p.y - heightM * 0.02, scale: H / heightM, shake: 0 };
};

// run cycle: full stride, side
{
  const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  const shots: Shot[] = [];
  const want = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85];
  let i = 0;
  while (sim.stage === 'run' && shots.length < want.length && i++ < 240 * 20) {
    const p = (((sim.hipX - C.START_X) / (2 * C.STEP_LEN)) % 1 + 1) % 1;
    if (sim.stageTime > 1.2 && Math.abs(p - want[shots.length]) < 0.004) {
      const f = sim.frame();
      shots.push({ f: structuredClone(f), cam: sideCam(f, 3.1), label: `stride p ${p.toFixed(2)} t ${sim.stageTime.toFixed(2)}` });
    }
    sim.step(1 / 240);
  }
  strip('run-cycle', shots, 3);
}

// carry: whole body + pole, side view over the last stretch of the run
{
  const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  const shots: Shot[] = [];
  const times = [0.8, 2.6, 3.9, 4.45];
  let i = 0;
  while (sim.stage === 'run' && shots.length < times.length && i++ < 240 * 20) {
    if (sim.stageTime >= times[shots.length]) {
      const f = sim.frame();
      shots.push({ f: structuredClone(f), cam: sideCam(f, 3.4), label: `carry t ${sim.stageTime.toFixed(2)} s` });
    }
    sim.step(1 / 240);
  }
  strip('carry-side', shots, 2);
}
