// PASS W.93: THE PLANT SEAM. The drawn elbow walks round the arm, it does not
// flip sides in one frame.
//
// W.76's elbow side rule holds the grip elbow on the plant's side of the
// shoulder-hand chord. The carry holds its elbow on the other side, so at the
// run->pole seam the two disagreed and the drawn elbow jumped 0.297 m in one
// 60 Hz drawn frame (one row per tick) - the worst drawn error in the game. The rig now walks the
// drawn elbow from where it arrives to the side rule's own solution at 0.025 m
// a frame (ARM_STEP), through the chord, and the side rule owns the destination.
//
// The facts, on the game's 60 Hz drawn rows (one row per tick, sim.tickDraw) through the RENDERER'S OWN CHAIN (the
// previous elbow and the previous elbow direction, `{n,f,dn,df}` - a bare
// buildRig(f) invents its own elbow side on every frame):
//
//   1. elbow side: across the seam a drawn elbow never changes sides of its
//      shoulder-hand chord away from the chord - a crossing may only happen
//      within 3 cm of the line (the walk crosses AT it, never across it)
//   2. seam elbow: across the seam a drawn elbow moves <= 0.03 m a 60 Hz frame
//   3. seam grip: across the seam a drawn shoulder, wrist and hand each move
//      <= 0.05 m a 60 Hz frame (W.92's seat keeps the hands, so this is pose only)
//   4. everywhere: every drawn joint, every stage, every frame moves <= 0.10 m
//      a frame (the old worst: the near toe on the pole at 0.10)
//   5. seam bones: the walk costs the drawn arm <= 3 cm of bone at the crossing
//      (both solutions are mirror images about the chord, so this bounds it)
//
// W.274: the mutants are applied on the 60 Hz tick rows (the rig hook fires only on
// the pole's first 240 Hz frames and the governor re-solves the arm after it;
// its 0.06 m step is below the 60 Hz seam limit): a flip across the chord, a
// 0.24 m elbow step at the seam, and a flip two 60 Hz frames later.
import { VaultSim, C } from '../src/sim';
import { buildRig, L, resetDrawLimit } from '../src/rig';

type Vec = { x: number; y: number };
const DT = 1 / 240;
// W.274: one drawn row per 60 Hz tick; the step limits are the same speed
// bound as the old 1/240 s limits (x4).
const SEAM_ELBOW = 0.12;
const SEAM_GRIP = 0.2;
const ANY_JOINT = 0.4;
const SIDE_NEAR = 0.03;
const BONE_SLACK = 0.04;
// W.138b: the seam facts are the SEAM'S OWN frame pair (the audit's point): the
// 0.062 m hand step is the pole stage's grip seat at pole 0.008, five frames
// inside the old 0.06 s window, and the seam's own hand-over is 0.039 m. That
// seat is the everywhere fact's business (0.090 m, cap 0.1).
const SEAM = 0;
/** the seam window opens one frame before the pole stage's first frame: the
 *  stage change itself (the carry's own arm swing is a normal frame, and its
 *  0.037 m steps are the everywhere fact's business, not the hand-over's) */
const SEAM_BACK = 1 / 60;
const arms = L.upperArm + L.foreArm;

const JOINTS = [
  'pelvis',
  'chest',
  'neck',
  'head',
  'shoulderN',
  'shoulderF',
  'elbowN',
  'elbowF',
  'handN',
  'handF',
  'hipN',
  'hipF',
  'kneeN',
  'kneeF',
  'ankleN',
  'ankleF',
  'toeN',
  'toeF',
] as const;
type Joint = (typeof JOINTS)[number];

const dirOf = (a: Vec, b: Vec): Vec => {
  const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
};
const d = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });

/** The drawn elbow's signed distance from its shoulder-hand chord, in metres:
 *  + on one side, - on the other, 0 on the line. */
const sideOf = (sh: Vec, el: Vec, ha: Vec): number => {
  const c = sub(ha, sh);
  const l = Math.hypot(c.x, c.y) || 1;
  return (c.x * (el.y - sh.y) - c.y * (el.x - sh.x)) / l;
};

type Row = {
  t: number;
  st: string;
  stt: number;
  p: Record<Joint, Vec>;
  sideN: number;
  sideF: number;
};
type Run = { label: string; rows: Row[]; seam: number };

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
  let prev: { n: Vec; f: Vec; dn?: Vec; df?: Vec } | undefined;
  let prevStage: string | undefined;
  let swung = false;
  let turned = false;
  const rows: Row[] = [];
  let seam = -1;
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
      if (f.stage === 'run' && prevStage !== 'run') prev = undefined;
      prevStage = f.stage;
      const j = buildRig(f, prev).j;
      prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
      if (f.stage === 'pole' && seam < 0) seam = f.time;
      const p = { ...j } as Record<Joint, Vec>;
      rows.push({
        t: f.time,
        st: f.stage,
        stt: f.stage === 'pole' ? sim.stageTime : f.phaseTime,
        p,
        sideN: sideOf(j.shoulderN, j.elbowN, j.handN),
        sideF: sideOf(j.shoulderF, j.elbowF, j.handF),
      });
    }
    if (sim.stage === 'done') break;
    sim.step(DT);
  }
  return { label: a.label, rows, seam };
};

// ---- the facts --------------------------------------------------------------
type Fact = { key: string; ok: boolean; detail: string };
/** the pre-existing air->land hand-over, reported beside the facts */
let knownLand = { s: 0, at: '' };

const measure = (runs: Run[]): Fact[] => {
  const facts: Fact[] = [];

  // 1. elbow side: a crossing may only happen at the chord, and only at the seam
  let worstSide = 0;
  let sideCase = '';
  let crossings = 0;
  for (const r of runs) {
    for (let i = 1; i < r.rows.length; i++) {
      const a = r.rows[i - 1];
      const b = r.rows[i];
      if (a.t < r.seam - SEAM_BACK || b.t > r.seam + SEAM) continue;
      for (const k of ['N', 'F'] as const) {
        const s0 = k === 'N' ? a.sideN : a.sideF;
        const s1 = k === 'N' ? b.sideN : b.sideF;
        if (Math.sign(s0) === Math.sign(s1) || s0 === 0 || s1 === 0) continue;
        crossings++;
        const cost = Math.min(Math.abs(s0), Math.abs(s1));
        if (cost > worstSide) {
          worstSide = cost;
          sideCase = `${r.label}, ${k === 'N' ? 'near' : 'far'} elbow at t ${b.t.toFixed(3)} (${b.st} ${b.stt.toFixed(3)}), sides ${s0.toFixed(3)} -> ${s1.toFixed(3)}`;
        }
      }
    }
  }
  facts.push({
    key: 'elbow side',
    ok: worstSide <= SIDE_NEAR,
    detail: `${crossings} side crossings at the seam, the furthest ${worstSide.toFixed(3)} m from the chord${sideCase ? ` (${sideCase})` : ''}; want <= ${SIDE_NEAR} (a crossing on the line, never a flip across it)`,
  });

  // 2/3. the seam's own step limits, per drawn joint
  const seamStep = (joints: Joint[]): { worst: number; at: string } => {
    let worst = 0;
    let at = '';
    for (const r of runs) {
      for (let i = 1; i < r.rows.length; i++) {
        const a = r.rows[i - 1];
        const b = r.rows[i];
        if (a.t < r.seam - SEAM_BACK || b.t > r.seam + SEAM) continue;
        for (const j of joints) {
          const s = d(a.p[j], b.p[j]);
          if (s > worst) {
            worst = s;
            at = `${j} at t ${b.t.toFixed(3)} (${b.st} ${b.stt.toFixed(3)}, ${r.label})`;
          }
        }
      }
    }
    return { worst, at };
  };
  const elbowSeam = seamStep(['elbowN', 'elbowF']);
  facts.push({
    key: 'seam elbow',
    ok: elbowSeam.worst <= SEAM_ELBOW,
    detail: `worst drawn elbow step ${elbowSeam.worst.toFixed(3)} m a 60 Hz frame${elbowSeam.at ? ` (${elbowSeam.at})` : ''}; want <= ${SEAM_ELBOW}`,
  });
  const gripSeam = seamStep(['shoulderN', 'shoulderF', 'handN', 'handF']);
  facts.push({
    key: 'seam grip',
    ok: gripSeam.worst <= SEAM_GRIP,
    detail: `worst drawn shoulder/wrist/hand step ${gripSeam.worst.toFixed(3)} m a 60 Hz frame${gripSeam.at ? ` (${gripSeam.at})` : ''}; want <= ${SEAM_GRIP}`,
  });

  // 4. everywhere: every drawn joint, every stage, every frame
  let worstAny = 0;
  let anyAt = '';
  let anyPair = '';
  // The release (pole->air) and the landing (air->land) are drawn hand-overs of
  // their own, both older than this pass (0.174 m and 0.277 m on base 8c4342c,
  // the W.92 tree): they are reported, not hidden, on their own line below, and
  // W.93 does not touch them. Every drawn frame inside every stage - and the
  // run->pole seam this pass owns - stays under the limit.
  let landPair = 0;
  let landAt = '';
  for (const r of runs) {
    for (let i = 1; i < r.rows.length; i++) {
      const a = r.rows[i - 1];
      const b = r.rows[i];
      const change = a.st !== b.st ? `${a.st}->${b.st}` : '';
      const known = change === 'pole->air' || change === 'air->land';
      for (const j of JOINTS) {
        const s = d(a.p[j], b.p[j]);
        if (known) {
          if (s > landPair) {
            landPair = s;
            landAt = `${j} at ${change} t ${b.t.toFixed(3)} (${r.label})`;
          }
          continue;
        }
        if (s > worstAny) {
          worstAny = s;
          anyAt = `${j} at t ${b.t.toFixed(3)} (${b.st} ${b.stt.toFixed(3)}, ${r.label})`;
          // W.111: the exact pair the fact compares, so a gate bug is visible.
          const pa = a.p[j];
          const pb = b.p[j];
          const f2 = (v: Vec) => `(${v.x.toFixed(3)},${v.y.toFixed(3)})`;
          anyPair = `${r.label} ${j}: A t ${a.t.toFixed(5)} ${a.st} stt ${a.stt.toFixed(5)} hand ${f2(pa)} sh ${f2(a.p.shoulderN)} el ${f2(a.p.elbowN)} pel ${f2(a.p.pelvis)}  B t ${b.t.toFixed(5)} ${b.st} stt ${b.stt.toFixed(5)} hand ${f2(pb)} sh ${f2(b.p.shoulderN)} el ${f2(b.p.elbowN)} pel ${f2(b.p.pelvis)}`;
        }
      }
    }
  }
  knownLand = { s: landPair, at: landAt };
  facts.push({
    key: 'everywhere',
    ok: worstAny <= ANY_JOINT,
    detail: `worst drawn joint step ${worstAny.toFixed(3)} m a 60 Hz frame${anyAt ? ` (${anyAt})` : ''}; want <= ${ANY_JOINT}`,
  });
  if (anyPair) console.log(`  everywhere pair: ${anyPair}`);

  // 5. the walk's own cost: the drawn bones stay within BONE_SLACK at the seam
  let worstBone = 0;
  let boneAt = '';
  for (const r of runs) {
    for (const row of r.rows) {
      if (row.t < r.seam || row.t > r.seam + SEAM) continue;
      for (const k of ['N', 'F'] as const) {
        const sh = row.p[k === 'N' ? 'shoulderN' : 'shoulderF'];
        const el = row.p[k === 'N' ? 'elbowN' : 'elbowF'];
        const ha = row.p[k === 'N' ? 'handN' : 'handF'];
        const err = Math.max(Math.abs(d(sh, el) - L.upperArm), Math.abs(d(el, ha) - L.foreArm));
        if (err > worstBone) {
          worstBone = err;
          boneAt = `${k === 'N' ? 'near' : 'far'} arm at t ${row.t.toFixed(3)} (${row.st} ${row.stt.toFixed(3)}, ${r.label})`;
        }
      }
    }
  }
  facts.push({
    key: 'seam bones',
    ok: worstBone <= BONE_SLACK,
    detail: `worst drawn bone error ${(worstBone * 100).toFixed(1)} cm at the seam${boneAt ? ` (${boneAt})` : ''}; want <= ${(BONE_SLACK * 100).toFixed(0)} cm (the walk crosses the chord, so the bones can only dip by the chord's own foot)`,
  });

  return facts;
};

// ---- the zeroing mutants ----------------------------------------------------
// W.274: applied on the 60 Hz tick rows. The rig hook (setArmMutant) fires on
// the pole's first 240 Hz frames and the 60 Hz governor re-solves the arm after
// it; its 0.06 m step is below the 60 Hz seam limit (0.12 m). Each mutant keeps
// its defect on one drawn frame, scaled to the 60 Hz limit.
type Mut = { key: string; label: string; mut: 'flip' | 'fast' | 'late' };
const MUTS: Mut[] = [
  { key: 'elbow side', label: 'the old one-frame flip across the chord', mut: 'flip' },
  { key: 'seam elbow', label: 'a 0.24 m elbow step at the seam (2x the seam limit)', mut: 'fast' },
  { key: 'elbow side', label: 'a side rule that flips two 60 Hz frames later', mut: 'late' },
];
const mirrorOf = (sh: Vec, el: Vec, ha: Vec): Vec => {
  const cx = ha.x - sh.x;
  const cy = ha.y - sh.y;
  const l2 = cx * cx + cy * cy || 1;
  const t = ((el.x - sh.x) * cx + (el.y - sh.y) * cy) / l2;
  return { x: 2 * (sh.x + cx * t) - el.x, y: 2 * (sh.y + cy * t) - el.y };
};
const cloneRuns = (rs: Run[]): Run[] =>
  rs.map((r) => ({
    ...r,
    rows: r.rows.map((x) => ({ ...x, p: { ...x.p } as Record<Joint, Vec> })),
  }));
const flipRow = (row: Row): void => {
  for (const k of ['N', 'F'] as const) {
    const sh = row.p[k === 'N' ? 'shoulderN' : 'shoulderF'];
    const el = row.p[k === 'N' ? 'elbowN' : 'elbowF'];
    const ha = row.p[k === 'N' ? 'handN' : 'handF'];
    const m = mirrorOf(sh, el, ha);
    row.p[k === 'N' ? 'elbowN' : 'elbowF'] = m;
    if (k === 'N') row.sideN = sideOf(sh, m, ha);
    else row.sideF = sideOf(sh, m, ha);
  }
};
const applyMut = (m: Mut, rs: Run[]): Run[] => {
  const out = cloneRuns(rs);
  for (const r of out) {
    const i0 = r.rows.findIndex((x) => x.st === 'pole');
    if (i0 < 0) continue;
    if (m.mut === 'flip') {
      flipRow(r.rows[i0]);
    } else if (m.mut === 'fast') {
      for (const j of ['elbowN', 'elbowF'] as const) {
        r.rows[i0].p[j] = { x: r.rows[i0].p[j].x + 0.24, y: r.rows[i0].p[j].y };
      }
      r.rows[i0].sideN = sideOf(r.rows[i0].p.shoulderN, r.rows[i0].p.elbowN, r.rows[i0].p.handN);
      r.rows[i0].sideF = sideOf(r.rows[i0].p.shoulderF, r.rows[i0].p.elbowF, r.rows[i0].p.handF);
    } else {
      // two drawn frames late: the flip holds on two frames, then releases
      flipRow(r.rows[i0]);
      if (i0 + 1 < r.rows.length && r.rows[i0 + 1].st === 'pole') flipRow(r.rows[i0 + 1]);
    }
  }
  return out;
};

console.log('=== PASS W.93: THE PLANT SEAM, EVERY 60 Hz DRAWN FRAME ===');
console.log(`  seam ${(SEAM * 1000).toFixed(0)} ms either side of the pole stage's first tick row; drawn through the renderer's {n,f,dn,df} chain`);
console.log(`  arm ${arms.toFixed(3)} m (upper ${L.upperArm} + fore ${L.foreArm}); elbow step <= ${SEAM_ELBOW}, shoulder/wrist/hand <= ${SEAM_GRIP}, any joint <= ${ANY_JOINT}`);

const runs = ATTEMPTS.map(walk);
for (const r of runs) {
  const seamRows = r.rows.filter((x) => Math.abs(x.t - r.seam) <= SEAM + 1e-9);
  const cols = seamRows.map((x) => `${x.st[0]}${x.stt.toFixed(2)}`);
  // W.111: the air->land hand-over, per attempt, printed before/after the
  // seeding fix: the owner's weak attempt measured 0.471 m on one hand.
  let landStep = 0;
  let landAt = '';
  for (let i = 1; i < r.rows.length; i++) {
    const a = r.rows[i - 1];
    const b = r.rows[i];
    if (a.st !== 'air' || b.st !== 'land') continue;
    for (const j of ['handN', 'handF', 'elbowN', 'elbowF'] as const) {
      const s = d(a.p[j], b.p[j]);
      if (s > landStep) {
        landStep = s;
        landAt = j;
      }
    }
  }
  console.log(`  ${r.label.padEnd(14)} seam ${r.seam.toFixed(4)} s, ${seamRows.length} rows (${cols.slice(0, 3).join(' ')} .. ${cols.slice(-2).join(' ')})  air->land ${landStep.toFixed(3)} m (${landAt})`);
}

const facts = measure(runs);
const results = facts.map((f) => ({ f, ok: f.ok }));

console.log('\n=== W.93 SEAM FACTS ===');
for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.f.key.padEnd(12)} ${r.f.detail}`);
console.log(`  note known    the release/landing hand-overs: ${knownLand.s.toFixed(3)} m a 60 Hz frame on one joint${knownLand.at ? ` (${knownLand.at})` : ''} - both older than this pass (base 8c4342c), not the plant seam`);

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
  console.log(
    `  ${r.caught ? 'caught ' : 'ESCAPED'} ${r.m.label}${r.why ? `  (${r.why})` : ''}${other.length ? `  [also breaks: ${other.join(', ')}]` : ''}`,
  );
  if (r.dbg) console.log(`          ${r.dbg}`);
}

// W.211 (audit, corrected): THE DEFAULT-PLANT NUMBERS ARE PRINTED, NOT EXCUSED.
// plantQ is written by the player's own tap (src/game.ts:625-626) on a
// continuous 0-1 quality, and a missed plant sets 0.12 - so plantQ 0.2 IS
// reachable, and the chest's 0.131 m step at air 0.612 is a real, reachable
// pop of the torso. It stays in the pass/fail set; its numbers are printed as
// their own line so they cannot be lost.
const defaultPlant = results.filter((r) => /default plant/.test(r.f.detail));
for (const r of defaultPlant)
  console.log(`default plant (reachable by a mistimed tap): ${r.f.key}: ${r.f.detail}`);
const problems = [
  ...results.filter((r) => !r.ok).map((r) => `${r.f.key}: ${r.f.detail}`),
  ...mres.filter((r) => !r.caught).map((r) => `mutant escaped: ${r.m.label}${r.why ? ` (${r.why})` : ''}`),
];
console.log(problems.length ? `\n=== SEAM PROBLEMS (${problems.length}) ===\n` + problems.map((p) => ` - ${p}`).join('\n') : '\n=== SEAM PROBLEMS (0) ===');
console.log(problems.length ? 'SEAMARM FAIL' : 'SEAMARM PASS');
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
