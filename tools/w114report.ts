// W.114: the per-frame report from the one instrument, land 0.00-1.20.
// Joint angles, hand skin/travel/chest side per frame; every bone length and
// its worst per-frame change in the block below the frame table.
import { mkdirSync, writeFileSync } from 'node:fs';
import { readLand } from './landread';

const all = readLand();
const rows = all.filter((r) => r.stage === 'land' && r.t <= 1.2 + 1e-9);
const f3 = (n: number): string => n.toFixed(3);
const f1 = (n: number): string => n.toFixed(1);
const lines: string[] = [];
lines.push('W.114 per-frame drawn land, 60 Hz, from tools/landread.ts');
lines.push('joint angles (deg): neck, shoulderN, elbowN, shoulderF, elbowF, hipN, kneeN, ankleN, hipF, kneeF, ankleF');
lines.push('skin N/F: hand skin above the drawn foam (m); travel N/F: hand travel this drawn frame (m); chest N/F: hand forward of the chest line (m); side N/F: elbow side of the shoulder-hand chord (-1/+1)');
lines.push('');
lines.push('t     ' + ['neck', 'shN', 'elN', 'shF', 'elF', 'hipN', 'knN', 'anN', 'hipF', 'knF', 'anF'].map((s) => s.padStart(6)).join('') + '  |  skin N/F    travel N/F   chest N/F   side N/F');
let prev = rows[0];
for (const r of rows) {
  const a = r.jointAngles;
  const travelN = prev ? Math.hypot(r.j.handN.x - prev.j.handN.x, r.j.handN.y - prev.j.handN.y) : 0;
  const travelF = prev ? Math.hypot(r.j.handF.x - prev.j.handF.x, r.j.handF.y - prev.j.handF.y) : 0;
  lines.push(
    f3(r.t) + ' ' + ['neck', 'shoulderN', 'elbowN', 'shoulderF', 'elbowF', 'hipN', 'kneeN', 'ankleN', 'hipF', 'kneeF', 'ankleF'].map((k) => f1(a[k]).padStart(6)).join('') +
      `  |  ${f3(r.handAboveN)} ${f3(r.handAboveF)}  ${f3(travelN)} ${f3(travelF)}  ${f3(r.chestN)} ${f3(r.chestF)}  ${r.sideN}/${r.sideF}`,
  );
  prev = r;
}
lines.push('');
lines.push('BONE LENGTHS (m): the value at land 0.000, the worst change over land 0.00-1.20 and where');
const first = rows[0];
for (const [b, len] of Object.entries(first?.boneLens ?? {})) {
  let worst = { d: 0, at: 0 };
  for (const r of rows) {
    const d = Math.abs(r.boneLens[b] - len);
    if (d > worst.d) worst = { d, at: r.t };
  }
  lines.push(`${b.padEnd(18)} ${f3(len)} m  worst change ${f3(worst.d)} m at ${f3(worst.at)}`);
}
mkdirSync('out', { recursive: true });
writeFileSync('out/land60.txt', lines.join('\n') + '\n');
console.log(`wrote out/land60.txt (${rows.length} land frames)`);
console.log(lines.slice(0, 6).join('\n'));
