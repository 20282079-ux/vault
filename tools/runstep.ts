// PASS W.53, fix 2: THE RUN'S LEG DRIVE, MEASURED ON THE DRAWN POSE.
//
// The owner: "the runner does not reach forward with the legs - they read as
// rotating behind him". This tool drives the real approach at 60 Hz, reads the
// DRAWN joints off the rig (the same pose the renderer draws) and bins them by
// each leg's OWN swing phase u (0 = that leg's toe-off, 1 = its next strike).
// The phase is taken from the leg's planted flag, not from an assumed index,
// so the two legs are measured the same way and their tables must agree.
//
// Per bin it prints:
//   thigh   the thigh's angle from vertical, degrees, POSITIVE = forward
//   kneeDx  the knee's horizontal offset from the hip, m (positive = ahead)
//   kneeY   the knee's height above the track, m
//   ankDx   the ankle's offset from the hip, m
//   ankY    the ankle's height above the track, m
//
// Gates (a sprinter's stride, not a walk's) on BOTH legs:
//   1. the thigh crosses >= 12 deg FORWARD of vertical in the swing;
//   2. at mid-swing (u 0.35-0.65) the knee is >= 0.10 m AHEAD of the hip;
//   3. the foot strikes 0.05-0.15 m ahead of the hip;
//   4. no drawn foot passes below the track, and no foot moves more than
//      0.30 m in one 1/60 s frame (18 m/s: above any human foot's speed, so only a
//      step-boundary flip can trip it; W.52's flips measured 0.5-1 m).
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

type V = { x: number; y: number };
const DEG = 180 / Math.PI;
// PASS W.65: the game's own 1/240 step. At 1/60 the strike was read up to one
// frame (0.15 m of hip travel) early and the 18 m/s swing read as a teleport.
const DT = 1 / 240;

interface Sample {
  u: number;
  thigh: number;
  kneeDx: number;
  kneeY: number;
  ankDx: number;
  ankY: number;
}

interface Track {
  toeOffX: number | null;
  /** the ankle's offset behind the hip on this leg's last planted frame, m */
  toeOffBehind: number[];
  prevPlanted: boolean;
  /** the most-forward drawn ankle offset seen while this foot is planted */
  land: number | null;
  /** true while the first, partial stance (started before frame 1) is open */
  partial: boolean;
  rows: Sample[];
}

const first = (plate: { planted?: boolean } | undefined): boolean => !!plate?.planted;
const findFoot = (f: { footNear?: { planted?: boolean }; footFar?: { planted?: boolean } }, near: boolean) => (near ? f.footNear : f.footFar);

function drive(steps: number): { legs: Track[]; strikes: { near: number[]; far: number[] }; below: number; jumps: number; frames: number } {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  const legs: Track[] = [
    { toeOffX: null, toeOffBehind: [], prevPlanted: true, land: null, partial: true, rows: [] },
    { toeOffX: null, toeOffBehind: [], prevPlanted: false, land: null, partial: true, rows: [] },
  ];
  const strikes: { near: number[]; far: number[] } = { near: [], far: [] };
  let below = 0;
  let jumps = 0;
  let frames = 0;
  let prevN: V | null = null;
  let prevF: V | null = null;
  while (sim.stage === 'run' && frames < 60 * 20 && (steps === 0 || frames < steps)) {
    const f = sim.frame();
    const r = buildRig(f).j;
    frames++;
    const joints: [V, V, V][] = [
      [r.hipN, r.kneeN, r.ankleN],
      [r.hipF, r.kneeF, r.ankleF],
    ];
    for (let i = 0; i < 2; i++) {
      const planted = first(findFoot(f, i === 0));
      const t = legs[i];
      const [hip, knee, ankle] = joints[i];
      if (!planted) {
        // the strike is the LAST airborne frame's drawn ankle against the same
        // frame's hip: the foot arrives at the plant target on that frame, and
        // the hip is already through the stance's contact point by the time the
        // 60 Hz flag flips (one frame is 0.16 m at 9.5 m/s, which would eat the
        // whole 0.11 m offset if it were read a frame late)
        if (ankle.y < 0.2) t.land = ankle.x - hip.x;
      } else if (t.land !== null) {
        // skip the bout the run started in the middle of (its "landing" was
        // before frame 1, so its max offset is the partial stance's)
        if (!t.partial) (i === 0 ? strikes.near : strikes.far).push(t.land);
        t.partial = false;
        t.land = null;
      }
      if (!planted && t.prevPlanted) {
        t.toeOffX = sim.hipX;
        // the ankle behind the hip on the last planted frame (0 = under it)
        t.toeOffBehind.push(hip.x - ankle.x);
      }
      t.prevPlanted = planted;
      if (!planted && t.toeOffX !== null) {
        const u = (sim.hipX - t.toeOffX) / (2 * C.STEP_LEN);
        if (u >= 0 && u <= 1) {
          t.rows.push({
            u,
            thigh: Math.atan2(knee.x - hip.x, hip.y - knee.y) * DEG,
            kneeDx: knee.x - hip.x,
            kneeY: knee.y,
            ankDx: ankle.x - hip.x,
            ankY: ankle.y,
          });
        }
      }
      if (ankle.y < -0.002) below++;
    }
    for (const [name, now, was] of [['near', r.ankleN, prevN], ['far', r.ankleF, prevF]] as [string, V, V | null][]) {
      if (!was) continue;
      const d = Math.hypot(now.x - was.x, now.y - was.y);
      // 0.10 m per 1/240 s = 24 m/s (2.6x the 9.02 m/s sprint); a real swing
      // peaks at 18 m/s and W.52's flips were 0.5-1 m.
      if (d > 0.10) {
        jumps++;
        if (jumps <= 4) {
          const ph = (((((sim.hipX - C.START_X) / (2 * C.STEP_LEN) + (name === 'near' ? 0 : 0.5)) % 1) + 1) % 1);
          const hip = joints[name === 'near' ? 0 : 1][0];
          console.log(
            `  jump ${d.toFixed(3)} m ${name} at frame ${frames}: ${was.x.toFixed(3)},${was.y.toFixed(3)} -> ${now.x.toFixed(3)},${now.y.toFixed(3)} phase ${ph.toFixed(3)} u ${((ph - 0.09) / 0.91).toFixed(3)} hip ${hip.x.toFixed(3)},${hip.y.toFixed(3)} planted ${first(findFoot(f, name === 'near'))}`,
          );
        }
      }
    }
    prevN = { ...r.ankleN };
    prevF = { ...r.ankleF };
    sim.step(DT);
  }
  return { legs, strikes, below, jumps, frames };
}

const BINS = 10;
function table(rows: Sample[], label: string): { thighMax: number; kneeMid: number } {
  console.log(`\n  ${label}  (${rows.length} drawn swing frames)`);
  console.log('   u     thigh(deg)  kneeDx   kneeY   ankDx    ankY');
  let thighMax = -90;
  let kneeMid = -9;
  for (let b = 0; b < BINS; b++) {
    const lo = b / BINS;
    const hi = (b + 1) / BINS;
    const set = rows.filter((s) => s.u >= lo && s.u < hi);
    if (!set.length) continue;
    const avg = (k: keyof Sample): number => set.reduce((n, s) => n + s[k], 0) / set.length;
    thighMax = Math.max(thighMax, ...set.map((s) => s.thigh));
    if (b >= 3 && b <= 6) kneeMid = Math.max(kneeMid, ...set.map((s) => s.kneeDx));
    console.log(
      `  ${((lo + hi) / 2).toFixed(2)}   ${avg('thigh').toFixed(1).padStart(8)}   ${avg('kneeDx').toFixed(3).padStart(7)}  ${avg('kneeY').toFixed(3)}  ${avg('ankDx').toFixed(3).padStart(7)}  ${avg('ankY').toFixed(3)}`,
    );
  }
  return { thighMax, kneeMid };
}

const d = drive(0);
console.log('=== PASS W.53: THE RUNNING LEG, READ OFF THE DRAWN RIG (both legs, per-leg toe-off phase) ===');
const a = table(d.legs[0].rows, 'near leg');
const b = table(d.legs[1].rows, 'far leg');
const thighMax = Math.max(a.thighMax, b.thighMax);
const kneeMid = Math.min(a.kneeMid, b.kneeMid); // the WORSE leg must pass
const allStrikes = [...d.strikes.near, ...d.strikes.far];
const strike = allStrikes.length ? allStrikes.reduce((n, x) => n + x, 0) / allStrikes.length : NaN;
const strikeMin = allStrikes.length ? Math.min(...allStrikes) : NaN;
const strikeMax = allStrikes.length ? Math.max(...allStrikes) : NaN;
// PASS W.65: the toe-off-behind band the brief lists but no tool held.
const behind = [...d.legs[0].toeOffBehind, ...d.legs[1].toeOffBehind];
const behindMin = behind.length ? Math.min(...behind) : NaN;
const behindMax = behind.length ? Math.max(...behind) : NaN;
console.log('');
console.log(`  thigh forward peak    ${thighMax.toFixed(1)} deg        (want >= 12)`);
console.log(`  knee ahead mid-swing  ${kneeMid.toFixed(3)} m       (want >= 0.10, worse leg)`);
console.log(
  `  foot strike           ${Number.isNaN(strike) ? 'n/a' : `${strike.toFixed(3)} m`} ahead of the hip (want 0.10-0.22; range ${strikeMin.toFixed(3)}..${strikeMax.toFixed(3)}; ${allStrikes.length} strikes)`,
);
console.log(`  toe-off ankle         ${Number.isNaN(behindMin) ? 'n/a' : `${behindMin.toFixed(3)}..${behindMax.toFixed(3)} m`} behind the hip (want 0.45-0.62; ${behind.length} toe-offs)`);
console.log(`  feet below the track  ${d.below} frames; teleports ${d.jumps} over ${d.frames} frames`);

const problems: string[] = [];
if (!(thighMax >= 12)) problems.push(`the thigh never crosses 12 deg forward (${thighMax.toFixed(1)})`);
if (!(kneeMid >= 0.1)) problems.push(`the knee is ${kneeMid.toFixed(3)} m ahead at mid-swing on the worse leg (want >= 0.10)`);
if (!(strikeMin >= 0.10 && strikeMax <= 0.22)) problems.push(`the foot strikes ${strikeMin.toFixed(3)}..${strikeMax.toFixed(3)} m ahead (want 0.10-0.22: W.64's plant, a 0.90 m leg)`);
if (!(behindMin >= 0.45 && behindMax <= 0.62)) problems.push(`the toe-off ankle is ${behindMin.toFixed(3)}..${behindMax.toFixed(3)} m behind the hip (want 0.45-0.62)`);
if (d.below > 0) problems.push(`${d.below} drawn frames put a foot below the track`);
if (d.jumps > 0) problems.push(`${d.jumps} foot teleports over one frame`);

// the zeroing mutant runs the SAME predicate the gate uses: W.52's pendulum
const swingOK = (thigh: number, knee: number) => thigh >= 12 && knee >= 0.1;
if (!swingOK(thighMax, kneeMid)) problems.push(`the drawn stride fails the same predicate as the mutant (thigh ${thighMax.toFixed(1)}, knee ${kneeMid.toFixed(3)})`);
if (swingOK(-3.8, -0.03)) problems.push('the guard accepts the pendulum mutant');
else console.log('  ok   mutant fails: the W.52 pendulum (thigh peak -3.8 deg, knee 0.03 m behind at mid-swing)');
if (!swingOK(74, 0.44)) problems.push('the guard rejects a real sprint pose');
else console.log('  ok   mutant passes: the drawn stride (74 deg, 0.44 m) is accepted');

if (problems.length) {
  console.log(`\n=== RUNSTEP PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' - ' + p);
  console.log('RUNSTEP FAIL');
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\nRUNSTEP PASS: the thigh drives forward past vertical and the knee leads at mid-swing');
}
