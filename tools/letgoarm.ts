// PASS W.98: THE DRAWN BOTTOM ARM AFTER THE LET-GO.
//
// W.96 gave the drawn lower hand its let-go: at pole 0.733 the hand leaves the
// shaft and travels 0.50 m to the chest in 0.12 s. The arm that carries it used
// to stay on the plant's exact bones, so with the hand at the chest the chord is
// 0.49 m and the elbow sat folded at 77 deg for the rest of the plant and the
// swing - an idle arm, not one that has just pushed off the pole. W.98 draws the
// bottom arm's own push: the drawn bones take a 5.5 cm slack through the push
// and give it back as the swing pulls, so the elbow travels back down the chord
// (the shaft's line at the let-go) and the bend opens 124 -> 34 deg, then folds
// to 77 by the release. The hand stays exactly on W.96's seat path - only the
// elbow's reach moves.
//
// The facts, on the game's 60 Hz drawn rows (one row per tick, sim.tickDraw) through the RENDERER'S OWN CHAIN
// (`{n,f,dn,df}` - a bare buildRig(f) invents its own elbow side and has no
// history), from the let-go's first frame (pole 0.73) to the release:
//
//   1. bend: the drawn far elbow's interior angle stays inside a real arm's
//      range (>= 20 deg, <= 170 deg) - no fold, no lock
//   2. side: the drawn far elbow stays on the plant's side of its
//      shoulder-hand chord - the side it has on the frame before the let-go -
//      for the whole window, so a constant wrong side is caught too
//   3. steps: the drawn far elbow, hand and shoulder <= 0.10 m a 60 Hz frame
//      (seamarm's own anywhere limit; the hand's 0.051 m is W.96's seat path)
//   4. seat: the drawn far hand stays 0.000 m on W.96's seat path (the frame's
//      own handLow)
//
// Mutants (one per fact, applied only in the window, so each is a real drawn
// defect): the arm locked straight, the elbow mirrored across the chord, a
// 0.12 m elbow step, and the hand 0.02 m off its seat.
import { VaultSim, C } from '../src/sim';
import { buildRig, resetDrawLimit, L } from '../src/rig';

type Vec = { x: number; y: number };
const DT = 1 / 240;
/** the let-go's first frame: C.GRIP_CLOSE_START (0.72) + the 0.01 s lead */
const LET_GO = 0.73;
const BEND_MIN = 20;
const BEND_MAX = 170;
// W.274: one drawn row per 60 Hz tick; the step limit is the same speed bound
// as the old 1/240 s limit (x4).
const JOINT_STEP = 0.4;
const SEAT = 0.0005;

const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const d = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const dirOf = (a: Vec, b: Vec): Vec => {
  const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
};
/** the elbow's interior angle: 180 is a straight arm, 0 a fully folded one */
const interiorOf = (sh: Vec, el: Vec, ha: Vec): number => {
  const u = sub(sh, el);
  const v = sub(ha, el);
  const c = (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
};
/** the drawn elbow's signed distance from its shoulder-hand chord, in metres */
const sideOf = (sh: Vec, el: Vec, ha: Vec): number => {
  const c = sub(ha, sh);
  const l = Math.hypot(c.x, c.y) || 1;
  return (c.x * (el.y - sh.y) - c.y * (el.x - sh.x)) / l;
};

type Row = {
  t: number;
  st: string;
  stt: number;
  /** the drawn far arm */
  sh: Vec;
  el: Vec;
  ha: Vec;
  /** the frame's own seat target for the far hand */
  seat: Vec;
  side: number;
  interior: number;
};
type Run = { label: string; rows: Row[]; refSide: number };

// W.111: the tap times are OFFSETS from the ideal, resolved after sim.reset().
// reset() rescales C.SWING_IDEAL/C.TURN_IDEAL to the bar's own clock (0.4 ->
// 0.3594 at the default 4.9 bar plan), and a module-load copy froze the old
// values: the gate then swung 40 ms and turned 100 ms late and measured a
// busted vault (land 7.379, pelvis x 5.27) instead of the game's (8.000, 3.62).
type Attempt = { label: string; swingOff: number; turnOff: number; runQ: number; plantQ: number };
const ATTEMPTS: Attempt[] = [
  { label: 'ideal', swingOff: 0, turnOff: 0, runQ: 1, plantQ: 1 },
  { label: 'late tap', swingOff: 0, turnOff: 0.04, runQ: 1, plantQ: 0.8 },
  { label: 'weak', swingOff: 0.1, turnOff: 0.06, runQ: 0.8, plantQ: 0.8 },
  { label: 'default plant', swingOff: 0, turnOff: 0, runQ: 1, plantQ: 0.2 },
];

/** the renderer's own chain */
type Chain = { n: Vec; f: Vec; dn?: Vec; df?: Vec };

const walk = (a: Attempt): Run => {
  const sim = new VaultSim();
  sim.reset();
  resetDrawLimit();
  sim.tickDraw = true;
  sim.runQ = a.runQ;
  sim.plantQ = a.plantQ;
  sim.onStrideCycle = null;
  // the plan's own clock (reset() has just rescaled the ideals)
  const swingAt = C.SWING_IDEAL + a.swingOff;
  const turnAt = C.TURN_IDEAL + a.turnOff;
  let prev: Chain | undefined;
  let swung = false;
  let turned = false;
  let refSide = NaN;
  const rows: Row[] = [];
  let lastTick = -1;
  for (let guard = 0; guard < 60 * 240; guard++) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= swingAt) {
        swung = true;
        sim.swing();
      }
      if (!turned && sim.stageTime >= turnAt) {
        turned = true;
        sim.turn();
      }
    }
    // W.274: draw the canonical 60 Hz tick row only (one row per tick)
    const tk = Math.floor(sim.time * 60 + 1e-6);
    if (tk >= 1 && tk !== lastTick) {
      lastTick = tk;
      const f = sim.frame();
      const j = buildRig(f, prev).j;
      prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
      if (f.stage === 'pole' && f.phaseTime < LET_GO) {
        // the plant's side: the side of the last frame BEFORE the let-go
        refSide = sideOf(j.shoulderF, j.elbowF, j.handF);
      }
      if (f.stage === 'pole' && f.phaseTime >= LET_GO && f.handLow) {
        rows.push({
          t: f.time,
          st: f.stage,
          stt: f.phaseTime,
          sh: { ...j.shoulderF },
          el: { ...j.elbowF },
          ha: { ...j.handF },
          seat: { ...f.handLow },
          side: sideOf(j.shoulderF, j.elbowF, j.handF),
          interior: interiorOf(j.shoulderF, j.elbowF, j.handF),
        });
      }
    }
    if (sim.stage === 'done') break;
    sim.step(DT);
  }
  return { label: a.label, rows, refSide };
};

// ---- the facts --------------------------------------------------------------
type Fact = { key: string; ok: boolean; detail: string };

const measure = (runs: Run[]): Fact[] => {
  const facts: Fact[] = [];

  // 1. the bend stays inside a real arm's range
  let lo = 999;
  let hi = -999;
  let loAt = '';
  let hiAt = '';
  for (const r of runs) {
    for (const row of r.rows) {
      if (row.interior < lo) {
        lo = row.interior;
        loAt = `${r.label} at t ${row.t.toFixed(3)} (pole ${row.stt.toFixed(3)})`;
      }
      if (row.interior > hi) {
        hi = row.interior;
        hiAt = `${r.label} at t ${row.t.toFixed(3)} (pole ${row.stt.toFixed(3)})`;
      }
    }
  }
  facts.push({
    key: 'bend',
    ok: lo >= BEND_MIN && hi <= BEND_MAX,
    detail: `drawn far elbow interior ${lo.toFixed(1)}..${hi.toFixed(1)} deg (${loAt}; ${hiAt}); want ${BEND_MIN}..${BEND_MAX}`,
  });

  // 2. the elbow stays on the plant's side of its shoulder-hand chord
  let wrong = 0;
  let wrongAt = '';
  let noRef = '';
  for (const r of runs) {
    const want = Math.sign(r.refSide);
    if (!want) {
      noRef = r.label;
      continue;
    }
    for (const row of r.rows) {
      const s = Math.sign(row.side);
      if (s === 0 || s === want) continue;
      wrong++;
      if (!wrongAt) wrongAt = `${r.label} at t ${row.t.toFixed(3)} (pole ${row.stt.toFixed(3)}), side ${row.side.toFixed(3)} vs the plant's ${r.refSide.toFixed(3)}`;
    }
  }
  facts.push({
    key: 'side',
    ok: wrong === 0 && !noRef,
    detail: `${wrong} frames of the drawn far elbow on the wrong side of its chord${wrongAt ? ` (${wrongAt})` : ''}${noRef ? `; no pre-let-go reference in ${noRef}` : ''}; want 0`,
  });

  // 3. the drawn joints never step more than the existing limits
  let worstElbow = 0;
  let worstElbowAt = '';
  let worstGrip = 0;
  let worstGripAt = '';
  for (const r of runs) {
    for (let i = 1; i < r.rows.length; i++) {
      const a = r.rows[i - 1];
      const b = r.rows[i];
      const e = d(a.el, b.el);
      if (e > worstElbow) {
        worstElbow = e;
        worstElbowAt = `${r.label} at t ${b.t.toFixed(3)} (pole ${b.stt.toFixed(3)})`;
      }
      const g = Math.max(d(a.ha, b.ha), d(a.sh, b.sh));
      if (g > worstGrip) {
        worstGrip = g;
        worstGripAt = `${r.label} at t ${b.t.toFixed(3)} (pole ${b.stt.toFixed(3)})`;
      }
    }
  }
  facts.push({
    key: 'steps',
    ok: worstElbow <= JOINT_STEP && worstGrip <= JOINT_STEP,
    detail: `worst drawn far elbow step ${worstElbow.toFixed(3)} m a 60 Hz frame (${worstElbowAt}); hand/shoulder ${worstGrip.toFixed(3)} m (${worstGripAt}); want <= ${JOINT_STEP}`,
  });

  // 4. the hand stays on W.96's seat path
  let worstSeat = 0;
  let seatAt = '';
  for (const r of runs) {
    for (const row of r.rows) {
      const s = d(row.ha, row.seat);
      if (s > worstSeat) {
        worstSeat = s;
        seatAt = `${r.label} at t ${row.t.toFixed(3)} (pole ${row.stt.toFixed(3)})`;
      }
    }
  }
  facts.push({
    key: 'seat',
    ok: worstSeat <= SEAT,
    detail: `worst drawn far hand off W.96's seat path ${worstSeat.toFixed(4)} m (${seatAt}); want <= ${SEAT}`,
  });

  return facts;
};

// ---- the mutants ------------------------------------------------------------
// W.274: applied on the 60 Hz tick rows. The rig hook (setLetGoMutant) is
// overwritten by the 60 Hz governor's own arm solve, and its 0.12 m step is
// below the 60 Hz step limit (0.4 m). Each mutant keeps its defect on the tick
// rows, sized for the 60 Hz limits.
type Mut = { key: string; label: string; m: 'lock' | 'flip' | 'step' | 'hand' };
const MUTS: Mut[] = [
  { key: 'bend', label: 'the arm locked straight (interior 180)', m: 'lock' },
  { key: 'side', label: 'the elbow mirrored across its chord', m: 'flip' },
  { key: 'steps', label: 'a 0.48 m elbow step in one 60 Hz frame', m: 'step' },
  { key: 'seat', label: 'the hand 0.02 m off its seat', m: 'hand' },
];
const cloneRuns = (rs: Run[]): Run[] => rs.map((r) => ({ ...r, rows: r.rows.map((x) => ({ ...x, sh: { ...x.sh }, el: { ...x.el }, ha: { ...x.ha }, seat: { ...x.seat } })) }));
const applyMut = (m: Mut, rs: Run[]): Run[] => {
  const out = cloneRuns(rs);
  for (const r of out) {
    for (let i = 0; i < r.rows.length; i++) {
      const row = r.rows[i];
      if (m.m === 'lock') {
        const ux = row.ha.x - row.sh.x, uy = row.ha.y - row.sh.y;
        const l = Math.hypot(ux, uy) || 1;
        row.el = { x: row.sh.x + (ux / l) * L.upperArm, y: row.sh.y + (uy / l) * L.upperArm };
      } else if (m.m === 'flip') {
        const cx = row.ha.x - row.sh.x, cy = row.ha.y - row.sh.y;
        const l2 = cx * cx + cy * cy || 1;
        const t = ((row.el.x - row.sh.x) * cx + (row.el.y - row.sh.y) * cy) / l2;
        row.el = { x: 2 * (row.sh.x + cx * t) - row.el.x, y: 2 * (row.sh.y + cy * t) - row.el.y };
      } else if (m.m === 'step') {
        if (i === 3) row.el = { x: row.el.x + 0.48, y: row.el.y };
      } else if (m.m === 'hand') {
        row.ha = { x: row.ha.x, y: row.ha.y + 0.02 };
      }
      row.side = sideOf(row.sh, row.el, row.ha);
      row.interior = interiorOf(row.sh, row.el, row.ha);
    }
  }
  return out;
};

console.log('=== PASS W.98: THE DRAWN BOTTOM ARM AFTER THE LET-GO, EVERY 60 Hz DRAWN FRAME ===');
console.log(`  window: pole ${LET_GO} (the let-go's first frame) to the release; drawn through the renderer's {n,f,dn,df} chain`);

const runs = ATTEMPTS.map(walk);
for (const r of runs) {
  const first = r.rows[0];
  const last = r.rows[r.rows.length - 1];
  console.log(
    `  ${r.label.padEnd(14)} ${r.rows.length} rows, pole ${first ? first.stt.toFixed(3) : '-'}..${last ? last.stt.toFixed(3) : '-'}; ` +
      `interior ${Math.min(...r.rows.map((x) => x.interior)).toFixed(1)}..${Math.max(...r.rows.map((x) => x.interior)).toFixed(1)} deg`,
  );
}

const facts = measure(runs);
console.log('\n=== W.98 LET-GO ARM FACTS ===');
for (const f of facts) console.log(`  ${f.ok ? 'ok  ' : 'FAIL'} ${f.key.padEnd(6)} ${f.detail}`);

console.log('\n=== ZEROING MUTANTS ===');
const mres = MUTS.map((m) => {
  const mf = measure(applyMut(m, runs));
  const broken = mf.filter((f) => !f.ok);
  const broke = broken.map((f) => f.key);
  return {
    m,
    caught: broke.includes(m.key),
    why: '',
    broke,
    dbg: broken.map((f) => `${f.key}: ${f.detail.split(';')[0]}`).join(' | '),
  };
});
for (const r of mres) {
  const other = r.broke.filter((k) => k !== r.m.key);
  console.log(`  ${r.caught ? 'caught ' : 'ESCAPED'} ${r.m.label}${r.why ? `  (${r.why})` : ''}${other.length ? `  [also breaks: ${other.join(', ')}]` : ''}`);
  if (r.dbg) console.log(`          ${r.dbg}`);
}
console.log('');

const problems = [
  ...facts.filter((f) => !f.ok).map((f) => `${f.key}: ${f.detail}`),
  ...mres.filter((r) => !r.caught).map((r) => `mutant escaped: ${r.m.label}${r.why ? ` (${r.why})` : ''}`),
];
console.log(problems.length ? `\n=== LET-GO ARM PROBLEMS (${problems.length}) ===\n` + problems.map((p) => ` - ${p}`).join('\n') : '\n=== LET-GO ARM PROBLEMS (0) ===');
console.log(problems.length ? 'LETGOARM FAIL' : 'LETGOARM PASS');
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
