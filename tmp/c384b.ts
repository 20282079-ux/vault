import { readVault } from '../tools/w178glitch';
import { C } from '../src/sim';
const tag = process.argv[2] ?? 'X';
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar;
  const rows: any[] = readVault(bar) as any;
  console.log(`C384B ${tag} BAR ${bar}`);
  for (const r of rows) {
    if (r.stage !== 'air') continue;
    const j = r.j;
    const S = { x: j.shoulderN.x - j.chest.x, y: j.shoulderN.y - j.chest.y };
    const H = { x: j.handN.x - j.chest.x, y: j.handN.y - j.chest.y };
    const E = { x: j.elbowN.x - j.chest.x, y: j.elbowN.y - j.chest.y };
    const d = Math.hypot(H.x, H.y);
    const rS = Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y);
    const uu = Math.hypot(j.elbowN.x - j.shoulderN.x, j.elbowN.y - j.shoulderN.y);
    const ff = Math.hypot(j.handN.x - j.elbowN.x, j.handN.y - j.elbowN.y);
    const phi = Math.atan2(S.y, S.x), chi = Math.atan2(H.y, H.x);
    console.log(`C384B ${tag} ${bar} f${r.frame} tp${r.stageTime.toFixed(4)} phi ${(phi*57.2958).toFixed(2)} chi ${(chi*57.2958).toFixed(2)} d ${d.toFixed(4)} rS ${rS.toFixed(4)} uu ${uu.toFixed(4)} ff ${ff.toFixed(4)} hN ${j.handN.x.toFixed(4)},${j.handN.y.toFixed(4)} chest ${j.chest.x.toFixed(4)},${j.chest.y.toFixed(4)}`);
  }
}
