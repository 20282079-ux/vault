// W.394: dump the drawn (60 Hz renderer chain) pole-release, air and early-land
// joint table for the arm/head overlaps audit and the global fit solvers.
// Writes audit/w394_table.json: for each bar and drawn row from pole t >= 0.40
// through land 0.50: joints, stage, phase time, frame, root, mat dent.
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { LIMB, L, resetDrawLimit } from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const out: any = { limb: { upperArm: LIMB.upperArm, foreArm: LIMB.foreArm, hand: LIMB.hand, headR: L.headR }, bars: {} };
const KEEP = ['shoulderN', 'elbowN', 'handN', 'shoulderF', 'elbowF', 'handF', 'head', 'neck', 'chest', 'pelvis', 'hipN', 'hipF', 'kneeN', 'kneeF'];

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
  const rows: any[] = [];
  let poleLen = 0;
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
    rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
    const j = (rend as any).prevJoints;
    if (f.stage === 'pole') poleLen = f.phaseTime;
    const keep = (f.stage === 'pole' && f.phaseTime >= 0.40) || f.stage === 'air' || (f.stage === 'land' && f.phaseTime <= 0.52);
    if (keep) {
      const jj: any = {};
      for (const n of KEEP) if (j[n]) jj[n] = { x: j[n].x, y: j[n].y };
      rows.push({
        frame, st: f.stage, t: f.phaseTime, time: f.time,
        root: { x: f.root.x, y: f.root.y }, j: jj,
        hT: f.handTop ? { x: f.handTop.x, y: f.handTop.y } : null,
        hL: f.handLow ? { x: f.handLow.x, y: f.handLow.y } : null,
        pitch: f.headPitch, curl: f.curl,
      });
    }
    if (f.stage === 'land' && f.phaseTime > 0.52) break;
    frame++;
  }
  out.bars[bar.toFixed(2)] = { poleLen, rows };
  console.log('bar', bar, 'poleLen', poleLen.toFixed(3), 'rows', rows.length);
}
writeFileSync('audit/w394_table.json', JSON.stringify(out));
console.log('wrote audit/w394_table.json');
