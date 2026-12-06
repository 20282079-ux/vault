// Cue contract: the ring, the gold zone and the live call must be the same
// truth as the grade table, with no phase where the cue tells the player to
// wait for a moment that has already gone.
//
// Checks:
//   1. the zone radii are exactly the GREAT+ band of GRADE_Q, and "in the
//      zone" holds iff q >= GREAT
//   2. the closing ring is monotone: it closes into the center up to the ideal
//      beat and opens again after it, in both the swing and turn windows
//   3. the live call agrees with the ring: TAP iff in the zone, and a late tap
//      in the window still offers the tap (it grades GOOD or LATE)
//   4. the run ring's pre-window drift joins the scoring ring continuously at
//      the window edge and only ever closes inward, and the plant ring is only
//      live while a tap would actually plant
//   5. grade() reads the same table the cues do
import { C, GRADE_Q, grade } from '../src/sim';
import { TUTORIAL_FORGIVE, formatOffset, judge, plantErr, tapQuality } from '../src/taps';
import { CORE_OUT, ZONE_IN, ZONE_OUT, beatDriftR, cueCall, plantLiveAt, ringLiveAt, ringR, tapWindowState } from '../src/cues';

const problems: string[] = [];
const near = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) <= eps;

// ---- 1. geometry is the grade table
if (!(ZONE_IN < CORE_OUT && CORE_OUT < ZONE_OUT)) {
  problems.push(`zone order is wrong: in ${ZONE_IN}, core ${CORE_OUT}, out ${ZONE_OUT}`);
}
if (!near(ZONE_IN, ringR(1))) problems.push('zone inner edge is not the ring center');
if (!near(ZONE_OUT, ringR(GRADE_Q.great))) problems.push('zone outer edge is not ringR(GREAT)');
if (!near(CORE_OUT, ringR(GRADE_Q.perfect))) problems.push('perfect core is not ringR(PERFECT)');
if (!near(ringR(0), 1)) problems.push('ringR(0) is not the outer start radius');
for (let q = 0; q <= 1.0001; q += 0.01) {
  const inZone = ringR(q) <= ZONE_OUT + 1e-12 && ringR(q) >= ZONE_IN - 1e-12;
  if (inZone !== q >= GRADE_Q.great) problems.push(`zone membership disagrees with q at q=${q.toFixed(2)}`);
}

// ---- 2/3. swing and turn rings and calls
for (const kind of ['swing', 'turn'] as const) {
  const ideal = kind === 'swing' ? C.SWING_IDEAL : C.TURN_IDEAL;
  const open = kind === 'swing' ? C.SWING_OPEN : C.TURN_OPEN - C.TURN_LEAD;
  const close = kind === 'swing' ? C.SWING_CLOSE : C.TURN_CLOSE;
  let prev = Infinity;
  for (let t = open; t < close; t += 0.002) {
    const st = tapWindowState(kind, t);
    const r = ringR(st.q);
    if (t < ideal - 1e-6) {
      if (r > prev + 1e-9) {
        problems.push(`${kind} ring grows before the beat at t=${t.toFixed(3)} (${prev.toFixed(3)} -> ${r.toFixed(3)})`);
        break;
      }
      prev = Math.min(prev, r);
    }
    if ((st.phase === 'tap') !== st.inZone) problems.push(`${kind} call disagrees with the ring at t=${t.toFixed(3)}`);
    if (st.phase === 'late-ok' && !(st.late && st.q < GRADE_Q.great)) {
      problems.push(`${kind} late-ok outside the late band at t=${t.toFixed(3)}`);
    }
    if (st.phase === 'ready' && (st.late || st.inZone)) problems.push(`${kind} ready inside the zone at t=${t.toFixed(3)}`);
  }
  const at = tapWindowState(kind, ideal);
  if (at.phase !== 'tap' || !near(ringR(at.q), ZONE_IN)) problems.push(`${kind} never reaches the zone center at the ideal`);
  if (!(ringR(tapWindowState(kind, ideal + 0.02).q) > ZONE_IN)) problems.push(`${kind} ring does not open after the ideal`);
  if (tapWindowState(kind, close).phase !== 'done') problems.push(`${kind} window never closes`);
}

// ---- 3b. a ring is live iff a tap there registers as that decision
for (let t = 0; t < 1.2; t += 0.005) {
  const swingTap = t >= C.SWING_OPEN && t < C.SWING_CLOSE;
  if (ringLiveAt('swing', t, false, false) !== swingTap) problems.push(`swing ring visibility is wrong at t=${t.toFixed(3)}`);
  if (ringLiveAt('swing', t, true, false)) problems.push(`swing ring is live after the swing at t=${t.toFixed(3)}`);
  const turnTap = t >= C.TURN_OPEN - C.TURN_LEAD && t < C.TURN_CLOSE;
  if (ringLiveAt('turn', t, true, false) !== turnTap) problems.push(`turn ring visibility is wrong at t=${t.toFixed(3)}`);
  if (ringLiveAt('turn', t, false, false) !== (turnTap && t >= C.SWING_CLOSE)) {
    problems.push(`turn ring invites a tap that would be a swing at t=${t.toFixed(3)}`);
  }
}

// ---- 3c. one call line per state
if (cueCall(tapWindowState('swing', C.SWING_IDEAL)) !== 'in the gold zone') {
  problems.push('the in-zone call line is wrong');
}
if (cueCall(tapWindowState('turn', C.TURN_IDEAL + 0.065)) !== 'late — it still counts') {
  problems.push('the late call line is wrong');
}
if (cueCall(tapWindowState('swing', C.SWING_OPEN)) !== 'wait for the gold zone') {
  problems.push('the approach call line is wrong');
}

// ---- 3d. the plant ring only invites a tap that lands
for (let T = -0.2; T < 0.42; T += 0.005) {
  if (plantLiveAt(T, false) !== T < C.PLANT_OPEN) problems.push(`plant ring visibility is wrong at T=${T.toFixed(3)}`);
  if (plantLiveAt(T, true)) problems.push(`plant ring is live after the plant at T=${T.toFixed(3)}`);
}

// ---- 3e. the plant direction: T counts down, so early is T above the ideal
if (!(plantErr(C.PLANT_IDEAL + 0.2) < 0)) problems.push('the early plant error is not negative');
if (!(plantErr(C.PLANT_IDEAL - 0.05) > 0)) problems.push('the late plant error is not positive');
const earlyPlant = judge('plant', plantErr(C.PLANT_IDEAL + 0.2), 1);
const latePlant = judge('plant', plantErr(C.PLANT_IDEAL - 0.05), 1);
if (!earlyPlant.early || earlyPlant.err >= 0) problems.push('an early plant is not judged early');
if (latePlant.early || latePlant.err <= 0) problems.push('a late plant is not judged late');
if (!formatOffset(earlyPlant.err).startsWith('−')) problems.push('an early plant prints a late offset');
if (!formatOffset(latePlant.err).startsWith('+')) problems.push('a late plant prints an early offset');

// ---- 4. run drift joins the window continuously and closes inward
if (!near(beatDriftR(C.BEAT_SD), ringR(0))) {
  problems.push(`run drift jumps at the window edge: ${beatDriftR(C.BEAT_SD)} vs ${ringR(0)}`);
}
for (let t = C.BEAT_SD; t < 0.52; t += 0.01) {
  if (beatDriftR(t) < ringR(0) - 1e-9) problems.push(`run drift is inside the scoring start at ${t.toFixed(2)}`);
  // a smaller t is closer to the beat, so its radius must be smaller
  if (beatDriftR(t) > beatDriftR(t + 0.01) + 1e-9) problems.push(`run drift moves outward at ${t.toFixed(2)}`);
}

// ---- 4b. the first-attempt band: the ring, the call and the score share one
// window, and the drift joins that wider edge too (no snap on attempt one)
for (const s of [1, TUTORIAL_FORGIVE]) {
  const edge = C.BEAT_SD * s;
  if (!near(beatDriftR(edge, s), ringR(0))) {
    problems.push(`run drift jumps at the ${s}x edge: ${beatDriftR(edge, s)} vs ${ringR(0)}`);
  }
  for (let t = edge; t < 0.52; t += 0.01) {
    if (beatDriftR(t, s) < ringR(0) - 1e-9) problems.push(`run drift is inside the ${s}x start at ${t.toFixed(2)}`);
    if (beatDriftR(t, s) > beatDriftR(t + 0.01, s) + 1e-9) problems.push(`run drift moves outward at ${s}x t=${t.toFixed(2)}`);
  }
  for (const kind of ['swing', 'turn'] as const) {
    const ideal = kind === 'swing' ? C.SWING_IDEAL : C.TURN_IDEAL;
    for (let t = 0; t < 1.2; t += 0.005) {
      const st = tapWindowState(kind, t, s);
      const q = tapQuality(kind, t - ideal, s);
      if (!near(st.q, q)) problems.push(`${kind} ring q disagrees with the ${s}x score at t=${t.toFixed(3)}`);
      if (st.inZone !== q >= GRADE_Q.great) problems.push(`${kind} in-zone disagrees with the ${s}x score at t=${t.toFixed(3)}`);
    }
  }
}

// ---- 5. one grade table
const want: Array<[number, string]> = [
  [1, 'PERFECT'],
  [GRADE_Q.perfect, 'PERFECT'],
  [GRADE_Q.great, 'GREAT'],
  [GRADE_Q.good, 'GOOD'],
  [GRADE_Q.late, 'LATE'],
  [0.01, 'MISSED'],
];
for (const [q, label] of want) {
  if (grade(q).label !== label) problems.push(`grade(${q}) is ${grade(q).label}, expected ${label}`);
}

console.log('=== CUE GEOMETRY ===');
console.log(
  `zone ${ZONE_IN.toFixed(3)}..${ZONE_OUT.toFixed(3)} m (GREAT+), core ${CORE_OUT.toFixed(3)} m (PERFECT+), ` +
    `run drift ${beatDriftR(C.BEAT_SD).toFixed(3)}..${beatDriftR(0.52).toFixed(3)} m`,
);
console.log(`\n=== CUE PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' -', p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
