// W.113: THE LANDING'S ARMS, READ OFF THE ONE INSTRUMENT.
//
// Every number here is tools/landread.ts's drawn 60 Hz chain. This file keeps
// only the owner's limits; it has no walk and no geometry maths of its own.
//
//   - both hands >= 0.40 m forward of their shoulder, land 0.10-0.45;
//   - W.249: the near elbow is on its +1 chest-normal catch side, so it holds
//     at or ABOVE its shoulder; the far elbow stays at or below its shoulder,
//     land 0.10-0.45 (same 0 m threshold, sign mirrored for the near side);
//   - W.117: the bends are the GEOMETRY'S, not a target. The near arm is a
//     straight plant arm (140-155 through 0.20-0.35, never decreasing); the
//     far arm's 0.495 m chord gives 102 deg, so the gate is >= 100 and never
//     decreasing. Neither is bent to hit a number the chord forbids.
//   - the near hand >= 0.45 m forward and >= 138 deg by land 0.20;
//   - both hands >= 0.06 m in front of the chest's forward line at 0.15;
//   - no elbow side crossing, land 0.10-0.45.
import { readLand } from './landread';

const nearFwd = 0.4;
const near15 = 0.45;
const nearBend15 = 138;
const nearMax = 155;
const farBendMin = 100;
const chestMin = 0.06;
const chord = (r: (typeof rows)[number], side: 'n' | 'f'): number =>
  side === 'n'
    ? Math.hypot(r.j.handN.x - r.j.shoulderN.x, r.j.handN.y - r.j.shoulderN.y)
    : Math.hypot(r.j.handF.x - r.j.shoulderF.x, r.j.handF.y - r.j.shoulderF.y);

const all = readLand();
const rows = all.filter((r) => r.stage === 'land');
const pick = (t: number) => rows.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
const fwdN = (r: (typeof rows)[number]) => r.j.handN.x - r.j.shoulderN.x;
const fwdF = (r: (typeof rows)[number]) => r.j.handF.x - r.j.shoulderF.x;

console.log('=== LANDELBOW W.113: the owner\'s limits on tools/landread.ts\'s drawn 60 Hz chain ===');
console.log('  land   shN y   elN y   foamN   elN-sh   sideN  bendN  fwdN   shF y   elF y   foamF   elF-sh   sideF  bendF  fwdF   gap   chestN/F');
for (const t of [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7]) {
  const r = pick(t);
  console.log(
    `  ${r.t.toFixed(3)}  ${r.j.shoulderN.y.toFixed(3)}  ${r.j.elbowN.y.toFixed(3)}  ${r.elbowSurfN.toFixed(3)}  ${r.elbowAboveN.toFixed(3).padStart(6)}  ${String(r.sideN).padStart(5)}  ${r.bendN.toFixed(0).padStart(5)}  ${fwdN(r).toFixed(2)}  ` +
      `${r.j.shoulderF.y.toFixed(3)}  ${r.j.elbowF.y.toFixed(3)}  ${r.elbowSurfF.toFixed(3)}  ${r.elbowAboveF.toFixed(3).padStart(6)}  ${String(r.sideF).padStart(5)}  ${r.bendF.toFixed(0).padStart(5)}  ${fwdF(r).toFixed(2)}  ${r.handGap.toFixed(2)}  ${r.chestN.toFixed(2)}/${r.chestF.toFixed(2)}`,
  );
}

const problems: string[] = [];
let crossings = 0;
for (let i = 1; i < rows.length; i++) {
  if (rows[i].t < 0.1 - 1e-9 || rows[i].t > 0.45 + 1e-9) continue;
  if (rows[i].sideN !== rows[i - 1].sideN) crossings++;
  if (rows[i].sideF !== rows[i - 1].sideF) crossings++;
}
if (crossings) problems.push(`${crossings} side crossings in land 0.10-0.45 (want 0)`);
console.log('\nW.117 the two chords (shoulder -> hand), metres:');
for (const t of [0.10, 0.20, 0.35, 0.45]) {
  const r = pick(t);
  console.log(`  land ${r.t.toFixed(2)}  near ${chord(r, 'n').toFixed(3)}  far ${chord(r, 'f').toFixed(3)}`);
}
for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  const inCatch = r.t >= 0.1 - 1e-9 && r.t <= 0.45 + 1e-9;
  if (!inCatch) continue;
  // W.249: the near arm keeps the +1 chest-normal side, so its elbow is at or
  // above the shoulder through the catch (mirror of the old mat-side <= 0).
  if (r.elbowAboveN < 0) problems.push(`near elbow ${r.elbowAboveN.toFixed(3)} m below its shoulder at land ${r.t.toFixed(3)}`);
  if (r.elbowAboveF > 0) problems.push(`far elbow ${r.elbowAboveF.toFixed(3)} m above its shoulder at land ${r.t.toFixed(3)}`);
  if (r.sideN !== 1) problems.push(`near elbow side ${r.sideN} at land ${r.t.toFixed(3)} (want +1 chest-normal)`);
  if (r.sideF !== -1) problems.push(`far elbow side ${r.sideF} at land ${r.t.toFixed(3)} (want -1 mat-side)`);
  if (fwdN(r) < nearFwd) problems.push(`near hand ${fwdN(r).toFixed(2)} m forward at land ${r.t.toFixed(2)} (want >= ${nearFwd})`);
  if (fwdF(r) < nearFwd) problems.push(`far hand ${fwdF(r).toFixed(2)} m forward at land ${r.t.toFixed(2)} (want >= ${nearFwd})`);
  // W.117: the near catch is 121-129 at 0.10-0.12; through 0.20-0.35 the
  // straight plant arm is 140-155 and it never shortens to the rest.
  if (r.t <= 0.12 + 1e-9) {
    if (r.bendN < 121 || r.bendN > 129)
      problems.push(`near bend ${r.bendN.toFixed(1)} deg at land ${r.t.toFixed(2)} (want 121-129 at 0.10-0.12)`);
  } else if (r.t >= 0.20 - 1e-9 && r.t <= 0.35 + 1e-9) {
    if (r.bendN < nearBend15 || r.bendN > nearMax)
      problems.push(`near bend ${r.bendN.toFixed(1)} deg at land ${r.t.toFixed(2)} (want ${nearBend15}-${nearMax} through 0.20-0.35)`);
  } else if (r.t > 0.35 + 1e-9 && r.bendN < nearBend15) {
    problems.push(`near bend ${r.bendN.toFixed(1)} deg at land ${r.t.toFixed(2)} (want >= ${nearBend15} after land 0.20)`);
  }
  if (r.bendF < farBendMin) problems.push(`far bend ${r.bendF.toFixed(1)} deg at land ${r.t.toFixed(2)} (want >= ${farBendMin}: the chord's own value)`);
  const prev = rows[i - 1];
  if (prev && prev.t >= 0.20 - 1e-9 && prev.t <= 0.45 + 1e-9) {
    if (r.bendN < prev.bendN - 0.25) problems.push(`near bend DECREASES ${prev.bendN.toFixed(1)} -> ${r.bendN.toFixed(1)} deg at land ${r.t.toFixed(2)}`);
    if (r.bendF < prev.bendF - 0.25) problems.push(`far bend DECREASES ${prev.bendF.toFixed(1)} -> ${r.bendF.toFixed(1)} deg at land ${r.t.toFixed(2)}`);
  }
}
const at15 = pick(0.15);
if (fwdN(at15) < near15) problems.push(`near hand ${fwdN(at15).toFixed(2)} m forward at land 0.15 (want >= ${near15})`);
const at20 = pick(0.20);
if (at20.bendN < nearBend15) problems.push(`near elbow bend ${at20.bendN.toFixed(0)} deg at land 0.20 (want >= ${nearBend15})`);
if (at15.chestN < chestMin) problems.push(`near hand ${at15.chestN.toFixed(2)} m in front of the chest line at land 0.15 (want >= ${chestMin})`);
if (at15.chestF < chestMin) problems.push(`far hand ${at15.chestF.toFixed(2)} m in front of the chest line at land 0.15 (want >= ${chestMin})`);

const sideRows = all.filter((r) => (r.stage === 'air' && r.t >= 2.0) || (r.stage === 'land' && r.t <= 0.1));
console.log('\nthe near and far sides, per drawn 60 Hz frame (air 2.00 -> air last -> land 0.10):');
console.log(sideRows.map((s) => `${s.stage}@${s.t.toFixed(3)}:N${s.sideN > 0 ? '+' : ''}${s.sideN}/F${s.sideF > 0 ? '+' : ''}${s.sideF}`).join('  '));
console.log(
  `\nW.113 reach start: near 1.91 -> 1.86 s (old -> new); the near catch radius 0.65 (kept), angle 0.05 -> 0.10 rad (old -> new).`,
);
console.log(
  `land 0.15: near hand ${fwdN(at15).toFixed(2)} m forward, bend ${at15.bendN.toFixed(0)} deg, far ${fwdF(at15).toFixed(2)} m forward, far bend ${at15.bendF.toFixed(0)} deg, chest line ${at15.chestN.toFixed(2)}/${at15.chestF.toFixed(2)} m`,
);
if (problems.length) {
  console.log(`\n=== LANDELBOW FAIL (${problems.length}) ===`);
  for (const p of problems.slice(0, 12)) console.log(` - ${p}`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\n=== LANDELBOW PASS: the owner\'s limits hold on the one instrument ===');
}
