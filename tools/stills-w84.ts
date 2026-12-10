// PASS W.84: the tight leg strip the owner asked for.
//
//   npx tsx tools/stills-w84.ts            -> shots/w84/legs-w84.png
//   (on the base) the same tool writes    -> shots/w84/legs-<tag>.png
//
// 60 Hz drawn frames from air 1.80 through land 0.14, framed on the legs (a
// 1.35 m window round the knees), the drawn knee flexion of both legs on each
// frame. The seam is in the middle of the strip, one sheet, no gaps.
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { VaultSim, C, type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const W = 340;
const H = 300;
const TAG = process.argv[2] ?? 'w84';
const OUT = 'shots/w84';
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

const V = (x: number, y: number) => ({ x, y });
const flex = (h: { x: number; y: number }, k: { x: number; y: number }, a: { x: number; y: number }): number => {
  const u = V(h.x - k.x, h.y - k.y);
  const v = V(a.x - k.x, a.y - k.y);
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};

type Shot = { f: Frame; cam: Cam; label: string };

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const shots: Shot[] = [];
let n = 0;
while (sim.time < 18 && shots.length < 60) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) {
      swing = true;
      sim.swing();
    }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) {
      turn = true;
      sim.turn();
    }
  }
  sim.step(1 / 240);
  n++;
  if (sim.stage === 'done') break;
  const f = sim.frame();
  const take =
    (f.stage === 'air' && f.phaseTime >= 1.8) || (f.stage === 'land' && f.phaseTime <= 0.14);
  if (!take || n % 4 !== 0) continue;
  const j = buildRig(f).j;
  const mid = V((j.kneeN.x + j.kneeF.x) / 2, (j.kneeN.y + j.kneeF.y) / 2);
  shots.push({
    f: structuredClone(f),
    cam: { x: mid.x + 0.12, y: mid.y, scale: H / 1.35, shake: 0 },
    label: `${f.stage} ${f.phaseTime.toFixed(3)}  N ${flex(j.hipN, j.kneeN, j.ankleN).toFixed(1)}  F ${flex(j.hipF, j.kneeF, j.ankleF).toFixed(1)}`,
  });
}

const cols = 6;
const rows = Math.ceil(shots.length / cols);
const sheet = createCanvas(W * cols, H * rows);
const ctx = sheet.getContext('2d') as unknown as Ctx;
ctx.fillStyle = '#070d15';
ctx.fillRect(0, 0, W * cols, H * rows);
shots.forEach((s, i) => {
  rend.draw(s.f, s.cam, extras);
  const x = (i % cols) * W;
  const y = Math.floor(i / cols) * H;
  ctx.drawImage(canvas as unknown as Parameters<Ctx['drawImage']>[0], x, y, W, H);
  ctx.fillStyle = 'rgba(233,225,205,0.92)';
  ctx.font = '12px monospace';
  ctx.fillText(s.label, x + 8, y + 18);
});
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/legs-${TAG}.png`, sheet.toBuffer('image/png'));
console.log(`${OUT}/legs-${TAG}.png  ${cols * W}x${rows * H}  ${shots.length} frames`);
