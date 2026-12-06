// Approach audit: the run must be run on the track, and the pole must be carried
// up and dropped to horizontal before the plant — not dragged at hip height.
// These are the two things the athlete's run looked wrong doing: the planted
// foot targets were past the drawn legs' reach (the IK left every stance foot
// hovering 0.1-0.5 m above the runway, so the athlete "ran in the air"), and the
// pole was carried near horizontal from the first step.
//
// Design targets for this stylised approach (the numbers below encode them):
//   contact  every planted stance target within 1 cm of the drawn leg's reach
//            (0.90 m thigh+shin from the drawn hip joint), the ankle at 0.045 m
//            so the sole sits on the track, and the swing foot never through it
//   drop     the box end carried >= 1.2 m above the hand for the first strides
//            (up and forward), left 1.0-1.9 m above the hand through the middle
//            of the approach (~15 deg of lay-back, not level, which read as
//            dragging), then dipped into the box in the last third: the drop
//   takeoff  at the plant the drawn near ankle must sit within 4 cm of the
//            planted 0.045 m height (the athlete leaves the track at the plant,
//            not before it); the last stride used to be authored as a leap that
//            hung the body from the grip, so the shoe was 0.6 m up before the
//            pole stage began
import { VaultSim, type FootTarget } from '../src/sim';
import { buildRig, L } from '../src/rig';

// the rig's drawn hip joint hangs a touch below the root and its foot sits
// at the ankle's height, so the drawn hip-to-ankle leg is 2.5 cm longer
const REACH = L.thigh + L.shin + 0.025;
const ANKLE_Y = 0.045;

type Run = {
  stance: number;
  reachOff: number;
  heightOff: number;
  reachWorst: string;
  minSwing: number;
  carry: number;
  midCarry: number;
  plantDip: number;
  takeoff: number;
  carryFwd: number;
  carryYMin: number;
  carryYMax: number;
  headTilt: number;
};

function run(plantQ: number): Run {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = plantQ;
  const out: Run = {
    stance: 0,
    reachOff: 0,
    heightOff: 0,
    reachWorst: '',
    minSwing: Infinity,
    carry: -99,
    midCarry: -99,
    plantDip: -99,
    takeoff: -99,
    carryFwd: -99,
    carryYMin: 99,
    carryYMax: -99,
    headTilt: 0,
  };
  while (sim.stage === 'run' && sim.time < 8) {
    sim.step(1 / 240);
    if (sim.stage !== 'run') break;
    const f = sim.frame();
    const rig = buildRig(f);
    // the feet the rig actually solves from: the drawn (hung) targets, so the
    // check is the drawn foot against the drawn leg, not the gait's ground
    // target against a body lifted off it at the launch
    const feet: [string, FootTarget, { x: number; y: number }][] = [
      ['near', f.footNear ?? sim.footNear, rig.j.hipN],
      ['far', f.footFar ?? sim.footFar, rig.j.hipF],
    ];
    for (const [name, ft, hipJoint] of feet) {
      // the gate in sim.ts lifts the drawn body from plantT 0.55 into the
      // plant, so the drawn hip is above the leg's reach past that; the foot
      // targets themselves stay on the track and are re-checked by the takeoff
      // reading below
      if (ft.planted && sim.plantT() <= 0.55) {
        out.stance++;
        const d = Math.hypot(ft.x - hipJoint.x, ft.y - hipJoint.y);
        if (d - REACH > out.reachOff) {
          out.reachOff = d - REACH;
          out.reachWorst = `${name} at t=${sim.stageTime.toFixed(2)}: target ${d.toFixed(2)} m from a ${REACH.toFixed(2)} m leg`;
        }
        out.heightOff = Math.max(out.heightOff, Math.abs(ft.y - ANKLE_Y));
      } else {
        out.minSwing = Math.min(out.minSwing, Math.min(rig.j.toeN.y, rig.j.toeF.y));
      }
    }
    const p = sim.plantT();
    const tip = f.tip;
    if (p < 0.05) out.carry = Math.max(out.carry, tip.y - f.poleHand.y);
    const rp = sim.runProgress();
    if (rp > 0.42 && rp < 0.62) out.midCarry = Math.max(out.midCarry, tip.y - f.poleHand.y);
    if (p > 0.97) out.plantDip = Math.max(out.plantDip, tip.y - f.poleHand.y);
    // the carry: the top hand must ride at the hip (not a straight arm held
    // out in front — that was the "lugging a ladder" look), and the runner's
    // head must stay level (eyes up) instead of nodding down with the lean
    if (rp > 0.06 && rp < 0.5) {
      out.carryFwd = Math.max(out.carryFwd, f.poleHand.x - sim.hipX);
      out.carryYMin = Math.min(out.carryYMin, f.poleHand.y);
      out.carryYMax = Math.max(out.carryYMax, f.poleHand.y);
      out.headTilt = Math.max(out.headTilt, Math.abs(rig.headAng));
    }
  }
  // the first pole frame is the plant: the drawn near foot must still be at
  // the track, not hanging from the grip
  if (sim.stage === 'pole') out.takeoff = buildRig(sim.frame()).j.ankleN.y;
  return out;
}

const quals = [1, 0.75, 0.45];
const runs = quals.map(run);

console.log('=== APPROACH (contact, pole drop) ===');
for (const [i, r] of runs.entries()) {
  console.log(
    `plantQ ${quals[i].toFixed(2)}  stance frames ${r.stance}  reach off ${(r.reachOff * 100).toFixed(1)} cm  ` +
      `ankle off ${(r.heightOff * 100).toFixed(1)} cm  swing toe min ${r.minSwing.toFixed(2)} m  ` +
      `carry +${r.carry.toFixed(2)} m  mid carry ${r.midCarry.toFixed(2)} m  plant dip ${r.plantDip.toFixed(2)} m  ` +
      `hand fwd ${(r.carryFwd * 100).toFixed(0)} cm y ${r.carryYMin.toFixed(2)}-${r.carryYMax.toFixed(2)}  ` +
      `head ${(r.headTilt * 180 / Math.PI).toFixed(1)} deg  takeoff ankle ${r.takeoff.toFixed(3)} m`,
  );
}

const problems: string[] = [];
for (const [i, r] of runs.entries()) {
  const q = quals[i];
  if (r.stance < 20) problems.push(`plantQ ${q}: only ${r.stance} planted stance frames sampled`);
  if (r.reachOff > 0.01) problems.push(`plantQ ${q}: planted foot ${(r.reachOff * 100).toFixed(1)} cm beyond the leg's reach (${r.reachWorst})`);
  if (r.heightOff > 0.012) problems.push(`plantQ ${q}: stance ankle ${(r.heightOff * 100).toFixed(1)} cm off the track height`);
  if (r.minSwing < -0.02) problems.push(`plantQ ${q}: swing foot dips ${(-r.minSwing * 100).toFixed(0)} cm through the track`);
  if (r.carry < 1.2) problems.push(`plantQ ${q}: pole carried only ${r.carry.toFixed(2)} m above the hand at the start (want the box end up and forward)`);
  if (r.midCarry < 1.0 || r.midCarry > 1.9)
    problems.push(`plantQ ${q}: mid-run carry is ${r.midCarry.toFixed(2)} m above the hand (want ~15 deg of lay-back, 1.0-1.9 m; a level carry reads as dragging)`);
  if (r.plantDip > -0.6) problems.push(`plantQ ${q}: pole does not dip to the box at the plant (${r.plantDip.toFixed(2)} m)`);
  if (r.takeoff > 0.085) problems.push(`plantQ ${q}: takeoff ankle ${(r.takeoff * 100).toFixed(1)} cm off the track at the plant (the athlete must leave the track at the plant, not hang from the grip)`);
  if (r.carryFwd > 0.06) problems.push(`plantQ ${q}: carry hand rides ${(r.carryFwd * 100).toFixed(0)} cm ahead of the hip (want it at the hip, elbow folded — a hand out front reads as lugging the pole)`);
  if (r.carryYMin < 0.93 || r.carryYMax > 1.11) problems.push(`plantQ ${q}: carry hand height ${r.carryYMin.toFixed(2)}-${r.carryYMax.toFixed(2)} m (want the hip, 0.93-1.11 m)`);
  const HEAD_MAX = 0.1;
  if (r.headTilt > HEAD_MAX) problems.push(`plantQ ${q}: the run's head is ${(r.headTilt * 180 / Math.PI).toFixed(0)} deg off level (want the eyes up and level, <= ${(HEAD_MAX * 180 / Math.PI).toFixed(1)} deg)`);
}

console.log(`\n=== APPROACH PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' - ' + p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
