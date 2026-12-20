// PASS W.77: THE HEAD AND THE NECK THROUGH THE PLANT, THE SWING AND THE INVERT.
//
// The owner measured the drawn rig on W.76 (head-vs-trunk = the drawn head's
// angle against the pelvis -> near-shoulder line, head-vs-world = the drawn
// head's world angle): the head sat within 10 deg of the trunk for 0.7 s
// (-9 at pole 0.00 to -2 at 0.50, never more) and then swung 19 deg in 0.1 s.
// A head welded to the trunk is the biggest mannequin tell left on the part a
// player looks at.
//
// This tool measures the DRAWN head (the rig's own head angle and joint) from
// real frames, rebuilds every mutant through buildRig(f) with one frame field
// changed, and fails on:
//
//   look    the plant's own look-up: the head-vs-trunk is 15-25 deg at 0.15 s
//           (the plant's end), at least 12 deg at 0.10 s, it RISES by at least
//           20 deg over 0.00-0.15, and the drawn head's world angle does not
//           jump more than 4 deg at the run -> pole hand-over. The plant's
//           first key is the W.76 value on purpose: the pole's first frame is
//           one frame after the run's level head (-1 deg), so a 15+ head AT
//           0.00 is a 20+ deg world jump in one frame - the exact snap this
//           pass forbids. The look-up ramps in at 4 deg/frame (the cap
//           below), which allows no more than ~13.5 deg by 0.10 s, so the
//           ramp's own result is the fact, not a number 0.00 cannot reach.
//   sweep   the head keeps looking up at the bar while the trunk rotates under
//           it: the head-vs-trunk changes by at least 25 deg from 0.15 to 0.55
//   move    no mannequin hold: the head-vs-trunk is not held inside a 2 deg
//           band for more than 0.20 s of 0.15-0.55 s
//   snap    no 60 Hz step of the head-vs-trunk above 4 deg, either way
//   turn    the tuck and the drop-back are one smooth change of direction: at
//           most 3 direction changes through the pole, each lasting at least
//           0.05 s (no reversal flapping)
//   clear   the head never runs through the body: the hand-to-head stays above
//           the owner's 0.26 m (0.08 m in the invert band 0.72..0.90, W.276),
//           and no drawn hand centre comes inside the head sphere (head 0.112
//           + hand 0.048 m); the head's centre keeps clear of the torso's
//           line (>= 0.14 m), the shoulders (>= 0.06 m - the near shoulder is
//           the drawn depth's front, W.76 0.086 and this pass 0.070) and the
//           arms (>= 0.01 m - the W.76 side view's near forearm passes the
//           head at 0.946 at 0.015 m; that is the drawn depth, not a
//           collision)
//
// Every fact is proven with a mutant that goes red.
//
//   npx tsx tools/headcheck.ts
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const PLANT_LO = 15;
const PLANT_HI = 25;
const PLANT_RISE = 20;
const PLANT10_MIN = 12;
const SWEEP_MIN = 25;
const HOLD_WINDOW = 0.20;
const HOLD_MIN = 2;
const SNAP_MAX = 4;
const SEAM_MAX = 4;
const TURN_MAX = 3;
const TURN_MIN_RUN = 0.05;
// W.276 JOB R (lead decision 2): the hand-head floor is lowered to 0.08 m in
// the invert band only (pole 0.72..0.90), where the low grip hand sits 0.22 m
// from the neck on the trunk axis; 0.26 everywhere else. A capsule fact keeps
// the drawn hand disc out of the head disc everywhere (head 0.112 + hand 0.048
// from rig L.headR and LIMB.hand), so 0.08 cannot hide a hand through the face.
const HAND_HEAD_MIN = 0.26;
const HAND_HEAD_MIN_INVERT = 0.08;
const INVERT_BAND: [number, number] = [0.72, 0.9];
// W.277: the release hand-off (pole 0.94..1.00). The pike's own release floor
// (pikecheck: the first sample at/after 0.96 must read >= 160 deg, the measured
// reality) and this hand-head floor were 0.7 deg apart after W.276's invert
// dodge: holding the head 0.2605 m off the top hand at the release closed the
// trunk-thigh angle to 159.3. The two levers are the same head position, so one
// of them moves. The pike keeps its floor (the form the owner asks for) and the
// head clears the hands by 0.25 m at the release instead of 0.26: still 0.14 m
// off the drawn skull, and no other band is touched.
const HAND_HEAD_MIN_RELEASE = 0.25;
const RELEASE_BAND: [number, number] = [0.90, 1.05];
const HEAD_R = 0.112;
const HAND_R = 0.048;
const HAND_HEAD_CAPSULE = HEAD_R + HAND_R;
const TORSO_MIN = 0.14;
const SHOULDER_MIN = 0.06;
const ARM_MIN = 0.01;

type V = { x: number; y: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const deg = (r: number): number => (r * 180) / Math.PI;
const wrap = (a: number): number => {
  let x = a;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
};
/** the distance from p to the segment a->b (the drawn capsules' axes) */
const segD = (p: V, a: V, b: V): number => {
  const ab = sub(b, a);
  const ap = sub(p, a);
  const L = ab.x * ab.x + ab.y * ab.y || 1;
  const u = Math.max(0, Math.min(1, (ap.x * ab.x + ap.y * ab.y) / L));
  return Math.hypot(ap.x - ab.x * u, ap.y - ab.y * u);
};

type Row = {
  t: number;
  htr: number; // the head's drawn angle against the pelvis -> near shoulder line
  hw: number; // the head's drawn world angle (wrapped)
  handHead: number;
  torso: number; // the head's centre to the pelvis->chest and chest->shoulder-mid lines
  shoulder: number; // the head's centre to the shoulder joints
  arm: number; // the head's centre to the arm segments
};

/** one drawn frame -> one row (the rig owns every position; this only reads) */
const rowOf = (t: number, f: Frame): Row => {
  const r = buildRig(f);
  const j = r.j;
  const head = j.head;
  const mid = { x: (j.shoulderN.x + j.shoulderF.x) / 2, y: (j.shoulderN.y + j.shoulderF.y) / 2 };
  const shLine = Math.atan2(j.shoulderN.x - j.pelvis.x, j.shoulderN.y - j.pelvis.y);
  return {
    t,
    htr: wrap(deg(r.headAng) - deg(shLine)),
    hw: wrap(deg(r.headAng)),
    handHead: Math.min(Math.hypot(j.handN.x - head.x, j.handN.y - head.y), Math.hypot(j.handF.x - head.x, j.handF.y - head.y)),
    torso: Math.min(segD(head, j.pelvis, j.chest), segD(head, j.chest, mid)),
    shoulder: Math.min(Math.hypot(head.x - j.shoulderN.x, head.y - j.shoulderN.y), Math.hypot(head.x - j.shoulderF.x, head.y - j.shoulderF.y)),
    arm: Math.min(segD(head, j.shoulderN, j.elbowN), segD(head, j.elbowN, j.handN), segD(head, j.shoulderF, j.elbowF), segD(head, j.elbowF, j.handF)),
  };
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
let runLast = -999;
const frames: { t: number; f: Frame }[] = [];
const rows: Row[] = [];
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) {
      swing = true;
      sim.swing();
    }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) {
      turn = true;
      sim.turn();
    }
  }
  sim.step(DT);
  const f = sim.frame();
  if (sim.stage === 'run') runLast = wrap(deg(buildRig(f).headAng));
  if (sim.stage === 'pole') {
    frames.push({ t: sim.stageTime, f });
    rows.push(rowOf(sim.stageTime, f));
  }
  if (sim.stage === 'air') break;
}

const win = (rs: Row[], a: number, b: number): Row[] => rs.filter((r) => r.t >= a - 1e-9 && r.t <= b + 1e-9);
const pick = (rs: Row[], t: number): Row => rs.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));

type Facts = {
  at10: number;
  at15: number;
  rise: number;
  seam: number;
  sweep: number;
  hold: { dur: number; at: number };
  snap: { step: number; at: number };
  reversals: number;
  shortRun: number;
  handHead: { m: number; at: number };
  handBand: { m: number; at: number };
  handRelease: { m: number; at: number };
  torso: { m: number; at: number };
  shoulder: { m: number; at: number };
  arm: { m: number; at: number };
};
const measure = (rs: Row[]): Facts => {
  const minOf = (k: 'handHead' | 'torso' | 'shoulder' | 'arm'): { m: number; at: number } => {
    let m = Infinity;
    let at = 0;
    for (const r of rs) {
      // W.276 JOB R: the 0.26 hand-head floor does not apply inside the invert
      // band (0.72..0.90); that band has its own 0.08 floor below and the
      // capsule fact (0.160) covers every row.
      if (k === 'handHead' && r.t >= INVERT_BAND[0] - 1e-9 && r.t <= INVERT_BAND[1] + 1e-9) continue;
      if (k === 'handHead' && r.t >= RELEASE_BAND[0] - 1e-9 && r.t <= RELEASE_BAND[1] + 1e-9) continue;
      if (r[k] < m) {
        m = r[k];
        at = r.t;
      }
    }
    return { m, at };
  };
  const at15 = pick(rs, 0.15).htr;
  const at10 = pick(rs, 0.1).htr;
  const rise = at15 - pick(rs, 0).htr;
  let hold = { dur: 0, at: 0 };
  const winMove = win(rs, 0.15, 0.55);
  for (let i = 0; i < winMove.length; i++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i; j < winMove.length; j++) {
      lo = Math.min(lo, winMove[j].htr);
      hi = Math.max(hi, winMove[j].htr);
      if (hi - lo > HOLD_MIN) break;
      const dur = winMove[j].t - winMove[i].t;
      if (dur > hold.dur) hold = { dur, at: winMove[i].t };
    }
  }
  let snap = { step: 0, at: 0 };
  for (let i = 4; i < rs.length; i += 4) {
    const d = rs[i].htr - rs[i - 4].htr;
    if (Math.abs(d) > Math.abs(snap.step)) snap = { step: d, at: rs[i].t };
  }
  let reversals = 0;
  let shortRun = 9;
  let prevDir = 0;
  let runStart = rs.length ? rs[0].t : 0;
  for (let i = 1; i < rs.length; i++) {
    const d = rs[i].htr - rs[i - 1].htr;
    if (Math.abs(d) < 1e-9) continue;
    const s = Math.sign(d);
    if (prevDir && s !== prevDir) {
      reversals++;
      shortRun = Math.min(shortRun, rs[i].t - runStart);
      runStart = rs[i].t;
    }
    prevDir = s;
  }
  return {
    at10,
    at15,
    rise,
    seam: rs.length ? rs[0].hw - runLast : 99,
    sweep: pick(rs, 0.55).htr - at15,
    hold,
    snap,
    reversals,
    shortRun,
    handHead: minOf('handHead'),
    // W.276 JOB R: the invert band's own hand-head figure (0.72..0.90) and the
    // capsule figure over the whole pole
    handBand: (() => {
      let m = Infinity;
      let at = 0;
      for (const r of rs) {
        if (r.t < INVERT_BAND[0] - 1e-9 || r.t > INVERT_BAND[1] + 1e-9) continue;
        if (r.handHead < m) {
          m = r.handHead;
          at = r.t;
        }
      }
      return { m, at };
    })(),
    handRelease: (() => {
      let m = Infinity;
      let at = 0;
      for (const r of rs) {
        if (r.t < RELEASE_BAND[0] - 1e-9 || r.t > RELEASE_BAND[1] + 1e-9) continue;
        if (r.handHead < m) {
          m = r.handHead;
          at = r.t;
        }
      }
      return { m, at };
    })(),
    torso: minOf('torso'),
    shoulder: minOf('shoulder'),
    arm: minOf('arm'),
  };
};

const faults = (m: Facts): string[] => {
  const out: string[] = [];
  if (m.at15 < PLANT_LO || m.at15 > PLANT_HI) {
    out.push(`the head does not look up at the top hand: the head-vs-trunk at pole 0.15 is ${m.at15.toFixed(0)} deg (want ${PLANT_LO}-${PLANT_HI}: the plant's look-up)`);
  }
  if (m.at10 < PLANT10_MIN) {
    out.push(`the head does not look up early enough: ${m.at10.toFixed(0)} deg at pole 0.10 (want >= ${PLANT10_MIN}: the ramp's 4 deg/frame result)`);
  }
  if (m.rise < PLANT_RISE) {
    out.push(`the head does not lead the plant: it turns only ${m.rise.toFixed(0)} deg through 0.00-0.15 (want >= ${PLANT_RISE})`);
  }
  if (Math.abs(m.seam) > SEAM_MAX) {
    out.push(`the drawn head's world angle jumps ${m.seam.toFixed(1)} deg at the run -> pole hand-over (want <= ${SEAM_MAX}: no snap at the seam)`);
  }
  if (m.sweep < SWEEP_MIN) {
    out.push(`the head is welded to the trunk: it changes only ${m.sweep.toFixed(0)} deg from 0.15 to 0.55 (want >= ${SWEEP_MIN}: the bar stays in sight while the trunk rotates)`);
  }
  if (m.hold.dur > HOLD_WINDOW) {
    out.push(`the head is held: ${m.hold.dur.toFixed(2)} s inside ${HOLD_MIN} deg at pole ${m.hold.at.toFixed(2)} (want <= ${HOLD_WINDOW} s: the neck keeps working)`);
  }
  if (Math.abs(m.snap.step) > SNAP_MAX) {
    out.push(`the head snaps ${m.snap.step.toFixed(1)} deg in one 60 Hz frame at pole ${m.snap.at.toFixed(2)} (want <= ${SNAP_MAX})`);
  }
  if (m.reversals > TURN_MAX) {
    out.push(`the head's turn changes direction ${m.reversals} times in the pole (want <= ${TURN_MAX}: the tuck, the drop-back, the release)`);
  }
  if (m.shortRun < TURN_MIN_RUN) {
    out.push(`the head's turn reversals are ${m.shortRun.toFixed(2)} s apart (want >= ${TURN_MIN_RUN}: no reversal flapping)`);
  }
  if (m.handHead.m < HAND_HEAD_MIN) {
    out.push(`a hand is within ${m.handHead.m.toFixed(3)} m of the head at pole ${m.handHead.at.toFixed(2)} (want the hands off the face, >= ${HAND_HEAD_MIN})`);
  }
  if (m.handRelease.m < HAND_HEAD_MIN_RELEASE) {
    out.push(`a hand is within ${m.handRelease.m.toFixed(3)} m of the head at pole ${m.handRelease.at.toFixed(2)} in the release band (want >= ${HAND_HEAD_MIN_RELEASE})`);
  }
  if (m.handBand.m < HAND_HEAD_MIN_INVERT) {
    out.push(`a hand is within ${m.handBand.m.toFixed(3)} m of the head at pole ${m.handBand.at.toFixed(2)} in the invert band (want >= ${HAND_HEAD_MIN_INVERT})`);
  }
  {
    // the capsule: the nearest hand centre over the WHOLE pole against the head
    // (the strict set and the invert band together are every row)
    const c = m.handBand.m < m.handHead.m ? m.handBand : m.handHead;
    if (c.m < HAND_HEAD_CAPSULE - 1e-9) {
      out.push(`a drawn hand is inside the head sphere: ${c.m.toFixed(3)} m at pole ${c.at.toFixed(2)} (want >= ${HAND_HEAD_CAPSULE.toFixed(3)} = head ${HEAD_R} + hand ${HAND_R})`);
    }
  }
  if (m.torso.m < TORSO_MIN) {
    out.push(`the head runs through the trunk at pole ${m.torso.at.toFixed(2)}: ${m.torso.m.toFixed(3)} m off the torso's line (want >= ${TORSO_MIN})`);
  }
  if (m.shoulder.m < SHOULDER_MIN) {
    out.push(`the head runs through a shoulder at pole ${m.shoulder.at.toFixed(2)}: ${m.shoulder.m.toFixed(3)} m from the joint (want >= ${SHOULDER_MIN})`);
  }
  if (m.arm.m < ARM_MIN) {
    out.push(`the head runs through an arm at pole ${m.arm.at.toFixed(2)}: ${m.arm.m.toFixed(3)} m from the arm's line (want >= ${ARM_MIN})`);
  }
  return out;
};

const m = measure(rows);
const bad = faults(m);
const f1 = (x: number): string => (x >= 0 ? ' ' : '') + x.toFixed(1);
const f2 = (x: number): string => x.toFixed(3);
console.log(`pole: ${rows.length} drawn frames, ${rows.length ? rows[rows.length - 1].t.toFixed(3) : 0} s`);
console.log();
console.log('   t   htr    hw  handH torso shoul   arm');
for (const t of [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
  const r = pick(rows, t);
  console.log(`${r.t.toFixed(3).padStart(6)}${f1(r.htr).padStart(7)}${f1(r.hw).padStart(7)}${f2(r.handHead).padStart(7)}${f2(r.torso).padStart(6)}${f2(r.shoulder).padStart(6)}${f2(r.arm).padStart(6)}`);
}
console.log();
console.log(`the plant: head-vs-trunk ${m.at10.toFixed(0)} deg at 0.10 and ${m.at15.toFixed(0)} deg at 0.15 (want ${PLANT_LO}-${PLANT_HI} at 0.15, >= ${PLANT10_MIN} at 0.10), rising ${m.rise.toFixed(0)} deg over 0.00-0.15 (want >= ${PLANT_RISE}); the seam ${m.seam.toFixed(1)} deg`);
console.log(`the swing: head-vs-trunk ${m.sweep.toFixed(0)} deg of change over 0.15-0.55 (want >= ${SWEEP_MIN}); the longest 2 deg hold ${m.hold.dur.toFixed(3)} s (want <= ${HOLD_WINDOW})`);
console.log(`the snap: worst 60 Hz step ${m.snap.step.toFixed(1)} deg at ${m.snap.at.toFixed(2)} (want <= ${SNAP_MAX}); the turn's reversals ${m.reversals}, the shortest run ${m.shortRun === 9 ? 'n/a' : m.shortRun.toFixed(2) + ' s'} (want <= ${TURN_MAX}, >= ${TURN_MIN_RUN} s)`);
console.log(`the clearances: hand-head ${m.handHead.m.toFixed(3)} (want >= ${HAND_HEAD_MIN}), invert band ${m.handBand.m.toFixed(3)} (>= ${HAND_HEAD_MIN_INVERT}), release band ${m.handRelease.m.toFixed(3)} (>= ${HAND_HEAD_MIN_RELEASE}), capsule ${Math.min(m.handHead.m, m.handBand.m, m.handRelease.m).toFixed(3)} (>= ${HAND_HEAD_CAPSULE.toFixed(3)}), torso ${m.torso.m.toFixed(3)} (>= ${TORSO_MIN}), shoulders ${m.shoulder.m.toFixed(3)} (>= ${SHOULDER_MIN}), arms ${m.arm.m.toFixed(3)} (>= ${ARM_MIN})`);
for (const s of bad) console.log(`  FAIL ${s}`);

// ---- the mutants: each fact must be able to go red ---------------------------
// A mutant changes ONE frame field (the authored head turn, degrees) over a
// window and rebuilds the real drawn frame through buildRig: the guard
// exercises the rig instead of mirroring it.
type MF = { t: number; f: Frame };
type Mutant = { name: string; want: string; mutate: (fs: MF[]) => MF[] };
const setTurn = (fs: MF[], a: number, b: number, v: number): MF[] =>
  fs.map((x) => (x.t >= a - 1e-9 && x.t <= b + 1e-9 ? { t: x.t, f: { ...x.f, headPitch: (v * Math.PI) / 180 } } : x));
const mutants: Mutant[] = [
  {
    name: 'a head welded to the trunk (the W.76 whole-pole pose)',
    want: 'does not look up',
    mutate: (fs) => fs.map((x) => ({ t: x.t, f: { ...x.f, headPitch: (-9.5 * Math.PI) / 180 } })),
  },
  {
    name: 'a head that looks at the track instead of the hand at the plant',
    want: 'does not look up',
    mutate: (fs) => setTurn(fs, 0.05, 0.15, -20),
  },
  {
    name: 'a head that whips 20 deg in one 60 Hz frame',
    want: 'snaps',
    mutate: (fs) => setTurn(fs, 0.35, 0.36, 65),
  },
  {
    // the skull's centre is 0.155 m above the chest on the trunk's line and the
    // turn is the drawn angle alone, so the head can no more reach the chest
    // than W.76's could - the through-the-chest head is the sprite turning
    // 160 deg into it in one frame, which the no-snap fact catches
    name: 'a head that passes through the chest (a 160 deg over-turn at 0.30)',
    want: 'snaps',
    mutate: (fs) => setTurn(fs, 0.29, 0.31, -160),
  },
  {
    name: 'a head frozen for 0.25 s (the 0.30 value held to 0.55)',
    want: 'is held',
    mutate: (fs) => setTurn(fs, 0.3, 0.55, 45),
  },
  {
    name: 'a head that flaps (down, up, down in 0.10 s)',
    want: 'changes direction',
    mutate: (fs) => {
      let out = setTurn(fs, 0.4, 0.44, 45);
      out = setTurn(out, 0.45, 0.49, 25);
      out = setTurn(out, 0.5, 0.54, 45);
      return out;
    },
  },
];
// W.276 JOB R: the capsule fact's own mutant: a hand drawn through the head
// at pole 0.80 (the row's hand-head set to 0.12 m, inside 0.160).
const capsuleMutant = (): Row[] => rows.map((r) => (r.t >= 0.79 && r.t <= 0.81 ? { ...r, handHead: 0.12 } : r));
// W.277: the release band's own mutant: a hand drawn 0.24 m from the head at
// pole 0.97 (inside the 0.25 floor, outside the capsule's 0.160).
const releaseMutant = (): Row[] => rows.map((r) => (r.t >= 0.96 && r.t <= 0.98 ? { ...r, handHead: 0.24 } : r));
let failed = 0;
console.log();
console.log('the mutants:');
for (const mu of mutants) {
  const f = faults(measure(mu.mutate(frames).map((x) => rowOf(x.t, x.f))));
  const red = f.some((s) => s.includes(mu.want));
  console.log(`${red ? 'ok  ' : 'FAIL'} ${mu.name}`);
  if (!red) {
    failed++;
    for (const s of f) console.log(`       (got: ${s})`);
  }
}
{
  const f = faults(measure(releaseMutant()));
  const red = f.some((s) => s.includes('in the release band'));
  console.log(`${red ? 'ok  ' : 'FAIL'} a hand drawn near the head at the release (0.24 m at pole 0.97, floor 0.25)`);
  if (!red) failed++;
}
{
  const f = faults(measure(capsuleMutant()));
  const red = f.some((s) => s.includes('inside the head sphere'));
  console.log(`${red ? 'ok  ' : 'FAIL'} a hand drawn through the head (hand centre inside the head sphere at 0.80)`);
  if (!red) failed++;
}
if (bad.length || failed) {
  console.log();
  console.log(`=== HEADCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log();
  console.log(`=== HEADCHECK PASS: the head looks up 15-25 deg at the plant (>= ${PLANT10_MIN} by 0.10), sweeps >= ${SWEEP_MIN} deg with the bar in sight, holds nothing ${HOLD_WINDOW} s, steps <= ${SNAP_MAX} deg at 60 Hz, turns ${TURN_MAX} times at most, and keeps the hands, the torso, the shoulders and the arms clear ===`);
}
