// W.395: dump pelvis (drawn) speed and height per frame across the air->land
// seam, per bar. 240 Hz sim rows (root of frame(), cm, cmVel, stage) plus the
// 60 Hz drawn pelvis from the renderer chain. Writes audit/w395_land_table.json.
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const out: any = { bars: {} };

for (const bar of BARS) {
  C.BAR_H = bar;
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset();
  sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, k = 0, frame = 0;
  const rows240: any[] = [];
  const rows60: any[] = [];
  let lastLand = false;
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    const wasLand = sim.stage === 'land' || sim.stage === 'done';
    sim.step(1 / 240);
    k++;
    if (sim.stage === 'done') break;
    const f = sim.frame();
    const near = f.stage === 'air' || f.stage === 'land';
    if (near) {
      rows240.push({ k, st: f.stage, t: +f.phaseTime.toFixed(4), time: +f.time.toFixed(4), rx: +f.root.x.toFixed(4), ry: +f.root.y.toFixed(4), cx: +sim.cm.x.toFixed(4), cy: +sim.cm.y.toFixed(4), vx: +sim.cmVel.x.toFixed(3), vy: +sim.cmVel.y.toFixed(3), sink: +sim.matSinkAt(sim.landT).toFixed(4), landT: +sim.landT.toFixed(4) });
    }
    if (k % 4 !== 0) continue;
    const pg = { x: f.root.x, y: f.root.y + 0.25 };
    rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
    const j = (rend as any).prevJoints;
    const p = j && (j.pelvis || j.root || j.hipN);
    if (near && p) rows60.push({ frame, st: f.stage, t: +f.phaseTime.toFixed(4), time: +f.time.toFixed(4), px: +p.x.toFixed(4), py: +p.y.toFixed(4), rx: +f.root.x.toFixed(4), ry: +f.root.y.toFixed(4) });
    if (f.stage === 'land' && f.phaseTime > 0.6) break;
    frame++;
    lastLand = wasLand;
  }
  out.bars[bar.toFixed(2)] = { rows240, rows60 };
  console.log('bar', bar, 'rows240', rows240.length, 'rows60', rows60.length);
}
writeFileSync('audit/w395_land_table.json', JSON.stringify(out));
console.log('written');
