// W.178: the five worst glitch frames, drawn by the game's own renderer.
//
//   npx tsx tools/w178still.ts
//
// Reads the same 60 Hz chain as tools/w178glitch.ts and renders the five worst
// frames (the worst problem per frame) into stills/w178-glitch.png.
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { readVault, analyze } from './w178glitch';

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
const probs = analyze(rows);
// the worst problem per frame, then the five worst frames
const worst = new Map<number, (typeof probs)[number]>();
for (const p of probs) if (!worst.has(p.frame)) worst.set(p.frame, p);
const picks = [...worst.values()].sort((a, b) => b.value - a.value).slice(0, 5);
const shots = picks.map((p) => {
  const r = rows.find((x) => x.frame === p.frame)!;
  const j = r.j;
  const cam: Cam = { x: j.pelvis.x + (j.chest.x - j.pelvis.x) * 0.4, y: j.pelvis.y + (j.chest.y - j.pelvis.y) * 0.4, scale: H / 2.6, shake: 0 };
  console.log(`f${p.frame} ${p.stage} t${p.time.toFixed(2)} ${p.kind} ${p.joint} ${p.value.toFixed(3)}`);
  return { f: r.f, cam, label: `${p.stage} ${p.time.toFixed(2)}  ${p.kind} ${p.joint} ${p.value.toFixed(2)}` };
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
writeFileSync('stills/w178-glitch.png', sheet.toBuffer('image/png'));
console.log(`stills/w178-glitch.png ${W * shots.length}x${H} ${shots.length} frames`);
