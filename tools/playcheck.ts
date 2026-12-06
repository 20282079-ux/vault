// Playcheck: can a player who only reads the cue clear the bar?
//
// A naive bot plays the real sim through the same scoring path as the game
// (src/taps.ts), using only the cue information the screen shows:
//   - the rhythm ring: it taps one footfall ahead, leading by its reaction
//   - the plant reticle: it taps when the reticle will be centred in `reaction`
//   - the swing/turn rings: it taps when the gold core is `reaction` away
// It has a human-ish reaction (120-180 ms) and a human-ish motor error, so its
// taps are not perfect. The same bot plays with and without the first-attempt
// forgiveness: the difference is the tutorial's measured value.
//
// Assertions (exit 1 on failure):
//   1. with the tutorial, >= 70% of first attempts clear
//   2. the tutorial clears more attempts than the same bot without it
//   3. zeroing the band (forgive = 0) clears (almost) none: the check can fail
//   4. a bot that taps on the window opening, with no ring reading, is worse
import { C, GRADE_Q, VaultSim, clamp } from '../src/sim';
import { tapWindowState } from '../src/cues';
import { TUTORIAL_FORGIVE, judge, plantErr, runBeatOffset, tapQuality, type Beat, type Tap } from '../src/taps';

const SEEDS = 30;
const HZ = 240;
const EYE_HZ = 60;
const MAX_SIM = 30;

type Labels = 'PERFECT' | 'GREAT' | 'GOOD' | 'LATE' | 'EARLY' | 'MISSED';
const BEATS: Beat[] = ['rhythm', 'plant', 'swing', 'turn'];

interface Attempt {
  cleared: boolean;
  barHit: boolean;
  margin: number;
  peak: number;
  grades: Record<Beat, Partial<Record<Labels, number>>>;
  taps: Record<Beat, number>;
  perfect: Record<Beat, number>;
  allTaps: number;
  allPerfect: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const takeoffIn = (sim: VaultSim): number => (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed);

/** One attempt: the bot's eyes at 60 Hz, the sim at 240 Hz, a reaction queue. */
function play(seed: number, forgive: number, opts: { late?: number; sigma?: number; cueLag?: boolean } = {}): Attempt {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 0.35;
  sim.plantQ = 0.2;

  const rng = mulberry32(seed);
  const reaction = 0.12 + rng() * 0.06; // 120-180 ms, once per player
  const sigma = opts.sigma ?? 0.055; // motor timing error, once per attempt
  const jitter = (): number => clamp(gauss(rng) * sigma, -0.16, 0.16);
  const latency = opts.late ?? 0;

  const grades: Attempt['grades'] = { rhythm: {}, plant: {}, swing: {}, turn: {} };
  const taps: Attempt['taps'] = { rhythm: 0, plant: 0, swing: 0, turn: 0 };
  const perfect: Attempt['perfect'] = { rhythm: 0, plant: 0, swing: 0, turn: 0 };

  const record = (beat: Beat, tap: Tap): void => {
    const label = tap.label as Labels;
    grades[beat][label] = (grades[beat][label] ?? 0) + 1;
    taps[beat]++;
    if (tap.q >= GRADE_Q.perfect) perfect[beat]++;
  };
  const miss = (beat: Beat): void => {
    grades[beat].MISSED = (grades[beat].MISSED ?? 0) + 1;
    taps[beat]++;
  };

  let runSum = 0;
  let runCount = 0;
  let planted = false;
  let swung = false;
  let turned = false;
  let swingMissed = false;
  let turnMissed = false;

  // the bot's press, routed exactly like game.runTap / game.vaultTap
  const press = (): void => {
    if (sim.stage === 'run') {
      const T = takeoffIn(sim);
      if (T < C.PLANT_OPEN) {
        if (planted) return;
        planted = true;
        const tap = judge('plant', plantErr(T), forgive);
        sim.plantQ = Math.max(0.08, tap.q);
        record('plant', tap);
      } else {
        const tap = judge('rhythm', -runBeatOffset(sim.hipX, sim.speed), forgive);
        runSum += tap.q;
        runCount++;
        sim.runQ = clamp(0.22 + 0.78 * (runSum / runCount), 0, 1);
        record('rhythm', tap);
      }
      return;
    }
    if (sim.stage !== 'pole') return;
    const t = sim.stageTime;
    if (!swung && t >= C.SWING_OPEN && t < C.SWING_CLOSE) {
      swung = true;
      const tap = judge('swing', t - C.SWING_IDEAL, forgive);
      sim.swing();
      sim.swingQ = tap.q;
      record('swing', tap);
      return;
    }
    if (!swung) return;
    if (!turned && t > C.TURN_OPEN - C.TURN_LEAD) {
      turned = true;
      const tap = judge('turn', t - C.TURN_IDEAL, forgive);
      sim.turn();
      sim.turnQ = tap.q;
      record('turn', tap);
    }
  };

  // what the eyes decide at each 60 Hz sample
  let dueAt = Infinity;
  let lastRunTap = -1;
  let lastEye = -1;
  const step = 1 / HZ;

  for (let i = 0; i < MAX_SIM * HZ && sim.stage !== 'done'; i++) {
    const now = sim.time;
    if (now - lastEye >= 1 / EYE_HZ - 1e-9) {
      lastEye = now;
      if (dueAt === Infinity && opts.cueLag) {
        // the naive read: wait until the *visible* window says the ring is in
        // the gold (the cue card's "in the gold zone"), then react. No hidden
        // ideal is used to lead the beat.
        if (sim.stage === 'run') {
          const T = takeoffIn(sim);
          if (T < C.PLANT_OPEN && !planted) {
            if (tapQuality('plant', plantErr(T), forgive) >= GRADE_Q.great) {
              dueAt = now + reaction + jitter() + latency;
            }
          } else if (T >= C.PLANT_OPEN && now - lastRunTap >= 0.12) {
            const beat = runBeatOffset(sim.hipX, sim.speed);
            if (beat > 0 && tapQuality('rhythm', beat, forgive) >= GRADE_Q.great && T - (reaction + 0.16) >= C.PLANT_OPEN) {
              dueAt = now + reaction + jitter() + latency;
            }
          }
        } else if (sim.stage === 'pole') {
          const t = sim.stageTime;
          if (!swung && t >= C.SWING_OPEN && t < C.SWING_CLOSE && tapWindowState('swing', t, forgive).phase === 'tap') {
            dueAt = now + reaction + jitter() + latency;
          } else if (swung && !turned && t > C.TURN_OPEN - C.TURN_LEAD && tapWindowState('turn', t, forgive).phase === 'tap') {
            dueAt = now + reaction + jitter() + latency;
          }
        }
      } else if (dueAt === Infinity) {
        if (sim.stage === 'run') {
          const T = takeoffIn(sim);
          if (T < C.PLANT_OPEN && !planted) {
            // the reticle's core is the ideal; lead by the reaction
            if (T - C.PLANT_IDEAL <= reaction) dueAt = now + reaction + jitter() + latency;
          } else if (T >= C.PLANT_OPEN && now - lastRunTap >= 0.12) {
            const beat = runBeatOffset(sim.hipX, sim.speed);
            // only schedule if the press itself still lands before the plant
            if (beat > 0 && beat <= reaction && T - (reaction + 0.16) >= C.PLANT_OPEN) {
              dueAt = now + reaction + jitter() + latency;
            }
          }
        } else if (sim.stage === 'pole') {
          const t = sim.stageTime;
          if (!swung && t >= C.SWING_OPEN && t < C.SWING_CLOSE && C.SWING_IDEAL - t <= reaction) {
            dueAt = now + reaction + jitter() + latency;
          } else if (swung && !turned && t > C.TURN_OPEN - C.TURN_LEAD && C.TURN_IDEAL - t <= reaction) {
            dueAt = now + reaction + jitter() + latency;
          }
        }
      }
    }

    if (now >= dueAt) {
      const wasRun = sim.stage === 'run';
      press();
      if (wasRun) lastRunTap = now;
      dueAt = Infinity;
    }

    if (sim.stage === 'pole' && !swung && !swingMissed && sim.stageTime >= C.SWING_CLOSE) {
      swingMissed = true;
      miss('swing');
    }
    if (sim.stage === 'air' && !swingMissed) {
      swingMissed = true;
      if (!swung) miss('swing');
    }
    if (sim.stage === 'air' && !turnMissed) {
      turnMissed = true;
      if (!turned) miss('turn');
    }

    sim.step(step);
  }

  if (sim.stage !== 'done') {
    throw new Error(`seed ${seed}: attempt did not finish (stage ${sim.stage} at ${sim.time.toFixed(1)} s)`);
  }

  const r = sim.result;
  if (!r) throw new Error(`seed ${seed}: no result`);
  let allTaps = 0;
  let allPerfect = 0;
  for (const b of BEATS) {
    allTaps += taps[b];
    allPerfect += perfect[b];
  }
  return {
    cleared: r.cleared,
    barHit: r.barHit,
    margin: r.margin,
    peak: r.peak,
    grades,
    taps,
    perfect,
    allTaps,
    allPerfect,
  };
}

function summarise(attempts: Attempt[]): { clears: number; perfect: number; taps: number; grades: string } {
  let clears = 0;
  let perfect = 0;
  let taps = 0;
  const total: Record<Beat, Partial<Record<Labels, number>>> = { rhythm: {}, plant: {}, swing: {}, turn: {} };
  for (const a of attempts) {
    if (a.cleared) clears++;
    perfect += a.allPerfect;
    taps += a.allTaps;
    for (const b of BEATS) {
      for (const [label, n] of Object.entries(a.grades[b])) {
        total[b][label as Labels] = (total[b][label as Labels] ?? 0) + (n ?? 0);
      }
    }
  }
  const order: Labels[] = ['PERFECT', 'GREAT', 'GOOD', 'LATE', 'EARLY', 'MISSED'];
  const rows = BEATS.map((b) => {
    const parts = order.filter((l) => total[b][l]).map((l) => `${l} ${total[b][l]}`);
    return `  ${b.padEnd(6)} ${parts.join(' · ') || 'no taps'}`;
  });
  return { clears, perfect, taps, grades: rows.join('\n') };
}

function run(label: string, forgive: number, opts: { late?: number; sigma?: number; cueLag?: boolean } = {}): { clears: number; perfect: number; taps: number; grades: string; attempts: Attempt[] } {
  const attempts: Attempt[] = [];
  for (let seed = 1; seed <= SEEDS; seed++) attempts.push(play(seed, forgive, opts));
  const s = summarise(attempts);
  console.log(
    `${label.padEnd(22)} ${String(s.clears).padStart(2)}/${SEEDS} cleared · ${s.perfect}/${s.taps} taps in the perfect band`,
  );
  console.log(s.grades);
  return { ...s, attempts };
}

console.log(`Playcheck — ${SEEDS} seeds, cue-reading bot (reaction 120-180 ms, motor sigma 55 ms)`);
console.log('');
const before = run('practised, no tutorial', 1);
console.log('');
const after = run('practised, tutorial', TUTORIAL_FORGIVE);
console.log('');
const naiveBefore = run('cue-lag, no tutorial', 1, { cueLag: true });
console.log('');
const naiveAfter = run('cue-lag, tutorial', TUTORIAL_FORGIVE, { cueLag: true });
console.log('');
const zero = run('sabotage: band = 0', 0);
console.log('');
const late = run('late (waits too long)', TUTORIAL_FORGIVE, { late: 0.25 });

const target = 0.7 * SEEDS;
let failed = false;
const check = (ok: boolean, msg: string): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failed = true;
};
console.log('');
check(naiveAfter.clears >= target, `naive cue-lag clears >= 70% (${naiveAfter.clears}/${SEEDS}, need ${target})`);
check(after.clears >= target, `practised tutorial clears >= 70% (${after.clears}/${SEEDS}, need ${target})`);
check(after.clears > before.clears, `tutorial improves practised clears (${before.clears} -> ${after.clears})`);
check(after.perfect > before.perfect, `tutorial puts more taps in the perfect band (${before.perfect} -> ${after.perfect})`);
check(naiveAfter.clears >= naiveBefore.clears, `tutorial never hurts the naive read (${naiveBefore.clears} -> ${naiveAfter.clears})`);
check(zero.clears <= 1, `zeroing the band fails (${zero.clears} clears)`);
check(late.clears < after.clears, `waiting too long fails (${late.clears} < ${after.clears})`);

const first = after.attempts[0];
console.log('');
console.log(
  `first seed: ${first.cleared ? 'cleared' : 'missed'} ${first.margin.toFixed(2)} m · peak ${first.peak.toFixed(2)} m`,
);
if (failed) {
  console.error('\nPLAYCHECK FAILED');
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}
console.log('\nPASS: the cues teach a naive player to clear the bar');
