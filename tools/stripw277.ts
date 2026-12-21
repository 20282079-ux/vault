// w277-b: sequential drawn strips, one Renderer, fixed 1/240 harness, draw every 4th step (60 Hz).
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync, mkdirSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';
const W = 360, H = 300, COLS = 6;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
mkdirSync('audit/img', { recursive: true });

type Cell = { img: Buffer; label: string };
function strip(mode: 'pole' | 'air') {
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset();
  sim.tickDraw = true;
  sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, planted = false, k = 0;
  const cells: Cell[] = [];
  while (sim.time < 18) {
    const T = (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed);
    if (sim.stage === 'run' && !planted && T <= C.PLANT_IDEAL) { planted = true; sim.plantQ = 1; }
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    k++;
    if (sim.stage === 'done') break;
    if (k % 4 !== 0) continue;
    if (sim.time * 60 < 1 - 1e-6) continue;
    const f = sim.frame();
    const inWin =
      mode === 'pole'
        ? f.stage === 'pole' && sim.stageTime >= 0.70 - 1e-6 && sim.stageTime <= 0.98 + 1e-6
        : f.stage === 'air' && f.phaseTime <= 0.30 + 1e-6;
    if (!inWin) continue;
    const cam: Cam =
      mode === 'pole'
        ? { x: 1.30 + camShift(sim, f, 'pole'), y: 4.20, scale: H / 3.3, shake: 0 }
        : { x: 1.85 + camShift(sim, f, 'air'), y: 4.55, scale: H / 3.3, shake: 0 };
    rend.draw(f, cam, extras);
    const ctx = canvas.getContext('2d');
    const label =
      mode === 'pole'
        ? `t ${f.time.toFixed(2)}  pole ${sim.stageTime.toFixed(2)}  up ${(Math.atan2(-f.up.x, f.up.y) * 180 / Math.PI).toFixed(1)}`
        : `t ${f.time.toFixed(2)}  air ${f.phaseTime.toFixed(2)}  up ${(Math.atan2(-f.up.x, f.up.y) * 180 / Math.PI).toFixed(1)}`;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, W, 18);
    ctx.fillStyle = '#fff';
    ctx.font = '12px monospace';
    ctx.fillText(label, 5, 13);
    cells.push({ img: Buffer.from(canvas.toBuffer('image/png')), label });
  }
  return cells;
}
// keep the athlete inside the fixed window: shift the window with the root only
// when the root leaves the window's middle 60%.
function camShift(sim: any, f: any, mode: 'pole' | 'air') {
  const base = mode === 'pole' ? 1.30 : 1.85;
  const dx = f.root.x - base;
  return dx > 0.55 ? dx - 0.55 : dx < -0.55 ? dx + 0.55 : 0;
}
async function sheet(name: string, cells: Cell[]) {
  const rows = Math.ceil(cells.length / COLS);
  const sheetC = createCanvas(W * COLS, H * rows);
  const g = sheetC.getContext('2d');
  g.fillStyle = '#111';
  g.fillRect(0, 0, W * COLS, H * rows);
  const { loadImage } = await import('@napi-rs/canvas');
  for (let i = 0; i < cells.length; i++) {
    const im = await loadImage(cells[i].img);
    g.drawImage(im as any, (i % COLS) * W, Math.floor(i / COLS) * H);
  }
  writeFileSync(`audit/img/${name}.png`, sheetC.toBuffer('image/png'));
  console.log(name, cells.length, 'frames:', cells.map((c) => c.label.slice(0, 16)).join(' | '));
}
const p = strip('pole');
const a = strip('air');
await sheet('w277b-strip-invert-pole', p);
await sheet('w277b-strip-air-roll', a);
