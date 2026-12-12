// The naive cue-reading bot, shared by playcheck.ts (does a single vault clear?)
// and runloop.ts (does a whole run obey the competition rules?).
//
// The bot uses only what the screen shows: it waits for the visible gold state
// (cue-lag) or leads the ideal ring by its reaction (practised), then presses
// through the same scoring path as the game (src/taps.ts). Reaction 120-180 ms,
// motor sigma 55 ms, so it is not a perfect player.
import { C, GRADE_Q, VaultSim, clamp } from '../src/sim';
import { tapWindowState } from '../src/cues';
import { judge, plantErr, runBeatOffset, tapQuality, type Beat, type Tap } from '../src/taps';

export const BEATS: Beat[] = ['rhythm', 'plant', 'swing', 'turn'];
export type Labels = 'PERFECT' | 'GREAT' | 'GOOD' | 'LATE' | 'EARLY' | 'MISSED';

export interface Attempt {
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

export interface BotOptions {
  /** the bar this vault is for; the whole run loop passes each height */
  barH?: number;
  /** extra wait after the reaction, to prove waiting late loses the bar */
  late?: number;
  /** motor timing error, seconds */
  sigma?: number;
  /** the naive read: tap only once the visible window is in the gold */
  cueLag?: boolean;
}

const HZ = 240;
const EYE_HZ = 60;
const MAX_SIM = 30;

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
export function playAttempt(seed: number, forgive: number, opts: BotOptions = {}): Attempt {
  // the competition bar lives in the sim constant the renderer and collision
  // share; set it before the sim is constructed so reset starts at this height
  if (opts.barH !== undefined) C.BAR_H = opts.barH;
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
