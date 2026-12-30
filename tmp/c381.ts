import { readVault } from '../tools/w178glitch';
import { C } from '../src/sim';
const deg = (r: number) => (r * 180) / Math.PI;
const ang = (a: any, b: any, c: any) => {
  const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1)))) * 180 / Math.PI;
};
const tag = process.argv[2] ?? 'X';
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar;
  const rows: any[] = readVault(bar) as any;
  let prev = NaN, prevA = NaN, mx = 0, mf = 0;
  let prevRel: any = null, mxRel = 0, mfRel = 0;
  let minC = 9, minF = 0, crown = 9, crownF = 0;
  for (const r of rows) {
    const j = r.j;
    const a = ang(j.chest, j.neck, j.head);
    if (r.frame >= 340 && r.frame <= 390 && Number.isFinite(prev) && r.frame > 340) {
      const d = Math.abs(a - prev);
      if (d > mx) { mx = d; mf = r.frame; }
    }
    prev = a;
    if (bar === 4.6 && r.frame >= 349 && r.frame <= 357) {
      console.log(`C381 ${tag} 4.60 neck f${r.frame} ${r.stage} tp${r.stageTime.toFixed(3)} neckAngle ${a.toFixed(2)}`);
    }
    if (r.stage === 'air') {
      const hm = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
      const rel = { x: j.head.x - hm.x, y: j.head.y - hm.y };
      if (prevRel) { const d = Math.hypot(rel.x - prevRel.x, rel.y - prevRel.y) * 100; if (d > mxRel) { mxRel = d; mfRel = r.frame; } if ((bar === 4.6 || bar === 4.9) && r.frame >= 349 && r.frame <= 378) console.log(`C381 ${tag} ${bar} air f${r.frame} tp${r.stageTime.toFixed(3)} neck ${a.toFixed(2)} dNeck ${(a - prevA).toFixed(2)} headRelStep ${d.toFixed(2)}cm`); }
      prevA = a;
      prevRel = rel;
      const c = Math.hypot(j.head.x - C.BAR_X, j.head.y - bar) - 0.142;
      if (c < minC) { minC = c; minF = r.frame; }
    }
    if (r.stage === 'pole' && r.stageTime >= 0.62 && r.stageTime <= 0.84) {
      const c = j.pelvis.y - j.head.y; if (c < crown) { crown = c; crownF = r.frame; }
    }
  }
  console.log(`C381 ${tag} BAR ${bar} maxNeckStep ${mx.toFixed(2)} @f${mf} | maxAirHeadRelStep ${mxRel.toFixed(2)}cm @f${mfRel} | clear ${minC.toFixed(4)} @f${minF} | crown ${crown.toFixed(4)} @f${crownF}`);
}
