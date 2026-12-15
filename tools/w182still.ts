// W.182: three strips, drawn by the game's own renderer.
//
//   npx tsx tools/w182still.ts
//
// stills/w182-air.png    the release (the pole->air seam) and the 20 frames
//                        after it: the hands leaving the shaft.
// stills/w182-glitch.png the air->land seam and the worst bone-length frame.
// stills/w182-run.png    the second stride (the 2a dip) and its neighbours.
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

const airRows = rows.filter((r) => r.stage === 'air');
if (airRows.length) {
  const rel = airRows[0];
  strip('stills/w182-air.png', [
    { frame: rel.frame, label: `the release f${rel.frame} t${rel.time.toFixed(2)}` },
    ...airRows.slice(4, 5).map((r) => ({ frame: r.frame, label: `+4 f${r.frame}` })),
    ...airRows.slice(9, 10).map((r) => ({ frame: r.frame, label: `+9 f${r.frame}  the hands off` })),
    ...airRows.slice(19, 20).map((r) => ({ frame: r.frame, label: `+19 f${r.frame}` })),
  ]);
}

const seamAt = rows.findIndex((r) => r.stage === 'land');
strip('stills/w182-glitch.png', [
  { frame: 336, label: 'the worst stretch f336  kneeF-ankleF 0.487 -> 0.463' },
  ...(seamAt > 0 ? [
    { frame: rows[seamAt - 1].frame, label: `air last f${rows[seamAt - 1].frame}` },
    { frame: rows[seamAt].frame, label: `land first f${rows[seamAt].frame}  the pelvis 0.0966` },
  ] : []),
  { frame: 268, label: 'the elbowF pop f268' },
  { frame: 389, label: 'the elbowF pop f389' },
]);

const runRows = rows.filter((r) => r.stage === 'run');
const second = runRows.slice(-116, -58);
const at2 = (i: number): number => second[Math.min(second.length - 1, Math.max(0, i))].frame;
strip('stills/w182-run.png', [
  { frame: at2(8), label: `stride 2 t${second[8].time.toFixed(2)}  the toe-off` },
  { frame: at2(14), label: `stride 2 t${second[14].time.toFixed(2)}  the dip` },
  { frame: at2(26), label: `stride 2 t${second[26].time.toFixed(2)}  the knee's peak` },
  { frame: at2(40), label: `stride 2 t${second[40].time.toFixed(2)}` },
  { frame: at2(52), label: `stride 2 t${second[52].time.toFixed(2)}  the strike` },
]);
