// W.472 strips: full figure + gate-named frames, all four bars, current vs W.464.
//   npx tsx tools/w472strips.ts render <outdir> <label>
//   npx tsx tools/w472strips.ts combine <olddir> <curdir> <outdir>
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';

const mode = process.argv[2];
const W = 360, H = 300;
const TARGETS: [string, number, string][] = [
  ['run', 1.00, 'full run'], ['pole', 0.25, 'pole catch'], ['pole', 0.52, 'catchshape hold'],
  ['air', 0.20, 'airarm hands'], ['air', 0.25, 'airarm gap'], ['air', 0.33, 'airarm bend'],
  ['air', 0.49, 'head-arm early'], ['air', 0.60, 'airarm seam'], ['air', 1.32, 'airshape'],
  ['air', 1.50, 'airarm late'], ['land', 0.017, 'landsteps'], ['land', 0.05, 'landsteps'],
  ['land', 0.10, 'landelbow/catchshape'], ['land', 0.15, 'landelbow/catchshape'],
  ['land', 0.22, 'landelbow/catchshape'], ['land', 0.30, 'landelbow/catchshape'],
  ['land', 0.45, 'landelbow/catchshape'], ['land', 1.00, 'full landed'],
];

if (mode === 'render') {
  const outdir = process.argv[3] ?? 'audit/w472/current';
  const label = process.argv[4] ?? 'cur';
  mkdirSync(outdir, { recursive: true });
  (globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
  const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
  const meta: any[] = [];
  for (const bar of [4.6, 4.9, 5.5, 6.0]) {
    C.BAR_H = bar; resetDrawLimit();
    const canvas = createCanvas(W, H);
    const rend = new Renderer(canvas as any);
    rend.W = W; rend.H = H; rend.dpr = 1;
    const sim = new VaultSim() as any;
    sim.reset(); sim.runQ = 1; sim.plantQ = 1;
    let k = 0, frame = 0, swung = false, turned = false;
    const got = new Set<number>();
    while (sim.time < 18) {
      if (sim.stage === 'pole') {
        if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
        if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
      }
      sim.step(1 / 240); k++;
      if (sim.stage === 'done' || sim.stage === 'land' && sim.landT > 1.25) break;
      if (k % 4 !== 0) continue;
      const f = sim.frame();
      const cam = { x: f.root.x, y: f.root.y + 0.15, scale: H / 2.6, shake: 0 };
      rend.draw(f, cam, extras);
      for (let i = 0; i < TARGETS.length; i++) {
        if (got.has(i)) continue;
        const [st, pt] = TARGETS[i];
        if (f.stage === st && Math.abs(f.phaseTime - pt) <= 0.012) {
          got.add(i);
          const name = `${label}_${Math.round(bar * 100)}_${i}.png`;
          writeFileSync(`${outdir}/${name}`, (canvas as any).toBuffer('image/png'));
          meta.push({ bar, idx: i, key: TARGETS[i][2], want: pt, stage: f.stage, phase: +f.phaseTime.toFixed(3), frame, file: name });
        }
      }
      frame++;
    }
  }
  writeFileSync(`${outdir}/meta.json`, JSON.stringify(meta, null, 2));
  console.log(`rendered ${meta.length} frames to ${outdir}`);
} else if (mode === 'combine') {
  const olddir = process.argv[3] ?? 'audit/w472/old';
  const curdir = process.argv[4] ?? 'audit/w472/current';
  const outdir = process.argv[5] ?? 'audit/w472';
  mkdirSync(outdir, { recursive: true });
  const om = JSON.parse(readFileSync(`${olddir}/meta.json`, 'utf8'));
  const cm = JSON.parse(readFileSync(`${curdir}/meta.json`, 'utf8'));
  for (const bar of [4.6, 4.9, 5.5, 6.0]) {
    const rows = cm.filter((m: any) => m.bar === bar);
    const cols = 2, gap = 4, capH = 20, headH = 26;
    const pairW = W * 2 + 2;
    const sheetW = cols * pairW + gap * (cols + 1);
    const sheetH = headH + Math.ceil(rows.length / cols) * (H + capH + gap) + gap;
    const s = createCanvas(sheetW, sheetH);
    const g = s.getContext('2d');
    g.fillStyle = '#111'; g.fillRect(0, 0, sheetW, sheetH);
    g.fillStyle = '#fff'; g.font = 'bold 15px sans-serif';
    g.fillText(`W.472 bar ${bar.toFixed(2)}: W.464 (left) vs current (right), full figure`, gap + 2, 18);
    for (let i = 0; i < rows.length; i++) {
      const m = rows[i];
      const o = om.find((x: any) => x.bar === bar && x.idx === m.idx);
      const cx = gap + (i % cols) * (pairW + gap);
      const cy = headH + Math.floor(i / cols) * (H + capH + gap);
      g.fillStyle = '#ddd'; g.font = '11px sans-serif';
      g.fillText(`${m.key}  ${m.stage} ${m.phase.toFixed(3)}  [W.464 ${o ? o.stage + ' ' + o.phase.toFixed(3) : 'missing'}]`, cx + 2, cy + 14);
      if (o && existsSync(`${olddir}/${o.file}`)) g.drawImage(await loadImage(`${olddir}/${o.file}`), cx, cy + capH, W, H);
      g.drawImage(await loadImage(`${curdir}/${m.file}`), cx + W + 2, cy + capH, W, H);
      g.strokeStyle = '#444'; g.strokeRect(cx + W, cy + capH, 2, H);
    }
    writeFileSync(`${outdir}/strip_${Math.round(bar * 100)}.png`, s.toBuffer('image/png'));
    console.log(`wrote ${outdir}/strip_${Math.round(bar * 100)}.png`);
  }
}
