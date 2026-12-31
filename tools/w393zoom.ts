// W.393: zoomed contact sheet of chosen drawn frames, camera on the pelvis.
//   npx tsx tools/w393zoom.ts <bar> <from> <to> <step> <out.png> [scale]
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync, mkdirSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';

const bar = Number(process.argv[2] ?? 4.6);
const from = Number(process.argv[3] ?? 413);
const to = Number(process.argv[4] ?? 445);
const step = Number(process.argv[5] ?? 2);
const out = process.argv[6] ?? 'audit/w393/zoom.png';
const scale = Number(process.argv[7] ?? 260);
const W = 480, H = 380;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
mkdirSync(out.replace(/\/[^/]+$/, ''), { recursive: true });
C.BAR_H = bar;
resetDrawLimit();
const canvas = createCanvas(W, H);
const rend = new Renderer(canvas as any);
rend.W = W; rend.H = H; rend.dpr = 1;
const sim = new VaultSim() as any;
sim.reset(); sim.runQ = 1; sim.plantQ = 1;
let swung = false, turned = false, k = 0, frame = 0;
type Shot = { frame: number; cap: string; img: any };
const shots: Shot[] = [];
const want = new Set<number>();
for (let f = from; f <= to; f += step) want.add(f);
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
  const j = (rend as any).prevJoints;
  const pel = j?.pelvis ?? { x: f.root.x, y: f.root.y };
  const cam = { x: pel.x, y: pel.y + 0.15, scale, shake: 0 };
  rend.draw(f, cam, extras);
  if (want.has(frame)) {
    const cp = createCanvas(W, H);
    cp.getContext('2d').drawImage(canvas as any, 0, 0);
    shots.push({ frame, cap: `f${frame} ${f.stage} ${f.phaseTime.toFixed(2)}`, img: cp });
  }
  frame++;
}
const cols = Math.min(4, shots.length), rows = Math.ceil(shots.length / cols);
const gap = 4, headH = 18;
const sheet = createCanvas(cols * (W + gap) + gap, rows * (H + headH + gap) + gap);
const g = sheet.getContext('2d');
g.fillStyle = '#111'; g.fillRect(0, 0, sheet.width, sheet.height);
shots.forEach((s, i) => {
  const x = gap + (i % cols) * (W + gap), y = gap + Math.floor(i / cols) * (H + headH + gap);
  g.fillStyle = '#ddd'; g.font = '13px sans-serif'; g.fillText(s.cap, x + 2, y + 13);
  g.drawImage(s.img, x, y + headH);
});
writeFileSync(out, sheet.toBuffer('image/png'));
console.log('wrote', out, shots.length, 'frames');
