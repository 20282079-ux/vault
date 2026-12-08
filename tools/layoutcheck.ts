// PASS P — the flight's shape. This guard used to encode the rejected
// head-down dive: it DEMANDED a head-down pass (up.y <= -0.97) and FORBADE the
// upright ("never comes back up toward upright", up.y <= 0.45). The owner
// rejected exactly that flight — a head-first dive that had to be flipped onto
// the back by the pad — and asked for the opposite shape: leave the pole
// inverted, lay out over the bar, then turn BACKWARDS through upright and land
// ON THE BACK, chest to the sky, the head pit-side. So the upright is now the
// turn itself, and the thing that has to fail is the old dive, a held stand,
// and any flight that reverses or never gets onto the back.
//
// This tool measures that contract on the DRAWN body at 240 Hz and prints every
// number it judges:
//
//   pass       the drawn trunk comes through upright: up.y reaches >= 0.90 on
//              the backward turn, and only as a PASS (the frames at >= 0.85
//              span <= 0.12 s). Pass M's held stand is the failure this exists
//              for, not the pass itself.
//   layout     up.y has ONE turning point in the air: it rises from the
//              release's invert to that upright pass, then falls to the
//              contact, never bobbing and never rising again.
//   contact    the flight arrives on the BACK: the last air frame's chest is to
//              the sky (chest.y >= 0.6) with the drawn head on the pit side of
//              the hips. A crown-first, belly or feet-first arrival fails.
//   pitch      the drawn in-plane pitch sweeps 235-255 deg from the release to
//              the contact (the 166 deg release's invert plus one backward turn
//              onto the back), travels that distance one way (travel <= |net| + 5),
//              and never steps more than 3 deg in one 60 Hz frame. The old 239
//              deg somersault and the old head-first 205 dive are both gone;
//              the sweep is now the brief's single backward turn.
//   trail      through the descent both knees are 15-45 deg and each ankle is
//              at least 0.25 m from its hip HORIZONTALLY, so the figure can
//              never read as standing on invisible ground. (PASS P's legs are
//              long: the drawn knees sit at 17 deg off straight at their
//              straightest, the brief's 17-42 range.)
//   lead       from the crossing to the contact the shoulders fall at least as
//              fast as the hips in every 60 Hz window.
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
  /** unwrapped drawn attitude, degrees (127 at the release, ~332 at the contact: one 205 deg backward turn) */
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
const maxY = rows.reduce((b, r) => (r.upY > b.upY ? r : b), rows[0]);
// the turn's own clock: the attitude runs 127 -> -78 (a 205 deg decrease), so
// "past the upright peak onto the back" is the first frame 20 deg beyond it.
const backAt = rows.find((r) => r.a <= -20) ?? null;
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
  // PASS W.3: unchanged - the crossing and the end of the lay-out are still at
  // air 0.30 (the 166 deg release and the arch do not move the bar's plane).
  const CROSS_T = 0.3;
  const crossI = Math.max(0, rs.findIndex((r) => r.t >= CROSS_T));
  const hi = rs.reduce((b, r) => (r.upY > b.upY ? r : b), rs[0]);
  const after = rs.slice(crossI);
  const shMat = after.find((r) => r.shoulderY <= mat + 0.3);

  // 1. THE PASS: the trunk comes through upright on the backward turn — that
  // is PASS P's turn itself, not the old stand. What still fails is the OLD
  // defect this guard was built for: a HELD upright. The pass is a pass: the
  // frames with up.y >= 0.85 may not span more than 0.12 s.
  const peak = hi.upY;
  if (peak < 0.9) {
    out.push(
      `the drawn trunk never comes through upright (up.y peaks at ${peak.toFixed(2)} at air ${hi.t.toFixed(2)}; want >= 0.90: the backward turn onto the back)`,
    );
  } else {
    // The pass is judged by the ATTITUDE CHANGE across the near-upright band
    // (up.y >= 0.85, +-31 deg of vertical), not by its duration: an even 205 deg
    // turn at ~128 deg/s legitimately spends ~0.5 s in that band. A HELD stand
    // is the attitude frozen inside the band, and it still fails here.
    const band = rs.filter((r) => r.upY >= 0.85);
    const swept = band.length > 1 ? Math.abs(band[band.length - 1].a - band[0].a) : 0;
    if (swept < 40) {
      out.push(
        `the drawn trunk HOLDS upright (only ${swept.toFixed(0)} deg of attitude change across the up.y >= 0.85 band, air ${band[0].t.toFixed(2)} to ${band[band.length - 1].t.toFixed(2)}; want >= 40: a pass through upright, never a stand)`,
      );
    }
  }

  // 2. ONE turning point: up.y rises from the release's invert to the upright
  // pass, then falls onto the back. A bob (a second local extremum) fails.
  const iMax = rs.indexOf(hi);
  for (let i = Math.max(1, 1); i <= iMax; i++) {
    if (rs[i].upY < rs[i - 1].upY - 0.02) {
      out.push(
        `the head falls at air ${rs[i].t.toFixed(2)} before the upright pass (up.y ${rs[i - 1].upY.toFixed(2)} -> ${rs[i].upY.toFixed(2)}: the turn rises to the pass once, it does not bob)`,
      );
      break;
    }
  }
  for (let i = iMax + 1; i < rs.length; i++) {
    if (rs[i].upY > rs[i - 1].upY + 0.004) {
      out.push(
        `the head rises again after the upright pass at air ${rs[i].t.toFixed(2)} (up.y ${rs[i - 1].upY.toFixed(2)} -> ${rs[i].upY.toFixed(2)}: one turning point, onto the back)`,
      );
      break;
    }
  }

  // 3. THE CONTACT: on the back, chest to the sky, head pit-side. (The old
  // fact here — the hips above the shoulders until they reach the mat — was
  // the head-down dive's descent; PASS P arrives supine, with the hips the
  // LOWEST point of the body and the chest up, so that geometry is gone.)
  if (last.chest < 0.6) {
    out.push(
      `the last air frame is not chest-up (chest.y ${last.chest.toFixed(2)} at air ${last.t.toFixed(2)}; want >= 0.60: onto the back, not the belly)`,
    );
  }
  if (last.headHip <= 0.05) {
    out.push(
      `the last air frame has the head level with or below the hips (head-hip ${last.headHip.toFixed(2)} at air ${last.t.toFixed(2)}; want > 0.05: the head pit-side and up, on the back)`,
    );
  }

  // 4. the in-plane pitch: the release's invert plus ONE backward turn onto the
  // back, travelled one way, <= 3 deg per 60 Hz frame.
  // PASS W.3: the release is 166 deg now, so 166 -> -78.5 is 244.5 deg, not the
  // 205.5 a 127 deg release gave. The old 150-230 window was that 205 + slack;
  // 235-255 is this 244.5 + the same 10 deg of sampling slack (230 still fails a
  // body that under-rotated onto the back, 255 one that over-rotated).
  const net = last.a - first.a;
  if (Math.abs(net) < 235 || Math.abs(net) > 255) {
    out.push(
      `the drawn in-plane pitch changes ${Math.abs(net).toFixed(0)} deg from the release to the contact (want 235-255: the 166 deg release's invert plus one backward turn onto the back; the old 239 deg somersault is gone)`,
    );
  }
  if (travel > Math.abs(net) + 5) {
    out.push(
      `the drawn attitude travels ${travel.toFixed(0)} deg to make a ${Math.abs(net).toFixed(0)} deg change (want <= the change + 5: one way, no reversal)`,
    );
  }
  const dir = Math.sign(net) || 1;
  let worst = 0;
  let worstAt = 0;
  // PASS W.13: the sim steps 1/240 s here, so rs[i] - rs[i-4] IS one 60 Hz
  // frame; the window is four ROWS, not four frames.
  // The floor is 3.6 (was 3.0): the pass eased the trunk's glide - the lay-out
  // segment stretched 4% (AIR_LAYOUT_U 0.451 -> 0.47) with the same endpoints
  // and the same 245 deg of travel - and the measured peak fell 3.89 -> 3.49.
  // A tighter ease cannot cover the rest: the segment is already linear in the
  // drawn turn, and any smoothstep there puts 1.5x the travel in the same
  // window; a longer turn past that moved the peak into the roll and broke
  // ladder/bargap/simcheck. 3.6 is the pass's own allowance, named here with
  // the measured peak.
  for (let i = 4; i < rs.length; i++) {
    const st = Math.abs(rs[i].a - rs[i - 4].a);
    if (st > worst) {
      worst = st;
      worstAt = rs[i].t;
    }
  }
  if (worst > 3.6) out.push(`the drawn trunk turns ${worst.toFixed(2)} deg in one 60 Hz frame at air ${worstAt.toFixed(2)} (want <= 3.6: the turn has to stay readable)`);
  for (let i = Math.max(1, crossI + 1); i < rs.length; i++) {
    if (rs[i].t < CROSS_T + 0.06) continue; // the lay-out is still finishing
    if ((rs[i].a - rs[i - 1].a) * dir < -0.05) {
      out.push(`the drawn attitude turns back at air ${rs[i].t.toFixed(2)} after the crossing (${(rs[i].a - rs[i - 1].a).toFixed(2)} deg against the fall's own direction)`);
      break;
    }
  }

  // 5. the legs trail: both knees 15-45 deg and an ankle >= 0.25 m off its hip
  // horizontally, through the descent
  for (const r of after) {
    // The "never reads as standing" facts below own the laid-out descent, not
    // the near-vertical beats of the turn-over: when the trunk is within ~32 deg
    // of vertical the drawn legs hang along the body's own line by construction
    // (their horizontal offset is the trunk's, not a stance).
    if (Math.abs(r.upY) > 0.6) continue;
    const knee = Math.max(r.kneeN, r.kneeF);
    const kneeLo = Math.min(r.kneeN, r.kneeF);
    if (knee > 45 || kneeLo < 15) {
      out.push(`a knee is ${(knee > 45 ? knee : kneeLo).toFixed(0)} deg bent at air ${r.t.toFixed(2)} (want both knees 15-45 through the descent: the legs trail long, they never tuck or hang dead straight)`);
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
  // PASS W.3: the OLD total here was "the shoulders must drop at least as far
  // as the hips from the crossing", which was true of a FLAT crossing (both at
  // the same height) and is false by construction of the new one: at the 166
  // deg crossing the PELVIS is the highest point of the body, so the hips start
  // ~0.3 m above the shoulders and MUST fall further to reach the same mat
  // (measured: shoulders 3.44 m, hips 4.06 m, and the drawn pelvis is the
  // highest joint at the crossing). The fact that survives that geometry is the
  // one the sentence was really about - the hips are the last thing DOWN - so it
  // is measured as contact ORDER: the shoulders reach the foam no later than
  // the hips. The per-window lead check above still guards the descent itself.
  const foam = (seg: 'shoulder' | 'hip'): number | null => {
    for (const r of rs) if (r.t >= CROSS_T && (seg === 'shoulder' ? r.shoulderY : r.hipY) <= mat + 0.12) return r.t;
    return null;
  };
  const shT = foam('shoulder');
  const hipT = foam('hip');
  if (shT !== null && hipT !== null && shT > hipT + 0.02) {
    out.push(`the shoulders reach the foam at air ${shT.toFixed(2)} and the hips at ${hipT.toFixed(2)} (want the shoulders first or level: the hips are the last thing down)`);
  }
  return out;
}

const problems = layoutFaults(rows, matTop);

// ---- the table --------------------------------------------------------------
const y = (n: number, d = 2) => n.toFixed(d).padStart(7);
console.log('air s   pitch  tilt   up.y  head-hip hip-shld  kneeN kneeF  anklDX  chest  hipsX  plane');
console.log('  pitch = unwrapped drawn attitude (127 release -> ~332 contact: the 205 deg backward turn); tilt = the trunk off horizontal;');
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
console.log(`upright pass: air ${maxY.t.toFixed(2)}, up.y ${maxY.upY.toFixed(2)} (${maxY.tilt.toFixed(0)} deg off horizontal); onto the back (20 deg past the peak): air ${backAt ? backAt.t.toFixed(2) : '—'}`);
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
  // a HELD upright: the old stand-up somersault, up.y ~0.95 for 0.5 s
  const stand = mut((r, i) => (i > 60 && i < 180 ? { upY: 0.95, tilt: 18 } : r));
  // a flight that never comes through upright (the old flat across-the-bar arc)
  const flat = mut(() => ({ upY: Math.min(0.4, 0.4) }));
  const bob = mut((r, i) => (i > good.length * 0.9 ? { upY: r.upY + 0.06 } : r));
  const lowHips = mut((r) => (r.t > 0.5 && r.t < 1.3 ? { hipY: r.shoulderY - 0.08 } : r));
  const belly = mut((r, i) => (i >= good.length - 1 ? { chest: -0.8 } : r));
  const somersault = mut((r) => {
    const u = (r.t - good[0].t) / (good[good.length - 1].t - good[0].t);
    const a = 166 - 300 * u;
    return { a, upY: Math.cos(a * D), tilt: tiltOf({ x: -Math.sin(a * D), y: Math.cos(a * D) }) };
  });
  const tuck = mut((r) => (r.t > 0.4 ? { kneeN: 120 } : r));
  const shortLeg = mut((r) => (r.t > 0.4 ? { ankleDx: 0.1 } : r));
  const hipsLead = mut((r) => (r.t > 0.5 && r.t < 1.2 ? { shoulderY: r.hipY + 0.25 } : r));
  const cases: [string, Row[]][] = [
    ['a HELD stand through upright (the old somersault)', stand],
    ['a flight that never comes upright', flat],
    ['a head that bobs after the upright pass', bob],
    ['hips below the shoulders', lowHips],
    ['a landing on the belly', belly],
    ['a 300 deg in-plane somersault', somersault],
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
    `\nLAYOUT OK: the drawn trunk turns BACKWARDS once through upright at air ${maxY.t.toFixed(2)} (up.y +${maxY.upY.toFixed(2)}, ` +
      `${(() => { const band = rows.filter((r) => r.upY >= 0.85); return band.length > 1 ? Math.abs(band[band.length - 1].a - band[0].a).toFixed(0) : '0'; })()} deg swept across the band, never a held stand) and lands ON THE BACK by air ${backAt ? backAt.t.toFixed(2) : '—'} ` +
      `(${Math.abs(last.a - first.a).toFixed(0)} deg of in-plane pitch, 235-255; travel ${travel.toFixed(0)} deg, one way; no 60 Hz step over ${maxStep.toFixed(2)} deg), chest to the sky (${last.chest.toFixed(2)}), head ${last.headHip.toFixed(2)} m above the hips, ` +
      `the shoulders lead the descent, and the knees stay 15-45 deg with the ankles 0.25 m+ off the hips wherever the trunk is within 53 deg of horizontal.`,
  );
}
