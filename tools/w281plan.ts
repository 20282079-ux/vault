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
// The DP runs on the angle pair (psi 0.25 deg, beta 0.5 deg) (the offset grid is
// singular at the reach circle): offset = RN e^{i psi} + RH e^{i(psi - beta)},
// RN 0.169, RH 0.232. State = the DRAWN head; the plan key = the BARE head
// target = the state when the state is bare-feasible AND drawn-arm-clear
// (chord >= 0.116 m), else the nearest such node (chamfer lead, <= 16 deg and
// cost 0.2/deg). Bare floors are hard (the headcheck/bodycheck/invertcheck
// facts); the drawn near-arm chord 0.116 m is a soft penalty (8 per bad geo);
// the plan key may move <= 0.05 m per 240 Hz row (the headhop cap).
//
// W.317: the keys are the head's OFFSET from the chest (ox, oy) in drawn space
// (the drawn head from the drawn chest = the hang target), applied directly by
// the rig (src/rig.ts headKeyPose + the drawGovern pole override): the drawn
// head is exactly the planned state, and the bare chain uses the same offset
// from its own chest. No lead targets.
// Hard: the bare floors (all rows) and the drawn near-arm chord 0.116 m where
// the DP can reach it; a row is soft (arm chord a heavy penalty, 8 per bad
// geo) only when no state is both bare-ok and arm-clean (the plant window)
// or when the previous hard rows made it unreachable. Soft rows are printed.
// Rate: |d neck|, |d head| <= 0.875 deg per 240 Hz row (3.5 deg per 60 Hz
// frame) - with the keys applied directly this is the plan's own limit, and it
// keeps the head's offset step <= 0.024 m per frame (headhop 0.05).
//   tsx tools/w281plan.ts [--cache tmp/w316_geo2.json]
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { collectGeoDrawn, collectGeo, checkOffset, CAP, type GeoRow, type V } from './w281geom';
const BARS = [4.6, 4.9, 5.5, 6.0];
const W317_BARE = Number(process.env.W317_BARE || 2);
// W.320: the top hand above the head target (the higher hand y - head centre y) and its weight
const W320_HAND = Number(process.env.W320_HAND || 4);
const HAND_MIN = 0.25;
const RN = 0.169, RH = 0.232;
const STEP_DEG = 3.5; // the 60 Hz neck/head governor step cap (src/rig.ts drawGovern)
// ---- geometry (cached: the drawn collection is ~4 min for four bars) ----
// the reference pose (the pull target): the base plan's head offsets (the
// approved look, from the base src/headkeys.ts, angles -> offset); before the
// base plan's first key the drawn solver's own (pocket) offset.
const baseOff: [number, number, number][] = existsSync('tmp/w317_base_off.json') ? JSON.parse(readFileSync('tmp/w317_base_off.json', 'utf8')) : [];
const baseOffAt = (tp: number): { x: number; y: number } | null => {
  if (!baseOff.length) return null;
  if (tp <= baseOff[0][0]) return { x: baseOff[0][1], y: baseOff[0][2] };
  const z = baseOff[baseOff.length - 1];
  if (tp >= z[0]) return { x: z[1], y: z[2] };
  for (let i = 1; i < baseOff.length; i++) {
    if (tp <= baseOff[i][0] + 1e-9) {
      const a = baseOff[i - 1], b = baseOff[i];
      const u = (tp - a[0]) / Math.max(1e-12, b[0] - a[0]);
      return { x: a[1] + (b[1] - a[1]) * u, y: a[2] + (b[2] - a[2]) * u };
    }
  }
  return { x: z[1], y: z[2] };
};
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
const G = 0.25; // deg per psi cell (the 0.875 deg row step is 3.5 cells)
const GB = 0.5; // deg per beta cell
const BMAX = 110; // the head offset bend: d = sqrt(RN^2 + RH^2 + 2 RN RH cos beta), d in [0.21, 0.401]
const BETA0 = 0.5; // the straight pose (the drawn plant/pocket head sits at the reach circle)
const NP = Math.round(360 / G), NB = Math.round((BMAX - BETA0) / GB) + 1;
const NN = NP * NB;
const TND = new Float64Array(NN), THD = new Float64Array(NN), OX = new Float64Array(NN), OY = new Float64Array(NN);
const RAD = Math.PI / 180;
for (let bi = 0; bi < NB; bi++) {
  const beta = (BETA0 + bi * GB) * RAD;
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
type RowData = { k: number; soft: boolean; bareFeas: boolean; bad: Uint8Array; armBad: Uint8Array; hBad: Uint8Array; handFeas: boolean; cost: Float32Array; barePen: Float32Array; bare: CacheRow[]; drawn: CacheRow[] };
// W.321: per-row state classification (bare floors, drawn arm chord count) is
// cached so the DP can be re-run with other head-offset caps in seconds.
const ST_FILE = 'tmp/w321_states.bin';
const CAPD = Number(process.env.W321_CAP || 0.401);
const DST = new Float64Array(NN);
for (let i = 0; i < NN; i++) DST[i] = Math.hypot(OX[i], OY[i]);
const nRowsTot = kEnd - kStart + 1;
const nBits = Math.ceil(NN / 8);
const rowBytes = NN + nBits;
let stBuf: Buffer | null = null;
if (existsSync(ST_FILE)) {
  const b = readFileSync(ST_FILE);
  if (b.length === 8 + nRowsTot * rowBytes && b.readInt32LE(0) === NN && b.readInt32LE(4) === nRowsTot) stBuf = b;
}
console.log(`w281plan: state cache ${stBuf ? 'loaded' : 'absent'} (${ST_FILE}), cap ${CAPD}`);
let rows: RowData[] = [];
let armAll = 0;
const rowBuf = stBuf ? null : Buffer.alloc(8 + nRowsTot * rowBytes);
if (rowBuf) { rowBuf.writeInt32LE(NN, 0); rowBuf.writeInt32LE(nRowsTot, 4); }
for (let r0 = 0; r0 < nRowsTot; r0++) {
  const k = kStart + r0;
  const bare = bareMap.get(k) || [], drawn = drawnMap.get(k) || [];
  const tp = k / 240;
  const bad = new Uint8Array(NN), armBad = new Uint8Array(NN), armCnt = new Uint8Array(NN), cost = new Float32Array(NN);
  let sx = 0, sy = 0, ns = 0;
  for (const g of drawn) { sx += g.solverOx; sy += g.solverOy; ns++; }
  if (ns) { sx /= ns; sy /= ns; }
  const bo = baseOffAt(tp);
  if (bo && baseOff.length && tp >= baseOff[0][0] - 1e-9) { sx = bo.x; sy = bo.y; }
  else if (!ns) { for (const g of bare) { sx += g.solverOx; sy += g.solverOy; ns++; } if (ns) { sx /= ns; sy /= ns; } }
  const off = rowBuf ? 8 + r0 * rowBytes : 8 + r0 * rowBytes;
  for (let idx = 0; idx < NN; idx++) {
    const ox = OX[idx], oy = OY[idx];
    let b = 0, arm = 0, ac = 0;
    if (stBuf) {
      b = (stBuf[off + NN + (idx >> 3)] >> (idx & 7)) & 1;
      ac = stBuf[off + idx];
      arm = ac > 0 ? 1 : 0;
    } else {
      for (const g of bare) if (!checkOffset(g, ox, oy, 0, 0.013).ok) b++;
      for (const g of drawn) {
        const head = { x: g.chest.x + ox, y: g.chest.y + oy };
        const dN = Math.min(seg(head, g.shN, g.elN), seg(head, g.elN, g.haN));
        if (dN < 0.116) { arm++; ac++; }
      }
      arm = arm > 0 ? 1 : 0;
      rowBuf![off + idx] = ac;
      if (b > 0) rowBuf![off + NN + (idx >> 3)] |= 1 << (idx & 7);
    }
    if (DST[idx] > CAPD + 1e-9) b = 1; // W.321: the head-offset cap (hard)
    bad[idx] = b > 0 ? 1 : 0;
    armBad[idx] = arm as 0 | 1;
    armCnt[idx] = ac;
    const d = DST[idx];
    cost[idx] = 0.3 * Math.hypot(ox - sx, oy - sy) + 0.002 * Math.max(0, 0.03 - 0.401 + d);
  }
  let nBareOK = 0, nArmOK = 0;
  for (let i = 0; i < NN; i++) { if (!bad[i]) nBareOK++; if (!bad[i] && !armBad[i]) nArmOK++; }
  if (k >= 128 && k <= 172 && k % 2 === 0) console.log(`w281plan: row k ${k} t ${tp.toFixed(3)} bareOK ${nBareOK} armOK ${nArmOK}`);
  const softRow = tp <= SOFT_END + 1e-9 || nArmOK === 0;
  if (softRow) {
    armAll++;
    const nGeo = bare.length + drawn.length;
    if (nGeo && drawn.length) for (let i = 0; i < NN; i++) if (armCnt[i]) cost[i] += (8 * armCnt[i]) / nGeo;
  }
  const barePen = new Float32Array(NN);
  for (let i = 0; i < NN; i++) barePen[i] = bare.length ? (W317_BARE * (bad[i] ? 1 : 0)) / (bare.length + drawn.length) : 0;
  const bareFeas = nBareOK > 0;
  if (tp >= 0.54 && tp <= 0.95 && k % 6 === 0) console.log(`w281plan: feas k ${k} t ${tp.toFixed(3)} bareOK ${nBareOK} armOK ${nArmOK}`);
  rows.push({ k, soft: softRow, bareFeas, bad, armBad, hBad: new Uint8Array(0), handFeas: false, cost, barePen, bare, drawn });
  if (k === 30 || k === 60 || k === 120 || k === 240) {
    let cmin = 1e9, imin = -1, cbase = 1e9, nArm = 0;
    for (let i = 0; i < NN; i++) {
      if (armBad[i]) { nArm++; continue; }
      if (cost[i] + barePen[i] < cmin) { cmin = cost[i] + barePen[i]; imin = i; }
      if (Math.hypot(OX[i] - sx, OY[i] - sy) < 0.01 && cost[i] + barePen[i] < cbase) cbase = cost[i] + barePen[i];
    }
    console.log(`w281plan: DBG k ${k} target (${sx.toFixed(3)},${sy.toFixed(3)}) nBareBad ${bad.reduce((a2: number, v: number) => a2 + v, 0)} minCost ${cmin.toFixed(3)} at (${imin >= 0 ? OX[imin].toFixed(3) : '-'},${imin >= 0 ? OY[imin].toFixed(3) : '-'}) baseCost ${cbase.toFixed(3)}`);
  }
}
if (rowBuf) { writeFileSync(ST_FILE, rowBuf); console.log(`w281plan: wrote state cache ${ST_FILE}`); }
console.log(`w281plan: rows ${rows.length}; soft rows ${armAll} (t <= ${SOFT_END} or no bare-ok arm-clean state): ${rows.filter((r) => r.soft).map((r) => (r.k / 240).toFixed(3)).join(' ')}`);
const L0 = (STEP_DEG * RAD) / 4;
const NB_HALF = 3, NP_HALF = 3; // +-1.5 deg bend, +-0.75 deg direction (the exact angle test follows)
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
const offAng = (ox: number, oy: number): { tn: number; th: number } => {
  const d = Math.hypot(ox, oy);
  const beta = Math.acos(Math.max(-1, Math.min(1, (d * d - RN * RN - RH * RH) / (2 * RN * RH))));
  const al = Math.asin(Math.max(-1, Math.min(1, (RH * Math.sin(beta)) / d)));
  const tn = Math.atan2(oy, ox) + al;
  return { tn, th: tn - beta };
};
// the DP starts at the drawn plant pose (row 0): the drawn head starts on the
// near arm at the plant and leaves at the rate cap.
const rP = 0;
const plantA = offAng(startO.x, startO.y);
console.log(`w281plan: DP start row ${rP} k ${rows[rP].k} t ${(rows[rP].k / 240).toFixed(4)}, plant angles (${(plantA.tn / RAD).toFixed(2)}, ${(plantA.th / RAD).toFixed(2)}) deg, offset (${startO.x.toFixed(3)},${startO.y.toFixed(3)})`);
const evalAt = (rowIdx: number, tn: number, th: number, soft: Uint8Array): { bad: boolean; cost: number } => {
  const rd = rows[rowIdx];
  const ox = RN * Math.cos(tn) + RH * Math.cos(th), oy = RN * Math.sin(tn) + RH * Math.sin(th);
  let bareB = 0, armB = 0;
  for (const g of rd.bare) if (!checkOffset(g, ox, oy, 0, 0.013).ok) bareB++;
  for (const g of rd.drawn) {
    const head = { x: g.chest.x + ox, y: g.chest.y + oy };
    if (Math.min(seg(head, g.shN, g.elN), seg(head, g.elN, g.haN)) < 0.116) armB++;
  }
  let sx = 0, sy = 0, ns = 0;
  for (const g of rd.drawn) { sx += g.solverOx; sy += g.solverOy; ns++; }
  if (ns) { sx /= ns; sy /= ns; }
  const bo = baseOffAt(rd.k / 240);
  if (bo && baseOff.length && rd.k / 240 >= baseOff[0][0] - 1e-9) { sx = bo.x; sy = bo.y; }
  const nGeo = rd.bare.length + rd.drawn.length;
  const pen = soft[rowIdx] ? 8 * (nGeo ? armB / nGeo : 0) : (armB > 0 ? 1e6 : 0);
  let hmin = 9; for (const g of rd.drawn) { const hm2 = Math.max(g.haN.y, g.haF.y) - (g.chest.y + oy); if (hm2 < hmin) hmin = hm2; }
  const handShort = rd.drawn.length && hmin < HAND_MIN ? (HAND_MIN - hmin) / rd.drawn.length : 0;
  const hb = !soft[rowIdx] && rd.handFeas && rd.drawn.length ? hmin < HAND_MIN - 1e-6 : false;
  return { bad: (!soft[rowIdx] && armB > 0) || hb || (rd.bareFeas && bareB > 0), cost: 0.3 * Math.hypot(ox - sx, oy - sy) + 0.002 * Math.max(0, 0.03 - 0.401 + Math.hypot(ox, oy)) + pen + W317_BARE * (nGeo ? bareB / nGeo : 0) + W320_HAND * handShort };
};
const INF = 1e9; // exact in float32; BIG = the 'no real cost' threshold
const BIG = 1e8;
type Seed = { qidx: number; cost: number; keys: [number, number, number][] };
const MAX_SEED = 14;
type DpRes = { ok: true; seqIdx: number[]; parents: Int32Array[]; prev: Float64Array } | { ok: false; died: number };
const softInit = new Uint8Array(rows.length);
for (let r = 0; r < rows.length; r++) softInit[r] = rows[r].soft ? 1 : 0;
const seedAt: (Seed | undefined)[][] = rows.map(() => []);
{
  let nSeeds = 0;
  for (let qidx = 0; qidx < NN; qidx++) {
    const dtn = wrap(TND[qidx] - plantA.tn), dth = wrap(THD[qidx] - plantA.th);
    const rSeed = Math.max(1, Math.ceil(Math.max(Math.abs(dtn), Math.abs(dth)) / L - 1e-9));
    if (rSeed > MAX_SEED || rP + rSeed >= rows.length) continue;
    let cost = 0, ok = true;
    const kk: [number, number, number][] = [[rows[rP].k / 240, startO.x, startO.y]];
    for (let j = 1; j <= rSeed; j++) {
      const u = j / rSeed;
      const tn = plantA.tn + dtn * u, th = plantA.th + dth * u;
      const ev = evalAt(rP + j, tn, th, softInit);
      if (ev.bad) { ok = false; break; }
      cost += ev.cost;
      if (j < rSeed) kk.push([rows[rP + j].k / 240, RN * Math.cos(tn) + RH * Math.cos(th), RN * Math.sin(tn) + RH * Math.sin(th)]);
    }
    if (!ok) continue;
    seedAt[rP + rSeed].push({ qidx, cost, keys: kk });
    nSeeds++;
  }
  console.log(`w281plan: seed nodes ${nSeeds}`);
}
const soft = new Uint8Array(rows.length);
{
// forward reachability: the MINIMAL soft set. The arm chord (0.116 m) is a hard
// constraint on every row where an arm-clean state is reachable from the
// previous row at the rate cap; a row becomes soft (arm chord a heavy penalty)
// only when that reach is zero.
{
  let prevR = new Uint8Array(NN);
  let nSoft = 0;
  for (let r = rP; r < rows.length; r++) {
    const rd = rows[r];
    const cur = new Uint8Array(NN);
    for (const sd of seedAt[r]) if (sd) cur[sd.qidx] = 1;
    for (let k = 0; k < NE; k++) {
      if (!prevR[eFromA[k]]) continue;
      const q = eToA[k];
      if (rd.armBad[q] && !softInit[r]) continue;
      cur[q] = 1;
    }
    let any = false;
    for (let i = 0; i < NN; i++) if (cur[i]) { any = true; break; }
    if (!any && !softInit[r]) {
      soft[r] = 1; nSoft++;
      for (let k = 0; k < NE; k++) if (prevR[eFromA[k]]) cur[eToA[k]] = 1;
    }
    prevR = cur;
  }
  console.log(`w281plan: soft set: plant rows ${rows.filter((r2) => r2.soft).length} + reach-zero rows ${nSoft}: ${rows.filter((_r2, i) => soft[i] && !rows[i].soft).map((r2) => (r2.k / 240).toFixed(3)).join(' ')}`);
}
}
for (let r = 0; r < rows.length; r++) soft[r] = (process.env.W317_ALLSOFT || soft[r] || softInit[r]) ? 1 : 0;
// W.320: the top-hand target is hard by the same rule: soft only where no state meets it
const handSoft = rows.map((rd) => !rd.handFeas);
const runDP = (softArr: Uint8Array): DpRes => {
  let prev = new Float64Array(NN).fill(INF);
  const parents: Int32Array[] = [];
  let started = false;
  for (let r = rP; r < rows.length; r++) {
    const rd = rows[r];
    let inN = 0, inPlo = 1e9, inPhi = -1, inOylo = 1e9, inOyhi = -1e9;
    for (let i = 0; i < NN; i++) if (prev[i] < BIG) { inN++; const pi = i % NP; if (pi < inPlo) inPlo = pi; if (pi > inPhi) inPhi = pi; if (OY[i] < inOylo) inOylo = OY[i]; if (OY[i] > inOyhi) inOyhi = OY[i]; }
    const cur = new Float64Array(NN).fill(INF);
    const par = new Int32Array(NN).fill(-1);
    for (const sd of seedAt[r]) {
      if (!sd) continue;
      if (sd.cost < cur[sd.qidx]) { cur[sd.qidx] = sd.cost; par[sd.qidx] = -2; }
    }
    const nc = new Float32Array(NN);
    for (let i = 0; i < NN; i++) {
      if ((rd.armBad[i] && !softArr[r]) || (rd.hBad[i] && rd.handFeas && !softArr[r]) || (rd.bad[i] && rd.bareFeas)) nc[i] = INF;
      else nc[i] = rd.cost[i] + rd.barePen[i];
    }
    if (!started) {
      let any = false;
      for (let i = 0; i < NN; i++) if (cur[i] < INF) { any = true; break; }
      if (!any) { parents.push(par); prev = cur; continue; }
      started = true;
    }
    for (let k = 0; k < NE; k++) {
      const pv = prev[eFromA[k]];
      if (pv >= BIG) continue;
      const q = eToA[k];
      const c = nc[q];
      if (c >= BIG) continue;
      const v = pv + 100 * eDs2A[k] + c;
      if (v < cur[q]) { cur[q] = v; par[q] = eFromA[k]; }
    }
    parents.push(par);
    prev = cur;
    {
      let reach = 0;
      for (let i = 0; i < NN; i++) if (cur[i] < INF) reach++;
      if (reach === 0) {
        let nb = 0, lo = 1e9, hi = -1;
        for (let i = 0; i < NN; i++) if (!rd.bad[i]) { nb++; const pi = i % NP; if (pi < lo) lo = pi; if (pi > hi) hi = pi; }
        console.log(`w281plan: DIED at row ${r} k ${rd.k} t ${(rd.k / 240).toFixed(4)} soft=${softArr[r]} bareOK ${nb} psi ${(lo / 4).toFixed(1)}..${(hi / 4).toFixed(1)} deg cap ${CAPD}`);
        { let blo = 1e9, bhi = -1e9, bo = 0;
          for (let i = 0; i < NN; i++) if (!rd.bad[i]) { bo++; if (OY[i] < blo) blo = OY[i]; if (OY[i] > bhi) bhi = OY[i]; }
          console.log(`w281plan: incoming reach ${inN} psi ${(inPlo / 4).toFixed(1)}..${(inPhi / 4).toFixed(1)} oy ${inOylo.toFixed(3)}..${inOyhi.toFixed(3)} | death-row bareOK ${bo} oy ${blo.toFixed(3)}..${bhi.toFixed(3)}`); }
        return { ok: false, died: r };
      }
      if (process.env.W316_DBG && r % 20 === 0) console.log(`w281plan: k ${rd.k} t ${(rd.k / 240).toFixed(3)} reach ${reach} soft ${softArr[r]}`);
    }
  }
  let bi = -1, bv = INF, nfin = 0;
  for (let idx = 0; idx < NN; idx++) if (prev[idx] < BIG) { nfin++; if (prev[idx] < bv) { bv = prev[idx]; bi = idx; } }
  console.log(`w281plan: DBG DP terminal cost ${bv.toFixed(3)} at (${bi >= 0 ? OX[bi].toFixed(3) : '-'},${bi >= 0 ? OY[bi].toFixed(3) : '-'}) finite ${nfin}`);
  {
    const m = baseOffAt(rows[rows.length - 1].k / 240)!;
    let near = -1, nd = 1e9;
    for (let i = 0; i < NN; i++) { const dd = Math.hypot(OX[i] - m.x, OY[i] - m.y); if (dd < nd) { nd = dd; near = i; } }
    let rmin = 1e9, rmax = -1e9, finNear = prev[near] < BIG;
    for (let i = 0; i < NN; i++) if (prev[i] < BIG) { const pi2 = i % NP; if (pi2 < rmin) rmin = pi2; if (pi2 > rmax) rmax = pi2; }
    console.log(`w281plan: DBG end: base (${m.x.toFixed(3)},${m.y.toFixed(3)}) nearest state (${OX[near].toFixed(3)},${OY[near].toFixed(3)}) dist ${nd.toFixed(3)} finite ${finNear} cost ${prev[near].toFixed(2)}; reach psi range ${(rmin / 4).toFixed(1)}..${(rmax / 4).toFixed(1)}`);
  }
  if (bi < 0) return { ok: false, died: rows.length - 1 };
  const seqIdx = new Array(rows.length).fill(-1);
  seqIdx[rows.length - 1] = bi;
  for (let r = rows.length - 1; r > 0; r--) {
    const p = parents[r][seqIdx[r]];
    if (p === -2) break;
    if (p < 0) { console.log('w281plan: BACKTRACK FAIL at', r); process.exit(1); }
    seqIdx[r - 1] = p;
  }
  return { ok: true, seqIdx, parents, prev };
};
let res: DpRes | null = null;
for (let attempt = 0; attempt < 6 && !res; attempt++) {
  const r2 = runDP(soft);
  if (r2.ok) { res = r2; break; }
  const d = r2.died;
  console.log(`w281plan: attempt ${attempt}: marking rows ${d - 1}..${d} soft and retrying`);
  if (d > 0) soft[d - 1] = 1;
  soft[d] = 1;
  if (d + 1 < rows.length) soft[d + 1] = 1;
}
if (!res || !res.ok) { console.log(`w281plan: NO PATH at cap ${CAPD}`); process.exit(1); }
const { seqIdx, parents } = res;
let seedRow = -1;
for (let r = rows.length - 1; r > 0; r--) {
  const p = parents[r][seqIdx[r]];
  if (p === -2) { seedRow = r; break; }
  if (p < 0) { console.log('w281plan: BACKTRACK FAIL at', r); process.exit(1); }
}
if (seedRow < 0) { console.log('w281plan: NO SEED IN PATH'); process.exit(1); }
// keys = the plan offsets: the seed's plant line, then the DP states
const keys: [number, number, number][] = [];
{
  // rows 0..seedRow: the plant pose and the straight angle line to the seed node
  const q = seqIdx[seedRow];
  const dtn = wrap(TND[q] - plantA.tn), dth = wrap(THD[q] - plantA.th);
  for (let r = 0; r < seedRow; r++) {
    const u = r / seedRow;
    const tn = plantA.tn + dtn * u, th = plantA.th + dth * u;
    keys.push([rows[r].k / 240, r === 0 ? startO.x : RN * Math.cos(tn) + RH * Math.cos(th), r === 0 ? startO.y : RN * Math.sin(tn) + RH * Math.sin(th)]);
  }
}
for (let r = seedRow; r < rows.length; r++) {
  const idx = seqIdx[r];
  if (idx < 0) { console.log('w281plan: GAP at row', r); process.exit(1); }
  keys.push([rows[r].k / 240, OX[idx], OY[idx]]);
}
// verify: the keys against every bare row (bare head = bare chest + offset)
// and every drawn row (drawn head = drawn chest + offset), the rate cap on the
// key angles, and the headhop cap (offset step <= 0.05 m per 60 Hz frame)
let worstN = Infinity, worstAt = 0, badBare = 0, badArm = 0, maxDn = 0, maxDh = 0, maxStep = 0, stepAt = 0;
let worstHand = Infinity, worstHandT = 0, crownMin = Infinity, crownAt = 0;
const softKeys = new Uint8Array(rows.length);
for (let r = 0; r < rows.length; r++) {
  const k = keys[r][1], l = keys[r][2];
  let b = 0, arm = 0;
  for (const g of rows[r].bare) { const res2 = checkOffset(g, k, l, 0, 0.013); if (!res2.ok) { badBare++; b++; if (badBare <= 30) console.log(`w281plan: bare-infeasible t ${g.t.toFixed(3)} bar ${g.bar} ${res2.reason}`); } }
  for (const g of rows[r].drawn) {
    const head = { x: g.chest.x + k, y: g.chest.y + l };
    const dN = Math.min(seg(head, g.shN, g.elN), seg(head, g.elN, g.haN));
    if (dN < worstN) { worstN = dN; worstAt = g.t; }
    if (dN < 0.116) { badArm++; arm++; if (badArm <= 40) console.log(`w281plan: drawn armN t ${g.t.toFixed(3)} bar ${g.bar} chord ${dN.toFixed(3)}`); }
  }
  if (soft[r] || b > 0 || arm > 0) softKeys[r] = 1;
  for (const g of rows[r].drawn) { const hm = Math.max(g.haN.y, g.haF.y) - (g.chest.y + l); if (hm < worstHand) { worstHand = hm; worstHandT = g.t; } }
  if (rows[r].k / 240 >= 0.6286 && rows[r].k / 240 <= 0.8082) for (const g of rows[r].bare) { const c2 = (g.hipN.y + g.hipF.y) / 2 - (g.chest.y + l); if (c2 < crownMin) { crownMin = c2; crownAt = g.t; } }
}
for (let r = 1; r < keys.length; r++) {
  const a = offAng(keys[r - 1][1], keys[r - 1][2]), b = offAng(keys[r][1], keys[r][2]);
  maxDn = Math.max(maxDn, Math.abs(wrap(b.tn - a.tn)));
  maxDh = Math.max(maxDh, Math.abs(wrap(b.th - a.th)));
  const st = Math.hypot(keys[r][1] - keys[r - 1][1], keys[r][2] - keys[r - 1][2]);
  if (st > maxStep) { maxStep = st; stepAt = keys[r][0]; }
}
let maxFrame = 0, frameAt = 0;
for (let r = 4; r < keys.length; r++) {
  const st = Math.hypot(keys[r][1] - keys[r - 4][1], keys[r][2] - keys[r - 4][2]);
  if (st > maxFrame) { maxFrame = st; frameAt = keys[r][0]; }
}
const softRanges: string[] = [];
for (let r = 0; r < rows.length; r++) if (softKeys[r]) {
  let e = r; while (e + 1 < rows.length && softKeys[e + 1]) e++;
  softRanges.push(`${(rows[r].k / 240).toFixed(3)}..${(rows[e].k / 240).toFixed(3)}`);
  r = e;
}
console.log(`w281plan: keys ${keys.length}; max angle step per 240 Hz row: neck ${(maxDn / RAD).toFixed(3)} deg, head ${(maxDh / RAD).toFixed(3)} deg (cap 0.875)`);
console.log(`w281plan: max offset step ${maxStep.toFixed(4)} m/row at ${stepAt.toFixed(3)}; per 60 Hz frame ${maxFrame.toFixed(4)} m at ${frameAt.toFixed(3)} (headhop cap 0.05)`);
console.log(`w281plan: drawn near-arm chord min ${worstN.toFixed(3)} m at t ${worstAt.toFixed(3)}; armN rows ${badArm}; bare infeasible (row,bar) ${badBare}`);
console.log(`w281plan: top hand above head: min ${worstHand.toFixed(3)} m at t ${worstHandT.toFixed(3)}; bare invert crown min ${crownMin.toFixed(3)} m at t ${crownAt.toFixed(3)}`);
console.log(`w281plan: soft rows: ${softRanges.join(', ')}`);
void handSoft;
const keyStr = keys.map((k) => `  [${k[0].toFixed(6)}, ${k[1].toFixed(6)}, ${k[2].toFixed(6)}],`).join('\n');
writeFileSync(
  'src/headkeys.ts',
  `// W.317: the AUTHORED head plan: the head's OFFSET from the chest (world axes), dense over
// ${keys[0][0].toFixed(6)}..${keys[keys.length - 1][0].toFixed(6)}, one key per 240 Hz pole row. Generated by
// tools/w281plan.ts on the DRAWN chain (renderer prevJoints: drawn pole chest = the hang
// target, drawn arms): the drawn head is the drawn chest + this offset, applied directly
// (src/rig.ts headKeyPose; the bare chain uses the same offset from its own chest).
// Hard: the bare headcheck/bodycheck/invert floors, the rate cap 0.875 deg per 240 Hz row
// (3.5 deg per 60 Hz frame) and the drawn near-arm chord 0.116 m where the DP can reach it;
// soft rows (arm chord a heavy penalty) are the plant window: ${softRanges.join(', ')}.
// Do not hand-edit: regenerate.
export const HEAD_KEYS_AUTHORED: [number, number, number][] = [
${keyStr}
];
`,
);
console.log(`w281plan: wrote src/headkeys.ts with ${keys.length} keys`);
void CAP;
