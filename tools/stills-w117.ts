// W.117: the land window as a 240 Hz image strip, drawn by the game renderer.
//
//   npx tsx tools/stills-w117.ts [from] [to] [name]
//   default: frames 40..60 -> shots/w117/land-40-60.png
//
// Frame n is the n-th drawn 240 Hz land frame (landT = n / 240). Every frame is
// a full drawn body on the foam, one sheet, labelled with the clock and the
// head/hip/feet heights.
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { VaultSim, C, type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const FROM = Number(process.argv[2] ?? 40);
const TO = Number(process.argv[3] ?? 60);
const NAME = process.argv[4] ?? 'land-40-60';
const W = 340;
const H = 300;
const OUT = 'shots/w117';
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
type Shot = { f: Frame; cam: Cam; label: string };
const shots: Shot[] = [];
const seen: string[] = [];
let n = 0;
while (sim.time < 18 && shots.length <= TO - FROM) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(1 / 240);
  n++;
  if (sim.stage !== 'land') continue;
  const f = sim.frame();
  const idx = Math.round(f.phaseTime * 240);
  seen.push(`${idx}`);
  if (idx < FROM || idx > TO) continue;
  const j = buildRig(f).j;
  shots.push({
    f,
    cam: { x: 4.05, y: 0.82, scale: H / 3.05, shake: 0 },
    label: `land ${f.phaseTime.toFixed(3)} #${idx}  head ${j.head.y.toFixed(2)} hip ${j.pelvis.y.toFixed(2)} hand ${j.handN.y.toFixed(2)} toe ${j.toeN.y.toFixed(2)}`,
  });
}
if (!shots.length) {
  console.log(`no land frames ${FROM}..${TO}; saw ${seen.length} land frames (${seen[0]}..${seen[seen.length - 1]})`);
  process.exit(1);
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
  ctx.font = '11px monospace';
  ctx.fillText(s.label, x + 6, y + 15);
});
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/${NAME}.png`, sheet.toBuffer('image/png'));
console.log(`${OUT}/${NAME}.png  ${cols * W}x${rows * H}  ${shots.length} frames`);
