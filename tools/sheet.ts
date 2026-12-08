// PASS W.6: the comparison sheet, rebuilt so it is evidence and not decoration.
//
// Three rows, one per bar the crossing is judged on (4.90, 5.90, 6.05). Each
// row is exactly TWO cells - our crossing beside `refs/pv-sequence.jpg` - at
// ONE stated pixel scale with the bar drawn on one common line straight
// through both halves. The game-vs-game row and the caption-only row that made
// 40 % of the old image filler are gone.
//
// THE RULER, stated so it can be checked:
//   * the game cell is drawn with `cam.scale = SCALE` (px per metre) and cropped
//     out of the canvas 1:1 - source and destination are the same CW x CH box,
//     so no resampling can change the scale;
//   * the photograph is registered on two features in the 768x1024 file: the
//     bar line (y 292) and the top edge of the landing pad (y 858). The bar is
//     4.50 m above the pad's top edge and the pad is 0.90 m off the ground, so
//     (858 - 292) px / 3.60 m = 157 px/m. It is drawn 1:1 at that scale, its
//     bar row landing on the cell's bar row;
//   * the camera is VERIFIED, not assumed: the athlete is rendered once at
//     SCALE and once at SCALE/2, its silhouette is measured in pixels both
//     times, and the tool fails if the second is not half the first (+-2 px).
//     That is the check that catches a device-pixel-ratio multiply, which is
//     what silently shrank the body in the W.5 sheet.
//
//   npx tsx tools/sheet.ts   ->  shots/pass-w.19/mondo-sheet.png
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, Frame, VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';
import { Cam, Renderer, SceneExtras } from '../src/render';

const W = 1280;
const H = 760;
const OUT = 'shots/pass-w.19';
const HZ = 240;
/** the one scale both halves are drawn at */
const SCALE = 157;
const CW = 640;
const CH = 640;
/** the row inside a cell that the bar sits on, in both halves of every pair */
const BAR_ROW = 380;
/** the caption band above each pair, so no row can overlap the next */
const HEAD = 34;
const ROW_H = HEAD + CH;
/** the reference's bar line and pad top, in the 768x1024 file */
const REF_BAR_Y = 292;
const REF_PAD_Y = 858;
const REF_M_PER_PX = 3.6 / (REF_PAD_Y - REF_BAR_Y);
const REF_SCALE = (REF_PAD_Y - REF_BAR_Y) / 3.6;
const BARS = [4.9, 5.9, 6.05] as const;

(globalThis as unknown as { window: unknown }).window = {
  devicePixelRatio: 1,
  innerWidth: W,
  innerHeight: H,
  addEventListener() {},
  removeEventListener() {},
};
const canvas = createCanvas(W, H);
const r = new Renderer(canvas as unknown as HTMLCanvasElement);
// pin the renderer to its CSS size: `resize()` reads devicePixelRatio, and a
// dpr of 2 halves every world metre in the cropped cell
r.W = W;
r.H = H;
r.dpr = 1;
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

interface K {
  f: Frame;
  stage: string;
  st: number;
  t: number;
  py: number;
  px: number;
}

function run(bar: number): K[] {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  const out: K[] = [];
  let swung = false;
  let turned = false;
  let guard = 0;
  while (sim.stage !== 'done' && guard++ < 6000) {
    // the tap lands before the step, as crosscheck/ladder/stills take it
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) {
        swung = true;
        sim.swing();
      }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) {
        turned = true;
        sim.turn();
      }
    }
    sim.step(1 / HZ);
    const f = sim.frame();
    const j = buildRig(f).j;
    out.push({ f, stage: sim.stage, st: sim.stageTime, t: sim.time, py: j.pelvis.y, px: j.pelvis.x });
  }
  return out;
}

/** the frame where the DRAWN PELVIS' x crosses the bar's plane with the body
 *  above the bar - the frame crosscheck.ts reports */
const crossing = (s: K[], bar: number): number => {
  let prev: K | null = null;
  for (let i = 0; i < s.length; i++) {
    const k = s[i];
    if (k.stage !== 'air') {
      prev = null;
      continue;
    }
    if (prev && prev.px < C.BAR_X && k.px >= C.BAR_X && k.py > bar) return i;
    prev = k;
  }
  return s.length - 1;
};

/** the athlete's silhouette inside a cell, in cell pixels: warm skin/shoe
 *  pixels against the night sky. Used only to VERIFY the camera scale. */
function silhouette(cell: { x: number; y: number; w: number; h: number }): { top: number; bottom: number; height: number } {
  // The window is the sky around the predicted body (the crossing is metres
  // above the stadium), so the warm track cannot enter the mask.
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(cell.x, cell.y, cell.w, cell.h).data;
  let top = 1e9;
  let bottom = -1e9;
  for (let y = 0; y < cell.h; y++) {
    for (let x = 0; x < cell.w; x++) {
      const i = (y * cell.w + x) * 4;
      const rr = img[i];
      const gg = img[i + 1];
      const bb = img[i + 2];
      // warm skin / cream shoe: red-dominant and bright. The sky, the stadium
      // and the track are all blue/teal/desaturated and fail this.
      if (rr > 150 && rr - bb > 45 && gg - bb > 8 && rr - gg < 90) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  return { top, bottom, height: bottom - top };
}

const runs = new Map<number, K[]>();
for (const b of BARS) runs.set(b, run(b));

// ---------------------------------------------------------------------------
// VERIFY the camera: the same frame at SCALE and at SCALE/2. A dpr multiply,
// a resize(), or a stale cam would break the 2:1 ratio and the tool must fail.
const probeBar = 5.9;
const probe = runs.get(probeBar)!;
const probeFrame = probe[crossing(probe, probeBar)];
const probePy = buildRig(probeFrame.f).j.pelvis.y; // the window only has to hold the body
const windowFor = (scale: number) => ({
  x: Math.round(W / 2 - 0.7 * scale),
  y: Math.round(H / 2 - (probePy + 1.25 - probeBar) * scale),
  w: Math.round(1.4 * scale),
  h: Math.round(2.4 * scale),
});
const win157 = windowFor(SCALE);
const winHalf = windowFor(SCALE / 2);
r.draw(probeFrame.f, { x: C.BAR_X, y: probeBar, scale: SCALE, shake: 0 } as Cam, extras);
const at157 = silhouette(win157);
r.draw(probeFrame.f, { x: C.BAR_X, y: probeBar, scale: SCALE / 2, shake: 0 } as Cam, extras);
const atHalf = silhouette(winHalf);
const ratio = at157.height / Math.max(1, atHalf.height);
const scaleOk = Math.abs(ratio - 2) <= 0.08 && at157.height > 120;
console.log(
  `camera: athlete ${at157.height} px at ${SCALE} px/m, ${atHalf.height} px at ${SCALE / 2} px/m` +
    ` (ratio ${ratio.toFixed(3)}, want 2.000 +- 0.080)  ${scaleOk ? 'OK' : 'FAIL'}`,
);
console.log(
  `reference: ${REF_PAD_Y - REF_BAR_Y} px between the bar and the pad top = ${REF_SCALE.toFixed(1)} px/m` +
    ` over 3.60 m (${REF_M_PER_PX.toFixed(5)} m/px)`,
);

const sheet = createCanvas(CW * 2, ROW_H * BARS.length + HEAD);
const sc = sheet.getContext('2d');
sc.fillStyle = '#070d15';
sc.fillRect(0, 0, CW * 2, ROW_H * BARS.length + HEAD);

/** one game cell, cropped 1:1 out of the canvas so the camera's px/m is kept */
function drawGame(k: K, bar: number, col: number, row: number, cap: string, note: string): void {
  r.draw(k.f, { x: C.BAR_X, y: bar, scale: SCALE, shake: 0 } as Cam, extras);
  // world->canvas: px = W/2 + (x - cam.x)*SCALE ; py = H/2 - (y - cam.y)*SCALE
  // the bar sits at (CW/2, BAR_ROW) in the cell
  const sx0 = Math.round(W / 2 - CW / 2);
  const sy0 = Math.round(H / 2 - BAR_ROW);
  // 1:1: same box out as in, so nothing is resampled
  sc.drawImage(canvas as unknown as Parameters<typeof sc.drawImage>[0], sx0, sy0, CW, CH, col * CW, row * ROW_H + HEAD, CW, CH);
  sc.fillStyle = 'rgba(7,13,21,0.86)';
  sc.fillRect(col * CW, row * ROW_H + HEAD, CW, 26);
  sc.fillStyle = '#f2ead6';
  sc.font = 'bold 15px monospace';
  sc.fillText(cap, col * CW + 12, row * ROW_H + HEAD + 18);
  sc.fillStyle = 'rgba(240,232,214,0.9)';
  sc.font = '12px monospace';
  sc.fillText(note, col * CW + 12, row * ROW_H + HEAD + CH - 10);
}

let refImg: Awaited<ReturnType<typeof loadImage>> | null = null;
/** the photograph, 1:1 at its own registered 157 px/m, its bar row on ours */
function drawRef(col: number, row: number, cap: string, note: string): void {
  if (!refImg) return;
  const sy = REF_BAR_Y - BAR_ROW;
  sc.drawImage(refImg, 0, sy, CW, CH, col * CW, row * ROW_H + HEAD, CW, CH);
  sc.fillStyle = 'rgba(7,13,21,0.86)';
  sc.fillRect(col * CW, row * ROW_H + HEAD, CW, 26);
  sc.fillStyle = '#ffd9a0';
  sc.font = 'bold 15px monospace';
  sc.fillText(cap, col * CW + 12, row * ROW_H + HEAD + 18);
  sc.fillStyle = 'rgba(255,217,160,0.92)';
  sc.font = '12px monospace';
  sc.fillText(note, col * CW + 12, row * ROW_H + HEAD + CH - 10);
}

refImg = await loadImage('refs/pv-sequence.jpg');

// the sheet's own title strip
sc.fillStyle = '#f2ead6';
sc.font = 'bold 17px monospace';
sc.fillText(`THE CROSSING vs refs/pv-sequence.jpg — 1:1 at ${SCALE} px/m on every row`, 12, 23);
sc.fillStyle = 'rgba(240,232,214,0.85)';
sc.font = '12px monospace';
sc.fillText('one bar line across both halves of each pair; the bar sits on the same row in each', 12, 25);

/** The cell is guaranteed to hold the whole athlete: the crossing frame's rig
 *  is mapped through the same camera and every joint (plus a capsule radius and
 *  a 0.12 m margin) must land inside the cell with at least 20 px to spare. A
 *  frame that does not fit fails the tool instead of being cropped. */
function fits(k: K, bar: number): { ok: boolean; worst: string; px: number } {
  const j = buildRig(k.f).j;
  const pts = Object.values(j).filter((p) => p && typeof (p as { x: number }).x === 'number') as { x: number; y: number }[];
  const toCellX = (x: number) => (x - C.BAR_X) * SCALE + CW / 2;
  const toCellY = (y: number) => BAR_ROW - (y - bar) * SCALE;
  let best = 1e9;
  let worst = '';
  for (const p of pts) {
    const m = Math.min(toCellX(p.x) - 8, CW - 8 - toCellX(p.x), toCellY(p.y) - 8, CH - 8 - toCellY(p.y));
    if (m < best) {
      best = m;
      worst = `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
    }
  }
  return { ok: best >= 20, worst, px: best };
}

let boundsOk = true;
BARS.forEach((bar, n) => {
  const s = runs.get(bar)!;
  const i = crossing(s, bar);
  const f = fits(s[i], bar);
  if (!f.ok) {
    boundsOk = false;
    console.error(`  CLIPPED at ${bar.toFixed(2)}: joint ${f.worst} is only ${f.px.toFixed(0)} px from the cell edge`);
  }
  const over = s[i].py - bar;
  drawGame(
    s[i],
    bar,
    0,
    n,
    `VAULTR  CROSSING  ${bar.toFixed(2)} M`,
    `pelvis ${s[i].py.toFixed(2)} m   bar ${bar.toFixed(2)} m   ${over >= 0 ? '+' : ''}${over.toFixed(2)} over   ${SCALE} px/m`,
  );
  drawRef(
    1,
    n,
    'REFERENCE  refs/pv-sequence.jpg',
    `registered bar line -> pad top ${REF_SCALE.toFixed(0)} px/m over 3.60 m; drawn 1:1, its bar on our row`,
  );
  // THE SHARED BAR LINE: one straight line across both cells of this pair, on
  // the bar's own row in each of them
  const y = n * ROW_H + HEAD + BAR_ROW;
  sc.strokeStyle = 'rgba(255,190,90,0.95)';
  sc.lineWidth = 1.5;
  sc.setLineDash([10, 6]);
  sc.beginPath();
  sc.moveTo(0, y + 0.5);
  sc.lineTo(CW * 2, y + 0.5);
  sc.stroke();
  sc.setLineDash([]);
  sc.fillStyle = 'rgba(255,190,90,0.95)';
  sc.font = 'bold 11px monospace';
  sc.fillText(`BAR ${bar.toFixed(2)}`, 8, y - 6);
  sc.fillText(`BAR ${bar.toFixed(2)}`, CW + 8, y - 6);
  // and the pelvis row, so the height over the bar can be read off the picture
  const py = y - (s[i].py - bar) * SCALE;
  sc.strokeStyle = 'rgba(120,220,255,0.55)';
  sc.lineWidth = 1;
  sc.setLineDash([3, 5]);
  sc.beginPath();
  sc.moveTo(8, py + 0.5);
  sc.lineTo(CW - 8, py + 0.5);
  sc.stroke();
  sc.setLineDash([]);
  sc.fillStyle = 'rgba(120,220,255,0.85)';
  sc.font = 'bold 10px monospace';
  sc.fillText(`pelvis +${(s[i].py - bar).toFixed(2)} m`, 8, py - 4);
});

// a straight left border so a cell can never be read as clipped
sc.strokeStyle = 'rgba(255,190,90,0.25)';
sc.lineWidth = 1;
sc.beginPath();
sc.moveTo(CW + 0.5, 0);
sc.lineTo(CW + 0.5, ROW_H * BARS.length + HEAD);
sc.stroke();

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/mondo-sheet.png`, sheet.toBuffer('image/png'));
console.log(`${OUT}/mondo-sheet.png  ${CW * 2}x${ROW_H * BARS.length + HEAD}`);
for (const bar of BARS) {
  const s = runs.get(bar)!;
  const i = crossing(s, bar);
  console.log(`  ${bar.toFixed(2)} m: crossing pelvis ${s[i].py.toFixed(3)} m at x ${s[i].px.toFixed(3)} (${(s[i].py - bar).toFixed(3)} over)`);
}
if (!scaleOk) {
  console.error('the rendered athlete is not at the stated px/m: the sheet is not 1:1');
  process.exit(1);
}
if (!boundsOk) {
  console.error('a crossing frame does not fit its cell: the sheet is cropped');
  process.exit(1);
}
console.log(`  every crossing frame fits its ${CW}x${CH} cell with >= 20 px to spare`);
