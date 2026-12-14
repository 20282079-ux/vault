// W.176: the pole stage at the frames headcheck's clear facts fault, drawn by
// the game's own renderer.
//
// Prints, per drawn frame: the near/far hand's distance to the drawn head, the
// head's distance to the trunk's line and to the shoulders.
//
//   npx tsx tools/w176pole.ts
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { VaultSim, C, type Frame } from '../src/sim';
// argv: [turnDeg] [liftM]  (defaults = the published 0 / 0)
if (process.argv[2]) (C as Record<string, number>).RUN_POLE_HEAD_TURN = (Number(process.argv[2]) * Math.PI) / 180;
if (process.argv[3]) (C as Record<string, number>).RUN_POLE_HEAD_LIFT = Number(process.argv[3]);
const ZOOM = Number(process.argv[4] ?? 2.9);
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const W = 380;
const H = 330;
const AT = [0.74, 0.78, 0.82, 0.86];
const AIR_AT = [0.05, 0.10, 0.20];
let seamHeadStep = 0;
let prevHead: V | undefined;
let prevStage = '';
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
type V = { x: number; y: number };
const segD = (p: V, a: V, b: V): number => {
  const vx = b.x - a.x, vy = b.y - a.y;
  const tt = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(p.x - (a.x + vx * tt), p.y - (a.y + vy * tt));
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
let prev: { n: V; f: V; dn?: V; df?: V } | undefined;
const shots: { f: Frame; cam: Cam; label: string; t: number }[] = [];
let want = 0;
let drawn = 0;
while (sim.time < 14) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(1 / 240);
  drawn++;
  if (sim.stage !== prevStage && prevStage === 'pole' && prevHead) {
    const jj = buildRig(sim.frame()).j;
    seamHeadStep = Math.hypot(jj.head.x - prevHead.x, jj.head.y - prevHead.y);
    console.log(`pole->air seam: the drawn head steps ${seamHeadStep.toFixed(3)} m in one frame`);
  }
  prevStage = sim.stage;
  if (drawn % 4 !== 0) continue;
  const f = sim.frame();
  const dirOf = (e: V, s: V): V => {
    const d = { x: e.x - s.x, y: e.y - s.y };
    const l = Math.hypot(d.x, d.y) || 1;
    return { x: d.x / l, y: d.y / l };
  };
  const r = buildRig(f, prev as never);
  prev = { n: r.j.elbowN, f: r.j.elbowF, dn: dirOf(r.j.elbowN, r.j.shoulderN), df: dirOf(r.j.elbowF, r.j.shoulderF) };
  const j = r.j;
  const head = j.head;
  prevHead = head;
  const mid = { x: (j.shoulderN.x + j.shoulderF.x) / 2, y: (j.shoulderN.y + j.shoulderF.y) / 2 };
  const hN = Math.hypot(j.handN.x - head.x, j.handN.y - head.y);
  const hF = Math.hypot(j.handF.x - head.x, j.handF.y - head.y);
  const torso = Math.min(segD(head, j.pelvis, j.chest), segD(head, j.chest, mid));
  const sh = Math.min(Math.hypot(head.x - j.shoulderN.x, head.y - j.shoulderN.y), Math.hypot(head.x - j.shoulderF.x, head.y - j.shoulderF.y));
  const neck = Math.hypot(head.x - j.chest.x, head.y - j.chest.y);
  const cam = { x: j.pelvis.x + (j.chest.x - j.pelvis.x) * 0.4, y: j.pelvis.y + (j.chest.y - j.pelvis.y) * 0.4, scale: H / ZOOM, shake: 0 };
  if (sim.stage === 'pole') {
    if (want >= AT.length || sim.stageTime < AT[want]) continue;
    shots.push({ f, cam, t: sim.stageTime, label: `pole ${sim.stageTime.toFixed(2)}  hand-head ${Math.min(hN, hF).toFixed(3)}  torso ${torso.toFixed(3)}  shoulder ${sh.toFixed(3)}` });
    console.log(`pole ${sim.stageTime.toFixed(3)}  hand-head ${Math.min(hN, hF).toFixed(3)}  torso ${torso.toFixed(3)}  shoulder ${sh.toFixed(3)}`);
    console.log(`   neck (chest->head) ${neck.toFixed(3)} m`);
    want++;
  } else if (sim.stage === 'air' && want >= AT.length) {
    const k = want - AT.length;
    if (k >= AIR_AT.length) break;
    if (sim.stageTime < AIR_AT[k]) continue;
    shots.push({ f, cam, t: sim.stageTime, label: `air ${sim.stageTime.toFixed(2)}  neck ${neck.toFixed(3)}` });
    console.log(`air ${sim.stageTime.toFixed(3)}  neck (chest->head) ${neck.toFixed(3)} m`);
    want++;
    if (want === AT.length + AIR_AT.length) break;
  }
}
if (!shots.length) {
  console.log('no pole frames captured');
  process.exit(1);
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
  ctx.font = '10px monospace';
  ctx.fillStyle = 'rgba(233,225,205,0.55)';
  ctx.fillText(s.t.toFixed(2), x + 5, H - 6);
});
mkdirSync('stills', { recursive: true });
writeFileSync('stills/w176-pole.png', sheet.toBuffer('image/png'));
console.log(`stills/w176-pole.png ${W * shots.length}x${H} ${shots.length} frames`);
