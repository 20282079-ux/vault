// W.299: stills of the late air and the landing near arm, drawn by the game's renderer.
//   npx tsx tools/strip299.ts
// writes shots/w299/<stage>_<time>.png
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { resetDrawLimit, buildRig } from '../src/rig';

const W = 460;
const H = 420;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
mkdirSync('shots/w299', { recursive: true });

resetDrawLimit();
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any);
rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any;
sim.reset();
sim.runQ = 1; sim.plantQ = 1;
let swung = false, turned = false, k = 0;
const wantAir = [1.45, 1.55, 1.6, 1.65, 1.7, 1.75, 1.8, 1.85];
const wantLand = [0.0, 0.05, 0.1, 0.15, 0.1667, 0.2, 0.25, 0.3, 0.35, 0.45, 0.55];
const done = new Set<string>();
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
  let pick = false;
  if (f.stage === 'air') pick = wantAir.some((t) => !done.has(`air_${t}`) && Math.abs(f.phaseTime - t) < 0.0085);
  if (f.stage === 'land') pick = wantLand.some((t) => !done.has(`land_${t}`) && Math.abs(f.phaseTime - t) < 0.0085);
  if (!pick) continue;
  const key = `${f.stage}_${f.stage === 'air' ? wantAir.find((t) => Math.abs(f.phaseTime - t) < 0.0085) : wantLand.find((t) => Math.abs(f.phaseTime - t) < 0.0085)}`;
  done.add(key);
  const cam: Cam = { x: rig.j.pelvis.x, y: rig.j.pelvis.y + 0.1, scale: H / 3.0, shake: 0 };
  rend.draw(f, cam, extras);
  writeFileSync(`shots/w299/${key}.png`, canvas.toBuffer('image/png'));
  console.log(`${key} time ${f.time.toFixed(3)} handN (${rig.j.handN.x.toFixed(3)}, ${rig.j.handN.y.toFixed(3)}) elbowN (${rig.j.elbowN.x.toFixed(3)}, ${rig.j.elbowN.y.toFixed(3)}) head (${rig.j.head.x.toFixed(3)}, ${rig.j.head.y.toFixed(3)})`);
}
