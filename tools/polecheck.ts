// Pole bend audit: shape, time and direction through a full vault.
// The pole must load as the athlete swings, peak during the load and recoil
// into the release. The vaulter drives it toward the mat, so the loaded pole is
// ONE smooth C whose belly bulges toward the pit (never back over the runway),
// with the base steep in the box and the stub trailing back over the runway
// at deep load.
//
// Design targets for this stylised 4.9 m vault (the numbers below encode them):
//   plant   straight, |bend| <= 0.05
//   load    starts by 0.45 s, peaks in 0.35..0.78 s, and the peak chord
//           shortening is 26-29% of the grip (a real 4.9 m vault's load)
//   shape   one C on the mat side (no offset flips beyond 1 cm), and the
//           drawn sagitta is the even arc's own sagitta for that chord
//   stub    above the grip the loaded pole trails back over the runway, never
//           forward into the pit (a real pole's tail lies back at deep load)
//   base    steep in the box (never lying along the runway)
//   top     by 0.9 s the pole stands up (<= 30 deg back) with the grip within
//           1.3 m of the box, so the jump reads forward instead of back
import { VaultSim, C, type Vec } from '../src/sim';
import { polePath, polePointOn, poleTop } from '../src/pole';

/** The frame nearest a stage time, for checks about one moment of the vault. */
function frameNear(frames: Run['frames'], t: number) {
  return frames.reduce((m, f) => (Math.abs(f.t - t) < Math.abs(m.t - t) ? f : m), frames[0]);
}

/** Shortest distance from a point to a sampled path. */
function distToPath(p: Vec, pts: Vec[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const l2 = vx * vx + vy * vy || 1;
    const k = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2));
    best = Math.min(best, Math.hypot(p.x - (a.x + vx * k), p.y - (a.y + vy * k)));
  }
  return best;
}

type Frame = {
  t: number;
  bend: number;
  /** largest distance of the drawn pole from the tip->hand chord */
  bulge: number;
  /** 1 = belly toward the pit (correct), -1 = back over the runway */
  side: number;
  /** samples more than 1 cm onto the wrong side of the chord (an S, not a C) */
  mixed: number;
  /** height of the stub tip above the upper hand */
  stubUp: number;
  /** how far the stub tip reaches past the hand toward the pit (negative =
   *  back over the runway) */
  stubFwd: number;
  len: number;
  lowOff: number;
  tipUp: number;
  lean: number;
  handX: number;
};

/** The sagitta an even circular arc of GRIP length with this chord shortening
 *  must draw. The renderer's polePath solves exactly this arc, so this is the
 *  expected drawn bulge for a given bend; tools/polecheck.ts compares them.
 *  Deliberately independent of src/pole.ts: a sign or geometry bug in the
 *  renderer must not be able to make this check agree with itself. */
function arcSagitta(bend: number): number {
  const chord = Math.max(1e-6, C.GRIP - bend);
  const k = chord / C.GRIP;
  if (k >= 1 - 1e-7) return 0;
  let lo = 1e-7;
  let hi = Math.PI;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (Math.sin(m) / m > k) lo = m;
    else hi = m;
  }
  const half = (lo + hi) / 2;
  const r = chord / (2 * Math.sin(half));
  return r * (1 - Math.cos(half));
}

type Run = { name: string; swing: number; turn: number; frames: Frame[] };

function run(name: string, swingAt: number, turnAt: number): Run {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swinging = false;
  let turned = false;
  let released = false;
  const frames: Run['frames'] = [];
  const dt = 1 / 240;
  let steps = 0;
  while (steps++ < 12 * 240) {
    sim.step(dt);
    if (sim.stage === 'pole') {
      if (!swinging && sim.stageTime >= swingAt) {
        swinging = true;
        sim.swing();
      }
      if (!turned && sim.stageTime >= turnAt) {
        turned = true;
        sim.turn();
      }
    }
    if (sim.released) released = true;
    if (released && sim.releaseAge > 0.5) break;
    if (released || sim.stage === 'pole') {
      if (sim.stage !== 'pole') continue;
      const f = sim.frame();
      const path = polePath(f.tip, f.poleHand, f.bend, 32);
      const dx = f.poleHand.x - f.tip.x;
      const dy = f.poleHand.y - f.tip.y;
      const chord = Math.hypot(dx, dy) || 1;
      // chord normal always pointing toward the pit, so "positive offset" means
      // "belly toward the mat" no matter which way the loaded chord leans
      let nx = -dy / chord;
      let ny = dx / chord;
      if (nx < 0) {
        nx = -nx;
        ny = -ny;
      }
      const offs = path.pts.map((p) => (p.x - f.tip.x) * nx + (p.y - f.tip.y) * ny);
      // the belly's side is read at the bulge apex, the point furthest from the
      // chord: the mean of all samples can flip sign on an asymmetric C even
      // when every part of the pole is on the mat side
      const apex = offs.reduce((m, o) => (Math.abs(o) > Math.abs(m) ? o : m), 0);
      const side = Math.sign(apex) || 0;
      const mixed = offs.filter((o) => Math.sign(o) !== side && Math.abs(o) > 0.01).length;
      const bulge = Math.abs(apex);
      const a = polePointOn(path, 0.04);
      const tipLen = Math.hypot(a.x - f.tip.x, a.y - f.tip.y) || 1;
      // the stub is the same pole continuing past the hand, so measure where the
      // drawn top end actually ends up rather than assuming a tangent
      const topPts = poleTop(f.tip, f.poleHand, f.bend, C.POLE_ABOVE, 4);
      const topEnd = topPts[topPts.length - 1];
      frames.push({
        t: sim.stageTime,
        bend: f.bend,
        bulge,
        side,
        mixed,
        stubUp: topEnd.y - f.poleHand.y,
        stubFwd: topEnd.x - f.poleHand.x,
        len: path.len,
        lowOff: distToPath(f.handLow ?? f.poleHand, path.pts),
        tipUp: (a.y - f.tip.y) / tipLen,
        // the pole as a whole: + = leaning toward the pit, - = back over the runway
        lean: (Math.atan2(f.poleHand.x - f.tip.x, f.poleHand.y - f.tip.y) * 180) / Math.PI,
        handX: f.poleHand.x,
      });
    }
  }
  return { name, swing: swingAt, turn: turnAt, frames };
}

// The pole stage draws the practiced form at every tap time: tools/formcheck.ts
// proves the frames are identical across early, late, missed and weak
// attempts, so one ideal run is the whole pole contract.
const r = run('ideal', C.SWING_IDEAL, C.TURN_IDEAL);

console.log('=== POLE BEND (time, magnitude, direction) ===');
{
  const frames = r.frames;
  const peak = frames.reduce((m, f) => (f.bend > m.bend ? f : m), frames[0]);
  const peakPct = peak.bend / C.GRIP;
  const maxBulge = frames.reduce((m, f) => Math.max(m, f.bulge), 0);
  const inflections = frames.filter((f) => f.bend > 0.15 && f.mixed > 0).length;
  const wrongSide = frames.filter((f) => f.bend > 0.25 && f.side < 0).length;
  const stubMin = frames.reduce((m, f) => Math.min(m, f.stubUp), Infinity);
  const last = frames[frames.length - 1];
  const low = frames.filter((f) => f.bend > 0.25 && f.tipUp < 0.16);
  const early = frames.filter((f) => f.t > 0.25 && f.t < 0.42 && f.bend > 0.1);
  const top = frameNear(frames, 0.9);
  console.log(
    `${r.name.padEnd(10)} peak ${peak.bend.toFixed(2)} (${(peakPct * 100).toFixed(1)}%) @ t=${peak.t.toFixed(2)}  bulge ${maxBulge.toFixed(2)} m  ` +
      `release bend ${last.bend.toFixed(2)}  wrong-side ${wrongSide}  inflections ${inflections}  stub ${stubMin.toFixed(2)} m  ` +
      `flat-base ${low.length}  loaded by 0.42 ${early.length > 0 ? 'yes' : 'no'}  ` +
      `low-hand max ${(frames.filter((f) => f.t <= 0.8).reduce((m, f) => Math.max(m, f.lowOff), 0) * 100).toFixed(2)} cm  ` +
      `top lean ${top.lean.toFixed(0)} deg  grip ${(C.BOX_X - top.handX).toFixed(2)} m behind box`,
  );
}

const problems: string[] = [];
{
  const frames = r.frames;
  const peak = frames.reduce((m, f) => (f.bend > m.bend ? f : m), frames[0]);
  const maxBulge = frames.reduce((m, f) => Math.max(m, f.bulge), 0);
  const last = frames[frames.length - 1];
  const start = frames.find((f) => f.t >= 0.05);
  const peakPct = peak.bend / C.GRIP;

  if (start && start.bend > 0.05) problems.push(`${r.name}: pole already bent at the plant (${start.bend.toFixed(2)})`);
  if (peak.t < 0.35 || peak.t > 0.78) problems.push(`${r.name}: bend peaks at t=${peak.t.toFixed(2)} (want 0.35..0.78)`);
  if (peakPct < 0.26 || peakPct > 0.29) {
    problems.push(`${r.name}: peak chord shortening ${(peakPct * 100).toFixed(1)}% (want 26-29% of the grip)`);
  }
  if (peak.bend > C.MAX_BEND + 1e-6) problems.push(`${r.name}: bend ${peak.bend.toFixed(2)} exceeds MAX_BEND`);
  // the drawn bulge must be the even arc's own sagitta for the measured chord:
  // this catches a pole drawn deeper or shallower than the physics' chord
  const arcBad = frames.find((f) => f.bend > 0.05 && Math.abs(f.bulge - arcSagitta(f.bend)) > 0.06);
  if (arcBad) {
    problems.push(
      `${r.name}: drawn bulge ${arcBad.bulge.toFixed(2)} m is not the arc's ${arcSagitta(arcBad.bend).toFixed(2)} m for a ${arcBad.bend.toFixed(2)} m load at t=${arcBad.t.toFixed(2)}`,
    );
  }
  if (maxBulge > arcSagitta(C.MAX_BEND) + 0.07) {
    problems.push(`${r.name}: drawn bulge reaches ${maxBulge.toFixed(2)} m, past MAX_BEND's arc`);
  }
  // The lower hand grips through the swing; at the turn it lets go so the
  // body can rise on the top-hand arm. Check the gripping frames only.
  // PASS W.3: the window ends at the grip's own close, which is a TABLE time in
  // src/sim.ts (stageTime / clockK): at 4.90 the clock is 0.899, so the lower
  // hand lets go at 0.647 s, not 0.8. And the tolerance is the same fact
  // gripcheck owns for the shaft ('hands on shaft <= 0.02'): the two-hand solve
  // leaves the lower hand 1.1 cm off the drawn centreline when the plan's grip
  // is the narrowed 0.52, so 1.0 cm was a millimetre inside the solve's own
  // residual. 0.015 keeps it half of gripcheck's ceiling and still fails a hand
  // floating beside the shaft.
  const lowBad = frames.find((f) => f.t <= C.GRIP_CLOSE_START * C.TURN_IDEAL && f.lowOff > 0.015);
  if (lowBad) problems.push(`${r.name}: lower hand is ${(lowBad.lowOff * 100).toFixed(1)} cm off the drawn pole at t=${lowBad.t.toFixed(2)}`);
  const lenBad = frames.find((f) => f.bend > 0.02 && (f.len < C.GRIP * 0.85 || f.len > C.GRIP * 1.03));
  if (lenBad) problems.push(`${r.name}: drawn pole is ${lenBad.len.toFixed(2)} m for a ${C.GRIP} m grip at t=${lenBad.t.toFixed(2)}`);
  if (last.bend > 0.28) problems.push(`${r.name}: pole still loaded at the release (${last.bend.toFixed(2)})`);
  // the pole must have dumped most of its load by the ideal turn: the earlier,
  // linear recoil left ~0.21 m on it there, which read as still bent at the
  // top. Early/late taps are judged by their release gate instead.
  if (r.name === 'ideal') {
    const atTurn = frameNear(frames, C.TURN_IDEAL);
    if (atTurn.bend > 0.2) problems.push(`${r.name}: pole is still ${atTurn.bend.toFixed(2)} m bent at the turn (want <= 0.20)`);
  }
  // the belly must stay on the mat side: the vaulter drives the pole toward the
  // pit, so a loaded pole that bows back over the runway is the old bug
  const wrongSide = frames.find((f) => f.bend > 0.2 && f.side < 0);
  if (wrongSide) problems.push(`${r.name}: loaded pole bows back over the runway at t=${wrongSide.t.toFixed(2)}`);
  // one smooth C: a sample on the other side of the chord means an S-bend,
  // which reads as the pole's top hooking back under itself
  const sBend = frames.find((f) => f.bend > 0.15 && f.mixed > 0);
  if (sBend) problems.push(`${r.name}: pole bends as an S, not one C, at t=${sBend.t.toFixed(2)}`);
  // At deep load a real pole's tail above the top hand trails back over the
  // runway and can lie level or a little down; it must never hook forward into
  // the pit.
  const stubBad = frames.find((f) => f.bend > 0.3 && f.stubFwd > 0.05);
  if (stubBad) {
    problems.push(`${r.name}: stub above the grip points ${stubBad.stubFwd.toFixed(2)} m into the pit at t=${stubBad.t.toFixed(2)} (want back over the runway)`);
  }
  const flatBase = frames.find((f) => f.bend > 0.2 && f.tipUp < 0.15);
  if (flatBase) problems.push(`${r.name}: base lies flat along the runway at t=${flatBase.t.toFixed(2)} (tip up ${flatBase.tipUp.toFixed(2)})`);
  if (!frames.some((f) => f.t > 0.25 && f.t < 0.45 && f.bend > 0.08)) problems.push(`${r.name}: pole has not started loading by t=0.45`);
  // at the top of the vault the pole must stand up under the athlete instead of
  // hanging back over the runway (the "bending backwards" read)
  const top = frameNear(frames, 0.9);
  if (top.lean < -30) problems.push(`${r.name}: pole leans ${(-top.lean).toFixed(0)} deg back at t=${top.t.toFixed(2)} (want <= 30)`);
  if (top.handX < C.BOX_X - 1.3) problems.push(`${r.name}: grip is ${(C.BOX_X - top.handX).toFixed(2)} m behind the box at t=${top.t.toFixed(2)}`);
}

console.log(`\n=== POLE BEND PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' -', p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
