// W.480: cost and exactness of the T..T+12 look-ahead ring.
//   tsx tools/w480look.ts
// Runs the drawnheadarm render chain on the four bars. Per bar it reports the
// look-ahead time per drawn frame (total ms in ensureLook: future frame steps +
// future base poses + sandbox save/restore), the shadow-sim cost, the number of
// future base poses built, and whether each prebuilt ring pose (head and
// shoulders) matched the real base pose when its tick arrived.
import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit, lookStatsReset, lookStatsOut } from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

console.log('=== W.480 LOOK-AHEAD: T..T+12 ring (4 bars, 60 Hz frames) ===');
console.log('  bar  frames  ticks  ahead  mismatch  rebuilds  basePoses  look ms  ms/frame  shadow steps  shadow ms  shadow resyncs');
let totFrames = 0, totMs = 0, totShadow = 0, totSteps = 0, totResync = 0, totMismatch = 0, totAhead = 0;
for (const bar of BARS) {
  C.BAR_H = bar;
  resetDrawLimit();
  lookStatsReset();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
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
    if (f.stage === 'land' && f.phaseTime > 0.51) break;
    frame++;
  }
  const st = lookStatsOut();
  totFrames += frame; totMs += st.frameMs; totShadow += sim.laMs; totSteps += sim.laSteps; totResync += sim.laResyncs;
  totMismatch += st.mismatch; totAhead += st.ahead;
  console.log(
    `  ${bar.toFixed(2)}  ${String(frame).padStart(6)}  ${String(st.ticks).padStart(5)}  ${String(st.ahead).padStart(5)}  ` +
    `${String(st.mismatch).padStart(8)}  ${String(st.rebuilds).padStart(8)}  ${String(st.baseCalls).padStart(9)}  ` +
    `${st.frameMs.toFixed(0).padStart(7)}  ${(st.frameMs / Math.max(1, frame)).toFixed(2).padStart(8)}  ` +
    `${String(sim.laSteps).padStart(12)}  ${sim.laMs.toFixed(0).padStart(9)}  ${String(sim.laResyncs).padStart(14)}`,
  );
}
console.log(
  `  ALL  ${String(totFrames).padStart(6)}  ${totFrames} ticks  ahead ${totAhead}  mismatch ${totMismatch}  ` +
  `look ${totMs.toFixed(0)} ms, ${(totMs / totFrames).toFixed(2)} ms/frame; shadow ${totShadow.toFixed(0)} ms, ` +
  `${totSteps} steps, ${totResync} resyncs`,
);
