// W.180: two strips, drawn by the game's own renderer.
//
//   npx tsx tools/w180still.ts
//
// stills/w180-run.png    the new stride and the carried pole's clearance:
//                        five frames of the last stride's swing.
// stills/w180-glitch.png the worst bone-length frames (the last stretches) and
//                        the air -> land seam's frames.
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { readVault } from './w178glitch';
import { L } from '../src/rig';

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

// the run: the last stride's own frames, the knee's peak in the middle
const runRows = rows.filter((r) => r.stage === 'run');
const lastStride = runRows.slice(-58);
const at = (i: number): number => lastStride[Math.min(lastStride.length - 1, Math.max(0, i))].frame;
strip('stills/w180-run.png', [
  { frame: at(4), label: `run t${lastStride[4].time.toFixed(2)}  the stance` },
  { frame: at(14), label: `run t${lastStride[14].time.toFixed(2)}  the heel to the seat` },
  { frame: at(26), label: `run t${lastStride[26].time.toFixed(2)}  the knee's peak` },
  { frame: at(38), label: `run t${lastStride[38].time.toFixed(2)}  the shin unfolding` },
  { frame: at(50), label: `run t${lastStride[50].time.toFixed(2)}  the strike` },
]);

// the worst bone-length frames and the air -> land seam
const boneWorst: { f: number; label: string }[] = [
  { f: 393, label: 'elbowN-handN 0.320 -> 0.350' },
  { f: 402, label: 'elbowF-handF 0.334 -> 0.316' },
  { f: 336, label: 'kneeF-ankleF 0.493 -> 0.468' },
];
const seamAt = rows.findIndex((r) => r.stage === 'land');
const seamRows = seamAt > 0 ? [rows[seamAt - 1], rows[seamAt]] : [];
strip('stills/w180-glitch.png', [
  ...boneWorst.map((b) => ({ frame: b.f, label: `${b.label}  f${b.f}` })),
  ...seamRows.map((r, i) => ({
    frame: r.frame,
    label: `${i === 0 ? 'air last' : 'land first'}  f${r.frame} t${r.time.toFixed(2)}  the pelvis ${i === 0 ? 'before' : 'after'}`,
  })),
]);

// per-frame proof the bones hold: the longest error over the bones
let worst = 0;
let worstBone = '';
for (let i = 1; i < rows.length; i++) {
  const pairs: [keyof typeof rows[0]['j'], keyof typeof rows[0]['j'], number][] = [
    ['hipN', 'kneeN', L.thigh],
    ['kneeN', 'ankleN', L.shin],
    ['shoulderN', 'elbowN', L.upperArm],
    ['elbowN', 'handN', L.foreArm],
  ];
  for (const [a, b, len] of pairs) {
    const d = Math.abs(Math.hypot(rows[i].j[a].x - rows[i].j[b].x, rows[i].j[a].y - rows[i].j[b].y) - len);
    if (d > worst) {
      worst = d;
      worstBone = `${String(a)}-${String(b)} at f${rows[i].frame} (${len} m)`;
    }
  }
}
console.log(`the worst limb-bone error from its rest length: ${worst.toFixed(4)} m, ${worstBone}`);
