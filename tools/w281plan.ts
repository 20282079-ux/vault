// w281-head (W.316): generate the authored head plan (pole, neck angle, head angle)
// on the DRAWN rig.
//
// W.315 found the fault: the old planner measured the head clearance on the bare
// chain (buildRig(f), arch chest, plan followed exactly), but the drawn pole
// chain puts the chest on the hang target (poleChestTgt) and the drawn head
// follows the plan through the 60 Hz neck/head governor (3.5 deg/frame), so the
// drawn head lagged the plan and the drawn near arm crossed it. This planner:
//   - collects BARE pole rows (buildRig, every 240 Hz row) for the bare-chain
//     gates (headcheck hand floors and capsule, torso, shoulders, invert crown,
//     bodycheck press/invert pole floors) - the bare head follows the plan
//     exactly, so these are the headcheck/bodycheck/invertcheck facts;
//   - collects DRAWN pole rows (renderer prevJoints, 60 Hz, plan disabled): the
//     drawn pole chest (poleChestTgt) and the drawn arms - the drawnheadarm
//     clearance, the near-arm bone chord >= 0.116 m (pen <= 0.03);
//   - plans one key per 240 Hz pole row from the pole's first drawn frame
//     (t ~ 0.004, the plant rows are planned now) to the longest bar's release;
//   - starts at the drawn plant pose (the default head at max reach above the
//     chest, start offsets ~(0.020, 0.400)) and limits every drawn step to the
//     governor's own: |d neck| and |d head| <= 3.5 deg per 60 Hz drawn frame
//     (0.875 deg per 240 Hz row), so the drawn head follows the plan it is given;
//   - the rows in the plant window (t <= 0.12) are soft (the drawn head starts
//     on the arm and can only leave at 3.5 deg/frame); every later row is hard.
// The DP runs on the angle pair (psi, beta) at 0.25 deg (the offset grid is
// singular at the reach circle): offset = RN e^{i psi} + RH e^{i(psi - beta)},
// RN 0.169, RH 0.232. State = the DRAWN head; the plan key = the BARE head
// target = the state when the state is bare-feasible AND drawn-arm-clear
// (chord >= 0.116 m), else the nearest such node (chamfer lead, <= 16 deg and
// cost 0.2/deg). Bare floors are hard (the headcheck/bodycheck/invertcheck
// facts); the drawn near-arm chord 0.116 m is a soft penalty (8 per bad geo);
// the plan key may move <= 0.05 m per 240 Hz row (the headhop cap).
//
// W.316 result: the drawn head clears the arm everywhere after the plant window
// in the model (armN rows 29, all at t 0.004..0.121), and the emitted keys
// (279) are all bare-feasible (0 bare-infeasible rows), drawnheadarm total 369
// (was 391: poleN 72, was 123; poleF 41, was 24; airN 41, was 95) - but the
// keys break three PASS gates: headhop (key step 0.14 m at 0.6375), invertcheck
// (crown dips 4.2 cm at 0.629) and motioncheck (14, drawn head 49 cm at the
// pole end #1407). The bare-head lead jumps faster than the cap allows. With
// the headhop key-step cap (0.05 m/row) or a 10 deg lead cap the DP dies at
// k 141-160 (t 0.58-0.67): the drawn arm sweeps faster than both the drawn
// cap and the bare key cap allow, so no plan clears the pole sweep with the
// current carry/arm geometry. The keys were NOT adopted; src/headkeys.ts is
// the base plan. Next: the pole carry/arm geometry (step 4 of W.316).
//   tsx tools/w281plan.ts [--cache tmp/w316_geo2.json]
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { collectGeoDrawn, collectGeo, checkOffset, CAP, type GeoRow, type V } from './w281geom';
const BARS = [4.6, 4.9, 5.5, 6.0];
const RN = 0.169, RH = 0.232;
const STEP_DEG = 3.5; // the 60 Hz neck/head governor step cap (src/rig.ts drawGovern)
// ---- geometry (cached: the drawn collection is ~4 min for four bars) ----
const cacheArg = process.argv.indexOf('--cache');
const cachePath = cacheArg > 0 ? process.argv[cacheArg + 1] : '';
type CacheRow = GeoRow & { t240: number };
type Cache = { drawn: CacheRow[]; bare: CacheRow[]; start: { bar: number; ox: number; oy: number }[] };
let cached: Cache | null = null;
if (cachePath && existsSync(cachePath)) {
  cached = JSON.parse(readFileSync(cachePath, 'utf8'));
  console.log(`w281plan: geometry cache ${cachePath}: drawn ${cached!.drawn.length}, bare ${cached!.bare.length}`);
} else {
  const drawn: CacheRow[] = [], bare: CacheRow[] = [], start: { bar: number; ox: number; oy: number }[] = [];
  for (const bar of BARS) {
    const all = collectGeoDrawn(bar);
    let first = true;
    for (const g of all) {
      if (g.stage !== 'pole') continue;
      if (first) { start.push({ bar, ox: g.solverOx, oy: g.solverOy }); first = false; }
      drawn.push({ ...g, t240: Math.round(g.t * 240) });
    }
    for (const g of collectGeo(bar)) bare.push({ ...g, t240: Math.round(g.t * 240) });
    console.log(`w281plan: bar ${bar} drawn pole rows ${drawn.filter((r) => r.bar === bar).length}, bare ${bare.filter((r) => r.bar === bar).length}, first pole offset (${start[start.length - 1].ox.toFixed(4)},${start[start.length - 1].oy.toFixed(4)})`);
  }
  cached = { drawn, bare, start };
  if (cachePath) { writeFileSync(cachePath, JSON.stringify(cached)); console.log(`w281plan: wrote geometry cache ${cachePath}`); }
}
const drawnMap = new Map<number, CacheRow[]>(), bareMap = new Map<number, CacheRow[]>();
let kStart = 1e9, kEnd = -1;
for (const r of cached!.drawn) {
  if (r.t240 < kStart) kStart = r.t240;
  if (r.t240 > kEnd) kEnd = r.t240;
  if (!drawnMap.has(r.t240)) drawnMap.set(r.t240, []);
  drawnMap.get(r.t240)!.push(r);
}
for (const r of cached!.bare) {
  if (r.t240 < kStart) kStart = r.t240;
  if (r.t240 > kEnd) kEnd = r.t240;
  if (!bareMap.has(r.t240)) bareMap.set(r.t240, []);
  bareMap.get(r.t240)!.push(r);
}
console.log(`w281plan: K0 ${kStart} maxK ${kEnd} rows ${kEnd - kStart + 1}  (first t ${(kStart / 240).toFixed(4)})`);
// the drawn plant pose (start): the mean of the first drawn pole row of each bar
const startO = { x: 0, y: 0 };
for (const s of cached!.start) { startO.x += s.ox; startO.y += s.oy; }
startO.x /= Math.max(1, cached!.start.length); startO.y /= Math.max(1, cached!.start.length);
// ---- the state grid: the DRAWN head angles (psi, beta) ----
// W.316: the offset grid is singular at the reach circle (the drawn plant pose
// sits there: a 5 mm move turns the neck/head angles several degrees), so the
// DP state is the head angle pair itself, in the reach parametrisation:
//   psi  = the offset direction (deg, cyclic)
//   beta = the bend between the neck and the head direction (deg, 0 = straight)
// neck = psi + al, head = psi + al - beta, al = asin(RH sin(beta) / d),
// d = sqrt(RN^2 + RH^2 + 2 RN RH cos(beta)). The governor's step cap is then a
// plain |d neck|, |d head| <= 3.5 deg per 60 Hz frame (0.875 deg per 240 Hz row).
const G = 0.25; // deg per cell (the 0.875 deg row step is 3.5 cells)
const BMAX = 45; // the head offset bend: the base plan's reach d >= 0.30 -> beta <= 34 deg
const BETA0 = 0.5; // the straight pose (the drawn plant/pocket head sits at the reach circle)
const NP = Math.round(360 / G), NB = Math.round((BMAX - BETA0) / G) + 1;
const NN = NP * NB;
const TND = new Float64Array(NN), THD = new Float64Array(NN), OX = new Float64Array(NN), OY = new Float64Array(NN);
const RAD = Math.PI / 180;
for (let bi = 0; bi < NB; bi++) {
  const beta = (BETA0 + bi * G) * RAD;
  const dd = Math.sqrt(RN * RN + RH * RH + 2 * RN * RH * Math.cos(beta));
  const al = Math.asin(Math.max(-1, Math.min(1, (RH * Math.sin(beta)) / dd)));
  for (let pi = 0; pi < NP; pi++) {
    const psi = pi * G * RAD;
    const tn = psi + al, th = tn - beta;
    const idx = bi * NP + pi;
    TND[idx] = tn; THD[idx] = th;
    OX[idx] = RN * Math.cos(tn) + RH * Math.cos(th);
    OY[idx] = RN * Math.sin(tn) + RH * Math.sin(th);
  }
}
console.log(`w281plan: state grid psi ${NP} x beta ${NB}`);
// ---- rows ----
const SOFT_END = 0.12; // the plant window: the drawn head starts on the arm
const L = (STEP_DEG * RAD) / 4; // per 240 Hz row
const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const seg = (p: V, a: V, b: V): number => { const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1; const u = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2)); return Math.hypot(p.x - (a.x + vx * u), p.y - (a.y + vy * u)); };
type RowData = { k: number; soft: boolean; bad: Uint8Array; armBad: Uint8Array; cost: Float32Array; bare: CacheRow[]; drawn: CacheRow[] };
const rows: RowData[] = [];
let hardInfeas = 0;
for (let k = kStart; k <= kEnd; k++) {
  const bare = bareMap.get(k) || [], drawn = drawnMap.get(k) || [];
  const tp = k / 240, soft = tp <= SOFT_END + 1e-9;
  const bad = new Uint8Array(NN), armBad = new Uint8Array(NN), cost = new Float32Array(NN);
  let sx = 0, sy = 0, ns = 0;
  for (const g of bare) { sx += g.solverOx; sy += g.solverOy; ns++; }
  for (const g of drawn) { sx += g.solverOx; sy += g.solverOy; ns++; }
  if (ns) { sx /= ns; sy /= ns; }
  for (let idx = 0; idx < NN; idx++) {
    const ox = OX[idx], oy = OY[idx];
    let b = 0, arm = 0;
    for (const g of bare) if (!checkOffset(g, ox, oy, 0, 0.013).ok) b++;
    for (const g of drawn) {
      const head = { x: g.chest.x + ox, y: g.chest.y + oy };
      const dN = Math.min(seg(head, g.shN, g.elN), seg(head, g.elN, g.haN));
      if (dN < 0.116) arm++;
    }
    // W.316: the bare floors are hard after the plant window; the drawn
    // near-arm floor (0.116 m chord) is ALWAYS scored (heavy penalty), because
    // the drawn head cannot rotate around the chest at the 3.5 deg/frame cap
    // as fast as the drawn arm sweeps past it in the swing: the DP minimises
    // the rows where it cannot clear.
    bad[idx] = b > 0 ? 1 : 0;
    armBad[idx] = arm > 0 ? 1 : 0;
    const d = Math.hypot(ox, oy);
    const nGeo = bare.length + drawn.length;
    cost[idx] = 0.02 * Math.hypot(ox - sx, oy - sy) + 0.002 * Math.max(0, 0.03 - 0.401 + d) + (nGeo && drawn.length ? (8 * arm) / nGeo : 0);
    if (bad[idx] && !soft) hardInfeas++;
  }
  rows.push({ k, soft, bad, armBad, cost, bare, drawn });
}
const countFeas = (rd: RowData): number => { let n = 0; for (let i = 0; i < NN; i++) if (!rd.bad[i]) n++; return n; };
// nearest bare-feasible node per row (chamfer distance transform over the
// grid): the plan target when the drawn state itself breaks a bare floor (the
// bare chain is not rate-limited: it leads the drawn head to the nearest
// legal pose)
const nearArr: Int32Array[] = rows.map((rd) => {
  const d = new Float32Array(NN).fill(1e9), src = new Int32Array(NN).fill(-1);
  for (let i = 0; i < NN; i++) if (!rd.bad[i] && !rd.armBad[i]) { d[i] = 0; src[i] = i; }
  const nb: [number, number, number][] = [[0, 1, 1], [0, -1, 1], [1, 0, 1], [-1, 0, 1], [1, 1, 1.4], [1, -1, 1.4], [-1, 1, 1.4], [-1, -1, 1.4]];
  for (let pass = 0; pass < 2; pass++) {
    for (let bi2 = 0; bi2 < NB; bi2++) for (let pi2 = 0; pi2 < NP; pi2++) {
      const i = bi2 * NP + pi2;
      for (const [db2, dp2, w2] of nb) {
        const b3 = bi2 + db2; if (b3 < 0 || b3 >= NB) continue;
        const p3 = ((pi2 + dp2) % NP + NP) % NP;
        const j3 = b3 * NP + p3;
        if (d[j3] + w2 < d[i]) { d[i] = d[j3] + w2; src[i] = src[j3]; }
      }
    }
  }
  return src;
});
console.log(`w281plan: rows ${rows.length}; soft rows ${rows.filter((r) => r.soft).length}; hard-infeasible nodes ${hardInfeas}; start (${startO.x.toFixed(4)},${startO.y.toFixed(4)})`);
const LEAD_MAX = 16; // deg
const KEYSTEP = 0.05; // m per 240 Hz row: the headhop cap on the plan keys: the largest gap between the drawn head and its plan target
const L0 = (STEP_DEG * RAD) / 4;
const NB_HALF = 4, NP_HALF = 3; // +-1.0 deg bend, +-0.75 deg direction (the exact angle test follows)
// the static transition graph: from each node to every node within the
// governor's step cap (|d neck|, |d head| <= 0.875 deg per 240 Hz row)
const eFrom: number[] = [], eTo: number[] = [], eDs2: number[] = [];
for (let bi = 0; bi < NB; bi++) {
  for (let pi = 0; pi < NP; pi++) {
    const i0 = bi * NP + pi, tn0 = TND[i0], th0 = THD[i0];
    for (let db = -NB_HALF; db <= NB_HALF; db++) {
      const bj = bi + db;
      if (bj < 0 || bj >= NB) continue;
      for (let dp = -NP_HALF; dp <= NP_HALF; dp++) {
        const pj = ((pi + dp) % NP + NP) % NP;
        const q = bj * NP + pj;
        const dtn = wrap(TND[q] - tn0), dth = wrap(THD[q] - th0);
        if (Math.abs(dtn) > L0 + 1e-9 || Math.abs(dth) > L0 + 1e-9) continue;
        eFrom.push(i0); eTo.push(q); eDs2.push((OX[q] - OX[i0]) ** 2 + (OY[q] - OY[i0]) ** 2);
      }
    }
  }
}
const NE = eFrom.length;
const eFromA = Int32Array.from(eFrom), eToA = Int32Array.from(eTo), eDs2A = Float32Array.from(eDs2);
console.log(`w281plan: transition edges ${NE}`);
// W.316: the plant phase. Before the plan's own keys the drawn head follows
// the pocket solve through the same 3.5 deg/frame governor (the cache rows'
// solver offsets, auth off). That trajectory is the fastest escape the
// governor allows, so the plan's plant rows keep it (the plant keys are the
// pocket angles), and the DP starts from the pocket state at the first row rP
// from which the pocket stays arm-clear to the end of the plant window.
const offAng = (ox: number, oy: number): { tn: number; th: number } => {
  const d = Math.hypot(ox, oy);
  const beta = Math.acos(Math.max(-1, Math.min(1, (d * d - RN * RN - RH * RH) / (2 * RN * RH))));
  const al = Math.asin(Math.max(-1, Math.min(1, (RH * Math.sin(beta)) / d)));
  const tn = Math.atan2(oy, ox) + al;
  return { tn, th: tn - beta };
};
// pocket offset per row (the mean of the drawn rows' solver offsets; rows
// without a drawn row take the linear interpolation between the neighbours)
const pockX: number[] = new Array(kEnd - kStart + 1).fill(NaN), pockY: number[] = new Array(kEnd - kStart + 1).fill(NaN);
for (let k = kStart; k <= kEnd; k++) {
  const dr = drawnMap.get(k) || [];
  if (!dr.length) continue;
  let sx = 0, sy = 0;
  for (const g of dr) { sx += g.solverOx; sy += g.solverOy; }
  pockX[k - kStart] = sx / dr.length; pockY[k - kStart] = sy / dr.length;
}
for (let i2 = 1; i2 < pockX.length; i2++) if (Number.isNaN(pockX[i2]) && !Number.isNaN(pockX[i2 - 1])) { pockX[i2] = pockX[i2 - 1]; pockY[i2] = pockY[i2 - 1]; }
{
  let lastX = startO.x, lastY = startO.y;
  for (let i2 = 0; i2 < pockX.length; i2++) {
    if (Number.isNaN(pockX[i2])) { pockX[i2] = lastX; pockY[i2] = lastY; } else { lastX = pockX[i2]; lastY = pockY[i2]; }
  }
}
// pocket feasibility at a row (drawn armN floor + the bare floors)
const pocketOK = (r: number): boolean => {
  const rd = rows[r];
  const ox = pockX[rd.k - kStart], oy = pockY[rd.k - kStart];
  for (const g of rd.bare) if (!checkOffset(g, ox, oy, 0, 0.013).ok) return false;
  for (const g of rd.drawn) {
    const head = { x: g.chest.x + ox, y: g.chest.y + oy };
    const dN = Math.min(seg(head, g.shN, g.elN), seg(head, g.elN, g.haN));
    if (dN < 0.116) return false;
  }
  return true;
};
// W.316: the DP starts at the drawn plant pose (row 0) so the plan can begin
// moving the head away from the near arm at the governor's cap from the first
// pole frame. The plant window rows (t <= SOFT_END) are soft: the drawn head
// is on the arm there (the plant crossing) and leaves at 3.5 deg/frame.
const rP = 0;
const plantA = offAng(startO.x, startO.y);
console.log(`w281plan: plant phase rows 0..${rP - 1} (pocket), DP start row ${rP} k ${rows[rP].k} t ${(rows[rP].k / 240).toFixed(4)}`);
console.log(`w281plan: DP start angles (${(plantA.tn / RAD).toFixed(2)}, ${(plantA.th / RAD).toFixed(2)}) deg, offset (${startO.x.toFixed(3)},${startO.y.toFixed(3)})`);
// node evaluation helper (for the seed lines)
const evalAt = (rowIdx: number, tn: number, th: number): { bad: boolean; cost: number } => {
  const rd = rows[rowIdx];
  const ox = RN * Math.cos(tn) + RH * Math.cos(th), oy = RN * Math.sin(tn) + RH * Math.sin(th);
  let b = 0;
  for (const g of rd.bare) if (!checkOffset(g, ox, oy, 0, 0.013).ok) b++;
  for (const g of rd.drawn) {
    const head = { x: g.chest.x + ox, y: g.chest.y + oy };
    const dN = Math.min(seg(head, g.shN, g.elN), seg(head, g.elN, g.haN));
    if (dN < 0.116) b++;
  }
  let sx = 0, sy = 0, ns = 0;
  for (const g of rd.bare) { sx += g.solverOx; sy += g.solverOy; ns++; }
  for (const g of rd.drawn) { sx += g.solverOx; sy += g.solverOy; ns++; }
  if (ns) { sx /= ns; sy /= ns; }
  return { bad: b > 0, cost: 0.02 * Math.hypot(ox - sx, oy - sy) + 0.002 * Math.max(0, 0.03 - 0.401 + Math.hypot(ox, oy)) };
};
// ---- DP ----
// The plant pose is the start. A seed node q (a grid node) is reached at the
// first row rSeed where the straight angle line from the plant angles to q
// fits in rSeed * L; the keys on the way are that line (row 0 = the plant).
const INF = 1e18;
const PEN = 8; // soft-row penalty for an infeasible node
type Seed = { qidx: number; cost: number; keys: [number, number, number][] };
const seedAt: (Seed | undefined)[][] = rows.map(() => []);
let nSeeds = 0;
const MAX_SEED = 14;
for (let qidx = 0; qidx < NN; qidx++) {
  const dtn = wrap(TND[qidx] - plantA.tn), dth = wrap(THD[qidx] - plantA.th);
  const rSeed = Math.max(1, Math.ceil(Math.max(Math.abs(dtn), Math.abs(dth)) / L - 1e-9));
  if (rSeed > MAX_SEED || rP + rSeed >= rows.length) continue;
  let cost = 0, ok = true;
  const kk: [number, number, number][] = [[rows[rP].k / 240, plantA.tn, plantA.th]];
  for (let j = 1; j <= rSeed; j++) {
    const u = j / rSeed;
    const tn = plantA.tn + dtn * u, th = plantA.th + dth * u;
    const ev = evalAt(rP + j, tn, th);
    if (ev.bad && !rows[rP + j].soft) { ok = false; break; }
    cost += ev.cost + (ev.bad ? PEN : 0);
    if (j < rSeed) kk.push([rows[rP + j].k / 240, tn, th]);
  }
  if (!ok) continue;
  seedAt[rP + rSeed].push({ qidx, cost, keys: kk });
  nSeeds++;
}
console.log(`w281plan: seed nodes ${nSeeds}`);
let prev = new Float64Array(NN).fill(INF);
const parents: Int32Array[] = [];
for (let i = 0; i < rP; i++) parents.push(new Int32Array(NN).fill(-1));
let started = false;

for (let r = rP; r < rows.length; r++) {
  const rd = rows[r];
  const cur = new Float64Array(NN).fill(INF);
  const par = new Int32Array(NN).fill(-1);
  for (const sd of seedAt[r]) {
    if (!sd) continue;
    if (sd.cost < cur[sd.qidx]) { cur[sd.qidx] = sd.cost; par[sd.qidx] = -2; }
  }
  const nc = new Float32Array(NN);
  for (let i = 0; i < NN; i++) {
    if (rd.bad[i] || rd.armBad[i]) {
      const f = nearArr[r][i];
      if (f < 0) nc[i] = INF;
      else {
        const ld = Math.hypot((TND[f] - TND[i]) / RAD, (THD[f] - THD[i]) / RAD);
        // the lead is kept small: a big bare-head jump breaks headhop/motion
        nc[i] = ld > LEAD_MAX ? INF : rd.cost[i] + 0.2 * ld;
      }
    } else nc[i] = rd.cost[i];
  }
  if (!started) {
    let any = false;
    for (let i = 0; i < NN; i++) if (cur[i] < INF) { any = true; break; }
    if (!any) { parents.push(par); prev = cur; continue; }
    started = true;
  }
  // the plan key at a node: the state itself when safe, else the lead; the
  // key may move <= KEYSTEP m per 240 Hz row (the headhop cap: 0.05 m)
  const tgt = new Int32Array(NN);
  for (let i = 0; i < NN; i++) {
    const q = rd.bad[i] || rd.armBad[i] ? nearArr[r][i] : i;
    tgt[i] = q < 0 ? -1 : q;
  }
  for (let k = 0; k < NE; k++) {
    const p0 = eFromA[k];
    const pv = prev[p0];
    if (pv >= INF) continue;
    const q = eToA[k];
    const c = nc[q];
    if (c >= INF) continue;
    const tp0 = tgt[p0], tq0 = tgt[q];
    if (tp0 < 0 || tq0 < 0) continue;
    if (Math.hypot(OX[tgt[q]] - OX[tgt[p0]], OY[tgt[q]] - OY[tgt[p0]]) > KEYSTEP) continue;
    const v = pv + 100 * eDs2A[k] + c;
    if (v < cur[q]) { cur[q] = v; par[q] = eFromA[k]; }
  }
  parents.push(par);
  const prevIn = prev;
  prev = cur;
  if (r < 60 || r % 20 === 0 || process.env.W316_DBG) {
    let reach = 0, nSeedState = 0, nTrans = 0;
    for (let i = 0; i < NN; i++) if (cur[i] < INF) { reach++; if (par[i] === -2) nSeedState++; else if (par[i] >= 0) nTrans++; }
    let pmin = 1e9, pmax = -1e9, bmin = 1e9, bmax = -1e9;
    for (let i = 0; i < NN; i++) if (cur[i] < INF) { const bi = Math.floor(i / NP), pi = i - bi * NP; if (pi < pmin) pmin = pi; if (pi > pmax) pmax = pi; if (bi < bmin) bmin = bi; if (bi > bmax) bmax = bi; }
    console.log(`w281plan: k ${rd.k} t ${(rd.k / 240).toFixed(3)} reach ${reach} seeds ${nSeedState} trans ${nTrans} psi[${reach ? pmin / 4 : 0},${reach ? pmax / 4 : 0}] beta[${reach ? (BETA0 + bmin * G).toFixed(1) : 0},${reach ? (BETA0 + bmax * G).toFixed(1) : 0}]`);
    if (false && process.env.W316_DBG && r === 25) {
      for (let i = 0; i < NN; i++) if (cur[i] < INF && par[i] === -2) {
        const bi = Math.floor(i / NP), pi = i - bi * NP;
        console.log(`  seed state psi ${pi} beta ${BETA0 + bi} tn ${(TND[i] / RAD).toFixed(2)} th ${(THD[i] / RAD).toFixed(2)}`);
        for (let db = -2; db <= 2; db++) for (let dp = -2; dp <= 2; dp++) {
          const bj = bi + db, pj = ((pi + dp) % NP + NP) % NP;
          if (bj < 0 || bj >= NB) continue;
          const q = bj * NP + pj;
          const dtn = wrap(TND[q] - TND[i]), dth = wrap(THD[q] - THD[i]);
          const okL = Math.abs(dtn) <= L + 1e-9 && Math.abs(dth) <= L + 1e-9;
          const reasons: string[] = [];
          for (const g of rd.bare) { const rr = checkOffset(g, OX[q], OY[q], 0, 0.013); if (!rr.ok) reasons.push('bare:' + rr.reason); }
          for (const g of rd.drawn) { const head = { x: g.chest.x + OX[q], y: g.chest.y + OY[q] }; const dN = Math.min(seg(head, g.shN, g.elN), seg(head, g.elN, g.haN)); if (dN < 0.116) reasons.push('drawnArmN'); }
          console.log(`    nb dp${dp} db${db} L${okL ? 'ok' : 'NO'} dtn ${(dtn / RAD).toFixed(2)} dth ${(dth / RAD).toFixed(2)} ${reasons.join(',') || 'ok'}`);
        }
      }
    }
    if (reach === 0) {
      console.log(`w281plan: DIED at row ${r} k ${rd.k} t ${(rd.k / 240).toFixed(4)}`);
      {
        const hist: Record<string, number> = {};
        for (let i = 0; i < NN; i++) {
          if (prevIn[i] >= INF) continue;
          const bi = Math.floor(i / NP), pi = i - bi * NP;
          for (let db = -3; db <= 3; db++) for (let dp = -2; dp <= 2; dp++) {
            const bj = bi + db, pj = ((pi + dp) % NP + NP) % NP;
            if (bj < 0 || bj >= NB) continue;
            const q = bj * NP + pj;
            const dtn = wrap(TND[q] - TND[i]), dth = wrap(THD[q] - THD[i]);
            if (Math.abs(dtn) > L + 1e-9 || Math.abs(dth) > L + 1e-9) continue;
            const rs: string[] = [];
            for (const g of rd.bare) { const rr = checkOffset(g, OX[q], OY[q], 0, 0.013); if (!rr.ok) rs.push('bare:' + rr.reason); }
            for (const g of rd.drawn) { const head = { x: g.chest.x + OX[q], y: g.chest.y + OY[q] }; const dN = Math.min(seg(head, g.shN, g.elN), seg(head, g.elN, g.haN)); if (dN < 0.116) rs.push('drawnArmN'); }
            const key = rs.join(',') || 'OK';
            hist[key] = (hist[key] || 0) + 1;
          }
        }
        console.log('  neighbour reasons at death:', JSON.stringify(hist));
        for (let i = 0; i < NN; i++) if (prevIn[i] < INF) { const bi = Math.floor(i / NP), pi = i - bi * NP; console.log(`  state psi ${pi} beta ${(BETA0 + bi).toFixed(1)} off (${OX[i].toFixed(3)},${OY[i].toFixed(3)})`); }
      }
      process.exit(1);
    }
  }
}
let bi = -1, bv = INF;
for (let idx = 0; idx < NN; idx++) if (prev[idx] < bv) { bv = prev[idx]; bi = idx; }
if (bi < 0) { console.log('w281plan: NO PATH'); process.exit(1); }
const seqIdx = new Array(rows.length).fill(-1);
seqIdx[rows.length - 1] = bi;
let seedRow = -1;
for (let r = rows.length - 1; r > 0; r--) {
  const p = parents[r][seqIdx[r]];
  if (p === -2) { seedRow = r; break; }
  if (p < 0) { console.log('w281plan: BACKTRACK FAIL at', r); process.exit(1); }
  seqIdx[r - 1] = p;
}
if (seedRow < 0) { console.log('w281plan: NO SEED IN PATH'); process.exit(1); }
const keys: [number, number, number][] = [];
for (let r = 0; r < rP; r++) {
  const a2 = offAng(pockX[rows[r].k - kStart], pockY[rows[r].k - kStart]);
  keys.push([rows[r].k / 240, a2.tn, a2.th]);
}
{
  const sd = seedAt[seedRow].find((x) => x && x.qidx === seqIdx[seedRow])!;
  for (const k of sd.keys) keys.push(k);
}
for (let r = seedRow; r < rows.length; r++) {
  const idx = seqIdx[r];
  if (idx < 0) { console.log('w281plan: GAP at row', r); process.exit(1); }
  // the plan key is the BARE head target: the state itself when it is
  // bare-feasible, else the nearest bare-feasible node (the lead)
  const tIdx = rows[r].bad[idx] || rows[r].armBad[idx] ? nearArr[r][idx] : idx;
  keys.push([rows[r].k / 240, TND[tIdx], THD[tIdx]]);
}
// verify: the keys' offsets against every bare and drawn row (keys are dense, one per 240 Hz row)
let worstN = Infinity, worstAt = 0, badBare = 0, badArm = 0, maxDn = 0, maxDh = 0;
const keyAng = (tp: number): { tn: number; th: number } => {
  if (tp <= keys[0][0]) return { tn: keys[0][1], th: keys[0][2] };
  for (let i = 1; i < keys.length; i++) {
    if (tp <= keys[i][0] + 1e-9) {
      const a = keys[i - 1], b = keys[i];
      const u = Math.max(0, Math.min(1, (tp - a[0]) / Math.max(1e-12, b[0] - a[0])));
      return { tn: a[1] + wrap(b[1] - a[1]) * u, th: a[2] + wrap(b[2] - a[2]) * u };
    }
  }
  const z = keys[keys.length - 1];
  return { tn: z[1], th: z[2] };
};
// the drawn state follows the keys through the 3.5 deg/frame step cap
let sDn = plantA.tn, sDh = plantA.th;
const clampL = (v: number): number => Math.max(-L, Math.min(L, v));
for (let r = 0; r < rows.length; r++) {
  const tp = rows[r].k / 240;
  const a = keyAng(tp);
  if (r > 0) {
    sDn += clampL(wrap(a.tn - sDn)); sDh += clampL(wrap(a.th - sDh));
  }
  const oxk = RN * Math.cos(a.tn) + RH * Math.cos(a.th), oyk = RN * Math.sin(a.tn) + RH * Math.sin(a.th);
  for (const g of rows[r].bare) {
    const res = checkOffset(g, oxk, oyk, 0, 0.013);
    if (!res.ok) { badBare++; if (badBare <= 40) console.log(`w281plan: bare-infeasible t ${g.t.toFixed(3)} bar ${g.bar} ${res.reason}`); }
  }
  const ox = RN * Math.cos(sDn) + RH * Math.cos(sDh), oy = RN * Math.sin(sDn) + RH * Math.sin(sDh);
  for (const g of rows[r].drawn) {
    const head = { x: g.chest.x + ox, y: g.chest.y + oy };
    const dN = Math.min(seg(head, g.shN, g.elN), seg(head, g.elN, g.haN));
    if (dN < worstN) { worstN = dN; worstAt = g.t; }
    if (dN < 0.116) { badArm++; if (badArm <= 60) console.log(`w281plan: drawn armN t ${g.t.toFixed(3)} bar ${g.bar} chord ${dN.toFixed(3)}`); }
  }
}
for (let r = 1; r < keys.length; r++) {
  maxDn = Math.max(maxDn, Math.abs(wrap(keys[r][1] - keys[r - 1][1])));
  maxDh = Math.max(maxDh, Math.abs(wrap(keys[r][2] - keys[r - 1][2])));
}
console.log(`w281plan: keys ${keys.length}; max angle step per 240 Hz row: neck ${(maxDn / RAD).toFixed(3)} deg, head ${(maxDh / RAD).toFixed(3)} deg`);
console.log(`w281plan: drawn near-arm chord min ${worstN.toFixed(3)} m at t ${worstAt.toFixed(3)}; armN rows ${badArm}; bare infeasible (row,bar) ${badBare}`);
console.log(`w281plan: keys lead the drawn state (the bare head vaults at the headcheck pose; the drawn head follows the keys through the 3.5 deg/frame cap)`);
const keyStr = keys.map((k) => `  [${k[0].toFixed(6)}, ${k[1].toFixed(6)}, ${k[2].toFixed(6)}],`).join('\n');
writeFileSync(
  'src/headkeys.ts',
  `// w281-head (W.316): the AUTHORED head plan (pole, neck angle, head angle), dense over
// ${keys[0][0].toFixed(6)}..${keys[keys.length - 1][0].toFixed(6)}, one key per 240 Hz pole row. Generated by
// tools/w281plan.ts on the DRAWN chain (renderer prevJoints: drawn pole chest, drawn arms):
// bare headcheck/bodycheck/invert floors, the drawn near-arm bone chord floor 0.116 m
// (pen <= 0.03), the 60 Hz neck/head governor step cap (3.5 deg per drawn frame), started
// at the drawn plant pose and pulled to the solver's own pose. The rig draws
// neck = chest + 0.169 u(tn) and head = neck + 0.232 u(th). Do not hand-edit: regenerate.
export const HEAD_KEYS_AUTHORED: [number, number, number][] = [
${keyStr}
];
`,
);
console.log(`w281plan: wrote src/headkeys.ts with ${keys.length} keys`);
void CAP; void countFeas; void pocketOK;
