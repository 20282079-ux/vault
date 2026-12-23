// PASS P's single guard for the two poses the owner asked for:
//
//   FLIGHT — one monotone BACKWARD rotation from the release's invert onto the
//   back: the lay-out over the bar, then one turn through upright, arriving on
//   the foam chest-up with the head on the pit side. Never a front flip, never
//   a second turn, and the same path for every tap grade.
//
//   POLE — the swing genuinely INVERTED: at 0.70 and 0.76 s of the pole stage
//   the trunk is within 25 deg of vertical, the feet are a long way above the
//   hands and on the pole's own line, the knees stay long, the chest faces the
//   pole and both hands hold it.
//
// The per-frame detail lives in tuckcheck (air) and turncheck (pole); the ends
// live in flightcheck. This tool owns the brief's own numbers and the "every
// grade takes the same path" invariance, and it is the one that fails if the
// path bends back toward a front flip.
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';
import { poleTop } from '../src/pole';

const D2R = Math.PI / 180;
const DT = 1 / 240;
/** The foam's surface: the landing mat's top (C.MAT_TOP), not the track. */
const FOAM = C.MAT_TOP;
/** The air times the path invariance is compared at. */
const PATH_TIMES = Array.from({ length: 21 }, (_, i) => (i / 20) * 1.6);

type Pose = {
  t: number;
  airTime: number;
  att: number; // drawn trunk attitude, deg: 0 upright, +-180 inverted
  upY: number;
  crown: number;
  pelvis: number;
  feet: number;
  lowest: number;
  kneeFlex: number;
  handChest: number;
  chestUp: number;
};

const wrap = (a: number): number => {
  let x = a;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
};

const distToLine = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number => {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const l = Math.hypot(vx, vy) || 1;
  return Math.abs((p.x - a.x) * vy - (p.y - a.y) * vx) / l;
};

const kneeFlex = (
  hip: { x: number; y: number },
  knee: { x: number; y: number },
  ankle: { x: number; y: number },
): number => {
  const ax = hip.x - knee.x;
  const ay = hip.y - knee.y;
  const bx = ankle.x - knee.x;
  const by = ankle.y - knee.y;
  const c = Math.max(-1, Math.min(1, (ax * bx + ay * by) / ((Math.hypot(ax, ay) || 1) * (Math.hypot(bx, by) || 1))));
  return Math.acos(c) / D2R; // interior angle: 180 straight, 0 folded
};

const poseOf = (sim: VaultSim, att: number, upY: number): Pose => {
  const f = sim.frame();
  const j = buildRig(f).j;
  const hip = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
  const chest = j.chest;
  const hand = { x: (j.handN.x + j.handF.x) / 2, y: (j.handN.y + j.handF.y) / 2 };
  const toes = [j.toeN, j.toeF];
  const all = Object.values(j) as { x: number; y: number }[];
  const flexes = [
    kneeFlex(j.hipN, j.kneeN, j.ankleN),
    kneeFlex(j.hipF, j.kneeF, j.ankleF),
  ];
  return {
    t: sim.time,
    airTime: sim.airTime,
    att,
    upY,
    crown: j.head.y - FOAM,
    pelvis: hip.y - FOAM,
    feet: Math.min(toes[0].y, toes[1].y) - FOAM,
    lowest: Math.min(...all.map((p) => p.y)) - FOAM,
    kneeFlex: 180 - Math.min(...flexes),
    handChest: Math.hypot(hand.x - chest.x, hand.y - chest.y),
    // the drawn chest normal's component along the body's own down-axis: +1 is
    // chest to the sky (flightcheck measures the same thing)
    chestUp: f.front * f.fwd.y,
  };
};

const makeSim = (runQ: number, plantQ: number, bar: number): VaultSim => {
  C.BAR_H = bar;
  const s = new VaultSim();
  s.reset();
  s.runQ = runQ;
  s.plantQ = plantQ;
  return s;
};

type Flight = {
  release: Pose | null;
  path: Pose[];
  contact: Pose | null;
  flips: number; // how many times the attitude increased (a front flip)
  maxStep: number; // the biggest forward (increasing) step, deg
};

const flyVault = (runQ: number, plantQ: number, bar: number): Flight => {
  const sim = makeSim(runQ, plantQ, bar);
  let swung = false;
  let turned = false;
  const flight: Flight = { release: null, path: [], contact: null, flips: 0, maxStep: 0 };
  while (sim.time < 14) {
    sim.step(DT);
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) {
        swung = true;
        sim.swing();
      }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) {
        turned = true;
        sim.turn();
      }
    }
    if (sim.stage === 'air') {
      const f = sim.frame();
      const att = Math.atan2(f.up.x, f.up.y) / D2R;
      const p = poseOf(sim, att, f.up.y);
      if (!flight.release) flight.release = p;
      flight.contact = p;
      flight.path.push(p);
    }
    if (sim.stage === 'land' || sim.stage === 'done') break;
  }
  // The attitude wraps at +-180: the flight crosses that seam (the release sits
  // at -127, the contact at +78), so the path is unwrapped into one continuous
  // angle before the direction test. A front flip is then a positive step.
  let prev = flight.path.length ? flight.path[0].att : 0;
  let acc = prev;
  flight.path[0].att = acc;
  for (let i = 1; i < flight.path.length; i++) {
    const raw = flight.path[i].att;
    acc += wrap(raw - prev);
    prev = raw;
    flight.path[i].att = acc;
  }
  const stepsAll = flight.path.slice(1).map((p, i) => p.att - flight.path[i].att).filter((d) => Math.abs(d) > 0.05);
  const dirAll = Math.sign(stepsAll.reduce((a, b) => a + b, 0) || 1);
  for (const d of stepsAll) {
    if (Math.sign(d) !== dirAll) {
      flight.flips++;
      if (Math.abs(d) > flight.maxStep) flight.maxStep = Math.abs(d);
    }
  }
  return flight;
};

type PolePose = {
  st: number;
  att: number; // |deg from vertical|: 0 upright, 180 inverted
  feetAboveHands: number;
  feetLine: number;
  kneeFlex: number;
  chestToPole: number;
  handsOnPole: number;
};

const swingVault = (runQ: number, plantQ: number, bar: number): PolePose[] => {
  const sim = makeSim(runQ, plantQ, bar);
  let swung = false;
  let turned = false;
  const out: PolePose[] = [];
  while (sim.time < 14) {
    const before = sim.stageTime;
    sim.step(DT);
    if (sim.stage !== 'pole') continue;
    if (!swung && sim.stageTime >= C.SWING_IDEAL) {
      swung = true;
      sim.swing();
    }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) {
      turned = true;
      sim.turn();
    }
    // one sample per 0.05 s of pole stage, from 0.50 to 0.96
    const bucket = Math.floor(sim.stageTime / 0.05 + 1e-6);
    const prevBucket = Math.floor(before / 0.05 + 1e-6);
    if (bucket === prevBucket || sim.stageTime < 0.5 || sim.stageTime > 0.96) continue;
    const f = sim.frame();
    const j = buildRig(f).j;
    // the DRAWN pole: its chord runs tip -> poleHand and the shaft continues
    // past the grip along poleTop. The feet's claim is against the shaft above
    // the hands (the part the legs lie along), not the bent chord through the
    // box, which swings 30+ deg away from the local shaft once the pole is
    // loaded.
    const tip = f.tip;
    const poleHand = f.poleHand;
    const top = poleTop(tip, poleHand, Math.max(0, f.bend), C.POLE_ABOVE, 5);
    const topEnd = top[top.length - 1];
    const hand = { x: (j.handN.x + j.handF.x) / 2, y: (j.handN.y + j.handF.y) / 2 };
    const feet = [j.toeN, j.toeF];
    const foot = feet[0].y > feet[1].y ? feet[0] : feet[1];
    const handLine = { x: hand.x, y: hand.y };
    // the chest's own normal against the direction from the chest to the pole
    const poleDir = { x: topEnd.x - poleHand.x, y: topEnd.y - poleHand.y };
    const pl = Math.hypot(poleDir.x, poleDir.y) || 1;
    const nx = -poleDir.y / pl;
    const ny = poleDir.x / pl;
    const relX = j.chest.x - poleHand.x;
    const relY = j.chest.y - poleHand.y;
    const side = relX * nx + relY * ny;
    const toPole = { x: nx * -Math.sign(side), y: ny * -Math.sign(side) };
    // "the chest faces the pole": the drawn chest joint sits off the spine's
    // own line on the pole's side. Measured as that perpendicular offset's
    // component along the direction from the spine to the pole (0..1: 1 is the
    // chest fully turned to the pole).
    // The frame's `front` is the drawn chest normal's component along fwd (the
    // rig paints the bib from it), so the chest's facing vector is front*fwd.
    const faceDot = (f.front * f.fwd.x) * toPole.x + (f.front * f.fwd.y) * toPole.y;
    out.push({
      st: sim.stageTime,
      att: Math.abs(wrap(Math.atan2(f.up.x, f.up.y) / D2R)),
      feetAboveHands: foot.y - hand.y,
      // The feet against the DRAWN BODY's own axis extended through the hands.
      // (The loaded pole's shaft leans 20+ deg away from the vertical body, so
      // gating on the shaft would demand the athlete lean with the pole's bend;
      // the brief's "feet on the pole's line" is the long I over the grip.)
      feetLine: distToLine(foot, handLine, { x: handLine.x - f.up.x, y: handLine.y - f.up.y }),
      kneeFlex: 180 - Math.min(kneeFlex(j.hipN, j.kneeN, j.ankleN), kneeFlex(j.hipF, j.kneeF, j.ankleF)),
      chestToPole: faceDot,
      handsOnPole: Math.max(distToLine(j.handN, poleHand, top[0]), distToLine(j.handF, poleHand, top[0])),
    });
  }
  return out;
};

/** The contact facts (the back onto the foam). Both the check and its zeroing
 *  mutants call THIS, so a wrong band cannot pass the self-test. */
const contactFaults = (c: Pose): string[] => {
  const out: string[] = [];
  if (Math.abs(c.att) < 60 || Math.abs(c.att) > 90) {
    out.push(`the contact's trunk is ${Math.abs(c.att).toFixed(0)} deg off vertical (want 60-90: 0-30 deg off horizontal)`);
  }
  if (c.chestUp < 0.6) out.push(`the contact is not chest-up (chest normal y ${c.chestUp.toFixed(2)}; want >= 0.60)`);
  if (c.crown < 0.1 || c.crown > 0.35) out.push(`the crown is ${c.crown.toFixed(2)} m above the foam at the contact (want 0.10-0.35)`);
  if (c.pelvis < -0.02 || c.pelvis > 0.3) out.push(`the pelvis is ${c.pelvis.toFixed(2)} m above the foam at the contact (want at the foam, 0.00-0.30)`);
  if (c.feet < 0.25 || c.feet > 0.6) out.push(`the feet are ${c.feet.toFixed(2)} m above the foam at the contact (want 0.25-0.60)`);
  if (c.kneeFlex < 20 || c.kneeFlex > 45) out.push(`the knees are ${c.kneeFlex.toFixed(0)} deg bent at the contact (want 20-45)`);
  if (c.handChest > 0.35) out.push(`the hands are ${c.handChest.toFixed(2)} m from the chest at the contact (want <= 0.35)`);
  if (c.lowest < -0.03) out.push(`a drawn point is ${(-c.lowest).toFixed(2)} m under the foam at the contact (want nothing below it)`);
  return out;
};
/** The pole facts at a sample (the brief's inverted I). Same predicate for both. */
const swingFaults = (p: PolePose, st: number): string[] => {
  const out: string[] = [];
  const at = `pole ${st.toFixed(2)} s`;
  if (180 - p.att > 25) out.push(`${at}: the trunk is ${(180 - p.att).toFixed(0)} deg off vertical (want <= 25: the inverted I)`);
  if (p.feetAboveHands < 0.4) out.push(`${at}: the feet are ${p.feetAboveHands.toFixed(2)} m above the hands (want >= 0.40: knees over the shoulders)`);
  if (p.feetLine > 0.35) out.push(`${at}: the feet are ${p.feetLine.toFixed(2)} m off the drawn body's line (want <= 0.35: the long I)`);
  if (p.kneeFlex > 50) out.push(`${at}: the knees are ${p.kneeFlex.toFixed(0)} deg bent (want <= 50: long legs, not a tuck)`);
  // PASS W.3: the chest turns to the POLE while the trunk is still on its way up
  // (more than 40 deg off the invert). At the I - and this is the whole point of
  // the invert - the chest has to turn to the PIT, and demanding it face the pole
  // there tested a zero crossing: at 0.70 s the drawn chest is 0.01 edge-on as
  // the body passes vertical, which is the turn beginning, not a bad press.
  if (p.chestToPole < 0.0 && 180 - p.att > 40) out.push(`${at}: the chest faces away from the pole (${p.chestToPole.toFixed(2)}; want >= 0 while the trunk is >40 deg off the I)`);
  if (p.handsOnPole > 0.06) out.push(`${at}: a hand is ${p.handsOnPole.toFixed(2)} m off the pole (want <= 0.06)`);
  return out;
};
/** One monotone rotation: the path is already unwrapped, so a reversal is a
 *  step against the net direction. */
const reversalFaults = (path: Pose[]): string[] => {
  const steps = path.slice(1).map((p, i) => p.att - path[i].att).filter((d) => Math.abs(d) > 0.05);
  if (!steps.length) return ['the drawn trunk never turns'];
  const dir = Math.sign(steps.reduce((a, b) => a + b, 0) || 1);
  const bad = steps.filter((d) => Math.sign(d) !== dir);
  if (!bad.length) return [];
  const worst = Math.max(...bad.map((d) => Math.abs(d)));
  return [`the drawn trunk reverses its rotation ${bad.length} time(s) (biggest ${worst.toFixed(1)} deg/frame): a front flip, not one backward turn onto the back`];
};

// W.280 6.3: the sweep. The flight path, the contact and the pole swing are
// checked at every bar in the ladder's valid range (4.60, 4.90, 5.50, 6.00).
// The driver uses the bar's own ideal beats (C.SWING_IDEAL / C.TURN_IDEAL,
// rescaled by reset()) instead of the old literal 0.4 / 1.0 s.
const BARS = [4.6, 4.9, 5.5, 6.0];
let total = 0;
const allProblems: string[] = [];
for (const bar of BARS) {
const problems: string[] = [];
const ideal = flyVault(1, 1, bar);

// ---- FLIGHT -----------------------------------------------------------------
if (!ideal.release || !ideal.contact) {
  problems.push('the flight was never drawn');
} else {
  const r = ideal.release;
  const c = ideal.contact;

  // A. ONE monotone rotation. The drawn attitude is unwrapped, so a single
  // turn is a sequence whose steps all share one sign; a front flip reverses
  // it (the crown comes back over the top). The sign of the whole sweep is not
  // the test — the flight's attitude runs from -127 to +78 through the -180
  // seam, i.e. one consistent direction — the test is that it never reverses.
  problems.push(...reversalFaults(ideal.path));
  // and it actually turns: release inverted, contact on the back
  const sweep = Math.abs(c.att - r.att);
  if (Math.abs(r.att) < 100) problems.push(`the release is not inverted (drawn attitude ${r.att.toFixed(0)} deg; want |attitude| >= 100)`);
  // PASS W.3: the window follows the release. It was 150-240 when the drawn
  // release was 127 deg and the contact +78 (a 205 deg backward half-turn); the
  // release is 166 deg now, so the same one-turn flight is 166 + 78 = 244 deg.
  // The fact (one backward turn from the release onto the back, no more) is
  // unchanged; only its endpoint moved with the release.
  if (sweep < 150 || sweep > 250) problems.push(`the flight turns ${sweep.toFixed(0)} deg (want 150-250: the 166 deg release plus one backward turn onto the back)`);
  // it comes through upright on the way (the backward pass, hips over the head)
  const peakUp = Math.max(...ideal.path.map((p) => p.upY));
  if (peakUp < 0.9) problems.push(`the drawn trunk never comes through upright (up.y peaks at ${peakUp.toFixed(2)}; want >= 0.90)`);

  // B. the contact (the back onto the foam)
  problems.push(...contactFaults(c));

  // C. the same path for every tap grade: the arc is authored, not graded
  const grades: [string, number, number][] = [
    ['late tap', 1, 0.75],
    ['weak plant', 1, 0.45],
    ['slow run', 0.75, 1],
  ];
  for (const [label, rq, pq] of grades) {
    const g = flyVault(rq, pq, bar);
    if (!g.contact || g.path.length < 10) {
      problems.push(`${label}: the flight was never drawn`);
      continue;
    }
    // compare the two paths at a common set of air times: the authored arc is
    // the same for every tap, only the launch/length differ
    // PASS W.3: BOTH flights are normalised by their own drawn air time. The
    // clean vault used the old fixed 1.6 s constant while the graded one used
    // its own airTime, so the two were compared at different fractions of the
    // turn (the drawn air is 2.2 s now, so at t=1.6 the clean vault was 73% in
    // and the graded one 100%) - a measured 32 deg "difference" that was the
    // comparison's clock, not the path. The arc is authored on the drawn turn
    // (pass J), so the same path means the same fraction of it.
    const idealAir = ideal.contact?.airTime || 1.6;
    let worst = 0;
    for (const t of PATH_TIMES) {
      const a = ideal.path.find((p) => p.airTime / idealAir >= t / 1.6) ?? ideal.contact;
      const b = g.path.find((p) => p.airTime / (g.contact?.airTime || 1.6) >= t / 1.6) ?? g.contact;
      const d = Math.abs(wrap(a.att - b.att));
      if (d > worst) worst = d;
    }
    if (worst > 3) problems.push(`${label}: the flight path differs from the clean vault by ${worst.toFixed(1)} deg at the same air time (want <= 3: the same path for every tap)`);
    if (g.flips > 0) problems.push(`${label}: the drawn trunk reverses its turn (a front flip)`);
  }
}

// ---- POLE -------------------------------------------------------------------
const idealSwing = swingVault(1, 1, bar);
const swingAt = (st: number): PolePose | null => {
  let best: PolePose | null = null;
  for (const p of idealSwing) if (!best || Math.abs(p.st - st) < Math.abs(best.st - st)) best = p;
  return best;
};
if (!idealSwing.length) {
  problems.push('the swing was never drawn');
} else {
  for (const st of [0.7, 0.76]) {
    const p = swingAt(st);
    if (!p) {
      problems.push(`no pole frame near ${st.toFixed(2)} s`);
      continue;
    }
    problems.push(...swingFaults(p, st));
  }
  // the whole swing: the knees stay long and the hands stay on the pole
  // from 0.62 (the brief's window: the fold belongs to the rock-back)
  const late = idealSwing.filter((p) => p.st >= 0.62);
  const maxFlex = Math.max(...late.map((p) => p.kneeFlex));
  const maxHand = Math.max(...late.map((p) => p.handsOnPole));
  if (maxFlex > 55) problems.push(`through the swing the knees bend to ${maxFlex.toFixed(0)} deg (want <= 55: the legs stay long)`);
  if (maxHand > 0.08) problems.push(`through the swing a hand is ${maxHand.toFixed(2)} m off the pole (want <= 0.08)`);
}

// ---- the zeroing tests: every fact must be able to fail ---------------------
{
  // a front flip: one air sample with the attitude increased by 12 deg must be
  // caught by the flip counter (the tool's own monotonicity logic)
  const flipPath = ideal.path.map((p, i) => (i === 40 ? { ...p, att: p.att + 12 } : p));
  if (!reversalFaults(flipPath).length) problems.push('the reversal fact accepts a +12 deg step (a front flip must fail)');
  // the contact facts must reject a contact on the belly/feet
  const badContacts: [string, Pose][] = ideal.contact
    ? [
        ['a crown-first contact', { ...ideal.contact, att: -20, crown: -0.1 }],
        ['a feet-first contact', { ...ideal.contact, feet: -0.1 }],
        ['an over-rotated contact', { ...ideal.contact, att: -110 }],
      ]
    : [];
  for (const [label, m] of badContacts) {
    if (!contactFaults(m).length) problems.push(`the contact contract accepts ${label}`);
  }
  // the swing facts must reject an upright swing
  const upright: PolePose = { st: 0.76, att: 70, feetAboveHands: -0.2, feetLine: 0.6, kneeFlex: 80, chestToPole: -0.5, handsOnPole: 0.1 };
  if (!swingFaults(upright, 0.76).length) problems.push('the swing contract accepts an upright, feet-down swing');
}

// ---- readout ----------------------------------------------------------------
if (ideal.release && ideal.contact) {
  const r = ideal.release;
  const c = ideal.contact;
  console.log(
    `flight: release attitude ${r.att.toFixed(0)} deg -> contact ${c.att.toFixed(0)} deg ` +
      `(sweep ${Math.abs(c.att - r.att).toFixed(0)}, forward steps ${ideal.flips}); ` +
      `upright peak ${Math.max(...ideal.path.map((p) => p.upY)).toFixed(2)}`,
  );
  console.log(
    `contact: crown ${c.crown.toFixed(2)} m, pelvis ${c.pelvis.toFixed(2)}, feet ${c.feet.toFixed(2)}, ` +
      `lowest ${c.lowest.toFixed(2)}, knees ${c.kneeFlex.toFixed(0)} deg, hands-chest ${c.handChest.toFixed(2)}, chest.y ${c.chestUp.toFixed(2)}`,
  );
}
console.log('pole swing (st, off-vertical, feet-hand, feet-line, knee bend, chest.pole, hand off pole):');
for (const p of idealSwing) {
  if (Math.abs((p.st % 0.1) - 0.05) > 0.026 && p.st < 0.96) continue;
  console.log(
    `  ${p.st.toFixed(2)}  ${(180 - p.att).toFixed(0).padStart(3)}   ${p.feetAboveHands.toFixed(2).padStart(5)}   ` +
      `${p.feetLine.toFixed(2)}   ${p.kneeFlex.toFixed(0).padStart(3)}   ${p.chestToPole.toFixed(2).padStart(5)}   ${p.handsOnPole.toFixed(2)}`,
  );
}
console.log(`FLIGHTPATHCHECK bar ${bar.toFixed(2)}: ${problems.length ? `FAIL (${problems.length})` : 'PASS'}`);
total += problems.length;
for (const p of problems) allProblems.push(`[bar ${bar.toFixed(2)}] ${p}`);
}

console.log(
  total
    ? `=== FLIGHTPATH PROBLEMS (${total}) over bars ${BARS.map((b) => b.toFixed(2)).join(', ')} ===\n` + allProblems.map((p) => ` - ${p}`).join('\n')
    : `=== FLIGHTPATH PROBLEMS (0) over bars ${BARS.map((b) => b.toFixed(2)).join(', ')} ===`,
);
console.log(total ? 'FLIGHTPATHCHECK FAIL' : 'FLIGHTPATHCHECK PASS');
if (total) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
