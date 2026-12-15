// W.187: three strips, drawn by the game's own renderer.
//
//   npx tsx tools/w182still.ts
//
// stills/w187-seam.png    the release (the pole->air seam) and the 20 frames
//                        after it: the hands leaving the shaft.
// stills/w187-run.png the air->land seam and the worst bone-length frame.
// stills/w187-carry.png    the second stride (the 2a dip) and its neighbours.
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { readVault } from './w178glitch';

const W = 380;
const H = 330;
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
const byFrame = new Map(rows.map((r) => [r.frame, r]));

const strip = (path: string, picks: { frame: number; label: string }[]): void => {
  const shots = picks.map((p) => {
    const r = byFrame.get(p.frame);
    if (!r) throw new Error(`no frame ${p.frame}`);
    const j = r.j;
    const cam: Cam = {
      x: j.pelvis.x + (j.chest.x - j.pelvis.x) * 0.4,
      y: j.pelvis.y + (j.chest.y - j.pelvis.y) * 0.4,
      scale: H / 3.2,
      shake: 0,
    };
    return { f: r.f, cam, label: p.label };
  });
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
  writeFileSync(path, sheet.toBuffer('image/png'));
  console.log(`${path} ${W * shots.length}x${H} ${shots.length} frames`);
};

// W.183's picks.
const at = (t: number): number => {
  let best = rows[0];
  for (const r of rows) if (Math.abs(r.time - t) < Math.abs(best.time - t)) best = r;
  return best.frame;
};
const seam = rows.findIndex((r) => r.stage === 'land');

strip('stills/w187-seam.png',
  [-6, -4, -2, -1, 0, 1, 3, 5].map((d) => {
    const r = rows[Math.max(0, Math.min(rows.length - 1, (seam > 0 ? seam : 0) + d))];
    return { frame: r.frame, label: `${d >= 0 ? '+' : ''}${d} f${r.frame} t${r.time.toFixed(2)}` };
  }));

strip('stills/w187-run.png', [
  { frame: at(2.88), label: 't2.88 the pole near the thigh' },
  { frame: at(2.93), label: 't2.93' },
  { frame: at(2.95), label: 't2.95 the 0.0 cm point' },
  { frame: at(2.98), label: 't2.98' },
  { frame: at(3.03), label: 't3.03' },
]);

strip('stills/w187-carry.png', [
  { frame: at(4.50), label: 't4.50 the hand-over begins' },
  { frame: at(4.54), label: 't4.54' },
  { frame: at(4.56), label: 't4.56 the 10.8 mm/frame seat' },
  { frame: at(4.58), label: 't4.58' },
  { frame: at(4.62), label: 't4.62' },
]);
