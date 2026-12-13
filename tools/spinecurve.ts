// W.177: the trunk through the fold - the pelvis->chest angle per frame, its
// per-frame turn, and how far the trunk's midpoint sits off the straight line.
import { readLand } from './landread';
const rows = readLand().filter((r) => r.stage === 'air' && r.t > 0.6 && r.t < 0.91);
let prev: number | null = null;
const deg = (v: number) => ((v * 180) / Math.PI).toFixed(2);
for (const r of rows) {
  const j = r.j;
  const a = Math.atan2(j.chest.x - j.pelvis.x, j.chest.y - j.pelvis.y);
  const d = prev === null ? 0 : ((a - prev) * 180) / Math.PI;
  prev = a;
  const mx = (j.pelvis.x + j.chest.x) / 2;
  const my = (j.pelvis.y + j.chest.y) / 2;
  const sp: any = (j as any).spine;
  const off = sp ? Math.hypot(sp.x - mx, sp.y - my) : 0;
  console.log(
    `air ${r.t.toFixed(3)}  chest-pelvis ${deg(a)} deg  turn ${d.toFixed(2)} deg/frame  chestAhead ${(j.chest.x - j.pelvis.x).toFixed(3)}  spineOffset ${off.toFixed(3)}`,
  );
}
