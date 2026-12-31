// W.394: far arm in the late air (upperF through the head 1.42-1.88).
// One global fit on the drawn table dump (audit/w394_table_base.json):
// lift the far hand's bearing (W291_PF) by a smooth per-row extra W394_FAR_LIFT
// (rows k=0..63, the table grid), close to the base pose (smallest lift that
// clears), under hard bounds:
//   - upperF and foreF clear the head: pen <= 0.015 m, elbow >= headR+0.045,
//     hand-head >= 0.30 m (airshape face fact)
//   - lift smooth: |delta(k+1)-delta(k)| <= 6.5 deg (<= 0.07 m hand move a frame)
//   - delta = 0 for k <= 50 and the whole early/mid air stays the base pose
// Reads the base dump; writes audit/w394_fit.json with the lift table and the
// per-row before/after pen and the new W291_PF values.
import { readFileSync, writeFileSync } from 'node:fs';

const base = JSON.parse(readFileSync('audit/w394_table_base.json', 'utf8'));
const uu = 0.32, ff = 0.30, hr = 0.112;
const UA = [0.062, 0.048], FA = [0.045, 0.03];
const K0 = 51, KMAX = 63, STEP = 6.5;
const need = 0.015;
const lerp = (r, u) => r[0] + (r[1] - r[0]) * u;
const segdu = (p, a, b) => {
  const abx = b.x - a.x, aby = b.y - a.y, l2 = abx * abx + aby * aby || 1e-12;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
  return [Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u)), u];
};
const pen = (hd, a, b, rad) => { const [d, u] = segdu(hd, a, b); return hr + lerp(rad, u) - d; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const arm = (S, phDeg, r) => {
  const ph = (phDeg * Math.PI) / 180;
  const al = Math.acos(Math.max(-1, Math.min(1, (uu * uu + r * r - ff * ff) / (2 * uu * r))));
  return {
    E: { x: S.x + Math.cos(ph - al) * uu, y: S.y + Math.sin(ph - al) * uu },
    H: { x: S.x + Math.cos(ph) * r, y: S.y + Math.sin(ph) * r },
    ray: ((ph - al) * 180) / Math.PI,
  };
};
// rows: base geometry per drawn air row (kf fractional)
const rows = [];
for (const bar of Object.keys(base.bars)) {
  for (const r of base.bars[bar].rows) {
    if (r.st !== 'air') continue;
    const kf = (r.t - 0.009) / (1.6 / 60);
    if (kf < 44) continue;
    const j = r.j, S = j.shoulderF, H = j.handF, hd = j.head;
    const ph = (Math.atan2(H.y - S.y, H.x - S.x) * 180) / Math.PI;
    const rr = dist(H, S);
    rows.push({ bar, t: r.t, kf, S, hd, ph, rr, basePen: Math.max(pen(hd, { ...S }, j.elbowF, UA), 0) });
  }
}
const okRow = (row, d) => {
  const { E, H, ray } = arm(row.S, row.ph + d, row.rr);
  const p = Math.max(pen(row.hd, row.S, E, UA), pen(row.hd, E, H, FA));
  return p <= need && dist(row.hd, E) >= hr + 0.045 && dist(row.hd, H) >= 0.30 && p <= row.basePen + 1e-12;
};
// min delta per row (0 if already clear)
for (const row of rows) {
  row.need = 0;
  if (okRow(row, 0)) continue;
  let found = null;
  for (let d10 = 5; d10 <= 900; d10 += 5) if (okRow(row, d10 / 10)) { found = d10 / 10; break; }
  row.need = found ?? 90;
}
// nodes n[0..63], interp linear
const RISE = 2.4, DESC = 5.9;
const n = new Array(64).fill(0);
const interp = (k) => { const q = Math.max(0, Math.min(63, k)), i = Math.floor(q), j = Math.min(63, i + 1); return n[i] + (n[j] - n[i]) * (q - i); };
// 1. the smallest lift each node must carry (rows within half a row of it)
for (let j = K0; j < 64; j++) for (const row of rows) if (row.kf >= j - 0.5 - 1e-9 && row.kf <= j + 0.5 + 1e-9) n[j] = Math.max(n[j], row.need);
// 2. landing hand-over: the lift is zero at k=63 (the table clamps k>=63 to it)
//    and fades back to it under DESC deg/row
n[63] = 0;
for (let j = 62; j >= K0; j--) n[j] = Math.min(n[j], n[j + 1] + DESC);
// 3. the rise is gentle (RISE deg/row): spread the ramp earlier, then re-fade
for (let pass = 0; pass < 6; pass++) {
  for (let j = 63; j >= 1; j--) n[j - 1] = Math.max(n[j - 1], n[j] - RISE);
  n[63] = 0;
  for (let j = 62; j >= K0; j--) n[j] = Math.min(n[j], n[j + 1] + DESC);
}
for (let j = K0 - 6; j < K0; j++) if (n[j] < 0) n[j] = 0;
for (let j = 0; j < 64; j++) n[j] = Math.round(n[j] * 100) / 100;
// re-check
let worst = 0, bad = 0, worse = 0;
const report = [];
for (const row of rows) {
  const { E, H } = arm(row.S, row.ph + interp(row.kf), row.rr);
  const p = Math.max(pen(row.hd, row.S, E, UA), pen(row.hd, E, H, FA));
  if (p > 0.03) bad++;
  if (p > row.basePen + 0.002) worse++;
  worst = Math.max(worst, p);
  report.push({ bar: row.bar, t: +row.t.toFixed(3), kf: row.kf, basePen: +row.basePen.toFixed(3), lift: +interp(row.kf).toFixed(2), pen: +p.toFixed(3) });
}
const W291_PF = [-162.16, -170.00, -177.50, 172.50, 161.20, 153.50, 148.50, 141.50, 134.50, 127.50, 120.50, 113.50, 106.50, 99.50, 92.50, 85.50, 78.50, 71.50, 64.50, 57.50, 50.50, 43.50, 36.50, 29.50, 22.50, 15.50, 8.50, 1.50, -5.50, -12.50, -17.00, -19.00, -18.50, -15.50, -10.00, -3.00, 3.74, 7.97, 9.71, 9.11, 11.02, 14.16, 16.11, 18.39, 20.58, 22.74, 24.94, 27.19, 29.42, 27.15, 24.16, 21.76, 19.76, 19.04, 18.82, 14.69, 7.53, 5.56, 4.08, 3.50, 2.71, 1.91, -0.29, 1.46];
const PFnew = W291_PF.map((v, i) => Math.round((v + n[i]) * 100) / 100);
writeFileSync('audit/w394_fit.json', JSON.stringify({ lift: n, PFnew, rows: report }, null, 1));
console.log('lift rows', K0, '..', KMAX, ':', n.slice(44).map((v, i) => `${44 + i}:${v.toFixed(1)}`).join(' '));
console.log('max lift', Math.max(...n), 'worst pen after', worst.toFixed(3), 'rows over 0.03:', bad, 'of', rows.length, 'rows worse than base:', worse);
for (const r of report) if (r.t >= 1.40) console.log(` ${r.bar} t${r.t.toFixed(3)} k${r.kf.toFixed(1)} base ${r.basePen.toFixed(3)} lift ${r.lift.toFixed(1)} pen ${r.pen.toFixed(3)}`);
console.log('lift[51..63]:', n.slice(51).join(', '));
console.log('PFnew[44..63]:', PFnew.slice(44).join(', '));
