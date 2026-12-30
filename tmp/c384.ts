import { readVault } from '../tools/w178glitch';
import { C } from '../src/sim';
const deg = (r: number) => (r * 180) / Math.PI;
const ang = (a: any, b: any, c: any) => {
  const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1)))) * 180 / Math.PI;
};
const tag = process.argv[2] ?? 'X';
const lo = Number(process.argv[3] ?? 300), hi = Number(process.argv[4] ?? 470);
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar;
  const rows: any[] = readVault(bar) as any;
  console.log(`C384 ${tag} BAR ${bar}`);
  let p: any = null;
  for (const r of rows) {
    if (r.frame < lo || r.frame > hi || r.stage === 'run' || r.stage === 'done') continue;
    const j = r.j;
    const eN = ang(j.shoulderN, j.elbowN, j.handN);
    const eF = ang(j.shoulderF, j.elbowF, j.handF);
    const rN = Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y);
    const sN = Math.hypot(j.shoulderN.x - j.chest.x, j.shoulderN.y - j.chest.y);
    const sF = Math.hypot(j.shoulderF.x - j.chest.x, j.shoulderF.y - j.chest.y);
    let s = `C384 ${tag} ${bar} f${r.frame} ${r.stage} tp${r.stageTime.toFixed(4)} eN ${eN.toFixed(2)} eF ${eF.toFixed(2)} rN ${rN.toFixed(4)} sN ${sN.toFixed(4)} sF ${sF.toFixed(4)} hN ${j.handN.x.toFixed(4)},${j.handN.y.toFixed(4)} hF ${j.handF.x.toFixed(4)},${j.handF.y.toFixed(4)}`;
    if (p) {
      s += ` | deN ${(eN - p.eN).toFixed(2)} deF ${(eF - p.eF).toFixed(2)} hStepN ${(Math.hypot(j.handN.x - p.hxN, j.handN.y - p.hyN) * 100).toFixed(2)}cm hStepF ${(Math.hypot(j.handF.x - p.hxF, j.handF.y - p.hyF) * 100).toFixed(2)}cm`;
    }
    console.log(s);
    p = { eN, eF, hxN: j.handN.x, hyN: j.handN.y, hxF: j.handF.x, hyF: j.handF.y };
  }
}
