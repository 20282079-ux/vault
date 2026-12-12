// W.120: the pole-length probe the owner ran on W.119, plus the numbers the
// pass is graded on. One perfect attempt at the game's 1/60 s: the swing and
// the turn are pressed exactly at their ideal, then the run is stepped to done.
//
// Reads: the grip, the stub, the drawn pole's length in every stage, the top
// hand's peak, the hips' peak, the crossing (the pelvis through BAR_X), the
// apex, the air roll, the impact's vertical speed, the stage times and the
// lowest drawn clearance over the bar.
import { C, VaultSim } from '../src/sim';
import { polePath } from '../src/pole';
import { buildRig } from '../src/rig';

const DT = 1 / 60;
const DEG = 180 / Math.PI;

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
sim.swingQ = 1;
sim.turnQ = 1;

type Row = {
  t: number;
  stage: string;
  pt: number;
  hipX: number;
  hipY: number;
  cmY: number;
  cmVy: number;
  handTopY: number;
  poleLen: number;
  clearance: number;
  roll: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  f: any;
};
const rows: Row[] = [];
let swung = false;
let turned = false;
let prevUp: { x: number; y: number } | null = null;
let roll = 0;

for (let i = 0; i < 60 * 14 && sim.stage !== 'done'; i++) {
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) {
      sim.swing();
      swung = true;
    } else if (swung && !turned && sim.stageTime >= C.TURN_IDEAL) {
      sim.turn();
      turned = true;
    }
  }
  sim.step(DT);
  const f = sim.frame();
  const path = polePath(f.tip, f.poleHand, Math.max(0, f.bend), 128);
  const poleLen = path.len + (f.poleAbove ?? 0);
  // the roll: the signed turn of the body's up vector, unwrapped
  if (prevUp) {
    const cross = prevUp.x * f.up.y - prevUp.y * f.up.x;
    const dot = prevUp.x * f.up.x + prevUp.y * f.up.y;
    roll += Math.atan2(cross, dot);
  }
  prevUp = { x: f.up.x, y: f.up.y };
  if (f.stage === 'run' && f.time < 0.02) continue;
  rows.push({
    t: f.time,
    stage: f.stage,
    pt: f.phaseTime,
    hipX: f.root.x,
    hipY: f.root.y,
    cmY: f.cm.y,
    cmVy: sim.cmVel.y,
    handTopY: f.handTop ? f.handTop.y : NaN,
    poleLen,
    clearance: Math.hypot(f.root.x - C.BAR_X, f.root.y - C.BAR_H) - C.BAR_R,
    roll: roll * DEG,
    f,
  });
}

const stageFirst = (s: string): Row | undefined => rows.find((r) => r.stage === s);
const handRows = rows.filter((r) => Number.isFinite(r.handTopY));
const handPeak = handRows.reduce((m, r) => (r.handTopY > m.handTopY ? r : m), handRows[0]);
const hipPeak = rows.reduce((m, r) => (r.hipY > m.hipY ? r : m), rows[0]);
const cross = rows.find((r) => r.stage !== 'run' && r.hipX >= C.BAR_X);
const apex = rows.reduce((m, r) => (r.hipY > m.hipY ? r : m), rows[0]);
const land = stageFirst('land');
const done = stageFirst('done');
const air = stageFirst('air');
const takeoff = stageFirst('pole');
const lenByStage = (s: string): number => {
  const a = rows.filter((r) => r.stage === s);
  return a.length ? a[Math.floor(a.length / 2)].poleLen : NaN;
};

const f3 = (n: number): string => (Number.isFinite(n) ? n.toFixed(3) : '-');
const f4 = (n: number): string => (Number.isFinite(n) ? n.toFixed(4) : '-');

console.log('=== W.120 POLE PROBE (one perfect attempt, 1/60 s) ===');
console.log(`  bar ${C.BAR_H.toFixed(2)}  grip ${f4(C.GRIP)}  above ${f4(C.POLE_ABOVE)}  pole ${f4(C.GRIP + C.POLE_ABOVE)} m  gap ${f4(C.GRIP_GAP)}`);
console.log(`  drawn pole: run ${f3(lenByStage('run'))}  pole ${f3(lenByStage('pole'))}  air ${f3(lenByStage('air'))}  land ${f3(lenByStage('land'))} m`);
console.log(`  plant angle ${C.PLANT_ANGLE_DEG.toFixed(2)} deg  clockK ${sim.clockK.toFixed(4)}  takeoff hip x ${f3(C.TAKEOFF_HIP_X)}  step ${f3(C.STEP_LEN)}`);
console.log(`  top hand peak y ${f3(handPeak.handTopY)} at t ${f3(handPeak.t)}`);
console.log(`  hips peak y ${f4(hipPeak.hipY)} at t ${f4(hipPeak.t)}`);
console.log(`  crossing t ${f4(cross ? cross.t : NaN)}  root ${f3(cross ? cross.hipX : NaN)} / ${f4(cross ? cross.hipY : NaN)}`);
console.log(`  apex t ${f4(apex.t)}  y ${f4(apex.hipY)}`);
console.log(`  air roll ${f3(roll)} deg`);
console.log(`  takeoff ${f3(takeoff ? takeoff.t : NaN)}  release ${f3(air ? air.t : NaN)}  land ${f3(land ? land.t : NaN)}  done ${(done ? done.t : rows[rows.length - 1].t).toFixed(6)}`);
console.log(`  bar clearance at the crossing ${f3(cross ? cross.clearance : NaN)} m`);
const V = (a: Row | undefined, b: Row | undefined): string =>
  a && b ? ((b.hipY - a.hipY) / (b.t - a.t)).toFixed(2) : '-';
console.log(`  hip vy release->land ${V(air, land)}`);
if (land) {
  const at = (dt: number): Row => rows.reduce((m, r) => (Math.abs(r.t - (land.t + dt)) < Math.abs(m.t - (land.t + dt)) ? r : m), land);
  const a = at(0);
  const b = at(1 / 60);
  const c = at(0.087);
  console.log(`  land vy ${V(rows[rows.indexOf(a) - 1], a)}  at 1/60 ${V(a, b)}  0.087 ${V(rows[rows.indexOf(c) - 1], c)}`);
}
const below = rows.filter((r) => r.stage === 'air' || r.stage === 'pole');
const worst = below.reduce((m, r) => (r.clearance < m.clearance ? r : m), below[0]);
console.log(`  lowest root clearance before the mat ${f3(worst.clearance)} m at t ${f3(worst.t)} (${worst.stage})`);
const rig = buildRig(sim.frame());
console.log(`  drawn rig: shoulder ${f3(rig.j.shoulderN.y)} hand ${f3(rig.j.handN.y)} pelvis ${f3(rig.j.pelvis.y)}`);

// the drawn air, every 0.05 s: where the body is, what it leans like
const airRows = rows.filter((r) => r.stage === 'air');
const firstAir = airRows[0];
console.log(
  `  at the release: cm y ${f3(firstAir?.cmY)}  cm vy ${f3(firstAir?.cmVy)}  hand y ${f3(firstAir?.handTopY)}  pole angle ${f3(firstAir ? Math.atan2(firstAir.f.poleHand.y - firstAir.f.tip.y, firstAir.f.poleHand.x - firstAir.f.tip.x) * DEG : NaN)} deg  bend ${f3(firstAir?.f.bend)}`,
);
console.log(`  psiRel ${f3(sim.plan.psiRel)} deg`);
console.log(`  airTurnT ${f4(sim.airTurnT)} s  (drawn air ends at ${f4(airRows[airRows.length - 1].pt)} s, p ${f4(airRows[airRows.length - 1].pt / sim.airTurnT)})`);
console.log('\n  air@   pelvis  head    ankleN  handN   up.x    up.y    cm y   root-cm');
for (let i = 0; i < airRows.length; i += 6) {
  const r = airRows[i];
  const f = r.f;
  const j = buildRig(f).j;
  console.log(
    `  ${f3(r.pt)}  ${f3(j.pelvis.y)}  ${f3(j.head.y)}  ${f3(j.ankleN.y)}  ${f3(j.handN.y)}   ${f3(f.up.x)}  ${f3(f.up.y)}   ${f3(r.cmY)}  ${f3(r.hipY - r.cmY)}`,
  );
}
