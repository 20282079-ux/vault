import { readVault } from '../tools/w178glitch';
import { C } from '../src/sim';
const deg = (r: number) => (r * 180) / Math.PI;
const wrap = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const ang = (a: any, b: any, c: any) => {
  const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1)))) * 180 / Math.PI;
};
const tag = process.argv[2] ?? 'X';
const lo = Number(process.argv[3] ?? 345), hi = Number(process.argv[4] ?? 400);
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar;
  const rows: any[] = readVault(bar) as any;
  console.log(`C383 ${tag} BAR ${bar}`);
  let p: any = null;
  for (const r of rows) {
    if (r.frame < lo || r.frame > hi) continue;
    const j = r.j;
    const trunk = Math.atan2(j.chest.y - j.pelvis.y, j.chest.x - j.pelvis.x);
    const headDir = Math.atan2(j.head.y - j.neck.y, j.head.x - j.neck.x);
    const neckInt = ang(j.chest, j.neck, j.head);
    const hm = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
    let s = `C383 ${tag} ${bar} f${r.frame} ${r.stage} tp${r.stageTime.toFixed(4)} trunk ${deg(trunk).toFixed(2)} neckInt ${neckInt.toFixed(2)} headDir ${deg(headDir).toFixed(2)} pelvis ${j.pelvis.x.toFixed(4)},${j.pelvis.y.toFixed(4)}`;
    if (p) {
      const dTrunk = deg(wrap(trunk - p.trunk));
      const dNeck = neckInt - p.neckInt;
      const dHead = deg(wrap(headDir - p.headDir));
      const dRel = Math.hypot((j.head.x - hm.x) - (p.hx - p.hm.x), (j.head.y - hm.y) - (p.hy - p.hm.y)) * 100;
      s += ` | dTrunk ${dTrunk.toFixed(2)} dNeckInt ${dNeck.toFixed(2)} dHeadDir ${dHead.toFixed(2)} headRelStep ${dRel.toFixed(2)}cm`;
    }
    console.log(s);
    p = { trunk, neckInt, headDir, hx: j.head.x, hy: j.head.y, hm };
  }
}
