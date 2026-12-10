// PASS W.73: the crossing pose, as numbers - the guard for the reverse C the
// owner asked for. W.2/W.3's checks described the old legs-UP crossing (the
// ankles 0.55 m above the pelvis); W.73 puts the pelvis highest at the plane
// and the legs long and down:
//
//   peak    the pelvis is the highest joint: above both shoulders by >= 0.25 m,
//           above the chest, the head and both ankles.
//   trail   the chest ~0.30 m below the pelvis, the head 0.55-0.80 m below it,
//           and the head in line with the arched spine (the neck->head chord
//           within 25 deg of the trunk's up).
//   legs    the ankles are BELOW the pelvis at the plane (the reverse C, not a
//           handstand) and the trunk is head-down over the bar (25-75 deg below
//           horizontal).
//
// The detailed W.73 drop/order/spine gates live in tools/archcheck.ts; this
// tool keeps the crossing pose measurable at all three competition bars.
//
//   npx tsx tools/crosscheck.ts
import { C, VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

const BARS = [4.9, 5.9, 6.05];
let bad = 0;
for (const bar of BARS) {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swung = false;
  let turned = false;
  let n = 0;
  let row:
    | {
        pelvis: number; chest: number; head: number; shoulder: number; ankle: number; neck: number;
        trunk: number; px: number; chin: number;
        neckX: number; headX: number; upx: number; upy: number;
      }
    | null = null;
  while (sim.stage !== 'done' && n++ < 8000) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    if (row || sim.stage !== 'air') continue;
    const f = sim.frame();
    const j = buildRig(f).j;
    if (j.pelvis.x < C.BAR_X) continue;
    row = {
      pelvis: j.pelvis.y,
      chest: j.chest.y,
      neck: j.neck.y,
      head: j.head.y,
      shoulder: Math.max(j.shoulderN.y, j.shoulderF.y),
      // the HIGHER ankle: "above both ankles" is a max over the pair
      ankle: Math.max(j.ankleN.y, j.ankleF.y),
      trunk: (Math.atan2(f.up.x, f.up.y) * 180) / Math.PI,
      px: j.pelvis.x,
      chin: f.chin ?? 0,
      neckX: j.neck.x,
      headX: j.head.x,
      upx: f.up.x,
      upy: f.up.y,
    };
  }
  if (!row) {
    console.log(`bar ${bar.toFixed(2)}: no frame with the pelvis at the plane`);
    bad++;
    continue;
  }
  const below = Math.abs(row.trunk) - 90;
  const dChest = row.chest - row.pelvis;
  const dHead = row.head - row.pelvis;
  const dShoulder = row.shoulder - row.pelvis;
  const dAnkle = row.ankle - row.pelvis;
  const chord = { x: row.headX - row.neckX, y: row.head - row.neck };
  const cl = Math.hypot(chord.x, chord.y) || 1e-6;
  const cosA = Math.max(-1, Math.min(1, (chord.x * row.upx + chord.y * row.upy) / cl));
  const headAngle = (Math.acos(cosA) * 180) / Math.PI;
  const checks: [string, boolean, string][] = [
    ['pelvis is the highest joint (shoulders, chest, head and both ankles below it)', row.pelvis >= row.shoulder - 1e-6 && row.pelvis >= row.chest - 1e-6 && row.pelvis >= row.head - 1e-6 && row.pelvis >= row.ankle - 1e-6, `shoulder ${dShoulder.toFixed(2)} chest ${dChest.toFixed(2)} head ${dHead.toFixed(2)} ankle ${dAnkle.toFixed(2)}`],
    ['shoulders >= 0.25 below the pelvis (the hips lead)', dShoulder <= -0.25, `${dShoulder.toFixed(3)}`],
    ['chest ~0.30 below the pelvis (-0.42 .. -0.22)', dChest <= -0.22 && dChest >= -0.42, `${dChest.toFixed(3)}`],
    ['head 0.55 .. 0.80 below the pelvis', dHead <= -0.55 && dHead >= -0.80, `${dHead.toFixed(3)}`],
    ['head in line with the spine (the neck->head chord within 25 deg of the trunk)', headAngle <= 25, `${headAngle.toFixed(1)} deg off the trunk`],
    ['ankles BELOW the pelvis at the plane (the reverse C, legs long and down)', dAnkle < 0, `${dAnkle.toFixed(3)}`],
    ['trunk head-down over the bar (the reference is 25-75 deg below horizontal)', below >= 25 && below <= 75, `${below.toFixed(1)} deg below horizontal (trunk ${row.trunk.toFixed(1)})`],
  ];
  console.log(`\n=== bar ${bar.toFixed(2)}  pelvis at the plane (x ${row.px.toFixed(2)}, y ${row.pelvis.toFixed(2)}), chin ${row.chin.toFixed(2)} ===`);
  console.log('  pelvis    shoulder  chest     neck      head     ankle    trunk');
  console.log(`  ${row.pelvis.toFixed(2)}     ${row.shoulder.toFixed(2)}     ${row.chest.toFixed(2)}     ${row.neck.toFixed(2)}     ${row.head.toFixed(2)}    ${row.ankle.toFixed(2)}    ${row.trunk.toFixed(1)} deg = ${below.toFixed(1)} deg below horizontal`);
  for (const [name, ok, val] of checks) {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}  (${val})`);
    if (!ok) bad++;
  }
}
console.log('');
if (bad) {
  console.log(`=== CROSSCHECK FAIL: ${bad} assertion(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('=== CROSSCHECK PASS: pelvis highest (shoulders 0.25+ below, chest ~0.30, head 0.55-0.80 and in line), ankles below the pelvis, trunk 25-75 deg below horizontal ===');
}
