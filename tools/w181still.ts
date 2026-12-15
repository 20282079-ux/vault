// W.181: three strips, drawn by the game's own renderer.
//
//   npx tsx tools/w181still.ts
//
// stills/w181-catch.png  the catch (the run's last drawn frame), close on the
//                        top arm: one long line from the shoulder to the hand.
// stills/w181-run.png    the four strides' crossovers (the knee's bias).
// stills/w181-glitch.png the air -> land seam and the worst pops.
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
const byFrame = new Map(rows.map((r) => [r.frame, r]));

const strip = (
  path: string,
  picks: { frame: number; label: string; scale?: number; focus?: 'arm' | 'body' }[],
): void => {
  const shots = picks.map((p) => {
    const r = byFrame.get(p.frame);
    if (!r) throw new Error(`no frame ${p.frame}`);
    const j = r.j;
    const arm = p.focus === 'arm';
    const cam: Cam = {
      x: arm ? (j.shoulderN.x + j.handN.x) / 2 : j.pelvis.x + (j.chest.x - j.pelvis.x) * 0.4,
      y: arm ? (j.shoulderN.y + j.handN.y) / 2 : j.pelvis.y + (j.chest.y - j.pelvis.y) * 0.4,
      scale: p.scale ?? H / 2.6,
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

// 1. the catch: the run's last drawn frame, close on the top arm
const runRows = rows.filter((r) => r.stage === 'run');
const catchRow = runRows[runRows.length - 1];
if (catchRow) {
  const lbl = `the catch t${catchRow.time.toFixed(2)}  shoulder -> elbow -> hand`;
  strip('stills/w181-catch.png', [
    { frame: catchRow.frame, label: lbl, scale: H / 1.3, focus: 'arm' },
    { frame: catchRow.frame, label: `${lbl}  (the whole body)`, scale: H / 2.4 },
  ]);
}

// 2. the four strides' crossovers: the thigh's vertical, the knee's angle
const crops: { frame: number; label: string }[] = [];
for (let i = 1; i < rows.length; i++) {
  if (rows[i].stage !== 'run' || rows[i - 1].stage !== 'run') continue;
  const t0 = Math.atan2(rows[i - 1].j.kneeN.x - rows[i - 1].j.hipN.x, rows[i - 1].j.hipN.y - rows[i - 1].j.kneeN.y);
  const t1 = Math.atan2(rows[i].j.kneeN.x - rows[i].j.hipN.x, rows[i].j.hipN.y - rows[i].j.kneeN.y);
  if (t0 < 0 && t1 >= 0) crops.push({ frame: rows[i].frame, label: `run t${rows[i].time.toFixed(2)}  the crossover` });
}
strip('stills/w181-run.png', crops.slice(-4));

// 3. the seam and the worst pops
const probs = analyze(rows).filter((p) => p.kind === 'angle pop' || p.kind === 'joint pop');
const seamAt = rows.findIndex((r) => r.stage === 'land');
const picks: { frame: number; label: string }[] = [];
for (const p of probs.slice(0, 3)) picks.push({ frame: p.frame, label: `${p.kind} ${p.joint} ${p.value.toFixed(1)} x${p.ratio.toFixed(1)}` });
if (seamAt > 0) {
  picks.push({ frame: rows[seamAt - 1].frame, label: `air last f${rows[seamAt - 1].frame}` });
  picks.push({ frame: rows[seamAt].frame, label: `land first f${rows[seamAt].frame}` });
}
strip('stills/w181-glitch.png', picks.slice(0, 5));
