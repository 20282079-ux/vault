// W.169: the far free hand round the head - entry frame, frames inside, worst
// step and the elbow, on the drawn 60 Hz chain the renderer uses.
import { readLand } from './landread';
const rows = readLand().filter((r) => r.stage === 'air');
const CLEAR = 0.26;
let entryT = -1, count = 0, minD = 9, minT = 0, worstStep = 0, worstT = 0, worstBend = 0, worstBendT = 0;
let prev: { x: number; y: number } | undefined;
const inside: string[] = [];
for (const r of rows.filter((q) => q.t > 0.72 && q.t < 0.98)) {
  const h = r.j.handF;
  console.log(`  ${r.t.toFixed(3)} d ${Math.hypot(h.x - r.j.head.x, h.y - r.j.head.y).toFixed(3)} hand ${h.x.toFixed(2)},${h.y.toFixed(2)} targetF ${r.targetF.x.toFixed(2)},${r.targetF.y.toFixed(2)} bendF ${r.bendF.toFixed(1)}`);
}
for (const r of rows) {
  const h = r.j.handF;
  const d = Math.hypot(h.x - r.j.head.x, h.y - r.j.head.y);
  if (d < CLEAR) {
    count++;
    if (entryT < 0) entryT = r.t;
    inside.push(`${r.t.toFixed(3)}:${d.toFixed(3)}`);
  }
  if (d < minD) { minD = d; minT = r.t; }
  if (prev) {
    const st = Math.hypot(h.x - prev.x, h.y - prev.y);
    if (st > worstStep) { worstStep = st; worstT = r.t; }
  }
  prev = { x: h.x, y: h.y };
  if (r.bendF > worstBend) { worstBend = r.bendF; worstBendT = r.t; }
}
console.log(`far hand: entry air ${entryT.toFixed(3)}  frames inside ${count}  min ${minD.toFixed(3)} at air ${minT.toFixed(3)}`);
console.log(`worst far hand step ${worstStep.toFixed(3)} m at air ${worstT.toFixed(3)}  worst far bend ${worstBend.toFixed(1)} at ${worstBendT.toFixed(3)}`);
if (inside.length) console.log(`inside: ${inside.join('  ')}`);
const el = rows.map((r) => Math.min(r.bendN, r.bendF));
console.log(`elbow min ${Math.min(...el).toFixed(1)} at air ${rows[el.indexOf(Math.min(...el))].t.toFixed(3)}`);
