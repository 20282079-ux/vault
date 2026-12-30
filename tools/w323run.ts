// W.323: run-stage rows around the chin window: default drawn head offset from
// the chest, head-to-shaft (hand-hand chord) distance and the away normal.
import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim, type Vec } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const bars = process.argv[2] === '--all' ? [4.6, 4.9, 5.5, 6.0] : [4.6, 6.0];
for (const bar of bars) {
  C.BAR_H = bar; resetDrawLimit();
  const canvas = createCanvas(W, H); const rend = new Renderer(canvas as any); rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let k = 0;
  console.log(`--- bar ${bar}`);
  while (sim.time < 18) {
    sim.step(1 / 240); k++;
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    const fr = Math.round(k / 4);
    if (f.stage === 'pole' && fr > 290) break;
    if (fr < 262 || fr > 290) continue;
    const pg = { x: f.root.x, y: f.root.y + 0.25 };
    rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
    const j = (rend as any).prevJoints;
    const chest: Vec = j.chest, head: Vec = j.head, hN: Vec = j.handN, hF: Vec = j.handF;
    const ox = head.x - chest.x, oy = head.y - chest.y;
    const vx = hF.x - hN.x, vy = hF.y - hN.y, L = Math.hypot(vx, vy) || 1;
    const u = Math.max(0, Math.min(1, ((head.x - hN.x) * vx + (head.y - hN.y) * vy) / (L * L)));
    const px = hN.x + vx * u, py = hN.y + vy * u;
    const dx = head.x - px, dy = head.y - py, d = Math.hypot(dx, dy) || 1;
    console.log(`f${fr} ${f.stage} t ${f.phaseTime.toFixed(3)} off (${ox.toFixed(3)},${oy.toFixed(3)}) d ${Math.hypot(ox, oy).toFixed(3)} shaft ${d.toFixed(3)} n (${(dx / d).toFixed(3)},${(dy / d).toFixed(3)}) hands ${L.toFixed(3)}`);
  }
}
