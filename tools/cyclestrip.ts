// Full-cycle strip: the drawn run, the plant (pole swing), the air and the
// landing, every drawn frame (or every STEP-th), through the game's own
// renderer and the game's own rig chain (persistent elbows + the stage seam,
// as tools/w178glitch.ts drives it). Pages of ~20 cells.
//
//   npx tsx tools/cyclestrip.ts
// env: F0 F1 STEP (frames), COLS ROWS (cells per page, 5 x 4), CW CH,
//      RUN_SCALE (run camera, default 58), AIR_SCALE (pole/air/land camera,
//      default 38), OUTDIR (default audit/img)
//
// Frame number f is the vault's own drawn frame: f285 is the last run frame,
// f286 the first pole frame. Camera: the run frames follow the pelvis like
// tools/runstrip.ts; the pole/air/land frames hold a wider fixed view that
// keeps the box, the bar and the pit in frame.
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, Frame, VaultSim } from '../src/sim';
import { Cam, Renderer, SceneExtras } from '../src/render';
import { buildRig, resetDrawLimit } from '../src/rig';

type V = { x: number; y: number };

const F0 = Number(process.env.F0 ?? 0);
const F1 = Number(process.env.F1 ?? 9999);
const STEP = Number(process.env.STEP ?? 1);
const COLS = Number(process.env.COLS ?? 5);
const ROWS = Number(process.env.ROWS ?? 4);
const CW = Number(process.env.CW ?? 260);
const CH = Number(process.env.CH ?? 340);
const RUN_SCALE = Number(process.env.RUN_SCALE ?? 58);
const AIR_SCALE = Number(process.env.AIR_SCALE ?? 38);
const OUTDIR = process.env.OUTDIR ?? 'audit/img';
const W = CW * COLS;
const H = CH * ROWS;
const HZ = 240;
const DT = 1 / HZ;

(globalThis as unknown as { window: unknown }).window = {
  devicePixelRatio: 1,
  innerWidth: W,
  innerHeight: H,
  addEventListener() {},
  removeEventListener() {},
};
const cellCanvas = createCanvas(CW, CH);
const r = new Renderer(cellCanvas as unknown as HTMLCanvasElement);
r.W = CW;
r.H = CH;
r.dpr = 1;
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

type S = { f: number; fr: Frame; px: number; py: number; lean: number };
const snaps: S[] = [];
{
  const sim = new VaultSim();
  sim.reset();
  resetDrawLimit();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  type SeamRef = { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number };
  let prev: { n: V; f: V; dn?: V; df?: V; seam?: SeamRef; landKnee: { t: number; prevN: number | null; prevF: number | null; kneeN: number; kneeF: number } } | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: V; up: V; fwd: V; curl: number } | undefined;
  let prevJoints: Record<string, V> | undefined;
  let seamRef: SeamRef | undefined;
  const landKneeState = { t: -1, prevN: null as number | null, prevF: null as number | null, kneeN: 0, kneeF: 0 };
  let k = 0;
  const dl = (a: V, b: V) => { const dx = a.x - b.x, dy = a.y - b.y; const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
  while (sim.time < 18 && snaps.length < 4000) {
    if (sim.stage === 'pole') {
      if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
      if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
    }
    sim.step(DT);
    k++;
    if (sim.stage === 'done') break;
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
    prevStage = f.stage;
    const rig = buildRig(
      f,
      prev
        ? { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df, seam: seamRef, landKnee: landKneeState }
        : seamRef
          ? { n: f.root, f: f.root, dn: undefined, df: undefined, seam: seamRef, landKnee: landKneeState }
          : undefined,
      true,
    );
    prevJoints = rig.j as unknown as Record<string, V>;
    prev = { n: rig.j.elbowN, f: rig.j.elbowF, dn: dl(rig.j.elbowN, rig.j.shoulderN), df: dl(rig.j.elbowF, rig.j.shoulderF), landKnee: landKneeState };
    const fnum = Math.round(f.time * 60) - 1;
    snaps.push({ f: fnum, fr: f, px: rig.j.pelvis.x, py: rig.j.pelvis.y, lean: Math.atan2(rig.j.chest.x - rig.j.pelvis.x, rig.j.chest.y - rig.j.pelvis.y) * (180 / Math.PI) });
  }
}
const pick = snaps.filter((s) => s.f >= F0 && s.f <= F1 && ((s.f - F0) % STEP === 0 || STEP === 1));
const perPage = COLS * ROWS;
const pages = Math.ceil(pick.length / perPage);
mkdirSync(OUTDIR, { recursive: true });
const firstScale = (fr: Frame) => (fr.stage === 'run' ? RUN_SCALE : AIR_SCALE);
const camFor = (s: S): Cam => {
  if (s.fr.stage === 'run') return { x: s.px + 0.25, y: 1.05, scale: RUN_SCALE, shake: 0 };
  // pole / air / land: a wide fixed view that keeps the box, the bar and the pit
  return { x: s.px + 0.35, y: 2.35, scale: AIR_SCALE, shake: 0 };
};
for (let p = 0; p < pages; p++) {
  const cells = pick.slice(p * perPage, (p + 1) * perPage);
  const sheet = createCanvas(W, ROWS * CH);
  const sc = sheet.getContext('2d');
  sc.fillStyle = '#070d15';
  sc.fillRect(0, 0, W, ROWS * CH);
  cells.forEach((s, i) => {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    r.draw(s.fr, camFor(s), extras);
    sc.drawImage(cellCanvas as unknown as Parameters<typeof sc.drawImage>[0], 0, 0, CW, CH, col * CW, row * CH, CW, CH);
    sc.strokeStyle = 'rgba(255,255,255,0.12)';
    sc.lineWidth = 1;
    sc.strokeRect(col * CW + 0.5, row * CH + 0.5, CW - 1, CH - 1);
    sc.fillStyle = 'rgba(7,13,21,0.82)';
    sc.fillRect(col * CW, row * CH, CW, 18);
    sc.fillStyle = '#f2ead6';
    sc.font = 'bold 12px monospace';
    sc.fillText(`f${s.f} ${s.fr.stage} ${s.fr.time.toFixed(2)}`, col * CW + 5, row * CH + 13);
    void firstScale;
  });
  const name = `${OUTDIR}/cycle-strip-p${String(p + 1).padStart(2, '0')}.png`;
  writeFileSync(name, sheet.toBuffer('image/png'));
  console.log(`${name}: ${cells.length} cells f${cells[0].f}..f${cells[cells.length - 1].f} ${W}x${ROWS * CH}`);
}
const stages = new Map<string, [number, number]>();
for (const s of snaps) {
  const m = stages.get(s.fr.stage);
  if (!m) stages.set(s.fr.stage, [s.f, s.f]);
  else { m[0] = Math.min(m[0], s.f); m[1] = Math.max(m[1], s.f); }
}
console.log(`drawn frames: f${snaps[0]?.f}..f${snaps[snaps.length - 1]?.f}, ${snaps.length} frames; stages: ${[...stages].map(([k, v]) => `${k} f${v[0]}..f${v[1]}`).join(', ')}`);
console.log(`${pages} pages, ${pick.length} cells, step ${STEP}`);
