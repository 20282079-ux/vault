// THE FLIGHT'S PLACEMENT OVER THE BAR, one perfect attempt per rung at
// the game's own 1/60 s. Prints the crossing pose (hips, top hand, chest, head,
// toes, trunk attitude), the apex, and the lowest drawn skin point that
// actually reaches the bar's plane, with its clearance over the bar's top
// surface. Four rungs: 4.60, 4.90, 5.30, 5.90.
//
// This is the W.121 contract in one table, and it prints on every run: the
// drawn hips cross at bar + 0.41..0.44 on every rung, the lowest skin at the
// plane clears the bar's top by 0.12..0.14 m, and the trunk is level (up.y
// -0.18..-0.24) with the toes 0.19..0.23 m ABOVE the hips. A rung that drifts
// shows here before it reaches the game.
//
//   npx tsx tools/barplace.ts
import { C, VaultSim, bodySegmentsOf, barPlaneClearance } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 60;
const BARS = [4.6, 4.9, 5.3, 5.9];
const out: string[] = [];

for (const bar of BARS) {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  sim.swingQ = 1;
  sim.turnQ = 1;
  let swung = false;
  let turned = false;
  let cross: Record<string, number> | null = null;
  let hipPeak = -99;
  let releaseHand = NaN;
  let cmPeak = -99;
  let low = { m: 99, key: '', t: 0, y: 0 };
  let lowAtCross = { m: 99, key: '' };
  let airT = 0;
  let clockAtCross = '';
  let r = buildRig(sim.frame());
  let hit = false;
  for (let i = 0; i < 60 * 14 && sim.stage !== 'done'; i++) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { sim.swing(); swung = true; }
      else if (swung && !turned && sim.stageTime >= C.TURN_IDEAL) { sim.turn(); turned = true; }
    }
    sim.step(DT);
    const f = sim.frame();
    r = buildRig(f);
    if (f.stage === 'pole' && f.handTop) releaseHand = f.handTop.y;
    if (f.stage === 'air') {
      airT = f.phaseTime;
      cmPeak = Math.max(cmPeak, f.cm.y);
      hipPeak = Math.max(hipPeak, r.j.pelvis.y);
      const segs = bodySegmentsOf(r).map((sg) => ({ sg, m: barPlaneClearance(sg) })).filter((x) => x.m !== null) as { sg: { key: string }; m: number }[];
      for (const { sg, m } of segs) {
        if (m < low.m) low = { m, key: sg.key, t: f.phaseTime, y: C.BAR_H + C.BAR_R + m };
      }
      if (!cross && r.j.pelvis.x >= C.BAR_X) {
        const chestOff = { x: r.j.chest.x - r.j.pelvis.x, y: r.j.chest.y - r.j.pelvis.y };
        const fd = { x: f.fwd.x * f.front, y: f.fwd.y * f.front };
        const kneeFold = (hip: { x: number; y: number }, kn: { x: number; y: number }, an: { x: number; y: number }) => {
          const a = Math.atan2(an.y - kn.y, an.x - kn.x);
          const b = Math.atan2(hip.y - kn.y, hip.x - kn.x);
          let d = Math.abs(a - b) * 180 / Math.PI;
          if (d > 180) d = 360 - d;
          return 180 - d;
        };
        cross = {
          hips: r.j.pelvis.y - C.BAR_H,
          handN: r.j.handN.y - C.BAR_H,
          handF: r.j.handF.y - C.BAR_H,
          chest: r.j.chest.y - C.BAR_H,
          head: r.j.head.y - C.BAR_H,
          toe: Math.max(r.j.toeN.y, r.j.toeF.y) - C.BAR_H,
          shinY: Math.min(r.j.ankleN.y, r.j.ankleF.y) - C.BAR_H,
          upY: f.up.y,
          upX: f.up.x,
          chestY: chestOff.x * fd.x + chestOff.y * fd.y,
          t: f.phaseTime,
          span: Math.min(
            Math.hypot(r.j.handN.x - r.j.shoulderN.x, r.j.handN.y - r.j.shoulderN.y),
            Math.hypot(r.j.handF.x - r.j.shoulderF.x, r.j.handF.y - r.j.shoulderF.y),
          ),
          kneeFold: Math.max(kneeFold(r.j.hipN, r.j.kneeN, r.j.ankleN), kneeFold(r.j.hipF, r.j.kneeF, r.j.ankleF)),
        };
        const m = segs.reduce((b, s) => (s.m < b.m ? s : b), { sg: { key: '-' }, m: 99 });
        lowAtCross = { m: m.m, key: m.sg.key };
        clockAtCross = `[airTime ${(sim as unknown as { airTime: number }).airTime.toFixed(3)} turnT ${(sim as unknown as { airTurnT: number }).airTurnT.toFixed(3)} crossU ${(sim as unknown as { crossU: number }).crossU.toFixed(3)} vy ${sim.cmVel.y.toFixed(2)}]`;
      }
    }
    if (sim.barHit) hit = true;
  }
  const res = sim.result;
  const s = (n: number, d = 3) => (Number.isFinite(n) ? (n >= 0 ? '+' : '') + n.toFixed(d) : '-');
  const c = cross as Record<string, number> | null;
  out.push(
    `bar ${bar.toFixed(2)}: pole ${(C.GRIP + C.POLE_ABOVE).toFixed(2)} airT ${airT.toFixed(2)} hit ${hit} takeoffX ${C.TAKEOFF_HIP_X.toFixed(2)}` +
      `\n  crossing @${c ? c.t.toFixed(2) : '-'}: hips ${c ? s(c.hips) : '-'}  hand ${c ? s(Math.max(c.handN, c.handF)) : '-'}  chest ${c ? s(c.chest) : '-'}  head ${c ? s(c.head) : '-'}` +
      `  toe ${c ? s(c.toe) : '-'}  ankle ${c ? s(c.shinY) : '-'}  up (${c ? c.upX.toFixed(2) : '-'},${c ? c.upY.toFixed(2) : '-'})  chestN ${c ? s(c.chestY, 2) : '-'}` +
      `  fold ${c ? c.kneeFold.toFixed(0) : '-'}  arm ${c ? c.span.toFixed(2) : '-'}  skin ${s(lowAtCross.m)} (${lowAtCross.key}) ${clockAtCross}` +
      `\n  peak hips ${s(hipPeak - bar)}  CM ${s(cmPeak - bar)}  release hand ${s(releaseHand - bar)}  low skin ${s(low.y - bar)} (${low.key} air ${low.t.toFixed(2)})  margin ${s(low.m)}  result ${res ? res.reason + ' ' + res.margin.toFixed(3) : 'none'}`,
  );
}
console.log(out.join('\n'));
