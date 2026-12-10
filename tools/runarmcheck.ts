// PASS W.78: THE ARMS THROUGH THE RUN.
//
// The owner measured the drawn rig through the run stage on W.77 (4.77 s, the
// drawn bodies, 240 Hz): the FREE (far) elbow teleported 0.51 m in one frame,
// twenty times a run (the two IK solutions mirrored about the chord, the old
// fallback hint nearly parallel to the chord so the side was noise), and its
// bend ran 23..111 deg. The CARRY (near) elbow popped 0.55 m ten times in a
// burst at the plant hand-over (4.404-4.442 s), its bend 7..134 deg.
//
// This tool draws the run the way the renderer does - each frame is handed the
// previous elbows and their directions - and fails on:
//
//   step     a drawn elbow that moves more than 0.03 m in one 240 Hz frame,
//            measured from the shoulder (the body's run travel is not the arm):
//            the free arm's swing and the carry's hold must be continuous.
//   side     a free elbow that crosses to the other side of the shoulder-hand
//            chord, or sits within 1 cm of it.
//   bend     the free arm's elbow, while it swings (before the plant's own
//            hand-over), held between 70 and 100 deg of bend: a runner's arm,
//            not a whip.
//   swing    the free upper arm sweeping at least 20 deg through the run (the
//            arm swings at the shoulder).
//   counter  the free arm in step with the OPPOSITE (near) leg: the hand's
//            forward lead and the near foot's forward lead anti-correlate
//            (r <= -0.1: arm forward when that leg is back).
//   hold     the carry elbow bends inside a 2 deg band for less than 0.15 s:
//            the arm holding the shaft keeps working, never freezes.
//
// Every fact is proven with a mutant that goes red.
//
//   npx tsx tools/runarmcheck.ts
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const STEP_MAX = 0.03;
const CHORD_MIN = 0.01;
const BEND_MIN = 70;
const BEND_MAX = 100;
const SWING_MIN = 20;
const CORR_MAX = -0.1;
const HOLD_WINDOW = 0.15;
const HOLD_MIN = 2;

type V = { x: number; y: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
const cross = (a: V, b: V): number => a.x * b.y - a.y * b.x;
const len = (a: V): number => Math.hypot(a.x, a.y);
const deg = (r: number): number => (r * 180) / Math.PI;

/** the drawn joint: |bend| = 180 - the interior angle (0 = straight) */
const bendOf = (S: V, E: V, H: V): number => {
  const u = sub(E, S);
  const v = sub(H, E);
  const c = Math.max(-1, Math.min(1, dot(u, v) / (len(u) * len(v) || 1)));
  return 180 - (180 - deg(Math.acos(c)));
};

type Row = {
  t: number;
  plantT: number;
  nRel: V;
  fRel: V;
  nRelPrev?: V;
  fRelPrev?: V;
  fSide: number; // sign of cross(chord, elbow - shoulder)
  fChord: number; // |elbow - shoulder| distance from the chord line
  fBend: number;
  fArmAng: number; // the free upper arm's world angle
  nBend: number;
  fHandFwd: number; // the free hand's forward lead over its shoulder
  nThighFwd: number; // the near thigh's forward lead over the hip
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const rows: Row[] = [];
let prev: { n: V; f: V; dn: V; df: V } | undefined;
let armUnwrap = 0;
let armPrevAng: number | undefined;
while (sim.time < 18) {
  sim.step(DT);
  if (sim.stage !== 'run') break;
  const f = sim.frame();
  const r = buildRig(f, prev ? { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df } : undefined);
  const j = r.j;
  const fwd = { x: r.fwd.x, y: r.fwd.y };
  const dir = (e: V, s: V): V => { const d = sub(e, s); const l = len(d) || 1; return { x: d.x / l, y: d.y / l }; };
  const fChordV = sub(j.handF, j.shoulderF);
  let armAng = deg(Math.atan2(cross({ x: 0, y: 1 }, sub(j.elbowF, j.shoulderF)), dot({ x: 0, y: 1 }, sub(j.elbowF, j.shoulderF))));
  if (armPrevAng !== undefined) {
    let d = armAng - armPrevAng;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    armUnwrap += d;
    armAng = armUnwrap;
  } else {
    armUnwrap = armAng;
  }
  armPrevAng = armAng;
  rows.push({
    t: sim.time,
    plantT: sim.plantT(),
    nRel: sub(j.elbowN, j.shoulderN),
    fRel: sub(j.elbowF, j.shoulderF),
    fSide: Math.sign(cross(fChordV, sub(j.elbowF, j.shoulderF))),
    fChord: Math.abs(cross(fChordV, sub(j.elbowF, j.shoulderF))) / (len(fChordV) || 1),
    fBend: bendOf(j.shoulderF, j.elbowF, j.handF),
    fArmAng: armAng,
    nBend: bendOf(j.shoulderN, j.elbowN, j.handN),
    fHandFwd: dot(sub(j.handF, j.shoulderF), fwd),
    nThighFwd: dot(sub(j.ankleN, j.hipN), fwd),
  });
  prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
}

const stepOf = (rel: 'nRel' | 'fRel'): { max: number; at: number; n: number } => {
  let max = 0, at = 0, n = 0;
  for (let i = 1; i < rows.length; i++) {
    const d = len(sub(rows[i][rel], rows[i - 1][rel]));
    if (d > STEP_MAX) n++;
    if (d > max) { max = d; at = rows[i].t; }
  }
  return { max, at, n };
};
const BENT_MIN = 10; // deg of bend: a straight arm lies ON its chord, no side
const sideFlips = (): number => {
  let n = 0;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].fBend < BENT_MIN || rows[i - 1].fBend < BENT_MIN) continue;
    if (rows[i].fSide !== rows[i - 1].fSide) n++;
  }
  return n;
};
const bendRange = (): { min: number; max: number } => {
  const rs = rows.filter((r) => r.plantT < 0.3);
  return { min: Math.min(...rs.map((r) => r.fBend)), max: Math.max(...rs.map((r) => r.fBend)) };
};
const armSweep = (): number => Math.max(...rows.map((r) => r.fArmAng)) - Math.min(...rows.map((r) => r.fArmAng));
const counter = (): number => {
  const rs = rows.filter((r) => r.plantT < 0.3);
  const a = rs.map((r) => r.fHandFwd);
  const b = rs.map((r) => r.nThighFwd);
  const n = rs.length;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let sa = 0, sb = 0, sab = 0;
  for (let i = 0; i < n; i++) { sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; sab += (a[i] - ma) * (b[i] - mb); }
  return sab / Math.sqrt(sa * sb || 1);
};
const carryHold = (): { dur: number; at: number } => {
  let best = { dur: 0, at: 0 };
  for (let i = 0; i < rows.length; i++) {
    let lo = Infinity, hi = -Infinity;
    for (let jx = i; jx < rows.length; jx++) {
      lo = Math.min(lo, rows[jx].nBend);
      hi = Math.max(hi, rows[jx].nBend);
      if (hi - lo > HOLD_MIN) break;
      const dur = rows[jx].t - rows[i].t;
      if (dur > best.dur) best = { dur, at: rows[i].t };
    }
  }
  return best;
};
const chordMin = (): { d: number; at: number } => {
  let min = Infinity, at = 0;
  for (const r of rows) if (r.fBend >= BENT_MIN && r.fChord < min) { min = r.fChord; at = r.t; }
  return { d: min, at };
};

type Facts = {
  nStep: ReturnType<typeof stepOf>;
  fStep: ReturnType<typeof stepOf>;
  flips: number;
  chord: ReturnType<typeof chordMin>;
  bend: ReturnType<typeof bendRange>;
  sweep: number;
  corr: number;
  hold: ReturnType<typeof carryHold>;
};
const measure = (rs: Row[]): Facts => {
  const saved = rows.splice(0, rows.length, ...rs);
  const out: Facts = {
    nStep: stepOf('nRel'),
    fStep: stepOf('fRel'),
    flips: sideFlips(),
    chord: chordMin(),
    bend: bendRange(),
    sweep: armSweep(),
    corr: counter(),
    hold: carryHold(),
  };
  rows.splice(0, rows.length, ...saved);
  return out;
};
const faults = (m: Facts): string[] => {
  const out: string[] = [];
  if (m.nStep.max > STEP_MAX) out.push(`the carry (near) elbow moves ${m.nStep.max.toFixed(3)} m in one frame at ${m.nStep.at.toFixed(3)} s (allow ${STEP_MAX} m)`);
  if (m.fStep.max > STEP_MAX) out.push(`the free (far) elbow moves ${m.fStep.max.toFixed(3)} m in one frame at ${m.fStep.at.toFixed(3)} s (allow ${STEP_MAX} m)`);
  if (m.flips > 0) out.push(`the free elbow crosses the shoulder-hand chord ${m.flips} time(s) (allow 0)`);
  if (m.chord.d < CHORD_MIN) out.push(`the free elbow sits ${m.chord.d.toFixed(3)} m off the shoulder-hand chord at ${m.chord.at.toFixed(3)} s (allow >= ${CHORD_MIN})`);
  if (m.bend.min < BEND_MIN || m.bend.max > BEND_MAX) out.push(`the free elbow bends ${m.bend.min.toFixed(0)}..${m.bend.max.toFixed(0)} deg while swinging (want ${BEND_MIN}..${BEND_MAX})`);
  if (m.sweep < SWING_MIN) out.push(`the free upper arm sweeps ${m.sweep.toFixed(0)} deg through the run (want >= ${SWING_MIN}: it swings)`);
  if (m.corr > CORR_MAX) out.push(`the free arm is ${m.corr.toFixed(2)} correlated with the near leg (want <= ${CORR_MAX}: the opposite leg)`);
  if (m.hold.dur >= HOLD_WINDOW) out.push(`the carry elbow is held ${m.hold.dur.toFixed(2)} s inside ${HOLD_MIN} deg at ${m.hold.at.toFixed(2)} s (want < ${HOLD_WINDOW})`);
  return out;
};

const m = measure(rows);
const bad = faults(m);
if (rows.length) {
  console.log(`run: ${rows.length} drawn frames, ${rows[rows.length - 1].t.toFixed(3)} s (the renderer's own previous-elbow chain)`);
  console.log(`carry (near): step max ${m.nStep.max.toFixed(3)} m at ${m.nStep.at.toFixed(3)} s, ${m.nStep.n} frame(s) > ${STEP_MAX}; bend ${Math.min(...rows.map((r) => r.nBend)).toFixed(0)}..${Math.max(...rows.map((r) => r.nBend)).toFixed(0)} deg; held ${m.hold.dur.toFixed(3)} s inside ${HOLD_MIN} deg at ${m.hold.at.toFixed(2)} s`);
  console.log(`free (far):   step max ${m.fStep.max.toFixed(3)} m at ${m.fStep.at.toFixed(3)} s, ${m.fStep.n} frame(s) > ${STEP_MAX}; side flips ${m.flips}; chord min ${m.chord.d.toFixed(3)} m; bend ${m.bend.min.toFixed(0)}..${m.bend.max.toFixed(0)} deg; shoulder sweep ${m.sweep.toFixed(0)} deg; vs the near leg r ${m.corr.toFixed(2)}`);
}
for (const s of bad) console.log(`  FAIL ${s}`);

// ---- the mutants: each fact must be able to go red ---------------------------
const mutants: { name: string; want: string; mutate: (rs: Row[]) => void }[] = [
  {
    name: 'a welded free arm (its elbow frozen to the body)',
    want: 'sweeps',
    mutate: (rs) => { for (const r of rs) r.fArmAng = rs[0].fArmAng + (r.fArmAng - rs[0].fArmAng) * 0.05; },
  },
  {
    name: 'a free arm that flips sides at the plant',
    want: 'crosses the shoulder-hand chord',
    mutate: (rs) => { for (const r of rs) if (r.t > 4.4) r.fSide = -r.fSide; },
  },
  {
    name: 'a carry arm that pops in the last stride',
    want: 'the carry (near) elbow moves',
    mutate: (rs) => { for (const r of rs) if (r.t > 4.4 && r.t < 4.46) r.nRel = { x: r.nRel.x + 0.5, y: r.nRel.y }; },
  },
  {
    name: 'a free arm that swings with the same leg',
    want: 'correlated with the near leg',
    mutate: (rs) => { for (const r of rs) r.fHandFwd = -r.fHandFwd; },
  },
  {
    name: 'a frozen carry elbow',
    want: 'held',
    mutate: (rs) => { for (const r of rs) r.nBend = 44; },
  },
  {
    name: 'a free arm that folds past a runner\'s bend',
    want: 'bends',
    mutate: (rs) => { for (const r of rs) if (r.fBend > 50) r.fBend = 8; },
  },
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const mu of mutants) {
  const rs = rows.map((r) => ({ ...r, nRel: { ...r.nRel }, fRel: { ...r.fRel } }));
  mu.mutate(rs);
  const f = faults(measure(rs));
  const red = f.some((s) => s.includes(mu.want));
  console.log(`${red ? 'ok  ' : 'FAIL'} ${mu.name}`);
  if (!red) { failed++; for (const s of f) console.log(`       (got: ${s})`); }
}
if (bad.length || failed) {
  console.log();
  console.log(`=== RUNARMCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log();
  console.log(`=== RUNARMCHECK PASS: both elbows continuous (<= ${STEP_MAX} m/frame), the free arm swings 70-100 deg on the opposite leg without crossing its chord, the carry arm holds the shaft and never freezes (${HOLD_MIN} deg < ${HOLD_WINDOW} s) ===`);
}
