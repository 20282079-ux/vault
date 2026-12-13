// W.174: the crossing pose. Prints, per drawn 60 Hz air frame around the
// crossing: the heights of head, chest, shoulder and pelvis, the TRUNK angle
// (pelvis -> chest, the number the owner asked for) and the HEAD's own angle
// about the neck, plus whether the head is the lowest point of the body.
import { readLand } from './landread';
const rows = readLand().filter((r) => r.stage === 'air' && r.t > 0.17 && r.t < 0.3);
const deg = (v: number) => ((v * 180) / Math.PI).toFixed(1);
for (const r of rows) {
  const j = r.j;
  const y = (p: any) => p.y.toFixed(3);
  const trunk = Math.atan2(j.chest.x - j.pelvis.x, j.chest.y - j.pelvis.y);
  const headA = Math.atan2(j.head.x - j.neck.x, j.head.y - j.neck.y);
  const shoulder = Math.min(j.shoulderN.y, j.shoulderF.y);
  console.log(
    `air ${r.t.toFixed(3)}  head ${y(j.head)}  chest ${y(j.chest)}  shoulder ${shoulder.toFixed(3)}  pelvis ${y(j.pelvis)}  ` +
      `trunk ${deg(trunk)} deg  head@neck ${deg(headA)} deg  headAboveShoulder ${(j.head.y - shoulder).toFixed(3)}  ` +
      `headLow ${j.head.y < shoulder ? 'YES' : 'no'}`,
  );
}
