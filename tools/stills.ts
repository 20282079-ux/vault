// PASS W: the stills, rendered headlessly.
//
// The game's own Renderer (src/render.ts) is a Canvas2D scene painter: it reads
// a Frame and a camera and draws the athlete, the pole, the bar, the box and
// the pit. Nothing in it touches a browser beyond `window.devicePixelRatio` in
// resize(), so a node canvas is all it needs - the stills are then the SAME
// picture the game draws, not a second stick figure that could flatter the sim.
//
//   npx tsx tools/stills.ts
//
// writes shots/pass-w.20/*.png: one per phase of the perfect vault at the DEFAULT
// rung, the athlete over a 5.90 and a 6.05 bar, one clearly missed attempt, and
// the crossing strip (five drawn frames around the bar's plane).
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, Frame, VaultSim } from '../src/sim';
import { Cam, Renderer, SceneExtras } from '../src/render';
import { buildRig } from '../src/rig';
import { athleteBounds, Camera as GameCamera, type Viewport } from '../src/camera';

const W = Number(process.env.SHOTS_W ?? 1280);
const H = Number(process.env.SHOTS_H ?? 760);
const OUT = process.env.SHOTS_OUT ?? 'shots/pass-w.23';
/** the game's default rung: the ladder's own plan is read at this bar */
const DEFAULT_BAR = 4.9;
const HZ = 240;
// A function-safe deep clone. A Frame carries a function (`matDent`'s foam
// probe) once the land starts, and structuredClone throws on it - which killed
// every still after the air. Functions are shared by reference; everything else
// is copied.
const cloneFrame = (o: any): any => Array.isArray(o) ? o.map(cloneFrame) : (o && typeof o === 'object') ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'function' ? v : cloneFrame(v)])) : o;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// the renderer reads these in resize(); node has no window, so give it one
(globalThis as unknown as { window: unknown }).window = {
  devicePixelRatio: 1,
  innerWidth: W,
  innerHeight: H,
  addEventListener() {},
  removeEventListener() {},
};

// ---------------------------------------------------------------- snapshot --

interface Snap {
  f: Frame;
  stage: string;
  st: number;
  time: number;
  /** drawn pelvis, from the same rig the renderer uses */
  px: number;
  py: number;
  /** the top hand's height, if it is on the pole */
  hy: number;
  /** the sim's own bar-hit latch (a clipped bar) */
  hit: boolean;
  psi: number;
  /** PASS W.23: the game camera's own framing for this frame (60 Hz updates) */
  cam: Cam;
}

/** Run one attempt and keep every drawn frame, so the phase picker can look
 *  backwards and forwards (a phase is a landmark, not a hardcoded time). */
function attempt(bar: number, swingAtIn?: number, turnAtIn?: number, runQ = 1, plantQ = 1): Snap[] {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  // PASS W.5: the cue times are read AFTER reset. `reset()` scales the clock
  // constants by this vault's clockK in place (SWING_IDEAL 0.40 -> 0.359 at
  // 4.90), and a default argument (`swingAt = C.SWING_IDEAL`) is evaluated
  // BEFORE the call runs, so the stills were tapping the unscaled 0.40/1.00 -
  // a different vault from the one crosscheck.ts and ladder.ts measure.
  const swingAt = swingAtIn ?? C.SWING_IDEAL;
  const turnAt = turnAtIn ?? C.TURN_IDEAL;
  sim.runQ = runQ;
  sim.plantQ = plantQ;
  let swingDone = false;
  let turnDone = false;
  let rigP: { n: { x: number; y: number }; f: { x: number; y: number } } | undefined;
  const out: Snap[] = [];
  const view: Viewport = { W, H };
  const gcam = new GameCamera();
  let guard = 0;
  while (sim.stage !== 'done' && guard++ < 6000) {
    // PASS W.5: the tap lands BEFORE the step, exactly as crosscheck.ts,
    // ladder.ts and sheet.ts take it. Tapping after the step shifted the whole
    // flight by one 240 Hz frame, so the stills' crossing frame was a different
    // vault from the one crosscheck reports (pelvis 4.90 at the plane instead of
    // 5.71).
    if (sim.stage === 'pole') {
      if (!swingDone && sim.stageTime >= swingAt) {
        swingDone = true;
        sim.swing();
      }
      if (!turnDone && sim.stageTime >= turnAt) {
        turnDone = true;
        sim.turn();
      }
    }
    sim.step(1 / HZ);
    const f = sim.frame();
    // the stills are shot through the game's own camera, not a second framing
    if (out.length === 0) gcam.cut(sim, f, view);
    if (out.length % 4 === 0) gcam.update(1 / 60, sim, f, view);
    // W.149a (audit): one persistent state object, mutated - the re-seed must
    // run in the stills exactly as it runs in the game.
    if (!rigP) rigP = { n: { x: 0, y: 0 }, f: { x: 0, y: 0 } };
    const r = buildRig(f, rigP as any);
    rigP.n = r.j.elbowN; rigP.f = r.j.elbowF; (rigP as any).hn = r.j.handN; (rigP as any).hf = r.j.handF;
    out.push({
      f: cloneFrame(f),
      stage: sim.stage,
      st: sim.stageTime,
      time: sim.time,
      px: r.j.pelvis.x,
      py: r.j.pelvis.y,
      hy: f.handTop ? f.handTop.y : NaN,
      hit: !!(sim as unknown as { barHit?: boolean }).barHit,
      psi: (sim as unknown as { psi: number }).psi,
      cam: { x: gcam.x, y: gcam.y, scale: gcam.scale, shake: 0 },
    });
  }
  return out;
}

// ------------------------------------------------------------- phase picks --

const firstOf = (s: Snap[], stage: string) => s.findIndex((k) => k.stage === stage);
const atStageTime = (s: Snap[], stage: string, t: number) => {
  let best = -1;
  let err = 1e9;
  s.forEach((k, i) => {
    if (k.stage !== stage) return;
    const e = Math.abs(k.st - t);
    if (e < err) {
      err = e;
      best = i;
    }
  });
  return best;
};
/** The crossing frame: where the drawn pelvis' x actually CROSSES the bar's
 *  plane with the body above the bar.
 *
 *  PASS W.5: the old pick minimised `|px - BAR_X| + 2.5*max(0, bar - py)`, which
 *  at 4.90 returned the first frame whose drawn hips sat at bar height with the
 *  pelvis exactly on the plane - `pelvis y 4.90 (bar 4.90, +0.00)`, the START of
 *  the pass - instead of the crossing. It is the same frame tools/crosscheck.ts
 *  samples: the first drawn pelvis at or past BAR_X while the body is above the
 *  bar (pelvis y 5.56 at 4.90, +0.66). */
const crossing = (s: Snap[], bar: number) => {
  let prev: Snap | null = null;
  for (let i = 0; i < s.length; i++) {
    const k = s[i];
    if (k.stage !== 'air') {
      prev = null;
      continue;
    }
    // the frame that straddles the plane: in front of it last frame, at or past
    // it now, with the hips over the bar (not the hips half a metre below it on
    // the way down)
    if (prev && prev.px < C.BAR_X && k.px >= C.BAR_X && k.py > bar) return i;
    prev = k;
  }
  // a vault whose drawn hips never reach the plane: the highest frame over the
  // bar, so the still is still the closest thing to a crossing the run has
  let best = -1;
  let err = 1e9;
  s.forEach((k, i) => {
    if (k.stage !== 'air' || k.py <= bar) return;
    const e = Math.abs(k.px - C.BAR_X);
    if (e < err) {
      err = e;
      best = i;
    }
  });
  if (best >= 0) return best;
  let top = -1;
  let y = -1e9;
  s.forEach((k, i) => {
    if (k.stage !== 'air') return;
    if (k.py > y) {
      y = k.py;
      top = i;
    }
  });
  return top;
};

/** the pelvis' height at the plane, interpolated between the two frames that
 *  straddle it - the number crosscheck's table reports */
const crossingY = (s: Snap[], i: number): number => {
  const k = s[i];
  const p = i > 0 ? s[i - 1] : null;
  if (!k || !p || k.px === p.px) return k ? k.py : NaN;
  const u = (C.BAR_X - p.px) / (k.px - p.px);
  return p.py + (k.py - p.py) * Math.min(1, Math.max(0, u));
};

// ------------------------------------------------------------------ overlay --

/** a 3x5 vector font: node has no font files, and the caption is part of the
 *  evidence (bar height, phase), so it is drawn, not typeset */
const FONT: Record<string, number[]> = {
  '0': [7, 5, 5, 5, 7], '1': [2, 6, 2, 2, 7], '2': [7, 1, 7, 4, 7], '3': [7, 1, 3, 1, 7],
  '4': [5, 5, 7, 1, 1], '5': [7, 4, 7, 1, 7], '6': [7, 4, 7, 5, 7], '7': [7, 1, 1, 1, 1],
  '8': [7, 5, 7, 5, 7], '9': [7, 5, 7, 1, 7],
  A: [2, 5, 7, 5, 5], B: [6, 5, 6, 5, 6], C: [3, 4, 4, 4, 3], D: [6, 5, 5, 5, 6],
  E: [7, 4, 6, 4, 7], F: [7, 4, 6, 4, 4], G: [3, 4, 5, 5, 3], H: [5, 5, 7, 5, 5],
  I: [7, 2, 2, 2, 7], J: [1, 1, 5, 5, 2], K: [5, 5, 6, 5, 5], L: [4, 4, 4, 4, 7],
  M: [5, 7, 7, 5, 5], N: [6, 5, 5, 5, 5], O: [2, 5, 5, 5, 2], P: [6, 5, 6, 4, 4],
  Q: [2, 5, 5, 6, 3], R: [6, 5, 6, 5, 5], S: [3, 4, 2, 1, 6], T: [7, 2, 2, 2, 2],
  U: [5, 5, 5, 5, 7], V: [5, 5, 5, 5, 2], W: [5, 5, 7, 7, 5], X: [5, 5, 2, 5, 5],
  Y: [5, 5, 2, 2, 2], Z: [7, 1, 2, 4, 7],
  '-': [0, 0, 7, 0, 0], '.': [0, 0, 0, 0, 2], ':': [0, 2, 0, 2, 0], '+': [0, 2, 7, 2, 0],
  '/': [1, 1, 2, 4, 4], ' ': [0, 0, 0, 0, 0], '!': [2, 2, 2, 0, 2], '?': [7, 1, 3, 0, 2],
};

function text(
  ctx: ReturnType<ReturnType<typeof createCanvas>['getContext']>,
  s: string,
  x: number,
  y: number,
  px: number,
  col: string,
): number {
  let cx = x;
  for (const raw of s.toUpperCase()) {
    const g = FONT[raw] ?? FONT['?'];
    for (let r = 0; r < 5; r++) {
      for (let b = 0; b < 3; b++) {
        if (g[r] & (4 >> b)) {
          ctx.fillStyle = col;
          ctx.fillRect(cx + b * px, y + r * px, px, px);
        }
      }
    }
    cx += 4 * px;
  }
  return cx - x;
}

// ------------------------------------------------------------------ render --

const canvas = createCanvas(W, H);
const r = new Renderer(canvas as unknown as HTMLCanvasElement);
r.W = W;
r.H = H;
r.dpr = 1;
const ctx = canvas.getContext('2d');

const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

/** the game camera's framing for this frame (W.23: it is recorded in the snap) */
function camera(k: Snap): Cam {
  return k.cam;
}
function shoot(name: string, k: Snap, caption: string, note = ''): void {
  const cam = camera(k);
  r.draw(k.f, cam, extras);
  // ---- height ruler (left): every metre from 0 to 7, so a clearance reads
  const sy = (y: number) => H / 2 - (y - cam.y) * cam.scale;
  const ruleX = 34;
  ctx.fillStyle = 'rgba(8,14,24,0.55)';
  ctx.fillRect(ruleX - 8, 0, 78, H);
  ctx.strokeStyle = 'rgba(233,225,205,0.55)';
  ctx.lineWidth = 1;
  for (let m = 0; m <= 7; m++) {
    const y = sy(m);
    if (y < 8 || y > H - 8) continue;
    ctx.beginPath();
    ctx.moveTo(ruleX, y);
    ctx.lineTo(ruleX + 9, y);
    ctx.stroke();
    text(ctx, String(m), ruleX + 14, y - 5, 2, 'rgba(233,225,205,0.8)');
  }
  ctx.strokeStyle = 'rgba(233,225,205,0.25)';
  ctx.beginPath();
  ctx.moveTo(ruleX, sy(0));
  ctx.lineTo(ruleX, sy(7));
  ctx.stroke();
  // the bar's line across the frame, so "+0.32 m over the bar" is visible
  ctx.strokeStyle = 'rgba(248,236,205,0.30)';
  ctx.setLineDash([7, 7]);
  ctx.beginPath();
  ctx.moveTo(ruleX, sy(C.BAR_H));
  ctx.lineTo(W, sy(C.BAR_H));
  ctx.stroke();
  ctx.setLineDash([]);
  // ---- caption
  ctx.fillStyle = 'rgba(8,14,24,0.62)';
  ctx.fillRect(0, 0, W, 46);
  ctx.fillStyle = 'rgba(8,14,24,0.55)';
  ctx.fillRect(0, 0, 104, 46);
  text(ctx, caption, 112, 15, 3, '#f2ead6');
  if (note) text(ctx, note, 112, 60, 2, '#ffd9a0');
  const bar = `BAR ${C.BAR_H.toFixed(2)} M`;
  text(ctx, bar, W - 18 - bar.length * 8, 15, 3, '#f8eccd');
  // ---- the athlete's own numbers
  const rig = buildRig(k.f);
  const info = `PELVIS ${rig.j.pelvis.y.toFixed(2)} M  X ${rig.j.pelvis.x.toFixed(2)}  T ${k.time.toFixed(2)} S`;
  text(ctx, info, 112, H - 24, 2, 'rgba(233,225,205,0.75)');
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.png`, canvas.toBuffer('image/png'));
  const clear = rig.j.pelvis.y - C.BAR_H;
  console.log(`${name.padEnd(14)} ${k.stage.padEnd(5)} t ${k.time.toFixed(3)}  pelvis y ${rig.j.pelvis.y.toFixed(2)}  (bar ${C.BAR_H.toFixed(2)}, ${clear >= 0 ? '+' : ''}${clear.toFixed(2)})`);
}

// ------------------------------------------------------------------- main --

const perfect = attempt(DEFAULT_BAR);
const poleStart = firstOf(perfect, 'pole');
const airStart = firstOf(perfect, 'air');
const landStart = firstOf(perfect, 'land');
const runEnd = poleStart >= 0 ? poleStart : 1;
const poleEnd = airStart >= 0 ? airStart : perfect.length - 1;
const lastPole = Math.max(poleStart, poleEnd - 6);
const driveAt = atStageTime(perfect, 'pole', (perfect[lastPole]?.st ?? 1) - 0.09);
const airFrames = perfect.filter((k) => k.stage === 'air');
// PASS W.5: the crossing frame, and the pelvis' interpolated height at the
// plane - the same numbers crosscheck.ts's table prints.
const crossIdx = crossing(perfect, DEFAULT_BAR);
const crossY = crossingY(perfect, crossIdx);
console.log(
  `crossing @ ${DEFAULT_BAR.toFixed(2)}: drawn pelvis y ${crossY.toFixed(2)} at the plane ` +
    `(bar ${DEFAULT_BAR.toFixed(2)}, ${crossY - DEFAULT_BAR >= 0 ? '+' : ''}${(crossY - DEFAULT_BAR).toFixed(2)}), frame ${crossIdx}`,
);

const picks: [string, number, string][] = [
  ['01-approach', Math.floor(runEnd * 0.62), 'APPROACH'],
  ['02-takeoff', poleStart, 'TAKEOFF'],
  ['03-plant', atStageTime(perfect, 'pole', 0.1), 'PLANT'],
  ['04-rockback', atStageTime(perfect, 'pole', 0.38), 'ROCKBACK'],
  ['05-invert', atStageTime(perfect, 'pole', 0.8), 'INVERT'],
  ['06-drive-up', driveAt, 'DRIVE UP - TOP ARM EXTENDED'],
  ['07-release', airStart, 'RELEASE - BENT OVER THE TOP HAND'],
  ['08-crossing', crossIdx, 'CROSSING - LEGS, HIPS, TORSO, HEAD LAST'],
  ['09-fall', airStart + Math.floor(airFrames.length * 0.72), 'FALL'],
  ['10-landing', landStart >= 0 ? landStart + Math.round(0.12 * HZ) : -1, 'LANDING'],
  // PASS W.9: the settle strip. The contact and the four beats after it, so the
  // landing can be read as one motion: the seat takes the foam, the legs come
  // down along the mat, the arms stay out.
  ...(landStart >= 0
    ? ([0.05, 0.15, 0.3, 0.6] as const).map((k) => [
        `11-settle-${String(Math.round(k * 100)).padStart(3, '0')}`,
        landStart + Math.round(k * HZ),
        `SETTLE +${k.toFixed(2)} S`,
      ] as [string, number, string])
    : []),
  // W.140: the done pose - the body at rest on the foam, the legs down.
  ['12-rest-done', landStart >= 0 ? landStart + Math.round(1.1 * HZ) : -1, 'REST - DONE'],
] as [string, number, string][];

// W.146: THE NO-SWING PATH'S FALL, through the same camera. The sim is driven
// with the swing and the turn never tapped (1e9), so the release and the fall
// are the ones a player who misses both taps gets. Four frames: the fall's
// start and three 60 Hz frames after it.
const noSwing = attempt(DEFAULT_BAR, 1e9, 1e9);
const nsAir = firstOf(noSwing, 'air');
if (nsAir >= 0) {
  for (let k = 0; k < 4; k++) {
    const j = Math.min(noSwing.length - 1, nsAir + k * (HZ / 60));
    perfect.push(noSwing[j]);
    picks.push([`14-noswing-${k}`, perfect.length - 1, k === 0 ? 'NO SWING - FALL START' : `NO SWING - +${k * 3} FRAMES`]);
  }
}

// W.150: the pre-contact stills - the fall's tuck, judged on both paths.
{
  const pc = atStageTime(perfect, 'air', 1.48);
  if (pc >= 0) picks.push(['15-precontact-ideal', pc, 'IDEAL - JUST BEFORE THE CONTACT']);
  const nsp = atStageTime(noSwing, 'air', 1.45);
  if (nsp >= 0) {
    perfect.push(noSwing[nsp]);
    picks.push(['15-precontact-noswing', perfect.length - 1, 'NO SWING - JUST BEFORE THE CONTACT']);
  }
}
for (const [name, i, cap] of picks) {
  const k = perfect[i];
  if (!k) {
    console.warn(`${name}: no frame (index ${i})`);
    continue;
  }
  shoot(name, k, `PASS W - ${cap}`, `${k.stage.toUpperCase()} STAGE  ${k.st.toFixed(2)} S IN`);
}

// PASS W.12: the descent strip — the fall read after the guard opens.
{
  const d0 = firstOf(perfect, 'air');
  for (const [name, k] of [['13-descent-a', 0.95], ['13-descent-b', 1.15], ['13-descent-c', 1.35], ['13-descent-d', 1.55]] as const) {
    const i = d0 >= 0 ? d0 + Math.round(k * HZ) : -1;
    const f = perfect[i];
    if (f) shoot(name, f, `PASS W - DESCENT +${k.toFixed(2)} S`, `AIR  ${f.st.toFixed(2)} S`);
  }
}
// PASS W.14: the toe strip. Frames 340-348 of the perfect run are the whip
// the joint-step fault sits in, one frame per still so the step can be read.
for (let i = 340; i <= 348; i++) {
  const f = perfect[i];
  if (f) shoot(`14-toe-${String(i).padStart(3, '0')}`, f, `PASS W - TOE FRAME ${i}`, `POLE  ${f.st.toFixed(3)} S`);
}
// PASS W.16: the invert strip - pole 0.70-0.95, six frames, so the knees can be read.
for (const k of [0.7, 0.75, 0.8, 0.85, 0.9, 0.95]) {
  const f = perfect[Math.round(k * HZ) + poleStart];
  if (f) shoot(`16-invert-${String(Math.round(k * 100)).padStart(3, '0')}`, f, `PASS W - INVERT ${k.toFixed(2)} S`, `POLE  ${f.st.toFixed(3)} S IN`);
}
// PASS W.10: the turn-over strip on the row that used to graze the bar
// (turn 1.00, swing 1.00, run 0.5, plant 0.5), so the arm's pass is visible.
{
  const g = attempt(4.9, undefined, undefined, 0.5, 0.5);
  const a0 = firstOf(g, 'air');
  for (const [name, k] of [['12-turnover-a', 0.30], ['12-turnover-b', 0.45], ['12-turnover-c', 0.60], ['12-turnover-d', 0.75]] as const) {
    const i = a0 >= 0 ? a0 + Math.round(k * HZ) : -1;
    const f = g[i];
    if (f) shoot(name, f, `PASS W - TURN-OVER +${k.toFixed(2)} S`, `RUN .5 PLANT .5  ${f.stage.toUpperCase()}  ${f.st.toFixed(2)} S IN`);
  }
}
// the same athlete over the two top bars
for (const bar of [5.9, 6.05]) {
  const s = attempt(bar);
  const i = crossing(s, bar);
  const k = s[i];
  console.log(`crossing @ ${bar.toFixed(2)}: drawn pelvis y ${crossingY(s, i).toFixed(2)} at the plane (frame ${i})`);
  shoot(`over-${bar === 5.9 ? '590' : '605'}`, k, `PERFECT VAULT OVER ${bar.toFixed(2)} M`, 'CROSSING - HIPS OVER THE BAR');
}

// one clearly missed attempt: the swing beat is late, so the body is still
// under the hand when the bar arrives
{
  const s = attempt(5.9, 0.85, 1.0);
  const i = crossing(s, 5.9);
  const k = s[i];
  shoot('miss', k, 'MISSED ATTEMPT - SWING LATE (0.85 S)', 'THE BODY ARRIVES BEHIND THE PLANE');
}

// ---- the crossing strip: five drawn frames around the bar's plane, one image,
// so the order the body crosses in (feet, hips, chest, head) can be read at a
// glance and put beside the reference frames.
{
  const s = attempt(5.9);
  let iPlane = -1;
  s.forEach((k, i) => {
    if (iPlane < 0 && k.stage === 'air' && k.px >= C.BAR_X) iPlane = i;
  });
  const cols = 2;
  const cellW = 640;
  const cellH = 380;
  const strip = createCanvas(cellW * cols, cellH * 3);
  const sctx = strip.getContext('2d');
  sctx.fillStyle = '#0a1018';
  sctx.fillRect(0, 0, cellW * cols, cellH * 3);
  let drawn = 0;
  const labels = ['RELEASE', 'HIPS UNDER THE POLE', 'BAR AT THE HIPS', 'HIPS PAST THE BAR', 'LAYING OUT'];
  for (let n = 0; n < 5; n++) {
    const dt = [-0.16, -0.06, 0.0, 0.1, 0.24][n];
    const i = clamp(iPlane + Math.round(dt * HZ), 0, s.length - 1);
    const k = s[i];
    if (!k) continue;
    // the renderer's own backing size is the stills' 1280x760 (one canvas, one
    // window), so the strip is the SAME drawing at half scale, not a second rig
    r.draw(k.f, { x: C.BAR_X - 0.1, y: 5.75, scale: 62, shake: 0 }, extras);
    const cx = (drawn % cols) * cellW;
    const cy = Math.floor(drawn / cols) * cellH;
    sctx.drawImage(canvas as unknown as Parameters<typeof sctx.drawImage>[0], 0, 0, W, H, cx, cy, cellW, cellH);
    sctx.fillStyle = 'rgba(8,14,24,0.78)';
    sctx.fillRect(cx, cy, cellW, 26);
    sctx.fillStyle = '#f2ead6';
    sctx.font = 'bold 15px monospace';
    sctx.fillText(labels[n], cx + 12, cy + 18);
    sctx.fillStyle = 'rgba(233,225,205,0.85)';
    sctx.font = '12px monospace';
    sctx.fillText(`t ${k.time.toFixed(2)} s   pelvis ${k.px.toFixed(2)}, ${k.py.toFixed(2)} m`, cx + 12, cy + cellH - 10);
    drawn++;
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/11-crossing-strip.png`, strip.toBuffer('image/png'));
  console.log(`11-crossing-strip  5 cells around the plane (air ${iPlane} at ${(s[iPlane]?.px ?? 0).toFixed(2)} m)`);
}

// ---- PASS W.91: the grip strip - the two hands on the drawn shaft through the
// carry, the plant and the release, one zoomed image, so the 0.44 m seat and the
// top hand being the one nearer the tip can be read, not only measured.
{
  const cells: [string, number][] = [
    ['CARRY t 3.0', perfect.findIndex((k) => k.stage === 'run' && k.time >= 3.0)],
    ['CARRY t 4.4', perfect.findIndex((k) => k.stage === 'run' && k.time >= 4.4)],
    ['PLANT 0.02', atStageTime(perfect, 'pole', 0.02)],
    ['PLANT 0.10', atStageTime(perfect, 'pole', 0.1)],
    ['BEND 0.35', atStageTime(perfect, 'pole', 0.35)],
    ['SWING 0.55', atStageTime(perfect, 'pole', 0.55)],
    ['SWING 0.75', atStageTime(perfect, 'pole', 0.75)],
    ['RELEASE 0.94', atStageTime(perfect, 'pole', 0.94)],
  ];
  const cols = 4;
  const cellW = 640;
  const cellH = 380;
  const strip = createCanvas(cellW * cols, cellH * 2);
  const sctx = strip.getContext('2d');
  sctx.fillStyle = '#0a1018';
  sctx.fillRect(0, 0, cellW * cols, cellH * 2);
  cells.forEach(([label, i], n) => {
    const k = perfect[i];
    if (!k) return;
    // centre the grip on the two DRAWN hands (their midpoint), tight enough that
    // the 0.44 m seat fills a third of the cell
    const gj = buildRig(k.f).j;
    r.draw(k.f, { x: (gj.handN.x + gj.handF.x) / 2, y: (gj.handN.y + gj.handF.y) / 2 + 0.03, scale: 620, shake: 0 }, extras);
    const cx = (n % cols) * cellW;
    const cy = Math.floor(n / cols) * cellH;
    sctx.drawImage(canvas as unknown as Parameters<typeof sctx.drawImage>[0], 0, 0, W, H, cx, cy, cellW, cellH);
    sctx.fillStyle = 'rgba(8,14,24,0.78)';
    sctx.fillRect(cx, cy, cellW, 26);
    sctx.fillStyle = '#f2ead6';
    sctx.font = 'bold 15px monospace';
    sctx.fillText(label, cx + 12, cy + 18);
    const j = buildRig(k.f).j;
    const along = Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y);
    sctx.fillStyle = 'rgba(233,225,205,0.85)';
    sctx.font = '12px monospace';
    sctx.fillText(`t ${k.time.toFixed(2)} s   hands ${along.toFixed(3)} m`, cx + 12, cy + cellH - 10);
  });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/12-grip-strip.png`, strip.toBuffer('image/png'));
  console.log('12-grip-strip  8 cells: carry, plant, bend, swing, release (zoomed on the grip)');
}

// ---- PASS W.92: the arm strip - the run, the swing, the invert and the
// release, zoomed on the shoulders and elbows, so the reach can be seen and not
// only measured.
{
  const cells: [string, number][] = [
    ['RUN t 3.0', perfect.findIndex((k) => k.stage === 'run' && k.time >= 3.0)],
    ['RUN t 4.6 (PLANT)', perfect.findIndex((k) => k.stage === 'run' && k.time >= 4.6)],
    ['SWING 0.30', atStageTime(perfect, 'pole', 0.3)],
    ['SWING 0.55', atStageTime(perfect, 'pole', 0.55)],
    ['INVERT 0.75', atStageTime(perfect, 'pole', 0.75)],
    ['INVERT 0.90', atStageTime(perfect, 'pole', 0.9)],
    ['RELEASE 0.96', atStageTime(perfect, 'pole', 0.96)],
    ['FLIGHT 0.04', airStart >= 0 ? airStart + 10 : -1],
  ];
  const cols = 4;
  const cellW = 640;
  const cellH = 380;
  const strip = createCanvas(cellW * cols, cellH * 2);
  const sctx = strip.getContext('2d');
  sctx.fillStyle = '#0a1018';
  sctx.fillRect(0, 0, cellW * cols, cellH * 2);
  cells.forEach(([label, i], n) => {
    const k = perfect[i];
    if (!k) return;
    const gj = buildRig(k.f).j;
    const sx = (gj.shoulderN.x + gj.shoulderF.x) / 2;
    const sy = (gj.shoulderN.y + gj.shoulderF.y) / 2;
    r.draw(k.f, { x: sx + 0.08, y: sy - 0.08, scale: 500, shake: 0 }, extras);
    const cx = (n % cols) * cellW;
    const cy = Math.floor(n / cols) * cellH;
    sctx.drawImage(canvas as unknown as Parameters<typeof sctx.drawImage>[0], 0, 0, W, H, cx, cy, cellW, cellH);
    sctx.fillStyle = 'rgba(8,14,24,0.78)';
    sctx.fillRect(cx, cy, cellW, 26);
    sctx.fillStyle = '#f2ead6';
    sctx.font = 'bold 15px monospace';
    sctx.fillText(label, cx + 12, cy + 18);
    const armN = Math.hypot(gj.handN.x - gj.shoulderN.x, gj.handN.y - gj.shoulderN.y);
    const armF = Math.hypot(gj.handF.x - gj.shoulderF.x, gj.handF.y - gj.shoulderF.y);
    sctx.fillStyle = 'rgba(233,225,205,0.85)';
    sctx.font = '12px monospace';
    sctx.fillText(`t ${k.time.toFixed(2)} s   arms ${armN.toFixed(2)} / ${armF.toFixed(2)} m of 0.62`, cx + 12, cy + cellH - 10);
  });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/13-arm-strip.png`, strip.toBuffer('image/png'));
  console.log('13-arm-strip  8 cells: run, swing, invert, release, flight (zoomed on the shoulders)');
}

// ---- PASS W.93: THE PLANT SEAM - every drawn frame 4.72-4.84 s, zoomed on the
// arms. The strip draws the carry's last frames and the plant's first frames in
// order THROUGH THE RENDERER'S OWN CHAIN (prevElbow*), with the frames from
// 4.60 s as warm-up, so the cells show the drawn elbow's walk round the arm and
// no cell can show the old one-frame flip. Each cell prints its elbow step.
{
  const cols = 6;
  const cellW = 380;
  const cellH = 300;
  const lo = 4.72;
  const hi = 4.84;
  const from = perfect.findIndex((k) => k.stage === 'run' && k.time >= 4.6);
  const cells = perfect.filter((k) => k.time >= lo - 1e-9 && k.time <= hi + 1e-9);
  const rowsN = Math.max(1, Math.ceil(cells.length / cols));
  const strip = createCanvas(cellW * cols, cellH * rowsN);
  const sctx = strip.getContext('2d');
  sctx.fillStyle = '#0a1018';
  sctx.fillRect(0, 0, cellW * cols, cellH * rowsN);
  const dirOf2 = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
  };
  let prev: { n: { x: number; y: number }; f: { x: number; y: number }; dn?: { x: number; y: number }; df?: { x: number; y: number } } | undefined;
  let prevStage: string | undefined;
  let lastE: { n: { x: number; y: number }; f: { x: number; y: number } } | undefined;
  let stepAtSeam = 0;
  let cell = 0;
  for (let i = from; i >= 0 && i < perfect.length && perfect[i]; i++) {
    const k = perfect[i];
    if (k.time > hi + 1e-9) break;
    if (k.stage === 'run' && prevStage !== 'run') prev = undefined;
    const first = k.stage !== 'run' && prevStage === 'run';
    prevStage = k.stage;
    const rj = buildRig(k.f, prev).j;
    const step = lastE
      ? Math.max(Math.hypot(rj.elbowN.x - lastE.n.x, rj.elbowN.y - lastE.n.y), Math.hypot(rj.elbowF.x - lastE.f.x, rj.elbowF.y - lastE.f.y))
      : 0;
    if (first) stepAtSeam = step;
    lastE = { n: rj.elbowN, f: rj.elbowF };
    prev = { n: rj.elbowN, f: rj.elbowF, dn: dirOf2(rj.elbowN, rj.shoulderN), df: dirOf2(rj.elbowF, rj.shoulderF) };
    const cxw = (rj.shoulderN.x + rj.shoulderF.x + rj.handN.x + rj.handF.x) / 4;
    const cyw = (rj.shoulderN.y + rj.shoulderF.y + rj.handN.y + rj.handF.y) / 4;
    r.draw(k.f, { x: cxw, y: cyw, scale: 640, shake: 0 }, extras);
    if (k.time < lo - 1e-9) continue;
    const cx = (cell % cols) * cellW;
    const cy = Math.floor(cell / cols) * cellH;
    sctx.drawImage(canvas as unknown as Parameters<typeof sctx.drawImage>[0], 0, 0, W, H, cx, cy, cellW, cellH);
    sctx.fillStyle = 'rgba(8,14,24,0.82)';
    sctx.fillRect(cx, cy, cellW, 40);
    sctx.fillStyle = step > 0.03 ? '#ff9a8a' : '#f2ead6';
    sctx.font = 'bold 13px monospace';
    sctx.fillText(`${k.time.toFixed(4)} s  ${k.stage} ${k.st.toFixed(3)}`, cx + 8, cy + 15);
    sctx.fillStyle = step > 0.03 ? '#ff9a8a' : 'rgba(233,225,205,0.9)';
    sctx.font = '12px monospace';
    sctx.fillText(`elbow step ${step.toFixed(3)} m  (limit 0.03)`, cx + 8, cy + 32);
    cell++;
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/14-plant-seam.png`, strip.toBuffer('image/png'));
  console.log(`14-plant-seam  ${cells.length} cells 4.72-4.84 s, every drawn frame, zoomed on the arms; the seam's own step ${stepAtSeam.toFixed(3)} m`);
}

// ---- PASS W.95: THE RUN'S FREE ARM - one stride's drawn frames (4.20-4.66 s)
// through the renderer's chain, zoomed on the far shoulder/elbow/hand. Each
// cell prints the drawn elbow's flex and its step: the free arm must swing at a
// runner's 70-100 deg and never fold or straighten past it (runarmcheck).
{
  const cols = 4;
  const cellW = 380;
  const cellH = 320;
  const lo = 4.2;
  const hi = 4.66;
  const strip = createCanvas(cellW * cols, cellH * 2);
  const sctx = strip.getContext('2d');
  sctx.fillStyle = '#0a1018';
  sctx.fillRect(0, 0, strip.width, strip.height);
  const flexOf = (S: { x: number; y: number }, E: { x: number; y: number }, H: { x: number; y: number }): number => {
    const u = { x: E.x - S.x, y: E.y - S.y };
    const v = { x: H.x - E.x, y: H.y - E.y };
    const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)));
    return (Math.acos(c) * 180) / Math.PI;
  };
  const dirOf = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
  };
  let prev: { n: { x: number; y: number }; f: { x: number; y: number }; dn?: { x: number; y: number }; df?: { x: number; y: number } } | undefined;
  let lastF: { x: number; y: number } | undefined;
  let worst = 0;
  let cell = 0;
  let frame = 0;
  const from = perfect.findIndex((k) => k.stage === 'run');
  for (let i = from; i >= 0 && i < perfect.length && perfect[i]; i++) {
    const k = perfect[i];
    if (k.stage !== 'run' || k.time > hi + 1e-9) break;
    const rj = buildRig(k.f, prev).j;
    const step = lastF ? Math.hypot(rj.elbowF.x - lastF.x, rj.elbowF.y - lastF.y) : 0;
    lastF = { x: rj.elbowF.x, y: rj.elbowF.y };
    if (k.time >= lo - 1e-9) worst = Math.max(worst, step);
    prev = { n: rj.elbowN, f: rj.elbowF, dn: dirOf(rj.elbowN, rj.shoulderN), df: dirOf(rj.elbowF, rj.shoulderF) };
    if (k.time < lo - 1e-9) continue;
    if (frame++ % 14 !== 0) continue;
    const cxw = (rj.shoulderF.x + rj.handF.x) / 2;
    const cyw = (rj.shoulderF.y + rj.handF.y) / 2;
    r.draw(k.f, { x: cxw, y: cyw, scale: 700, shake: 0 }, extras);
    const cx = (cell % cols) * cellW;
    const cy = Math.floor(cell / cols) * cellH;
    sctx.drawImage(canvas as unknown as Parameters<typeof sctx.drawImage>[0], 0, 0, W, H, cx, cy, cellW, cellH);
    sctx.fillStyle = 'rgba(8,14,24,0.82)';
    sctx.fillRect(cx, cy, cellW, 44);
    sctx.fillStyle = '#f2ead6';
    sctx.font = 'bold 14px monospace';
    sctx.fillText(`t ${k.time.toFixed(3)} s  run ${k.st.toFixed(3)}`, cx + 8, cy + 17);
    const fl = flexOf(rj.shoulderF, rj.elbowF, rj.handF);
    sctx.fillStyle = fl >= 70 && fl <= 100 ? '#b9e8b0' : '#ff9a8a';
    sctx.font = 'bold 13px monospace';
    sctx.fillText(`free elbow flex ${fl.toFixed(0)} deg (want 70-100)`, cx + 8, cy + 36);
    cell++;
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/16-run-arm.png`, strip.toBuffer('image/png'));
  console.log(`16-run-arm  ${cell} cells 4.20-4.66 s, one stride, zoomed on the free (far) arm; worst elbow step ${worst.toFixed(3)} m`);
}
// ---- PASS W.95: THE PLANT'S FIRST 0.3 s - eleven drawn frames 0.00-0.30 s at
// 0.029 s, zoomed on the arms. Each cell prints the bottom (near) elbow's flex
// and its step through the catch: the elbow must keep working (armswingcheck's
// move fact), with the hand pinned on the grip.
{
  const cols = 4;
  const cellW = 380;
  const cellH = 320;
  const strip = createCanvas(cellW * cols, cellH * 3);
  const sctx = strip.getContext('2d');
  sctx.fillStyle = '#0a1018';
  sctx.fillRect(0, 0, strip.width, strip.height);
  const flexOf = (S: { x: number; y: number }, E: { x: number; y: number }, H: { x: number; y: number }): number => {
    const u = { x: E.x - S.x, y: E.y - S.y };
    const v = { x: H.x - E.x, y: H.y - E.y };
    const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)));
    return (Math.acos(c) * 180) / Math.PI;
  };
  let lastE: { x: number; y: number } | undefined;
  let worst = 0;
  let cell = 0;
  let frame = 0;
  const frames = perfect.filter((k) => k.stage === 'pole' && k.st <= 0.3 + 1e-9);
  for (const k of frames) {
    const rj = buildRig(k.f).j;
    const step = lastE ? Math.hypot(rj.elbowN.x - lastE.x, rj.elbowN.y - lastE.y) : 0;
    lastE = { x: rj.elbowN.x, y: rj.elbowN.y };
    worst = Math.max(worst, step);
    if (frame++ % 7 !== 0) continue;
    const cxw = (rj.shoulderN.x + rj.shoulderF.x + rj.handN.x + rj.handF.x) / 4;
    const cyw = (rj.shoulderN.y + rj.shoulderF.y + rj.handN.y + rj.handF.y) / 4;
    r.draw(k.f, { x: cxw, y: cyw, scale: 640, shake: 0 }, extras);
    const cx = (cell % cols) * cellW;
    const cy = Math.floor(cell / cols) * cellH;
    sctx.drawImage(canvas as unknown as Parameters<typeof sctx.drawImage>[0], 0, 0, W, H, cx, cy, cellW, cellH);
    sctx.fillStyle = 'rgba(8,14,24,0.82)';
    sctx.fillRect(cx, cy, cellW, 44);
    sctx.fillStyle = '#f2ead6';
    sctx.font = 'bold 14px monospace';
    sctx.fillText(`pole ${k.st.toFixed(3)} s  plant's first beat`, cx + 8, cy + 17);
    const fl = flexOf(rj.shoulderN, rj.elbowN, rj.handN);
    sctx.fillStyle = '#b9e8b0';
    sctx.font = 'bold 13px monospace';
    sctx.fillText(`near elbow flex ${fl.toFixed(0)} deg  step ${step.toFixed(3)} m`, cx + 8, cy + 36);
    cell++;
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/17-plant-beat.png`, strip.toBuffer('image/png'));
  console.log(`17-plant-beat  ${cell} cells pole 0.00-0.30 s, zoomed on the arms; worst near-elbow step ${worst.toFixed(3)} m`);
}
console.log(`\n${picks.length + 6} stills in ${OUT}/`);

// PASS W.20: the crown close strip - pole 0.555-0.575, five frames, pre/post the
// eased arch, so the drawn crown's rise can be read frame by frame.
for (const k of [0.555, 0.560, 0.562, 0.565, 0.575]) {
  const f = perfect[Math.round(k * HZ) + poleStart];
  if (f) shoot(`20-crown-${f.st.toFixed(3)}`, f, `PASS W - CROWN ${f.st.toFixed(3)} S`, `POLE  ${f.st.toFixed(3)} S IN`);
}
// PASS W.22: the turn/apex strip - pole 0.55-0.95, the invert and the tuck the
// peak shot is for, plus the crossing frames.
for (const k of [0.55, 0.62, 0.7, 0.78, 0.86, 0.94]) {
  const f = perfect[Math.round(k * HZ) + poleStart];
  if (f) shoot(`23-apex-${String(Math.round(k * 100)).padStart(3, '0')}`, f, `PASS W.23 - CREST ${k.toFixed(2)} S`, `POLE  ${f.st.toFixed(3)} S IN`);
}
for (const k of [0.1, 0.25, 0.4]) {
  const f = perfect[Math.round(k * HZ) + firstOf(perfect, 'air')];
  if (f) shoot(`23-cross-${String(Math.round(k * 100)).padStart(3, '0')}`, f, `PASS W.23 - CROSSING ${k.toFixed(2)} S`, `AIR  ${f.st.toFixed(3)} S IN`);
}
// PASS W.21: the run strip - t 4.10-4.16 at all three plant qualities, the frames
// where the carried shaft crossed the near thigh (runcheck's t 4.13 fact).
for (const [qTag, q] of [['100', 1], ['075', 0.75], ['045', 0.45]] as const) {
  const run = q === 1 ? perfect : attempt(DEFAULT_BAR, undefined, undefined, 1, q);
  for (const t of [4.1, 4.12, 4.14, 4.16]) {
    let best = run[0];
    for (const f of run) if (Math.abs(f.time - t) < Math.abs(best.time - t)) best = f;
    shoot(`21-run-q${qTag}-${t.toFixed(2)}`, best, `PASS W.21 - RUN q${qTag} ${t.toFixed(2)} S`, 'CARRIED POLE AT THE NEAR THIGH');
  }
}
// PASS W.20: the fly strip - air 0.30-0.60, seven frames, so the free hands can be read.
for (const k of [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6]) {
  const f = perfect[Math.round(k * HZ) + firstOf(perfect, 'air')];
  if (f) shoot(`20-fly-${String(Math.round(k * 100)).padStart(3, '0')}`, f, `PASS W - FLY ${k.toFixed(2)} S`, `AIR  ${f.st.toFixed(3)} S IN`);
}


// ---- PASS W.23: the crest, on the game camera, at the two delivery sizes ----
function crestFrames(view: Viewport): { f: Frame; st: number; cam: Cam }[] {
  C.BAR_H = DEFAULT_BAR;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  const cam = new GameCamera();
  cam.cut(sim, sim.frame(), view);
  let swingDone = false;
  let turnDone = false;
  const want = [0.53, 0.66, 0.83];
  const out: { f: Frame; st: number; cam: Cam }[] = [];
  for (let i = 0; i < 60 * 14; i++) {
    for (let s = 0; s < 4; s++) {
      if (sim.stage === 'pole') {
        if (!swingDone && sim.stageTime >= C.SWING_IDEAL) {
          swingDone = true;
          sim.swing();
        }
        if (!turnDone && sim.stageTime >= C.TURN_IDEAL) {
          turnDone = true;
          sim.turn();
        }
      }
      sim.step(1 / 240);
    }
    const f = sim.frame();
    cam.update(1 / 60, sim, f, view);
    if (sim.stage === 'air' && want.some((t) => Math.abs(sim.stageTime - t) < 0.0085)) {
      out.push({ f: cloneFrame(f), st: sim.stageTime, cam: { x: cam.x, y: cam.y, scale: cam.scale, shake: 0 } });
    }
  }
  return out;
}
const hostWindow = (globalThis as unknown as { window: { innerWidth: number; innerHeight: number } }).window;
for (const [w, h, tag] of [[1024, 768, '1024x768'], [1920, 1080, '1080p']] as [number, number, string][]) {
  // Renderer's constructor calls resize(), which sizes the canvas from
  // window.innerWidth/innerHeight: give it the delivery size before the
  // renderer exists, not after
  hostWindow.innerWidth = w;
  hostWindow.innerHeight = h;
  const c2 = createCanvas(w, h);
  const rr = new Renderer(c2 as unknown as HTMLCanvasElement);
  rr.dpr = 1;
  for (const k of crestFrames({ W: w, H: h })) {
    rr.draw(k.f, k.cam, extras);
    const b = athleteBounds(k.f);
    const share = (Math.max(b.maxX - b.minX, b.maxY - b.minY) * k.cam.scale) / h;
    const name = `23-crest-${tag}-${String(Math.round(k.st * 100)).padStart(3, '0')}`;
    const png = c2.toBuffer('image/png');
    // the bytes, not the projection: a size change that misses the bitmap is
    // the one failure this render path can hide
    const iw = png.readUInt32BE(16);
    const ih = png.readUInt32BE(20);
    if (iw !== w || ih !== h) throw new Error(`${name}: PNG is ${iw}x${ih}, wanted ${w}x${h}`);
    mkdirSync(OUT, { recursive: true });
    writeFileSync(`${OUT}/${name}.png`, png);
    console.log(`${name.padEnd(24)} air ${k.st.toFixed(3)}  share ${(share * 100).toFixed(1)}%`);
  }
}
