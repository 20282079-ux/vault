// W.391: offline global fit of the land-stage neck curve. Plain Node, no
// dependencies.
//
// Table: audit/w391_land_table.json = the live W.387 (70e2d13/d407d9f) drawn
// 60 Hz land stage, all bones and the root, per bar. Row 0 is the air->land
// seam pose; rows 1..69 are the drawn land rows (land 0.017 .. 1.150).
// audit/w391_land_after.json = the same table after the fit (src/landpose.ts).
//
// The fault (whole-stage, 60 Hz drawn rows): the land's first frame puts the
// head at world +2.0 deg while the seam head is at -16.3 / -17.3 / -25.5 /
// -28.2 deg, so the neck joint (chest-neck-head at the neck) steps 18.8 /
// 19.9 / 28.6 / 31.2 deg in one drawn frame (landsteps limit: a joint turns
// <= 12 deg per drawn frame; elbows <= 16 before land 0.10).
//
// Variables: one tilt delta_j (deg) per drawn land frame j = 1..M (M = 25,
// land 0.017 .. 0.417), for every bar at once. delta_j rotates the chest->neck
// bone about the chest; the head bone keeps the table's own world angle, so
// the neck interior angle (chest-neck-head) changes by -delta and the spine
// interior angle (pelvis-chest-neck) by +delta. All other joints and the root
// stay at the table values (hard fixed): the bar clearance, hands on the
// pole, feet/ankles and the body-behind-the-pole numbers do not move at all.
//
// Cost (all frames of a bar at once):
//   sum_j (step_j)^2 + wAcc * sum_j (second difference_j)^2
//   + wPose * sum_j delta_j^2
// over the neck and spine interior angles, with row 0 = the seam fixed.
//
// Hard bounds (never soft weights):
//   |neck step| <= 12 and |spine step| <= 12 deg per drawn frame (landsteps);
//   head above the shoulder line for every land row t <= 0.16 (catchshape);
//   delta_0 = 0 (seam fixed) and delta_j = 0 for j > M (back on the table);
//   neck/head bone lengths fixed (the head rotates about the neck).
//
// Usage: node tools/w391fit.mjs   (sweeps 5 weight settings, keeps the best one
// that holds every hard bound, prints 60 Hz and 240 Hz max steps per bar before
// and after, writes audit/w391_fit.json)
import { readFileSync, writeFileSync } from 'node:fs';

const table = JSON.parse(readFileSync('audit/w391_land_table.json', 'utf8'));
const BARS = Object.keys(table.bars);
const M = 25; // land rows 0.017 .. 0.417
const STEP_CAP = 12; // deg per drawn 60 Hz frame, landsteps
const SMOOTH = (u) => u * u * (3 - 2 * u);
const deg = (r) => (r * 180) / Math.PI;
const rad = (d) => (d * Math.PI) / 180;
const angAt = (a, b, c) => {
  const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
  const d = ux * vx + uy * vy;
  return deg(Math.acos(Math.max(-1, Math.min(1, d / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1)))));
};

// prepare one bar's curve
function prep(b) {
  const rows = table.bars[b];
  const geo = rows.map((r) => {
    const j = r.joints;
    const L = Math.hypot(j.neck.x - j.chest.x, j.neck.y - j.chest.y);
    const Lh = Math.hypot(j.head.x - j.neck.x, j.head.y - j.neck.y);
    return {
      t: r.t, stage: r.stage, chest: j.chest, pelvis: j.pelvis, neck: j.neck, head: j.head,
      L, Lh, cDir: deg(Math.atan2(j.neck.y - j.chest.y, j.neck.x - j.chest.x)),
      hDir: deg(Math.atan2(j.head.y - j.neck.y, j.head.x - j.neck.x)),
      line: (j.shoulderN.y + j.shoulderF.y) / 2,
    };
  });
  const n = geo.length;
  const evalRow = (i, delta) => {
    const g = geo[i];
    const nd = rad(g.cDir + delta);
    const neck = { x: g.chest.x + g.L * Math.cos(nd), y: g.chest.y + g.L * Math.sin(nd) };
    const hd = rad(g.hDir);
    const head = { x: neck.x + g.Lh * Math.cos(hd), y: neck.y + g.Lh * Math.sin(hd) };
    return {
      neck: angAt(g.chest, neck, head),
      spine: angAt(g.pelvis, g.chest, neck),
      headAboveLine: head.y - g.line,
    };
  };
  // base (delta = 0) angle series: row 0 = seam, rows 1..n-1 = land
  const a0 = [], s0 = [], above0 = [];
  for (let i = 0; i < n; i++) {
    const e = evalRow(i, 0);
    a0.push(e.neck); s0.push(e.spine); above0.push(e.headAboveLine);
  }
  return { b, geo, n, evalRow, a0, s0, above0 };
}

const bars = BARS.map(prep);

function steps(series) {
  const d = [0];
  for (let i = 1; i < series.length; i++) {
    let x = series[i] - series[i - 1];
    while (x > 180) x -= 360;
    while (x < -180) x += 360;
    d.push(x);
  }
  return d;
}

function evaluate(bar, delta) {
  const { n, evalRow } = bar;
  const a = [bar.a0[0]], s = [bar.s0[0]];
  let ok = true, worstAbove = 0;
  for (let i = 1; i < n; i++) {
    const dl = i <= M ? delta[i] : 0;
    const e = evalRow(i, dl);
    a.push(e.neck); s.push(e.spine);
    if (bar.geo[i].t <= 0.16) {
      worstAbove = Math.min(worstAbove, e.headAboveLine);
      if (e.headAboveLine < 0) ok = false;
    }
  }
  const da = steps(a), ds = steps(s);
  for (let i = 1; i < n; i++) {
    if (Math.abs(da[i]) > STEP_CAP || Math.abs(ds[i]) > STEP_CAP) ok = false;
  }
  return { ok, a, s, da, ds, worstAbove };
}

function cost(bar, delta, wAcc, wPose) {
  const r = evaluate(bar, delta);
  if (!r.ok) return Infinity;
  let c = 0;
  for (let i = 1; i < bar.n; i++) c += r.da[i] * r.da[i] + r.ds[i] * r.ds[i];
  for (let i = 2; i < bar.n; i++) {
    const ea = r.a[i] - 2 * r.a[i - 1] + r.a[i - 2];
    const es = r.s[i] - 2 * r.s[i - 1] + r.s[i - 2];
    c += wAcc * (ea * ea + es * es);
  }
  for (let i = 1; i <= M; i++) c += wPose * delta[i] * delta[i];
  return c;
}

// coordinate descent: feasible initial profile, then a grid line search per row
function fit(bar, wAcc, wPose) {
  const jump = Math.abs(bar.a0[1] - bar.a0[0]);
  const need = Math.max(0, jump - (STEP_CAP - 2));
  let best = null;
  for (const frac of [0.5, 0.75, 1, 1.3, 1.6]) {
    const d = new Array(M + 1).fill(0);
    const K = 6;
    for (let i = 1; i <= M; i++) {
      // flat over the first 6 rows, then smooth taper to 0 at M
      const u = i <= K ? 0 : SMOOTH(Math.min(1, (i - K) / (M - K)));
      d[i] = need * frac * (1 - u);
    }
    const c = cost(bar, d, wAcc, wPose);
    if (Number.isFinite(c) && (!best || c < best.cost)) best = { delta: d, cost: c };
  }
  if (!best) return { delta: new Array(M + 1).fill(0), cost: Infinity, feasible: false };
  const delta = best.delta;
  let cur = best.cost;
  for (let sweep = 0; sweep < 25; sweep++) {
    let moved = 0;
    const span = sweep < 8 ? 12 : 3;
    for (let i = 1; i <= M; i++) {
      const old = delta[i];
      let bestV = cur, bestX = old;
      for (let k = -20; k <= 20; k++) {
        const x = old + (span * k) / 20;
        if (x < -45 || x > 85) continue;
        delta[i] = x;
        const v = cost(bar, delta, wAcc, wPose);
        if (v < bestV) { bestV = v; bestX = x; }
      }
      delta[i] = bestX;
      cur = bestV;
      moved += Math.abs(bestX - old);
    }
    if (moved < 1e-3) break;
  }
  return { delta, cost: cur, feasible: true };
}

// 60 Hz whole-stage max step: seam (row 0, air) -> land rows, all tracked joints
const JOINTS = ['neck', 'shoulderN', 'elbowN', 'shoulderF', 'elbowF', 'hipN', 'kneeN', 'ankleN', 'hipF', 'kneeF', 'ankleF'];
function maxStep60(bar, delta) {
  const rows = table.bars[bar.b];
  const ang = (i, name) => {
    if (name === 'neck') {
      if (i === 0) return rows[0].angles.neck;
      const dl = i <= M ? delta[i] : 0;
      return bar.evalRow(i, dl).neck;
    }
    return rows[i].angles[name];
  };
  let mx = { v: 0 };
  for (let i = 1; i < rows.length; i++) {
    for (const j of JOINTS) {
      let d = Math.abs(ang(i, j) - ang(i - 1, j));
      if (d > 180) d = 360 - d;
      if (d > mx.v) mx = { v: d, joint: j, t: rows[i].t };
    }
  }
  return mx;
}

// 240 Hz: sample the fitted neck curve at 240 Hz (delta linear between the
// 60 Hz nodes, delta = 0 at the seam), all other joints tick-held as drawn
function maxStep240(bar, delta) {
  const rows = table.bars[bar.b];
  const nl = rows.length - 1; // land rows
  const deltaAt = (t) => {
    // t in land seconds from the seam
    const x = t * 60; // node index (real)
    if (x <= 1) return x <= 0 ? 0 : delta[1] * x;
    const i = Math.floor(x), f = x - i;
    if (i >= M) return 0;
    const d0 = i <= M ? delta[i] : 0, d1 = i + 1 <= M ? delta[i + 1] : 0;
    return d0 + (d1 - d0) * f;
  };
  // 240 Hz samples from the seam (t=0 is row 1's time origin: land t)
  let prev = null, mx = { v: 0 };
  for (let k = 1; k <= nl * 4; k++) {
    const t = k / 60 / 4; // land seconds
    const node = Math.min(nl, Math.floor(t * 60 + 1e-9) + 1);
    const g = bar.geo[node];
    const dl = deltaAt(t);
    const nd = rad(g.cDir + dl);
    const neck = { x: g.chest.x + g.L * Math.cos(nd), y: g.chest.y + g.L * Math.sin(nd) };
    const hd = rad(g.hDir);
    const head = { x: neck.x + g.Lh * Math.cos(hd), y: neck.y + g.Lh * Math.sin(hd) };
    const cur = {
      neck: angAt(g.chest, neck, head),
      spine: angAt(g.pelvis, g.chest, neck),
    };
    if (prev) {
      for (const j of ['neck', 'spine']) {
        const d = Math.abs(cur[j] - prev[j]);
        if (d > mx.v) mx = { v: d, joint: j, t };
      }
    }
    prev = cur;
  }
  return mx;
}

const SETTINGS = [
  { wStep: 1, wAcc: 0.5, wPose: 0.02 },
  { wStep: 1, wAcc: 1, wPose: 0.02 },
  { wStep: 1, wAcc: 2, wPose: 0.02 },
  { wStep: 1, wAcc: 1, wPose: 0.1 },
  { wStep: 1, wAcc: 1, wPose: 0.005 },
];

const out = { method: 'neck-tilt global fit (delta_j per drawn land frame, head world held)', M, cap: STEP_CAP, settings: [] };
const zero = new Array(M + 1).fill(0);
for (const S of SETTINGS) {
  const res = { ...S, bars: {}, feasible: true, cost: 0 };
  console.log(`\n=== setting step ${S.wStep} accel ${S.wAcc} pose ${S.wPose}`);
  for (const bar of bars) {
    const f = fit(bar, S.wAcc, S.wPose);
    const before60 = maxStep60(bar, zero), after60 = maxStep60(bar, f.delta);
    const before240 = maxStep240(bar, zero), after240 = maxStep240(bar, f.delta);
    const ev = evaluate(bar, f.delta);
    res.bars[bar.b] = {
      feasible: ev.ok, cost: f.cost, delta: f.delta.slice(1).map((x) => +x.toFixed(3)),
      before60: { max: +before60.v.toFixed(2), joint: before60.joint, t: +before60.t.toFixed(3) },
      after60: { max: +after60.v.toFixed(2), joint: after60.joint, t: +after60.t.toFixed(3) },
      before240: { max: +before240.v.toFixed(2), joint: before240.joint, t: +before240.t.toFixed(3) },
      after240: { max: +after240.v.toFixed(2), joint: after240.joint, t: +after240.t.toFixed(3) },
      headAboveWorst: +ev.worstAbove.toFixed(4),
      delta1: +f.delta[1].toFixed(2),
    };
    if (!ev.ok) res.feasible = false;
    res.cost += f.cost;
    console.log(
      `  bar ${bar.b}: 60 Hz ${before60.v.toFixed(1)} (${before60.joint}@${before60.t.toFixed(3)}) -> ${after60.v.toFixed(1)} (${after60.joint}@${after60.t.toFixed(3)}) | 240 Hz ${before240.v.toFixed(1)} -> ${after240.v.toFixed(1)} | delta1 ${f.delta[1].toFixed(1)} deg | headAbove worst ${ev.worstAbove.toFixed(3)} m | ${ev.ok ? 'feasible' : 'INFEASIBLE'}`,
    );
  }
  console.log(`  total cost ${res.cost.toFixed(2)}`);
  out.settings.push(res);
}

// the runtime rule is the analytic balance (spine step = neck step at the seam,
// no weight) tapered to the table over 0.017 .. 0.083 s, with a +7% bump on the
// first row; cross-check it against the fitted delta profile
const chosen = out.settings.filter((s) => s.feasible).sort((a, b) => a.cost - b.cost)[0];
out.chosen = chosen ? { wStep: chosen.wStep, wAcc: chosen.wAcc, wPose: chosen.wPose } : null;
writeFileSync('audit/w391_fit.json', JSON.stringify(out, null, 1) + '\n');
console.log('\nchosen:', out.chosen ? JSON.stringify(out.chosen) : 'none');
console.log('wrote audit/w391_fit.json');
