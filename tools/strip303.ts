// W.303: stills of the drawn far upper arm near the two torso crossings (bar 6).
//   npx tsx tools/strip303.ts <outdir>
// writes <outdir>/f349.png .. f353.png and f368.png .. f372.png
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';

const outdir = process.argv[2] ?? 'shots/w303';
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
mkdirSync(outdir, { recursive: true });
C.BAR_H = 6;
resetDrawLimit();
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any);
rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any;
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swung = false, turned = false, k = 0, frame = 0;
const want = new Set([349,350,351,352,353,368,369,370,371,372]);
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
  const rig = { j: (rend as any).prevJoints };
  if (want.has(frame)) {
    writeFileSync(`${outdir}/f${frame}.png`, canvas.toBuffer('image/png'));
    console.log(`f${frame} ${f.stage} st ${f.phaseTime.toFixed(4)} pel (${rig.j.pelvis.x.toFixed(3)},${rig.j.pelvis.y.toFixed(3)}) shF (${rig.j.shoulderF.x.toFixed(3)},${rig.j.shoulderF.y.toFixed(3)}) elF (${rig.j.elbowF.x.toFixed(3)},${rig.j.elbowF.y.toFixed(3)})`);
  }
  frame++;
}
