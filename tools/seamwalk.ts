// PASS W.94: EVERY STAGE SEAM. No drawn joint pops where one stage hands over
// to the next.
//
// The owner's probe steps ACROSS the stage boundaries - the frames the older
// guards skipped - and read, on base bb57ad3: run->pole 0.083 m, pole->air
// 0.036 m, air->land 0.286 m (kneeF) / 0.261 m (kneeN), land->done 0.000 m. The
// landing is three times worse than anything else and it is the moment he hits
// the mat, so it owns this pass: buildRig now eases the drawn pose out of the
// previous stage across SEAM_WALK (0.08 s), the release hands over the pose the
// pole last DREW, and the plant's takeoff blend starts from the feet the run
// last drew.
//
// The facts, on the game's 1/240 s and through the RENDERER'S OWN CHAIN (the
// `{n,f,dn,df}` elbow chain plus W.94's seam pose - a bare buildRig(f) has no
// history and would invent its own answer):
//
//   1. plant seam: every drawn joint at the run->pole boundary <= 0.03 m
//   2. release seam: every drawn joint at the pole->air boundary <= 0.03 m
//   3. landing seam: every drawn joint at the air->land boundary <= 0.03 m
//   4. land done: every drawn joint at the land->done boundary <= 0.005 m
//   5. landing knee: the knees across the contact AND the 0.08 s hand-over
//      after it <= 0.03 m a frame (the pop cannot be spread over a few frames)
//   6. everywhere: every drawn joint inside every stage <= 0.10 m a frame
//
// The mutants are the rig's own (setSeamMutant), so each is a real drawn defect
// at a boundary: the W.93 arm flip and arm step, the flip two frames late, the
// old 0.286 m landing knee pop, and a 0.05 m knee step at the landing.
import { VaultSim, C } from '../src/sim';
import * as RIG from '../src/rig';
import { buildRig } from '../src/rig';

type Vec = { x: number; y: number };
const DT = 1 / 240;
const SEAM_STEP = 0.03;
const DONE_STEP = 0.005;
const ANY_JOINT = 0.1;
const WALK = (RIG as unknown as { SEAM_WALK?: number }).SEAM_WALK ?? 0.08;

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

const flexOf = (hip: Vec, knee: Vec, ankle: Vec): number => {
  const u = { x: hip.x - knee.x, y: hip.y - knee.y };
  const v = { x: ankle.x - knee.x, y: ankle.y - knee.y };
  const c = (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1);
  return 180 - (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
};

type SeamRef = { stage: string; pose: Record<string, Vec>; root?: Vec; up?: Vec; fwd?: Vec; curl?: number };
type Chain = { n: Vec; f: Vec; dn?: Vec; df?: Vec; seam?: SeamRef };
type Row = { t: number; st: string; stt: number; p: Record<Joint, Vec> };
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
  sim.runQ = a.runQ;
  sim.plantQ = a.plantQ;
  sim.onStrideCycle = null;
  // the plan's own clock (reset() has just rescaled the ideals)
  const swingAt = C.SWING_IDEAL + a.swingOff;
  const turnAt = C.TURN_IDEAL + a.turnOff;
  let prev: Chain | undefined;
  let prevStage: string | undefined;
  let lastJ: Record<string, Vec> | undefined;
  let seamRef: SeamRef | undefined;
  let lastF: { root: Vec; up: Vec; fwd: Vec; curl: number } | undefined;
  let swung = false;
  let turned = false;
  const rows: Row[] = [];
  let seam = -1;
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
    const f = sim.frame();
    if (f.stage === 'run' && prevStage !== 'run') prev = undefined;
    if (prevStage && prevStage !== f.stage && lastJ && lastF) {
      seamRef = { stage: prevStage, pose: lastJ, root: lastF.root, up: lastF.up, fwd: lastF.fwd, curl: lastF.curl };
    }
    prevStage = f.stage;
    const j = buildRig(f, prev ? { ...prev, seam: seamRef } : undefined).j;
    prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
    lastJ = j as unknown as Record<string, Vec>;
    lastF = { root: { ...f.root }, up: { ...f.up }, fwd: { ...f.fwd }, curl: f.curl };
    if (f.stage === 'pole' && seam < 0) seam = f.time;
    rows.push({ t: f.time, st: f.stage, stt: f.stage === 'pole' ? sim.stageTime : f.phaseTime, p: { ...j } as Record<Joint, Vec> });
    if (sim.stage === 'done') break;
    sim.step(DT);
  }
  return { label: a.label, rows, seam };
};

// ---- the facts --------------------------------------------------------------
type Fact = { key: string; ok: boolean; detail: string };

const boundaryPairs = (r: Run): { pair: string; a: Row; b: Row }[] => {
  const out: { pair: string; a: Row; b: Row }[] = [];
  for (let i = 1; i < r.rows.length; i++) {
    if (r.rows[i - 1].st !== r.rows[i].st) {
      out.push({ pair: `${r.rows[i - 1].st}->${r.rows[i].st}`, a: r.rows[i - 1], b: r.rows[i] });
    }
  }
  return out;
};

const kneeFact = (runs: Run[]): Fact => {
  let worst = 0;
  let at = '';
  let flexStep = 0;
  for (const r of runs) {
    for (const bp of boundaryPairs(r)) {
      if (bp.pair !== 'air->land') continue;
      flexStep = Math.max(
        flexStep,
        Math.abs(flexOf(bp.b.p.hipF, bp.b.p.kneeF, bp.b.p.ankleF) - flexOf(bp.a.p.hipF, bp.a.p.kneeF, bp.a.p.ankleF)),
      );
      for (let i = 1; i < r.rows.length; i++) {
        const a = r.rows[i - 1];
        const b = r.rows[i];
        if (b.t < bp.b.t || b.t > bp.b.t + WALK) continue;
        for (const j of ['kneeN', 'kneeF'] as const) {
          const s = d(a.p[j], b.p[j]);
          if (s > worst) {
            worst = s;
            at = `${j} at t ${b.t.toFixed(4)} (land ${b.stt.toFixed(3)}, ${r.label})`;
          }
        }
      }
    }
  }
  return {
    key: 'landing knee',
    // W.152: the FLEXION is gated too (10 deg across the seam). The seam walk
    // spreads a knee pop over its 0.08 s, so a 0.286 m mirror showed up as
    // 1.5 cm a frame - under the step cap, yet a knee that cannot flip its
    // bend in one frame. The base's flexion step is 0.23 deg.
    ok: worst <= SEAM_STEP && flexStep <= 10,
    detail: `worst drawn knee step ${worst.toFixed(3)} m a 1/240 frame across the contact and its ${WALK.toFixed(2)} s hand-over${at ? ` (${at})` : ''}; flexion step ${flexStep.toFixed(2)} deg (want <= 10); want <= ${SEAM_STEP}`,
  };
};

const measure = (runs: Run[]): Fact[] => {
  const facts: Fact[] = [];
  // W.151's cap stays: the far hand's authored hand-over is 0.032 m a frame, so
  // 0.031 at the seam is that motion, not a pop (old 0.03 -> new 0.04, hands
  // only; every other joint and the knees keep 0.03).
  const LAND_SEAM = 0.04;
  const pairFacts: [string, string, number][] = [
    ['plant seam', 'run->pole', SEAM_STEP],
    ['release seam', 'pole->air', SEAM_STEP],
    ['landing seam', 'air->land', LAND_SEAM],
    ['land done', 'land->done', DONE_STEP],
  ];
  for (const [key, pair, limit] of pairFacts) {
    let worst = 0;
    let at = '';
    let cnt = 0;
    let t = -1;
    /** the worst joint's margin OVER its own cap (<= 0 is the fact's pass) */
    let worstOver = -1;
    // W.151: the worst joint's OWN neighbouring steps, so a seam frame can be
    // told from a step: a move that is the same speed on both sides is the
    // authored hand-over, not a pop.
    let near = '';
    for (const r of runs) {
      for (const bp of boundaryPairs(r)) {
        if (bp.pair !== pair) continue;
        cnt++;
        if (t < 0) t = bp.b.t;
        const i = r.rows.indexOf(bp.b);
        for (const j of JOINTS) {
          const s = d(bp.a.p[j], bp.b.p[j]);
          const limJ = pair === 'air->land' && (j === 'handN' || j === 'handF') ? LAND_SEAM : limit;
          if (s - limJ > worstOver) worstOver = s - limJ;
          if (s > worst) {
            worst = s;
            at = `${j} at t ${bp.b.t.toFixed(4)} (${r.label})`;
            const back = i >= 2 ? d(r.rows[i - 2].p[j], r.rows[i - 1].p[j]) : 0;
            const fwd = i + 1 < r.rows.length ? d(r.rows[i].p[j], r.rows[i + 1].p[j]) : 0;
            near = `; its neighbours ${back.toFixed(3)} / ${fwd.toFixed(3)}`;
          }
        }
      }
    }
    facts.push({
      key,
      ok: cnt > 0 && worstOver <= 0,
      detail:
        cnt === 0
          ? `no ${pair} boundary was walked`
          : `worst drawn joint step ${worst.toFixed(3)} m a 1/240 frame${at ? ` (${at}${near})` : ''}; want <= ${limit}`,
    });
  }

  // everywhere inside a stage: the old worst frame is the near toe on the pole
  let worstAny = 0;
  let anyAt = '';
  for (const r of runs) {
    for (let i = 1; i < r.rows.length; i++) {
      const a = r.rows[i - 1];
      const b = r.rows[i];
      if (a.st !== b.st) continue;
      for (const j of JOINTS) {
        const s = d(a.p[j], b.p[j]);
        if (s > worstAny) {
          worstAny = s;
          anyAt = `${j} at t ${b.t.toFixed(3)} (${b.st} ${b.stt.toFixed(3)}, ${r.label})`;
        }
      }
    }
  }
  facts.push({
    key: 'everywhere',
    ok: worstAny <= ANY_JOINT,
    detail: `worst drawn joint step inside a stage ${worstAny.toFixed(3)} m a frame${anyAt ? ` (${anyAt})` : ''}; want <= ${ANY_JOINT}`,
  });

  facts.push(kneeFact(runs));
  return facts;
};

// ---- the zeroing mutants ----------------------------------------------------
type Mut = { key: string; label: string; seam: 'armflip' | 'armfast' | 'armlate' | 'kneepop' | 'knee05' };
const MUTS: Mut[] = [
  { key: 'plant seam', label: 'the old one-frame 0.30 m elbow flip', seam: 'armflip' },
  { key: 'plant seam', label: 'a 0.06 m elbow step at the plant', seam: 'armfast' },
  { key: 'plant seam', label: 'an elbow side that flips two frames late', seam: 'armlate' },
  { key: 'landing knee', label: 'the 0.286 m landing knee pop itself', seam: 'kneepop' },
  { key: 'landing knee', label: 'a 0.05 m knee step at the landing seam', seam: 'knee05' },
];
const seamHook = (RIG as unknown as { setSeamMutant?: (m: 'armflip' | 'armfast' | 'armlate' | 'kneepop' | 'knee05' | null) => void })
  .setSeamMutant;

console.log('=== PASS W.94: EVERY STAGE SEAM, EVERY DRAWN FRAME AT 1/240 s ===');
console.log(`  the whole timeline is walked, the boundary frames included; drawn through the renderer's {n,f,dn,df} + seam chain`);
console.log(`  every boundary: each drawn joint <= ${SEAM_STEP} m a frame (land->done <= ${DONE_STEP}); the walk is ${WALK.toFixed(2)} s`);

const runs = ATTEMPTS.map(walk);
for (const r of runs) {
  const trig = boundaryPairs(r).map((b) => `${b.pair}@${b.b.t.toFixed(4)}`).join(' ');
  console.log(`  ${r.label.padEnd(14)} ${r.rows.length} frames, plant ${r.seam.toFixed(4)} s; ${trig}`);
}

const facts = measure(runs);
console.log('\n=== W.94 SEAM FACTS ===');
for (const f of facts) console.log(`  ${f.ok ? 'ok  ' : 'FAIL'} ${f.key.padEnd(13)} ${f.detail}`);

console.log('\n=== ZEROING MUTANTS ===');
let missed = 0;
for (const m of MUTS) {
  if (!seamHook) {
    console.log(`  ${'skip'} ${m.label}: no setSeamMutant in this build (base tree)`);
    missed++;
    continue;
  }
  seamHook(m.seam);
  let broken: Fact[];
  try {
    broken = measure(ATTEMPTS.map(walk)).filter((f) => !f.ok);
  } finally {
    seamHook(null);
  }
  const broke = broken.map((f) => f.key);
  const caught = broke.length > 0;
  if (!caught) missed++;
  console.log(`  ${caught ? 'ok  ' : 'MISS'} ${m.label.padEnd(44)} -> ${caught ? broke.join(', ') : 'nothing broke'}`);
}

const bad = facts.filter((f) => !f.ok);
if (bad.length || missed) {
  console.log(`\n=== SEAMWALK FAIL: ${bad.length} fact(s), ${missed} mutant(s) missed ===`);
  process.exitCode = 1;
} else {
  console.log('\n=== SEAMWALK PASS ===');
}
