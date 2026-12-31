// W.393: whole-vault frame strips at the game camera, one sheet per bar, plus
// a phase timing table. Drawn 60 Hz rows, the game's own Renderer and Camera.
//   npx tsx tools/w393strips.ts [outdir]   -> audit/w393_bar_<bar>.png + audit/w393_timing.json
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { Camera as GameCamera, type Viewport } from '../src/camera';
import { resetDrawLimit } from '../src/rig';

const outdir = process.argv[2] ?? 'audit/w393';
mkdirSync(outdir, { recursive: true });
const W = 1280, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const THUMB_W = 320, THUMB_H = 190;

type Row = { frame: number; t: number; st: string; pt: number; stageT: number; j: any; root: any };
const timing: Record<string, any> = {};

for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar;
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  const gcam = new GameCamera();
  const view: Viewport = { W, H };
  let swung = false, turned = false, k = 0, frame = 0;
  const rows: Row[] = [];
  const thumbs: { idx: number; canvas: any; cap: string }[] = [];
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
    if (frame === 0) gcam.cut(sim, f, view);
    gcam.update(1 / 60, sim, f, view);
    const cam = { x: gcam.x, y: gcam.y, scale: gcam.scale, shake: 0 };
    rend.draw(f, cam, extras);
    const j = (rend as any).prevJoints;
    rows.push({ frame, t: f.time, st: f.stage, pt: f.phaseTime, stageT: sim.stageTime, j, root: f.root });
    frame++;
  }
  // phase boundaries from the drawn rows
  const first = (st: string) => rows.find((r) => r.st === st)?.frame ?? -1;
  const last = (st: string) => [...rows].reverse().find((r) => r.st === st)?.frame ?? -1;
  const fRun = first('run'), fPole = first('pole'), fAir = first('air'), fLand = first('land'), fDone = last('land');
  const tRun = rows.find((r) => r.st === 'run')?.t ?? 0;
  const tPole = rows.find((r) => r.st === 'pole')?.t ?? 0;
  const tAir = rows.find((r) => r.st === 'air')?.t ?? 0;
  const tLand = rows.find((r) => r.st === 'land')?.t ?? 0;
  const tEnd = rows[rows.length - 1].t;
  const total = tEnd - tRun;
  // f = fraction of the whole drawn vault (run start -> last land row) at phase start
  timing[bar.toFixed(2)] = {
    frames: rows.length, tRun, tPole, tAir, tLand, tEnd,
    sec: { run: tPole - tRun, pole: tAir - tPole, air: tLand - tAir, land: tEnd - tLand, total },
    frac: { run: 0, pole: (tPole - tRun) / total, air: (tAir - tRun) / total, land: (tLand - tRun) / total, end: 1 },
    f: { run: fRun, pole: fPole, air: fAir, land: fLand, end: fDone },
  };
  // pick frames: evenly through each phase + key moments
  const pick = (a: number, b: number, n: number) => {
    const out: number[] = [];
    if (a < 0 || b < a) return out;
    for (let i = 0; i < n; i++) out.push(Math.round(a + ((b - a) * i) / Math.max(1, n - 1)));
    return [...new Set(out)];
  };
  const picks = [
    ...pick(fRun, fPole - 1, 3),
    ...pick(fPole, fAir - 1, 6),
    ...pick(fAir, fLand - 1, 5),
    ...pick(fLand, fDone, 4),
  ];
  // re-render picked frames
  resetDrawLimit();
  const sim2 = new VaultSim() as any;
  sim2.reset(); sim2.runQ = 1; sim2.plantQ = 1;
  const g2 = new GameCamera();
  swung = false; turned = false; k = 0; frame = 0;
  const want = new Set(picks);
  const c2 = createCanvas(W, H);
  const r2 = new Renderer(c2 as any);
  r2.W = W; r2.H = H; r2.dpr = 1;
  while (sim2.time < 18) {
    if (sim2.stage === 'pole') {
      if (!swung && sim2.stageTime >= C.SWING_IDEAL) { swung = true; sim2.swing(); }
      if (!turned && sim2.stageTime >= C.TURN_IDEAL) { turned = true; sim2.turn(); }
    }
    sim2.step(1 / 240);
    k++;
    if (sim2.stage === 'done') break;
    if (k % 4 !== 0) continue;
    const f = sim2.frame();
    if (frame === 0) g2.cut(sim2, f, view);
    g2.update(1 / 60, sim2, f, view);
    const cam = { x: g2.x, y: g2.y, scale: g2.scale, shake: 0 };
    r2.draw(f, cam, extras);
    if (want.has(frame)) {
      const th = createCanvas(THUMB_W, THUMB_H);
      th.getContext('2d').drawImage(c2 as any, 0, 0, W, H, 0, 0, THUMB_W, THUMB_H);
      thumbs.push({ idx: picks.indexOf(frame), canvas: th, cap: `f${frame} ${f.stage} ${f.phaseTime.toFixed(2)}` });
    }
    frame++;
  }
  thumbs.sort((a, b) => a.idx - b.idx);
  const cols = 4, gap = 4, headH = 22;
  const n = thumbs.length, rws = Math.ceil(n / cols);
  const sheet = createCanvas(cols * (THUMB_W + gap) + gap, rws * (THUMB_H + headH + gap) + gap + 26);
  const g = sheet.getContext('2d');
  g.fillStyle = '#111'; g.fillRect(0, 0, sheet.width, sheet.height);
  g.fillStyle = '#fff'; g.font = 'bold 16px sans-serif';
  g.fillText(`Vault W.391 bar ${bar.toFixed(2)} m — whole vault, 60 Hz drawn frames (phase time in s)`, gap + 2, 18);
  thumbs.forEach((th, i) => {
    const cx = gap + (i % cols) * (THUMB_W + gap);
    const cy = 26 + gap + Math.floor(i / cols) * (THUMB_H + headH + gap);
    g.fillStyle = '#ddd'; g.font = '12px sans-serif';
    g.fillText(th.cap, cx + 2, cy + 14);
    g.drawImage(th.canvas as any, cx, cy + headH - 4);
  });
  writeFileSync(`${outdir}/w393_bar_${bar.toFixed(2).replace('.', '')}.png`, sheet.toBuffer('image/png'));
  console.log(`bar ${bar.toFixed(2)}: ${rows.length} drawn frames; phases: run f${fRun} t${tRun.toFixed(2)}, pole f${fPole} t${tPole.toFixed(2)}, air f${fAir} t${tAir.toFixed(2)}, land f${fLand} t${tLand.toFixed(2)}, end f${fDone} t${tEnd.toFixed(2)}; strip ${thumbs.length} frames`);
}
writeFileSync(`${outdir}/w393_timing.json`, JSON.stringify(timing, null, 1) + '\n');
console.log('wrote', `${outdir}/w393_timing.json`);
