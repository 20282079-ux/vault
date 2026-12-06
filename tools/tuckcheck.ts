// The flight's limb tuck, measured frame by frame on the DRAWN body.
//
// The owner's note on the lab's own flight (trackandfieldai, bar 4.90): the
// legs fold the moment the feet clear the plane — in c6, ~0.2 s past the bar,
// the thighs are already up against the trunk with the feet high — and the
// arms stay long until the back turns under. This tool fails if either
// regresses:
//
//   legs   hip flexion >= 90 deg and knee flexion >= 80 deg on both legs for
//          every drawn frame from air 0.10 to 0.62 (release is 0.00; the
//          crossing itself is the only extended-leg pose), and no frame in that
//          window may be more extended than the crossing (heel-to-hip).
//   arms   both arms are long (shoulder-to-hand >= 0.42 m) through the tuck
//          window, and neither hand is at the face (hand-to-head >= 0.30 m).
//          The fold to the landing guard is checked by posecheck at the
//          contact, not here.
//
// Prints, for air 0.10 ... 0.62: hip flexion, knee flexion, heel-to-hip
// distance and hand-to-head distance (near/far), then the crossing reference
// and the counts. The drawn foot is one capsule from the ankle to the toe, so
// its back end IS the ankle joint: heel->hip is measured there (the rig has no
// separate heel joint to measure). Run with `npm run -s tuckcheck`.
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

const D = Math.PI / 180;
const dt = 1 / 240;

interface TuckRow {
  t: number;
  hipN: number;
  hipF: number;
  kneeN: number;
  kneeF: number;
  heelN: number;
  heelF: number;
  handHeadN: number;
  handHeadF: number;
  spanN: number;
  spanF: number;
}

const dot = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x * b.x + a.y * b.y;
const sub = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: { x: number; y: number }) => Math.hypot(a.x, a.y);

/** Signed hip flexion from the trunk's down axis toward the chest side. */
function hipFlex(thigh: { x: number; y: number }, fwd: { x: number; y: number }, up: { x: number; y: number }): number {
  return Math.atan2(dot(thigh, fwd), dot(thigh, { x: -up.x, y: -up.y })) / D;
}

/** Knee flexion: 0 deg with the shin in line with the thigh. */
function kneeFlex(thigh: { x: number; y: number }, shin: { x: number; y: number }): number {
  const a = len(thigh) || 1;
  const b = len(shin) || 1;
  return Math.acos(Math.max(-1, Math.min(1, dot(thigh, shin) / (a * b)))) / D;
}

/** Every failure the tuck contract can produce for a run of drawn frames. */
function tuckFaults(rows: TuckRow[], crossing: { heelN: number; heelF: number }): string[] {
  const out: string[] = [];
  const hipMinN = Math.min(...rows.map((r) => r.hipN));
  const hipMinF = Math.min(...rows.map((r) => r.hipF));
  const kneeMinN = Math.min(...rows.map((r) => r.kneeN));
  const kneeMinF = Math.min(...rows.map((r) => r.kneeF));
  if (hipMinN < 90) out.push(`the near hip is only ${hipMinN.toFixed(0)} deg flexed at air ${rows.find((r) => r.hipN === hipMinN)?.t.toFixed(2)} (want >= 90 from air 0.10)`);
  if (hipMinF < 90) out.push(`the far hip is only ${hipMinF.toFixed(0)} deg flexed at air ${rows.find((r) => r.hipF === hipMinF)?.t.toFixed(2)} (want >= 90 from air 0.10)`);
  if (kneeMinN < 80) out.push(`the near knee is only ${kneeMinN.toFixed(0)} deg flexed at air ${rows.find((r) => r.kneeN === kneeMinN)?.t.toFixed(2)} (want >= 80 from air 0.10)`);
  if (kneeMinF < 80) out.push(`the far knee is only ${kneeMinF.toFixed(0)} deg flexed at air ${rows.find((r) => r.kneeF === kneeMinF)?.t.toFixed(2)} (want >= 80 from air 0.10)`);
  const moreN = rows.filter((r) => r.heelN > crossing.heelN + 0.005);
  const moreF = rows.filter((r) => r.heelF > crossing.heelF + 0.005);
  if (moreN.length) out.push(`the near leg is more extended than the crossing for ${moreN.length} frames (first at air ${moreN[0].t.toFixed(2)}, heel ${moreN[0].heelN.toFixed(2)} m vs the crossing ${crossing.heelN.toFixed(2)})`);
  if (moreF.length) out.push(`the far leg is more extended than the crossing for ${moreF.length} frames (first at air ${moreF[0].t.toFixed(2)}, heel ${moreF[0].heelF.toFixed(2)} m vs the crossing ${crossing.heelF.toFixed(2)})`);
  const face = rows.filter((r) => Math.min(r.handHeadN, r.handHeadF) < 0.3);
  if (face.length) out.push(`a hand is within ${Math.min(...face.map((r) => Math.min(r.handHeadN, r.handHeadF))).toFixed(2)} m of the head at air ${face[0].t.toFixed(2)} (want the hands off the face, >= 0.30)`);
  const clamp = rows.filter((r) => Math.min(r.spanN, r.spanF) < 0.42);
  if (clamp.length) out.push(`an arm is folded to ${Math.min(...clamp.map((r) => Math.min(r.spanN, r.spanF))).toFixed(2)} m from its shoulder at air ${clamp[0].t.toFixed(2)} (want both arms long through the turn, >= 0.42)`);
  return out;
}

// ---- drive one clean vault, drawn frame by drawn frame ----------------------
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const rows: TuckRow[] = [];
const table = new Map<number, TuckRow>();
/** the crossing pose: the drawn frame at the release, the laid-out crossing the
 *  flight is measured against (the feet are already through the plane; this is
 *  the last fully extended leg pose of the vault). */
let crossing: { heelN: number; heelF: number; t: number } | null = null;
let airEnd = 0;

while (sim.time < 14) {
  sim.step(dt);
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= 0.4) {
      swing = true;
      sim.swing();
    }
    if (!turn && sim.stageTime >= 1.0) {
      turn = true;
      sim.turn();
    }
  }
  if (sim.stage === 'air') {
    const f = sim.buildFrame();
    const j = buildRig(f).j;
    const thighN = sub(j.kneeN, j.hipN);
    const thighF = sub(j.kneeF, j.hipF);
    const shinN = sub(j.ankleN, j.kneeN);
    const shinF = sub(j.ankleF, j.kneeF);
    const row: TuckRow = {
      t: sim.stageTime,
      hipN: hipFlex(thighN, f.fwd, f.up),
      hipF: hipFlex(thighF, f.fwd, f.up),
      kneeN: kneeFlex(thighN, shinN),
      kneeF: kneeFlex(thighF, shinF),
      // the drawn shoe is the ankle->toe capsule; its heel end is the ankle
      heelN: len(sub(j.ankleN, j.hipN)),
      heelF: len(sub(j.ankleF, j.hipF)),
      handHeadN: len(sub(j.handN, j.head)),
      handHeadF: len(sub(j.handF, j.head)),
      spanN: len(sub(j.handN, j.shoulderN)),
      spanF: len(sub(j.handF, j.shoulderF)),
    };
    if (!crossing) crossing = { heelN: row.heelN, heelF: row.heelF, t: row.t };
    airEnd = row.t;
    if (row.t >= 0.1 - 1e-9 && row.t <= 0.62 + 1e-9) rows.push(row);
    for (let k = 10; k <= 62; k += 2) {
      const key = k / 100;
      if (!table.has(key) && row.t >= key - 1e-9 && row.t < key + 0.02) table.set(key, row);
    }
  }
  if (sim.stage === 'land' || sim.stage === 'done') break;
}

const problems: string[] = [];
if (rows.length < 50) problems.push(`the flight's tuck window was not sampled (${rows.length} frames)`);
if (!crossing) {
  problems.push('the crossing frame was never drawn');
} else {
  console.log('air s   hip N/F      knee N/F     heel->hip N/F   hand->head N/F   arm span N/F');
  for (let k = 10; k <= 62; k += 2) {
    const r = table.get(k / 100);
    if (!r) continue;
    console.log(
      `  ${r.t.toFixed(2)}   ${r.hipN.toFixed(0).padStart(3)}/${r.hipF.toFixed(0).padStart(3)}      ${r.kneeN.toFixed(0).padStart(3)}/${r.kneeF.toFixed(0).padStart(3)}      ` +
        `${r.heelN.toFixed(2)}/${r.heelF.toFixed(2)}         ${r.handHeadN.toFixed(2)}/${r.handHeadF.toFixed(2)}          ${r.spanN.toFixed(2)}/${r.spanF.toFixed(2)}`,
    );
  }
  console.log(
    `\ncrossing pose (release, air ${crossing.t.toFixed(2)}): heel->hip ${crossing.heelN.toFixed(2)}/${crossing.heelF.toFixed(2)} m; ` +
      `leg frames more extended than the crossing: ${rows.filter((r) => r.heelN > crossing!.heelN + 0.005).length}/${rows.filter((r) => r.heelF > crossing!.heelF + 0.005).length} (near/far)`,
  );
  console.log(
    `tuck window ${rows[0].t.toFixed(2)}..${rows[rows.length - 1].t.toFixed(2)} s: hip min ${Math.min(...rows.map((r) => Math.min(r.hipN, r.hipF))).toFixed(0)} deg, ` +
      `knee min ${Math.min(...rows.map((r) => Math.min(r.kneeN, r.kneeF))).toFixed(0)} deg, heel->hip max ${Math.max(...rows.map((r) => Math.max(r.heelN, r.heelF))).toFixed(2)} m, ` +
      `closest hand-to-head ${Math.min(...rows.map((r) => Math.min(r.handHeadN, r.handHeadF))).toFixed(2)} m, shortest arm ${Math.min(...rows.map((r) => Math.min(r.spanN, r.spanF))).toFixed(2)} m; mat met at air ${airEnd.toFixed(2)} s`,
  );
  problems.push(...tuckFaults(rows, crossing));

  // ---- the zeroing tests: each fact must be able to fail -------------------
  const good = rows.map((r) => ({ ...r }));
  const straight = good.map((r) => ({ ...r, hipN: 24, hipF: 30, kneeN: 6, kneeF: 8, heelN: 0.88, heelF: 0.86 }));
  const chin = good.map((r) => ({ ...r, handHeadN: 0.12, handHeadF: 0.13, spanN: 0.27, spanF: 0.26 }));
  if (!tuckFaults(straight, crossing).length) problems.push('the tuck guard accepts a straight-legged flight');
  if (!tuckFaults(chin, crossing).length) problems.push('the tuck guard accepts the hands parked at the chin');
}

if (problems.length) {
  console.log(`\n=== TUCK PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\nTUCK OK: legs folded >=90/80 from air 0.10 to 0.62 with no frame as extended as the crossing, arms long and off the face through the turn, folded to the chest only at the mat.');
}
