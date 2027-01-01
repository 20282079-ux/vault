// W.480: full-frame joint dump for the identity checks (W.464 / a25a309 / after the split).
// The render chain of tools/drawnheadarm.ts (60 Hz frames, 4 bars), writing one JSON line
// per drawn frame with every joint of the base pose and the drawn pose.
//   tsx tools/w480ident.ts <out.jsonl> [--off]
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
import { C, VaultSim, type Vec } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import * as RIG from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
(globalThis as any).document = { createElement: () => createCanvas(1, 1) };

const out = process.argv[2];
const off = process.argv.includes('--off');
const setW469 = (RIG as any).setW469 as ((on: boolean) => void) | undefined;
if (off && setW469) setW469(false);
if (!off && setW469) setW469(true);

const lines: string[] = [];
const resetDrawLimit = (RIG as any).resetDrawLimit as (() => void) | undefined;
for (const bar of BARS) {
  C.BAR_H = bar;
  resetDrawLimit?.();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W;
  rend.H = H;
  rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swung = false, turned = false, k = 0, frame = 0;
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
    const pg = { x: f.root.x, y: f.root.y + 0.25 };
    rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
    const jd = ((rend as any).drawnJoints ?? (rend as any).prevJoints) as Record<string, Vec>;
    const jb = (rend as any).prevJoints as Record<string, Vec>;
    lines.push(JSON.stringify({ bar, frame, stage: f.stage, t: f.phaseTime, base: jb, drawn: jd }));
    if (f.stage === 'land' && f.phaseTime > 0.51) break;
    frame++;
  }
}
writeFileSync(out, lines.join('\n') + '\n');
console.log(`wrote ${lines.length} frames to ${out}${off ? ' (solver off)' : ''}`);
