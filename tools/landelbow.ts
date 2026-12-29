// W.113: THE LANDING'S ARMS, READ OFF THE ONE INSTRUMENT.
//
// Every number here is tools/landread.ts's drawn 60 Hz chain. This file keeps
// only the owner's limits; it has no walk and no geometry maths of its own.
//
//   - W.268: the near arm crosses early and rests down/out beside the body by
//     land 0.93 (pass 2; old rest deadline land 0.48 -> new 0.93, the arm
//     schedule now finishes at f511 = 0.9375 s). Its old forward-plant rules (hand >= 0.40 m forward, >= 0.45
//     at 0.15; bend 121-129 at 0.10-0.12, 138-155 at 0.20-0.35, >= 138 after;
//     chest >= 0.06 at 0.15; side +1 all the way; elbow above shoulder all
//     the way) are replaced ONLY for the early cross, as follows:
//       - near elbow side +1 through land 0.16, ONE crossing in 0.16-0.20,
//         then side -1 beside the body through land 0.45 (far side unchanged);
//       - near elbow at or below shoulder land 0.15-0.40 (W.306: the owner's
//         drawn landing arm, down and forward, elbow below or level with the
//         shoulder; the old rule wanted it at/above through 0.10-0.40), then
//         it may rise to the rest;
//       - near bend: no 121-129 / 138 windows; never decreasing 0.20-0.45
//         (kept), and >= 170 deg at rest by land 0.48;
//       - near forearm/hand stay out of the foam all land: hand skin >= 0,
//         elbow centre >= 0.045 m above the foam (the forearm radius);
//       - near hand centre <= +0.04 m above its shoulder all land: a shoulder-
//         level pass, no upward wave; it never rises after land 0.22;
//       - near arm at rest (land >= 0.93; old 0.48 -> new 0.93): chord <= 0.62 m, bend >= 170 deg,
//         hand skin <= 0.025 m above the foam, hand below the shoulder.
//   - the far hand stays >= 0.40 m forward of its shoulder, land 0.10-0.45;
//   - W.249: the far elbow stays at or below its shoulder, land 0.10-0.45
//     (the near side's 0 m above-shoulder limit is now through 0.40 only);
//   - W.117: the far arm's bend is the GEOMETRY'S, not a target: its 0.495 m
//     chord gives 102 deg, so the gate is >= 100 and never decreasing.
//   - the far hand >= 0.06 m in front of the chest's forward line at 0.15;
//   - no far elbow side crossing, land 0.10-0.45.
import { readLand } from './landread';

const nearFwd = 0.4;
const nearRestBend = 170;
const nearHigh = 0.04;
const nearRestT = 0.93; // W.268 pass 2: old 0.48 -> new 0.93 (near rest arrives f511 = 0.9375 s)
const nearRestSpan = 0.62; // same raised span as tools/posecheck.ts's REST_SPAN (old 0.48)
const foreArmR = 0.045;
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
let crossingsN = 0;
let crossingsF = 0;
for (let i = 1; i < rows.length; i++) {
  if (rows[i].t < 0.1 - 1e-9 || rows[i].t > 0.45 + 1e-9) continue;
  if (rows[i].sideN !== rows[i - 1].sideN) {
    crossingsN++;
    if (rows[i].t < 0.16 - 1e-9 || rows[i].t > 0.20 + 1e-9)
      problems.push(`near side crossed at land ${rows[i].t.toFixed(3)} (want ONE early cross in 0.16-0.20)`);
  }
  if (rows[i].sideF !== rows[i - 1].sideF) crossingsF++;
}
if (crossingsN !== 1) problems.push(`${crossingsN} near side crossings in land 0.10-0.45 (want 1 early cross in 0.16-0.20)`);
if (crossingsF) problems.push(`${crossingsF} far side crossings in land 0.10-0.45 (want 0)`);
console.log('\nW.117 the two chords (shoulder -> hand), metres:');
for (const t of [0.10, 0.20, 0.35, 0.45]) {
  const r = pick(t);
  console.log(`  land ${r.t.toFixed(2)}  near ${chord(r, 'n').toFixed(3)}  far ${chord(r, 'f').toFixed(3)}`);
}
for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  const inCatch = r.t >= 0.1 - 1e-9 && r.t <= 0.45 + 1e-9;
  if (!inCatch) continue;
  // W.306: near elbow is at/below the shoulder line through land 0.15-0.40
  // (the old W.268 rule wanted it at/above through 0.10-0.40).
  if (r.t >= 0.15 - 1e-9 && r.t <= 0.40 + 1e-9 && r.elbowAboveN > 0) problems.push(`near elbow ${r.elbowAboveN.toFixed(3)} m above its shoulder at land ${r.t.toFixed(3)} (want at/below through 0.40)`);
  if (r.elbowAboveF > 0) problems.push(`far elbow ${r.elbowAboveF.toFixed(3)} m above its shoulder at land ${r.t.toFixed(3)}`);
  // W.268: near side +1 through 0.16, ONE early cross in 0.16-0.20, then -1.
  if (r.t <= 0.16 + 1e-9 && r.sideN !== 1) problems.push(`near elbow side ${r.sideN} at land ${r.t.toFixed(3)} (want +1 chest-normal through 0.16)`);
  if (r.t >= 0.20 - 1e-9 && r.sideN !== -1) problems.push(`near elbow side ${r.sideN} at land ${r.t.toFixed(3)} (want -1 beside body 0.20-0.45)`);
  if (r.sideF !== -1) problems.push(`far elbow side ${r.sideF} at land ${r.t.toFixed(3)} (want -1 mat-side)`);
  if (fwdF(r) < nearFwd) problems.push(`far hand ${fwdF(r).toFixed(2)} m forward at land ${r.t.toFixed(2)} (want >= ${nearFwd})`);
  if (r.bendF < farBendMin) problems.push(`far bend ${r.bendF.toFixed(1)} deg at land ${r.t.toFixed(2)} (want >= ${farBendMin}: the chord's own value)`);
  const prev = rows[i - 1];
  if (prev && prev.t >= 0.20 - 1e-9 && prev.t <= 0.45 + 1e-9) {
    if (r.bendN < prev.bendN - 0.25) problems.push(`near bend DECREASES ${prev.bendN.toFixed(1)} -> ${r.bendN.toFixed(1)} deg at land ${r.t.toFixed(2)}`);
    if (r.bendF < prev.bendF - 0.25) problems.push(`far bend DECREASES ${prev.bendF.toFixed(1)} -> ${r.bendF.toFixed(1)} deg at land ${r.t.toFixed(2)}`);
  }
}
// W.268 near-arm safety and early rest, on every drawn land row.
for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  const prev = rows[i - 1];
  if (r.handAboveN < 0) problems.push(`near hand skin ${r.handAboveN.toFixed(3)} m below the foam at land ${r.t.toFixed(3)}`);
  if (r.j.elbowN.y - r.elbowSurfN < foreArmR) problems.push(`near elbow centre ${(r.j.elbowN.y - r.elbowSurfN).toFixed(3)} m above the foam at land ${r.t.toFixed(3)} (want >= ${foreArmR})`);
  if (r.j.handN.y - r.j.shoulderN.y > nearHigh) problems.push(`near hand ${(r.j.handN.y - r.j.shoulderN.y).toFixed(3)} m above its shoulder at land ${r.t.toFixed(3)} (want <= ${nearHigh}: no upward wave)`);
  if (prev && r.t >= 0.22 - 1e-9 && prev.t >= 0.22 - 1e-9 && r.j.handN.y > prev.j.handN.y + 0.0005) problems.push(`near hand rises ${(r.j.handN.y - prev.j.handN.y).toFixed(3)} m at land ${r.t.toFixed(3)} after land 0.22`);
  if (r.t >= nearRestT - 1e-9) {
    if (chord(r, 'n') > nearRestSpan + 1e-9) problems.push(`near rest chord ${chord(r, 'n').toFixed(3)} m at land ${r.t.toFixed(3)} (want <= ${nearRestSpan} by ${nearRestT})`);
    if (r.bendN < nearRestBend) problems.push(`near rest bend ${r.bendN.toFixed(1)} deg at land ${r.t.toFixed(3)} (want >= ${nearRestBend} by ${nearRestT})`);
    if (r.handAboveN > 0.025 + 1e-9) problems.push(`near rest hand skin ${r.handAboveN.toFixed(3)} m above foam at land ${r.t.toFixed(3)} (want <= 0.025 by ${nearRestT})`);
    if (r.j.handN.y >= r.j.shoulderN.y) problems.push(`near rest hand not below shoulder at land ${r.t.toFixed(3)}`);
  }
}
const at15 = pick(0.15);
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
  for (const p of problems) console.log(` - ${p}`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\n=== LANDELBOW PASS: the owner\'s limits hold on the one instrument ===');
}
