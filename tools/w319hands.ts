// W.319: drawn hand geometry per bar at the review frames.
//   tsx tools/w319hands.ts [--all]
// Uses the renderer chain (rend.prevJoints) exactly like drawnheadarm.
import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim, type Vec } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const SHOW: Record<number, number[]> = {
  4.6: [267, 272, 275, 282, 284, 286, 320, 333, 339],
  4.9: [267, 272, 275, 282, 284, 286, 320, 333, 339],
  5.5: [267, 272, 275, 282, 284, 286, 320, 333, 339],
  6.0: [267, 272, 275, 282, 284, 286, 320, 333, 339],
};
const all = process.argv.includes('--all');
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

type Row = { f: number; stage: string; t: number; d: number; topAbove: number; top: string; hi: Vec; lo: Vec; head: Vec; perp: number; side: string; chin: number; neck: Vec; chest: Vec; shN: Vec; shF: Vec };

console.log('bar   frame stage  t      hands(m) topHand-above-head(m) which  head-to-shaft(m) side   N-chord F-chord');
for (const bar of BARS) {
  C.BAR_H = bar;
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, k = 0, relFrame = -1;
  const rows: Row[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    k++;
    if (sim.stage === 'done') break;
    if (relFrame < 0 && sim.stage === 'air') relFrame = Math.round((k - 1) / 4);
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    const pg = { x: f.root.x, y: f.root.y + 0.25 };
    rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
    const j = (rend as any).prevJoints;
    const hN: Vec = j.handN, hF: Vec = j.handF, head: Vec = j.head, slip: Vec = j.shoulderN, slf: Vec = j.shoulderF;
    const d = Math.hypot(hN.x - hF.x, hN.y - hF.y);
    const topIsN = hN.y >= hF.y;
    const top = topIsN ? hN : hF, lo = topIsN ? hF : hN;
    const ab = Math.hypot(lo.x - top.x, lo.y - top.y) || 1e-9;
    const perp = ((head.x - top.x) * (lo.y - top.y) - (head.y - top.y) * (lo.x - top.x)) / ab;
    const side = perp > 0 ? 'feet/back' : 'chest/front';
    // signed distance of the head from the shaft line, positive = the shaft is on the body side
    const t = f.phaseTime ?? 0;
    rows.push({ f: Math.round(k / 4), stage: f.stage, t, d, topAbove: top.y - head.y, top: topIsN ? 'N' : 'F', hi: top, lo, head, perp, side, chin: 0, neck: j.neck, chest: j.chest, shN: slip, shF: slf });
    if (f.stage === 'air' && rows.filter(r => r.stage === 'air').length > 6) break;
  }
  const pick = (r: Row) => all || SHOW[bar].includes(r.f) || (relFrame > 0 && Math.abs(r.f - relFrame) <= 1) || (r.stage === 'air' && rows.filter(q => q.stage === 'air')[0] === r);
  console.log(`--- bar ${bar} (release frame ~${relFrame})`);
  let last: Row | null = null;
  for (const r of rows) {
    if (!pick(r)) { last = r; continue; }
    const cn = Math.hypot(r.hi.x - r.shN.x, r.hi.y - r.shN.y);
    const cf = Math.hypot(r.hi.x - r.shF.x, r.hi.y - r.shF.y);
    console.log(`${bar.toFixed(2)}  ${String(r.f).padStart(4)} ${r.stage.padEnd(5)} ${r.t.toFixed(3)}  ${r.d.toFixed(3).padStart(6)}  ${r.topAbove.toFixed(3).padStart(6)}               ${r.top}     ${Math.abs(r.perp).toFixed(3).padStart(6)}        ${r.side.padEnd(11)} ${cn.toFixed(3)} ${cf.toFixed(3)}`);
    last = r;
  }
  void last;
}
