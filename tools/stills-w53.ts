// PASS W.53: the stills the owner asked for.
//
//   npx tsx tools/stills-w53.ts
//
// writes shots/w53/:
//   1. run-cycle.png       six drawn frames of ONE full stride, side view,
//                          taken mid-approach (the new thigh drive)
//   2. carry-elbow.png     four frames across the carry, tight on the top arm
//                          (the elbow is forward of the shoulder->hand line)
//   3. vault-460/530/590   the perfect vault over each of the three bars the
//                          owner named, at the crossing frame
//
// The pictures are the GAME's own renderer (src/render.ts) on a node canvas,
// from the same frames the game draws.
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim, type Frame } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const W = 720;
const H = 620;
const OUT = 'shots/w53';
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

interface Shot {
  f: Frame;
  cam: Cam;
  label: string;
}

type Ctx = ReturnType<ReturnType<typeof createCanvas>['getContext']>;
function drawTo(ctx: Ctx, s: Shot, x: number, y: number, w: number, h: number): void {
  // render into the single canvas, then blit the cell
  rend.draw(s.f, s.cam, extras);
  ctx.drawImage(canvas as unknown as Parameters<Ctx['drawImage']>[0], x, y, w, h);
  ctx.fillStyle = 'rgba(233,225,205,0.85)';
  ctx.font = '13px monospace';
  ctx.fillText(s.label, x + 10, y + 20);
}

function strip(name: string, shots: Shot[], cols: number): void {
  const cw = W;
  const ch = H;
  const rows = Math.ceil(shots.length / cols);
  const sheet = createCanvas(cw * cols, ch * rows);
  const ctx = sheet.getContext('2d') as unknown as Ctx;
  ctx.fillStyle = '#070d15';
  ctx.fillRect(0, 0, cw * cols, ch * rows);
  shots.forEach((s, i) => {
    drawTo(ctx, s, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch);
  });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.png`, sheet.toBuffer('image/png'));
  console.log(`${OUT}/${name}.png  ${cols * cw}x${rows * ch}  ${shots.length} frames`);
}

const sideCam = (f: Frame, heightM: number): Cam => {
  const r = buildRig(f);
  const p = r.j.pelvis;
  return { x: p.x, y: p.y - heightM * 0.02, scale: H / heightM, shake: 0 };
};

// ------------------------------------------------------------- 1. run cycle --
{
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  // mid-approach: one full stride from phase 0.10 to 0.95 of the cycle
  const shots: Shot[] = [];
  const want = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85];
  let i = 0;
  while (sim.stage === 'run' && shots.length < want.length && i++ < 240 * 20) {
    const p = (((sim.hipX - C.START_X) / (2 * C.STEP_LEN)) % 1 + 1) % 1;
    if (sim.stageTime > 1.2 && Math.abs(p - want[shots.length]) < 0.004) {
      const f = sim.frame();
      shots.push({ f: structuredClone(f), cam: sideCam(f, 3.1), label: `stride p ${p.toFixed(2)}  t ${sim.stageTime.toFixed(2)} s` });
    }
    sim.step(1 / 240);
  }
  strip('run-cycle', shots, 3);
}

// ----------------------------------------------------------- 2. carry elbow --
{
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  const shots: Shot[] = [];
  const times = [0.8, 2.6, 3.9, 4.45];
  let i = 0;
  while (sim.stage === 'run' && shots.length < times.length && i++ < 240 * 20) {
    if (sim.stageTime >= times[shots.length]) {
      const f = sim.frame();
      const r = buildRig(f);
      // tight on the top arm: shoulder to hand, 1.5 m of frame
      const mid = { x: (r.j.shoulderN.x + r.j.handN.x) / 2, y: (r.j.shoulderN.y + r.j.handN.y) / 2 };
      shots.push({ f: structuredClone(f), cam: { x: mid.x, y: mid.y - 0.1, scale: H / 1.6, shake: 0 }, label: `carry t ${sim.stageTime.toFixed(2)} s` });
    }
    sim.step(1 / 240);
  }
  strip('carry-elbow', shots, 4);
}

// ------------------------------------------------------------ 3. the vaults --
for (const bar of [4.6, 5.3, 5.9]) {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  // the REAL game path: taps on the live constants, read before each step
  let swung = false;
  let turned = false;
  // the crossing: the drawn pelvis at/past the bar plane with the hips above it
  let prevX = -9;
  let best: Frame | null = null;
  let i = 0;
  while (sim.stage !== 'done' && i++ < 240 * 20) {
    if (sim.stage === 'pole' && !swung && sim.stageTime >= C.SWING_IDEAL) {
      swung = true;
      sim.swing();
    }
    if (sim.stage === 'pole' && !turned && sim.stageTime >= C.TURN_IDEAL) {
      turned = true;
      sim.turn();
    }
    sim.step(1 / 240);
    const f = sim.frame();
    if (best || f.stage !== 'air') continue;
    const p = buildRig(f).j.pelvis;
    if (prevX < C.BAR_X && p.x >= C.BAR_X && p.y > bar) best = structuredClone(f);
    prevX = p.x;
  }
  if (!best) {
    console.log(`bar ${bar}: no crossing frame found`);
    continue;
  }
  const cam: Cam = { x: C.BAR_X - 0.35, y: bar + 0.25, scale: H / 3.6, shake: 0 };
  strip(`vault-${String(Math.round(bar * 100)).padStart(3, '0')}`, [{ f: best, cam, label: `bar ${bar.toFixed(2)}  t ${best.phaseTime.toFixed(2)} s  clear ${(buildRig(best).j.pelvis.y - bar).toFixed(2)}` }], 1);
}
