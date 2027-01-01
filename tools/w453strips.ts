// W.453: the seam before/after strips and the landing-to-rest strips, all four bars.
//   npx tsx tools/w453strips.ts [outdir]
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';

const outdir = process.argv[2] ?? 'audit/w453';
mkdirSync(outdir, { recursive: true });
const W = 320, H = 260;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
type Th = { cap: string; canvas: any };

function sheet(title: string, thumbs: Th[], cols: number, tw: number, th: number): any {
  const gap = 4, headH = 18;
  const n = thumbs.length, rws = Math.ceil(n / cols);
  const s = createCanvas(cols * (tw + gap) + gap, rws * (th + headH + gap) + gap + 30);
  const g = s.getContext('2d');
  g.fillStyle = '#111'; g.fillRect(0, 0, s.width, s.height);
  g.fillStyle = '#fff'; g.font = 'bold 15px sans-serif';
  g.fillText(title, gap + 2, 20);
  thumbs.forEach((t, i) => {
    const cx = gap + (i % cols) * (tw + gap);
    const cy = 30 + gap + Math.floor(i / cols) * (th + headH + gap);
    g.drawImage(t.canvas, 0, 0, tw, th, cx, cy + headH, tw, th);
    g.fillStyle = '#ddd'; g.font = '11px sans-serif';
    g.fillText(t.cap, cx + 2, cy + 12);
  });
  return s;
}

for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar; resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let k = 0, frame = 0, swung = false, turned = false;
  const airBuf: Th[] = [];
  const seam: Th[] = [];
  const land: Th[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    k++;
    if (sim.stage === 'done' || sim.stage === 'land' && sim.landT > 1.25) break;
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    const cam = { x: f.root.x, y: f.root.y + 0.10, scale: f.stage === 'air' ? H / 2.2 : H / 1.9, shake: 0 };
    rend.draw(f, cam, extras);
    const cap = `f${frame} ${f.stage} ${f.phaseTime.toFixed(2)}`;
    const wantSeam = (f.stage === 'air' && f.phaseTime > 0) || (f.stage === 'land' && sim.landT <= 0.22);
    const wantLand = f.stage === 'land' && sim.landT <= 1.2;
    if (wantSeam || wantLand) {
      const th = createCanvas(W, H);
      th.getContext('2d').drawImage(canvas as any, 0, 0);
      if (f.stage === 'air') { airBuf.push({ cap, canvas: th }); if (airBuf.length > 4) airBuf.shift(); }
      if (f.stage === 'land') {
        if (seam.length < 16) {
          if (seam.length === 0) seam.push(...airBuf.slice(-4));
          seam.push({ cap, canvas: th });
        }
        if (wantLand) land.push({ cap, canvas: th });
      }
    }
    frame++;
  }
  writeFileSync(`${outdir}/seam_${Math.round(bar * 100)}.png`, sheet(`seam bar ${bar.toFixed(2)}: last 4 air, first land frames`, seam, 4, W, H).toBuffer('image/png'));
  const tw = 220, thh = 179;
  const small: Th[] = land.map((t) => { const c = createCanvas(tw, thh); c.getContext('2d').drawImage(t.canvas, 0, 0, W, H, 0, 0, tw, thh); return { cap: t.cap, canvas: c }; });
  writeFileSync(`${outdir}/land_${Math.round(bar * 100)}.png`, sheet(`landing to rest bar ${bar.toFixed(2)}: every drawn frame to land 1.2 s`, small, 8, tw, thh).toBuffer('image/png'));
  console.log(`bar ${bar}: seam ${seam.length}, land ${land.length}`);
}
