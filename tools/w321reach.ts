// W.321: forward reachability over the cached state classification (bare floors,
// drawn arm chord) with the planner's own angle rate cap. Prints where the
// reachable set pinches, with and without the arm constraint.
import { readFileSync } from 'node:fs';
const RN = 0.169, RH = 0.232, RAD = Math.PI / 180;
const G = 0.25, GB = 0.5, BMAX = 110, BETA0 = 0.5;
const NP = Math.round(360 / G), NB = Math.round((BMAX - BETA0) / GB) + 1, NN = NP * NB;
const TND = new Float64Array(NN), THD = new Float64Array(NN), OX = new Float64Array(NN), OY = new Float64Array(NN);
for (let bi = 0; bi < NB; bi++) {
  const beta = (BETA0 + bi * GB) * RAD;
  const dd = Math.sqrt(RN * RN + RH * RH + 2 * RN * RH * Math.cos(beta));
  const al = Math.asin(Math.max(-1, Math.min(1, (RH * Math.sin(beta)) / dd)));
  for (let pi = 0; pi < NP; pi++) {
    const psi = pi * G * RAD, tn = psi + al, th = tn - beta, idx = bi * NP + pi;
    TND[idx] = tn; THD[idx] = th; OX[idx] = RN * Math.cos(tn) + RH * Math.cos(th); OY[idx] = RN * Math.sin(tn) + RH * Math.sin(th);
  }
}
const wrap = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const RATE = Number(process.env.W322_RATE || 0.875);
const L0 = RATE * RAD;
const buf = readFileSync('tmp/w321_states.bin');
const nRows = buf.readInt32LE(4), nBits = Math.ceil(NN / 8), rowBytes = NN + nBits;
const geo = JSON.parse(readFileSync('tmp/w316_geo2.json', 'utf8')) as { bare: any[] };
const bareByK = new Map<number, any[]>();
for (const g of geo.bare) { if (!bareByK.has(g.t240)) bareByK.set(g.t240, []); bareByK.get(g.t240)!.push(g); }
const mode = process.argv[2] || 'bare';
const cap = Number(process.argv[3] || 0.401);
const D = new Float64Array(NN); for (let i = 0; i < NN; i++) D[i] = Math.hypot(OX[i], OY[i]);
const okRow = (r: number) => {
  const o = 8 + r * rowBytes; const ok = new Uint8Array(NN);
  for (let i = 0; i < NN; i++) {
    if (D[i] > cap + 1e-9) continue;
    const bare = (buf[o + NN + (i >> 3)] >> (i & 7)) & 1;
    if (bare) continue;
    if (mode !== 'bare' && buf[o + i] > 0) continue;
    ok[i] = 1;
  }
  return ok;
};
// seed: the drawn plant pose
const st = JSON.parse(readFileSync('tmp/w316_geo2.json', 'utf8')).start as { ox: number; oy: number }[];
let sx = 0, sy = 0; for (const s of st) { sx += s.ox; sy += s.oy; } sx /= st.length; sy /= st.length;
const dArg = Number(process.argv[4] || 0), psiArg = Number(process.argv[5] || 0);
const psi0 = psiArg ? (psiArg * Math.PI) / 180 : Math.atan2(sy, sx);
const dseed = dArg || Math.hypot(sx, sy);
if (dArg) { sx = dseed * Math.cos(psi0); sy = dseed * Math.sin(psi0); }
const beta = Math.acos(Math.max(-1, Math.min(1, (dseed * dseed - RN * RN - RH * RH) / (2 * RN * RH))));
const al = Math.asin(Math.max(-1, Math.min(1, (RH * Math.sin(beta)) / dseed)));
const tn0 = Math.atan2(sy, sx) + al, th0 = tn0 - beta;
let cur = new Uint8Array(NN);
for (let i = 0; i < NN; i++) if (Math.abs(wrap(TND[i] - tn0)) <= L0 * 1.01 && Math.abs(wrap(THD[i] - th0)) <= L0 * 1.01) cur[i] = 1;
const t0 = 1 / 240;
const kStart = 1;
for (let r = 0; r < nRows; r++) {
  const k = kStart + r, tp = k / 240;
  if (r > 0) {
    const ok = okRow(r);
    const nxt = new Uint8Array(NN);
    // dilate: for each reachable state, mark the neighbors that pass the exact cap
    for (let i = 0; i < NN; i++) {
      if (!cur[i]) continue;
      const bi = Math.floor(i / NP), pi = i % NP;
      for (let db = -4; db <= 4; db++) {
        const bj = bi + db; if (bj < 0 || bj >= NB) continue;
        for (let dp = -4; dp <= 4; dp++) {
          const pj = ((pi + dp) % NP + NP) % NP, q = bj * NP + pj;
          if (!ok[q] || nxt[q]) continue;
          if (Math.abs(wrap(TND[q] - TND[i])) > L0 + 1e-9 || Math.abs(wrap(THD[q] - THD[i])) > L0 + 1e-9) continue;
          nxt[q] = 1;
        }
      }
    }
    cur = nxt;
  }
  if (mode === 'both' && r > 0) {
    // nothing: seed is fixed for both modes; 'both' is handled by okRow
  }
  const inCrown = tp >= 0.6286 - 1e-9 && tp <= 0.8082 + 1e-9;
  let crownOK = 0, maxCrownReach = -9;
  if (inCrown) { const ok = okRow(r); const br = bareByK.get(k) || [];
    for (let i = 0; i < NN; i++) { if (!ok[i]) continue; let cm = 9; for (const g of br) cm = Math.min(cm, (g.hipN.y + g.hipF.y) / 2 - (g.chest.y + OY[i])); if (cm >= 0.62 + 0.004) crownOK++; }
    for (let i = 0; i < NN; i++) if (cur[i]) { let cm = 9; for (const g of br) cm = Math.min(cm, (g.hipN.y + g.hipF.y) / 2 - (g.chest.y + OY[i])); if (cm > maxCrownReach) maxCrownReach = cm; } }
  if (r % 6 === 0 || (r >= 140 && r <= 156)) {
    let n = 0, lo = 1e9, hi = -1, oylo = 1e9, oyhi = -1e9;
    for (let i = 0; i < NN; i++) if (cur[i]) { n++; const pi = i % NP; if (pi < lo) lo = pi; if (pi > hi) hi = pi; if (OY[i] < oylo) oylo = OY[i]; if (OY[i] > oyhi) oyhi = OY[i]; }
    console.log(`r ${r} k ${k} t ${tp.toFixed(3)} reach ${n} psi ${n ? (lo / 4).toFixed(1) + '..' + (hi / 4).toFixed(1) : '-'} oy ${n ? oylo.toFixed(2) + '..' + oyhi.toFixed(2) : '-'}${inCrown ? ` crownOK ${crownOK} maxCrownReach ${maxCrownReach.toFixed(3)}` : ''}`);
    if (n === 0) break;
  }
}
void t0;
