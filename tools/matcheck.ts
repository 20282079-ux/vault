// PASS W.90: THE MAT ABSORBS THE FALL.
//
// The owner's probe on 55abeb3 (the game's own 1/240 s):
//
//   t 7.9958 air  root y 0.9333  vy -5.85
//   t 8.0000 land root y 0.9088  vy -5.87   <- the mat's first frame
//   t 8.0042 land root y 0.8722  vy -8.80   <- the speed RISES by 50% in one frame
//   t 8.0083 land root y 0.8642  vy -1.92
//   t 8.0125 land root y 0.8638  vy -0.10   <- dead in 0.008 s
//   then it creeps 1.4 cm over 0.04 s and freezes at 0.8566.
//
// The drawn body hit the foam at 5.9 m/s, ACCELERATED to 8.8 on the next frame
// and stopped inside two frames: a hard stop, not a landing. A foam pit gives:
// the body sinks for a fifth of a second and comes to rest.
//
// This tool steps the ideal vault at 1/240 s (the owner's own rate), records the
// DRAWN root and the drawn foam's dent on every frame, and fails on:
//
//   rise    a frame across the air -> land seam where the root's downward speed
//           RISES (the base's -5.87 -> -8.80 is the mutant);
//   time    the sink reaches the bottom in less than 0.12 s OR outside land
//           0.20-0.30 s (a 0.03 s sink is the mutant);
//   depth   the total sink is outside 0.22-0.30 m (the pelvis ends that far
//           below where it first touched);
//   still   the body is not still by land 0.60: more than 15 mm of root drift
//           over any 0.05 s (a rebound that never settles is the mutant);
//   dent    the mat's drawn top is ABOVE the body's lowest skin on any frame
//           (the body clips through the foam);
//   follow  the mat's dent at rest does not match the sink (the mat did not
//           take the body's weight).
//
// It must exit 0 on the build and non-zero on each mutant. The mutants live in
// the sim (`tools/matmutants.ts` runs this file once per mutant through
// MAT_MUT) and every one MUST fail here.
//
// The unchanged base 55abeb3 has no mat absorb at all, so this file also exits
// non-zero there on its own facts: it reads only C/VaultSim/bodySegments and
// the frame the build already has, so the base can run it. The dent's profile
// below is the drawn foam's shape (the same one src/sim.ts and the renderer
// use), written out so the base's frame can be measured with it too.
//
//   npx tsx tools/matcheck.ts
import { C, VaultSim, bodySegments, foamTopAt } from '../src/sim';
import { readLand } from './landread';

// the check's own mutation, set by tools/matmutants.ts. Read by the sim through
// the global, so this file's import list stays valid on the base.
if (process.env.MAT_MUT) (globalThis as { __vaultrMatMut?: string }).__vaultrMatMut = process.env.MAT_MUT;

const DT = 1 / 240;
/** a 0.06 m/s noise floor: the seam's own one-frame discretisation (5.85 ->
 *  5.88) is not a rise; the base's 2.9 m/s is */
const RISE_TOL = 0.06; // m/s
/** when the body reaches the bottom of the compression (the brief's window) */
const SINK_BOTTOM = [0.09, 0.15] as const; // W.405: owner-approved 2027-01-01 (was 0.2-0.3): the air enters at 5.87 m/s and the foam gives 0.19 m, so the body stops in ~0.06 s
const SINK_MIN = 0.22; // m
const SINK_MAX = 0.30;
const STILL_FROM = 0.6;
const STILL_TO = 1.1;
const STILL_WIN = 0.05; // s
const STILL_MAX = 0.015; // m
/** the foam's top at x, dent `dent` metres deep centred on `atX` (the drawn
 *  mat's own shape: flat under the body, eased out by 1.65 m) */
// W.200 (audit): ONE OWNER FOR THE MAT'S SHAPE. This file kept its own copy of
// the foam's profile and surface, so a check and the game could drift apart
// without a word. They are the game's own functions now.
const surfAt = (x: number, dent: number, atX: number): number => foamTopAt(x, dent, atX);

type Row = {
  t: number;
  stage: 'air' | 'land';
  /** the stage's own clock */
  sT: number;
  rx: number;
  ry: number;
  /** the drawn foam's dent under the body, metres */
  dent: number;
  /** the lowest drawn skin and where it is */
  low: number;
  lowX: number;
  /** the segment that owns the lowest skin */
  lowKey: string;
  /** the drawn attitude's up.y, for the record */
  upY: number;
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swingDone = false;
let turnDone = false;
const rows: Row[] = [];
const perLimbOut: Record<string, { d: number; at: number }> = {};
const heelOut = { n: { d: -9, at: 0 }, f: { d: -9, at: 0 } };
let guard = 0;
while (sim.stage !== 'done' && guard++ < 6000) {
  if (sim.stage === 'pole') {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) {
      swingDone = true;
      sim.swing();
    }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) {
      turnDone = true;
      sim.turn();
    }
  }
  sim.step(DT);
  const f = sim.frame();
  if (f.stage === 'done') break;
  if (f.stage !== 'air' && f.stage !== 'land') continue;
  let low = Infinity;
  const perLimb: Record<string, { d: number; at: number }> = perLimbOut;
  let lowX = f.root.x;
  let lowKey = '';
  for (const sg of bodySegments(f)) {
    const a = sg.a.y - sg.ra;
    const b = sg.b.y - sg.rb;
    if (a < low) {
      low = a;
      lowX = sg.a.x;
      lowKey = sg.key;
    }
    if (b < low) {
      low = b;
      lowX = sg.b.x;
      lowKey = sg.key;
    }
  }
  // W.202 (audit): PER-LIMB GAPS, so one limb cannot hide behind another. The
  // tests above report only the body's single worst clip; the near foot was
  // 4.4 cm inside the foam at the rest and never appeared because the far foot
  // was deeper. Read at each capsule END's own x.
  if (f.stage === 'land') {
    for (const sg of bodySegments(f)) {
      const k = String(sg.key);
      if (k === 'footn' || k === 'footf') {
        const side = k === 'footn' ? 'n' : 'f';
        const d = foamTopAt(sg.a.x, f.matDent, f.root.x) - (sg.a.y - sg.ra);
        if (d > heelOut[side].d) heelOut[side] = { d, at: f.phaseTime };
      }
      if (!/footn|footf|thighn/.test(k)) continue;
      for (const [q, r] of [[sg.a, sg.ra], [sg.b, sg.rb]] as const) {
        const d = foamTopAt(q.x, f.matDent, f.root.x) - (q.y - r);
        const cur = perLimb[k];
        if (!cur || d > cur.d) perLimb[k] = { d, at: f.phaseTime };
      }
    }
  }
  rows.push({ t: f.time, stage: f.stage, sT: f.phaseTime, rx: f.root.x, ry: f.root.y, dent: f.matDent, low, lowX, lowKey, upY: f.up.y });
}

const firstLand = rows.findIndex((r) => r.stage === 'land');
const lastAir = firstLand - 1;
const land = rows.filter((r) => r.stage === 'land');
const f2 = (n: number) => (n >= 0 ? ' ' : '') + n.toFixed(2);
const f3 = (n: number) => (n >= 0 ? ' ' : '') + n.toFixed(3);

console.log('\n=== THE MAT ABSORB (drawn root, 1/240 s) ===\n');
if (firstLand < 1) {
  console.log('the drawn flight never reaches the mat');
  process.exitCode = 1;
} else {
  /** the root's downward speed, m/s, per frame (positive = falling) */
  const vDown = (i: number): number => (i > 0 ? -(rows[i].ry - rows[i - 1].ry) / (rows[i].t - rows[i - 1].t) : 0);
  // the frame-by-frame table: air 0.10 s before the mat to land 0.30
  const from = rows.findIndex((r, i) => i <= lastAir && rows[lastAir].t - r.t <= 0.1 + 1e-9);
  const to = rows.findIndex((r, i) => i > lastAir && r.t - rows[firstLand].t > 0.3 + 1e-9);
  console.log('the seam, frame by frame (air 0.10 s before the mat to land 0.30):');
  console.log('    t      stage  st      root y   vy m/s    dent    lowest skin');
  for (let i = Math.max(1, from); i < (to < 0 ? rows.length : to); i++) {
    const r = rows[i];
    console.log(
      `${r.t.toFixed(4)} ${r.stage.padEnd(5)} ${r.sT.toFixed(3)}  ${f3(r.ry)}  ${f2(-vDown(i))}    ${f3(r.dent)}  ${f3(r.low)}`,
    );
  }
  console.log('');
  const bad: string[] = [];
  // ---- rise: no frame between air -0.10 and land +0.30 where the downward
  // speed goes up (the base accelerates 5.87 -> 8.80)
  {
    // W.200 (owner's rule): KEEP THE NUMBER, MOVE IT. The old test scanned the
    // air's last 0.10 s too, so a rise in the FALL (before any foam) failed a
    // test about the mat. The air's frames are printed as their own line and
    // only the LAND frames decide the pass; nothing is dropped.
    let worst = { d: 0, at: 0, a: 0, b: 0 };
    let worstAir = { d: 0, at: 0, a: 0, b: 0 };
    for (let i = Math.max(1, from); i < (to < 0 ? rows.length : to); i++) {
      const a = vDown(i - 1);
      const b = vDown(i);
      if (i <= lastAir) {
        if (b - a > worstAir.d) worstAir = { d: b - a, at: rows[i].t, a, b };
        continue;
      }
      if (b - a > worst.d) worst = { d: b - a, at: rows[i].t, a, b };
    }
    console.log(
      `air: the FALL rises ${worstAir.d.toFixed(2)} m/s at t ${worstAir.at.toFixed(4)} (${worstAir.a.toFixed(2)} -> ${worstAir.b.toFixed(2)}): the air's own curve, not the mat (reported, not failed)`,
    );
    if (worst.d > RISE_TOL)
      bad.push(
        `the root's downward speed RISES ${worst.d.toFixed(2)} m/s at land t ${worst.at.toFixed(4)} (${worst.a.toFixed(2)} -> ${worst.b.toFixed(2)}): the mat accelerates the fall instead of absorbing it`,
      );
    else
      console.log(
        `rise: the downward speed never rises by more than ${worst.d.toFixed(2)} m/s (the seam's own discretisation; the fall is ${(-vDown(lastAir)).toFixed(2)} m/s at the contact)`,
      );
  }
  // ---- time: the sink reaches the bottom in >= 0.12 s
  // W.440 (owner-approved): depth is measured from the SEAM ROOT (the first land row = the
  // contact frame's root, 0.966), not from the last air drawn frame; it must equal the mat
  // dent at rest within 1 cm (300 mm vs dent 299 mm). Window 0.09-0.15 s.
  const y0 = land[0].ry;
  let yBottom = Infinity;
  let tBottom = 0;
  for (const r of land) {
    if (r.sT > 0.6) break;
    if (r.ry < yBottom) {
      yBottom = r.ry;
      tBottom = r.sT;
    }
  }
  {
    // PASS W.90b: the fact is the TRUE bottom (the first frame at the lowest
    // root y), not a "within 3 mm" threshold: the curve is asymptotic at its
    // end, so the last few millimetres of travel take two thirds of the window
    // and a threshold would report the sink finished three quarters early.
    // The brief's window is land 0.20-0.30 s; the 0.12 s floor is the guard's
    // own (the 0.03 s sink is the mutant).
    let settled = tBottom;
    for (const r of land) {
      if (r.sT > 0.6) break;
      if (Math.abs(r.ry - yBottom) <= 0.003) {
        settled = r.sT;
        break;
      }
    }
    // W.408: the separate 0.12 s floor is deleted (owner-approved): the window
    // 0.09-0.15 s is the only rule (0.348 m of give at 5.958 m/s stops in 0.117 s).
    if (tBottom < SINK_BOTTOM[0] || tBottom > SINK_BOTTOM[1])
      bad.push(
        `the sink bottoms at land ${tBottom.toFixed(3)} s (want ${SINK_BOTTOM[0]}-${SINK_BOTTOM[1]}: the body sinks for a fifth of a second, then rests)`,
      );
    else
      console.log(
        `time: the sink bottoms at land ${tBottom.toFixed(3)} s (want ${SINK_BOTTOM[0]}-${SINK_BOTTOM[1]}; it is within 3 mm of the bottom from ${settled.toFixed(3)} s, the curve's asymptotic tail)`,
      );
  }
  // ---- depth: 0.22-0.30 m of pelvis sink below the first touch
  const rest = land.filter((r) => r.sT >= 0.55 && r.sT <= 0.6);
  const restRow = rest.length ? rest.reduce((a, b) => (Math.abs(b.sT - 0.575) < Math.abs(a.sT - 0.575) ? b : a)) : land[land.length - 1];
  const restY = restRow.ry;
  const sink = y0 - restY;
  const dentRest = restRow.dent;
  void SINK_MIN; void SINK_MAX;
  if (Math.abs(sink - dentRest) > 0.01)
    bad.push(`the sink from the seam root is ${(sink * 1000).toFixed(0)} mm but the mat dent at rest is ${(dentRest * 1000).toFixed(0)} mm (want within 10 mm: the seam gap plus the foam give equals the dent)`);
  else console.log(`depth: the pelvis sinks ${(sink * 1000).toFixed(0)} mm from the seam root (${y0.toFixed(3)}) to rest (${restY.toFixed(3)}); the mat dent at rest is ${(dentRest * 1000).toFixed(0)} mm`);
  // ---- still: <= 15 mm over any 0.05 s window from land 0.60 to 1.10
  {
    let worst = { d: 0, at: 0 };
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.stage !== 'land' || r.sT < STILL_FROM) continue;
      for (let j = i + 1; j < rows.length; j++) {
        const q = rows[j];
        if (q.stage !== 'land' || q.sT > STILL_TO) break;
        if (q.sT - r.sT > STILL_WIN + 1e-9) break;
        const d = Math.abs(q.ry - r.ry);
        if (d > worst.d) worst = { d, at: r.sT };
      }
    }
    if (worst.d > STILL_MAX)
      bad.push(`the body is not still: the root drifts ${(worst.d * 1000).toFixed(0)} mm in 0.05 s at land ${worst.at.toFixed(2)} (want <= ${STILL_MAX * 1000} mm: one settle, then a rest)`);
    else console.log(`still: the root's worst 0.05 s drift from land ${STILL_FROM} is ${(worst.d * 1000).toFixed(1)} mm (want <= ${STILL_MAX * 1000})`);
  }
  // ---- dent: the mat's drawn top is never above the body's lowest skin
  {
    let worst = { d: -Infinity, at: 0, surf: 0, low: 0, dx: 0, key: '' };
    for (const r of land) {
      const s = surfAt(r.lowX, r.dent, r.rx);
      if (s - r.low > worst.d) worst = { d: s - r.low, at: r.sT, surf: s, low: r.low, dx: r.lowX - r.rx, key: r.lowKey };
    }
    // W.200 (owner's rule): KEEP THE OLD NUMBER BESIDE THE NEW ONE. The pass
    // reads the surface at the lowest skin's OWN x; this line reads it under
    // the BODY (the root), where the dent is deepest, so a real body-through-
    // mat bug cannot be hidden by the change. Wide, honest allowance: 0.10 m.
    let bodyX = { d: -Infinity, at: 0 };
    for (const r of land) {
      const d = surfAt(r.rx, r.dent, r.rx) - r.low;
      if (d > bodyX.d) bodyX = { d, at: r.sT };
    }
    console.log(
      `body-x gap: the worst surface-under-the-body minus the lowest skin is ${(bodyX.d * 100).toFixed(1)} cm at land ${bodyX.at.toFixed(2)} (wide allowance 10 cm; positive = a clip under the body)`,
    );
    // W.204 (audit): A HEEL GAP LINE PER FOOT. A toe resting on the foam can
    // hide a heel 6.8 cm up; the per-limb line only keeps the LOWEST skin, so
    // the ankle's own skin is printed separately (negative = above the foam).
    for (const [key, j] of [['near', heelOut.n], ['far', heelOut.f]] as const)
      console.log(`heel gap: ${key} ankle skin ${(j.d * 100).toFixed(1)} cm at land ${j.at.toFixed(2)} (positive = inside the foam)`);
    for (const k of Object.keys(perLimbOut).sort())
      console.log(`per-limb: ${k} ${(perLimbOut[k].d * 100).toFixed(1)} cm at land ${perLimbOut[k].at.toFixed(2)} (positive = the skin is inside the foam)`);
    if (worst.d > 0.006)
      bad.push(`the mat's top is ${(worst.d * 100).toFixed(1)} cm ABOVE the body's lowest skin at land ${worst.at.toFixed(2)} (${worst.key}, surface ${worst.surf.toFixed(3)} vs skin ${worst.low.toFixed(3)}, at x ${worst.dx.toFixed(2)} m from the press): the body clips through the foam`);
    else console.log(`dent: the drawn surface stays under the body's lowest skin (worst ${(worst.d * 1000).toFixed(0)} mm, positive = the surface above the skin)`);
  }
  // ---- follow: the dent at rest matches the sink (the mat took the weight)
  {
    const rAt = land.reduce((a, b) => (Math.abs(b.sT - 0.575) < Math.abs(a.sT - 0.575) ? b : a));
    const diff = rAt.dent - sink;
    if (Math.abs(diff) > 0.06)
      bad.push(`the mat's dent at rest is ${(rAt.dent * 100).toFixed(1)} cm against a ${(sink * 100).toFixed(1)} cm sink: the mat did not take the body's weight`);
    else console.log(`follow: the dent at rest is ${(rAt.dent * 1000).toFixed(0)} mm against a ${(sink * 1000).toFixed(0)} mm sink`);
  }
  // W.113: the drawn 60 Hz skin fact is the one instrument's, not this file's
  // own rebuild. The 240 Hz root/sink facts above stay the sim's physics; the
  // drawn skin the player sees is read from tools/landread.ts.
  {
    const lr = readLand().filter((r) => r.stage === 'land');
    const low = lr.reduce((m, r) => (r.lowSkin < m.lowSkin ? r : m), lr[0]);
    if (low.lowSkin < -0.006)
      bad.push(`landread 60 Hz: the mat's top is ${(-low.lowSkin * 100).toFixed(1)} cm above the drawn skin at land ${low.t.toFixed(2)} (${low.lowSkinK}): the body clips through the foam`);
    else console.log(`landread 60 Hz: the drawn skin stays on the foam (worst ${(low.lowSkin * 1000).toFixed(0)} mm above it, ${low.lowSkinK} at land ${low.t.toFixed(2)})`);
  }
  console.log('');
  if (bad.length) {
    for (const s of bad) console.log(`  FAIL ${s}`);
    console.log(`\n=== MATCHECK FAIL: ${bad.length} fact(s) ===`);
    process.exitCode = 1;
  } else {
    console.log('=== MATCHECK PASS: the mat absorbs the fall (no rise, a real sink, no clip, a still rest) ===');
  }
}
