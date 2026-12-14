// W.177: the air's and the land's drawn arms, from the game's own renderer,
// on the renderer's own chain (the previous elbow + its direction + the seam).
//
//   npx tsx tools/w177arms.ts [air|land] [zoom]
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { readLand } from './landread';

const W = 380;
const H = 330;
const WHICH = (process.argv[2] ?? 'land') as 'air' | 'land';
const ZOOM = Number(process.argv[3] ?? 2.4);
const AT = WHICH === 'air' ? [0.05, 0.10, 0.15, 0.25] : [0.10, 0.15, 0.20, 0.30];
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
const rows = readLand().filter((r) => r.stage === WHICH);
const shots: { f: Frame; cam: Cam; label: string }[] = [];
for (const t of AT) {
  const row = rows.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  const j = row.j;
  const cam = { x: j.pelvis.x + (j.chest.x - j.pelvis.x) * 0.4, y: j.pelvis.y + (j.chest.y - j.pelvis.y) * 0.4, scale: H / ZOOM, shake: 0 };
  shots.push({ f: row.frameData, cam, label: `${WHICH} ${row.t.toFixed(2)}  bend ${row.bendN.toFixed(0)}/${row.bendF.toFixed(0)}  el-sh ${row.elbowAboveN.toFixed(2)}/${row.elbowAboveF.toFixed(2)}` });
  console.log(`${WHICH} ${row.t.toFixed(3)}  bend ${row.bendN.toFixed(1)}/${row.bendF.toFixed(1)}  elbow above shoulder ${row.elbowAboveN.toFixed(3)}/${row.elbowAboveF.toFixed(3)}`);
}
const sheet = createCanvas(W * shots.length, H);
const ctx = sheet.getContext('2d') as unknown as Ctx;
ctx.fillStyle = '#070d15';
ctx.fillRect(0, 0, W * shots.length, H);
shots.forEach((s, i) => {
  rend.draw(s.f, s.cam, extras);
  const x = i * W;
  ctx.drawImage(canvas as unknown as Parameters<Ctx['drawImage']>[0], x, 0, W, H);
  ctx.fillStyle = 'rgba(233,225,205,0.92)';
  ctx.font = '10px monospace';
  ctx.fillText(s.label, x + 5, 14);
});
mkdirSync('stills', { recursive: true });
writeFileSync(`stills/w177-${WHICH}.png`, sheet.toBuffer('image/png'));
console.log(`stills/w177-${WHICH}.png ${W * shots.length}x${H} ${shots.length} frames`);
