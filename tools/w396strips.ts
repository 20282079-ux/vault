// W.396: run stance strips (before/after), game camera, drawn 60 Hz frames.
//   npx tsx tools/w396strips.ts <outdir> [bar]
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';
const outdir = process.argv[2] ?? 'audit/w396';
const bar = +(process.argv[3] ?? 0);
mkdirSync(outdir, { recursive: true });
const W = 320, H = 260;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
if (bar) C.BAR_H = bar;
resetDrawLimit();
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any);
rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any;
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let k = 0, fr = 0;
const thumbs: { cap: string; img: any }[] = [];
const FROM = 30, TO = 46;
while (sim.stage === 'run' && fr <= TO) {
  sim.step(1 / 240); k++;
  if (k % 4 !== 0) continue;
  const f = sim.frame();
  const pg = { x: f.root.x, y: f.root.y };
  rend.draw(f, { x: pg.x - 0.02, y: pg.y - 0.15, scale: H / 1.6, shake: 0 }, extras);
  if (fr >= FROM) {
    const tag = `f${fr} ${f.footNear?.planted ? 'N-plant' : ''}${f.footFar?.planted ? ' F-plant' : ''}`;
    thumbs.push({ cap: tag, img: canvas.toBuffer('image/png') });
  }
  fr++;
}
// compose 4 x n grid
const cols = 4, rows = Math.ceil(thumbs.length / cols);
const sheet = createCanvas(cols * W, rows * H);
const g = sheet.getContext('2d');
g.fillStyle = '#111'; g.fillRect(0, 0, cols * W, rows * H);
const { loadImage } = await import('@napi-rs/canvas');
for (let i = 0; i < thumbs.length; i++) {
  const im = await loadImage(thumbs[i].img);
  const x = (i % cols) * W, y = Math.floor(i / cols) * H;
  g.drawImage(im, x, y);
  g.fillStyle = '#fff'; g.font = '14px sans-serif';
  g.fillText(thumbs[i].cap, x + 6, y + 18);
}
const name = `${outdir}/run_${(bar || C.BAR_H).toFixed(2)}.png`;
(await import('node:fs')).writeFileSync(name, sheet.toBuffer('image/png'));
console.log('wrote', name);
