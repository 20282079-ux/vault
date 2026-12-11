// PASS W.105: THE CATCH SHAPE.
//
// The owner's fact: on the foam the two drawn hands must read SPREAD, not one
// spot. W.104's landing brought both arms to one rest and the drawn hands met
// at land 0.16 (0.004 m apart; the base gave 0.009). This tool draws the vault
// through the renderer's own chain (airarmcheck's walk) and fails on:
//   span   with both hands on the foam, their widest gap while the back is on
//          the mat is under 0.45 m, or any mat frame draws them closer than
//          0.02 m (overlap);
//   head   either drawn hand comes within 0.25 m of the head from air 1.60 on;
//   cut    a drawn forearm crosses the trunk's axis at or above the chest on
//          the mat (a hand in front of the sternum);
//   hold   an elbow is held inside a 2 deg band for 0.15 s in the air from
//          1.60 to the last air frame (a frozen elbow).
// Each fact has a mutant that goes red: both hands drawn on one point, a hand
// drawn onto the head, a forearm drawn across the chest, a frozen near elbow.
//
//   npx tsx tools/catchshape.ts
import { C, VaultSim, matDentProfile } from '../src/sim';
import { buildRig, bendBy, L } from '../src/rig';

const DT = 1 / 240;
const SPAN_MIN = 0.45;
const OVERLAP_MIN = 0.02;
const HEAD_FROM = 1.6;
const HEAD_MIN = 0.25;
const BAND = 2;
const HOLD_MAX = 0.15;
// the freeze fact runs to the end of the air (the last frame before the mat)
const HOLD_TO = 99;
// W.106 Option 2: both hands must read clear of the trunk through the landing
// catch: no hand inside the torso's own outline, and the far forearm (the arm
// behind the body) not hidden behind it. The near forearm lies in FRONT of the
// trunk (drawn after it), so only the far one can be hidden.
const VIS_FROM = 0.1;
const VIS_TO = 0.45;

type V = { x: number; y: number };
type J = ReturnType<typeof buildRig>['j'];
type R = { t: number; stage: string; j: J; dent: number; root: V; up: V; fwd: V; curl: number };

const bend = (s: V, e: V, h: V): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};
const dist = (a: V, b: V): number => Math.hypot(a.x - b.x, a.y - b.y);

/** One vault drawn through the renderer's own chain (airarmcheck's walk). */
const walk = (): R[] => {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let prev:
    | { n: V; f: V; dn?: V; df?: V; seam?: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number } }
    | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: V; up: V; fwd: V; curl: number } | undefined;
  let prevJoints: Record<string, V> | undefined;
  let seamRef: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number } | undefined;
  const dir = (e: V, s: V): V => {
    const dx = e.x - s.x;
    const dy = e.y - s.y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  };
  const rows: R[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swing && sim.stageTime >= C.SWING_IDEAL) {
        swing = true;
        sim.swing();
      }
      if (!turn && sim.stageTime >= C.TURN_IDEAL) {
        turn = true;
        sim.turn();
      }
    }
    sim.step(DT);
    if (sim.stage === 'done') break;
    const fr = sim.frame();
    if (prevStage !== undefined && prevStage !== fr.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    const j = prev
      ? buildRig(fr, { ...prev, seam: seamRef }).j
      : seamRef
        ? buildRig(fr, { n: fr.root, f: fr.root, dn: undefined, df: undefined, seam: seamRef }).j
        : buildRig(fr).j;
    prevJoints = j as unknown as Record<string, V>;
    prevFrame = { stage: fr.stage, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl };
    prevStage = fr.stage;
    prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
    if (fr.stage === 'air' || fr.stage === 'land') rows.push({ t: sim.stageTime, stage: fr.stage, j, dent: fr.matDent, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl });
  }
  return rows;
};

/** where does a->b cross c->d? the parameter along a->b, or -1 for no cross */
const segCross = (a: V, b: V, c: V, d: V): number => {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return -1;
  const qp = { x: c.x - a.x, y: c.y - a.y };
  const t = (qp.x * s.y - qp.y * s.x) / den;
  const u = (qp.x * r.y - qp.y * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
};
/** does the forearm a-b cross the trunk's line above the chest? */
const crossesAboveChest = (j: J, a: V, b: V): boolean => {
  const u = { x: j.chest.x - j.pelvis.x, y: j.chest.y - j.pelvis.y };
  const L = Math.hypot(u.x, u.y) || 1;
  const c = j.chest;
  const d = { x: c.x + (u.x / L) * 0.5, y: c.y + (u.y / L) * 0.5 };
  return segCross(a, b, c, d) >= 0;
};
/** the pad's drawn surface at x: the mat's top less the dent the body presses */
const surfAt = (r: R, x: number): number => C.MAT_TOP - (r.dent > 0 ? r.dent * matDentProfile(x - r.root.x) : 0);

/** the drawn torso's own outline: the same points the renderer's hull uses */
const bodyPoint = (r: R, dx: number, dy: number): V => {
  const b = bendBy(r.curl, Math.max(0, dy));
  return { x: r.j.pelvis.x + r.fwd.x * (dx + b) + r.up.x * dy, y: r.j.pelvis.y + r.fwd.y * (dx + b) + r.up.y * dy };
};
const torsoPoly = (r: R): V[] => {
  const j = r.j;
  return [j.hipN, bodyPoint(r, 0.092, 0.15), bodyPoint(r, 0.112, 0.34), j.shoulderN, bodyPoint(r, 0.048, L.neckUp + 0.02),
    bodyPoint(r, -0.048, L.neckUp + 0.02), j.shoulderF, bodyPoint(r, -0.112, 0.34), bodyPoint(r, -0.092, 0.15), j.hipF];
};
const inside = (p: V, poly: V[]): boolean => {
  let c = false;
  for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
    const a = poly[i], b = poly[k];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
};

type Facts = { span: string[]; head: string[]; cut: string[]; hold: string[]; visible: string[] };

const facts = (rows: R[]): Facts => {
  const out: Facts = { span: [], head: [], cut: [], hold: [], visible: [] };
  const mat = rows.filter((r) => r.stage === 'land');
  const onFoam = (r: R, x: number, y: number): boolean => y >= surfAt(r, x) - 0.02 && y <= surfAt(r, x) + 0.12;
  let widest = { v: 0, t: 0 };
  let tight = { v: 9, t: 0 };
  for (const r of mat) {
    const g = dist(r.j.handN, r.j.handF);
    if (onFoam(r, r.j.handN.x, r.j.handN.y) && onFoam(r, r.j.handF.x, r.j.handF.y) && g > widest.v) widest = { v: g, t: r.t };
    if (g < tight.v) tight = { v: g, t: r.t };
  }
  if (widest.v < SPAN_MIN) out.span.push(`the drawn hands are at most ${widest.v.toFixed(3)} m apart on the foam (want >= ${SPAN_MIN}: spread on the mat)`);
  if (tight.v < OVERLAP_MIN) out.span.push(`the drawn hands are ${tight.v.toFixed(3)} m apart at land ${tight.t.toFixed(2)} (want >= ${OVERLAP_MIN}: no overlap)`);
  for (const r of rows) {
    if (r.stage === 'air' && r.t < HEAD_FROM - 1e-9) continue;
    const hn = dist(r.j.handN, r.j.head);
    const hf = dist(r.j.handF, r.j.head);
    if (Math.min(hn, hf) < HEAD_MIN) out.head.push(`a drawn hand is ${Math.min(hn, hf).toFixed(3)} m from the head at ${r.stage} ${r.t.toFixed(2)} (want >= ${HEAD_MIN})`);
    if (r.stage === 'land' && (crossesAboveChest(r.j, r.j.elbowN, r.j.handN) || crossesAboveChest(r.j, r.j.elbowF, r.j.handF))) {
      out.cut.push(`a drawn forearm crosses the trunk's axis at/above the chest at land ${r.t.toFixed(2)}`);
    }
  }
  // the visibility fact: through the landing catch no hand may sit inside the
  // torso's outline and the far forearm may not be hidden behind it
  for (const r of rows) {
    if (r.stage !== 'land' || r.t < VIS_FROM - 1e-9 || r.t > VIS_TO + 1e-9) continue;
    const poly = torsoPoly(r);
    if (inside(r.j.handN, poly)) out.visible.push(`the near hand is inside the torso at land ${r.t.toFixed(2)}`);
    if (inside(r.j.handF, poly)) out.visible.push(`the far hand is inside the torso at land ${r.t.toFixed(2)}`);
    for (let i = 1; i < 20; i++) {
      const p = { x: r.j.elbowF.x + (r.j.handF.x - r.j.elbowF.x) * (i / 20), y: r.j.elbowF.y + (r.j.handF.y - r.j.elbowF.y) * (i / 20) };
      if (inside(p, poly)) {
        out.visible.push(`the far forearm is behind the torso at land ${r.t.toFixed(2)}`);
        break;
      }
    }
  }
  // the freeze fact: an elbow held inside a 2 deg band for 0.15 s, air 1.60
  // to the last air frame
  for (const side of ['n', 'f'] as const) {
    const h = holdOf(rows, side);
    if (h.hold > HOLD_MAX + 1e-9) {
      out.hold.push(`the ${side === 'n' ? 'near' : 'far'} elbow holds inside ${BAND} deg for ${h.hold.toFixed(2)} s at air ${h.t.toFixed(2)} (want <= ${HOLD_MAX})`);
    }
  }
  return out;
};

/** the longest an elbow sits inside one BAND, and where it started */
const holdOf = (rows: R[], side: 'n' | 'f'): { hold: number; t: number } => {
  const hw = rows.filter((r) => r.stage === 'air' && r.t >= HEAD_FROM - 1e-9 && r.t <= HOLD_TO);
  const angle = (r: R): number =>
    bend(side === 'n' ? r.j.shoulderN : r.j.shoulderF, side === 'n' ? r.j.elbowN : r.j.elbowF, side === 'n' ? r.j.handN : r.j.handF);
  let best = { hold: 0, t: 0 };
  for (let i = 0; i < hw.length; i++) {
    let lo = angle(hw[i]);
    let hi = lo;
    for (let q = i + 1; q < hw.length; q++) {
      lo = Math.min(lo, angle(hw[q]));
      hi = Math.max(hi, angle(hw[q]));
      if (hi - lo > BAND) break;
      if (hw[q].t - hw[i].t > best.hold) best = { hold: hw[q].t - hw[i].t, t: hw[i].t };
    }
  }
  return best;
};

const rows = walk();
const base = facts(rows);
const mat = rows.filter((r) => r.stage === 'land');
const surf = (r: R, x: number): number => surfAt(r, x);
let widest = { v: 0, t: 0 };
let tight = { v: 9, t: 0 };
for (const r of mat) {
  const g = dist(r.j.handN, r.j.handF);
  if (
    r.j.handN.y >= surf(r, r.j.handN.x) - 0.02 && r.j.handN.y <= surf(r, r.j.handN.x) + 0.12 &&
    r.j.handF.y >= surf(r, r.j.handF.x) - 0.02 && r.j.handF.y <= surf(r, r.j.handF.x) + 0.12 &&
    g > widest.v
  ) widest = { v: g, t: r.t };
  if (g < tight.v) tight = { v: g, t: r.t };
}
const air = rows.filter((r) => r.stage === 'air' && r.t >= HEAD_FROM - 1e-9);
const headMin = air.reduce((m, r) => Math.min(m, dist(r.j.handN, r.j.head), dist(r.j.handF, r.j.head)), 9);
console.log('W.105 the hands on the foam:');
console.log(
  `  widest drawn gap on the mat ${widest.v.toFixed(3)} m at land ${widest.t.toFixed(2)}  closest ${tight.v.toFixed(3)} m at land ${tight.t.toFixed(2)}  ` +
    `hand-head min (air ${HEAD_FROM}+) ${headMin.toFixed(3)} m  elbow hold ${holdOf(rows, 'n').hold.toFixed(3)}/${holdOf(rows, 'f').hold.toFixed(3)} s`,
);

const report = (name: string, f: string[]): boolean => {
  if (f.length) {
    console.log(`FAIL ${name}: ${f[0]}`);
    return false;
  }
  console.log(`ok   ${name}`);
  return true;
};

// the mutants: each fact must go red on a drawn defect
const copy = (): R[] => rows.map((r) => ({ ...r, j: { ...r.j } as J }));
const cases: [string, string, R[]][] = [
  ['span', 'both hands drawn on one point', (() => { const c = copy(); for (const r of c) if (r.stage === 'land') { r.j.handF = { ...r.j.handN }; } return c; })()],
  ['head', 'a hand drawn onto the head', (() => { const c = copy(); for (const r of c) if (r.stage === 'air' && r.t >= HEAD_FROM) r.j.handN = { ...r.j.head }; return c; })()],
  ['cut', 'a forearm drawn across the chest', (() => { const c = copy(); for (const r of c) if (r.stage === 'land') { r.j.elbowN = { x: r.j.chest.x - 0.05, y: r.j.chest.y - 0.2 }; r.j.handN = { x: r.j.chest.x + 0.05, y: r.j.chest.y + 0.2 }; } return c; })()],
  ['visible', 'the far hand drawn inside the torso', (() => { const c = copy(); for (const r of c) if (r.stage === 'land' && r.t >= VIS_FROM && r.t <= VIS_TO) { r.j.handF = { ...r.j.chest }; } return c; })()],
  ['hold', 'a frozen near elbow', (() => { const c = copy(); const a = c.find((r) => r.stage === 'air' && r.t >= HEAD_FROM)!; const frozen = bend(a.j.shoulderN, a.j.elbowN, a.j.handN); for (const r of c) if (r.stage === 'air' && r.t >= a.t) { const u = { x: r.j.handN.x - r.j.shoulderN.x, y: r.j.handN.y - r.j.shoulderN.y }; const L = Math.hypot(u.x, u.y); const side = r.j.elbowN.y > r.j.shoulderN.y ? 1 : -1; const half = (Math.PI * (180 - frozen)) / 180 / 2; const mid = { x: r.j.shoulderN.x + u.x / 2, y: r.j.shoulderN.y + u.y / 2 }; const px = (-u.y / L) * side; const py = (u.x / L) * side; const h = (L / 2) / Math.tan(half); r.j.elbowN = { x: mid.x + px * h, y: mid.y + py * h }; } return c; })()],
];

let green = true;
green = report('span', base.span) && green;
green = report('head', base.head) && green;
green = report('cut', base.cut) && green;
green = report('hold', base.hold) && green;
green = report('visible', base.visible) && green;

// W.106: how long and how far any elbow is drawn ABOVE its own shoulder, the
// owner's item gating the look (not a fail: the far catch has to lift the arm
// over the hip, and the report names the frames and the height).
const above = rows.filter(
  (r) => ((r.stage === 'air' && r.t >= 1.6 - 1e-9) || r.stage === 'land') &&
    (r.j.elbowN.y > r.j.shoulderN.y || r.j.elbowF.y > r.j.shoulderF.y),
);
const aboveMax = above.reduce((m, r) => Math.max(m, r.j.elbowN.y - r.j.shoulderN.y, r.j.elbowF.y - r.j.shoulderF.y), 0);
console.log(
  `elbow above its shoulder: ${above.length} frames from air 1.60 to the mat` +
    (above.length ? `, first ${above[0].stage} ${above[0].t.toFixed(2)}, last ${above[above.length - 1].stage} ${above[above.length - 1].t.toFixed(2)}, max ${aboveMax.toFixed(3)} m` : ''),
);

console.log('\nthe mutants:');
for (const [key, name, c] of cases) {
  const f = facts(c);
  const red = (f as unknown as Record<string, string[]>)[key].length > 0;
  console.log(`${red ? 'ok  ' : 'MISS'} ${key}: ${name}`);
  if (!red) green = false;
}
console.log(green ? '\nPASS W.105 the catch shape' : '\nFAIL W.105 the catch shape');
process.exit(green ? 0 : 1);
