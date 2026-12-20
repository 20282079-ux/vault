// Side strip of the drawn run: every Nth 60 Hz drawn frame (default every 2nd)
// through the game's own renderer and the game's own rig chain (persistent
// elbows, as tools/stills.ts drives it).
//
//   npx tsx tools/runstrip.ts
// env: F0 F1 STEP COLS CW CH SCALE OUT (defaults: the last 4 strides, 2, 4)
//
// One cell per drawn frame, camera centred on the drawn pelvis at a fixed
// scale, the track at a fixed row. Frame number f is the vault's own drawn
// frame: f285 is the last run frame, f286 the first pole frame.
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Frame, VaultSim } from '../src/sim';
import { Cam, Renderer, SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';

const F0 = Number(process.env.F0 ?? 200);
const F1 = Number(process.env.F1 ?? 285);
const STEP = Number(process.env.STEP ?? 2);
const COLS = Number(process.env.COLS ?? 4);
const CW = Number(process.env.CW ?? 240);
const CH = Number(process.env.CH ?? 300);
const SCALE = Number(process.env.SCALE ?? 68);
const OUT = process.env.OUT ?? 'audit/img/run-strip.png';
const W = CW * COLS;
const H = CH;
const HZ = 240;

(globalThis as unknown as { window: unknown }).window = {
  devicePixelRatio: 1,
  innerWidth: W,
  innerHeight: H,
  addEventListener() {},
  removeEventListener() {},
};
const cellCanvas = createCanvas(CW, CH);
const r = new Renderer(cellCanvas as unknown as HTMLCanvasElement);
r.W = CW;
r.H = CH;
r.dpr = 1;
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

type S = { f: number; fr: Frame; px: number; py: number; lean: number };
const snaps: S[] = [];
{
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  type SeamRef = { stage: string; pose: Record<string, { x: number; y: number }>; root?: { x: number; y: number }; up?: { x: number; y: number }; fwd?: { x: number; y: number }; curl?: number };
  let rigP: { n: { x: number; y: number }; f: { x: number; y: number }; hn?: { x: number; y: number }; hf?: { x: number; y: number }; dn?: { x: number; y: number }; df?: { x: number; y: number }; seam?: SeamRef } | undefined;
  let k = 0;
  while (sim.stage === 'run' && snaps.length < 4000) {
    sim.step(1 / HZ);
    k++;
    const f = sim.frame();
    if (!rigP) rigP = { n: { x: 0, y: 0 }, f: { x: 0, y: 0 } };
    const rig = buildRig(f, rigP as never);
    rigP.n = rig.j.elbowN;
    rigP.f = rig.j.elbowF;
    rigP.hn = rig.j.handN;
    rigP.hf = rig.j.handF;
    const dl = (a: { x: number; y: number }, b: { x: number; y: number }) => { const dx = a.x - b.x, dy = a.y - b.y; const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
    rigP.dn = dl(rig.j.elbowN, rig.j.shoulderN);
    rigP.df = dl(rig.j.elbowF, rig.j.shoulderF);
    if (k % 4 !== 0) continue;
    const fnum = Math.round(f.time * 60) - 1;
    snaps.push({ f: fnum, fr: f, px: rig.j.pelvis.x, py: rig.j.pelvis.y, lean: Math.atan2(rig.j.chest.x - rig.j.pelvis.x, rig.j.chest.y - rig.j.pelvis.y) * (180 / Math.PI) });
  }
}
const pick = snaps.filter((s) => s.f >= F0 && s.f <= F1 && ((s.f - F0) % STEP === 0 || STEP === 1));
const rows = Math.ceil(pick.length / COLS);
const sheet = createCanvas(W, rows * CH);
const sc = sheet.getContext('2d');
sc.fillStyle = '#070d15';
sc.fillRect(0, 0, W, rows * CH);
pick.forEach((s, i) => {
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  const cam: Cam = { x: s.px + 0.15, y: 1.05, scale: SCALE, shake: 0 };
  r.draw(s.fr, cam, extras);
  sc.drawImage(cellCanvas as unknown as Parameters<typeof sc.drawImage>[0], 0, 0, CW, CH, col * CW, row * CH, CW, CH);
  sc.strokeStyle = 'rgba(255,255,255,0.12)';
  sc.lineWidth = 1;
  sc.strokeRect(col * CW + 0.5, row * CH + 0.5, CW - 1, CH - 1);
  sc.fillStyle = 'rgba(7,13,21,0.82)';
  sc.fillRect(col * CW, row * CH, CW, 18);
  sc.fillStyle = '#f2ead6';
  sc.font = 'bold 12px monospace';
  sc.fillText(`f${s.f}  t${s.fr.time.toFixed(2)}  lean ${s.lean.toFixed(1)}`, col * CW + 5, row * CH + 13);
});
mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
writeFileSync(OUT, sheet.toBuffer('image/png'));
console.log(`${OUT}: ${pick.length} frames f${pick[0]?.f}..f${pick[pick.length - 1]?.f} (every ${STEP}) ${W}x${rows * CH}, scale ${SCALE} px/m`);
console.log(`run frames: f${snaps[0]?.f}..f${snaps[snaps.length - 1]?.f}, ${snaps.length} drawn frames`);
