// Frame-by-frame anatomical audit. Prints a pose table through the vault and
// flags joint angles outside human range, plus any body part through the mat.
import { VaultSim, C, clearancePoints } from '../src/sim';
import { buildRig } from '../src/rig';

const D = Math.PI / 180;
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const dt = 1 / 240;
let swing = false;
let turn = false;

const norm = (v: { x: number; y: number }) => {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
};
const dot = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x * b.x + a.y * b.y;
const acosD = (v: number) => Math.acos(Math.max(-1, Math.min(1, v))) / D;

interface Flag {
  stage: string;
  t: number;
  what: string;
  val: number;
}
const flags: Flag[] = [];
const worstMat = { v: -99, key: '', t: 0, stage: '' };
const rows: string[] = [];
let lastPrint = -1;

while (sim.time < 14) {
  sim.step(dt);
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= 0.4) {
      swing = true;
      sim.swing();
    }
    if (!turn && sim.stageTime >= 1.0) {
      turn = true;
      sim.turn();
    }
  }
  const r = buildRig(sim.frame());
  const j = r.j;
  const up = norm({ x: j.neck.x - j.pelvis.x, y: j.neck.y - j.pelvis.y });
  const down = { x: -up.x, y: -up.y };
  const fwd = norm(r.fwd);

  const leg = (name: string, hip: typeof j.hipN, knee: typeof j.kneeN, ankle: typeof j.ankleN) => {
    const thigh = norm({ x: knee.x - hip.x, y: knee.y - hip.y });
    const shin = norm({ x: ankle.x - knee.x, y: ankle.y - knee.y });
    // 0 = leg in line with the torso (straight), 180 = folded against the chest
    const hipAng = acosD(dot(thigh, down));
    // signed: positive when the knee is toward the chest side
    const flex = hipAng * (dot(thigh, fwd) >= 0 ? 1 : -1);
    const interior = acosD(dot(thigh, shin));
    if (hipAng > 128) flags.push({ stage: sim.stage, t: sim.stageTime, what: 'hip flexion ' + name, val: hipAng });
    if (hipAng > 30 && hipAng < 100 && dot(thigh, fwd) < -0.3) flags.push({ stage: sim.stage, t: sim.stageTime, what: 'hip extension ' + name, val: -hipAng });
    if (interior > 152) flags.push({ stage: sim.stage, t: sim.stageTime, what: 'knee flex ' + name, val: interior });
    return { hipAng, flex, interior };
  };
  const arm = (name: string, sh: typeof j.shoulderN, el: typeof j.elbowN, ha: typeof j.handN) => {
    const hum = norm({ x: el.x - sh.x, y: el.y - sh.y });
    const fore = norm({ x: ha.x - el.x, y: ha.y - el.y });
    const elev = acosD(dot(hum, down)); // 0 hanging, 180 overhead
    const interior = acosD(dot(hum, fore));
    if (dot(hum, fwd) < -0.25 && elev < 66) flags.push({ stage: sim.stage, t: sim.stageTime, what: 'shoulder behind ' + name, val: -elev });
    if (interior < 12) flags.push({ stage: sim.stage, t: sim.stageTime, what: 'elbow closed ' + name, val: interior });
    return { elev, interior };
  };
  const n = leg('n', j.hipN, j.kneeN, j.ankleN);
  const f = leg('f', j.hipF, j.kneeF, j.ankleF);
  const an = arm('n', j.shoulderN, j.elbowN, j.handN);
  const af = arm('f', j.shoulderF, j.elbowF, j.handF);

  for (const p of clearancePoints(sim.frame())) {
    if (p.y - p.r < -0.05) flags.push({ stage: sim.stage, t: sim.stageTime, what: 'below floor ' + p.key, val: p.y - p.r });
    if (
      sim.stage !== 'run' &&
      p.x > C.MAT_X - C.MAT_HALF &&
      p.x < C.MAT_X + C.MAT_HALF &&
      p.y - p.r < C.MAT_TOP - 0.06 &&
      p.y > 0.3
    ) {
      const depth = C.MAT_TOP - (p.y - p.r);
      if (depth > 0.1) flags.push({ stage: sim.stage, t: sim.stageTime, what: 'inside mat ' + p.key, val: -depth });
      if (depth > worstMat.v) {
        worstMat.v = depth;
        worstMat.key = p.key;
        worstMat.t = sim.stageTime;
        worstMat.stage = sim.stage;
      }
    }
  }

  const bucket = Math.round(sim.stageTime * 20) / 20;
  if (sim.stage !== 'run' && bucket !== lastPrint) {
    lastPrint = bucket;
    rows.push(
      `${sim.stage.padEnd(4)} ${bucket.toFixed(2).padStart(4)}  hipN ${n.flex.toFixed(0).padStart(4)}  hipF ${f.flex
        .toFixed(0)
        .padStart(4)}  kneeN ${n.interior.toFixed(0).padStart(3)}  kneeF ${f.interior.toFixed(0).padStart(3)}  armN ${an.elev
        .toFixed(0)
        .padStart(3)}  armF ${af.elev.toFixed(0).padStart(3)}  elbowN ${an.interior.toFixed(0).padStart(3)}`,
    );
  }
  if (sim.stage === 'done') break;
}

console.log('\n=== POSE TABLE ===');
for (const row of rows) console.log(row);
console.log(`\n=== FLAGS (${flags.length}) ===`);
const counts = new Map<string, number>();
for (const fl of flags) counts.set(fl.what, (counts.get(fl.what) ?? 0) + 1);
for (const [k, v] of counts) console.log(`${k}: ${v} frames`);
for (const key of new Set(flags.map((f) => f.what))) {
  const first = flags.find((f) => f.what === key)!;
  const max = Math.max(...flags.filter((f) => f.what === key).map((f) => Math.abs(f.val)));
  console.log(`  ${key.padEnd(20)} first at ${first.stage} t=${first.t.toFixed(2)}  worst ${max.toFixed(0)}`);
}
console.log(worstMat.v > -99 ? `deepest mat penetration: ${worstMat.v.toFixed(2)} m (${worstMat.key}) at ${worstMat.stage} t=${worstMat.t.toFixed(2)}` : 'deepest mat penetration: none');
