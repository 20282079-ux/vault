// W.393: dump the far-arm landing joint table (drawn renderer chain, 60 Hz).
// Writes audit/w393_fararm_table.json: for each bar and each drawn land row,
// shoulderF / elbowF / handF / head from rend.prevJoints plus the foam top
// samples under the far hand's reach so the solver can put the hand on the pad.
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
import { C, VaultSim, foamTopAt } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { LIMB, L, resetDrawLimit } from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const out: any = { limb: { upperArm: LIMB.upperArm, foreArm: LIMB.foreArm, hand: LIMB.hand, headR: L.headR }, bars: {} };

for (const bar of BARS) {
  C.BAR_H = bar;
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset();
  sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, k = 0, frame = 0;
  const rows: any[] = [];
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
    const j = (rend as any).prevJoints;
    if (f.stage === 'land') {
      const dent = (f as any).matDent ?? 0;
      const cx = f.root.x;
      const pads: Record<string, number> = {};
      for (let i = 0; i <= 64; i++) {
        const x = 5.80 + 0.02 * i;
        pads[x.toFixed(2)] = foamTopAt(x, dent, cx);
      }
      rows.push({
        frame, t: f.phaseTime, st: f.stage,
        shF: j.shoulderF, elF: j.elbowF, hnF: j.handF, head: j.head,
        shN: j.shoulderN, elN: j.elbowN, hnN: j.handN,
        lpHandF: f.landPose?.joints?.handF, lpElbowF: f.landPose?.joints?.elbowF,
        pads, rootX: cx, dent,
      });
    }
    if (f.stage === 'land' && f.phaseTime > 1.18) break;
    frame++;
  }
  out.bars[bar.toFixed(2)] = rows;
  console.log('bar', bar, 'land rows', rows.length);
}
writeFileSync('audit/w393_fararm_table.json', JSON.stringify(out));
console.log('wrote audit/w393_fararm_table.json');
