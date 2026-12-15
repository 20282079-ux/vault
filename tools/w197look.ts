// Buffy's own look: render frames at given stage/times.
//   npx tsx tools/w197look.ts out.png run:4.60 run:4.65 run:4.70 run:4.72 air:1.0 land:0.3
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { readVault } from './w178glitch';

const [out, ...picks] = process.argv.slice(2);
const W = 300;
const H = 280;
(globalThis as unknown as { window: unknown }).window = {
  devicePixelRatio: 1,
  innerWidth: W,
  innerHeight: H,
  addEventListener() {},
  removeEventListener() {},
};
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as unknown as HTMLCanvasElement);
rend.W = W;
rend.H = H;
rend.dpr = 1;
type Ctx = ReturnType<ReturnType<typeof createCanvas>['getContext']>;
const rows = readVault();
const shots = picks.map((p) => {
  const [stage, ts] = p.split(':');
  const t = parseFloat(ts);
  const row = rows.filter((r) => r.stage === stage).sort((a, b) => Math.abs(a.time - t) - Math.abs(b.time - t))[0];
  if (!row) throw new Error(`no frame for ${p}`);
  const j = row.j;
  const cam: Cam = process.env.WIDE ? { x: 0, y: 3.2, scale: H / 6.4, shake: 0 } : { x: j.pelvis.x + (j.chest.x - j.pelvis.x) * 0.4, y: j.pelvis.y + (j.chest.y - j.pelvis.y) * 0.4, scale: H / 3.2, shake: 0 };
  return { f: row.f, cam, label: `${row.stage} f${row.frame} t${row.time.toFixed(2)}` };
});
const sheet = createCanvas(W * shots.length, H);
const ctx = sheet.getContext('2d') as unknown as Ctx;
ctx.fillStyle = '#070d15';
ctx.fillRect(0, 0, W * shots.length, H);
shots.forEach((s, i) => {
  rend.draw(s.f, s.cam, extras);
  ctx.drawImage(canvas as unknown as Parameters<Ctx['drawImage']>[0], i * W, 0, W, H);
  ctx.fillStyle = 'rgba(233,225,205,0.92)';
  ctx.font = '10px monospace';
  ctx.fillText(s.label, i * W + 5, 14);
});
mkdirSync('stills', { recursive: true });
writeFileSync(out, sheet.toBuffer('image/png'));
console.log(`${out} ${W * shots.length}x${H}`);
