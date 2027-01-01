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
// W.463: THE GATE COUNTS WHAT IS DRAWN. The renderer draws an arm over the
// head only when rig.armOrder (one occlusion owner for run, pole, air and
// land) puts it there; an arm drawn UNDER the head (before the torso/head) is
// hidden, so its penetration is not a fault. Both counts are printed every
// run: VISIBLE frames (bones the renderer draws after the head, ordered by
// armOrder on the same 60 Hz frames) and HIDDEN frames (bones drawn under the
// head). The measure, L.headR, PEN_MAX, the parked slice and the listing are
// unchanged. A stability fact is printed too: the count of over/under flips
// with fewer than 4 frames between them (ARM_ORDER_DWELL), which must be 0.
//
//   tsx tools/drawnheadarm.ts [--table]
import { createCanvas } from '@napi-rs/canvas';
import { C, VaultSim, type Vec } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { LIMB, L, resetDrawLimit, ARM_ORDER_DWELL, type PoleOrder } from '../src/rig';

const BARS = [4.6, 4.9, 5.5, 6.0];
const PEN_MAX = 0.03;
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
  visPen: number; visPart: string; overN: boolean; overF: boolean };

const showTable = process.argv.includes('--table');
const problems: string[] = [];
console.log('=== DRAWN HEAD-ARM: the renderer chain (rend.prevJoints), 60 Hz, 4 bars ===');
console.log('  bar   frames pen>0   VISIBLE >0.03 m   worst visible outside (m) @ frame stage t part     parked frames / max (m)   handN-head min (m)');
let grandOutside = 0;
let grandHidden = 0, grandFlipsBad = 0;
const flipNotes: string[] = [];
for (const bar of BARS) {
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
  let swung = false, turned = false, k = 0, frame = 0;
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
    for (const [nm, a, b, rad] of arms) {
      const isN = nm.endsWith('N');
      if (!(isN ? dr.N : dr.F)) continue;
      const p = segPen(j.head, a, b, rad);
      if (p > visPen) { visPen = p; visPart = nm; }
    }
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
    const row: Row = {
      frame, stage: f.stage, t: f.phaseTime, pen, part,
      visPen, visPart, overN: ord.overN, overF: ord.overF,
      handN: Math.hypot(j.handN.x - j.head.x, j.handN.y - j.head.y),
      handF: Math.hypot(j.handF.x - j.head.x, j.handF.y - j.head.y),
      parked: f.stage === 'land' && f.phaseTime >= PARK_T0 - 1e-9 && f.phaseTime <= PARK_T1 && part === 'upperF' && pen <= PARK_MAX + 1e-9,
    };
    rows.push(row);
    if (f.stage === 'land' && f.phaseTime > 0.51) break;
    frame++;
  }
  const pos = rows.filter((r) => r.pen > 0);
  const outside = rows.filter((r) => r.visPen > PEN_MAX + 1e-9 && !r.parked);
  const hidden = rows.filter((r) => r.pen > PEN_MAX + 1e-9 && r.visPen <= PEN_MAX + 1e-9 && !r.parked);
  const visPos = rows.filter((r) => r.visPen > 0 && !r.parked);
  const parked = rows.filter((r) => r.parked && r.pen > 0);
  const worstOut = outside.reduce((a, b) => (b.visPen > a.visPen ? b : a), { visPen: 0, frame: 0, stage: '-', t: 0, visPart: '-' } as Row);
  const worstPark = parked.reduce((a, b) => (b.pen > a.pen ? b : a), { pen: 0 } as Row);
  console.log(
    `  ${bar.toFixed(2)}  ${String(pos.length).padStart(4)}        ${String(outside.length).padStart(4)}    ` +
      `${worstOut.visPen.toFixed(3)} @ f${worstOut.frame} ${worstOut.stage} ${worstOut.t.toFixed(3)} ${worstOut.visPart.padEnd(7)} ` +
      `${String(parked.length).padStart(3)} / ${worstPark.pen.toFixed(3)}                ${Math.min(...rows.map((r) => r.handN)).toFixed(3)}`,
  );
  // W.463: HIDDEN count (drawn under the head: not visible, not a fault) and
  // the visible listing (every visible frame with penetration, frame, stage,
  // t, part, penetration).
  console.log(`         bar ${bar.toFixed(2)}: visible frames with pen>0: ${visPos.length}; visible >${PEN_MAX} m: ${outside.length}; hidden >${PEN_MAX} m: ${hidden.length}; worst hidden ${hidden.reduce((a, b) => Math.max(a, b.pen), 0).toFixed(3)} m`);
  for (const r of visPos) {
    console.log(`    VISIBLE f${r.frame} ${r.stage} ${r.t.toFixed(3)} ${r.visPart.padEnd(6)} pen ${r.visPen.toFixed(3)}${r.visPen > PEN_MAX + 1e-9 ? '  OVER LIMIT' : ''}  (over N ${r.overN ? 'over' : 'under'} F ${r.overF ? 'over' : 'under'})`);
  }
  if (showTable) {
    for (const r of outside) {
      console.log(`    f${r.frame} ${r.stage} ${r.t.toFixed(3)} pen ${r.visPen.toFixed(3)} ${r.visPart} handN-head ${r.handN.toFixed(3)} handF-head ${r.handF.toFixed(3)}`);
    }
  }
  for (const r of outside) {
    problems.push(`bar ${bar.toFixed(2)} f${r.frame} ${r.stage} ${r.t.toFixed(3)}: head through ${r.visPart} by ${r.visPen.toFixed(3)} m (limit ${PEN_MAX})`);
  }
  grandOutside += outside.length;
  grandHidden += hidden.length;
  grandFlipsBad += badFlips;
  console.log(`         bar ${bar.toFixed(2)}: over/under flips under ${ARM_ORDER_DWELL} frames apart: ${badFlips}`);
}
console.log(`\n VISIBLE outside-parked frames above ${PEN_MAX} m: ${grandOutside}`);
console.log(` HIDDEN frames above ${PEN_MAX} m (arm drawn under the head, not visible): ${grandHidden}`);
console.log(` over/under flips under ${ARM_ORDER_DWELL} frames apart: ${grandFlipsBad}`);
for (const n of flipNotes) console.log(`   ${n}`);
if (problems.length) {
  console.log(`\n=== DRAWN HEAD-ARM FAIL (${problems.length} frame(s)) ===`);
  for (const bar of BARS) {
    const mine = problems.filter((p) => p.startsWith(`bar ${bar.toFixed(2)} `));
    if (!mine.length) continue;
    console.log(` - bar ${bar.toFixed(2)}: ${mine.length} frames, worst ${mine.reduce((a, b) => (Number(b.match(/by ([\d.]+)/)![1]) > Number(a.match(/by ([\d.]+)/)![1]) ? b : a)).replace(/^bar [\d.]+ /, '')}`);
  }
  process.exitCode = 1;
} else {
  console.log('=== DRAWN HEAD-ARM PASS: no VISIBLE drawn arm passes through the head outside the parked landing slice ===');
}
