// W.395: dump the drawn run (60 Hz renderer chain) for the planted-foot drift
// audit: per row the rig joints (hips, knees, ankles, toes), the sim's foot
// targets (footNear/footFar with planted/ang), the leg hand-over (legAnkle*,
// legKnee*), root, hipX, speed. Writes audit/w395_run_table.json.
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
import { VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { LIMB, L, resetDrawLimit } from '../src/rig';

const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const KEEP = ['pelvis', 'chest', 'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF', 'shoulderN', 'shoulderF', 'elbowN', 'elbowF', 'handN', 'handF', 'head'];
resetDrawLimit();
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any);
rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any;
sim.reset();
sim.runQ = 1; sim.plantQ = 1;
let k = 0, frame = 0;
const rows: any[] = [];
const v2 = (p: any) => (p ? { x: p.x, y: p.y } : null);
const footOf = (t: any) => (t ? { x: t.x, y: t.y, planted: !!t.planted, ang: t.ang ?? null } : null);
while (sim.time < 12) {
  sim.step(1 / 240);
  k++;
  if (sim.stage !== 'run') break;
  if (k % 4 !== 0) continue;
  const f = sim.frame();
  const pg = { x: f.root.x, y: f.root.y + 0.25 };
  rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
  const j = (rend as any).prevJoints;
  const jj: any = {};
  for (const n of KEEP) if (j[n]) jj[n] = { x: j[n].x, y: j[n].y };
  rows.push({
    frame: frame++, time: f.time, runT: (sim as any).hipX, speed: (sim as any).speed,
    root: v2(f.root),
    footNear: footOf(f.footNear), footFar: footOf(f.footFar),
    legAnkleNear: v2(f.legAnkleNear), legAnkleFar: v2(f.legAnkleFar),
    legKneeNear: v2(f.legKneeNear), legKneeFar: v2(f.legKneeFar),
    legIK: !!f.legIK, j: jj,
  });
}
writeFileSync('audit/w395_run_table.json', JSON.stringify({ limb: { foot: L.foot, thigh: L.thigh, shin: L.shin, ankleY: LIMB.foot[0] }, rows }));
console.log('rows', rows.length);
