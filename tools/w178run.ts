// W.178: THE RUN'S STRIDE AUDIT. One row per stride for the last four strides
// before the plant, then the owner's seven gates as prints, not claims.
//
// The chain is the renderer's: the sim at 60 Hz, the rig built with the
// persistent elbow state (the same object the game passes), so every number is
// the drawn pose.
//
// Columns (per stride of the NEAR leg, strike to strike):
//   ahead     the drawn ankle's x minus the drawn hip's x on the strike frame, m
//   contact   the stance's drawn length, s (and frames)
//   hip       the pelvis's lowest / highest drawn height, m, and the phase of
//             the highest (0 = the strike, 0.5 = mid-stance of the stride)
//   thighX    the swing thigh's angle from vertical at the front-side crossover
//             (the frame the thigh passes the hip's vertical going forward), deg
//   kneeX     the swing knee's angle at that crossover, deg
//   toeOff    the trailing thigh's angle on the last planted frame, deg
//   heelSeat  the closest the swing ankle comes to the pelvis, m
//   elbow     the drawn elbow angle's range over the stride, deg (both arms)
//   hand      the top hand's height range over the stride, m
//   lean      the drawn trunk's angle off vertical, deg (mean over the stride)
//   head      the drawn head's world angle range over the stride, deg
//   armSwing  the near upper arm's angle off the trunk, range, deg, and its
//             correlation with the near thigh (-1 = opposite phase)
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

type V = { x: number; y: number };
const DEG = 180 / Math.PI;
const DT = 1 / 60;

const angleAt = (a: V, b: V, c: V): number => {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const d = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / d))) * DEG;
};
const thigh = (hip: V, knee: V): number => Math.atan2(knee.x - hip.x, hip.y - knee.y) * DEG;
const dirOf = (a: V, b: V): V => {
  const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  return { x: (a.x - b.x) / d, y: (a.y - b.y) / d };
};

interface Row {
  t: number;
  planted: boolean;
  hip: V;
  pelvis: V;
  chest: V;
  head: V;
  kneeN: V;
  ankleN: V;
  kneeF: V;
  ankleF: V;
  hipN: V;
  hipF: V;
  shN: V;
  shF: V;
  elN: V;
  elF: V;
  haN: V;
  haF: V;
  headAng: number;
  footN: { x: number; y: number; planted?: boolean };
  footF: { x: number; y: number; planted?: boolean };
  hipX: number;
}

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let prev: { n: V; f: V; dn: V; df: V } | undefined;
const rows: Row[] = [];
for (let i = 0; i < 60 * 12 && sim.stage === 'run'; i++) {
  const f = sim.frame();
  const r = buildRig(f, prev);
  prev = { n: r.j.elbowN, f: r.j.elbowF, dn: dirOf(r.j.elbowN, r.j.shoulderN), df: dirOf(r.j.elbowF, r.j.shoulderF) };
  rows.push({
    t: sim.stageTime,
    planted: !!f.footNear?.planted,
    hip: r.j.pelvis,
    pelvis: r.j.pelvis,
    chest: r.j.chest,
    head: r.j.head,
    kneeN: r.j.kneeN,
    ankleN: r.j.ankleN,
    kneeF: r.j.kneeF,
    ankleF: r.j.ankleF,
    hipN: r.j.hipN,
    hipF: r.j.hipF,
    shN: r.j.shoulderN,
    shF: r.j.shoulderF,
    elN: r.j.elbowN,
    elF: r.j.elbowF,
    haN: r.j.handN,
    haF: r.j.handF,
    headAng: r.headAng,
    footN: f.footNear ?? { x: 0, y: 0 },
    footF: f.footFar ?? { x: 0, y: 0 },
    hipX: sim.hipX,
  });
  sim.step(DT);
}

// ---- the contact's own clock, at the sim's 240 Hz ----------------------
// The 60 Hz frames sample the stance; the ground contact's duration is the
// planted span itself, read at the sim's own step.
const sim2 = new VaultSim();
sim2.reset();
sim2.runQ = 1;
sim2.plantQ = 1;
const spans: { t0: number; t1: number }[] = [];
let open = -1;
for (let i = 0; i < 240 * 12 && sim2.stage === 'run'; i++) {
  const p = !!sim2.frame().footNear?.planted;
  if (p && open < 0) open = sim2.stageTime;
  if (!p && open >= 0) {
    spans.push({ t0: open, t1: sim2.stageTime });
    open = -1;
  }
  sim2.step(1 / 240);
}
const spanAt = (t: number): number => {
  let best = spans[0];
  for (const s of spans) if (Math.abs(s.t0 - t) < Math.abs(best.t0 - t)) best = s;
  return best ? best.t1 - best.t0 : 0;
};

// ---- the strides: the near leg's strikes --------------------------------
const strikes: number[] = [];
for (let i = 1; i < rows.length; i++) if (rows[i].planted && !rows[i - 1].planted) strikes.push(i);
const strideRows: { a: number; b: number }[] = [];
for (let i = 0; i + 1 < strikes.length; i++) strideRows.push({ a: strikes[i], b: strikes[i + 1] });


const mean = (xs: number[]): number => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const corr = (xs: number[], ys: number[]): number => {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
};

interface Stride {
  t: number;
  ahead: number;
  contact: number;
  contactFrames: number;
  hipLo: number;
  hipHi: number;
  hipPeakPhase: number;
  thighX: number;
  kneeX: number;
  kneeHi: number;
  thighRange: number;
  shinUnder: number;
  toeOff: number;
  heelSeat: number;
  elbowLo: number;
  elbowHi: number;
  handLo: number;
  handHi: number;
  lean: number;
  headLo: number;
  headHi: number;
  armLo: number;
  armHi: number;
  armCorr: number;
  slide: number;
  backThigh: number;
  length: number;
}

const strides: Stride[] = [];
for (const { a, b } of strideRows) {
  const seg = rows.slice(a, b + 1);
  const st = rows[a];
  const ahead = st.ankleN.x - st.hipN.x;
  // the stance's own frames: from the strike to the last planted frame
  let last = a;
  while (last + 1 < rows.length && rows[last + 1].planted) last++;
  const contactFrames = last - a + 1;
  const contact = spanAt(st.t);
  const stance = rows.slice(a, last + 1);
  // the hip's oscillation over the WHOLE stride (the owner's "over a stride")
  const hips = seg.map((r) => r.pelvis.y);
  const hipLo = Math.min(...hips);
  const hipHi = Math.max(...hips);
  // where the stance's own peak sits: 0 = the strike, 0.5 = mid-stance
  const stanceHips = stance.map((r) => r.pelvis.y);
  const hipPeakPhase = (stanceHips.indexOf(Math.max(...stanceHips)) + 0.5) / Math.max(1, stance.length);
  // the swing: the frames after the stance to the next strike
  const swing = rows.slice(last + 1, b + 1);
  let thighX = NaN;
  let kneeX = NaN;
  let shinUnder = NaN;
  for (let i = 1; i < swing.length; i++) {
    const t0 = thigh(swing[i - 1].hipN, swing[i - 1].kneeN);
    const t1 = thigh(swing[i].hipN, swing[i].kneeN);
    if (t0 < 0 && t1 >= 0) {
      thighX = t1;
      kneeX = angleAt(swing[i].hipN, swing[i].kneeN, swing[i].ankleN);
      shinUnder = swing[i].kneeN.y - swing[i].ankleN.y;
      break;
    }
  }
  // the toe-off is the FIRST swing frame (the foot has just left the track);
  // the last planted frame is one 60 Hz step earlier and still on the stance
  const toeOff = swing.length ? thigh(swing[0].hipN, swing[0].kneeN) : thigh(rows[last].hipN, rows[last].kneeN);
  const heelSeat = Math.min(...swing.map((r) => Math.hypot(r.ankleN.x - r.pelvis.x, r.ankleN.y - r.pelvis.y)));
  const elbows = seg.flatMap((r) => [angleAt(r.shN, r.elN, r.haN), angleAt(r.shF, r.elF, r.haF)]);
  const handY = seg.map((r) => r.haN.y);
  const leans = seg.map((r) => Math.abs(Math.atan2(r.chest.x - r.pelvis.x, r.chest.y - r.pelvis.y)) * DEG);
  const heads = seg.map((r) => r.headAng * DEG);
  const armAng = seg.map((r) => Math.atan2(r.elN.x - r.shN.x, r.shN.y - r.elN.y) * DEG - Math.atan2(r.chest.x - r.pelvis.x, r.chest.y - r.pelvis.y) * DEG);
  const legAng = seg.map((r) => thigh(r.hipN, r.kneeN));
  // the planted foot's own slide: the drawn ankle's x over the stance
  const slide = Math.max(...stance.map((r) => Math.abs(r.ankleN.x - stance[0].ankleN.x)));
  // the thigh's most-backward angle between the toe-off and the recovery
  const backThigh = Math.min(...swing.slice(1).map((r) => thigh(r.hipN, r.kneeN)));
  strides.push({
    t: st.t,
    ahead,
    contact,
    contactFrames,
    hipLo,
    hipHi,
    hipPeakPhase,
    thighX,
    kneeX,
    kneeHi: Math.max(...swing.map((r) => r.kneeN.y)),
    thighRange: swing.length ? Math.max(...swing.map((r) => thigh(r.hipN, r.kneeN))) - Math.min(...swing.map((r) => thigh(r.hipN, r.kneeN))) : 0,
    shinUnder,
    toeOff,
    heelSeat,
    elbowLo: Math.min(...elbows),
    elbowHi: Math.max(...elbows),
    handLo: Math.min(...handY),
    handHi: Math.max(...handY),
    lean: mean(leans),
    headLo: Math.min(...heads),
    headHi: Math.max(...heads),
    armLo: Math.min(...armAng),
    armHi: Math.max(...armAng),
    armCorr: corr(armAng, legAng),
    slide,
    backThigh,
    length: rows[b].hipX - rows[a].hipX,
  });
}

const f2 = (x: number): string => (Number.isFinite(x) ? x.toFixed(2) : '  - ');
const f3 = (x: number): string => (Number.isFinite(x) ? x.toFixed(3) : '  -  ');

console.log('=== W.178 THE RUN: THE LAST FOUR STRIDES (drawn, 60 Hz) ===');
console.log('  stride   t     ahead  contact  hip lo/hi  peak@  thighX kneeX  shin  toeOff heelSeat  elbow     hand      lean  head    armSwing');
const L4 = strides.slice(-4);
for (const s of L4) {
  console.log(
    `  ${String(strides.indexOf(s) + 1).padStart(6)} ${f2(s.t)}  ${f3(s.ahead)}  ${f2(s.contact)}s ${String(s.contactFrames).padStart(2)}f  ${f3(s.hipLo)}/${f3(s.hipHi)} ${f2(s.hipPeakPhase)}  ${f2(s.thighX)}  ${f2(s.kneeX)}  ${f3(s.shinUnder)}  ${f2(s.toeOff)}  ${f3(s.heelSeat)}  ${f2(s.elbowLo)}-${f2(s.elbowHi)}  ${f3(s.handLo)}-${f3(s.handHi)}  ${f2(s.lean)}  ${f2(s.headLo)}-${f2(s.headHi)}  ${f2(s.armLo)}-${f2(s.armHi)} r${f2(s.armCorr)}`,
  );
}

const all = strides;
const gates: [string, boolean, string][] = [];
const notes: [string, string][] = [];
const g = (name: string, ok: boolean, detail: string): void => {
  gates.push([name, ok, detail]);
};

// 1. front-side mechanics
const cross = L4.filter((s) => Number.isFinite(s.thighX));
g(
  '1a swing knee 90-110 at the crossover',
  cross.length > 0 && cross.every((s) => s.kneeX >= 90 && s.kneeX <= 110),
  cross.map((s) => `${s.kneeX.toFixed(1)}`).join(' '),
);
g(
  '1b the shin hangs under the knee at the crossover (drop >= 0.10 m)',
  cross.length > 0 && cross.every((s) => s.shinUnder >= 0.1),
  cross.map((s) => `${s.shinUnder.toFixed(3)}`).join(' '),
);
g(
  '1c touchdown foot <= 0.12 m ahead of the hip, never behind',
  L4.every((s) => s.ahead >= 0 && s.ahead <= 0.12),
  L4.map((s) => `${s.ahead.toFixed(3)}`).join(' '),
);
// 1d (W.179): the swing knee drives to 1.00-1.10 m and the thigh sweeps 70 deg+
g(
  '1d the swing knee reaches 1.00-1.10 m, the thigh sweeps >= 70 deg',
  L4.every((s) => s.kneeHi >= 1.0 && s.kneeHi <= 1.1 && s.thighRange >= 70),
  L4.map((s) => `${s.kneeHi.toFixed(2)} m/${s.thighRange.toFixed(0)} deg`).join(' '),
);
// 2. no backward thigh rotation, heel to the seat
g(
  '2a the thigh never rotates back past its toe-off angle',
  L4.every((s) => s.backThigh >= s.toeOff - 0.5),
  L4.map((s) => `${s.toeOff.toFixed(1)}->${s.backThigh.toFixed(1)}`).join(' '),
);
g(
  '2b heel recovers to 0.18-0.30 m of the seat',
  L4.every((s) => s.heelSeat >= 0.18 && s.heelSeat <= 0.30),
  L4.map((s) => `${s.heelSeat.toFixed(3)}`).join(' '),
);
// 3. contact
g(
  '3a contact 0.07-0.11 s',
  L4.every((s) => s.contact >= 0.07 && s.contact <= 0.11),
  L4.map((s) => `${s.contact.toFixed(3)}`).join(' '),
);
g(
  '3b the planted foot slides <= 0.01 m',
  L4.every((s) => s.slide <= 0.01),
  L4.map((s) => `${s.slide.toFixed(4)}`).join(' '),
);
// 4. hip
g(
  '4a hip peak-to-peak 0.04-0.09 m',
  L4.every((s) => s.hipHi - s.hipLo >= 0.04 && s.hipHi - s.hipLo <= 0.09),
  L4.map((s) => `${(s.hipHi - s.hipLo).toFixed(3)}`).join(' '),
);
g(
  '4b the hip is highest at mid-stance (phase 0.35-0.65)',
  L4.every((s) => s.hipPeakPhase >= 0.35 && s.hipPeakPhase <= 0.65),
  L4.map((s) => `${s.hipPeakPhase.toFixed(2)}`).join(' '),
);
// 5. arms
// W.179 (settled, state/decisions.md): 5a and 5c are DROPPED. Both hands carry
// the pole at the fixed 0.380 pair, so the hand is the arm's end: the elbow's
// band is the carry's own 92-110 (kept, printed) and the upper arm cannot swing
// 25-40 deg. The old gates measured a two-arm sprint that this carry forbids.
notes.push(['5a dropped, the elbow band kept', L4.map((s) => `${s.elbowLo.toFixed(0)}-${s.elbowHi.toFixed(0)}`).join(' ') + ' deg (the band is 92-110)']);
g(
  '5b hands travel between hip and chin height',
  L4.every((s) => s.handLo >= 0.85 && s.handHi <= 1.55),
  L4.map((s) => `${s.handLo.toFixed(2)}-${s.handHi.toFixed(2)}`).join(' '),
);
notes.push(['5c dropped, the arms cannot swing', L4.map((s) => `${(s.armHi - s.armLo).toFixed(0)} deg r${s.armCorr.toFixed(2)}`).join(' ') + ' (the two-hand carry)']);
// 6. trunk and head
g(
  '6a trunk lean 3-8 deg at the plant approach',
  L4.every((s) => s.lean >= 3 && s.lean <= 8),
  L4.map((s) => `${s.lean.toFixed(1)}`).join(' '),
);
g(
  '6b the head angle bobs <= 3 deg',
  L4.every((s) => s.headHi - s.headLo <= 3),
  L4.map((s) => `${(s.headHi - s.headLo).toFixed(1)}`).join(' '),
);
// 7. the last two strides shorten, the hands rise before the box
const n = all.length;
const shorten = n >= 3 && all[n - 1].length < all[n - 3].length && all[n - 2].length < all[n - 3].length;
g('7a the last two strides shorten', shorten, n >= 3 ? `${all[n - 3].length.toFixed(2)} -> ${all[n - 2].length.toFixed(2)} -> ${all[n - 1].length.toFixed(2)}` : 'few strides');
const lastT = rows[rows.length - 1].t;
const rise = rows.filter((r) => r.t > lastT - 0.45).map((r) => r.haN.y);
const riseOk = rise.length > 3 && rise[rise.length - 1] > rise[0] + 0.05;
g('7b the hands rise into the carry before the plant', riseOk, rise.length > 3 ? `${rise[0].toFixed(2)} -> ${rise[rise.length - 1].toFixed(2)} m` : 'short');

console.log('\n=== THE GATES ===');
let bad = 0;
for (const [name, ok, detail] of gates) {
  if (!ok) bad++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
}

// ---- Part 3: the almost-Mondo facts at the plant ------------------------
const end = rows[rows.length - 1];
const lastStrike = strikes[strikes.length - 1];
const st = rows[lastStrike];
const freeArmUp = rows.slice(Math.max(0, lastStrike - 8), lastStrike + 1).map((r) => r.haF.y);
console.log('\n=== PART 3: THE PLANT\'S LAST STRIDE ===');
console.log(`  the free (far) hand at the last strike: ${st.haF.y.toFixed(3)} m, its last 0.13 s ${freeArmUp[0].toFixed(3)} -> ${freeArmUp[freeArmUp.length - 1].toFixed(3)} (rising = still swinging up)`);
console.log(`  the takeoff foot at the last strike: ${(st.ankleN.x - st.hipN.x).toFixed(3)} m ahead of the hip (under = <= 0.12)`);
console.log(`  the hip at the last strike: ${end.hipX.toFixed(3)} m, the box at ${C.BOX_X.toFixed(3)} m, the tip ${end.footN ? '' : ''}${(end.hipX - C.BOX_X).toFixed(3)} m short of the box`);
for (const [k, v] of notes) console.log(`  note ${String(k).padEnd(34)} ${v}`);
console.log(`\n=== W178RUN ${bad === 0 ? 'PASS' : `FAIL: ${bad} gate(s)`} ===`);
process.exit(bad === 0 ? 0 : 1);
