// W.302: stills of the drawn pole release arm extension (pole 0.88 to release).
//   npx tsx tools/strip302.ts
// writes shots/w302/pole_<time>.png
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { resetDrawLimit, buildRig } from '../src/rig';

const W = 420;
const H = 360;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
mkdirSync('shots/w302', { recursive: true });
resetDrawLimit();
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any);
rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any;
sim.reset();
sim.runQ = 1; sim.plantQ = 1;
let swung = false, turned = false, k = 0;
const want = [0.88, 0.92, 0.95, 0.99, 1.02, 1.05, 1.07, 1.09];
const done = new Set<number>();
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  }
  sim.step(1 / 240);
  k++;
  if (sim.stage === 'done') break;
  const f = sim.frame();
  const rig = buildRig(f);
  if (k % 4 !== 0) continue;
  if (f.stage !== 'pole') continue;
  const hit = want.find((t) => !done.has(t) && Math.abs(sim.stageTime - t) < 0.0085);
  if (hit === undefined) continue;
  done.add(hit);
  const cam: Cam = { x: 0.95, y: 4.55, scale: H / 2.2, shake: 0 };
  rend.draw(f, cam, extras);
  writeFileSync(`shots/w302/pole_${hit.toFixed(2)}.png`, canvas.toBuffer('image/png'));
  console.log(`pole_${hit.toFixed(2)} f${f.time.toFixed(3)} phase ${f.phaseTime.toFixed(4)} elbowN (${rig.j.elbowN.x.toFixed(3)},${rig.j.elbowN.y.toFixed(3)}) elbowF (${rig.j.elbowF.x.toFixed(3)},${rig.j.elbowF.y.toFixed(3)})`);
}
