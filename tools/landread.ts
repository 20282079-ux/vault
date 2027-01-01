// W.113: ONE INSTRUMENT FOR THE AIR AND THE LAND.
//
// The seven gates used to walk their own copies of the drawn body: catchshape
// carried the renderer's previous-elbow + seam chain, settlecheck carried only
// the previous elbows (no seam, no elbow directions), and airarmcheck and
// fallarmcheck measured a body-frame bend. The same frame therefore read three
// different numbers (0.205 vs 0.147 m, 23.4 vs 58.6 deg, 0.462 vs 0.004 s).
//
// This file is the single source. It steps the canonical vault at the sim's own
// 1/240 s and DRAWS it exactly as the game does: one frame every four sim steps
// (60 Hz), through the renderer's own chain in src/render.ts — previous elbows,
// previous elbow directions, and the stage seam pose. Every number here is read
// off that drawn rig after every hint, contact, clamp and ease.
//
// The window is air 1.50 s -> land 1.20 s. Per drawn frame it records, for the
// near and far arm: shoulder, elbow and hand world positions, the hand's skin
// above the drawn mat top, the elbow's signed height against its shoulder, the
// interior arm bend, the elbow side of the shoulder->hand chord, the head centre
// and head skin above the mat, the worst bone travel and the worst joint turn.
// Every 0.10 s it records each hand's and elbow's world travel and the
// shoulder->hand direction change.
//
//   npx tsx tools/landread.ts
import { pathToFileURL } from 'node:url';
import { C, VaultSim, bodySegmentsOf, foamTopAt, type Frame, type Vec } from '../src/sim';
import { buildRig, L, LIMB, type Joints } from '../src/rig';

export const DT = 1 / 240;
/** the game draws one frame per four fixed sim steps */
export const DRAW_EVERY = 4;
export const FPS = 1 / (DT * DRAW_EVERY);
export const AIR_FROM = 0;
export const LAND_TO = 1.2;

type Chain = {
  n: Vec;
  f: Vec;
  dn?: Vec;
  df?: Vec;
  seam?: { stage: string; pose: Record<string, Vec>; root?: Vec; up?: Vec; fwd?: Vec; curl?: number };
};

export const dirOf = (to: Vec, from: Vec): Vec => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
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
] as const;
const angleAt = (a: Vec, b: Vec, c: Vec): number => {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const d = u.x * v.x + u.y * v.y;
  return (Math.acos(Math.max(-1, Math.min(1, d / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)))) * 180) / Math.PI;
};

const turnDeg = (a: number, b: number): number => {
  const d = Math.atan2(Math.sin(a - b), Math.cos(a - b));
  return (Math.abs(d) * 180) / Math.PI;
};

export type LandFrame = {
  /** the drawn frame's index (60 Hz) */
  frame: number;
  stage: 'air' | 'land' | 'pole';
  /** the stage's own clock: air phaseTime, land landT */
  t: number;
  /** absolute sim time */
  time: number;
  j: Joints;
  root: Vec;
  dent: number;
  up: Vec;
  fwd: Vec;
  curl: number;
  /** the drawn mat top under each hand (foam + dent) */
  surfN: number;
  surfF: number;
  /** how far each hand's SKIN sits above the mat top (negative = through it) */
  handAboveN: number;
  handAboveF: number;
  /** how far each hand's CENTRE sits above the mat top (the old measure) */
  handCenterN: number;
  handCenterF: number;
  /** the drawn mat top under each elbow */
  elbowSurfN: number;
  elbowSurfF: number;
  /** how far each hand sits in front of the chest's forward line */
  chestN: number;
  chestF: number;
  /** the hand-head distance for each arm */
  handHeadN: number;
  handHeadF: number;
  /** the lowest drawn capsule skin against the mat's drawn top */
  lowSkin: number;
  lowSkinK: string;
  /** the sim's own hand targets (before the rig's seat/clamp) */
  targetN: Vec | undefined;
  targetF: Vec | undefined;
  /** how far each elbow is above its own shoulder (+ = above, - = below) */
  elbowAboveN: number;
  elbowAboveF: number;
  /** the interior elbow bend, degrees */
  bendN: number;
  bendF: number;
  /** the elbow's side of the shoulder->hand chord: +1 / -1 */
  sideN: number;
  sideF: number;
  /** the head centre and its skin above the drawn mat top */
  headSkin: number;
  /** the hand pair's separation */
  handGap: number;
  /** the worst bone LENGTH CHANGE in this drawn frame, metres, and its bone */
  boneTravel: number;
  boneTravelK: string;
  /** the worst joint ANGLE step in this drawn frame, degrees, and its joint */
  jointTurn: number;
  jointTurnK: string;
  /** every bone's drawn length, metres */
  boneLens: Record<string, number>;
  /** every joint's interior angle, degrees */
  jointAngles: Record<string, number>;
  /** the upper arm's world direction change, shoulder->elbow, degrees */
  /** the sim's frame this row was drawn from (for the stills) */
  frameData: import('../src/sim').Frame;
  upperArmStepN: number;
  upperArmStepF: number;
  /** world travel over the last 0.10 s (6 drawn frames) */
  travelHandN: number;
  travelHandF: number;
  travelElbowN: number;
  travelElbowF: number;
  /** shoulder->hand direction change over the last 0.10 s, degrees */
  armDirN: number;
  armDirF: number;
};

const bendOf = (s: Vec, e: Vec, h: Vec): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return (Math.acos(c) * 180) / Math.PI;
};
const sideOf = (s: Vec, e: Vec, h: Vec): number =>
  Math.sign((h.x - s.x) * (e.y - s.y) - (h.y - s.y) * (e.x - s.x)) || 1;

/** Build the canonical vault and draw it at the game's 60 Hz through the
 *  renderer's exact chain. The returned rows are the aired and landed frames
 *  from air 1.50 s to land 1.20 s. */
export function readLand(every: number = DRAW_EVERY, includePole: boolean = false): LandFrame[] {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let steps = 0;
  let prev: Chain | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: Vec; up: Vec; fwd: Vec; curl: number } | undefined;
    const landKneeState = { t: -1, prevN: null as number | null, prevF: null as number | null, kneeN: 0, kneeF: 0 };
  let prevJoints: Record<string, Vec> | undefined;
  let seamRef: Chain['seam'];
  const rows: LandFrame[] = [];
  let prevRow: LandFrame | undefined;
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
    if (steps % every !== 0) continue;
    const f: Frame = sim.frame();
    if (f.stage === 'run' && prevStage !== 'run') {
      prev = undefined;
      prevStage = 'run';
      prevFrame = undefined;
      prevJoints = undefined;
      seamRef = undefined;
    }
    if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) {
      seamRef = {
        stage: prevStage,
        pose: prevJoints,
        root: prevFrame.root,
        up: prevFrame.up,
        fwd: prevFrame.fwd,
        curl: prevFrame.curl,
      };
    }
    prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
    prevStage = f.stage;
    // W.168: readLand DRAWS this vault, so it owns the landing cap's state and
    // passes the SAME object every frame. (It used to build a fresh prevArms
    // each frame, so the cap's state was born new every frame and never ran.)
    const rig = buildRig(
      f,
      prev
        ? { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df, seam: seamRef, landKnee: landKneeState }
        : seamRef
          ? { n: f.root, f: f.root, dn: undefined, df: undefined, seam: seamRef, landKnee: landKneeState }
          : undefined,
    );
    const rb = (rig.jBase ?? rig.j) as unknown as Record<string, Vec>; // W.473: state = base pose
    prevJoints = rb;
    prev = {
      n: rb.elbowN,
      f: rb.elbowF,
      dn: dirOf(rb.elbowN, rb.shoulderN),
      df: dirOf(rb.elbowF, rb.shoulderF),
    };
    const stage = f.stage === 'air' || f.stage === 'land' || (includePole && f.stage === 'pole') ? f.stage : undefined;
    if (!stage) continue;
    const t = stage === 'air' || stage === 'pole' ? f.phaseTime : sim.landT;
    // W.357: the air's first drawn row is the 60 Hz grid row right after the
    // pole's last drawn row. On bar 5.50 that row lands a few ms before air
    // phase 0 (-0.0043), so the old t >= 0 filter dropped it and the drawn
    // seam spanned two frames. Keep it: the seam is always one frame.
    if (stage === 'air' && t < AIR_FROM - 0.03) continue;
    if (stage === 'land' && t > LAND_TO + 1e-9) continue;
    const j = rig.j;
    const surfN = foamTopAt(j.handN.x, f.matDent, f.root.x);
    const surfF = foamTopAt(j.handF.x, f.matDent, f.root.x);
    const elbowSurfN = foamTopAt(j.elbowN.x, f.matDent, f.root.x);
    const elbowSurfF = foamTopAt(j.elbowF.x, f.matDent, f.root.x);
    let lowSkin = Infinity;
    let lowSkinK = '';
    for (const sg of bodySegmentsOf(rig)) {
      const a = sg.a.y - sg.ra - foamTopAt(sg.a.x, f.matDent, f.root.x);
      const b = sg.b.y - sg.rb - foamTopAt(sg.b.x, f.matDent, f.root.x);
      if (a < lowSkin) {
        lowSkin = a;
        lowSkinK = sg.key;
      }
      if (b < lowSkin) {
        lowSkin = b;
        lowSkinK = sg.key;
      }
    }
    let boneTravel = 0;
    let boneTravelK = '';
    let jointTurn = 0;
    let jointTurnK = '';
    const boneLens: Record<string, number> = {};
    for (const [a, b] of BONES) boneLens[`${String(a)}-${String(b)}`] = Math.hypot(j[b].x - j[a].x, j[b].y - j[a].y);
    const jointAngles: Record<string, number> = {};
    for (const [key, a, b, c] of JOINTS) jointAngles[key] = angleAt(j[a], j[b], j[c]);
    let upperArmStepN = 0;
    let upperArmStepF = 0;
    // W.119o: step only between two frames of the SAME phase. The phase change
    // is the seam, owned by the separate seam check; comparing air with land
    // here invented the 26.8 deg the angles never showed.
    if (prevRow && prevRow.stage === stage) {
      const p = prevRow.j;
      for (const [a, b] of BONES) {
        const len = Math.hypot(j[b].x - j[a].x, j[b].y - j[a].y);
        const plen = Math.hypot(p[b].x - p[a].x, p[b].y - p[a].y);
        const d = Math.abs(len - plen);
        if (d > boneTravel) {
          boneTravel = d;
          boneTravelK = `${String(a)}-${String(b)}`;
        }
      }
      for (const [key, a, b, c] of JOINTS) {
        const now = angleAt(j[a], j[b], j[c]);
        const was = angleAt(p[a], p[b], p[c]);
        const dv = Math.abs(now - was);
        if (dv > jointTurn) {
          jointTurn = dv;
          jointTurnK = key;
        }
      }
      upperArmStepN = turnDeg(
        Math.atan2(j.elbowN.y - j.shoulderN.y, j.elbowN.x - j.shoulderN.x),
        Math.atan2(p.elbowN.y - p.shoulderN.y, p.elbowN.x - p.shoulderN.x),
      );
      upperArmStepF = turnDeg(
        Math.atan2(j.elbowF.y - j.shoulderF.y, j.elbowF.x - j.shoulderF.x),
        Math.atan2(p.elbowF.y - p.shoulderF.y, p.elbowF.x - p.shoulderF.x),
      );
    }
    const row: LandFrame = {
      frameData: f,
      frame,
      stage,
      t,
      time: f.time,
      j,
      root: f.root,
      dent: f.matDent,
      up: f.up,
      fwd: f.fwd,
      curl: f.curl,
      surfN,
      surfF,
      handAboveN: j.handN.y - LIMB.hand - surfN,
      handAboveF: j.handF.y - LIMB.hand - surfF,
      handCenterN: j.handN.y - surfN,
      handCenterF: j.handF.y - surfF,
      elbowSurfN,
      elbowSurfF,
      chestN: (j.handN.x - j.chest.x) * f.fwd.x + (j.handN.y - j.chest.y) * f.fwd.y,
      chestF: (j.handF.x - j.chest.x) * f.fwd.x + (j.handF.y - j.chest.y) * f.fwd.y,
      handHeadN: Math.hypot(j.handN.x - j.head.x, j.handN.y - j.head.y),
      handHeadF: Math.hypot(j.handF.x - j.head.x, j.handF.y - j.head.y),
      lowSkin,
      lowSkinK,
      targetN: f.handFreeNear,
      targetF: f.handFreeFar,
      elbowAboveN: j.elbowN.y - j.shoulderN.y,
      elbowAboveF: j.elbowF.y - j.shoulderF.y,
      bendN: bendOf(j.shoulderN, j.elbowN, j.handN),
      bendF: bendOf(j.shoulderF, j.elbowF, j.handF),
      sideN: sideOf(j.shoulderN, j.elbowN, j.handN),
      sideF: sideOf(j.shoulderF, j.elbowF, j.handF),
      headSkin: j.head.y - L.headR - foamTopAt(j.head.x, f.matDent, f.root.x),
      handGap: Math.hypot(j.handN.x - j.handF.x, j.handN.y - j.handF.y),
      boneTravel,
      boneTravelK,
      jointTurn,
      jointTurnK,
      boneLens,
      jointAngles,
      upperArmStepN,
      upperArmStepF,
      travelHandN: 0,
      travelHandF: 0,
      travelElbowN: 0,
      travelElbowF: 0,
      armDirN: 0,
      armDirF: 0,
    };
    if (prevRow && prevRow.frame === frame - 1) {
      row.travelHandN = Math.hypot(j.handN.x - prevRow.j.handN.x, j.handN.y - prevRow.j.handN.y);
      row.travelHandF = Math.hypot(j.handF.x - prevRow.j.handF.x, j.handF.y - prevRow.j.handF.y);
      row.travelElbowN = Math.hypot(j.elbowN.x - prevRow.j.elbowN.x, j.elbowN.y - prevRow.j.elbowN.y);
      row.travelElbowF = Math.hypot(j.elbowF.x - prevRow.j.elbowF.x, j.elbowF.y - prevRow.j.elbowF.y);
      row.armDirN = turnDeg(
        Math.atan2(j.handN.y - j.shoulderN.y, j.handN.x - j.shoulderN.x),
        Math.atan2(prevRow.j.handN.y - prevRow.j.shoulderN.y, prevRow.j.handN.x - prevRow.j.shoulderN.x),
      );
      row.armDirF = turnDeg(
        Math.atan2(j.handF.y - j.shoulderF.y, j.handF.x - j.shoulderF.x),
        Math.atan2(prevRow.j.handF.y - prevRow.j.shoulderF.y, prevRow.j.handF.x - prevRow.j.shoulderF.x),
      );
    }
    // the per-0.10 s world travel (six drawn frames) replaces the one-frame
    // travel at every sixth row's print; keep both, the gates use the frames
    const back = rows.length >= 6 ? rows[rows.length - 6] : undefined;
    if (back) {
      row.travelHandN = Math.hypot(j.handN.x - back.j.handN.x, j.handN.y - back.j.handN.y);
      row.travelHandF = Math.hypot(j.handF.x - back.j.handF.x, j.handF.y - back.j.handF.y);
      row.travelElbowN = Math.hypot(j.elbowN.x - back.j.elbowN.x, j.elbowN.y - back.j.elbowN.y);
      row.travelElbowF = Math.hypot(j.elbowF.x - back.j.elbowF.x, j.elbowF.y - back.j.elbowF.y);
      row.armDirN = turnDeg(
        Math.atan2(j.handN.y - j.shoulderN.y, j.handN.x - j.shoulderN.x),
        Math.atan2(back.j.handN.y - back.j.shoulderN.y, back.j.handN.x - back.j.shoulderN.x),
      );
      row.armDirF = turnDeg(
        Math.atan2(j.handF.y - j.shoulderF.y, j.handF.x - j.shoulderF.x),
        Math.atan2(back.j.handF.y - back.j.shoulderF.y, back.j.handF.x - back.j.shoulderF.x),
      );
    }
    rows.push(row);
    prevRow = row;
    frame++;
  }
  return rows;
}

export type Summary = {
  airFrames: number;
  landFrames: number;
  /** worst per-frame joint turn on the air drawn frames (not the seam) */
  airTurn: { deg: number; bone: string; at: number };
  /** worst upper-arm step on the air drawn frames (not the seam) */
  airStep: { deg: number; arm: string; at: number };
  /** the air -> land seam's joint turn and upper-arm step, degrees */
  seam: { deg: number; bone: string; at: number };
  seamStep: { deg: number; arm: string; at: number };
  /** the smallest hand pair separation in the air and the seam */
  handGap: { m: number; at: number };
  /** the land's worst per-frame bone travel and joint turn */
  landTravel: { m: number; bone: string; at: number };
  landTurn: { deg: number; bone: string; at: number };
  landTurnLate: { deg: number; bone: string; at: number };
  /** the near/far bend minimum in land 0.10-0.45, each at its own frame */
  bend: { n: number; nAt: number; f: number; fAt: number };
  /** the head's skin minimum above the mat, and the hand-head minimum in the air */
  headSkinMin: { m: number; at: number };
};

export const summarize = (rows: LandFrame[]): Summary => {
  const air = rows.filter((r) => r.stage === 'air');
  const land = rows.filter((r) => r.stage === 'land');
  const seamIdx = rows.findIndex((r) => r.stage === 'land');
  const seamRow = seamIdx > 0 ? rows[seamIdx] : undefined;
  let airTurn = { deg: 0, bone: '', at: 0 };
  let airStep = { deg: 0, arm: '', at: 0 };
  for (const r of air) {
    if (r.jointTurn > airTurn.deg) airTurn = { deg: r.jointTurn, bone: r.jointTurnK, at: r.t };
    if (r.upperArmStepN > airStep.deg) airStep = { deg: r.upperArmStepN, arm: 'near', at: r.t };
    if (r.upperArmStepF > airStep.deg) airStep = { deg: r.upperArmStepF, arm: 'far', at: r.t };
  }
  const seam = seamRow ? { deg: seamRow.jointTurn, bone: seamRow.jointTurnK, at: seamRow.t } : { deg: 0, bone: '', at: 0 };
  const seamStep = seamRow
    ? seamRow.upperArmStepN >= seamRow.upperArmStepF
      ? { deg: seamRow.upperArmStepN, arm: 'near', at: seamRow.t }
      : { deg: seamRow.upperArmStepF, arm: 'far', at: seamRow.t }
    : { deg: 0, arm: '', at: 0 };
  let handGap = { m: 9, at: 0 };
  for (const r of rows) {
    if (r.stage === 'air' || r === seamRow) {
      if (r.handGap < handGap.m) handGap = { m: r.handGap, at: r.t };
    }
  }
  let landTravel = { m: 0, bone: '', at: 0 };
  let landTurn = { deg: 0, bone: '', at: 0 };
  // W.141: the owner's arrival bound is 6 deg a frame over 0..0.35; 3 after.
  let landTurnLate = { deg: 0, bone: '', at: 0 };
  for (const r of land) {
    if (r.boneTravel > landTravel.m) landTravel = { m: r.boneTravel, bone: r.boneTravelK, at: r.t };
    if (r.jointTurn > landTurn.deg) landTurn = { deg: r.jointTurn, bone: r.jointTurnK, at: r.t };
    if (r.t >= 0.35 && r.jointTurn > landTurnLate.deg) landTurnLate = { deg: r.jointTurn, bone: r.jointTurnK, at: r.t };
  }
  const win = land.filter((r) => r.t >= 0.1 - 1e-9 && r.t <= 0.45 + 1e-9);
  const bend = win.reduce(
    (m, r) => ({
      n: Math.min(m.n, r.bendN),
      nAt: r.bendN < m.n ? r.t : m.nAt,
      f: Math.min(m.f, r.bendF),
      fAt: r.bendF < m.f ? r.t : m.fAt,
    }),
    { n: 180, nAt: 0, f: 180, fAt: 0 },
  );
  const headSkinMin = land.reduce(
    (m, r) => (r.headSkin < m.m ? { m: r.headSkin, at: r.t } : m),
    { m: 9, at: 0 },
  );
  return {
    airFrames: air.length,
    landFrames: land.length,
    airTurn,
    airStep,
    seam,
    seamStep,
    handGap,
    landTravel,
    landTurn,
    landTurnLate,
    bend,
    headSkinMin,
  };
};

/** Print the whole instrument. Other tools call readLand()/summarize() and do
 *  not print this table. */
export function printLand(read = readLand()): void {
  const f3 = (n: number): string => (n >= 0 ? ' ' : '') + n.toFixed(3);
  console.log('=== LANDREAD W.113: the drawn rig at the game\'s 60 Hz (air 1.50 -> land 1.20) ===');
  console.log('one frame per four 1/240 s sim steps, through the renderer\'s own previous-elbow + seam chain');
  console.log('');
  console.log('  frame stage    t     shoulderN x/y    elbowN x/y     handN x/y   | shoulderF ... handF | hNskin hFskin elN-sh elF-sh bendN bendF sideN sideF | head x/y skin | bone m (bone) turn deg (bone)');
  for (const r of read) {
    const j = r.j;
    console.log(
      `  ${String(r.frame).padStart(5)} ${r.stage.padEnd(5)} ${r.t.toFixed(3)}  ` +
        `(${f3(j.shoulderN.x)},${f3(j.shoulderN.y)}) (${f3(j.elbowN.x)},${f3(j.elbowN.y)}) (${f3(j.handN.x)},${f3(j.handN.y)})  ` +
        `(${f3(j.shoulderF.x)},${f3(j.shoulderF.y)}) (${f3(j.elbowF.x)},${f3(j.elbowF.y)}) (${f3(j.handF.x)},${f3(j.handF.y)})  ` +
        `${f3(r.handAboveN)} ${f3(r.handAboveF)} ${f3(r.elbowAboveN)} ${f3(r.elbowAboveF)} ${r.bendN.toFixed(1)} ${r.bendF.toFixed(1)} ` +
        `${r.sideN > 0 ? '+' : '-'}${r.sideF > 0 ? '+' : '-'}  ` +
        `(${f3(j.head.x)},${f3(j.head.y)}) ${f3(r.headSkin)}  ` +
        `tgt(${r.targetN ? f3(r.targetN.x) + ',' + f3(r.targetN.y) : '---'}) ` +
        `${r.boneTravel.toFixed(3)} ${r.boneTravelK} ${r.jointTurn.toFixed(1)} ${r.jointTurnK}`,
    );
  }
  console.log('');
  console.log('per 0.10 s (six drawn frames): world travel of each hand and elbow, and the shoulder->hand direction change');
  console.log('  t      handN   handF   elbowN  elbowF  dirN deg  dirF deg');
  for (let i = 5; i < read.length; i += 6) {
    const r = read[i];
    console.log(
      `  ${r.t.toFixed(3)}  ${r.travelHandN.toFixed(3)}  ${r.travelHandF.toFixed(3)}  ${r.travelElbowN.toFixed(3)}  ${r.travelElbowF.toFixed(3)}  ` +
        `${r.armDirN.toFixed(1).padStart(7)}  ${r.armDirF.toFixed(1).padStart(7)}`,
    );
  }
  // W.119d: the owner's check of the rest path, both hands.
  console.log('');
  console.log('rest path: t  shoulderN.y handN.y chordN sideN | shoulderF.y handF.y chordF sideF');
  for (const tt of [0.1, 0.6, 0.9, 1.2]) {
    const r = read.filter((q) => q.stage === 'land').reduce((a, b) => (Math.abs(b.t - tt) < Math.abs(a.t - tt) ? b : a));
    const cn = Math.hypot(r.j.handN.x - r.j.shoulderN.x, r.j.handN.y - r.j.shoulderN.y);
    const cf = Math.hypot(r.j.handF.x - r.j.shoulderF.x, r.j.handF.y - r.j.shoulderF.y);
    console.log(`  ${r.t.toFixed(2)}  ${r.j.shoulderN.y.toFixed(3)} ${r.j.handN.y.toFixed(3)} ${cn.toFixed(3)} ${r.sideN > 0 ? '+' : '-'} | ${r.j.shoulderF.y.toFixed(3)} ${r.j.handF.y.toFixed(3)} ${cf.toFixed(3)} ${r.sideF > 0 ? '+' : '-'}`);
  }
  const last = read.filter((q) => q.stage === 'land').slice(-1)[0];
  if (last) console.log(`  final near x ${last.j.handN.x.toFixed(3)} chord ${Math.hypot(last.j.handN.x - last.j.shoulderN.x, last.j.handN.y - last.j.shoulderN.y).toFixed(3)} | far x ${last.j.handF.x.toFixed(3)} chord ${Math.hypot(last.j.handF.x - last.j.shoulderF.x, last.j.handF.y - last.j.shoulderF.y).toFixed(3)}`);
  const s = summarize(read);
  console.log('');
  console.log(
    `air: ${s.airFrames} frames, worst joint turn ${s.airTurn.deg.toFixed(1)} deg (${s.airTurn.bone} at air ${s.airTurn.at.toFixed(3)}); ` +
      `worst upper-arm step ${s.airStep.deg.toFixed(1)} deg (${s.airStep.arm} at air ${s.airStep.at.toFixed(3)}); ` +
      `seam upper-arm step ${s.seamStep.deg.toFixed(1)} deg (${s.seamStep.arm} at land ${s.seamStep.at.toFixed(3)}); ` +
      `nearest hands ${s.handGap.m.toFixed(3)} m (at ${s.handGap.at.toFixed(3)})`,
  );
  console.log(
    `land: ${s.landFrames} frames, worst bone LENGTH CHANGE ${s.landTravel.m.toFixed(4)} m (${s.landTravel.bone} at land ${s.landTravel.at.toFixed(3)}); ` +
      `worst joint ANGLE step ${s.landTurn.deg.toFixed(1)} deg (${s.landTurn.bone} at land ${s.landTurn.at.toFixed(3)})`,
  );
  console.log(
          `land 0.10-0.45: near bend min ${s.bend.n.toFixed(1)} deg (at ${s.bend.nAt.toFixed(3)}) / far ${s.bend.f.toFixed(1)} deg (at ${s.bend.fAt.toFixed(3)}); ` +
      `head skin min above the mat ${s.headSkinMin.m.toFixed(3)} m (at land ${s.headSkinMin.at.toFixed(3)})`,
  );
}

const isMain = (() => {
  try {
    return !!process.argv[1] && pathToFileURL(process.argv[1]).href === new URL(import.meta.url).href;
  } catch {
    return false;
  }
})();
if (isMain) printLand();
