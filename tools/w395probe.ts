// W.395 probe: drawn pelvis / hand / foot / elbow / knee across the air->land seam, bar 4.60 or argv bar.
import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit, L } from '../src/rig';

const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
C.BAR_H = Number(process.argv[2] ?? 4.6);
resetDrawLimit();
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any);
rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any;
sim.reset();
sim.runQ = 1; sim.plantQ = 1;
let k = 0, frame = 0;
let prev: any = null;
const ang = (a: any, b: any, c: any) => Math.acos(Math.max(-1, Math.min(1, ((a.x-b.x)*(c.x-b.x)+(a.y-b.y)*(c.y-b.y))/(Math.hypot(a.x-b.x,a.y-b.y)*Math.hypot(c.x-b.x,c.y-b.y)||1))))*180/Math.PI;
const out: string[] = [];
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!(sim as any)._sw && sim.stageTime >= C.SWING_IDEAL) { (sim as any)._sw = 1; sim.swing(); }
    if (!(sim as any)._tu && sim.stageTime >= C.TURN_IDEAL) { (sim as any)._tu = 1; sim.turn(); }
  }
  sim.step(1 / 240);
  k++;
  if (sim.stage === 'done') break;
  if (k % 4 !== 0) continue;
  const f = sim.frame();
  const pg = { x: f.root.x, y: f.root.y + 0.25 };
  rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
  const j = (rend as any).prevJoints;
  const near = (f.stage === 'air' && f.phaseTime > 1.50) || (f.stage === 'land' && f.phaseTime < 0.21);
  if (near) {
    const step = (n: string) => (prev ? Math.hypot(j[n].x - prev[n].x, j[n].y - prev[n].y) : 0);
    const hm = (q: any) => ({ x: (q.hipN.x + q.hipF.x) / 2, y: (q.hipN.y + q.hipF.y) / 2 });
    const rel = (n: string) => (prev ? Math.hypot(j[n].x - hm(j).x - (prev[n].x - hm(prev).x), j[n].y - hm(j).y - (prev[n].y - hm(prev).y)) : 0);
    out.push(`f${frame} ${f.stage} t${f.phaseTime.toFixed(4)} pel(${j.pelvis.x.toFixed(3)},${j.pelvis.y.toFixed(3)}) vPel ${(step('pelvis')*60).toFixed(2)} step k ${step('kneeN').toFixed(3)}/${step('kneeF').toFixed(3)} a ${step('ankleN').toFixed(3)}/${step('ankleF').toFixed(3)} t ${step('toeN').toFixed(3)}/${step('toeF').toFixed(3)} h ${step('handN').toFixed(3)}/${step('handF').toFixed(3)} elbTurn ${(prev ? Math.max(Math.abs(ang(j.chest,j.shoulderN,j.elbowN)-ang(prev.chest,prev.shoulderN,prev.elbowN)), Math.abs(ang(j.chest,j.shoulderF,j.elbowF)-ang(prev.chest,prev.shoulderF,prev.elbowF))) : 0).toFixed(1)} kneeTurn ${(prev ? Math.max(Math.abs(ang(j.hipN,j.kneeN,j.ankleN)-ang(prev.hipN,prev.kneeN,prev.ankleN)), Math.abs(ang(j.hipF,j.kneeF,j.ankleF)-ang(prev.hipF,prev.kneeF,prev.ankleF))) : 0).toFixed(1)} relMax ${Math.max(...['pelvis','chest','head','kneeN','kneeF','ankleN','ankleF','toeN','toeF','handN','handF','elbowN','elbowF'].map(rel)).toFixed(3)}`);
  }
  prev = j;
  if (f.stage === 'land' && f.phaseTime > 0.21) break;
  frame++;
}
console.log(out.join('\n'));
