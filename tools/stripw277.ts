// w277-b: sequential drawn strips, one Renderer, fixed 1/240 harness, draw every 4th step (60 Hz).
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync, mkdirSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type Cam, type SceneExtras } from '../src/render';
import { resetDrawLimit, buildRig, farElbowAzimuth, poleOrder, seedPoleOrder, type PoleOrderState } from '../src/rig';
const W = 360, H = 300, COLS = 6;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
mkdirSync('audit/img', { recursive: true });


// w277-c: the sandbox has no system fonts, so canvas fillText draws nothing.
// A tiny 5x7 pixel font (drawn with fillRect) prints the per-frame numbers.
const FONT: Record<string, string> = {
  '0': '01110 10001 10011 10101 11001 10001 01110',
  '1': '00100 01100 00100 00100 00100 00100 01110',
  '2': '01110 10001 00001 00010 00100 01000 11111',
  '3': '11110 00001 00001 01110 00001 00001 11110',
  '4': '00010 00110 01010 10010 11111 00010 00010',
  '5': '11111 10000 11110 00001 00001 10001 01110',
  '6': '00110 01000 10000 11110 10001 10001 01110',
  '7': '11111 00001 00010 00100 01000 01000 01000',
  '8': '01110 10001 10001 01110 10001 10001 01110',
  '9': '01110 10001 10001 01111 00001 00010 01100',
  a: '00000 00000 01110 00001 01111 10001 01111',
  c: '00000 00000 01110 10001 10000 10001 01110',
  d: '00001 00001 01111 10001 10001 10001 01111',
  e: '00000 00000 01110 10001 11111 10000 01110',
  f: '00110 01001 01000 11100 01000 01000 01000',
  g: '00000 01111 10001 10001 01111 00001 01110',
  h: '10000 10000 11110 10001 10001 10001 10001',
  i: '00100 00000 01100 00100 00100 00100 01110',
  l: '01100 00100 00100 00100 00100 00100 01110',
  m: '00000 00000 11010 10101 10101 10101 10101',
  n: '00000 00000 11110 10001 10001 10001 10001',
  o: '00000 00000 01110 10001 10001 10001 01110',
  p: '00000 11110 10001 10001 11110 10000 10000',
  r: '00000 00000 10110 11001 10000 10000 10000',
  s: '00000 00000 01111 10000 01110 00001 11110',
  t: '01000 01000 11100 01000 01000 01001 00110',
  u: '00000 00000 10001 10001 10001 10011 01101',
  w: '00000 00000 10001 10001 10101 10101 01010',
  F: '11111 10000 10000 11110 10000 10000 10000',
  N: '10001 11001 10101 10011 10001 10001 10001',
  '.': '00000 00000 00000 00000 00000 01100 01100',
  '-': '00000 00000 00000 11111 00000 00000 00000',
  '+': '00000 00100 00100 11111 00100 00100 00000',
  '(': '00010 00100 01000 01000 01000 00100 00010',
  ')': '01000 00100 00010 00010 00010 00100 01000',
};
function pixelText(ctx: any, str: string, x: number, y: number, sc = 2, col = '#fff'): void {
  ctx.fillStyle = col;
  let cx = x;
  for (const ch of str) {
    const g = FONT[ch];
    if (g) {
      const rows = g.split(' ');
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (rows[r][c] === '1') ctx.fillRect(cx + c * sc, y + r * sc, sc, sc);
    }
    cx += 6 * sc;
  }
}
type Cell = { img: Buffer; label: string };
function strip(mode: 'pole' | 'air') {
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset();
  sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, k = 0;
  const cells: Cell[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    k++;
    if (sim.stage === 'done') break;
    // w277-c: one buildRig per tick in lockstep with the sim (the gate's
    // cadence). tickDraw drew every tick through the renderer, whose extra
    // rig calls drifted the stateful dodge 3 cm off the gates' path.
    const f = sim.frame();
    buildRig(f);
    if (k % 4 !== 0) continue;
    if (sim.time * 60 < 1 - 1e-6) continue;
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
    const g0 = canvas.getContext('2d');
    g0.save();
    g0.setTransform(1, 0, 0, 1, 0, 0);
    g0.globalAlpha = 1;
    g0.fillStyle = 'rgba(0,0,0,0.6)';
    g0.fillRect(0, 0, W, 18);
    pixelText(g0, label, 4, 2, 2);
    g0.restore();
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

// w277-c: closeups of the drawn arms + head at pole 0.60..0.72. Each cell prints
// the per-frame minimum hand-head distance, the capsule gap (hand-head minus
// the head 0.112 + hand 0.048 radii) and the FAR-ARM DISC GAP: the head disc
// (0.112) to the drawn far arm (upper arm 0.062->0.048, elbow, forearm
// 0.045->0.03), negative = the head disc overlaps the far arm, plus the chosen
// far elbow azimuth.
const segP = (p: any, a: any, b: any) => {
  const vx = b.x - a.x, vy = b.y - a.y;
  const l = vx * vx + vy * vy || 1;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l));
  return { d: Math.hypot(p.x - (a.x + vx * u), p.y - (a.y + vy * u)), u };
};
type CellRow = { t: number; hh: number; line: number; gap: number; which: string; fgap: number; fwhich: string; faz: number; ovN: boolean; ovF: boolean; covN: number; covF: number; dHead: number; dN: number; dF: number; wantN: boolean; wantF: boolean; flipN: boolean; flipF: boolean };
// the gate harness (lockstep buildRig per tick from the reset, no renderer):
// the numbers printed beside the cells are the gate's own drawn numbers
function gateRows(): CellRow[] {
  resetDrawLimit();
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, k = 0;
  const out: CellRow[] = [];
  const pst: PoleOrderState = { tick: -1, overN: false, overF: false };
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    k++;
    if (sim.stage === 'done' || sim.stage === 'air') break;
    const f = sim.frame();
    const rig0 = buildRig(f);
    const j = rig0.j;
    if (sim.stage !== 'pole') { seedPoleOrder(pst, -1, rig0.front); continue; }
    if (k % 4 !== 0) continue;
    const ord = poleOrder(pst, Math.floor(sim.stageTime * 60 + 1e-6), rig0.j, rig0.fwd, rig0.front);
    const head = j.head;
    const hh = Math.min(Math.hypot(head.x - j.handN.x, head.y - j.handN.y), Math.hypot(head.x - j.handF.x, head.y - j.handF.y));
    const arms: [any, any, number, number, string][] = [
      [j.shoulderN, j.elbowN, 0.062, 0.048, 'N upper'],
      [j.elbowN, j.handN, 0.045, 0.03, 'N fore'],
      [j.shoulderF, j.elbowF, 0.062, 0.048, 'F upper'],
      [j.elbowF, j.handF, 0.045, 0.03, 'F fore'],
    ];
    let line = 9, gap = 9, which = '', fgap = 9, fwhich = '';
    for (const a of arms) {
      const r = segP(head, a[0], a[1]);
      const g = r.d - 0.112 - (a[2] + (a[3] - a[2]) * r.u);
      if (g < gap) { gap = g; which = a[4]; }
      if (a[4].startsWith('F') && g < fgap) { fgap = g; fwhich = a[4]; }
      if (r.d < line) line = r.d;
    }
    if (process.env.DBG && sim.stageTime > 0.68 && sim.stageTime < 0.71) console.log('GATE', sim.stageTime.toFixed(4), 'hh', hh.toFixed(4));
    out.push({ t: sim.stageTime, hh, line, gap, which, fgap, fwhich, faz: farElbowAzimuth(), ovN: ord.overN, ovF: ord.overF, covN: ord.covN, covF: ord.covF, dHead: ord.dHead, dN: ord.dN, dF: ord.dF, wantN: ord.wantN, wantF: ord.wantF, flipN: ord.flipN, flipF: ord.flipF });
  }
  return out;
}
function closeups(rows: CellRow[], marks: number[]) {
  resetDrawLimit();
  const w = 420, h = 360, cols = 4;
  const MID = marks.length;
  const canvas = createCanvas(w, h);
  const rend = new Renderer(canvas as any);
  rend.W = w; rend.H = h; rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, k = 0;
  const cells: Cell[] = [];
  while (sim.time < 18 && cells.length < MID) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    k++;
    if (sim.stage === 'done') break;
    const f = sim.frame();
    buildRig(f);
    if (k % 4 !== 0 || sim.stage !== 'pole') continue;
    const tgt = marks[cells.length];
    if (sim.stageTime < tgt - 0.0085) continue;
    const j = buildRig(f).j;
    const head = j.head;
    const xs = [j.shoulderN.x, j.elbowN.x, j.handN.x, j.shoulderF.x, j.elbowF.x, j.handF.x, head.x];
    const ys = [j.shoulderN.y, j.elbowN.y, j.handN.y, j.shoulderF.y, j.elbowF.y, j.handF.y, head.y];
    const bx = (Math.min(...xs) + Math.max(...xs)) / 2, by = (Math.min(...ys) + Math.max(...ys)) / 2;
    const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    const band = 60;
    const scale = Math.min(w / (bw + 0.30), (h - band) / (bh + 0.34));
    // keep the drawn elbow hints fresh: draw every 60 Hz frame of the pole
    rend.draw(f, { x: bx, y: by + band / 2 / scale, scale, shake: 0 } as Cam, extras);
    // the numbers are the gate-harness row at the same pole time
    const row = rows.reduce((a, b) => (Math.abs(b.t - sim.stageTime) < Math.abs(a.t - sim.stageTime) ? b : a));
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(0,0,0,0.86)';
    ctx.fillRect(0, 0, w, band);
    const sgn = (x: number) => (x >= 0 ? '+' : '') + x.toFixed(3);
    pixelText(ctx, `t ${f.time.toFixed(2)} pole ${sim.stageTime.toFixed(2)}`, 6, 5, 2);
    pixelText(ctx, `hand-head ${row.hh.toFixed(3)} capsule ${sgn(row.hh - 0.160)}`, 6, 21, 2);
    pixelText(ctx, `far gap ${sgn(row.fgap)} ${row.fwhich.replace(' ', '')} az ${row.faz.toFixed(2)}`, 6, 37, 2);
    pixelText(ctx, `draw N ${row.ovN ? 'OVER' : 'under'} F ${row.ovF ? 'OVER' : 'under'} covF ${row.covF.toFixed(3)} dH ${row.dHead.toFixed(2)} dF ${row.dF.toFixed(2)}`, 6, 53, 2);
    ctx.restore();
    const label = `pole ${sim.stageTime.toFixed(2)} far-arm gap ${sgn(row.fgap)} az ${row.faz.toFixed(2)} order N:${row.ovN ? 'OVER' : 'under'} F:${row.ovF ? 'OVER' : 'under'}`;
    if (process.env.DBG) console.log('CELL', sim.stageTime.toFixed(4), 'row', row.t.toFixed(4), 'hh', row.hh.toFixed(4));
    cells.push({ img: Buffer.from(canvas.toBuffer('image/png')), label });
  }
  return { cells, w, h, cols };
}
async function sheet(name: string, cells: Cell[], W: number, H: number, COLS: number) {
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
const gr = gateRows();
const cu = closeups(gr, [0.60, 0.62, 0.64, 0.66, 0.68, 0.70, 0.72]);
const cu2 = closeups(gr, [0.90, 0.92, 0.94, 0.96, 0.98, 1.00, 1.02]);
const p = strip('pole');
const a = strip('air');
await sheet('w277c-strip-invert-pole', p, W, H, COLS);
await sheet('w277c-strip-air-roll', a, W, H, COLS);
await sheet('w277c-closeup-arm-head', cu.cells, cu.w, cu.h, cu.cols);
await sheet('w277c-closeup-release', cu2.cells, cu2.w, cu2.h, cu2.cols);
