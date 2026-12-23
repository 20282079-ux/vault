// Paint audit: the athlete has to render in every stage, and no colour helper
// may hand a gradient an unreadable colour. This exists because of exactly that
// bug: pair() returned `rgb(...)` while shade() only parsed hex, so
// addColorStop threw inside drawShorts and the head, hair and near arm were
// never drawn — the athlete was headless in the live game — and none of the
// geometry checks could see it, because none of them ever drew a frame.
//
// The check draws a whole vault into a headless 2D stub: every stage must be
// reached, draw without throwing, and every gradient stop must parse.
import { PAL, Renderer, mix, parseCol, shade } from '../src/render';
import { C, VaultSim } from '../src/sim';

// the renderer reads the device pixel ratio while sizing itself
(globalThis as unknown as { window: unknown }).window = { devicePixelRatio: 1 };

const fail = (msg: string): never => {
  throw new Error(msg);
};

// ---- colour helpers: every palette entry and every mixed/shaded pair ---------
const names = Object.keys(PAL) as (keyof typeof PAL)[];
let colours = 0;
for (const n of names) {
  try {
    const c = PAL[n];
    parseCol(c);
    colours++;
  } catch {
    fail(`palette ${n} is not a readable colour`);
  }
}
let bad = 0;
for (const a of names) {
  for (const b of names) {
    try {
      parseCol(shade(mix(PAL[a], PAL[b], 0.37), 0.1));
      colours++;
    } catch {
      bad++;
    }
  }
}
if (bad) fail(`${bad} palette pairs produce an unreadable colour`);

// ---- a drawing stub: counts the calls so a silent no-op cannot pass ---------
const counts = { stops: 0, fills: 0, strokes: 0, texts: 0 };
const gradient = () => ({
  addColorStop: (_t: number, c: string) => {
    parseCol(c);
    counts.stops++;
  },
});
const noop = () => {};
const stub: Record<string, unknown> = {
  save: noop,
  restore: noop,
  beginPath: noop,
  closePath: noop,
  moveTo: noop,
  lineTo: noop,
  quadraticCurveTo: noop,
  arc: noop,
  arcTo: noop,
  ellipse: noop,
  clip: noop,
  translate: noop,
  rotate: noop,
  scale: noop,
  setTransform: noop,
  clearRect: noop,
  fillRect: noop,
  measureText: () => ({ width: 8 }),
  createRadialGradient: gradient,
  createLinearGradient: gradient,
  fill: () => counts.fills++,
  stroke: () => counts.strokes++,
  fillText: () => counts.texts++,
};
const canvas = {
  getContext: () => stub,
  clientWidth: 1280,
  clientHeight: 720,
  width: 0,
  height: 0,
};

const renderer = new Renderer(canvas as unknown as HTMLCanvasElement);
const cam = { x: 2, y: 2, scale: 120, shake: 0 };
const extras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const seen = new Set<string>();
const drawn: number[] = [];
let swung = false;
let turned = false;
let prevFront: number | null = null;
let prevTwist: number | null = null;
let worstFront = 0;
let worstTwist = 0;
const dt = 1 / 240;
// W.280 7.1: per-frame timing. `tDraw` is the renderer.draw() call only (the JS
// draw path into the canvas), `tLoop` is sim.step + sim.frame + draw for the
// frames that draw. Node has no rasteriser here: the stub's calls are no-ops,
// so this measures the JS path, not GPU/raster cost.
let tDraw = 0;
let tLoop = 0;
let tSteps = 0;
const tAll0 = performance.now();
for (let i = 0; i < 14 * 240; i++) {
  const ts0 = performance.now();
  sim.step(dt);
  if (sim.stage === 'pole' && !swung && sim.stageTime > C.SWING_OPEN + 0.15) {
    sim.swing();
    swung = true;
  }
  if (sim.stage === 'pole' && !turned && sim.stageTime > C.TURN_OPEN) {
    sim.turn();
    turned = true;
  }
  // continuity: the drawn turn cues have to move every frame, not step at a
  // stage seam. One 1/240 step of the authored half-turn is ~0.05; a seam snap
  // (the old air->land 0.59->1.00) shows up here as a spike far above it.
  const f = sim.frame();
  tSteps += performance.now() - ts0;
  if (prevFront !== null) worstFront = Math.max(worstFront, Math.abs(f.front - prevFront));
  if (prevTwist !== null) worstTwist = Math.max(worstTwist, Math.abs(f.twist - prevTwist));
  prevFront = f.front;
  prevTwist = f.twist;
  if (i % 6 === 0) {
    seen.add(f.stage);
    drawn.push(f.front);
    const td0 = performance.now();
    renderer.draw(f, cam, extras);
    const td1 = performance.now();
    tDraw += td1 - td0;
    tLoop += td1 - ts0;
  }
  if (sim.stage === 'done' && sim.stageTime > 0.5) break;
}
if (worstFront > 0.12) fail(`the drawn chest front steps ${worstFront.toFixed(2)} in one frame — a turn cue snaps`);
if (worstTwist > 0.2) fail(`the torso shear steps ${worstTwist.toFixed(2)} in one frame`);

// one last frame whatever state the attempt ended in (the result screen keeps
// drawing the settled body, so the done frame must render too)
const last = sim.frame();
seen.add(last.stage);
renderer.draw(last, cam, extras);
if (!seen.has('done')) fail('the attempt never reached its settled done stage');

for (const stage of ['run', 'pole', 'air', 'land']) {
  if (!seen.has(stage)) fail(`no frame was drawn in the ${stage} stage`);
}
if (counts.stops < 20) fail(`only ${counts.stops} gradient stops drawn — the scene is mostly missing`);
if (counts.fills < 500) fail(`only ${counts.fills} fills drawn — the athlete is mostly missing`);
if (counts.texts < 3) fail(`only ${counts.texts} texts drawn — the bib or HUD is missing`);
console.log(
  `paintcheck OK — ${colours} colours, ${seen.size} stages drawn, ${drawn.length} frames, ` +
    `${counts.stops} gradient stops, ${counts.fills} fills, ${counts.strokes} strokes, ${counts.texts} texts, ` +
    `worst front step ${worstFront.toFixed(3)}, worst twist step ${worstTwist.toFixed(3)}, ` +
    `draw ${(tDraw / drawn.length).toFixed(3)} ms/frame, loop ${(tLoop / drawn.length).toFixed(3)} ms/frame, ` +
    `step+frame ${(tSteps / (14 * 240)).toFixed(3)} ms/240 Hz step, total ${(performance.now() - tAll0).toFixed(0)} ms for ${drawn.length} drawn frames`,
);
