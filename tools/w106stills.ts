// W.106 stills: air 1.60/1.80/2.10 and land 0.10/0.20/0.30/0.40/0.45/0.58,
// drawn through the renderer's own chain (every air/land frame is drawn so the
// renderer's prev-elbow walk is the game's).
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim, type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const W = 420;
const H = 340;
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

const targets: [string, number, string][] = [
  ['air', 1.6, 'air 1.60'],
  ['air', 1.8, 'air 1.80'],
  ['air', 2.1, 'air 2.10'],
  ['land', 0.05, 'land 0.05'],
  ['land', 0.15, 'land 0.15'],
  ['land', 0.25, 'land 0.25'],
  ['land', 0.35, 'land 0.35'],
  ['land', 0.45, 'land 0.45'],
  ['land', 0.6, 'land 0.60'],
];

const cols = 3;
const rows = Math.ceil(targets.length / cols);
const sheet = createCanvas(W * cols, H * rows);
const ctx = sheet.getContext('2d') as unknown as Ctx;
ctx.fillStyle = '#070d15';
ctx.fillRect(0, 0, W * cols, H * rows);
let made = 0;
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const camAt = (f: Frame): Cam => {
  const j = buildRig(f).j;
  const pts = [j.shoulderN, j.shoulderF, j.elbowN, j.elbowF, j.handN, j.handF, j.head, j.pelvis, j.kneeN, j.kneeF];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const w = Math.max(1.15, Math.max(...xs) - Math.min(...xs) + 0.3);
  return { x: cx, y: cy, scale: Math.min(W / w, H / (Math.max(...ys) - Math.min(...ys) + 0.3)), shake: 0 };
};
let next = 0;
while (sim.time < 18 && next < targets.length) {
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
  if (sim.stage === 'done') break;
  const f = sim.frame();
  const [stage, t] = targets[next];
  const hit = f.stage === stage && f.phaseTime >= t - 0.002 && f.phaseTime <= t + 0.002;
  const cam = camAt(f);
  rend.draw(f, cam, extras);
  if (hit) {
    const jj = buildRig(f).j;
    console.log(targets[made][2], `handN (${jj.handN.x.toFixed(2)},${jj.handN.y.toFixed(2)}) handF (${jj.handF.x.toFixed(2)},${jj.handF.y.toFixed(2)})`);
    const x = (made % cols) * W;
    const y = Math.floor(made / cols) * H;
    ctx.drawImage(canvas as unknown as Parameters<Ctx['drawImage']>[0], x, y, W, H);
    ctx.fillStyle = 'rgba(233,225,205,0.95)';
    ctx.font = '13px monospace';
    ctx.fillText(targets[made][2], x + 8, y + 18);
    made++;
    next++;
  }
}
for (let i = 0; i < targets.length - made; i++) console.log('missing', targets[made + i][2]);
mkdirSync('shots/w106', { recursive: true });
writeFileSync('shots/w106/stills-w106.png', sheet.toBuffer('image/png'));
console.log(`shots/w106/stills-w106.png ${cols * W}x${rows * H} ${made} frames`);
