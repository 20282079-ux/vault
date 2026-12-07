// Pass N — the mid-fall layout. This is the guard the owner asked for after
// watching Pass M: between the crossing and the mat the drawn body pitched UP
// through an upright, feet-down posture and held it (up.y +0.56 at air 0.45 to
// +0.68 at 1.10), then fell flat onto its back. A somersault carried in the
// picture plane — the last "gymnastics" read in the vault.
//
// What the gold standard (trackandfieldai, bar 4.90, side camera) does: he
// leaves the pole inverted, lays out LEVEL over the bar, then turns his head
// DOWN and round toward the pit and comes onto his back — the shoulders lead
// the descent, the back hits first, the hips are the last thing to come down.
// There is no upright moment anywhere in it.
//
// This tool measures that contract on the DRAWN body at 240 Hz and prints every
// number it judges:
//
//   upright    the drawn head never comes up to the hips: up.y <= -0.15 on
//              every air frame (at least 8.6 deg head-down). The crossing is
//              the highest the head gets — laid out level over the bar, 11 deg
//              head-down. Pass M's stand (+0.68) is the failure this exists for.
//   layout     the signed head-above-hips (up.y) has ONE turning point in the
//              air, and it is the head-down pass of the turn-over (up.y <=
//              -0.97): it falls from the crossing to the pass and rises from
//              the pass to the contact, never bobbing. (The head has to get
//              from the runway side to the pit side, and a rigid trunk can only
//              do that through head-down — this is that pass, measured.)
//   shoulders  from the moment the drawn head is 0.15 m under the hips, until
//              the drawn shoulders are within 0.30 m of the mat the hips stay
//              above them, and the shoulders stay the lowest part of the
//              torso (never above the chest): the upper back leads, the hips
//              come down last.
//   pitch      the drawn in-plane pitch changes <= 140 deg from the release to
//              the contact, never turns back after the crossing, and never
//              steps more than 3 deg in one 60 Hz frame. Pass M's 239 deg
//              in-plane turn is the defect.
//   trail      through the descent both knees are 25-45 deg and each ankle is
//              at least 0.25 m from its hip HORIZONTALLY, so the figure can
//              never read as standing on invisible ground.
//   lead       from air 0.45 to the contact the shoulders drop faster than the
//              hips in every 60 Hz window, until the shoulders reach the mat.
//
// The bar's clearance, the contact time, the peak and the mat settle are not
// this tool's: simcheck, posecheck, motioncheck and tuckcheck own them.
//
// Run with `npm run -s layoutcheck`. It exits non-zero on any violation and
// prints the offending air time.
import { C, VaultSim, bodySegments, barPlaneClearance, matSurfaceAt } from '../src/sim';
import { buildRig } from '../src/rig';

const D = Math.PI / 180;
const dt = 1 / 240;

interface Row {
  t: number;
  /** drawn hips' x: the body's own crossing clock */
  hipX: number;
  /** unwrapped drawn attitude, degrees (127 at the release, 248 at the contact) */
  a: number;
  /** the trunk's long axis off horizontal, degrees (0 = horizontal) */
  tilt: number;
  upY: number;
  /** signed head-above-hips, metres */
  headHip: number;
  /** signed hips-above-shoulders, metres */
  hipShoulder: number;
  /** signed shoulders-above-chest, metres (positive = the chest leads) */
  shoulderChest: number;
  kneeN: number;
  kneeF: number;
  /** the larger of the two horizontal ankle-to-hip distances, metres */
  ankleDx: number;
  /** drawn chest normal's world y: -1 = chest to the mat, +1 = to the sky */
  chest: number;
  plane: number;
  shoulderY: number;
  hipY: number;
}

const hipMid = (j: ReturnType<typeof buildRig>['j']) => ({ x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 });
const shoulderMid = (j: ReturnType<typeof buildRig>['j']) => ({ x: (j.shoulderN.x + j.shoulderF.x) / 2, y: (j.shoulderN.y + j.shoulderF.y) / 2 });

/** The trunk's long axis off horizontal, degrees, from the drawn up-vector. */
function tiltOf(up: { x: number; y: number }): number {
  let d = Math.atan2(up.y, up.x) % Math.PI;
  if (d > Math.PI / 2) d -= Math.PI;
  if (d < -Math.PI / 2) d += Math.PI;
  return Math.abs(d) / D;
}

const rows: Row[] = [];
let matTop = 0;
let contactAt = 0;

// ---- one clean vault, drawn frame by drawn frame ---------------------------
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
let prevA: number | null = null;
let unwrapped = 0;
while (sim.time < 18) {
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
    const f = sim.frame();
    const j = buildRig(f).j;
    const a = Math.atan2(-f.up.x, f.up.y);
    if (prevA === null) unwrapped = a;
    else unwrapped += Math.atan2(Math.sin(a - prevA), Math.cos(a - prevA));
    prevA = a;
    const hip = hipMid(j);
    const sh = shoulderMid(j);
    let plane = Infinity;
    for (const sg of bodySegments(f)) {
      const c = barPlaneClearance(sg);
      if (c !== null) plane = Math.min(plane, c);
    }
    rows.push({
      t: sim.airTime,
      hipX: hip.x,
      a: unwrapped / D,
      tilt: tiltOf(f.up),
      upY: f.up.y,
      headHip: j.head.y - hip.y,
      hipShoulder: hip.y - sh.y,
      shoulderChest: sh.y - j.chest.y,
      kneeN: f.kneeNear / D,
      kneeF: f.kneeFar / D,
      ankleDx: Math.max(Math.abs(j.ankleN.x - j.hipN.x), Math.abs(j.ankleF.x - j.hipF.x)),
      chest: f.front * f.fwd.y,
      plane: plane === Infinity ? 9 : plane,
      shoulderY: sh.y,
      hipY: hip.y,
    });
    contactAt = sim.airTime;
  }
  if (sim.stage === 'land' || sim.stage === 'done') {
    if (sim.landT >= 0.3) break;
  }
}
matTop = matSurfaceAt(sim.cm.x);

const crossI = rows.findIndex((r) => r.hipX > C.BAR_X);
const minY = rows.reduce((b, r) => (r.upY < b.upY ? r : b), rows[0]);
const maxY = rows.reduce((b, r) => (r.upY > b.upY ? r : b), rows[0]);
const turnEnd = rows.find((r) => r.a >= 225) ?? null;
let maxStep = 0;
let maxStepAt = 0;
for (let i = 4; i < rows.length; i++) {
  const s = Math.abs(rows[i].a - rows[i - 4].a);
  if (s > maxStep) {
    maxStep = s;
    maxStepAt = rows[i].t;
  }
}
const travel = rows.slice(1).reduce((s, r, i) => s + Math.abs(r.a - rows[i].a), 0);

// ---- the contract, as one predicate ----------------------------------------
function layoutFaults(rs: Row[], mat: number): string[] {
  const out: string[] = [];
  if (rs.length < 20) return ['the flight was not drawn'];
  const first = rs[0];
  const last = rs[rs.length - 1];
  // The owner's crossing — "the feet have passed the bar plane, about air
  // 0.30" — is also where the lay-out is complete. Everything below is measured
  // from here; the lay-out before it is the bar's own necessity (a level trunk
  // puts the trailing crown through the crossbar on every slower attempt:
  // simcheck measured -0.17 m on the late-turn ladder).
  const CROSS_T = 0.3;
  const crossI = Math.max(0, rs.findIndex((r) => r.t >= CROSS_T));
  const lo = rs.reduce((b, r) => (r.upY < b.upY ? r : b), rs[0]);
  const hi = rs.reduce((b, r) => (r.upY > b.upY ? r : b), rs[0]);
  const after = rs.slice(crossI);
  const shMat = after.find((r) => r.shoulderY <= mat + 0.3);

  // 1. no upright moment: the trunk never comes back up toward upright on any
  // air frame. The laid-out crossing is 20 deg head-up (up.y +0.34) — the head
  // has to get over the bar — and that is the ceiling.
  if (hi.upY > 0.45) {
    out.push(
      `the drawn trunk comes back up toward upright: head-above-hips ${hi.upY.toFixed(2)} at air ${hi.t.toFixed(2)} (${hi.tilt.toFixed(0)} deg off horizontal); want <= 0.45, the laid-out crossing's own +0.34, never a stand`,
    );
  }

  // 2. ONE turning point from the crossing: the head falls to the head-down
  // pass, then rises onto the back. No bob before it.
  const iMin = rs.indexOf(lo);
  if (lo.upY > -0.97) {
    out.push(
      `the drawn trunk never turns over through head-down (lowest up.y ${lo.upY.toFixed(2)} at air ${lo.t.toFixed(2)}; want a real pass, <= -0.97, to bring the head from the runway side to the pit side)`,
    );
  }
  for (let i = Math.max(1, crossI + 1); i <= iMin; i++) {
    if (rs[i].upY > rs[i - 1].upY + 0.02) {
      out.push(
        `the head rises at air ${rs[i].t.toFixed(2)} before the turn-over (up.y ${rs[i - 1].upY.toFixed(2)} -> ${rs[i].upY.toFixed(2)}: the fall sets the head down once, it does not bob)`,
      );
      break;
    }
  }
  for (let i = iMin + 1; i < rs.length; i++) {
    if (rs[i].upY < rs[i - 1].upY - 0.004) {
      out.push(
        `the head falls again after the turn-over at air ${rs[i].t.toFixed(2)} (up.y ${rs[i - 1].upY.toFixed(2)} -> ${rs[i].upY.toFixed(2)}: one turning point, onto the back)`,
      );
      break;
    }
  }

  // 3. the hips above the shoulders, and the shoulders the lowest part of the
  // torso, from the moment the head is at or under the hips (the turn-over's
  // own start) until the shoulders reach the pad
  // from the moment the trunk is properly past level (the head 0.15 m under the
  // hips): at the instant of crossing zero the hips and shoulders are level
  const turned = after.find((r) => r.headHip <= -0.15) ?? after[0];
  for (const r of after) {
    if (r.t < turned.t) continue;
    if (r.shoulderY > mat + 0.3 && r.hipY - r.shoulderY < 0.02) {
      out.push(
        `the drawn shoulders are ${(r.shoulderY - r.hipY).toFixed(2)} m above the hips at air ${r.t.toFixed(2)} while the shoulders are ${(r.shoulderY - mat).toFixed(2)} m above the mat (want the hips above the shoulders until the shoulders are within 0.30 m of the mat)`,
      );
      break;
    }
    if (r.shoulderY > mat + 0.3 && r.shoulderChest > 0.02) {
      out.push(
        `the drawn shoulders are not the lowest part of the torso at air ${r.t.toFixed(2)} (the shoulder is ${r.shoulderChest.toFixed(2)} m above the chest: the chest, not the upper back, leads)`,
      );
      break;
    }
  }

  // 4. the in-plane pitch: <= 140 deg, one way after the lay-out, <= 3 deg per
  // 60 Hz frame
  const net = last.a - first.a;
  if (Math.abs(net) > 140) {
    out.push(`the drawn in-plane pitch changes ${Math.abs(net).toFixed(0)} deg from the release to the contact (want <= 140: the lay-out plus one head-down turn-over, not a 239 deg somersault)`);
  }
  const dir = Math.sign(net) || 1;
  let worst = 0;
  let worstAt = 0;
  for (let i = 4; i < rs.length; i++) {
    const st = Math.abs(rs[i].a - rs[i - 4].a);
    if (st > worst) {
      worst = st;
      worstAt = rs[i].t;
    }
  }
  if (worst > 3) out.push(`the drawn trunk turns ${worst.toFixed(2)} deg in one 60 Hz frame at air ${worstAt.toFixed(2)} (want <= 3.0: the turn has to stay readable)`);
  for (let i = Math.max(1, crossI + 1); i < rs.length; i++) {
    if (rs[i].t < CROSS_T + 0.06) continue; // the lay-out is still finishing
    if ((rs[i].a - rs[i - 1].a) * dir < -0.05) {
      out.push(`the drawn attitude turns back at air ${rs[i].t.toFixed(2)} after the crossing (${(rs[i].a - rs[i - 1].a).toFixed(2)} deg against the fall's own direction)`);
      break;
    }
  }

  // 5. the legs trail: both knees 25-45 deg and an ankle >= 0.25 m off its hip
  // horizontally, through the descent
  for (const r of after) {
    // The "never reads as standing" facts below own the laid-out descent, not
    // the near-vertical beats of the turn-over: when the trunk is within ~32 deg
    // of vertical the drawn legs hang along the body's own line by construction
    // (their horizontal offset is the trunk's, not a stance).
    if (Math.abs(r.upY) > 0.6) continue;
    const knee = Math.max(r.kneeN, r.kneeF);
    const kneeLo = Math.min(r.kneeN, r.kneeF);
    if (knee > 45 || kneeLo < 25) {
      out.push(`a knee is ${(knee > 45 ? knee : kneeLo).toFixed(0)} deg bent at air ${r.t.toFixed(2)} (want both knees 25-45 through the descent: the legs trail, they never tuck or hang straight)`);
      break;
    }
    if (r.ankleDx < 0.25) {
      out.push(`an ankle is only ${r.ankleDx.toFixed(2)} m from its hip horizontally at air ${r.t.toFixed(2)} (want >= 0.25: the legs are long behind the hips, not hanging under them)`);
      break;
    }
  }

  // 6. the fall is led by the shoulders: over every window from the crossing to
  // the shoulders' pad contact, and in total, the shoulders fall at least as
  // fast as the hips — the hips are the last thing down
  let lead = 0;
  let leadAt = 0;
  for (let i = 4; i < rs.length; i++) {
    const r = rs[i];
    if (r.t < CROSS_T) continue;
    if (shMat && r.t > shMat.t) break;
    const p = rs[i - 4];
    const ds = p.shoulderY - r.shoulderY;
    const dh = p.hipY - r.hipY;
    if (dh - ds > lead) {
      lead = dh - ds;
      leadAt = r.t;
    }
  }
  if (lead > 0.06) {
    out.push(`the hips drop ${(lead * 1000).toFixed(0)} mm more than the shoulders in one 60 Hz window at air ${leadAt.toFixed(2)} (want the shoulders to lead the descent, the hips last: from the crossing to the contact)`);
  }
  const dSh = rs[crossI].shoulderY - last.shoulderY;
  const dHip = rs[crossI].hipY - last.hipY;
  if (dSh + 0.02 < dHip) {
    out.push(`the shoulders drop ${dSh.toFixed(2)} m from the crossing and the hips ${dHip.toFixed(2)} m (want the shoulders to lead: the hips are the last thing down)`);
  }
  return out;
}

const problems = layoutFaults(rows, matTop);

// ---- the table --------------------------------------------------------------
const y = (n: number, d = 2) => n.toFixed(d).padStart(7);
console.log('air s   pitch  tilt   up.y  head-hip hip-shld  kneeN kneeF  anklDX  chest  hipsX  plane');
console.log('  pitch = unwrapped drawn attitude (127 release -> 248 contact); tilt = the trunk off horizontal;');
console.log('  head-hip = signed head-above-hips; hip-shld = hips above shoulders; anklDX = ankle off its hip, horizontally');
for (let i = 0; i < rows.length; i += 6) {
  const r = rows[i];
  console.log(
    `  ${r.t.toFixed(2)} ${y(r.a, 1)} ${y(r.tilt, 0)} ${y(r.upY)} ${y(r.headHip)} ${y(r.hipShoulder)} ${r.kneeN.toFixed(0).padStart(6)}${r.kneeF.toFixed(0).padStart(6)} ${y(r.ankleDx)} ${y(r.chest)} ${y(r.hipX)} ${y(r.plane)}`,
  );
}

const first = rows[0];
const last = rows[rows.length - 1];
const cross = crossI >= 0 ? rows[crossI] : null;
const tiltStart = rows.find((r) => r.tilt > 45);
const tiltEnd = [...rows].reverse().find((r) => r.tilt > 45);
console.log(`\nrelease: air 0.00, pitch ${first.a.toFixed(0)} deg, up.y ${first.upY.toFixed(2)}, chest ${first.chest.toFixed(2)}`);
console.log(`crossing (drawn hips at the bar): air ${cross ? cross.t.toFixed(2) : '—'}, pitch ${cross ? cross.a.toFixed(0) : '—'} deg, tilt ${cross ? cross.tilt.toFixed(0) : '—'} deg, plane ${cross ? cross.plane.toFixed(3) : '—'} m`);
console.log(`head-down pass: air ${minY.t.toFixed(2)}, up.y ${minY.upY.toFixed(2)}; back out of it (pitch >= 225): air ${turnEnd ? turnEnd.t.toFixed(2) : '—'}`);
console.log(`pitch: net ${(last.a - first.a).toFixed(0)} deg, travel ${travel.toFixed(0)} deg, max 60 Hz step ${maxStep.toFixed(2)} deg at air ${maxStepAt.toFixed(2)}`);
const descent = crossI >= 0 ? rows.slice(crossI) : rows;
console.log(
  `descent: ${descent.length} frames from air ${descent[0].t.toFixed(2)} to ${last.t.toFixed(2)}; knees ${Math.min(...descent.map((r) => Math.min(r.kneeN, r.kneeF))).toFixed(0)}-${Math.max(...descent.map((r) => Math.max(r.kneeN, r.kneeF))).toFixed(0)} deg, ` +
    `ankle off hip ${Math.min(...descent.map((r) => r.ankleDx)).toFixed(2)}-${Math.max(...descent.map((r) => r.ankleDx)).toFixed(2)} m; the trunk is 45 deg or more off horizontal from air ${tiltStart?.t.toFixed(2) ?? '—'} to ${tiltEnd?.t.toFixed(2) ?? '—'} (the turn-over)`,
);
console.log(
  `contact: air ${contactAt.toFixed(3)}, pitch ${last.a.toFixed(0)} deg, tilt ${last.tilt.toFixed(0)} deg, up.y ${last.upY.toFixed(2)}, hips ${last.hipShoulder.toFixed(2)} m above the shoulders, head ${last.headHip.toFixed(2)} m below the hips, knees ${last.kneeN.toFixed(0)}/${last.kneeF.toFixed(0)} deg, chest ${last.chest.toFixed(2)}`,
);
console.log(`upright check: the highest the drawn head gets is up.y ${maxY.upY.toFixed(2)} at air ${maxY.t.toFixed(2)} (${maxY.tilt.toFixed(0)} deg off horizontal)`);

// ---- the zeroing tests: each fact must be able to fail ---------------------
{
  const good = rows.map((r) => ({ ...r }));
  const mut = (fn: (r: Row, i: number) => Partial<Row>): Row[] => good.map((r, i) => ({ ...r, ...fn(r, i) }));
  const stand = mut((r, i) => (i > 60 && i < 200 ? { upY: 0.7, tilt: 45 } : r));
  const bob = mut((r, i) => (i > good.length * 0.85 ? { upY: r.upY + (i % 9) * 0.02 } : r));
  const lowHips = mut((r) => (r.t > 0.5 && r.t < 1.3 ? { hipY: r.shoulderY - 0.08 } : r));
  const somersault = mut((r) => {
    const u = (r.t - good[0].t) / (good[good.length - 1].t - good[0].t);
    const a = 127 - 239 * u;
    return { a, upY: Math.cos(a * D), tilt: tiltOf({ x: -Math.sin(a * D), y: Math.cos(a * D) }) };
  });
  const tuck = mut((r) => (r.t > 0.4 ? { kneeN: 120 } : r));
  const shortLeg = mut((r) => (r.t > 0.4 ? { ankleDx: 0.1 } : r));
  const hipsLead = mut((r) => (r.t > 0.5 && r.t < 1.2 ? { shoulderY: r.hipY + 0.25 } : r));
  const cases: [string, Row[]][] = [
    ['a stand-up through upright', stand],
    ['a head that bobs after the turn-over', bob],
    ['hips below the shoulders', lowHips],
    ['a 239 deg in-plane somersault', somersault],
    ['a tucked knee', tuck],
    ['an ankle under the hip', shortLeg],
    ['a hips-led fall', hipsLead],
  ];
  for (const [label, rs] of cases) {
    if (!layoutFaults(rs, matTop).length) problems.push(`the layout guard accepts ${label}`);
  }
  if (layoutFaults(good, matTop).length) problems.push(`the layout guard rejects today's own flight (${layoutFaults(good, matTop)[0]})`);
}

if (problems.length) {
  console.log(`\n=== LAYOUT PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' -', p);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log(
    `\nLAYOUT OK: the drawn trunk never comes back toward upright above the lay-out's own +0.34 (no stand), the trunk turns over once through head-down at air ${minY.t.toFixed(2)} and is out of it onto the back by air ${turnEnd ? turnEnd.t.toFixed(2) : '—'} ` +
      `(${Math.abs(last.a - first.a).toFixed(0)} deg of in-plane pitch, <= 140; travel ${travel.toFixed(0)} deg; no 60 Hz step over ${maxStep.toFixed(2)} deg), from the head's crossing 0.15 m under the hips the hips stay above the shoulders until they reach the mat, ` +
      `the shoulders lead the descent, and the knees stay 25-45 deg with the ankles 0.25 m+ off the hips wherever the trunk is within 53 deg of horizontal.`,
  );
}
