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
  let prev = NaN, prevA = NaN, mx = 0, mf = 0, mxP = 0, mfP = 0, mxA = 0, mfA = 0, prevC = NaN, mc = 0, mcf = 0, mcP = 0, mcA = 0;
  let prevRel: any = null, mxRel = 0, mfRel = 0;
  let minC = 9, minF = 0, crown = 9, crownF = 0;
  for (const r of rows) {
    const j = r.j;
    const a = ang(j.chest, j.neck, j.head);
    const cd = Math.atan2(j.chest.y - j.neck.y, j.chest.x - j.neck.x);
    if (Number.isFinite(prev) && r.frame > 300) {
      const d = Math.abs(a - prev);
      if (d > mx) { mx = d; mf = r.frame; }
      if (r.stage === 'pole' && d > mxP) { mxP = d; mfP = r.frame; }
      if (r.stage === 'air' && d > mxA) { mxA = d; mfA = r.frame; }
    }
    if (Number.isFinite(prevC) && r.frame > 300) {
      const d = Math.abs(deg(cd - prevC)) % 360; const dd = d > 180 ? 360 - d : d;
      if (dd > mc) { mc = dd; mcf = r.frame; }
      if (r.stage === 'pole' && dd > mcP) mcP = dd;
      if (r.stage === 'air' && dd > mcA) mcA = dd;
    }
    prevC = cd;
    prev = a;
    if (bar === 4.6 && r.frame >= 349 && r.frame <= 357) {
      console.log(`C381 ${tag} 4.60 neck f${r.frame} ${r.stage} tp${r.stageTime.toFixed(3)} neckAngle ${a.toFixed(2)}`);
    }
    if (r.stage === 'air') {
      const hm = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
      const rel = { x: j.head.x - hm.x, y: j.head.y - hm.y };
      if (prevRel) { const d = Math.hypot(rel.x - prevRel.x, rel.y - prevRel.y) * 100; if (d > mxRel) { mxRel = d; mfRel = r.frame; } if (false) console.log(`C381 ${tag} ${bar} air f${r.frame} tp${r.stageTime.toFixed(3)} neck ${a.toFixed(2)} dNeck ${(a - prevA).toFixed(2)} headRelStep ${d.toFixed(2)}cm`); }
      prevA = a;
      prevRel = rel;
      const c = Math.hypot(j.head.x - C.BAR_X, j.head.y - bar) - 0.142;
      if (c < minC) { minC = c; minF = r.frame; }
    }
    if (r.stage === 'pole' && r.stageTime >= 0.62 && r.stageTime <= 0.84) {
      const c = j.pelvis.y - j.head.y; if (c < crown) { crown = c; crownF = r.frame; }
    }
  }
  console.log(`C381 ${tag} BAR ${bar} maxNeck ${mx.toFixed(2)} @f${mf} (pole ${mxP.toFixed(2)} @f${mfP}, air ${mxA.toFixed(2)} @f${mfA}) | maxChestDir ${mc.toFixed(2)} @f${mcf} (pole ${mcP.toFixed(2)}, air ${mcA.toFixed(2)}) | maxAirHeadRelStep ${mxRel.toFixed(2)}cm @f${mfRel} | clear ${minC.toFixed(4)} @f${minF} | crown ${crown.toFixed(4)} @f${crownF}`);
}
