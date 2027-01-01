// W.480: drawn far-hand step trace around the air->land seam, four bars.
// Uses the same readLand chain as tools/landsteps.ts. Prints the last 3 air
// frames before land and the first 4 land frames (through land 0.067).
//   npx tsx tools/handtrace.ts
import { readLand } from './landread';
import { C } from '../src/sim';
const BARS = [4.6, 4.9, 5.5, 6.0];
console.log(' bar   frame  stage  phase    handF.x   handF.y   step    source');
for (const bar of BARS) {
  C.BAR_H = bar;
  const rows = readLand(4);
  const li = rows.findIndex((r) => r.stage === 'land');
  if (li < 0) continue;
  const from = Math.max(0, li - 3), to = Math.min(rows.length - 1, li + 3);
  // step for first printed row needs row from-1
  let prevPrint = from > 0 ? rows[from - 1].j.handF : null;
  for (let i = from; i <= to; i++) {
    const r = rows[i];
    const step = prevPrint ? Math.hypot(r.j.handF.x - prevPrint.x, r.j.handF.y - prevPrint.y) : 0;
    console.log(`${bar.toFixed(2)}  ${String(r.frame).padStart(6)}  ${r.stage.padEnd(5)}  ${r.t.toFixed(3)}  ${r.j.handF.x.toFixed(4).padStart(8)}  ${r.j.handF.y.toFixed(4).padStart(8)}  ${step.toFixed(4)}  ${String((r.j as any).handFSource ?? '?')}`);
    prevPrint = r.j.handF;
  }
}
