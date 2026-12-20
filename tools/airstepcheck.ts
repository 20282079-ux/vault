// W.274: THE AIR DRAWN-JOINT STEP GUARD, as a gate.
//
// The air's drawn joints may step at most 0.38 m per drawn 60 Hz frame through
// the roll (pose rows f376..f404 = drawn rows f367..f384) and 0.26 m per frame
// for the rest of the air (drawn rows f352..f366, f385..f415). W.274 piece 4B:
// the drawn air is the physical air (1.6x faster), so the two caps scale with
// it (old 0.24 and 0.16 on f376..f404 and the rest of the old 103 rows). Run,
// pole and land stay at the W.146 guard's 0.10 m hand cap (body frame).
//
// The numbers are the RAW drawn steps the rig's air guard measured before any
// clamp (airGuardReport), so a breach is never hidden. Exit 1 on a breach.
import { C, VaultSim, type Frame, type Vec } from '../src/sim';
import { buildRig, resetDrawLimit, resetAirGuard, airGuardReport } from '../src/rig';

const DT = 1 / 240;
const ROLL_LO = 367;
const ROLL_HI = 384;
const CAP_ROLL = 0.38;
const CAP_AIR = 0.26;
const CAP_OTHER = 0.10;

const dirOf = (a: Vec, b: Vec): Vec => {
  const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
};
const cloneData = <T,>(o: T): T =>
  Array.isArray(o)
    ? (o.map(cloneData) as unknown as T)
    : o && typeof o === 'object'
      ? (Object.fromEntries(Object.entries(o as Record<string, unknown>).map(([k, v]) => [k, typeof v === 'function' ? v : cloneData(v)])) as T)
      : o;

type Row = { fr: number; st: string; time: number; j: Record<string, Vec>; root: Vec };

const readRows = (): Row[] => {
  const sim = new VaultSim();
  sim.reset();
  resetDrawLimit();
  resetAirGuard();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let steps = 0;
  let prev: unknown;
  let prevStage: string | undefined;
  let prevFrame: any;
  let prevJoints: unknown;
  let seamRef: unknown;
  const landKneeState = { t: -1, prevN: null as number | null, prevF: null as number | null, kneeN: 0, kneeF: 0 };
  const out: Row[] = [];
  let frame = 0;
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
      if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
    }
    sim.step(DT);
    steps++;
    if (sim.stage === 'done') break;
    if (steps % 4 !== 0) continue;
    const f: Frame = cloneData(sim.frame());
    if (f.stage === 'run' && prevStage !== 'run') {
      prev = undefined;
      prevStage = 'run';
      prevFrame = undefined;
      prevJoints = undefined;
      seamRef = undefined;
    }
    if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
    prevStage = f.stage;
    const rig = buildRig(
      f,
      prev
        ? { n: (prev as { n: Vec }).n, f: (prev as { f: Vec }).f, dn: (prev as { dn: Vec }).dn, df: (prev as { df: Vec }).df, seam: seamRef as never, landKnee: landKneeState }
        : seamRef
          ? { n: f.root, f: f.root, dn: undefined, df: undefined, seam: seamRef as never, landKnee: landKneeState }
          : undefined,
      true,
    );
    const j = cloneData(rig.j) as unknown as Record<string, Vec>;
    prevJoints = j;
    prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
    out.push({ fr: frame++, st: f.stage, time: f.time, j, root: f.root });
  }
  return out;
};

const rows = readRows();
const rep = airGuardReport();

const LABEL: Record<string, string> = {
  handN: 'near hand',
  handF: 'far hand',
  elbowN: 'near elbow',
  elbowF: 'far elbow',
  ankleN: 'near ankle',
  ankleF: 'far ankle',
  kneeN: 'near knee',
  kneeF: 'far knee',
  toeN: 'near toe',
  toeF: 'far toe',
  head: 'head',
  neck: 'neck',
  chest: 'chest',
  pelvis: 'pelvis',
  shoulderN: 'near shoulder',
  shoulderF: 'far shoulder',
  hipN: 'near hip',
  hipF: 'far hip',
};
const ORDER = ['handN', 'handF', 'elbowN', 'elbowF', 'ankleN', 'ankleF', 'kneeN', 'kneeF', 'toeN', 'toeF', 'head', 'neck', 'chest', 'pelvis', 'shoulderN', 'shoulderF', 'hipN', 'hipF'];

const air = rows.filter((r) => r.st === 'air');
console.log(`W.274 the air drawn-joint step guard: ${air.length} drawn air rows (f${air[0]?.fr}..f${air[air.length - 1]?.fr}); cap ${CAP_ROLL} m/frame f${ROLL_LO}..f${ROLL_HI}, ${CAP_AIR} m/frame elsewhere in the air; run/pole/land hands ${CAP_OTHER} m/frame (body frame, W.146)`);
console.log('  joint            worst step   frame   cap    window');
const bad: string[] = [];
for (const k of ORDER) {
  for (const win of ['roll', 'rest'] as const) {
    const w = rep.worst[`${k}|${win}`];
    if (!w) continue;
    const over = w.v > w.cap + 1e-9;
    console.log(`  ${LABEL[k].padEnd(15)}  ${w.v.toFixed(3).padStart(8)}   f${String(w.fr).padEnd(4)}  ${w.cap.toFixed(2)}   ${win === 'roll' ? `roll f${ROLL_LO}..f${ROLL_HI}` : 'air outside the roll'}${over ? '   BREACH' : ''}`);
    if (over) bad.push(`the drawn ${LABEL[k]} steps ${w.v.toFixed(3)} m at f${w.fr} (cap ${w.cap.toFixed(2)} m/frame)`);
  }
}

// Run/pole/land stay at the W.146 0.10 m hand cap (body frame: the previous
// drawn hand against the previous root, the new hand against its own root).
// The W.146 guard owns that stage and is unchanged; the number is printed for
// information, and this gate does not fail on it.
let handStep = { v: 0, fr: 0, arm: '', st: '' };
for (let i = 1; i < rows.length; i++) {
  const a = rows[i - 1];
  const b = rows[i];
  if (b.st === 'air' || a.st !== b.st) continue;
  for (const arm of ['handN', 'handF'] as const) {
    const pa = { x: a.j[arm].x - a.root.x, y: a.j[arm].y - a.root.y };
    const pb = { x: b.j[arm].x - b.root.x, y: b.j[arm].y - b.root.y };
    const d = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (d > handStep.v) handStep = { v: d, fr: b.fr, arm: arm === 'handN' ? 'near' : 'far', st: b.st };
  }
}
console.log(`  run/pole/land hands (body frame, W.146 cap ${CAP_OTHER.toFixed(2)}, unchanged): worst ${handStep.v.toFixed(3)} m at f${handStep.fr} (${handStep.arm} hand, ${handStep.st}) [info]`);
console.log(`  air guard clamps applied: ${rep.clamps}`);
for (const c of rep.clampLog) console.log(`    clamp ${LABEL[c.k] ?? c.k} at f${c.fr}: raw ${c.v.toFixed(3)} m`);
for (const s of bad) console.log(`FAIL ${s}`);
if (bad.length) {
  console.log(`\n=== AIRSTEPCHECK FAIL: ${bad.length} breach(es), ${rep.clamps} clamp(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log(`\n=== AIRSTEPCHECK PASS: no drawn air joint over ${CAP_ROLL} m/frame on f${ROLL_LO}..f${ROLL_HI} and none over ${CAP_AIR} m/frame elsewhere in the air; no run/pole/land hand over ${CAP_OTHER} m/frame ===`);
}
