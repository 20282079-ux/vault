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
//   6  the pole's tip jumping > 0.05 m, or a hand sliding along the shaft
//      > 0.002 m/frame outside the slide's window
//   7  a limb to zero length, NaN, or a joint flipping > 120 deg in one frame
import { C, VaultSim, type Frame, type Vec } from '../src/sim';
import { buildRig, type Joints } from '../src/rig';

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

/** The canonical vault, drawn at the game's 60 Hz through the renderer's chain. */
export function readVault(): GFrame[] {
  const sim = new VaultSim();
  sim.reset();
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
    const f = sim.frame();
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
    );
    prevJoints = rig.j as unknown as Record<string, Vec>;
    prev = { n: rig.j.elbowN, f: rig.j.elbowF, dn: dirOf(rig.j.elbowN, rig.j.shoulderN), df: dirOf(rig.j.elbowF, rig.j.shoulderF) };
    out.push({
      frame: frame++,
      stage: f.stage,
      time: f.time,
      stageTime: f.phaseTime,
      j: rig.j,
      tip: f.tip,
      handTop: f.handTop,
      handLow: f.handLow,
      plantT: sim.plantT(),
      f,
    });
  }
  return out;
}

export type Problem = { frame: number; stage: string; time: number; kind: string; joint: string; value: number; note: string };

const segX = (a: Vec, b: Vec, c: Vec, d: Vec): boolean => {
  const s = (p: Vec, q: Vec, r: Vec): number => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const d1 = s(a, b, c);
  const d2 = s(a, b, d);
  const d3 = s(c, d, a);
  const d4 = s(c, d, b);
  return d1 !== d2 && d3 !== d4;
};

/** Every check, worst first. */
export function analyze(rows: GFrame[]): Problem[] {
  const out: Problem[] = [];
  const push = (r: GFrame, kind: string, joint: string, value: number, note: string): void => {
    out.push({ frame: r.frame, stage: r.stage, time: r.time, kind, joint, value, note });
  };
  const len = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const p = rows[i - 1];
    // 1. bone length
    for (const [a, b] of BONES) {
      const now = len(r.j[a], r.j[b]);
      const was = len(p.j[a], p.j[b]);
      if (!Number.isFinite(now) || now < 1e-4) push(r, 'zero/NaN bone', `${String(a)}-${String(b)}`, now, 'a limb to zero length or NaN');
      else if (Math.abs(now - was) > 0.001) push(r, 'bone length', `${String(a)}-${String(b)}`, now - was, `${was.toFixed(3)} -> ${now.toFixed(3)} m`);
    }
    // 2. a joint's step relative to its parent
    for (const [a, b] of BONES) {
      const dc = { x: r.j[b].x - p.j[b].x, y: r.j[b].y - p.j[b].y };
      const dp = { x: r.j[a].x - p.j[a].x, y: r.j[a].y - p.j[a].y };
      const rel = Math.hypot(dc.x - dp.x, dc.y - dp.y);
      if (rel > 0.02 && Math.hypot(dp.x, dp.y) < Math.hypot(dc.x, dc.y)) push(r, 'joint pop', `${String(a)}->${String(b)}`, rel, `parent ${Math.hypot(dp.x, dp.y).toFixed(3)} m, child ${Math.hypot(dc.x, dc.y).toFixed(3)} m`);
    }
    // 3. an angle step
    for (const [key, a, b, c] of JOINTS) {
      const now = angleAt(r.j[a], r.j[b], r.j[c]);
      const was = angleAt(p.j[a], p.j[b], p.j[c]);
      const d = Math.abs(now - was);
      const inPlant = r.stage === 'run' && r.plantT > 0.55;
      if (d > 6 && !inPlant) push(r, 'angle step', key, d, `${was.toFixed(1)} -> ${now.toFixed(1)} deg`);
      if (d > 120) push(r, 'flip', key, d, `${was.toFixed(1)} -> ${now.toFixed(1)} deg in one frame`);
    }
    // 4. a limb through the torso or the other limb, and back within two frames
    const limbs: [string, Vec, Vec][] = [
      ['thighN', r.j.hipN, r.j.kneeN],
      ['shinN', r.j.kneeN, r.j.ankleN],
      ['thighF', r.j.hipF, r.j.kneeF],
      ['shinF', r.j.kneeF, r.j.ankleF],
      ['upperN', r.j.shoulderN, r.j.elbowN],
      ['foreN', r.j.elbowN, r.j.handN],
      ['upperF', r.j.shoulderF, r.j.elbowF],
      ['foreF', r.j.elbowF, r.j.handF],
    ];
    const segOf = (g: GFrame, name: string): [Vec, Vec] => {
      const side = name.endsWith('N') ? 'N' : 'F';
      const j = g.j;
      if (name.startsWith('thigh')) return [j[`hip${side}` as keyof Joints], j[`knee${side}` as keyof Joints]];
      if (name.startsWith('shin')) return [j[`knee${side}` as keyof Joints], j[`ankle${side}` as keyof Joints]];
      if (name.startsWith('upper')) return [j[`shoulder${side}` as keyof Joints], j[`elbow${side}` as keyof Joints]];
      return [j[`elbow${side}` as keyof Joints], j[`hand${side}` as keyof Joints]];
    };
    // a crossing that comes back within two frames: the limb is inside the
    // trunk (or the other limb) for one or two drawn frames only
    const transient = (name: string, other: string): boolean => {
      const [a, b] = segOf(r, name);
      const [c, d] = other === 'torso' ? [r.j.pelvis, r.j.chest] : segOf(r, other);
      if (!segX(a, b, c, d)) return false;
      const [pa, pb] = segOf(p, name);
      const [pc, pd] = other === 'torso' ? [p.j.pelvis, p.j.chest] : segOf(p, other);
      if (segX(pa, pb, pc, pd)) return false;
      const nx = rows[i + 1];
      if (!nx) return true;
      const [na, nb] = segOf(nx, name);
      const [nc, nd] = other === 'torso' ? [nx.j.pelvis, nx.j.chest] : segOf(nx, other);
      return !segX(na, nb, nc, nd);
    };
    for (const [name] of limbs) {
      if (transient(name, 'torso')) push(r, 'limb through the torso', name, 1, 'crosses the trunk for one frame');
    }
    for (let x = 0; x < limbs.length; x++) {
      for (let y = x + 1; y < limbs.length; y++) {
        const n1 = limbs[x][0];
        const n2 = limbs[y][0];
        if (n1.slice(-1) === n2.slice(-1)) continue;
        if (transient(n1, n2)) push(r, 'limbs cross', `${n1}/${n2}`, 1, 'the near and far limbs cross for one frame');
      }
    }
    // 6. the tip and the hands along the shaft
    // the tip's own step against the body's: a jump is the pole moving on the
    // athlete, not the athlete moving down the runway
    const tipStep = Math.hypot(r.tip.x - p.tip.x - (r.j.pelvis.x - p.j.pelvis.x), r.tip.y - p.tip.y - (r.j.pelvis.y - p.j.pelvis.y));
    if (tipStep > 0.05) push(r, 'tip jump', 'tip', tipStep, `${tipStep.toFixed(3)} m against the body`);
    const shaft = (g: GFrame): { d: Vec; o: Vec } => {
      const d = { x: g.tip.x - g.handTop!.x, y: g.tip.y - g.handTop!.y };
      const l = Math.hypot(d.x, d.y) || 1;
      return { d: { x: d.x / l, y: d.y / l }, o: g.handTop! };
    };
    if (r.handTop && p.handTop && r.handLow && p.handLow) {
      const s = shaft(r);
      const sp = shaft(p);
      const along = (h: Vec, o: Vec, d: Vec): number => (h.x - o.x) * d.x + (h.y - o.y) * d.y;
      const slideTop = Math.abs(along(r.handTop, s.o, s.d) - along(p.handTop, sp.o, sp.d));
      const slideLow = Math.abs(along(r.handLow, s.o, s.d) - along(p.handLow, sp.o, sp.d));
      const inSlide = r.stage === 'run' && r.plantT > 0.55;
      if (!inSlide && Math.max(slideTop, slideLow) > 0.002) push(r, 'hand slides on the shaft', slideTop > slideLow ? 'handTop' : 'handLow', Math.max(slideTop, slideLow), `${slideTop.toFixed(4)} / ${slideLow.toFixed(4)} m/frame`);
    }
  }
  // 5. the stage seams
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const p = rows[i - 1];
    if (r.stage === p.stage) continue;
    const jump = len(r.j.pelvis, p.j.pelvis);
    const v0 = i >= 2 ? len(p.j.pelvis, rows[i - 2].j.pelvis) : 0;
    const v1 = len(r.j.pelvis, p.j.pelvis);
    const speedJump = v0 > 1e-4 ? Math.abs(v1 - v0) / v0 : 0;
    if (jump > 0.02) push(r, 'seam position', `${p.stage}->${r.stage}`, jump, `the pelvis jumps ${jump.toFixed(3)} m`);
    if (speedJump > 0.25) push(r, 'seam speed', `${p.stage}->${r.stage}`, speedJump, `${v0.toFixed(4)} -> ${v1.toFixed(4)} m/frame (${(speedJump * 100).toFixed(0)}%)`);
  }
  out.sort((a, b) => b.value - a.value);
  return out;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const rows = readVault();
  const probs = analyze(rows);
  const stages = [...new Set(rows.map((r) => r.stage))];
  console.log(`=== W.178 GLITCHCHECK: ${rows.length} drawn frames at 60 Hz, stages ${stages.join(' ')} ===`);
  const byKind = new Map<string, number>();
  for (const p of probs) byKind.set(p.kind, (byKind.get(p.kind) ?? 0) + 1);
  for (const [k, n] of [...byKind].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${k}`);
  console.log('\n  the worst ten:');
  for (const p of probs.slice(0, 10)) {
    console.log(`  f${String(p.frame).padStart(5)} ${p.stage.padEnd(5)} t${p.time.toFixed(2)}  ${p.kind.padEnd(24)} ${p.joint.padEnd(22)} ${p.value.toFixed(4)}  ${p.note}`);
  }
  console.log(`\n=== W178GLITCH ${probs.length === 0 ? 'PASS' : `FAIL: ${probs.length} problem(s)`} ===`);
  process.exit(probs.length === 0 ? 0 : 1);
}
