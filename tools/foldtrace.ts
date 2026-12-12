// W.154: the near free hand through the fold: the sim's target vs the drawn hand.
import { readLand } from './landread';
for (const r of readLand().filter((r) => r.stage === 'air' && r.t > 0.68 && r.t < 1.06)) {
  const sh = r.j.shoulderN, h = r.j.handN, tn = r.targetN;
  const chord = Math.hypot(h.x - sh.x, h.y - sh.y);
  const tc = tn ? Math.hypot(tn.x - sh.x, tn.y - sh.y) : NaN;
  const hh = Math.hypot(h.x - r.j.head.x, h.y - r.j.head.y);
  console.log(`air ${r.t.toFixed(3)} chord ${chord.toFixed(3)} targetChord ${tc.toFixed(3)} handHead ${hh.toFixed(3)} bend ${r.bendN.toFixed(1)} hand ${h.x.toFixed(2)},${h.y.toFixed(2)} target ${tn ? tn.x.toFixed(2) + ',' + tn.y.toFixed(2) : '-'} head ${r.j.head.x.toFixed(2)},${r.j.head.y.toFixed(2)}`);
}
