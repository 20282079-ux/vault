// W.179: two strips, drawn by the game's own renderer.
//
//   npx tsx tools/w179still.ts
//
// stills/w179-run.png    the new stride: five frames of the last stride's swing
//                        (the high knee and the folded shin).
// stills/w179-glitch.png the plant's hand-over (f288, f290, f298) and the
//                        carry's tip (f277), the W.179 watch list.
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
      scale: H / 2.6,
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

// the run: the last stride's own frames, the swing's peak in the middle
const runRows = rows.filter((r) => r.stage === 'run');
const lastStride = runRows.slice(-58);
const at = (i: number): number => lastStride[Math.min(lastStride.length - 1, Math.max(0, i))].frame;
strip('stills/w179-run.png', [
  { frame: at(6), label: `run t${lastStride[6].time.toFixed(2)}  the stance's end` },
  { frame: at(20), label: `run t${lastStride[20].time.toFixed(2)}  the heel to the seat` },
  { frame: at(31), label: `run t${lastStride[31].time.toFixed(2)}  the knee's peak` },
  { frame: at(42), label: `run t${lastStride[42].time.toFixed(2)}  the shin unfolding` },
  { frame: at(52), label: `run t${lastStride[52].time.toFixed(2)}  the strike` },
]);

// the plant's hand-over and the carry's tip
const pick = (frame: number, label: string): { frame: number; label: string } => {
  const r = byFrame.get(frame);
  return { frame, label: `${label}  f${frame} t${r ? r.time.toFixed(2) : '?'}` };
};
strip('stills/w179-glitch.png', [
  pick(277, 'the carry tip vs the body'),
  pick(288, 'the plant hipN 178->134'),
  pick(290, 'the plant hipN 115->164'),
  pick(298, 'the plant shoulderF 106.8->56.3'),
  pick(331, 'the pole elbowF 97->70'),
]);
