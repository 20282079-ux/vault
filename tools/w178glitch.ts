// W.178: THE WHOLE DRAWN VAULT AT 60 Hz, ONE CHAIN, EVERY STAGE.
//
// The renderer's own chain: the sim at 1/240 s, one drawn frame every four
// steps, the persistent elbow state (position + direction) and the stage seam
// pose, exactly as src/render.ts passes them. Every number below is read off
// that drawn rig.
//
//   npx tsx tools/w178glitch.ts
//
// Checks (the owner's seven):
//   1  a drawn bone whose length changes > 0.001 m between frames
//   2  a joint that steps > 0.02 m relative to its parent while the parent's
//      own step is smaller (a pop, not motion)
//   3  a drawn angle that steps > 6 deg/frame outside the plant's pass
//   4  a limb through the torso or the other limb and back within two frames
//   5  a stage seam (run->pole, pole->air, air->land) with a > 0.02 m position
//      jump or a > 25% speed jump in one frame
//   6  the pole's tip jumping > 0.05 m against the chest and > 3x its own median (W.276), or a hand sliding along the shaft
//      > 0.002 m/frame outside the slide's window
//   7  a limb to zero length, NaN, or a joint flipping > 120 deg in one frame
import { C, VaultSim, type Frame, type Vec } from '../src/sim';
import { polePath } from '../src/pole';
import { buildRig, drawLimitFrames, resetDrawLimit, type Joints } from '../src/rig';

export const DT = 1 / 240;
export const DRAW_EVERY = 4;
export const FPS = 1 / (DT * DRAW_EVERY);

export type GFrame = {
  frame: number;
  stage: string;
  time: number;
  stageTime: number;
  j: Joints;
  tip: Vec;
  handTop?: Vec;
  handLow?: Vec;
  plantT: number;
  f: Frame;
};

const BONES: [keyof Joints, keyof Joints][] = [
  ['pelvis', 'chest'], ['chest', 'neck'], ['neck', 'head'],
  ['chest', 'shoulderN'], ['shoulderN', 'elbowN'], ['elbowN', 'handN'],
  ['chest', 'shoulderF'], ['shoulderF', 'elbowF'], ['elbowF', 'handF'],
  ['pelvis', 'hipN'], ['hipN', 'kneeN'], ['kneeN', 'ankleN'], ['ankleN', 'toeN'],
  ['pelvis', 'hipF'], ['hipF', 'kneeF'], ['kneeF', 'ankleF'], ['ankleF', 'toeF'],
];
const JOINTS: [string, keyof Joints, keyof Joints, keyof Joints][] = [
  ['neck', 'chest', 'neck', 'head'],
  ['shoulderN', 'chest', 'shoulderN', 'elbowN'],
  ['elbowN', 'shoulderN', 'elbowN', 'handN'],
  ['shoulderF', 'chest', 'shoulderF', 'elbowF'],
  ['elbowF', 'shoulderF', 'elbowF', 'handF'],
  ['hipN', 'pelvis', 'hipN', 'kneeN'],
  ['kneeN', 'hipN', 'kneeN', 'ankleN'],
  ['ankleN', 'kneeN', 'ankleN', 'toeN'],
  ['hipF', 'pelvis', 'hipF', 'kneeF'],
  ['kneeF', 'hipF', 'kneeF', 'ankleF'],
  ['ankleF', 'kneeF', 'ankleF', 'toeF'],
];
const angleAt = (a: Vec, b: Vec, c: Vec): number => {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const d = u.x * v.x + u.y * v.y;
  return (Math.acos(Math.max(-1, Math.min(1, d / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)))) * 180) / Math.PI;
};
const dirOf = (to: Vec, from: Vec): Vec => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};

/** Deep copy of plain data (a Frame is plain data; Sim objects are not). */
const cloneData = <T,>(o: T): T =>
  Array.isArray(o)
    ? (o.map(cloneData) as unknown as T)
    : o && typeof o === 'object'
      ? (Object.fromEntries(Object.entries(o as Record<string, unknown>).map(([k, v]) => [k, typeof v === 'function' ? v : cloneData(v)])) as T)
      : o;

/** The canonical vault, drawn at the game's 60 Hz through the renderer's chain. */
const AIR_ROW_DT = 0.0266667; // s: the drawn air row time (0.02667 s; the land row is 1/60 s)
export function readVault(bar: number = 4.9): GFrame[] {
  C.BAR_H = bar;
  const sim = new VaultSim();
  sim.reset();
  resetDrawLimit();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let steps = 0;
  let prev: { n: Vec; f: Vec; dn?: Vec; df?: Vec; seam?: { stage: string; pose: Record<string, Vec>; root?: Vec; up?: Vec; fwd?: Vec; curl?: number } } | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: Vec; up: Vec; fwd: Vec; curl: number } | undefined;
  let prevJoints: Record<string, Vec> | undefined;
  let seamRef: { stage: string; pose: Record<string, Vec>; root?: Vec; up?: Vec; fwd?: Vec; curl?: number } | undefined;
  const landKneeState = { t: -1, prevN: null as number | null, prevF: null as number | null, kneeN: 0, kneeF: 0 };
  const out: GFrame[] = [];
  let frame = 0;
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
    steps++;
    if (sim.stage === 'done') break;
    if (steps % DRAW_EVERY !== 0) continue;
    // W.274: a copy, not the sim's live frame object (it is reused/mutated by
    // later builds; a tool that stores it reads another frame's numbers).
    const f: Frame = cloneData(sim.frame());
    if (f.stage === 'run' && prevStage !== 'run') {
      prev = undefined;
      prevStage = 'run';
      prevFrame = undefined;
      prevJoints = undefined;
      seamRef = undefined;
    }
    if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
    prevStage = f.stage;
    const rig = buildRig(
      f,
      prev
        ? { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df, seam: seamRef, landKnee: landKneeState }
        : seamRef
          ? { n: f.root, f: f.root, dn: undefined, df: undefined, seam: seamRef, landKnee: landKneeState }
          : undefined,
      true,
    );
    const jCopy = cloneData(rig.j);
    prevJoints = jCopy as unknown as Record<string, Vec>;
    prev = { n: jCopy.elbowN, f: jCopy.elbowF, dn: dirOf(jCopy.elbowN, jCopy.shoulderN), df: dirOf(jCopy.elbowF, jCopy.shoulderF) };
    out.push({
      frame: frame++,
      stage: f.stage,
      time: f.time,
      stageTime: f.phaseTime,
      j: jCopy,
      tip: f.tip,
      handTop: f.handTop,
      handLow: f.handLow,
      plantT: sim.plantT(),
      f,
    });
  }
  // W.189 ORDER 3: the limiter's frame count against the frames this tool
  // measured. They must be equal: every drawn frame goes through the one stage.
  console.log(`  the draw limiter saw ${drawLimitFrames()} frames; this tool measured ${out.length} - ${drawLimitFrames() === out.length ? 'EQUAL' : 'MISMATCH'}`);
  return out;
}

export type Problem = {
  frame: number;
  stage: string;
  time: number;
  kind: string;
  joint: string;
  value: number;
  median: number;
  ratio: number;
  note: string;
};

const JOINTS_ALL: (keyof Joints)[] = [
  'pelvis', 'chest', 'neck', 'head',
  'shoulderN', 'elbowN', 'handN', 'shoulderF', 'elbowF', 'handF',
  'hipN', 'kneeN', 'ankleN', 'toeN', 'hipF', 'kneeF', 'ankleF', 'toeF',
];

/** The median of a window of a step series, leaving the middle out. */
const medianAround = (xs: number[], f: number, half = 30): number => {
  const w: number[] = [];
  for (let i = Math.max(1, f - half); i <= Math.min(xs.length - 1, f + half); i++) {
    if (i !== f && Number.isFinite(xs[i])) w.push(xs[i]);
  }
  if (w.length === 0) return 0;
  w.sort((a, b) => a - b);
  const m = w.length >> 1;
  return w.length % 2 ? w[m] : (w[m - 1] + w[m]) / 2;
};

/**
 * The owner's W.179 classifier: a pop is a step against the joint's own motion.
 * A joint's or an angle's step at f is flagged only when it is more than 4x the
 * median of its own steps over f-30..f+30 (f left out) and above the absolute
 * floor (0.004 m a joint, 6 deg an angle). The joint positions are read in the
 * body's frame (the pelvis's own travel is common to every joint).
 */
export function analyze(rows: GFrame[]): Problem[] {
  const out: Problem[] = [];
  const push = (r: GFrame, kind: string, joint: string, value: number, median: number, ratio: number, note: string): void => {
    out.push({ frame: r.frame, stage: r.stage, time: r.time, kind, joint, value, median, ratio, note });
  };
  const N = rows.length;
  // ---- the joint steps, in the body's frame
  for (const j of JOINTS_ALL) {
    const xs = new Array<number>(N).fill(NaN);
    for (let i = 1; i < N; i++) {
      const a = rows[i].j[j];
      const b = rows[i - 1].j[j];
      xs[i] = Math.hypot(a.x - b.x, a.y - b.y);
    }
    for (let i = 1; i < N; i++) {
      const v = xs[i];
      if (!Number.isFinite(v) || v < 0) continue;
      const med = medianAround(xs, i);
      const ratio = med > 1e-9 ? v / med : 0;
      if (v > 0.004 && ratio > 4) push(rows[i], 'joint pop', String(j), v, med, ratio, `${v.toFixed(4)} m vs its own ${med.toFixed(4)} m`);
    }
  }
  // ---- the angle steps
  for (const [key, a, b, c] of JOINTS) {
    const xs = new Array<number>(N).fill(NaN);
    for (let i = 1; i < N; i++) xs[i] = Math.abs(angleAt(rows[i].j[a], rows[i].j[b], rows[i].j[c]) - angleAt(rows[i - 1].j[a], rows[i - 1].j[b], rows[i - 1].j[c]));
    for (let i = 1; i < N; i++) {
      const v = xs[i];
      if (!Number.isFinite(v)) continue;
      const med = medianAround(xs, i);
      const ratio = med > 1e-9 ? v / med : 0;
      if (v > 6 && ratio > 4) push(rows[i], 'angle pop', key, v, med, ratio, `${angleAt(rows[i - 1].j[a], rows[i - 1].j[b], rows[i - 1].j[c]).toFixed(1)} -> ${angleAt(rows[i].j[a], rows[i].j[b], rows[i].j[c]).toFixed(1)} deg (own ${med.toFixed(1)})`);
    }
    // a 120 deg flip is a fault whatever the median
    for (let i = 1; i < N; i++) if (xs[i] > 120) push(rows[i], 'flip', key, xs[i], medianAround(xs, i), xs[i] / Math.max(1e-9, medianAround(xs, i)), 'more than 120 deg in one frame');
  }
  // ---- the rest: bones, tip, hand slides, seams, NaN
  const len = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
  const tipSeries = new Array<number>(N).fill(NaN);
  for (let i = 1; i < N; i++) {
    const r = rows[i];
    const p = rows[i - 1];
    // W.276 JOB Q: the carried pole tip's step is measured relative to the
    // DRAWN CHEST (its own body), not the pelvis: the carry swings the pole
    // about the chest, and relative to the pelvis the tip read its own carry
    // speed (median 0.113 m/frame) against a fixed 0.05 m cap (307 of 483
    // problems were the carry itself).
    tipSeries[i] = Math.hypot(r.tip.x - p.tip.x - (r.j.chest.x - p.j.chest.x), r.tip.y - p.tip.y - (r.j.chest.y - p.j.chest.y));
  }
  for (let i = 1; i < N; i++) {
    const r = rows[i];
    const p = rows[i - 1];
    for (const [a, b] of BONES) {
      const now = len(r.j[a], r.j[b]);
      const was = len(p.j[a], p.j[b]);
      if (!Number.isFinite(now) || now < 1e-4) push(r, 'zero/NaN bone', `${String(a)}-${String(b)}`, now, 0, 0, 'a limb to zero length or NaN');
      else if (Math.abs(now - was) > 0.001) push(r, 'bone length', `${String(a)}-${String(b)}`, Math.abs(now - was), 0, 0, `${was.toFixed(3)} -> ${now.toFixed(3)} m`);
    }
    const tipStep = tipSeries[i];
    // W.276 JOB Q (rule moved): old: tip step > 0.05 m against the pelvis,
    // fixed. New: > 0.05 m against the drawn chest AND more than 3x the local
    // median (+-30 frames): a real jump is a step that stands out from the
    // carry's own motion. Bone-length and seam checks stay as they are.
    {
      const med = medianAround(tipSeries, i);
      if (tipStep > 0.05 && tipStep > 3 * med) {
        push(r, 'tip jump', 'tip', tipStep, med, med > 1e-9 ? tipStep / med : 0, `${tipStep.toFixed(3)} m against the chest, its own ${med.toFixed(3)} m`);
      }
    }
    if (r.handTop && p.handTop && r.handLow && p.handLow) {
      const shaft = (g: GFrame): { d: Vec; o: Vec } => {
        const d = { x: g.tip.x - g.handTop!.x, y: g.tip.y - g.handTop!.y };
        const l = Math.hypot(d.x, d.y) || 1;
        return { d: { x: d.x / l, y: d.y / l }, o: g.handTop! };
      };
      const s = shaft(r);
      // W.245: measure the hand's position ALONG THE DRAWN CURVED SHAFT by arc
      // length, not by its projection on the straight tip-to-hand chord. A hand
      // fixed at 0.44 m of arc from the top hand moves ~14 cm along that chord
      // as the pole loads (proj 0.437 -> 0.298 m), which the chord measure read
      // as a slide; the hand never left its arc seat (gripcheck holds 0.44 m).
      const alongArc = (g: GFrame, h: Vec): number => {
        const path = polePath(g.tip, g.handTop!, g.f.bend, 128);
        const pts = path.pts;
        const n = pts.length - 1;
        let best = Infinity;
        let bestU = 1;
        for (let i = 0; i < n; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const l2 = dx * dx + dy * dy || 1;
          const u0 = Math.max(0, Math.min(1, ((h.x - a.x) * dx + (h.y - a.y) * dy) / l2));
          const px = a.x + dx * u0;
          const py = a.y + dy * u0;
          const d2 = (h.x - px) * (h.x - px) + (h.y - py) * (h.y - py);
          if (d2 < best) {
            best = d2;
            bestU = (i + u0) / n;
          }
        }
        return (1 - bestU) * path.len;
      };
      const slideTop = Math.abs(alongArc(r, r.handTop) - alongArc(p, p.handTop));
      const slideLow = Math.abs(alongArc(r, r.handLow) - alongArc(p, p.handLow));
      // W.179: a hand counts as SLIDING only while it is ON the shaft (within
      // 3 cm of the line) and outside the slide's own window. The W.96 let-go
      // takes the lower hand off the shaft toward the chest; its along-shaft
      // component then moves at the hand's own speed, which is the hand
      // leaving, not sliding. The window is the plant's 0.30-0.60 s (the
      // owner's) plus the carry's own 0.200 m slide (plantT 0.75-1).
      const onShaft = (h: Vec, o: Vec, d: Vec): number => Math.abs((h.x - o.x) * d.y - (h.y - o.y) * d.x);
      // W.182: the let-go at the top (pole 0.73+, t 5.51 up) is the release
      // window, not a slide: the hand is leaving the shaft there by design.
      const inSlide =
        (r.stage === 'pole' && r.time >= 5.08 && r.time <= 5.38) ||
        (r.stage === 'pole' && r.time >= 5.51) ||
        (r.stage === 'run' && r.plantT > 0.75);
      const on = Math.min(onShaft(r.handTop, s.o, s.d), onShaft(r.handLow, s.o, s.d)) <= 0.03;
      if (on && !inSlide && Math.max(slideTop, slideLow) > 0.002) push(r, 'hand slides on the shaft', slideTop > slideLow ? 'handTop' : 'handLow', Math.max(slideTop, slideLow), 0, 0, `${slideTop.toFixed(4)} / ${slideLow.toFixed(4)} m/frame, outside the 0.30-0.60 window (the hand is on the shaft)`);
    }
  }
  // ---- the seams
  for (let i = 1; i < N; i++) {
    const r = rows[i];
    const p = rows[i - 1];
    if (r.stage === p.stage) continue;
    const jump = len(r.j.pelvis, p.j.pelvis);
    // W.404: COMPARE SPEEDS, NOT ROW STEPS. The air's drawn rows are 0.02667 s
    // apart in the air's own clock (the air phase runs 1.6x: 0.02667 s a row);
    // the land's rows are 1/60 s. Comparing the raw steps read the seam as a
    // 45% speed drop when the real speeds are 5.96 -> 5.24 m/s (12%).
    // Permanent fact: AIR_ROW_DT = 0.0266667 s; LAND_ROW_DT = 1/60 s.
    const dtOf = (q: { stage: string }): number => (q.stage === 'air' ? AIR_ROW_DT : 1 / 60);
    const v0 = i >= 2 ? len(p.j.pelvis, rows[i - 2].j.pelvis) / dtOf(p) : 0;
    const v1 = len(r.j.pelvis, p.j.pelvis) / dtOf(r);
    const speedJump = v0 > 1e-4 ? Math.abs(v1 - v0) / v0 : 0;
    if (jump > 0.02) push(r, 'seam position', `${p.stage}->${r.stage}`, jump, 0, 0, `the pelvis jumps ${jump.toFixed(3)} m`);
    if (speedJump > 0.25) push(r, 'seam speed', `${p.stage}->${r.stage}`, speedJump, 0, 0, `${v0.toFixed(4)} -> ${v1.toFixed(4)} m/s (${(speedJump * 100).toFixed(0)}%)`);
  }
  // ---- a limb through the torso and back within two frames
  const segX = (a: Vec, b: Vec, c: Vec, d: Vec): boolean => {
    const s = (p: Vec, q: Vec, r: Vec): number => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    const d1 = s(a, b, c);
    const d2 = s(a, b, d);
    const d3 = s(c, d, a);
    const d4 = s(c, d, b);
    return d1 !== d2 && d3 !== d4;
  };
  const segOf = (g: GFrame, name: string): [Vec, Vec] => {
    const side = name.endsWith('N') ? 'N' : 'F';
    const j = g.j;
    if (name.startsWith('thigh')) return [j[`hip${side}` as keyof Joints], j[`knee${side}` as keyof Joints]];
    if (name.startsWith('shin')) return [j[`knee${side}` as keyof Joints], j[`ankle${side}` as keyof Joints]];
    if (name.startsWith('upper')) return [j[`shoulder${side}` as keyof Joints], j[`elbow${side}` as keyof Joints]];
    return [j[`elbow${side}` as keyof Joints], j[`hand${side}` as keyof Joints]];
  };
  const LIMBS = ['thighN', 'shinN', 'thighF', 'shinF', 'upperN', 'foreN', 'upperF', 'foreF'];
  for (let i = 1; i < N - 1; i++) {
    const r = rows[i];
    const p = rows[i - 1];
    for (const name of LIMBS) {
      const [a, b] = segOf(r, name);
      if (!segX(a, b, r.j.pelvis, r.j.chest)) continue;
      const [pa, pb] = segOf(p, name);
      if (segX(pa, pb, p.j.pelvis, p.j.chest)) continue;
      const nx = rows[i + 1];
      const [na, nb] = segOf(nx, name);
      if (!segX(na, nb, nx.j.pelvis, nx.j.chest)) push(r, 'limb through the torso', name, 1, 0, 0, 'crosses the trunk for one frame');
    }
  }
  out.sort((a, b) => b.value - a.value);
  return out;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  // W.280 6.3: the sweep. The drawn vault is checked at every bar in the
  // ladder's valid range (4.60, 4.90, 5.50, 6.00), one full 60 Hz chain each.
  const BARS = [4.6, 4.9, 5.5, 6.0];
  let totalProbs = 0;
  for (const bar of BARS) {
  const verbose = bar === 4.9 || process.argv.includes('--verbose');
  const rows = readVault(bar);
  const probs = analyze(rows);
  const stages = [...new Set(rows.map((r) => r.stage))];
  console.log(`\n=== W.178 GLITCHCHECK [bar ${bar.toFixed(2)} m]: ${rows.length} drawn frames at 60 Hz, stages ${stages.join(' ')} ===`);
  const byKind = new Map<string, number>();
  for (const p of probs) byKind.set(p.kind, (byKind.get(p.kind) ?? 0) + 1);
  for (const [k, n] of [...byKind].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${k}`);
  // W.182: the release - the first drawn air frame whose hand is off the shaft,
  // then the hand-to-shaft distance for the 20 frames after it (it must grow
  // smoothly, not step).
  {
    const lastPole = [...rows].reverse().find((r) => r.stage === 'pole');
    const relN = lastPole ? lastPole.j.handN : { x: 0, y: 0 };
    const relF = lastPole ? lastPole.j.handF : { x: 0, y: 0 };
    const shaftD = (g: (typeof rows)[number]): number => {
      if (!g.handTop) return Math.min(Math.hypot(g.j.handN.x - relN.x, g.j.handN.y - relN.y), Math.hypot(g.j.handF.x - relF.x, g.j.handF.y - relF.y));
      const dx = g.tip.x - g.handTop.x;
      const dy = g.tip.y - g.handTop.y;
      const l = Math.hypot(dx, dy) || 1;
      const dist = (h: Vec): number => Math.abs((h.x - g.handTop!.x) * (dy / l) - (h.y - g.handTop!.y) * (dx / l));
      return Math.min(dist(g.j.handN), dist(g.j.handF));
    };
    const airRows = rows.filter((r) => r.stage === 'air');
    const releaseAt = 0; // W.182: the release IS the pole->air seam (t 5.87)
    // W.183: a per-joint seam table. Every drawn joint: the last air frame against
  // the first land frame, position and speed. The seam is one step, not a pose.
  const seamI = rows.findIndex((r) => r.stage === 'land');
  if (seamI > 0 && verbose) {
    const a = rows[seamI - 1], b = rows[seamI], a0 = rows[seamI - 2];
    const names = ['pelvis', 'chest', 'neck', 'head', 'shoulderN', 'shoulderF', 'elbowN', 'elbowF', 'handN', 'handF', 'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF'];
    console.log(`\n  THE AIR->LAND SEAM f${a.frame}->f${b.frame} t${a.time.toFixed(2)}->${b.time.toFixed(2)} (m, m per frame)`);
    for (const n of names) {
      const ja = (a.j as unknown as Record<string, { x: number; y: number }>)[n];
      const jb = (b.j as unknown as Record<string, { x: number; y: number }>)[n];
      const j0 = (a0.j as unknown as Record<string, { x: number; y: number }>)[n];
      if (!ja || !jb) continue;
      const pos = Math.hypot(jb.x - ja.x, jb.y - ja.y);
      const va = Math.hypot(ja.x - j0.x, ja.y - j0.y);
      const vb = Math.hypot(jb.x - ja.x, jb.y - ja.y);
      console.log(`  ${n.padEnd(10)} ${pos.toFixed(4)} m  speed ${vb.toFixed(4)} vs ${va.toFixed(4)} (${(va ? (vb / va) * 100 : 0).toFixed(0)}%)`);
    }
  }
  if (releaseAt >= 0 && verbose) {
      const rel = airRows[releaseAt];
      console.log(`\n  the release: f${rel.frame} air t${rel.time.toFixed(2)} (the pole->air seam; the hands leave the shaft here)`);
      console.log('  the hand-to-shaft distance, the next 20 frames:');
      for (const r of airRows.slice(releaseAt, releaseAt + 20)) {
        console.log(`  f${String(r.frame).padStart(4)} t${r.time.toFixed(2)}  ${shaftD(r).toFixed(4)} m`);
      }
    } else console.log('\n  the release: no air frame has both hands off the shaft');
  }
  // W.179 item 8: the tip's distance to the box (its own point at the plant)
  const plantRow = rows.find((r) => r.stage === 'pole');
  if (plantRow && verbose) {
    const target = plantRow.tip;
    const runRows = rows.filter((r) => r.stage === 'run').slice(-40);
    console.log(`\n  the tip's distance to the box (the plant's tip point) over the last ${runRows.length} run frames:`);
    console.log('  t      d(m)   step(m)');
    let prev = NaN;
    for (const r of runRows) {
      const d = Math.hypot(r.tip.x - target.x, r.tip.y - target.y);
      console.log(`  ${r.time.toFixed(2)}  ${d.toFixed(3)}  ${Number.isFinite(prev) ? (d - prev).toFixed(3) : '     '}`);
      prev = d;
    }
  }
  const line = (p: (typeof probs)[number]): string =>
    `  f${String(p.frame).padStart(5)} ${p.stage.padEnd(5)} t${p.time.toFixed(2)}  ${p.kind.padEnd(24)} ${p.joint.padEnd(14)} ${p.value.toFixed(4)}  x${p.ratio.toFixed(1).padStart(6)}  ${p.note}`;
  // W.180: the per-bone length changes, before the pops
  {
    const stats = new Map<string, { n: number; max: number; f: number; was: number; now: number }>();
    for (let i = 1; i < rows.length; i++) {
      for (const [a, b] of BONES) {
        const now = Math.hypot(rows[i].j[a].x - rows[i].j[b].x, rows[i].j[a].y - rows[i].j[b].y);
        const was = Math.hypot(rows[i - 1].j[a].x - rows[i - 1].j[b].x, rows[i - 1].j[a].y - rows[i - 1].j[b].y);
        const d = Math.abs(now - was);
        if (d <= 0.001) continue;
        const key = `${String(a)}-${String(b)}`;
        const st = stats.get(key) ?? { n: 0, max: 0, f: 0, was, now };
        st.n++;
        if (d > st.max) { st.max = d; st.f = rows[i].frame; st.was = was; st.now = now; }
        stats.set(key, st);
      }
    }
    const sorted = [...stats.entries()].sort((a, b) => b[1].n - a[1].n);
    console.log('\n  the bone-length changes per bone (frames over 1 mm, the worst frame, drawn -> drawn):');
    for (const [k, v] of sorted) console.log(`  ${k.padEnd(22)} ${String(v.n).padStart(5)} frames  worst ${v.max.toFixed(4)} m at f${v.f}  ${v.was.toFixed(3)} -> ${v.now.toFixed(3)} m`);
    console.log(`  ${'TOTAL'.padEnd(22)} ${String(sorted.reduce((n, [, v]) => n + v.n, 0)).padStart(5)} frames over all bones`);
  }
  console.log('\n  the pops, worst first by ratio (the joint, its step, its own median, the ratio):');
  const pops = probs.filter((p) => p.kind === 'joint pop' || p.kind === 'angle pop').sort((a, b) => b.ratio - a.ratio);
  // W.337 item 5: print the whole pop list, so the 6.0 bar's detail shows too.
  for (const p of pops) console.log(line(p));
  console.log('\n  the kept checks, worst first (bones, tip, slides, seams, limbs, NaN, flips):');
  const rest = probs.filter((p) => p.kind !== 'joint pop' && p.kind !== 'angle pop');
  // W.181b: ranked BY KIND, so the slides, the seam and the bones print their
  // own worst instead of nine tips crowding every other kind out (the owner
  // asked twice for these numbers and could not see them).
  const restByKind = new Map<string, (typeof rest)[number][]>();
  for (const p of rest) restByKind.set(p.kind, [...(restByKind.get(p.kind) ?? []), p]);
  for (const [kind, ps] of [...restByKind.entries()].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  -- ${kind}: ${ps.length}`);
    for (const p of ps.slice(0, 3)) console.log(line(p));
  }
  console.log(`  === W178GLITCH bar ${bar.toFixed(2)}: ${probs.length === 0 ? 'PASS' : `FAIL: ${probs.length} problem(s)`} ===`);
  totalProbs += probs.length;
  }
  console.log(`\n=== W178GLITCH ${totalProbs === 0 ? `PASS (bars ${BARS.map((b) => b.toFixed(2)).join(', ')})` : `FAIL: ${totalProbs} problem(s) over ${BARS.length} bars`} ===`);
  process.exit(totalProbs === 0 ? 0 : 1);
}
