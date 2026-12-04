// Arm-reach audit: how far the drawn hand sits beyond the rig's arm.
//
// Run with `npm run -s armcheck`. Prints the worst frames per stage and exits
// non-zero if the gripping arm is ever drawn longer than the limb lengths.
import { VaultSim, C } from '../src/sim';
import { buildRig, L } from '../src/rig';
import { polePoint } from '../src/pole';

const arms = L.upperArm + L.foreArm;
const sim = new VaultSim();

const norm = (v: { x: number; y: number }) => {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
};
const dot = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x * b.x + a.y * b.y;
const interior = (sh: { x: number; y: number }, el: { x: number; y: number }, ha: { x: number; y: number }) =>
  Math.acos(Math.max(-1, Math.min(1, dot(norm({ x: sh.x - el.x, y: sh.y - el.y }), norm({ x: ha.x - el.x, y: ha.y - el.y }))))) * (180 / Math.PI);

type Row = {
  st: string;
  stt: number;
  t: number;
  arm: number;
  over: number;
  near: number;
  far: number;
  hang: number;
  d: number;
};
const rows: Row[] = [];
type ArmPose = { stt: number; top: number; bottom: number };
const polePoses: ArmPose[] = [];

const probe = (label: string): void => {
  const f = sim.frame();
  const rig = buildRig(f);
  if (!f.handTop) return;
  const j = rig.j;
  const spanN = Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y);
  const spanF = Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y);
  const span = Math.max(spanN, spanF);
  rows.push({
    st: label,
    stt: +sim.stageTime.toFixed(3),
    t: +sim.time.toFixed(3),
    arm: +span.toFixed(3),
    over: +(span - arms).toFixed(3),
    near: +(spanN - arms).toFixed(3),
    far: +(spanF - arms).toFixed(3),
    hang: +rig.stretch.toFixed(3),
    d: +Math.hypot(f.handTop.x - f.root.x, f.handTop.y - f.root.y).toFixed(3),
  });
  if (label === 'pole') {
    polePoses.push({
      stt: +sim.stageTime.toFixed(3),
      top: interior(j.shoulderN, j.elbowN, j.handN),
      bottom: interior(j.shoulderF, j.elbowF, j.handF),
    });
  }
};

const runOnce = (): void => {
  rows.length = 0;
  polePoses.length = 0;
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  sim.onStrideCycle = null;
  let swingDone = false;
  let turnDone = false;
  for (let i = 0; i < 60 * 240 && sim.stage === 'run'; i++) {
    probe('run');
    sim.step(1 / 240);
  }
  probe('pole');
  for (let i = 0; i < 240 * 20 && sim.stage === 'pole'; i++) {
    if (!swingDone && sim.stageTime >= C.SWING_IDEAL) {
      swingDone = true;
      sim.swing();
    }
    if (!turnDone && sim.stageTime >= C.TURN_IDEAL) {
      turnDone = true;
      sim.turn();
    }
    probe('pole');
    sim.step(1 / 240);
  }
  sim.swing();
  for (let i = 0; i < 240 * 10 && sim.stage !== 'done'; i++) {
    probe(sim.stage);
    sim.step(1 / 240);
  }
};

runOnce();

const worstOf = (label: string): Row | null => {
  const sel = rows.filter((r) => r.st === label);
  if (!sel.length) return null;
  return sel.reduce((a, b) => (b.over > a.over ? b : a));
};
const report = (label: string): void => {
  const w = worstOf(label);
  const n = rows.filter((r) => r.st === label).length;
  if (!w) {
    console.log(`${label.padEnd(4)} (no frames)`);
    return;
  }
  console.log(
    `${label.padEnd(4)} frames=${String(n).padStart(4)}  worst span=${w.arm.toFixed(3)}  over=${w.over.toFixed(3)} m  (near ${(w.near * 100).toFixed(1)} cm, far ${(w.far * 100).toFixed(1)} cm)  at stage t=${w.stt} (sim t=${w.t})  hang=${w.hang}  hand->root=${w.d}`,
  );
};
report('run');
report('pole');
report('air');
report('land');

const runTail = rows.filter((r) => r.st === 'run').slice(-10);
console.log('last run frames (span / over / hang):');
console.log(runTail.map((r) => `${r.arm.toFixed(2)}/${r.over.toFixed(2)}/${r.hang.toFixed(2)}`).join('  '));
const poleHead = rows.filter((r) => r.st === 'pole').slice(0, 12);
console.log('first pole frames (t / span / over / hang):');
console.log(poleHead.map((r) => `${r.stt}:${r.arm.toFixed(2)}/${r.over.toFixed(2)}/${r.hang.toFixed(2)}`).join('  '));

console.log(`arm limit ${arms.toFixed(3)} m (upper ${L.upperArm} + fore ${L.foreArm})`);
const worstRun = worstOf('run')?.over ?? 0;
const worstPole = worstOf('pole')?.over ?? 0;
// the near arm is the one facing the camera; the far one rides behind it, so a
// few extra cm there are hidden by the body and the pole itself
const worstNear = rows.reduce((a, r) => Math.max(a, r.near), -9);
const worstFar = rows.reduce((a, r) => Math.max(a, r.far), -9);
// The pole pose itself, not only its reach: the lower (press) arm has to stay
// extended through the press, and the top arm carries the bit of tiny leniency.
// The plant blend in and the turn release are separate windows.
const pressing = polePoses.filter((p) => p.stt >= 0.3 && p.stt <= 0.78);
const invert = polePoses.filter((p) => p.stt >= 0.84 && p.stt <= 1.06);
const topMin = pressing.length ? Math.min(...pressing.map((p) => p.top)) : 0;
const topMax = pressing.length ? Math.max(...pressing.map((p) => p.top)) : 0;
const bottomMin = pressing.length ? Math.min(...pressing.map((p) => p.bottom)) : 0;
const bottomMax = pressing.length ? Math.max(...pressing.map((p) => p.bottom)) : 0;
const topSpread = topMax - topMin;
const bottomSpread = bottomMax - bottomMin;
const invertTopMin = invert.length ? Math.min(...invert.map((p) => p.top)) : 0;
const invertTopMax = invert.length ? Math.max(...invert.map((p) => p.top)) : 0;
const poseOk = pressing.length > 0 && invert.length > 0 &&
  topMin >= 150 && topMax <= 170 && topSpread <= 12 &&
  bottomMin >= 160 && bottomMax <= 175 && bottomSpread <= 6 &&
  bottomMin > topMax + 4 &&
  // the top arm keeps its leniency through the invert instead of locking
  invertTopMin >= 150 && invertTopMax <= 168;
console.log(
  `arm pose: top press ${topMin.toFixed(1)}..${topMax.toFixed(1)} deg (spread ${topSpread.toFixed(1)}), ` +
    `bottom press ${bottomMin.toFixed(1)}..${bottomMax.toFixed(1)} deg (spread ${bottomSpread.toFixed(1)}), ` +
  `invert top ${invertTopMin.toFixed(1)}..${invertTopMax.toFixed(1)} deg`,
);
// A graded-down attempt falls back toward the hanging body. That fallback used
// to solve the top hand only, so on a late tap the far shoulder ended up 0.66 m
// from a 0.62 m arm and the clamp drew the lower hand up to 8 cm off the pole.
// Both hands must stay on the pole whatever the tap quality.
const lateTap = (): { gap: number; span: number } => {
  const s = new VaultSim();
  s.reset();
  s.runQ = 1;
  s.plantQ = 0.8;
  let swung = false;
  let turned = false;
  let gap = 0;
  let span = 0;
  for (let i = 0; i < 240 * 40 && s.stage !== 'done'; i++) {
    if (s.stage === 'pole') {
      if (!swung && s.stageTime >= C.SWING_IDEAL) {
        swung = true;
        s.swing();
      }
      if (!turned && s.stageTime >= C.TURN_IDEAL + 0.04) {
        turned = true;
        s.turn();
      }
    }
    s.step(1 / 240);
    if (s.stage !== 'pole' || s.stageTime <= 0.3 || s.stageTime >= 1.0) continue;
    const f = s.frame();
    if (!f.handLow || !f.handTop) continue;
    const grip = polePoint({ x: C.BOX_X, y: C.BOX_Y }, f.handTop, f.bend, 1 - C.GRIP_GAP / C.GRIP);
    gap = Math.max(gap, Math.hypot(f.handLow.x - grip.x, f.handLow.y - grip.y));
    const r = buildRig(f);
    span = Math.max(span, Math.hypot(r.j.handF.x - r.j.shoulderF.x, r.j.handF.y - r.j.shoulderF.y));
  }
  return { gap, span };
};
const late = lateTap();
const lateOk = late.gap <= 0.015 && late.span <= arms;
console.log(
  `late-tap grip: lower hand off the pole ${(late.gap * 100).toFixed(1)} cm, far span ${late.span.toFixed(3)} m`,
);
const ok = worstNear <= 0.03 && worstFar <= 0.05 && poseOk && lateOk;
console.log(
  `${ok ? 'PASS' : 'FAIL'} (run over=${worstRun.toFixed(3)}, pole over=${worstPole.toFixed(3)}, near ${(worstNear * 100).toFixed(1)} cm, far ${(worstFar * 100).toFixed(1)} cm, pose=${poseOk ? 'ok' : 'bad'})`,
);
const exit = (code: number): void => {
  const proc = (globalThis as { process?: { exit?: (c: number) => void } }).process;
  if (proc?.exit) proc.exit(code);
  else if (code !== 0) throw new Error('arm over the limit');
};
exit(ok ? 0 : 1);
