// PASS W.75: THE LEGS THROUGH THE ROCK-BACK AND THE SWING.
//
// The owner measured the drawn rig through the pole stage on W.74: the far
// (trail) leg's knee sat between 11 and 17 deg from pole 0.05 to 0.55 - a
// locked stick for half a second while the hips climbed 0.95 -> 2.28 m - and
// the near (take-off) knee sat on an exact 74 deg plateau from 0.25 to 0.55,
// the tell of a keyframe that never moved. By 0.65 both knees snap to 4 deg,
// which is right for the release and stays as it is.
//
// This tool measures the DRAWN knees (the rig's own joints, not the authored
// targets) through the swing and fails on:
//
//   hold     a knee held within 2 deg for more than 0.15 s of the swing. The
//            swing window is pole 0.05..0.60: the rock-back and the sweep,
//            before the release's own 4 deg hand-over (0.64) which the owner
//            asked to keep.
//   straight a leg whose knee stays under 25 deg for the whole swing: the pair
//            must bend, not hang as two straight sticks.
//   gap      the two knees' gap (their flexion difference) frozen: the gap
//            must move >= 5 deg across the swing and never hold inside 1 deg
//            for 0.15 s. The old pair froze at 57 deg for 0.22 s.
//   together the two knees must change TOGETHER: sampled every 0.05 s, of the
//            intervals where both knees move, at least 60% must move the same
//            direction (both closing or both opening). One leg swinging while
//            the other is parked is not a pair.
//
// Every fact is proven with a mutant that goes red.
//
//   npx tsx tools/swinglegscheck.ts
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const FROM = 0.05;
const TO = 0.6;
const WINDOW = 0.15;
const HOLD_MIN = 2;
const STRAIGHT_MIN = 25;
const GAP_RANGE_MIN = 5;
const GAP_WINDOW_MIN = 1;
const TOGETHER_MIN = 0.6;
const TOGETHER_STEP = 0.05;
const TOGETHER_MOVE = 0.15;

type Joint = { x: number; y: number };
type Row = { t: number; n: number; f: number };

const flex = (hip: Joint, kn: Joint, an: Joint): number => {
  const a = Math.atan2(an.y - kn.y, an.x - kn.x);
  const b = Math.atan2(hip.y - kn.y, hip.x - kn.x);
  let d = (Math.abs(a - b) * 180) / Math.PI;
  if (d > 180) d = 360 - d;
  return 180 - d;
};

// ---- the canonical vault: swing/turn at the IDEAL times, 240 Hz, the drawn body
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
    const f = sim.frame();
    const j = buildRig(f).j;
    rows.push({ t: sim.stageTime, n: flex(j.hipN, j.kneeN, j.ankleN), f: flex(j.hipF, j.kneeF, j.ankleF) });
  }
  if (sim.stage === 'air') break;
}

const gapOf = (r: Row): number => Math.abs(r.n - r.f);
/** the smallest range of a per-row value over any WINDOW-long complete slice */
const quietest = (rs: Row[], val: (r: Row) => number): { range: number; at: number } => {
  let worst = { range: Infinity, at: FROM };
  for (let i = 0; i < rs.length; i++) {
    // only complete windows: a window that runs past the swing is not a hold
    if (rs[i].t > TO - WINDOW + 1e-9) continue;
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i; j < rs.length && rs[j].t - rs[i].t <= WINDOW + 1e-9; j++) {
      lo = Math.min(lo, val(rs[j]));
      hi = Math.max(hi, val(rs[j]));
    }
    if (hi - lo < worst.range) worst = { range: hi - lo, at: rs[i].t };
  }
  return worst;
};
/** the 0.05 s samples of the swing */
const samples = (rs: Row[]): Row[] => {
  const out: Row[] = [];
  for (let t = FROM; t <= TO + 1e-9; t += TOGETHER_STEP) {
    const r = rs.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    out.push(r);
  }
  return out;
};

type Facts = { holdN: { range: number; at: number }; holdF: { range: number; at: number }; maxN: number; maxF: number; gapRange: number; gapQuiet: number; agree: number; moving: number };
const measure = (rs: Row[]): Facts => {
  const w = rs.filter((r) => r.t >= FROM - 1e-9 && r.t <= TO + 1e-9);
  const gaps = w.map(gapOf);
  const s = samples(w);
  let same = 0;
  let moving = 0;
  for (let i = 1; i < s.length; i++) {
    const dn = s[i].n - s[i - 1].n;
    const df = s[i].f - s[i - 1].f;
    if (Math.abs(dn) <= TOGETHER_MOVE || Math.abs(df) <= TOGETHER_MOVE) continue;
    moving++;
    if (dn * df > 0) same++;
  }
  return {
    holdN: quietest(w, (r) => r.n),
    holdF: quietest(w, (r) => r.f),
    maxN: Math.max(...w.map((r) => r.n)),
    maxF: Math.max(...w.map((r) => r.f)),
    gapRange: Math.max(...gaps) - Math.min(...gaps),
    gapQuiet: quietest(w, gapOf).range,
    agree: moving ? same / moving : 0,
    moving,
  };
};

const faults = (m: Facts): string[] => {
  const out: string[] = [];
  for (const [name, leg] of [['near', m.holdN], ['far', m.holdF]] as const) {
    if (leg.range < HOLD_MIN) {
      out.push(`the ${name} knee is held: it moves ${leg.range.toFixed(1)} deg inside a 0.15 s window at pole ${leg.at.toFixed(2)} (want >= ${HOLD_MIN} deg: the leg swings, it does not hold)`);
    }
  }
  if (m.maxN < STRAIGHT_MIN) out.push(`the near leg stays straight through the swing (knee peaks at ${m.maxN.toFixed(0)} deg; want >= ${STRAIGHT_MIN}: it bends with the swing)`);
  if (m.maxF < STRAIGHT_MIN) out.push(`the far leg stays straight through the swing (knee peaks at ${m.maxF.toFixed(0)} deg; want >= ${STRAIGHT_MIN}: it bends with the swing)`);
  if (m.gapRange < GAP_RANGE_MIN) {
    out.push(`the two knees' gap is frozen: it moves ${m.gapRange.toFixed(1)} deg across the swing (want >= ${GAP_RANGE_MIN}: the pair works together, one gap number is a parked keyframe)`);
  }
  if (m.gapQuiet < GAP_WINDOW_MIN) {
    out.push(`the two knees' gap holds inside ${m.gapQuiet.toFixed(1)} deg for 0.15 s of the swing (want >= ${GAP_WINDOW_MIN}: the gap changes with the swing)`);
  }
  if (m.moving < 3 || m.agree < TOGETHER_MIN) {
    out.push(`the knees do not change together: only ${(m.agree * 100).toFixed(0)}% of the ${m.moving} moving 0.05 s beats move the same way (want >= ${TOGETHER_MIN * 100}%)`);
  }
  return out;
};

const m = measure(rows);
const bad = faults(m);
if (rows.length) {
  console.log(`pole: ${rows.length} drawn frames, ${rows[rows.length - 1].t.toFixed(2)} s; swing ${FROM}..${TO}`);
  console.log();
  console.log('   t     nearKnee farKnee   gap');
  for (const w of [0.05, 0.13, 0.21, 0.3, 0.42, 0.5, 0.56, 0.6]) {
    const r = rows.reduce((a, b) => (Math.abs(b.t - w) < Math.abs(a.t - w) ? b : a));
    console.log(`  ${r.t.toFixed(3)}   ${r.n.toFixed(0).padStart(5)}   ${r.f.toFixed(0).padStart(5)}   ${gapOf(r).toFixed(0).padStart(4)}`);
  }
  console.log();
  console.log(`quietest 0.15 s: near ${m.holdN.range.toFixed(1)} deg at ${m.holdN.at.toFixed(2)}, far ${m.holdF.range.toFixed(1)} deg at ${m.holdF.at.toFixed(2)}`);
  console.log(`peak flexion: near ${m.maxN.toFixed(0)} deg, far ${m.maxF.toFixed(0)} deg`);
  console.log(`knee gap: range ${m.gapRange.toFixed(1)} deg, quietest 0.15 s ${m.gapQuiet.toFixed(1)} deg`);
  console.log(`together: ${(m.agree * 100).toFixed(0)}% of ${m.moving} moving 0.05 s beats`);
}
for (const s of bad) console.log(`  FAIL ${s}`);

// ---- the mutants: each fact must be able to go red ---------------------------
const clone = (): Row[] => rows.map((r) => ({ ...r }));
const at = (rs: Row[], a: number, b: number): Row[] => rs.filter((r) => r.t >= a - 1e-9 && r.t <= b + 1e-9);
type Mutant = { name: string; want: string; mutate: (rs: Row[]) => void };
const mutants: Mutant[] = [
  {
    name: 'the far knee parked on a plateau for 0.22 s',
    want: 'far knee is held',
    mutate: (rs) => {
      const first = at(rs, 0.3, 0.3)[0];
      for (const r of at(rs, 0.3, 0.52)) r.f = first.f;
    },
  },
  {
    name: 'both knees held at 0.15 rad (straight sticks)',
    want: 'stays straight',
    mutate: (rs) => {
      for (const r of at(rs, FROM, TO)) {
        r.n = 9;
        r.f = 9;
      }
    },
  },
  {
    name: 'the near knee copied from the far (a frozen gap)',
    want: 'gap is frozen',
    mutate: (rs) => {
      for (const r of at(rs, FROM, TO)) r.n = r.f;
    },
  },
  {
    name: 'the knees moving in opposite directions',
    want: 'do not change together',
    mutate: (rs) => {
      for (const r of at(rs, FROM, TO)) r.n = 80 - r.f;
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
  console.log(`=== SWINGLEGSCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log();
  console.log(`=== SWINGLEGSCHECK PASS: no knee held within ${HOLD_MIN} deg for more than ${WINDOW} s of the swing, both knees bend (>= ${STRAIGHT_MIN} deg), the pair's gap moves >= ${GAP_RANGE_MIN} deg and never freezes, and the knees change together (>= ${TOGETHER_MIN * 100}% of the moving 0.05 s beats) ===`);
}
