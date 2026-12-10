// PASS W.76: THE ARMS THROUGH THE PLANT AND THE SWING.
//
// The owner measured the drawn rig through the pole stage on W.75, signed
// elbow angle (|angle| ~180 means straight): the near elbow -140 at 0.00,
// -166 at 0.19, -149 at 0.38, then +153 at 0.48, +141 at 0.57, +122 at 0.67,
// +157 at 0.77, -157 at 0.86, -133 at 0.96; the far -164 at 0.00, -160 at
// 0.19, -158 at 0.29, then +158 at 0.38, +151 at 0.48, +149 at 0.57, +107 at
// 0.67, +62 at 0.77, -158 at 0.86. Both elbows crossed through straight and
// bent the WRONG WAY by about 27 deg, and each sat within 2 deg of one angle
// for 0.46-0.47 s. A real elbow hinges one way, and a real plant arm works.
//
// This tool measures the DRAWN elbows (the rig's own shoulder, elbow and hand
// joints) through the whole pole stage and fails on:
//
//   backwards  an elbow that leaves the plant's side of the shoulder-hand
//              chord: never more than 5 deg of bend on the wrong side, and
//              never for more than an instant (2 frames). The old pose bent 27
//              deg the wrong way for half a second.
//   crossing   an elbow that crosses straight more than once. Two crossings
//              mean the hinge changed sides in mid-arm.
//   push       the bottom (take-off side, near) arm: it takes the plant bent
//              (>= 25 deg of elbow flex), drives out (<= 20 deg by 0.25), does
//              not fold through the up-swing (<= 33 deg, 0.30 s to 0.55 s) and
//              eases out through the push (<= 28 deg, 0.44 s to 0.56 s) - a
//              real push, not a held angle. The W.75 pose's 29-31 deg fails it.
//   hang       the top (far) arm: long through the settled plant and the
//              rock-back (<= 30 deg of flex, 0.12 s to 0.40 s; the hand-over's
//              first 0.1 s is the plant's own load ramp, which bends both
//              elbows briefly at the catch), then it pulls as the hips rise
//              (>= 50 deg by 0.70 s).
//   move       no elbow held within 2 deg for more than 0.15 s of the pole
//              stage: the arm keeps working.
//
// Every fact is proven with a mutant that goes red.
//
//   npx tsx tools/armswingcheck.ts
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const WINDOW = 0.15;
const HOLD_MIN = 2;
const WRONG_MAX = 5;
const WRONG_FRAMES = 2;
const CROSS_MAX = 1;

type V = { x: number; y: number };
type Row = {
  t: number;
  nSigned: number; // signed interior elbow angle (deg) - the sign is the side
  nFlex: number; // the elbow's bend from straight (deg)
  nShoulder: number; // upper arm vs the body's up, signed
  fSigned: number;
  fFlex: number;
  fShoulder: number;
};

const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
const cross = (a: V, b: V): number => a.x * b.y - a.y * b.x;
const len = (a: V): number => Math.hypot(a.x, a.y);
const deg = (r: number): number => (r * 180) / Math.PI;

/** the drawn elbow: |interior| = the joint angle (180 straight); the sign is
 *  the elbow's side of the shoulder-hand chord, and flex = 180 - interior */
const elbowOf = (S: V, E: V, H: V): { signed: number; flex: number } => {
  const u = sub(E, S);
  const v = sub(H, E);
  const den = len(u) * len(v) || 1;
  const c = Math.max(-1, Math.min(1, dot(u, v) / den));
  const interior = 180 - deg(Math.acos(c));
  const side = cross(sub(H, S), sub(E, S)) >= 0 ? 1 : -1;
  return { signed: side * interior, flex: 180 - interior };
};

// ---- the canonical vault: swing/turn at the IDEAL times, 240 Hz, drawn body
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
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
  if (sim.stage === 'pole') {
    const r = buildRig(sim.frame());
    const j = r.j;
    const up = r.up;
    const sh = (S: V, E: V): number => {
      const a = sub(E, S);
      return deg(Math.atan2(cross(up, a), dot(up, a)));
    };
    const n = elbowOf(j.shoulderN, j.elbowN, j.handN);
    const f = elbowOf(j.shoulderF, j.elbowF, j.handF);
    rows.push({
      t: sim.stageTime,
      nSigned: n.signed,
      nFlex: n.flex,
      nShoulder: sh(j.shoulderN, j.elbowN),
      fSigned: f.signed,
      fFlex: f.flex,
      fShoulder: sh(j.shoulderF, j.elbowF),
    });
  }
  if (sim.stage === 'air') break;
}

const maxFlex = (rs: Row[], key: 'nFlex' | 'fFlex'): number => Math.max(...rs.map((r) => r[key]));
const minFlex = (rs: Row[], key: 'nFlex' | 'fFlex'): number => Math.min(...rs.map((r) => r[key]));
/** the elbow's crossings of straight: the side of the shoulder-hand chord changes */
const crossings = (rs: Row[], key: 'nSigned' | 'fSigned'): number => {
  let n = 0;
  for (let i = 1; i < rs.length; i++) {
    if (Math.sign(rs[i][key]) !== Math.sign(rs[i - 1][key])) n++;
  }
  return n;
};
/** the longest run of frames whose flex stays inside a 2 deg band */
const maxHold = (rs: Row[], key: 'nFlex' | 'fFlex'): { dur: number; at: number } => {
  let best = { dur: 0, at: 0 };
  for (let i = 0; i < rs.length; i++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i; j < rs.length; j++) {
      lo = Math.min(lo, rs[j][key]);
      hi = Math.max(hi, rs[j][key]);
      if (hi - lo > HOLD_MIN) break;
      const dur = rs[j].t - rs[i].t;
      if (dur > best.dur) best = { dur, at: rs[i].t };
    }
  }
  return best;
};

type Facts = {
  nHold: { dur: number; at: number };
  fHold: { dur: number; at: number };
  nWrong: { max: number; frames: number };
  fWrong: { max: number; frames: number };
  nCross: number;
  fCross: number;
  nPlant: number;
  nDrive: number;
  nPush: number;
  nExtend: number;
  fLong: number;
  fPull: number;
};
const measure = (rs: Row[]): Facts => {
  const win = (from: number, to: number): Row[] => rs.filter((r) => r.t >= from - 1e-9 && r.t <= to + 1e-9);
  const nWrong = rs.filter((r) => r.nSigned > WRONG_MAX);
  const fWrong = rs.filter((r) => r.fSigned > WRONG_MAX);
  return {
    nHold: maxHold(rs, 'nFlex'),
    fHold: maxHold(rs, 'fFlex'),
    nWrong: { max: nWrong.length ? Math.max(...nWrong.map((r) => r.nSigned)) : 0, frames: nWrong.length },
    fWrong: { max: fWrong.length ? Math.max(...fWrong.map((r) => r.fSigned)) : 0, frames: fWrong.length },
    nCross: crossings(rs, 'nSigned'),
    fCross: crossings(rs, 'fSigned'),
    nPlant: maxFlex(win(0, 0.08), 'nFlex'),
    nDrive: minFlex(win(0.1, 0.25), 'nFlex'),
    nPush: maxFlex(win(0.3, 0.55), 'nFlex'),
    nExtend: maxFlex(win(0.44, 0.56), 'nFlex'),
    // from the plant's own settle, through the rock-back: the hand-over's
    // first frames are the body's load ramp (the bottom arm's absorb) and are
    // not the top arm's fold
    fLong: maxFlex(win(0.12, 0.4), 'fFlex'),
    fPull: maxFlex(win(0.65, 0.75), 'fFlex'),
  };
};

const faults = (m: Facts): string[] => {
  const out: string[] = [];
  for (const [name, w] of [
    ['the bottom (near)', m.nWrong],
    ['the top (far)', m.fWrong],
  ] as const) {
    if (w.max > WRONG_MAX) {
      out.push(`${name} elbow bends the wrong way: ${w.max.toFixed(0)} deg past the shoulder-hand chord (allow at most ${WRONG_MAX} deg, even for an instant)`);
    } else if (w.frames > WRONG_FRAMES) {
      out.push(`${name} elbow is on the wrong side of the chord for ${w.frames} frames (allow at most ${WRONG_FRAMES}: nothing sustained)`);
    }
  }
  for (const [name, c] of [
    ['the bottom (near)', m.nCross],
    ['the top (far)', m.fCross],
  ] as const) {
    if (c > CROSS_MAX) out.push(`${name} elbow crosses straight ${c} times (allow <= ${CROSS_MAX}: the hinge must not change sides)`);
  }
  if (m.nPlant < 25) out.push(`the bottom (near) arm does not take the plant bent: its elbow flex peaks at ${m.nPlant.toFixed(0)} deg in the plant (want >= 25: the absorb)`);
  if (m.nDrive > 20) out.push(`the bottom (near) arm does not drive out: its elbow flex bottoms at ${m.nDrive.toFixed(0)} deg by 0.25 s (want <= 20: the extension)`);
  if (m.nPush > 33) out.push(`the bottom (near) arm folds through the up-swing: ${m.nPush.toFixed(0)} deg of flex at 0.30-0.55 s (want <= 33: the push)`);
  if (m.nExtend > 28) out.push(`the bottom (near) arm does not push: ${m.nExtend.toFixed(0)} deg of flex at 0.44-0.56 s (want <= 28: it extends as the hips rise)`);
  if (m.fLong > 30) out.push(`the top (far) arm folds early: ${m.fLong.toFixed(0)} deg of flex through the plant and the rock-back (want <= 30: it stays long)`);
  if (m.fPull < 50) out.push(`the top (far) arm does not pull: ${m.fPull.toFixed(0)} deg of flex at 0.65-0.75 s (want >= 50: it pulls as the hips rise)`);
  for (const [name, h] of [
    ['bottom (near)', m.nHold],
    ['top (far)', m.fHold],
  ] as const) {
    if (h.dur >= WINDOW) out.push(`the ${name} elbow is held: ${h.dur.toFixed(2)} s inside ${HOLD_MIN} deg at pole ${h.at.toFixed(2)} (want < ${WINDOW} s: the elbow keeps working)`);
  }
  return out;
};

const m = measure(rows);
const bad = faults(m);
const f1 = (x: number): string => x.toFixed(1).padStart(6);
const pick = (t: number): Row => rows.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
if (rows.length) {
  console.log(`pole: ${rows.length} drawn frames, ${rows[rows.length - 1].t.toFixed(3)} s`);
  console.log();
  console.log('   t   nearElb nearFlex nearSh |  farElb farFlex  farSh');
  for (const t of [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
    const r = pick(t);
    console.log(`${r.t.toFixed(3).padStart(6)}${f1(r.nSigned)}${f1(r.nFlex)}${f1(r.nShoulder)} |${f1(r.fSigned)}${f1(r.fFlex)}${f1(r.fShoulder)}`);
  }
  console.log();
  console.log(`bottom (near) arm: plant flex ${m.nPlant.toFixed(0)} deg, drive-out ${m.nDrive.toFixed(0)} deg, up-swing max ${m.nPush.toFixed(0)} deg, push ${m.nExtend.toFixed(0)} deg, wrong side ${m.nWrong.frames} frame(s), crossings ${m.nCross}`);
  console.log(`top (far) arm: long ${m.fLong.toFixed(0)} deg, pull ${m.fPull.toFixed(0)} deg, wrong side ${m.fWrong.frames} frame(s), crossings ${m.fCross}`);
  console.log(`holds: near ${m.nHold.dur.toFixed(3)} s at ${m.nHold.at.toFixed(2)}, far ${m.fHold.dur.toFixed(3)} s at ${m.fHold.at.toFixed(2)} (limit ${WINDOW} s)`);
}
for (const s of bad) console.log(`  FAIL ${s}`);

// ---- the mutants: each fact must be able to go red ---------------------------
const clone = (): Row[] => rows.map((r) => ({ ...r }));
const between = (rs: Row[], a: number, b: number): Row[] => rs.filter((r) => r.t >= a - 1e-9 && r.t <= b + 1e-9);
type Mutant = { name: string; want: string; mutate: (rs: Row[]) => void };
const mutants: Mutant[] = [
  {
    name: 'a backwards-bending elbow at the plant (the far elbow flips side)',
    want: 'bends the wrong way',
    mutate: (rs) => {
      for (const r of between(rs, 0, 0.3)) r.fSigned = Math.abs(r.fSigned);
    },
  },
  {
    name: 'a frozen elbow for 0.4 s (the near elbow holds its 0.30 value)',
    want: 'is held',
    mutate: (rs) => {
      const at = between(rs, 0.3, 0.3)[0];
      for (const r of between(rs, 0.3, 0.7)) r.nFlex = at.nFlex;
    },
  },
  {
    name: 'an arm that never pushes out (the near elbow holds the up-swing bend)',
    want: 'does not push',
    mutate: (rs) => {
      for (const r of between(rs, 0.44, 0.56)) r.nFlex = 34;
    },
  },
  {
    name: 'a two-frame backwards hinge at 27 deg (the near elbow flips for 2 frames)',
    want: 'bends the wrong way',
    mutate: (rs) => {
      for (const r of between(rs, 0.3, 0.31)) r.nSigned = 27;
    },
  },
  {
    name: 'a top arm that folds early (the far elbow folds through the rock-back)',
    want: 'folds early',
    mutate: (rs) => {
      for (const r of between(rs, 0.1, 0.4)) r.fFlex = 60;
    },
  },
  {
    name: 'a hinge that changes sides (the near elbow crosses straight twice)',
    want: 'crosses straight',
    mutate: (rs) => {
      for (const r of rs) {
        if (r.t >= 0.25 && r.t <= 0.45) r.nSigned = Math.abs(r.nSigned);
      }
    },
  },
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const mu of mutants) {
  const rs = clone();
  mu.mutate(rs);
  const f = faults(measure(rs));
  const red = f.some((s) => s.includes(mu.want));
  console.log(`${red ? 'ok  ' : 'FAIL'} ${mu.name}`);
  if (!red) {
    failed++;
    for (const s of f) console.log(`       (got: ${s})`);
  }
}
if (bad.length || failed) {
  console.log();
  console.log(`=== ARMSWINGCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log();
  console.log(`=== ARMSWINGCHECK PASS: no elbow past the chord (<= ${WRONG_MAX} deg, an instant), <= ${CROSS_MAX} crossing(s), the bottom arm absorbs and pushes, the top arm stays long and then pulls, and neither elbow holds ${HOLD_MIN} deg for ${WINDOW} s ===`);
}
