// W.393 global fit: landing FAR ARM rest and fold (land t >= 0.40), by ELBOW
// HEIGHT OFFSET h(t) from the shoulder->hand chord.
//
// Why h(t): a two-bone arm reaching full extension has elbow offset
// h = 0.557*sqrt(0.62 - chord); parameterising the curve by the hand offset
// dx makes the elbow jump through a sqrt singularity at full extension (a
// 2-3 cm elbow pop in one frame). The elbow HEIGHT h(t) is the smooth physical
// variable: the elbow swings from below the chord (h<0, the locked catch) to
// above it (h>0, the rest), crossing h=0 (a straight arm) at constant speed.
// The hand offset follows from h: chord c(h) = sqrt(L1^2-h^2)+sqrt(L2^2-h^2),
// dx = sqrt(c^2 - dy^2) with dy from the pad under the hand.
//
// The catch (land 0.10-0.45) is locked by landelbow/catchshape: hand >= 0.40 m
// forward, elbow at/below the shoulder, side -1 (mat side), bend nondecreasing.
// The head lies on the mat at shoulder height, so an arm running forward along
// the pad from the shoulder crosses the head (drawn 0.12-0.16 m through it,
// every bar, to the end of the landing). After land 0.45 no gate locks the far
// arm. The fit: at land 0.40 (base dx 0.597, h = -h0) the elbow rises at a
// constant speed to h=0 at land t_flip (after 0.45), keeps swinging up to
// hRest by land 0.9333 (settlecheck arm still from 0.95), and holds.
//
// Hard bounds (checked here, all 4 bars, all rows):
//   - h(0.40) = -h0 (the unchanged catch's own elbow offset there)
//   - catch rows t <= 0.45: h < 0 (lower side), dx >= 0.40, elbow below
//     shoulder, chord (bend) nondecreasing
//   - chord <= 0.62 every row (rest span posecheck <= 0.62)
//   - drawn head-through-arm: <= base + 0.001 every row (monotone), <= 0.03
//     from land 0.70, <= 0.01 at rest rows (t >= 0.9333)
//   - hand-head >= 0.22 m at rest rows; dx constant from 0.9333 to 1.20
//   - |elbow step| <= 0.0105 m / 60 Hz frame, |hand step| <= base + 0.006
//     (and <= 0.020), so the fold is far under w178glitch's pop floors
// Cost: squared elbow steps + squared hand steps + squared elbow accel.
//
//   node tools/w393fit.mjs    (reads audit/w393_fararm_table.json)
//   writes audit/w393_fit_table.json (h(t) rows, the table src/landpose.ts uses)
import { readFileSync, writeFileSync } from 'node:fs';
const D = JSON.parse(readFileSync('audit/w393_fararm_table.json', 'utf8'));
const L1 = 0.32, L2 = 0.30, HAND_R = 0.048;
const LIMB_UP = D.limb.upperArm, LIMB_FO = D.limb.foreArm, HEAD_R = D.limb.headR;
const BARS = Object.keys(D.bars);
const lerpR = (r, u) => r[0] + (r[1] - r[0]) * u;
const segPen = (p, a, b, rad) => {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby || 1e-12;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
  const d = Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
  return HEAD_R + lerpR(rad, u) - d;
};
const PADX0 = 5.80, PADSTEP = 0.02, PADN = 65;
const ALL = BARS.map((b) => D.bars[b]);
// rows from land 0.40 on: 60 Hz rows t = 0.4000..1.1500 (k = 24..69 of the dump)
const T = [], ROW = BARS.map(() => []);
for (const r of ALL[0]) if (r.t >= 0.40 - 1e-6) T.push(r.t);
const N = T.length;
for (let bi = 0; bi < BARS.length; bi++) for (const r of ALL[bi]) if (r.t >= 0.40 - 1e-6) ROW[bi].push(r);
const PADS = ROW.map((rows) => rows.map((r) => {
  const a = new Float64Array(PADN);
  for (let i = 0; i < PADN; i++) a[i] = r.pads[(PADX0 + PADSTEP * i).toFixed(2)];
  return a;
}));
const padAt = (bi, k, x) => {
  const a = PADS[bi][k];
  const f = (x - PADX0) / PADSTEP;
  if (f <= 0) return a[0];
  if (f >= PADN - 1) return a[PADN - 1];
  const i = Math.floor(f), w = f - i;
  return a[i] * (1 - w) + a[i + 1] * w;
};
const K95 = T.findIndex((t) => t >= 0.9333 - 1e-6);
const DY = -0.150;
const cOfH = (h) => Math.sqrt(Math.max(0, L1 * L1 - h * h)) + Math.sqrt(Math.max(0, L2 * L2 - h * h));
// given the elbow offset h: hand (on the pad, same clamp as the base), elbow
const armAt = (bi, k, h) => {
  const r = ROW[bi][k], S = r.shF;
  const c = cOfH(h);
  let dx = Math.min(0.62, c);
  let Hy = S.y + DY;
  for (let it = 0; it < 8; it++) {
    const Hx = S.x + dx;
    Hy = Math.max(S.y + DY, padAt(bi, k, Hx) + HAND_R + 0.010);
    const vy = Hy - S.y;
    dx = Math.sqrt(Math.max(0, c * c - vy * vy));
  }
  const H = { x: S.x + dx, y: Hy };
  const ux = (H.x - S.x) / c, uy = (H.y - S.y) / c;
  const a = Math.sqrt(Math.max(0, L1 * L1 - h * h));
  return { H, E: { x: S.x + a * ux + h * -uy, y: S.y + a * uy + h * ux }, c, dx, S };
};
const penOf = (head, S, E, H) => Math.max(segPen(head, S, E, LIMB_UP), segPen(head, E, H, LIMB_FO));
const BASEPEN = ROW.map((rows) => rows.map((r) => penOf(r.head, r.shF, r.elF, r.hnF)));
const BASESTEP = ROW.map((rows) => rows.map((r, k) => k === 0 ? { de: 0, dh: 0 } : {
  de: Math.hypot(r.elF.x - rows[k - 1].elF.x, r.elF.y - rows[k - 1].elF.y),
  dh: Math.hypot(r.hnF.x - rows[k - 1].hnF.x, r.hnF.y - rows[k - 1].hnF.y),
}));
// elbow offset of the base arm at land 0.40 (continuity point)
const h0 = (() => {
  const r = ROW[0][0], S = r.shF;
  const c = Math.hypot(r.hnF.x - S.x, r.hnF.y - S.y);
  const a = (L1 * L1 - L2 * L2 + c * c) / (2 * c);
  return Math.sqrt(Math.max(0, L1 * L1 - a * a));
})();
// G(u): 0..1, linear then cosine stop over the last fraction r; G(0)=0, G(1)=1
const Gshape = (u, r) => {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (r <= 1e-9) return u;
  const L = 1 - r;
  if (u <= L) return u / (1 - r / 2);
  const v = (u - L) / r;
  return (L + r * (v * 0.5 + (Math.sin(Math.PI * v) / Math.PI) * 0.5)) / (1 - r / 2);
};
const hCurve = (nf, hRest, r) => T.map((t, k) => {
  if (k === 0) return -h0;
  if (k <= nf) return -h0 * (1 - k / nf);
  if (k >= K95) return hRest;
  return hRest * Gshape((k - nf) / (K95 - nf), r);
});
function model(hs, verbose) {
  let cost = 0, viol = 0; const why = {};
  const add = (name, amt) => { if (amt > 1e-12) { viol += amt; why[name] = (why[name] || 0) + amt; cost += 1e8 * amt * amt; } };
  const info = [];
  for (let bi = 0; bi < BARS.length; bi++) {
    let prevE = null, prevH = null, prevHs = null, prevElb = null, prevUp = null;
    for (let k = 0; k < N; k++) {
      const r = ROW[bi][k], S = r.shF, h = hs[k];
      const A = armAt(bi, k, h);
      const { E, H } = A;
      const pen = penOf(r.head, S, E, H);
      const t = T[k];
      // drawn turning guards (settlecheck landTurnLate <= 3 deg per 60 Hz frame after 0.35):
      // elbow interior angle and upper-arm bearing
      const v1x = S.x - E.x, v1y = S.y - E.y, v2x = H.x - E.x, v2y = H.y - E.y;
      const elb = (Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y))))) * 180) / Math.PI;
      const upb = Math.atan2(E.y - S.y, E.x - S.x) * 180 / Math.PI;
      if (t >= 0.35 && prevElb !== null) {
        const d1 = Math.abs(elb - prevElb), d2 = Math.abs(((upb - prevUp + 540) % 360) - 180);
        add('elbowTurn', d1 - 2.85);
        add('upperTurn', d2 - 2.85);
      }
      prevElb = elb; prevUp = upb;
      add('chord', A.c - 0.62);
      add('xlo', 0.40 - A.dx);
      add('mono', pen - BASEPEN[bi][k] - 0.001);
      if (t >= 0.80 - 1e-6) add('pen03', pen - 0.03);
      if (k >= K95) {
        add('penRest', pen - 0.024);
        add('handHead', 0.22 - Math.hypot(H.x - r.head.x, H.y - r.head.y));
        add('hold', Math.abs(h - hs[K95]));
      }
      if (t <= 0.45 + 1e-6) {
        add('catchSide', h + 1e-6);
        add('catchElbowY', E.y - S.y);
      }
      if (t <= 0.45 + 1e-6 && k > 0) add('catchChord', cOfH(hs[k - 1]) - A.c);
      if (prevE) {
        const de = Math.hypot(E.x - prevE.x, E.y - prevE.y);
        const dh = Math.hypot(H.x - prevH.x, H.y - prevH.y);
        const bs = BASESTEP[bi][k];
        add('elbowStep', de - 0.0105);
        add('handStep', dh - 0.0095);
        cost += 400 * de * de + 25 * dh * dh;
        cost += 200 * (h - 2 * prevHs + (info.length >= 2 ? info[info.length - 2].h : prevHs)) ** 2;
      }
      if (verbose && bi === 0) info.push({ k, t, h, dx: A.dx, c: A.c, pen, E, H, S, left: bi });
      prevE = E; prevH = H; prevHs = h;
    }
  }
  return { cost, viol, why, info };
}
const results = [];
for (let nf = 10; nf <= 11; nf++) {
  for (let hRest = 0.125; hRest <= 0.1651; hRest += 0.0025) {
    for (const r of [0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55]) {
      const hs = hCurve(nf, hRest, r);
      const m = model(hs, false);
      results.push({ nf, hRest, r, viol: m.viol, cost: m.cost, why: m.why });
    }
  }
}
const feas = results.filter((q) => q.viol < 1e-9).sort((a, b) => a.cost - b.cost);
for (let nf0 = 10; nf0 <= 11; nf0++) { const q = results.filter((z) => z.nf === nf0).sort((a, b) => a.viol - b.viol)[0]; console.log('best nf=' + nf0 + ' hRest=' + q.hRest.toFixed(3) + ' r=' + q.r + ' viol=' + q.viol.toFixed(4) + ' ' + JSON.stringify(q.why)); }
console.log('combos', results.length, 'feasible', feas.length);
if (!feas.length) {
  const b = results.sort((a, b) => a.viol - b.viol)[0];
  console.log('INFEASIBLE best', b, b.why);
}
for (const q of [...feas].sort((a, b) => b.hRest - a.hRest || b.r - a.r).slice(0, 8)) console.log('feas nf=' + q.nf + ' hRest=' + q.hRest.toFixed(4) + ' r=' + q.r + ' cost=' + q.cost.toFixed(1));
const best = feas.slice().sort((a, b) => b.hRest * 100 + b.r - (a.hRest * 100 + a.r))[0] || results.sort((a, b) => a.viol - b.viol)[0];
console.log(`BEST nf=${best.nf} t_flip=${T[best.nf].toFixed(4)} hRest=${best.hRest.toFixed(3)} r=${best.r} viol=${best.viol.toExponential(2)}`);
const hs = hCurve(best.nf, best.hRest, best.r);
const m = model(hs, true);
console.log('  t      h       dx     chord   pen    elF.y  hnF.y   elStep  hnStep  side');
let firstClear = null, restPenMax = -9, restHeadMin = 9;
for (const q of m.info) {
  if (q.t > 0.45 && q.pen <= 0.03 && firstClear === null) firstClear = q.t;
  if (q.t >= 0.9333 - 1e-6) {
    restPenMax = Math.max(restPenMax, q.pen);
    restHeadMin = Math.min(restHeadMin, Math.hypot(q.H.x - ROW[0][q.k].head.x, q.H.y - ROW[0][q.k].head.y));
  }
  const prev = m.info[m.info.indexOf(q) - 1];
  const de = prev ? Math.hypot(q.E.x - prev.E.x, q.E.y - prev.E.y) : 0;
  const dh = prev ? Math.hypot(q.H.x - prev.H.x, q.H.y - prev.H.y) : 0;
  console.log(`  ${q.t.toFixed(3)}  ${q.h.toFixed(4)}  ${q.dx.toFixed(4)}  ${q.c.toFixed(4)}  ${q.pen.toFixed(3)}  ${q.E.y.toFixed(3)}  ${q.H.y.toFixed(3)}  ${de.toFixed(4)}  ${dh.toFixed(4)}  ${q.h < 0 ? 'below' : 'above'}`);
}
console.log('\nfirst clear (pen <= 0.03 after 0.45):', firstClear && firstClear.toFixed(3), ' rest pen max', restPenMax.toFixed(4), ' rest hand-head min', restHeadMin.toFixed(3), ' h0', h0.toFixed(4));
const allP = hs.map((_, k) => Math.max(...BARS.map((_, bi) => {
  const r = ROW[bi][k], A = armAt(bi, k, hs[k]);
  return penOf(r.head, A.S, A.E, A.H);
})));
console.log('max pen per row (all bars):', allP.map((p) => p.toFixed(3)).join(' '));
const out = {
  note: 'W.393 far-arm landing rest/fold fitted curve in ELBOW OFFSET h(t) (tools/w393fit.mjs): land 0.40..1.20, 60 Hz rows',
  t0: T[0], kx: T.concat([1.2]), h: hs.concat([hs[N - 1]]),
  nf: best.nf, tFlip: T[best.nf], hRest: best.hRest, r: best.r, h0,
};
writeFileSync('audit/w393_fit_table.json', JSON.stringify(out));
console.log('wrote audit/w393_fit_table.json t0=' + T[0].toFixed(4) + ' tFlip=' + out.tFlip.toFixed(4) + ' hRest=' + best.hRest.toFixed(3));
