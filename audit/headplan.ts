// w277-c pass 12: PLAN the drawn head's path through the pole stage.
//
// The pocket solve chooses the head's placement per row from a global scan, so
// between 60 Hz rows the neck direction and the head angle hop by up to 2.5 and
// 6.3 rad and the drawn head steps up to 0.63 m. Nothing local can hold that:
// smoothing walks through poses the floors forbid (AUDIT-W279-HEAD.md).
//
// This plans the path instead, the way audit/plan.ts plans the far elbow
// azimuth: a DP over the drawn 60 Hz pole rows. The state is the pair the rig
// actually uses: the neck direction and the head angle, with the neck RN = 0.169
// from the chest and the head RH = 0.232 from the neck (so the drawn head, the
// drawn neck and their lengths are exactly the simulated ones). A transition may
// not step the drawn head more than the cap headhop scores (0.05 m before 0.86,
// graded to 0.15 by 0.92, back to 0.05 after 1.00); a node is HARD infeasible if
// it breaks the torso, shoulder, arm-line, crown or trunk floor. The hand-head
// floor and the pole side are penalties, because the solve itself breaks them at
// 0.62..0.64 and past 0.87.
//
// Output: a dense plan in src/headkeys.ts ([pole, neck angle, head angle], one row
// per drawn 60 Hz pole row), which the rig walks where the authored block is.
import { writeFileSync } from 'node:fs';
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig, resetDrawLimit, HEAD_TUNE } from '../src/rig';
import { polePath, poleTop } from '../src/pole';
const DT = 1 / 240;
const RN = 0.169, RH = 0.232;
const segD = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number => {
  const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy || 1;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L));
  return Math.hypot(p.x - (a.x + vx * u), p.y - (a.y + vy * u));
};
type Geo = {
  tp: number;
  chest: { x: number; y: number }; pelvis: { x: number; y: number }; midS: { x: number; y: number };
  shN: { x: number; y: number }; shF: { x: number; y: number };
  haN: { x: number; y: number }; haF: { x: number; y: number };
  elN: { x: number; y: number }; elF: { x: number; y: number };
  knN: { x: number; y: number }; knF: { x: number; y: number };
  pike0: number;
  thN: number; thH: number;
  pole: { x: number; y: number }[] | null;
  trunk: number;
};
const rows: Geo[] = [];
{
  HEAD_TUNE.auth = false;
  HEAD_TUNE.cap = 0;
  HEAD_TUNE.cont = 0;
  resetDrawLimit();
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, lastTick = -1;
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(DT);
    const f: Frame = sim.frame();
    if (sim.stage === 'air' || sim.stage === 'done' || sim.stage === 'land') break;
    if (sim.stage !== 'pole') continue;
    const tk = Math.floor(f.time * 60 + 1e-6);
    if (tk === lastTick) continue;
    lastTick = tk;
    const rig = buildRig(f);
    const j = rig.j as any;
    const pole = (() => {
      if (!f.tip || !f.poleHand) return null;
      const top = poleTop(f.tip, f.poleHand, f.bend, C.POLE_ABOVE, 8).filter((pp: any) => pp.y >= f.poleHand!.y - 1e-9);
      const arc = polePath(f.tip, f.poleHand, f.bend, 48).pts;
      return [...arc, ...(top.length ? top.slice(1) : [])];
    })();
    rows.push({
      tp: f.phaseTime,
      chest: { x: j.chest.x, y: j.chest.y },
      pelvis: { x: j.pelvis.x, y: j.pelvis.y },
      midS: { x: (j.shoulderN.x + j.shoulderF.x) / 2, y: (j.shoulderN.y + j.shoulderF.y) / 2 },
      shN: { x: j.shoulderN.x, y: j.shoulderN.y },
      shF: { x: j.shoulderF.x, y: j.shoulderF.y },
      haN: { x: j.handN.x, y: j.handN.y },
      haF: { x: j.handF.x, y: j.handF.y },
      elN: { x: j.elbowN.x, y: j.elbowN.y },
      elF: { x: j.elbowF.x, y: j.elbowF.y },
      knN: { x: j.kneeN.x, y: j.kneeN.y },
      knF: { x: j.kneeF.x, y: j.kneeF.y },
      pike0: 0,
      thN: Math.atan2(j.neck.y - j.chest.y, j.neck.x - j.chest.x),
      thH: Math.atan2(j.head.y - j.neck.y, j.head.x - j.neck.x),
      pole,
      trunk: Math.atan2(j.chest.y - j.pelvis.y, j.chest.x - j.pelvis.x),
    });
  }
}
const interior = (hip: { x: number; y: number }, crown: { x: number; y: number }, knee: { x: number; y: number }): number => {
  const a = { x: crown.x - hip.x, y: crown.y - hip.y }, b = { x: knee.x - hip.x, y: knee.y - hip.y };
  const la = Math.hypot(a.x, a.y) || 1, lb = Math.hypot(b.x, b.y) || 1;
  return (Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (la * lb)))) * 180) / Math.PI;
};
for (const g of rows) g.pike0 = Math.min(interior(g.pelvis, g.chest, g.knN), interior(g.pelvis, g.chest, g.knF));
const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const poleGap = (g: Geo, px: number, py: number): number => {
  if (!g.pole) return -9;
  let best = NaN;
  for (let i = 1; i < g.pole.length; i++) {
    const a = g.pole[i - 1], b = g.pole[i];
    if ((a.y - py) * (b.y - py) > 0 || Math.abs(b.y - a.y) < 1e-9) continue;
    const x = a.x + ((b.x - a.x) * (py - a.y)) / (b.y - a.y);
    if (isNaN(best)) best = x;
  }
  return isNaN(best) ? -9 : px - best;
};
const CAP = (tp: number): number => {
  const smc = (u: number): number => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };
  return 0.05 + 0.10 * (smc((tp - 0.86) / 0.06) - smc((tp - 0.98) / 0.02));
};
const pos = (g: Geo, tn: number, th: number): { neck: { x: number; y: number }; head: { x: number; y: number } } => {
  const neck = { x: g.chest.x + Math.cos(tn) * RN, y: g.chest.y + Math.sin(tn) * RN };
  const head = { x: neck.x + Math.cos(th) * RH, y: neck.y + Math.sin(th) * RH };
  return { neck, head };
};
const evalNode = (g: Geo, tn: number, th: number): number => {
  const { neck, head } = pos(g, tn, th);
  // floors with margin: the gate samples the drawn pose, and the cubic sags
  // between two rows, so every hard floor is kept 1.5 cm clear of its limit
  const torso = Math.min(segD(head, g.pelvis, g.chest), segD(head, g.chest, g.midS));
  if (torso < 0.170) return Infinity;
  const sho = Math.min(Math.hypot(head.x - g.shN.x, head.y - g.shN.y), Math.hypot(head.x - g.shF.x, head.y - g.shF.y));
  if (sho < 0.075) return Infinity;
  const arm = Math.min(segD(head, g.shN, g.elN), segD(head, g.elN, g.haN), segD(head, g.shF, g.elF), segD(head, g.elF, g.haF));
  if (arm < 0.034) return Infinity;
  if (head.y < 0.625) return Infinity;
  const da = Math.abs(wrap(Math.atan2(head.y - g.pelvis.y, head.x - g.pelvis.x) - g.trunk));
  if (da > (35 * Math.PI) / 180) return Infinity;
  // the hand-head floor is 0.262, and 0.160 (the capsule) inside the invert band
  const hh = Math.min(Math.hypot(head.x - g.haN.x, head.y - g.haN.y), Math.hypot(head.x - g.haF.x, head.y - g.haF.y));
  const hhFloor = g.tp >= 0.62 && g.tp <= 0.90 ? 0.168 : 0.262;
  // very expensive, but never Infinity: some rows of the solve itself sit on the
  // boundary (0.62 reads 0.253), and an empty row would kill the whole DP
  let pen = hh < hhFloor ? (hhFloor - hh) * 20000 : 0;
  // the pike (hip-crown-thigh angle) must stay where the solve puts it: the drawn
  // trunk is drawn to the crown
  const pike = Math.min(interior(g.pelvis, head, g.knN), interior(g.pelvis, head, g.knF));
  if (Math.abs(pike - g.pike0) > 6) pen += (Math.abs(pike - g.pike0) - 6) * 5000;
  // the pole side: strongly preferred (the solve itself breaks it past 0.87, so
  // it cannot be hard)
  if (g.tp <= 0.92) {
    const gn = poleGap(g, neck.x, neck.y), gh = poleGap(g, head.x, head.y);
    if (gn > -0.02) pen += (gn + 0.02) * 3000;
    if (gh > -0.12) pen += (gh + 0.12) * 3000;
  }
  const dn = Math.abs(wrap(tn - g.thN)), dh = Math.abs(wrap(th - g.thH));
  // corridor: stay within 100 deg of the solve's own neck/head direction. A pose
  // further away is not a head placement, it is the head folded behind the chest.
  if (dn > (90 * Math.PI) / 180 || dh > (90 * Math.PI) / 180) return Infinity;
  const ang = dn + dh;
  const pin = g.tp < 0.49 || g.tp > 1.02 ? 60 : 3;
  return ang * pin + ang * ang * 6 + pen + arm * 0.5;
};
const LO = 0.46, HI = 1.05;
const idx = rows.map((r, i) => (r.tp >= LO - 1e-9 && r.tp <= HI + 1e-9 ? i : -1)).filter((i) => i >= 0);
const TNS: number[] = [], THS: number[] = [];
for (let a = -95; a <= 95; a += 2) TNS.push((a * Math.PI) / 180);
for (let a = 0; a < 360; a += 3) THS.push((a * Math.PI) / 180);
console.log(`headplan: ${idx.length} rows in ${LO}..${HI}; state ${TNS.length} x ${THS.length} = ${TNS.length * THS.length} nodes/row`);
const NT = TNS.length, NH = THS.length;
const cost: Float64Array[] = [];
for (const i of idx) {
  const g = rows[i];
  const c = new Float64Array(NT * NH).fill(Infinity);
  for (let a = 0; a < NT; a++) for (let b = 0; b < NH; b++) {
    const v = evalNode(g, TNS[a], THS[b]);
    if (v !== Infinity) c[a * NH + b] = v;
  }
  cost.push(c);
}
const nFeas = cost.map((c) => { let n = 0; for (let i = 0; i < c.length; i++) if (c[i] !== Infinity) n++; return n; });
console.log(`headplan: feasible nodes per row: min ${Math.min(...nFeas)}, max ${Math.max(...nFeas)}`);
// precomputed head offsets per (a,b) are per row, so the transition window is
// derived from the angular radius that the cap allows
const best: Float64Array[] = [cost[0].slice()];
for (let k = 1; k < idx.length; k++) {
  const prev = best[k - 1];
  const lim = CAP(rows[idx[k]].tp);
  const ra = Math.min(NT - 1, Math.ceil(lim / RN / (2 * Math.PI / 360) / 2) + 1);
  const rb = Math.min(NH - 1, Math.ceil(lim / RH / (2 * Math.PI / 360)) + 1);
  const cur = new Float64Array(NT * NH).fill(Infinity);
  const g = rows[idx[k]];
  for (let a = 0; a < NT; a++) {
    for (let b = 0; b < NH; b++) {
      const i = a * NH + b;
      const base = cost[k][i];
      if (base === Infinity) continue;
      const { head } = pos(g, TNS[a], THS[b]);
      let bv = Infinity;
      const a0 = Math.max(0, a - ra), a1 = Math.min(NT - 1, a + ra);
      for (let aa = a0; aa <= a1; aa++) {
        for (let bb = 0; bb < NH; bb++) {
          const db = Math.min(Math.abs(bb - b), NH - Math.abs(bb - b));
          if (db > rb) continue;
          const pv = prev[aa * NH + bb];
          if (pv >= bv) continue;
          const pg = pos(rows[idx[k - 1]], TNS[aa], THS[bb]);
          const gc = rows[idx[k - 1]].chest, gc2 = g.chest;
          const dox = (head.x - gc2.x) - (pg.head.x - gc.x);
          const doy = (head.y - gc2.y) - (pg.head.y - gc.y);
          if (Math.hypot(dox, doy) > lim) continue;
          bv = pv;
        }
      }
      if (bv !== Infinity) cur[i] = bv + base;
    }
  }
  best.push(cur);
}
let bi = -1, bv = Infinity;
const last = best[best.length - 1];
for (let i = 0; i < last.length; i++) if (last[i] < bv) { bv = last[i]; bi = i; }
if (bi < 0) {
  console.log('headplan: NO FEASIBLE PATH');
} else {
  const seq: { a: number; b: number }[] = [{ a: Math.floor(bi / NH), b: bi % NH }];
  for (let k = idx.length - 1; k > 0; k--) {
    const cur = seq[0];
    const lim = CAP(rows[idx[k]].tp);
    const ra = Math.min(NT - 1, Math.ceil(lim / RN / (2 * Math.PI / 360) / 2) + 1);
    const rb = Math.min(NH - 1, Math.ceil(lim / RH / (2 * Math.PI / 360)) + 1);
    const head = pos(rows[idx[k]], TNS[cur.a], THS[cur.b]).head;
    let bnode = -1, bval = Infinity;
    for (let aa = Math.max(0, cur.a - ra); aa <= Math.min(NT - 1, cur.a + ra); aa++) {
      for (let bb = 0; bb < NH; bb++) {
        const db = Math.min(Math.abs(bb - cur.b), NH - Math.abs(bb - cur.b));
        if (db > rb) continue;
        const v = best[k - 1][aa * NH + bb];
        if (v >= bval) continue;
        const pg = pos(rows[idx[k - 1]], TNS[aa], THS[bb]).head;
        const gc = rows[idx[k - 1]].chest, gc2 = rows[idx[k]].chest;
        const dox = (head.x - gc2.x) - (pg.x - gc.x);
        const doy = (head.y - gc2.y) - (pg.y - gc.y);
        if (Math.hypot(dox, doy) > lim) continue;
        bval = v; bnode = aa * NH + bb;
      }
    }
    if (bnode < 0) { console.log(`headplan: backtrack broke at row ${k}`); break; }
    seq.unshift({ a: Math.floor(bnode / NH), b: bnode % NH });
  }
  let maxStep = 0, at = 0;
  for (let k = 1; k < seq.length; k++) {
    const p0 = pos(rows[idx[k - 1]], TNS[seq[k - 1].a], THS[seq[k - 1].b]).head;
    const p1 = pos(rows[idx[k]], TNS[seq[k].a], THS[seq[k].b]).head;
    const c0 = rows[idx[k - 1]].chest, c1 = rows[idx[k]].chest;
    const s = Math.hypot((p1.x - c1.x) - (p0.x - c0.x), (p1.y - c1.y) - (p0.y - c0.y));
    if (s > maxStep) { maxStep = s; at = rows[idx[k]].tp; }
  }
  const gap = seq.reduce((m, s, k) => Math.max(m, Math.abs(wrap(TNS[s.a] - rows[idx[k]].thN)) + Math.abs(wrap(THS[s.b] - rows[idx[k]].thH))), 0);
  console.log(`headplan: path ${seq.length}/${idx.length} rows; max head step ${maxStep.toFixed(4)} m at ${at.toFixed(3)}; worst angle distance from the solve ${(gap * 180 / Math.PI).toFixed(1)} deg; cost ${bv.toFixed(2)}`);
  if (seq.length === idx.length) {
    const body = seq.map((s, k) => `  [${rows[idx[k]].tp.toFixed(4)}, ${TNS[s.a].toFixed(4)}, ${THS[s.b].toFixed(4)}],`).join('\n');
    writeFileSync(
      'src/headkeys.ts',
      `// w277-c pass 12: the AUTHORED head plan (pole, neck angle, head angle), dense\n// over ${LO}..${HI}, one row per drawn 60 Hz pole row. Generated by\n// audit/headplan.ts (a DP over the rows: hard floors, the step cap per row, the\n// smallest angle change from the solve). The rig draws neck = chest + 0.169 u(tn)\n// and head = neck + 0.232 u(th). Do not hand-edit.\nexport const HEAD_KEYS_AUTHORED: [number, number, number][] = [\n${body}\n];\n`,
    );
    console.log('headplan: wrote src/headkeys.ts');
  }
}
