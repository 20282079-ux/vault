// W.172: the carry as an image strip, drawn by the game's own renderer.
//
//   npx tsx tools/w172stills.ts
//
// Four drawn run frames (t 0.6 / 1.8 / 3.0 / 4.2 s) at 1/60 s apart in a strip,
// each labelled with the clock, the top hand's height and its lead over the hip,
// so the two-hand carry can be looked at, not only measured.
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { VaultSim, type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const W = 380;
const H = 330;
const AT = [0.6, 1.8, 3.0, 4.2, 4.3, 4.4, 4.44, 4.5, 4.56, 4.62];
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

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const shots: { f: Frame; cam: Cam; label: string }[] = [];
let want = 0;
let draw4 = 0;
let prevElbow: { n: { x: number; y: number }; f: { x: number; y: number }; hn?: { x: number; y: number }; hf?: { x: number; y: number } } | undefined;
while (sim.time < 6 && want < AT.length) {
  if (sim.stage === 'pole') {
    if (!swing) { swing = true; sim.swing(); }
    if (!turn) { turn = true; sim.turn(); }
  }
  sim.step(1 / 240);
  draw4++;
  if (sim.stage !== 'run' || draw4 % 4 !== 0) continue;
  const f = sim.frame();
  const r = buildRig(f, prevElbow as never);
  prevElbow = { n: r.j.elbowN, f: r.j.elbowF, hn: r.j.handN, hf: r.j.handF };
  if (sim.time < AT[want]) continue;
  const j = r.j;
  const hip = (j.hipN.x + j.hipF.x) / 2;
  const cam = { x: hip + 0.05, y: 1.25, scale: H / 2.6, shake: 0 };
  const ang = (s: { x: number; y: number }, e: { x: number; y: number }, h: { x: number; y: number }): number => {
    const u = { x: s.x - e.x, y: s.y - e.y };
    const v = { x: h.x - e.x, y: h.y - e.y };
    const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)));
    return (Math.acos(c) * 180) / Math.PI;
  };
  const eN = ang(j.shoulderN, j.elbowN, j.handN).toFixed(0);
  const eF = ang(j.shoulderF, j.elbowF, j.handF).toFixed(0);
  shots.push({
    f,
    cam,
    label: `run ${f.time.toFixed(2)} s  hand ${j.handN.y.toFixed(2)} fwd ${(j.handN.x - hip).toFixed(2)}  elbows ${eN}/${eF} deg`,
  });
  want++;
}
if (!shots.length) {
  console.log('no run frames captured');
  process.exit(1);
}
// the carry strip and, from the same run, the plant's pass strip.
const write = (rows: typeof shots, file: string): void => {
  const sheet = createCanvas(W * rows.length, H);
  const ctx = sheet.getContext('2d') as unknown as Ctx;
  ctx.fillStyle = '#070d15';
  ctx.fillRect(0, 0, W * rows.length, H);
  rows.forEach((s, i) => {
    rend.draw(s.f, s.cam, extras);
    const x = i * W;
    ctx.drawImage(canvas as unknown as Parameters<Ctx['drawImage']>[0], x, 0, W, H);
    ctx.fillStyle = 'rgba(233,225,205,0.92)';
    ctx.font = '11px monospace';
    ctx.fillText(s.label, x + 6, 15);
  });
  mkdirSync('stills', { recursive: true });
  writeFileSync(file, sheet.toBuffer('image/png'));
  console.log(`${file} ${W * rows.length}x${H} ${rows.length} frames`);
};
write(shots.slice(0, 4), 'stills/w172-carry.png');
write(shots.slice(4), 'stills/w174-pass.png');
write(shots.slice(4), 'stills/w174-pass.png');
