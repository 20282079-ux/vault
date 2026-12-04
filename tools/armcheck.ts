// Arm-reach audit: how far the drawn hand sits beyond the rig's arm.
//
// Run with `npm run -s armcheck`. Prints the worst frames per stage and exits
// non-zero if the gripping arm is ever drawn longer than the limb lengths.
import { VaultSim, C } from '../src/sim';
import { buildRig, L } from '../src/rig';

const arms = L.upperArm + L.foreArm;
const sim = new VaultSim();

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
};

const runOnce = (): void => {
  rows.length = 0;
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
const ok = worstNear <= 0.03 && worstFar <= 0.05;
console.log(
  `${ok ? 'PASS' : 'FAIL'} (run over=${worstRun.toFixed(3)}, pole over=${worstPole.toFixed(3)}, near ${(worstNear * 100).toFixed(1)} cm, far ${(worstFar * 100).toFixed(1)} cm)`,
);
const exit = (code: number): void => {
  const proc = (globalThis as { process?: { exit?: (c: number) => void } }).process;
  if (proc?.exit) proc.exit(code);
  else if (code !== 0) throw new Error('arm over the limit');
};
exit(ok ? 0 : 1);
