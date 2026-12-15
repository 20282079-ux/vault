// W.175: the two legs through the air - each leg's hip flexion and knee angle,
// the flexion difference, and how far apart the two knees are.
import { readLand } from './landread';
const at = [0.2, 0.379, 0.7, 0.779, 0.9, 1.05];
const deg = (v: number) => ((v * 180) / Math.PI).toFixed(1);
/** W.223: wrap a difference to -180..180 so a split reads as a split */
const wdeg = (v: number) => {
  let d = v;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return deg(d);
};
const rows = readLand().filter((r) => r.stage === 'air');
for (const want of at) {
  const r = rows.reduce((b, q) => (Math.abs(q.t - want) < Math.abs(b.t - want) ? q : b), rows[0]);
  const j = r.j;
  const flex = (hip: any, knee: any, up: any) => {
    const a = Math.atan2(knee.x - hip.x, knee.y - hip.y);
    const b = Math.atan2(up.x, up.y);
    let d = a - b;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  };
  const bend = (hip: any, knee: any, toe: any) => {
    const a = { x: hip.x - knee.x, y: hip.y - knee.y };
    const b = { x: toe.x - knee.x, y: toe.y - knee.y };
    return Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y) || 1e-9))));
  };
  const up = { x: j.chest.x - j.pelvis.x, y: j.chest.y - j.pelvis.y }; // the body's own up
  const fN = flex(j.hipN, j.kneeN, up);
  const fF = flex(j.hipF, j.kneeF, up);
  const kd = Math.hypot(j.kneeN.x - j.kneeF.x, j.kneeN.y - j.kneeF.y);
  console.log(
    `air ${r.t.toFixed(3)}  hipN ${deg(fN)}  hipF ${deg(fF)}  diff ${wdeg(fF - fN)}  kneeN ${deg(bend(j.hipN, j.kneeN, j.toeN))}  kneeF ${deg(bend(j.hipF, j.kneeF, j.toeF))}  kneesApart ${kd.toFixed(3)} m`,
  );
}
