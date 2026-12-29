// W.308: THE DRAWN-ANIMATION AUDIT.
//
// Reads the chain the player actually sees (rend.prevJoints after
// Renderer.draw, 60 Hz, simulated at 1/240 s) on 4.60, 4.90, 5.50 and 6.00 in
// every stage (run, pole, air, land) and measures visible faults against real
// pole vault:
//
//   overlap    a limb drawn through the head, the hands through the head, or a
//              limb through the trunk capsule (penetration depth in m)
//   handhead   the nearest hand centre to the head centre (head radius 0.112)
//   skate      a planted foot that slides along the track (drawn ball drift
//              while the sole is on the track) and a sole under the track
//   split      the two ankles' separation in the air
//   pops       the W.179 classifier (w178glitch) run on the renderer chain
//   seams      a stage seam where the drawn pelvis jumps or changes speed
//
// Pixels are the game camera's own scale for the 1280x760 reference window.
//
//   tsx tools/drawnaudit.ts [--json]
import { createCanvas } from '@napi-rs/canvas';
import { C, SHOE_SOLE, VaultSim, type Frame, type Vec } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { Camera as GameCamera, type Viewport } from '../src/camera';
import { LIMB, L, resetDrawLimit, type Joints } from '../src/rig';
import { analyze, type GFrame } from './w178glitch';

const BARS = [4.6, 4.9, 5.5, 6.0];
const W = 1280, H = 760;
const ON_TRACK = 0.02;
const SOLE = SHOE_SOLE;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };

type V = { x: number; y: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
const len = (a: V): number => Math.hypot(a.x, a.y);
/** distance from p to segment a-b, and the parameter u (0 at a, 1 at b) */
const segDU = (p: V, a: V, b: V): { d: number; u: number } => {
  const ab = sub(b, a);
  const ap = sub(p, a);
  const l2 = dot(ab, ab) || 1e-12;
  const u = Math.max(0, Math.min(1, dot(ap, ab) / l2));
  return { d: len(sub(ap, { x: ab.x * u, y: ab.y * u })), u };
};
const lerpR = (r: readonly [number, number], u: number): number => r[0] + (r[1] - r[0]) * u;

type Row = {
  frame: number;
  stage: string;
  time: number;
  pt: number;
  j: Joints;
  jRaw: Record<string, Vec>;
  scale: number;
  f: Frame;
};

function readBar(bar: number): Row[] {
  C.BAR_H = bar;
  resetDrawLimit();
  const canvas = createCanvas(W, H);
  const rend = new Renderer(canvas as any);
  rend.W = W;
  rend.H = H;
  rend.dpr = 1;
  const sim = new VaultSim() as any;
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swung = false, turned = false, k = 0, frame = 0;
  const gcam = new GameCamera();
  const view: Viewport = { W, H };
  const out: Row[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    k++;
    if (sim.stage === 'done') break;
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    if (out.length === 0) gcam.cut(sim, f, view);
    gcam.update(1 / 60, sim, f, view);
    const fCopy: Frame = deepClone(f);
    rend.draw(f, { x: gcam.x, y: gcam.y, scale: gcam.scale, shake: 0 }, extras);
    const jRaw = deepClone((rend as any).prevJoints) as Record<string, Vec>;
    out.push({ frame: frame++, stage: f.stage, time: f.time, pt: f.phaseTime, j: jRaw as unknown as Joints, jRaw, scale: gcam.scale, f: fCopy });
  }
  return out;
}
const deepClone = <T,>(o: T): T =>
  Array.isArray(o)
    ? (o.map(deepClone) as unknown as T)
    : o && typeof o === 'object'
      ? (Object.fromEntries(Object.entries(o as Record<string, unknown>).map(([kk, v]) => [kk, typeof v === 'function' ? v : deepClone(v)])) as T)
      : o;

type Cat = {
  name: string;
  worst: number;
  worstLabel: string;
  frames: number; // distinct frames over 0.01 m (or the cat's own threshold)
  span: string;
  bars: Record<string, { worst: number; frames: number; at: string }>;
  perFrame: Map<string, number>;
};
const mkCat = (name: string): Cat => ({ name, worst: 0, worstLabel: '', frames: 0, span: '', bars: {}, perFrame: new Map() });

const cats: Record<string, Cat> = {
  headArm: mkCat('head through an arm (penetration m)'),
  headHand: mkCat('hand into the head (penetration m)'),
  headTorso: mkCat('head into the trunk (penetration m)'),
  armTorso: mkCat('arm through the trunk (penetration m)'),
  legTorso: mkCat('leg through the trunk (penetration m)'),
  skate: mkCat('planted drawn ball drift (m)'),
  under: mkCat('drawn sole under the track (m)'),
  split: mkCat('ankle separation in the air (m)'),
  handhead: mkCat('nearest hand centre to the head centre (m, small is bad)'),
  armRel: mkCat('drawn arm joint step against the chest (m per frame)'),
  legRel: mkCat('drawn leg joint step against the pelvis (m per frame)'),
  neckStep: mkCat('drawn neck interior angle step (deg per frame)'),
  elbowStep: mkCat('drawn elbow interior angle step (deg per frame)'),
};

const report: Record<string, unknown> = {};
const jsonOut = process.argv.includes('--json');

for (const bar of BARS) {
  const rows = readBar(bar);
  const key = bar.toFixed(2);
  const note = (c: Cat, depth: number, r: Row, label: string, counted = depth > 0): void => {
    if (!counted && depth <= 0) return;
    const fk = `${key}:${r.frame}`;
    const prev = c.perFrame.get(fk) ?? 0;
    if (counted && depth > prev) c.perFrame.set(fk, depth);
    const b = c.bars[key] ?? { worst: 0, frames: 0, at: '' };
    if (depth > b.worst) { b.worst = depth; b.at = `f${r.frame} ${r.stage} ${r.pt.toFixed(3)} ${label} (${(depth * r.scale).toFixed(0)} px @ ${r.scale.toFixed(0)} px/m)`; }
    c.bars[key] = b;
    if (depth > c.worst) { c.worst = depth; c.worstLabel = `bar ${key} f${r.frame} ${r.stage} ${r.pt.toFixed(3)} ${label} (${(depth * r.scale).toFixed(0)} px)`; }
  };
  // ---- per-frame drawn steps relative to the body, and interior angle steps
  {
    const angAt = (a: V, b: V, c: V): number => {
      const u = sub(a, b), v = sub(c, b);
      return (Math.acos(Math.max(-1, Math.min(1, dot(u, v) / ((len(u) * len(v)) || 1)))) * 180) / Math.PI;
    };
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], p = rows[i - 1];
      const armJ: [string, keyof Joints][] = [['shoulderN', 'shoulderN'], ['shoulderF', 'shoulderF'], ['elbowN', 'elbowN'], ['elbowF', 'elbowF'], ['handN', 'handN'], ['handF', 'handF']];
      let armMax = 0, armWhat = '';
      for (const [nm, kk] of armJ) {
        const d = len(sub(sub(r.j[kk], r.j.chest), sub(p.j[kk], p.j.chest)));
        if (d > armMax) { armMax = d; armWhat = nm; }
      }
      const legJ: [string, keyof Joints][] = [['kneeN', 'kneeN'], ['kneeF', 'kneeF'], ['ankleN', 'ankleN'], ['ankleF', 'ankleF'], ['toeN', 'toeN'], ['toeF', 'toeF']];
      let legMax = 0, legWhat = '';
      for (const [nm, kk] of legJ) {
        const d = len(sub(sub(r.j[kk], r.j.pelvis), sub(p.j[kk], p.j.pelvis)));
        if (d > legMax) { legMax = d; legWhat = nm; }
      }
      const nk = Math.abs(angAt(r.j.chest, r.j.neck, r.j.head) - angAt(p.j.chest, p.j.neck, p.j.head));
      const el = Math.max(Math.abs(angAt(r.j.shoulderN, r.j.elbowN, r.j.handN) - angAt(p.j.shoulderN, p.j.elbowN, p.j.handN)), Math.abs(angAt(r.j.shoulderF, r.j.elbowF, r.j.handF) - angAt(p.j.shoulderF, p.j.elbowF, p.j.handF)));
      // thresholds for the frame count: arms 0.10 m, legs 0.10 m, neck 10 deg, elbow 20 deg
      note(cats.armRel, armMax, r, `${armWhat} ${armMax.toFixed(3)} m rel chest`, armMax > 0.10);
      note(cats.legRel, legMax, r, `${legWhat} ${legMax.toFixed(3)} m rel pelvis`, legMax > 0.10);
      note(cats.neckStep, nk, r, `${nk.toFixed(1)} deg`, nk > 10);
      note(cats.elbowStep, el, r, `${el.toFixed(1)} deg`, el > 20);
    }
  }
  // ---- overlaps: head against arms / hands / trunk / neck
  for (const r of rows) {
    const j = r.j;
    const head = j.head;
    const arms: [string, V, V, readonly [number, number]][] = [
      ['upperN', j.shoulderN, j.elbowN, LIMB.upperArm],
      ['foreN', j.elbowN, j.handN, LIMB.foreArm],
      ['upperF', j.shoulderF, j.elbowF, LIMB.upperArm],
      ['foreF', j.elbowF, j.handF, LIMB.foreArm],
    ];
    for (const [nm, a, b, rad] of arms) {
      const { d, u } = segDU(head, a, b);
      const pen = L.headR + lerpR(rad, u) - d;
      note(cats.headArm, pen, r, `${nm} line d=${d.toFixed(3)} m`);
    }
    for (const [nm, h] of [['handN', j.handN], ['handF', j.handF]] as const) {
      const d = len(sub(h, head));
      note(cats.headHand, L.headR + LIMB.hand - d, r, `${nm} d=${d.toFixed(3)} m`);
    }
    const mid = { x: (j.shoulderN.x + j.shoulderF.x) / 2, y: (j.shoulderN.y + j.shoulderF.y) / 2 };
    for (const [nm, a, b, rad] of [
      ['torso', j.pelvis, j.chest, LIMB.torso],
      ['chestHead', j.chest, mid, LIMB.torso],
    ] as [string, V, V, readonly [number, number]][]) {
      const { d, u } = segDU(head, a, b);
      note(cats.headTorso, L.headR + lerpR(rad, u) - d, r, `${nm} d=${d.toFixed(3)} m`);
    }
    // arm through trunk
    for (const [nm, a, b, rad] of arms) {
      const s = segDU(j.pelvis, a, b), s2 = segDU(j.chest, a, b);
      // depth of the arm's centre line inside the trunk capsule along the arm's midpoint
      const midArm = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dT = Math.min(segDU(midArm, j.pelvis, j.chest).d, segDU(midArm, j.chest, mid).d);
      const armR = (lerpR(rad, 0) + lerpR(rad, 1)) / 2;
      note(cats.armTorso, 0.1 + armR - dT, r, `${nm} centre line in trunk d=${dT.toFixed(3)} m`);
      void s; void s2;
    }
    // leg through trunk
    for (const [nm, a, b, rad] of [
      ['thighN', j.hipN, j.kneeN, LIMB.thigh],
      ['shinN', j.kneeN, j.ankleN, LIMB.shin],
      ['thighF', j.hipF, j.kneeF, LIMB.thigh],
      ['shinF', j.kneeF, j.ankleF, LIMB.shin],
    ] as [string, V, V, readonly [number, number]][]) {
      const midLeg = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dT = Math.min(segDU(midLeg, j.pelvis, j.chest).d, segDU(midLeg, j.chest, mid).d);
      const legR = (lerpR(rad, 0) + lerpR(rad, 1)) / 2;
      note(cats.legTorso, 0.1 + legR - dT, r, `${nm} centre line in trunk d=${dT.toFixed(3)} m`);
    }
    // hand-head closeness (all stages, inform)
    {
      const hh = Math.min(len(sub(j.handN, head)), len(sub(j.handF, head)));
      const b = cats.handhead.bars[key] ?? { worst: Infinity, frames: 0, at: '' };
      if (hh < b.worst) b.worst = hh;
      cats.handhead.bars[key] = b;
      if (hh < cats.handhead.worst || cats.handhead.worst === 0) { cats.handhead.worst = hh; }
    }
  }
  // ---- run: planted drawn ball drift and sole under the track
  {
    const run = rows.filter((r) => r.stage === 'run');
    const scales = run.map((r) => r.scale);
    (cats.skate.bars as any)[key + '_scale'] = { worst: scales[0], frames: 0, at: `run cam ${scales[0].toFixed(1)} px/m` };
    const poleScales = rows.filter((r) => r.stage === 'pole').map((r) => r.scale);
    (cats.headArm.bars as any)[key + '_scale'] = { worst: poleScales[0], frames: 0, at: `pole cam ${poleScales[0].toFixed(1)} px/m` };
    // steady = last 3 s of the run approach (runT > 0.9 in runcheck); use time from the last 4.6 s
    const steady = run.filter((r) => r.time > run[run.length - 1].time - 4.6);
    for (const foot of ['N', 'F'] as const) {
      const y = steady.map((r) => Math.min(r.j[`ankle${foot}` as 'ankleN'].y, r.j[`toe${foot}` as 'toeN'].y) - SOLE);
      const x = steady.map((r) => r.j[`toe${foot}` as 'toeN'].x);
      let i = 0;
      while (i < steady.length) {
        if (y[i] > ON_TRACK) { i++; continue; }
        let k = i;
        let drift = 0, at = i;
        while (k + 1 < steady.length && y[k + 1] <= ON_TRACK) {
          k++;
          const d = Math.abs(x[k] - x[i]);
          if (d > drift) { drift = d; at = k; }
        }
        note(cats.skate, drift, steady[at], `${foot} contact f${steady[i].frame}..f${steady[k].frame} (${k - i + 1} fr), drift ${drift.toFixed(3)} m`);
        i = k + 1;
      }
      for (const r of steady) {
        const low = Math.min(r.j[`ankle${foot}` as 'ankleN'].y, r.j[`toe${foot}` as 'toeN'].y) - SOLE;
        note(cats.under, Math.max(0, -low), r, `${foot} sole ${low.toFixed(3)} m`);
      }
      // contact-frame count within 2 cm of the track (runcheck's drawn foot contact)
      (cats.skate.bars[key] as any).contactFrames = ((cats.skate.bars[key] as any).contactFrames ?? 0) + y.filter((v) => v <= ON_TRACK).length;
    }
  }
  // ---- air: ankle separation
  for (const r of rows.filter((x) => x.stage === 'air')) {
    const sep = len(sub(r.j.ankleN, r.j.ankleF));
    note(cats.split, sep, r, `ankles ${sep.toFixed(3)} m apart`);
  }
  // ---- pops + seams: w178glitch classifier on the renderer chain
  const gframes: GFrame[] = rows.map((r) => ({
    frame: r.frame, stage: r.stage, time: r.time, stageTime: r.pt, j: r.j, tip: r.f.tip,
    handTop: r.f.handTop, handLow: r.f.handLow, plantT: 0, f: r.f,
  }));
  const probs = analyze(gframes);
  report[`pops_${key}`] = probs;
  const byKind: Record<string, { n: number; worst: number; at: string }> = {};
  for (const p of probs) {
    const b = byKind[p.kind] ?? { n: 0, worst: 0, at: '' };
    b.n++;
    if (p.value > b.worst) { b.worst = p.value; b.at = `f${p.frame} ${p.stage} t${p.time.toFixed(2)} ${p.joint} ${p.note}`; }
    byKind[p.kind] = b;
  }
  report[`popsByKind_${key}`] = byKind;
  // seams: pelvis position / speed at the stage change
  for (let i = 1; i < rows.length; i++) {
    const p = rows[i - 1], r = rows[i];
    if (p.stage === r.stage) continue;
    const jump = len(sub(r.j.pelvis, p.j.pelvis));
    const v0 = i >= 2 ? len(sub(p.j.pelvis, rows[i - 2].j.pelvis)) : 0;
    const v1 = jump;
    const sp = v0 > 1e-4 ? Math.abs(v1 - v0) / v0 : 0;
    const sk = report['seams'] as any[] ?? [];
    sk.push({ bar: key, from: p.stage, to: r.stage, frame: r.frame, t: r.time, jump, v0, v1, speedJump: sp });
    report['seams'] = sk;
  }
  report[`rows_${key}`] = rows.length;
}

// ---- summarise categories
const sum: any[] = [];
for (const c of Object.values(cats)) {
  c.frames = c.perFrame.size;
  for (const [k, b] of Object.entries(c.bars)) {
    (b as any).frames = [...c.perFrame.keys()].filter((fk) => fk.startsWith(k + ':')).length;
  }
  sum.push({ name: c.name, worst: c.worst, worstLabel: c.worstLabel, frames: c.frames, bars: c.bars });
}
if (jsonOut) {
  console.log(JSON.stringify({ sum, seams: report['seams'], bars: Object.fromEntries(BARS.map((b) => [b.toFixed(2), { rows: report[`rows_${b.toFixed(2)}`], popsByKind: report[`popsByKind_${b.toFixed(2)}`] }])) }, null, 1));
} else {
  console.log('=== DRAWN AUDIT (renderer chain rend.prevJoints, 60 Hz, camera px at 1280x760) ===');
  for (const s of sum) {
    if (s.name.includes('scale')) continue;
    console.log(`\n## ${s.name}: worst ${s.worst.toFixed(4)}  (${s.worstLabel})  frames ${s.frames}`);
    for (const [k, b] of Object.entries(s.bars)) {
      if (k.includes('_')) continue;
      console.log(`   bar ${k}: worst ${(b as any).worst.toFixed(4)}  frames ${(b as any).frames}  ${(b as any).at}`);
    }
  }
  console.log('\n## seams');
  for (const s of (report['seams'] as any[])) console.log(`   bar ${s.bar} ${s.from}->${s.to} f${s.frame} t${s.t.toFixed(2)} pelvis jump ${s.jump.toFixed(4)} m speed ${s.v0.toFixed(4)}->${s.v1.toFixed(4)} (${(s.speedJump * 100).toFixed(0)}%)`);
  console.log('\n## pops on the renderer chain (w178glitch classifier)');
  for (const bar of BARS) {
    const key = bar.toFixed(2);
    const by = report[`popsByKind_${key}`] as Record<string, { n: number; worst: number; at: string }>;
    console.log(`   bar ${key}: ` + Object.entries(by).map(([k, v]) => `${k} ${v.n} (worst ${v.worst.toFixed(4)} @ ${v.at})`).join('; '));
  }
}
