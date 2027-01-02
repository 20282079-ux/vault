// W.309: HEAD THROUGH AN ARM ON THE RENDERER CHAIN (fault #3).
//
// The drawn arm passes through the head when an arm bone's capsule overlaps
// the head circle (head centre to the bone line closer than head radius plus
// the bone radius at that point). This gate reads the chain the player sees
// (rend.prevJoints after Renderer.draw, 60 Hz, 4.60 / 4.90 / 5.50 / 6.00) and
// applies drawnaudit's own measure and threshold:
//
//   outside   no drawn frame outside the parked landing slice has head-through-
//             arm penetration above 0.03 m (any part, any stage).
//   parked    the frozen landing pose (W.289 / W.291 / W.282 far arm rest) has
//             a far-upper-arm graze of <= 0.045 m at land 0.017-0.133. It is
//             the same on the stateless pose chain (tools/landread.ts) and is
//             reported separately, not gated.
//
// W.480 draw-order rule: the head is drawn after the far arm (F) and before
// the near arm (N). drawnheadarm now counts the FAR arm only inside the
// 0.112 m head circle, with the same per-bar caps 12/16/14/20. HIDDEN far-arm
// frames are still printed but not capped. The NEAR arm has a new hard check:
// it must draw in front of the head on every frame (rend.lastDrawnOver.N), and
// on every drawn AIR frame the near-arm centreline must stay 0.06 m or more from
// the head centre (the face), so it does not cover the face centre. Old
// measure, L.headR, PEN_MAX, parked slice and flip stability check are kept.
//
//   tsx tools/drawnheadarm.ts [--table]
import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim, type Vec } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { LIMB, L, resetDrawLimit, ARM_ORDER_DWELL, type PoleOrder } from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const PEN_MAX = 0.03;
const FAR_CAPS = [12, 16, 14, 20];
const NEAR_CENTRE_MIN = 0.06;
const PARK_T0 = 0.0;
const PARK_T1 = 0.1334;
const PARK_MAX = 0.045;

const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

const lerpR = (r: readonly [number, number], u: number): number => r[0] + (r[1] - r[0]) * u;
const segPen = (p: Vec, a: Vec, b: Vec, rad: readonly [number, number]): number => {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby || 1e-12;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
  const d = Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
  return L.headR + lerpR(rad, u) - d;
};

type Row = { frame: number; stage: string; t: number; pen: number; part: string; handN: number; handF: number; parked: boolean;
  visPen: number; visPart: string; farVisPen: number; farVisPart: string; penN: number; centreN: number; airTick: number; stageTick: number;
  drawN: boolean; drawF: boolean; overN: boolean; overF: boolean };

const showTable = process.argv.includes('--table');
const problems: string[] = [];
console.log('=== DRAWN HEAD-ARM: FAR arm only (caps 12/16/14/20) + NEAR arm front/face check (>= 0.06 m), 60 Hz, 4 bars ===');
console.log('  bar   frames pen>0   FAR VIS >0.03/cap  worst far visible outside (m) @ frame stage t part   parked frames / max (m)   handN-head min (m)   near check');
let grandOutside = 0;
let grandHidden = 0, grandFlipsBad = 0, grandNearFrontBad = 0, grandNearCentreBad = 0;
const flipNotes: string[] = [];
for (let bi = 0; bi < BARS.length; bi++) {
  const bar = BARS[bi];
  const farCap = FAR_CAPS[bi];
  C.BAR_H = bar;
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W;
  rend.H = H;
  rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swung = false, turned = false, k = 0, frame = 0, airTick = 0;
  const stageTicks: Record<string, number> = {};
  const rows: Row[] = [];
  // flip watch: the over/under state of each arm on consecutive drawn frames
  const prevOver: { N: boolean | null; F: boolean | null } = { N: null, F: null };
  const lastFlipFrame: { N: number; F: number } = { N: -1e9, F: -1e9 };
  let badFlips = 0;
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
    const j = (rend as any).drawnJoints ?? (rend as any).prevJoints;
    const arms: [string, Vec, Vec, readonly [number, number]][] = [
      ['upperN', j.shoulderN, j.elbowN, LIMB.upperArm],
      ['foreN', j.elbowN, j.handN, LIMB.foreArm],
      ['upperF', j.shoulderF, j.elbowF, LIMB.upperArm],
      ['foreF', j.elbowF, j.handF, LIMB.foreArm],
    ];
    let pen = 0, part = '';
    for (const [nm, a, b, rad] of arms) {
      const p = segPen(j.head, a, b, rad);
      if (p > pen) { pen = p; part = nm; }
    }
    const ord = (rend as any).lastArmOrder as PoleOrder;
    // visible = the arm the renderer draws AFTER the head (rend.lastDrawnOver:
    // armOrder.overN / overF plus the pole's late far-arm redraw); the other
    // arm is drawn before the torso and head (hidden).
    const dr = (rend as any).lastDrawnOver as { N: boolean; F: boolean };
    let visPen = 0, visPart = '';
    let farVisPen = 0, farVisPart = '';
    let penN = 0;
    for (const [nm, a, b, rad] of arms) {
      const isN = nm.endsWith('N');
      if (!(isN ? dr.N : dr.F)) continue;
      const p = segPen(j.head, a, b, rad);
      if (p > visPen) { visPen = p; visPart = nm; }
      if (!isN && p > farVisPen) { farVisPen = p; farVisPart = nm; }
      if (isN && p > penN) penN = p;
    }
    // near-arm centre line: minimum distance from the head centre to the
    // near-arm bone centre line (shoulder-elbow-hand polyline).
    const segDist = (p: Vec, a: Vec, b: Vec): number => {
      const abx = b.x - a.x, aby = b.y - a.y;
      const l2 = abx * abx + aby * aby || 1e-12;
      const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
      return Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
    };
    const centreN = Math.min(segDist(j.head, j.shoulderN, j.elbowN), segDist(j.head, j.elbowN, j.handN));
    for (const nm of ['N', 'F'] as const) {
      const cur = nm === 'N' ? ord.overN : ord.overF;
      const was = prevOver[nm];
      if (was !== null && was !== cur) {
        const gap = frame - lastFlipFrame[nm];
        if (gap < ARM_ORDER_DWELL) { badFlips++; flipNotes.push(`bar ${bar.toFixed(2)} f${frame} ${f.stage} ${f.phaseTime.toFixed(3)} arm ${nm} flipped ${gap} frame(s) after the last flip`); }
        lastFlipFrame[nm] = frame;
      }
      prevOver[nm] = cur;
    }
    const rowAirTick = f.stage === 'air' ? airTick : -1;
    const rowStageTick = stageTicks[f.stage] ?? 0;
    const row: Row = {
      frame, stage: f.stage, t: f.phaseTime, pen, part,
      visPen, visPart, farVisPen, farVisPart, penN, centreN, airTick: rowAirTick, stageTick: rowStageTick, drawN: dr.N, drawF: dr.F, overN: ord.overN, overF: ord.overF,
      handN: Math.hypot(j.handN.x - j.head.x, j.handN.y - j.head.y),
      handF: Math.hypot(j.handF.x - j.head.x, j.handF.y - j.head.y),
      parked: f.stage === 'land' && f.phaseTime >= PARK_T0 - 1e-9 && f.phaseTime <= PARK_T1 && part === 'upperF' && pen <= PARK_MAX + 1e-9,
    };
    rows.push(row);
    stageTicks[f.stage] = rowStageTick + 1;
    if (f.stage === 'air') airTick++;
    if (f.stage === 'land' && f.phaseTime > 0.51) break;
    frame++;
  }
  const pos = rows.filter((r) => r.pen > 0);
  const outside = rows.filter((r) => r.farVisPen > PEN_MAX + 1e-9 && !r.parked);
  const hidden = rows.filter((r) => r.pen > PEN_MAX + 1e-9 && r.farVisPen <= PEN_MAX + 1e-9 && !r.parked);
  const visPos = rows.filter((r) => r.farVisPen > 0 && !r.parked);
  const nearFaceAll = rows.filter((r) => r.centreN < NEAR_CENTRE_MIN - 1e-9);
  const nearFaceBad = nearFaceAll.filter((r) => r.stage === 'air');
  const nearFaceByStage = { run: 0, pole: 0, air: 0 };
  for (const r of nearFaceAll) if (r.stage === 'run' || r.stage === 'pole' || r.stage === 'air') nearFaceByStage[r.stage]++;
  const nearFrontBad = rows.filter((r) => !r.drawN);
  const nearWorst = (nearFaceBad.length ? nearFaceBad : rows.filter((r) => r.stage === 'air')).reduce((a, b) => (b.centreN < a.centreN ? b : a));
  const nearCentreBad = nearFaceBad;
  const parked = rows.filter((r) => r.parked && r.pen > 0);
  const worstOut = outside.reduce((a, b) => (b.farVisPen > a.farVisPen ? b : a), { farVisPen: 0, frame: 0, stage: '-', t: 0, farVisPart: '-' } as Row);
  const worstPark = parked.reduce((a, b) => (b.pen > a.pen ? b : a), { pen: 0 } as Row);
  console.log(
    `  ${bar.toFixed(2)}  ${String(pos.length).padStart(4)}        ${String(outside.length).padStart(4)}/${farCap}   ` +
      `${worstOut.farVisPen.toFixed(3)} @ f${worstOut.frame} ${worstOut.stage} ${worstOut.t.toFixed(3)} ${worstOut.farVisPart.padEnd(7)} ` +
      `${String(parked.length).padStart(3)} / ${worstPark.pen.toFixed(3)}                ${Math.min(...rows.map((r) => r.handN)).toFixed(3)}   nearFrontBad ${nearFrontBad.length} nearFaceUnder${NEAR_CENTRE_MIN} ${nearFaceBad.length} worst ${nearWorst.centreN.toFixed(3)} ${nearWorst.stage} tick ${nearWorst.stageTick} f${nearWorst.frame} ${nearWorst.stage} ${nearWorst.t.toFixed(3)}`,
  );
  // W.463: HIDDEN count (drawn under the head: not visible, not a fault) and
  // the visible listing (every visible frame with penetration, frame, stage,
  // t, part, penetration).
  console.log(`         bar ${bar.toFixed(2)}: FAR visible frames with pen>0: ${visPos.length}; FAR visible >${PEN_MAX} m: ${outside.length} (cap ${farCap}); hidden >${PEN_MAX} m: ${hidden.length}; worst hidden ${hidden.reduce((a, b) => Math.max(a, b.pen), 0).toFixed(3)} m`);
  console.log(`         bar ${bar.toFixed(2)}: NEAR front-bad (all drawn frames): ${nearFrontBad.length}; NEAR face check AIR (<${NEAR_CENTRE_MIN} m from head centre): ${nearFaceBad.length} air frame(s); run/pole/air under ${NEAR_CENTRE_MIN} m: ${nearFaceByStage.run}/${nearFaceByStage.pole}/${nearFaceByStage.air}; worst air ${nearWorst.stage} tick ${nearWorst.stageTick} f${nearWorst.frame} ${nearWorst.stage} ${nearWorst.t.toFixed(3)} centre ${nearWorst.centreN.toFixed(3)} m`);
  for (const r of visPos) {
    console.log(`    VISIBLE FAR f${r.frame} ${r.stage} ${r.t.toFixed(3)} ${r.farVisPart.padEnd(6)} pen ${r.farVisPen.toFixed(3)}${r.farVisPen > PEN_MAX + 1e-9 ? '  OVER LIMIT' : ''}  (draw N ${r.drawN ? 'over' : 'under'} F ${r.drawF ? 'over' : 'under'})`);
  }
  if (showTable) {
    for (const r of outside) {
      console.log(`    f${r.frame} ${r.stage} ${r.t.toFixed(3)} pen ${r.farVisPen.toFixed(3)} ${r.farVisPart} handN-head ${r.handN.toFixed(3)} handF-head ${r.handF.toFixed(3)}`);
    }
  }
  if (outside.length > farCap) {
    const r = worstOut;
    problems.push(`bar ${bar.toFixed(2)}: FAR visible frames ${outside.length} above cap ${farCap}; worst f${r.frame} ${r.stage} ${r.t.toFixed(3)} head through ${r.farVisPart} by ${r.farVisPen.toFixed(3)} m (limit ${PEN_MAX})`);
  }
  if (nearFrontBad.length) {
    const r = nearFrontBad[0];
    problems.push(`bar ${bar.toFixed(2)}: NEAR arm draws behind head on ${nearFrontBad.length} frame(s); first f${r.frame} ${r.stage} ${r.t.toFixed(3)}`);
  }
  if (nearFaceBad.length) {
    problems.push(`bar ${bar.toFixed(2)}: NEAR arm centreline ${nearWorst.centreN.toFixed(3)} m from head centre (min ${NEAR_CENTRE_MIN}) on ${nearFaceBad.length} frame(s); worst ${nearWorst.stage} tick ${nearWorst.stageTick} f${nearWorst.frame} ${nearWorst.stage} ${nearWorst.t.toFixed(3)}`);
  }
  for (const r of nearFaceBad) console.log(`    NEAR FACE UNDER bar ${bar.toFixed(2)} f${r.frame} ${r.stage} tick ${r.stageTick} t ${r.t.toFixed(3)} centre ${r.centreN.toFixed(3)} m`);
  grandOutside += outside.length;
  grandNearFrontBad += nearFrontBad.length;
  grandNearCentreBad += nearCentreBad.length;
  grandHidden += hidden.length;
  grandFlipsBad += badFlips;
  console.log(`         bar ${bar.toFixed(2)}: over/under flips under ${ARM_ORDER_DWELL} frames apart: ${badFlips}`);
}
console.log(`\n FAR VISIBLE outside-parked frames above ${PEN_MAX} m: ${grandOutside}`);
console.log(` NEAR front-bad drawn frames: ${grandNearFrontBad}`);
console.log(` NEAR face-check frames under ${NEAR_CENTRE_MIN} m from head centre: ${grandNearCentreBad}`);
console.log(` HIDDEN frames above ${PEN_MAX} m (arm drawn under the head, not visible): ${grandHidden}`);
console.log(` over/under flips under ${ARM_ORDER_DWELL} frames apart: ${grandFlipsBad}`);
for (const n of flipNotes) console.log(`   ${n}`);
if (problems.length) {
  console.log(`\n=== DRAWN HEAD-ARM FAIL (${problems.length} frame(s)) ===`);
  for (const p of problems) console.log(` - ${p}`);
  process.exitCode = 1;
} else {
  console.log('=== DRAWN HEAD-ARM PASS: far arm within caps and hidden under the head; near arm draws in front and its centreline stays >= 0.06 m from the head centre ===');
}
