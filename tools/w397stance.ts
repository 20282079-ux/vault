// W.397: drawn stance leg steps per 60 Hz tick across the four bars.
//   npx tsx tools/w397stance.ts
// Prints the max WORLD step of the planted leg's toe/ankle/knee, the max
// hip-relative step of the knee, and the longest stance run in ticks.
import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar;
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any); rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let k = 0, fr = 0;
  type P = { toe: any; ank: any; knee: any; hm: any };
  const prev: { N?: P; F?: P } = {};
  const mx: Record<string, number> = { toeW: 0, ankW: 0, kneeW: 0, kneeRel: 0 };
  const ticks: Record<'N' | 'F', number[]> = { N: [], F: [] };
  while (sim.stage === 'run') {
    sim.step(1 / 240); k++;
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    const pg = { x: f.root.x, y: f.root.y + 0.25 };
    rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
    const j = (rend as any).prevJoints;
    const hm = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
    for (const sd of ['N', 'F'] as const) {
      const tgt = sd === 'N' ? f.footNear : f.footFar;
      const cur: P = { toe: j['toe' + sd], ank: j['ankle' + sd], knee: j['knee' + sd], hm };
      const p = prev[sd];
      if (p && tgt?.planted) {
        const w = (a: any, b: any) => Math.hypot(b.x - a.x, b.y - a.y);
        mx.toeW = Math.max(mx.toeW, w(p.toe, cur.toe));
        mx.ankW = Math.max(mx.ankW, w(p.ank, cur.ank));
        mx.kneeW = Math.max(mx.kneeW, w(p.knee, cur.knee));
        mx.kneeRel = Math.max(mx.kneeRel, Math.hypot((cur.knee.x - hm.x) - (p.knee.x - p.hm.x), (cur.knee.y - hm.y) - (p.knee.y - p.hm.y)));
        ticks[sd].push(fr);
      }
      prev[sd] = cur;
    }
    fr++;
  }
  const longest = (sd: 'N' | 'F') => {
    const r = ticks[sd];
    let best = 0, cur = 0;
    for (let i = 0; i < r.length; i++) { cur = i && r[i] === r[i - 1] + 1 ? cur + 1 : 1; best = Math.max(best, cur); }
    return best;
  };
  console.log(`bar ${bar.toFixed(2)}: stance max world step toe ${mx.toeW.toFixed(3)} ankle ${mx.ankW.toFixed(3)} knee ${mx.kneeW.toFixed(3)}; knee hip-relative ${mx.kneeRel.toFixed(3)}; longest stance ${longest('N')}/${longest('F')} ticks`);
}
