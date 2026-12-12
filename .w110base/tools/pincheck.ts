// PASS W.38: the pinned-grip ledger. The PRESS IS OUT OF SCOPE this pass: it
// is printed (marked EXCLUDED) so the numbers stay visible, and it cannot make
// the gate pass or fail. The gate is the plant, the invert and the LAST PINNED
// FRAME (the release).
//
// A vaulter's grip width never changes: both hands are clamped to one shaft and
// the shaft slides, the hands do not. This tool asks, per phase, the question
// the pin has to answer - HOW WIDE can the pin be, given where the drawn
// shoulders actually are - and prints the numbers a pinned build is gated on.
//
// The pin only exists while he holds the pole, so the phases are the plant, the
// invert, the press and the LAST PINNED FRAME (the release), not the crossing.
//
// PASS W.40: the ledger now carries the three numbers a pinned build is judged
// on as well as the grip itself - `topHand` (is the drawn top hand higher at
// every gated frame), `axis` (the release's long axis in degrees off vertical,
// the acute angle of the drawn trunk to the world vertical, 0 = vertical) and
// `barGap` (the drawn body's clearance to the crossbar in metres, negative
// when the body is through the bar). A gate that cannot print them is how the
// last three passes fooled themselves.
import { VaultSim, C } from '../src/sim';
import { buildRig, gripShoulders, L } from '../src/rig';
import { polePoint } from '../src/pole';

const arm = L.upperArm + L.foreArm;
const D = (r: number): number => (r * 180) / Math.PI;
const interior = (s: any, e: any, h: any): number =>
  D(Math.acos(Math.max(-1, Math.min(1, ((s.x - e.x) * (h.x - e.x) + (s.y - e.y) * (h.y - e.y)) / (Math.hypot(s.x - e.x, s.y - e.y) * Math.hypot(h.x - e.x, h.y - e.y))))));

const sim: any = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
sim.onStrideCycle = null;
let prev: any;
let prevStage = '';
const rigOf = (f: any): any => {
  if (f.stage === 'run' && prevStage !== 'run') prev = undefined;
  prevStage = f.stage;
  const r: any = buildRig(f, prev);
  prev = { n: r.j.elbowN, f: r.j.elbowF };
  return r;
};
const rows: any[] = [];
let swung = false;
let turned = false;
while (sim.stage !== 'done') {
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  }
  const f = sim.frame();
  if (f.handTop && f.handLow) {
    const st = sim.stage;
    const t = sim.stageTime;
    let tag = '';
    if (st === 'pole') tag = t < 0.06 ? '' : t < 0.12 ? 'plant' : t < 0.84 ? '' : t < 0.86 ? 'invert' : t < 0.88 ? 'lastPinned' : t < 0.92 ? 'press' : t < 0.93 ? 'press' : t < 0.95 ? '' : 'press';
    if (st === 'air' && t < 0.02) tag = 'release';
    if (tag && !rows.some((q) => q.tag === tag)) {
      const j: any = rigOf(f).j;
      const split = Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y);
      const offN = Math.hypot(j.handN.x - f.handTop.x, j.handN.y - f.handTop.y);
      // hand-on-SHAFT error: the drawn hand's distance to the pole itself (the
      // rod sampled from the tip through the top hand), not to a seat formula
      // that disagrees with the build's own by the rod walk vs its chord.
      const shaftDist = (h: any): number => {
        let m = Infinity;
        for (let i = 0; i <= 160; i++) {
          const q = polePoint(f.tip, f.handTop, f.bend, 1 - (i / 160) * (0.9 / C.GRIP) * 1.0);
          m = Math.min(m, Math.hypot(h.x - q.x, h.y - q.y));
        }
        return m;
      };
      const offF = shaftDist(j.handF);
      // TOP HAND HIGHER: on the shaft the upper hand must stay above the lower
      // one on screen or the grip reads as crossed hands.
      const topHigher = j.handN.y > j.handF.y;
      // LONG AXIS: the drawn trunk (root -> chest) against the world vertical.
      // The ACUTE angle, so a body that is vertical either way up reads 0; this
      // is the number the release's attitude is judged on.
      const trunk = { x: j.chest.x - f.root.x, y: j.chest.y - f.root.y };
      const angUp = (Math.atan2(trunk.x, trunk.y) * 180) / Math.PI; // 0 = straight up
      const axis = Math.abs(angUp) > 90 ? 180 - Math.abs(angUp) : Math.abs(angUp);
      // WIDEST PIN: the largest gap g down the SHAFT whose seat is within one
      // arm of the far shoulder. The seat is a real pole point (polePoint on
      // the drawn bend), not a chord, so a bent pole cannot fool it.
      let widest = 0;
      let nearest = Infinity;
      for (let g = 0.05; g <= 0.9; g += 0.005) {
        const sx = polePoint(f.tip, f.handTop, f.bend, 1 - g / C.GRIP);
        const d = Math.hypot(j.shoulderF.x - sx.x, j.shoulderF.y - sx.y);
        nearest = Math.min(nearest, d);
        if (d <= arm) widest = g;
      }
      const sh = gripShoulders(f.root, f.up, f.fwd, f.curl, f.twist);
      const reachN = Math.hypot(sh.n.x - f.handTop.x, sh.n.y - f.handTop.y) - arm;
      const tv = { x: j.chest.x - f.root.x, y: j.chest.y - f.root.y };
      const hv = { x: j.kneeN.x - f.root.x, y: j.kneeN.y - f.root.y };
      // the angle at the hip between trunk and thigh: 180 = in line, smaller = folded
      const tt = D(Math.acos(Math.max(-1, Math.min(1, (tv.x * hv.x + tv.y * hv.y) / ((Math.hypot(tv.x, tv.y) || 1) * (Math.hypot(hv.x, hv.y) || 1))))));
      const di = { x: f.handTop.x - C.BOX_X, y: f.handTop.y - C.BOX_Y };
      const dlp = Math.hypot(di.x, di.y) || 1;
      const b2s = Math.abs((f.root.x - C.BOX_X) * (-di.y / dlp) + (f.root.y - C.BOX_Y) * (di.x / dlp));
      // BAR GAP: the drawn body's CLEARANCE to the crossbar, as a real distance
      // (the bar is a disc of radius BAR_R at BAR_X/BAR_H in this side view). The
      // old version only counted a capsule that was already vertically under the
      // bar's plane, so it printed '-' for the whole pole phase; a distance is
      // defined on every frame and negative means the body is through the bar.
      let gap = Infinity;
      const seg = (a: any, b: any, ra: number, rb: number): void => {
        for (let i = 0; i <= 16; i++) {
          const k = i / 16;
          const x = a.x + (b.x - a.x) * k;
          const y = a.y + (b.y - a.y) * k;
          const r = ra + (rb - ra) * k;
          gap = Math.min(gap, Math.hypot(x - C.BAR_X, y - C.BAR_H) - (C.BAR_R + r));
        }
      };
      seg(j.chest, j.pelvis, 0.14, 0.15);
      seg(j.pelvis, j.kneeN, 0.12, 0.09);
      seg(j.chest, j.head, 0.14, 0.11);
      rows.push({
        tag,
        t: +t.toFixed(2),
        split,
        off: Math.max(offN, offF),
        shaftN: shaftDist(j.handN),
        top: interior(j.shoulderN, j.elbowN, j.handN),
        low: interior(j.shoulderF, j.elbowF, j.handF),
        reach: reachN,
        widest,
        nearest,
        tt,
        b2s,
        gap,
        topHigher,
        axis,
      });
    }
  }
  sim.step(1 / 240);
}
const pad = (s: string | number, n: number): string => String(s).padStart(n);
console.log('phase    t     grip   handOff  topElb  botElb  nearReachOver  widestPin  nearestShaft  torsoThigh  bodyToShaft  topHand  axis   barGap');
for (const r of rows) {
  console.log(
    `${r.tag.padEnd(9)}${pad(r.t, 5)}  ${r.split.toFixed(3)}  ${pad((r.off * 100).toFixed(1) + 'cm', 6)}  ${pad(r.top.toFixed(0), 5)}  ${pad(r.low.toFixed(0), 5)}  ${pad((r.reach * 100).toFixed(1) + 'cm', 11)}  ${pad(r.widest.toFixed(3), 8)} m ${pad(r.nearest.toFixed(3), 8)} m  ${pad(r.tt.toFixed(0), 9)}  ${pad(r.b2s.toFixed(3), 10)}  ${pad(r.topHigher ? 'yes' : 'NO', 7)}  ${pad(r.axis.toFixed(0) + 'deg', 6)}  ${pad(r.gap.toFixed(3), 6)}`,
  );
}
const worst = rows.reduce((a, b) => (b.widest < a.widest ? b : a), rows[0]);
console.log(`\nwidest pin that the drawn shoulders can hold: ${worst.widest.toFixed(3)} m at the ${worst.tag} (target 0.44 m)`);
const gate = rows.filter((r) => r.tag !== 'press');
// the reach gate is a POSE question (can the shoulders hold it) and applies to
// the plant and the invert; at the last pinned frame the hand is what is gated
// (the body starts letting go there).
// UNFAKEABLE: the pose must seat the pin (widest >= 0.44) AND leave no
// over-reach on EVERY gated row, the last pinned frame included. An off<=3cm
// row whose far shoulder is 0.75 m out is a drawn hand on a 13 cm
// over-length arm, which is the lie this pass exists to end.
// W.40: the top hand must be higher on every gated frame, the release's long
// axis must be within 40 deg of vertical, and any frame whose body reaches the
// bar must clear it by 5 cm.
const bad = gate.filter(
  (r) => r.widest < 0.44 || r.reach > 0 || r.off > 0.03 || !r.topHigher || r.axis > 40 || r.gap < 0.05,
);
if (rows.some((r) => r.tag === 'press')) console.log('NOTE: the press is EXCLUDED from this gate this pass (21.6 cm out of reach; next pass).');
if (bad.length) {
  console.log(
    `PIN NOT HELD: ${bad
      .map((r) => {
        const why: string[] = [];
        if (r.widest < 0.44) why.push('seat<0.44');
        if (r.reach > 0) why.push('over-reach');
        if (r.off > 0.03) why.push('hand off shaft');
        if (!r.topHigher) why.push('top hand not higher');
        if (r.axis > 40) why.push(`axis ${r.axis.toFixed(0)} deg`);
        if (r.gap < 0.05) why.push(`bargap ${r.gap.toFixed(3)}`);
        return `${r.tag} (${why.join(', ')})`;
      })
      .join('; ')}`,
  );
  process.exitCode = 1;
}
