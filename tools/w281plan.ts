// w281-head: generate the authored head plan (pole, neck angle, head angle).
//
// The pocket solve picks its head placement independently per row, so the
// drawn head hops up to 0.63 m between 60 Hz pole rows. This tool plans one
// continuous head path instead: a DP over the head's offset from the chest
// (ox, oy) on a 5 mm grid, one node per 240 Hz pole row from the plant at
// 0.304 s to the longest bar's release at 1.158 s.
//
// Hard node facts (default bar 4.90 geometry, 240 Hz, with margin):
//   headcheck hand-head floors and capsule (0.262 / 0.252 / 0.082, capsule
//   0.164), torso >= 0.143, shoulders >= 0.063, arms >= 0.013;
//   invertcheck crown >= 0.624 m under the pelvis in 0.629..0.808;
//   bodycheck head on the runway side of the pole during the press (<= -0.12)
//   and inside the invert cap (<= 1.08) through 0.92;
//   the invert crown never dips in world y (0.557..0.844).
// Transitions are bounded so any 60 Hz (4-step) head step stays under 86% of
// the headhop local cap (0.05 m, graded 0.15 by 0.92 and back to 0.05 by 1.00).
// Cost: 100*step^2 plus a light pull toward the solver's own offset, so the
// path follows the same pocket while it stays smooth.
import { writeFileSync } from 'node:fs';
import { collectGeo, checkOffset, CAP, type GeoRow, type V } from './w281geom';
const BARS = [4.6, 4.9, 5.5, 6.0];
const H = 0.005, KMAX = Math.round(0.405 / H), N = 2 * KMAX + 1;
const K0 = Math.round(0.3041666667 * 240);
const coord = (i: number): number => (i - KMAX) * H;
const map = new Map<number, GeoRow[]>();
let maxK = 0;
for (const bar of BARS) {
  for (const g of collectGeo(bar)) {
    const k = Math.round(g.t * 240);
    if (k < K0 - 2) continue;
    if (k > maxK) maxK = k;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(g);
  }
}
console.log(`w281plan: K0 ${K0} maxK ${maxK} rows ${maxK - K0 + 1}`);
const RN = 0.169, RH = 0.232;
type RowData = { k: number; feas: Uint8Array; cost: Float32Array; geos: GeoRow[] };
const rows: RowData[] = [];
for (let k = K0; k <= maxK; k++) {
  const all = map.get(k) || [];
  const geos = k <= 261 ? all.filter((g) => g.bar === 4.9) : all;
  const feas = new Uint8Array(N * N), cost = new Float32Array(N * N);
  let nf = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const ox = coord(i), oy = coord(j);
    const d = Math.hypot(ox, oy);
    if (d > 0.4008 || d < 0.064) continue;
    let ok = true;
    for (const g of geos) if (!checkOffset(g, ox, oy, 1).ok) { ok = false; break; }
    if (!ok) continue;
    let sx = 0, sy = 0;
    for (const g of geos) { sx += g.solverOx; sy += g.solverOy; }
    if (geos.length) { sx /= geos.length; sy /= geos.length; }
    cost[j * N + i] = 0.02 * Math.hypot(ox - sx, oy - sy) + 0.05 * Math.max(0, 0.075 - 0.401 + d);
    feas[j * N + i] = 1; nf++;
  }
  rows.push({ k, feas, cost, geos });
  if (nf < 20) console.log(`w281plan: WARN low feasible k ${k} t ${(k / 240).toFixed(4)}: ${nf}`);
}
// Start on the plant head the previous (FK) row draws.
const startTarget = { x: -0.240, y: 0.318 };
let startIdx = -1, startD = Infinity;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  if (!rows[0].feas[j * N + i]) continue;
  const d = Math.hypot(coord(i) - startTarget.x, coord(j) - startTarget.y);
  if (d < startD) { startD = d; startIdx = j * N + i; }
}
if (startIdx < 0) { console.log('w281plan: NO START'); process.exit(1); }
const INF = 1e18;
let prev = new Float64Array(N * N).fill(INF);
prev[startIdx] = startD * 5;
const parents: Int32Array[] = [];
const STEP = 0.03; // per 240 Hz row; the 4-row (60 Hz) cap is checked below
for (let r = 1; r < rows.length; r++) {
  const rd = rows[r], pd = rows[r - 1], k = rd.k;
  const cur = new Float64Array(N * N).fill(INF);
  const par = new Int32Array(N * N).fill(-1);
  const pIdx: number[] = [];
  for (let idx = 0; idx < N * N; idx++) if (prev[idx] < INF) pIdx.push(idx);
  const rcells = Math.ceil(STEP / H);
  const g0 = pd.geos.find((g) => g.bar === 4.9);
  const g1 = rd.geos.find((g) => g.bar === 4.9);
  for (let idx = 0; idx < N * N; idx++) {
    if (!rd.feas[idx]) continue;
    const i = idx % N, j = (idx - i) / N;
    const ox = coord(i), oy = coord(j);
    let best = INF, bp = -1;
    for (const pidx of pIdx) {
      const pi = pidx % N, pj = (pidx - pi) / N;
      if (Math.abs(pi - i) > rcells || Math.abs(pj - j) > rcells) continue;
      const ds = Math.hypot(ox - coord(pi), oy - coord(pj));
      if (ds > STEP) continue;
      if (g0 && g1 && k / 240 >= 0.557 - 1e-9 && k / 240 <= 0.844 + 1e-9) {
        const c0 = g0.chest.y + coord(pj), c1 = g1.chest.y + oy;
        if (c1 < c0 - 0.0015) continue; // crownRise: no 2 mm dip per 240 Hz row
      }
      const v = prev[pidx] + 100 * ds * ds;
      if (v < best) { best = v; bp = pidx; }
    }
    if (bp >= 0) { cur[idx] = best + rd.cost[idx]; par[idx] = bp; }
  }
  parents.push(par);
  prev = cur;
}
let bi = -1, bv = INF;
for (let idx = 0; idx < N * N; idx++) if (prev[idx] < bv) { bv = prev[idx]; bi = idx; }
if (bi < 0) { console.log('w281plan: NO PATH'); process.exit(1); }
const seqIdx = new Array(rows.length).fill(0);
seqIdx[rows.length - 1] = bi;
for (let r = rows.length - 1; r > 0; r--) {
  const p = parents[r - 1][seqIdx[r]];
  if (p < 0) { console.log('w281plan: BACKTRACK FAIL at', r); process.exit(1); }
  seqIdx[r - 1] = p;
}
const path = seqIdx.map((idx, r) => ({ k: rows[r].k, tp: rows[r].k / 240, i: idx % N, j: Math.floor(idx / N) }));
let max4 = 0, maxFrac = 0, over = 0;
for (let r = 4; r < path.length; r++) {
  const a = path[r - 4], b = path[r];
  const s = Math.hypot(coord(b.i) - coord(a.i), coord(b.j) - coord(a.j));
  if (s > max4) max4 = s;
  const fr = s / CAP(b.tp);
  if (fr > maxFrac) maxFrac = fr;
  if (fr > 1) over++;
}
console.log(`w281plan: path ${path.length} rows; 4-step max ${max4.toFixed(4)} m; worst / cap ${maxFrac.toFixed(2)}; rows over ${over}`);
if (over) process.exit(1);
// Convert the offset path to (neck angle, head angle) with a continuous neck
// branch, so the rig's exact 0.169/0.232 links reproduce every planned offset.
const keys: [number, number, number][] = [];
const wrapNear = (a: number, ref: number): number => {
  while (a - ref > Math.PI) a -= 2 * Math.PI;
  while (a - ref < -Math.PI) a += 2 * Math.PI;
  return a;
};
for (const p of path) {
  const ox = coord(p.i), oy = coord(p.j);
  const d = Math.hypot(ox, oy);
  const a = (RN * RN - RH * RH + d * d) / (2 * d);
  const hh = Math.sqrt(Math.max(0, RN * RN - a * a));
  const bx = ox * (a / d), by = oy * (a / d);
  const px = -oy / d, py = ox / d;
  // fixed branch: cross(offset, neck) >= 0 (same as w281geom's checkOffset)
  const n: V = { x: bx + px * hh, y: by + py * hh };
  const tn = Math.atan2(n.y, n.x);
  const th = Math.atan2(oy - n.y, ox - n.x);
  keys.push([p.tp, Number(tn.toFixed(6)), Number(th.toFixed(6))]);
}
let maxDn = 0, maxDh = 0;
for (let r = 1; r < keys.length; r++) {
  maxDn = Math.max(maxDn, Math.abs(wrapNear(keys[r][1], keys[r - 1][1]) - keys[r - 1][1]));
  maxDh = Math.max(maxDh, Math.abs(wrapNear(keys[r][2], keys[r - 1][2]) - keys[r - 1][2]));
}
console.log(`w281plan: max angle step per 240 Hz row: neck ${(maxDn * 180 / Math.PI).toFixed(1)} deg, head ${(maxDh * 180 / Math.PI).toFixed(1)} deg`);
const body = keys.map((k) => `  [${k[0].toFixed(6)}, ${k[1].toFixed(6)}, ${k[2].toFixed(6)}],`).join('\n');
writeFileSync(
  'src/headkeys.ts',
  `// w281-head: the AUTHORED head plan (pole, neck angle, head angle), dense over
// ${keys[0][0].toFixed(6)}..${keys[keys.length - 1][0].toFixed(6)}, one key per 240 Hz pole row. Generated by
// tools/w281plan.ts (a DP over the drawn head's offset from the chest: hard
// headcheck/bodycheck/invert floors, the headhop 60 Hz step cap, and the
// smallest move off the solver's own pose). The rig draws neck = chest + 0.169
// u(tn) and head = neck + 0.232 u(th). Do not hand-edit: regenerate.
export const HEAD_KEYS_AUTHORED: [number, number, number][] = [
${body}
];
`,
);
console.log(`w281plan: wrote src/headkeys.ts with ${keys.length} keys`);
