// W.174: the crossing pose - the heights of head, chest, shoulder and pelvis as
// the body passes the bar, and the trunk's angle from the vertical.
import { readLand } from './landread';
const rows = readLand().filter((r) => r.stage === 'air' && r.t > 0.17 && r.t < 0.30);
for (const r of rows) {
  const j = r.j;
  const y = (p: any) => p.y.toFixed(3);
  const dy = j.head.y - j.chest.y;
  const dx = j.head.x - j.chest.x;
  const f: any = (r as any).f ?? {};
  console.log(`pt ${f.phaseTime} chin ${f.chin} curl ${f.curl} stage ${f.stage}`);
  console.log(`air ${r.t.toFixed(3)}  head ${y(j.head)}  chest ${y(j.chest)}  shoulderN ${y(j.shoulderN)}  shoulderF ${y(j.shoulderF)}  pelvis ${(j as any).pelvis ? y((j as any).pelvis) : '-'}  trunk ${(Math.atan2(dx, dy) * 180 / Math.PI).toFixed(1)} deg  headLow ${(j.head.y < Math.min(j.shoulderN.y, j.shoulderF.y, j.chest.y) ? 'YES' : 'no')}`);
}
