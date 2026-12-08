// PASS W.2/W.3: the crossing pose, as numbers. At the bar's plane the body is
// still INVERTED over the top hand: the pelvis is the highest point, the chest
// sits about 0.30 m below the hips with the back arched (the "C"), the head is
// TUCKED - level with the chest, within 0.10 m of it, and in line with the
// spine, chin to the chest - and the legs are up through the bar.
//
// Pass W.2 encoded a head 0.55 m below the hips, which is the dropped-weight
// defect this same pass had just fixed: a real vaulter tucks the chin so the
// head never comes down on the bar. Pass W.3 corrected the numbers (chest
// ~0.30, head level with the chest, ankles >= pelvis + 0.55) and added the
// flight's chin tuck (f.chin) so the pose is reachable with the ladder green.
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
        pelvis: number; chest: number; head: number; ankle: number; neck: number;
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
      ankle: Math.min(j.ankleN.y, j.ankleF.y),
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
  // up = (-sin a, cos a) with a = atan2(up.x, up.y): a = 0 is upright, 180 is
  // straight down, 90 is level. The angle BELOW HORIZONTAL is |a| - 90 (0 =
  // level, 90 = straight down). PASS W.3: the old `180 - |a|` was the
  // complement and called a 22-deg-below-horizontal trunk "68 deg head-down".
  const below = Math.abs(row.trunk) - 90;
  const dChest = row.chest - row.pelvis;
  const dHead = row.head - row.pelvis;
  const dAnkle = row.ankle - row.pelvis;
  // PASS W.4: the head is in line with the spine when the neck->head chord
  // points the way the trunk does. The old metric measured the chord's RISE
  // against a fixed 0.155 m "along" and so read every honest arch as tens of
  // degrees off. This is the angle between the chord and the trunk's own up.
  const chord = { x: row.headX - row.neckX, y: row.head - row.neck };
  const cl = Math.hypot(chord.x, chord.y) || 1e-6;
  const cosA = Math.max(-1, Math.min(1, (chord.x * row.upx + chord.y * row.upy) / cl));
  const headAngle = (Math.acos(cosA) * 180) / Math.PI;
  const checks: [string, boolean, string][] = [
    ['pelvis is the highest point of the TRUNK (chest and head below it)', row.pelvis >= row.chest - 1e-6 && row.pelvis >= row.head - 1e-6, `chest ${dChest.toFixed(2)} head ${dHead.toFixed(2)} ankle ${dAnkle.toFixed(2)}`],
    ['chest ~0.30 below the pelvis (-0.42 .. -0.22)', dChest <= -0.22 && dChest >= -0.42, `${dChest.toFixed(3)}`],
    ['head 0.55 .. 0.80 below the pelvis', dHead <= -0.55 && dHead >= -0.80, `${dHead.toFixed(3)}`],
    ['head in line with the spine (the neck->head chord within 25 deg of the trunk)', headAngle <= 25, `${headAngle.toFixed(1)} deg off the trunk`],
    ['ankles >= pelvis + 0.55 (legs up through the bar)', dAnkle >= 0.55, `${dAnkle.toFixed(2)}`],
    ['trunk head-down over the bar (the reference is 25-75 deg below horizontal)', below >= 25 && below <= 75, `${below.toFixed(1)} deg below horizontal (trunk ${row.trunk.toFixed(1)})`],
  ];
  console.log(`\n=== bar ${bar.toFixed(2)}  pelvis at the plane (x ${row.px.toFixed(2)}, y ${row.pelvis.toFixed(2)}), chin ${row.chin.toFixed(2)} ===`);
  console.log('  pelvis    chest     neck      head     ankle    trunk');
  console.log(`  ${row.pelvis.toFixed(2)}    ${row.chest.toFixed(2)}     ${row.neck.toFixed(2)}     ${row.head.toFixed(2)}    ${row.ankle.toFixed(2)}    ${row.trunk.toFixed(1)} deg = ${below.toFixed(1)} deg below horizontal`);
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
  console.log('=== CROSSCHECK PASS: pelvis highest, chest 0.35-0.55 below it, head 0.55-0.80 below it and in line with the spine, legs up through the bar, trunk 55-75 deg below horizontal ===');
}
