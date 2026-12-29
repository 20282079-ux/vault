// W.308: stills at the game camera for the drawn audit (1280x760, the
// Renderer + the game's own Camera, same as the game draws them).
//   tsx tools/w308stills.ts <bar> <fromFrame> <toFrame> <outdir> [step]
// [--sheet] writes one <outdir>/sheet.png contact sheet instead of per-frame
// PNGs (plus the per-frame PNGs).
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { Camera as GameCamera, type Viewport } from '../src/camera';
import { resetDrawLimit } from '../src/rig';

const bar = Number(process.argv[2] ?? 4.6);
const from = Number(process.argv[3] ?? 246);
const to = Number(process.argv[4] ?? 258);
const outdir = process.argv[5] ?? `shots/w308/bar${bar}`;
const step = Number(process.argv[6] ?? 1);
const W = 1280, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
mkdirSync(outdir, { recursive: true });
C.BAR_H = bar;
resetDrawLimit();
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any);
rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any;
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
const gcam = new GameCamera();
const view: Viewport = { W, H };
let swung = false, turned = false, k = 0, frame = 0;
const shots: { frame: number; img: any; t: number; st: string; pt: number; scale: number }[] = [];
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  }
  sim.step(1 / 240);
  k++;
  if (sim.stage === 'done') break;
  if (k % 4 !== 0) continue;
  const f = sim.frame();
  if (frame === 0) gcam.cut(sim, f, view);
  gcam.update(1 / 60, sim, f, view);
  const cam = { x: gcam.x, y: gcam.y, scale: gcam.scale, shake: 0 };
  rend.draw(f, cam, extras);
  const j = (rend as any).prevJoints;
  if (frame >= from && frame <= to && (frame - from) % step === 0) {
    writeFileSync(`${outdir}/f${frame}.png`, canvas.toBuffer('image/png'));
    console.log(`bar ${bar} f${frame} ${f.stage} t ${f.time.toFixed(2)} pt ${f.phaseTime.toFixed(3)} cam ${cam.scale.toFixed(1)} px/m`);
    const cp = createCanvas(W, H);
    cp.getContext('2d').drawImage(canvas as any, 0, 0);
    shots.push({ frame, img: cp, t: f.time, st: f.stage, pt: f.phaseTime, scale: cam.scale });
    void j;
  }
  frame++;
}
// contact sheet
if (shots.length) {
  const cols = Math.min(4, shots.length);
  const rows = Math.ceil(shots.length / cols);
  const cw = 640, ch = Math.round((cw * H) / W);
  const sheet = createCanvas(cw * cols, ch * rows);
  const sctx = sheet.getContext('2d');
  shots.forEach((s, i) => {
    const cx = (i % cols) * cw;
    const cy = Math.floor(i / cols) * ch;
    sctx.drawImage(s.img, 0, 0, W, H, cx, cy, cw, ch);
    sctx.fillStyle = 'rgba(8,14,24,0.78)';
    sctx.fillRect(cx, cy, cw, 24);
    sctx.fillStyle = '#f2ead6';
    sctx.font = 'bold 14px monospace';
    sctx.fillText(`bar ${bar} f${s.frame} ${s.st} t ${s.t.toFixed(2)} (${s.pt.toFixed(3)})`, cx + 10, cy + 17);
  });
  writeFileSync(`${outdir}/sheet.png`, sheet.toBuffer('image/png'));
  console.log(`sheet ${outdir}/sheet.png (${shots.length} frames)`);
}
