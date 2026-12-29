// W.306: stills of the drawn near arm in the landing at each bar.
//   tsx tools/w306stills.ts <bar> <outdir> <t1,t2,...>
// writes <outdir>/f<frame>_t<time>.png for the listed land times (s).
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';

const bar = Number(process.argv[2] ?? 4.6);
const outdir = process.argv[3] ?? `shots/w306/bar${bar}`;
const want = (process.argv[4] ?? '0.20,0.30').split(',').map(Number);
const W = 840, H = 760;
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
let swung = false, turned = false, k = 0, frame = 0;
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
  const pg = { x: f.root.x, y: f.root.y + 0.25 };
  const cam: Cam = { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 };
  rend.draw(f, cam, extras);
  const j = (rend as any).prevJoints;
  if (f.stage === 'land') {
    for (const t of want) {
      if (Math.abs(f.phaseTime - t) < 0.004) {
        writeFileSync(`${outdir}/f${frame}_t${t.toFixed(2)}.png`, canvas.toBuffer('image/png'));
        console.log(`bar ${bar} f${frame} land t ${f.phaseTime.toFixed(4)} elbowN-shoulderN ${((j.elbowN.y - j.shoulderN.y) * 100).toFixed(2)} cm`);
      }
    }
  }
  frame++;
}
