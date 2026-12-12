// W.153: the drawn (60 Hz, chained) air elbows and hand-to-head, over the WHOLE
// air stage - the same chain airarmcheck and the renderer use (landread).
import { readLand } from './landread';
const rows = readLand().filter((r) => r.stage === 'air');
let lo = 999, loT = 0, hi = -999, hiT = 0, hh = 9, hhT = 0;
for (const r of rows) {
  for (const e of [r.bendN, r.bendF]) {
    if (e < lo) { lo = e; loT = r.t; }
    if (e > hi) { hi = e; hiT = r.t; }
  }
  const d = Math.min(r.handHeadN, r.handHeadF);
  if (d < hh) { hh = d; hhT = r.t; }
}
console.log(`air frames ${rows.length}  elbow bend ${lo.toFixed(1)}-${hi.toFixed(1)} deg (max at air ${hiT.toFixed(3)}, min at air ${loT.toFixed(3)})  hand-head ${hh.toFixed(3)} at air ${hhT.toFixed(3)}`);
