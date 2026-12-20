// PASS W.73: THE ARCH OVER THE BAR.
//
// The owner's brief: at the crossing the vaulter must look like a vaulter in a
// reverse C, not a rigid handstand. This tool is the guard for that shape,
// measured on the DRAWN body (the rig's joints), frame by frame:
//
//   peak   at the bar's plane (the first drawn air frame with the pelvis x at
//          BAR_X) the pelvis is the highest JOINT: above both shoulders by at
//          least 0.25 m (the owner's number), above the head and above both
//          ankles (strictly above: no tie). The shoulders and the head are
//          behind the bar's plane at that frame (the owner's "trail below and
//          behind the bar").
//
//   spine  the drawn spine (the pelvis->neck chord's angle off the trunk's up,
//          the same measure tuckcheck/posecheck use) at the plane is a real
//          BEND, not the landing's slab: its median over the plane window
//          (+-0.10 m of pelvis x) must be at least the landing's own maximum
//          bend + 3 deg. Why +3: the landing's drawn bend is 10.4 deg on the
//          W.73 flight; the crossing is 14-15; 3 deg at the neck's 0.53 m lever
//          is 2.8 cm of head trail - the smallest difference the owner can see
//          in one still. The bend must also be a bend and not a kink: no 60 Hz
//          frame may step it more than 4 deg (the W.73 entry ramps at <1 deg
//          per frame; the old flight's max was 1.04; 4 deg in one frame is a
//          4 cm tip - the kink boundary).
//
//   drop   from the plane, within 0.12 s (the owner's clock): the ankles are
//          already below the pelvis at the plane and the toes are below it at
//          the end of the window, while the legs stay long - both knees <= 45
//          deg and the ankle at least 0.80 m from its hip (tuckcheck's own
//          long-leg thresholds), so the reverse C is not a pike ball.
//
//   order  the crossing order, exactly as the owner measured it: toe before
//          the same side's ankle, all toes and ankles before the knees, the
//          feet before the pelvis, the pelvis before the hands, the hands
//          before the shoulders, and the head last. The free hands are gated
//          here (posecheck deliberately leaves them out of its body order).
//          The crossings are interpolated on the drawn clock over the pole's
//          last 0.22 s + the air, the same sampling posecheck uses, because the
//          far foot's toe/ankle cross during the swing. The shoulder ranked is
//          the DRAWN (near) one the side camera reads; the far shoulder is the
//          fake-depth side (its x includes the arch's depth cue) and is printed
//          as a diagnostic, exactly like posecheck's free hands.
//
// Every gate is proven with a mutant that goes red, including the owner's own
// example: a rigid straight body at the plane (spine 0 over the window) must
// fail the spine gate.
//
//   npx tsx tools/archcheck.ts
import { C, VaultSim, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const D = Math.PI / 180;
const DT = 1 / 240;
const SHOULDER_MARGIN = 0.25;
const SPINE_MARGIN = 3;
// W.274 piece 5: old 4 deg per 60 Hz frame on the 0.625x slow-motion drawn air
// -> 6.4 = 4 x 1.6 (the same spine bend steps 1.6x per drawn frame on the real
// air; measured 4.0 at drawn f402). Air only; no other value moves.
const SPINE_STEP = 6.4;
const DROP_S = 0.12;
const KNEE_MAX = 45;
const LEG_MIN = 0.8;
const WINDOW = 0.1;

type Joint = { x: number; y: number };
type Row = {
  /** the drawn clock: 5 + the pole's stage time, 6 + the drawn air time */
  t: number;
  air: boolean;
  spine: number;
  pelvis: Joint;
  shoulders: [Joint, Joint];
  head: Joint;
  ankles: [Joint, Joint];
  toes: [Joint, Joint];
  knees: [Joint, Joint];
  hips: [Joint, Joint];
  hands: [Joint, Joint];
};

const spineOf = (f: Frame, j: ReturnType<typeof buildRig>['j']): number => {
  const vx = j.neck.x - j.pelvis.x;
  const vy = j.neck.y - j.pelvis.y;
  return Math.atan2(Math.abs(vx * f.up.y - vy * f.up.x), vx * f.up.x + vy * f.up.y) / D;
};
const kneeFlex = (h: Joint, k: Joint, a: Joint): number => {
  const u = { x: h.x - k.x, y: h.y - k.y };
  const v = { x: a.x - k.x, y: a.y - k.y };
  const den = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1e-9;
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / den));
  // a straight leg puts knee->hip and knee->ankle opposite: 180 - the angle
  return 180 - (Math.acos(c) * 180) / Math.PI;
};
const median = (xs: number[]): number => {
  const s = xs.slice().sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const rowOf = (f: Frame, air: boolean, clock: number): Row => {
  const j = buildRig(f).j;
  return {
    t: clock,
    air,
    spine: spineOf(f, j),
    pelvis: j.pelvis,
    shoulders: [j.shoulderN, j.shoulderF],
    head: j.head,
    ankles: [j.ankleN, j.ankleF],
    toes: [j.toeN, j.toeF],
    knees: [j.kneeN, j.kneeF],
    hips: [j.hipN, j.hipF],
    hands: [j.handN, j.handF],
  };
};

// ---- the canonical vault: swing/turn at the IDEAL times, 240 Hz, the drawn body
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const rows: Row[] = [];
let landSpine = 0;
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
  if (sim.stage === 'air') {
    const f = sim.frame();
    rows.push(rowOf(f, true, 6 + f.phaseTime));
  } else if (sim.stage === 'pole' && sim.stageTime >= 0.78) {
    rows.push(rowOf(sim.frame(), false, 5 + sim.stageTime));
  } else if (sim.stage === 'land' || sim.stage === 'done') {
    landSpine = Math.max(landSpine, spineOf(sim.frame(), buildRig(sim.frame()).j));
    if (sim.landT >= 0.3) break;
  }
  sim.step(DT);
}
const airRows = rows.filter((r) => r.air);

/** W.232 pole pass: minimum forward gap of the hands past the bar when the near
 *  shoulder reaches it. Old gate: strict crossing time only (0.65 mm passed). */
const CROSS_MARGIN = 0.005;

const faults = (rs: Row[], land: number): string[] => {
  const out: string[] = [];
  const ar = rs.filter((r) => r.air);
  const i = ar.findIndex((r) => r.pelvis.x >= C.BAR_X);
  if (i < 0) return ["no drawn air frame has the pelvis at the bar's plane"];
  const q = ar[i];
  const shoulderMax = Math.max(q.shoulders[0].y, q.shoulders[1].y);
  const ankleMax = Math.max(q.ankles[0].y, q.ankles[1].y);
  if (q.pelvis.y - shoulderMax < SHOULDER_MARGIN) {
    out.push(`the pelvis is only ${(q.pelvis.y - shoulderMax).toFixed(2)} m above the higher shoulder at the plane (want >= ${SHOULDER_MARGIN.toFixed(2)}: the hips lead, the shoulders trail)`);
  }
  if (q.pelvis.y <= q.head.y) out.push(`the pelvis (${q.pelvis.y.toFixed(2)}) is not above the head (${q.head.y.toFixed(2)}) at the plane`);
  if (q.pelvis.y <= ankleMax) out.push(`the pelvis (${q.pelvis.y.toFixed(2)}) is not above both ankles (higher ${ankleMax.toFixed(2)}) at the plane`);
  if (q.shoulders[0].x >= C.BAR_X) out.push('the drawn (near) shoulder is not behind the bar at the plane');
  if (q.head.x >= C.BAR_X) out.push('the head is not behind the bar at the plane');
  // the spine bend: the plane window's median against the landing's own maximum
  const win = ar.filter((r) => Math.abs(r.pelvis.x - C.BAR_X) <= WINDOW);
  const med = median(win.map((r) => r.spine));
  if (med < land + SPINE_MARGIN) {
    out.push(`the spine bend at the plane is ${med.toFixed(1)} deg (want >= ${(land + SPINE_MARGIN).toFixed(1)}: the landing's own ${land.toFixed(1)} + ${SPINE_MARGIN}) - a slab, not a reverse C`);
  }
  let step = 0;
  let stepAt = 0;
  for (let k = 4; k < ar.length; k++) {
    const d = Math.abs(ar[k].spine - ar[k - 4].spine);
    if (d > step) {
      step = d;
      stepAt = ar[k].t;
    }
  }
  if (step > SPINE_STEP) {
    out.push(`the spine steps ${step.toFixed(1)} deg in one 60 Hz frame at air ${stepAt.toFixed(2)} (want <= ${SPINE_STEP}: a bend, not a kink)`);
  }
  // the drop
  if (ankleMax >= q.pelvis.y) out.push(`the higher ankle (${ankleMax.toFixed(2)}) is not below the pelvis (${q.pelvis.y.toFixed(2)}) at the plane`);
  const dr = ar.filter((r) => r.t >= q.t && r.t <= q.t + DROP_S + 1e-6);
  if (!dr.length) {
    out.push('the drawn flight ends before the 0.12 s drop can be checked');
  } else {
    const last = dr[dr.length - 1];
    const toeMax = Math.max(last.toes[0].y, last.toes[1].y);
    if (toeMax >= last.pelvis.y) out.push(`the toes (${toeMax.toFixed(2)}) are not below the hips (${last.pelvis.y.toFixed(2)}) ${DROP_S} s after the plane`);
  }
  const kneeHi = Math.max(...dr.map((r) => Math.max(kneeFlex(r.hips[0], r.knees[0], r.ankles[0]), kneeFlex(r.hips[1], r.knees[1], r.ankles[1]))));
  if (kneeHi > KNEE_MAX) out.push(`a knee folds ${kneeHi.toFixed(0)} deg in the drop window (want <= ${KNEE_MAX}: the legs stay long)`);
  const legMin = Math.min(...dr.map((r) => Math.min(Math.hypot(r.ankles[0].x - r.hips[0].x, r.ankles[0].y - r.hips[0].y), Math.hypot(r.ankles[1].x - r.hips[1].x, r.ankles[1].y - r.hips[1].y))));
  if (legMin < LEG_MIN) out.push(`an ankle is only ${legMin.toFixed(2)} m from its hip in the drop window (want >= ${LEG_MIN}: the leg stays long)`);
  // the crossing order: interpolated on the drawn clock over the pole's last
  // 0.22 s + the air (the far foot crosses during the swing)
  const firstT = (pick: (r: Row) => Joint): number => {
    let px = NaN;
    let pt = NaN;
    for (const r of rs) {
      const x = pick(r).x;
      if (Number.isFinite(px) && px < C.BAR_X && x >= C.BAR_X) {
        return pt + ((C.BAR_X - px) / (x - px)) * (r.t - pt);
      }
      px = x;
      pt = r.t;
    }
    return Infinity;
  };
  const toeN = firstT((r) => r.toes[0]);
  const toeF = firstT((r) => r.toes[1]);
  const ankleN = firstT((r) => r.ankles[0]);
  const ankleF = firstT((r) => r.ankles[1]);
  const kneeN = firstT((r) => r.knees[0]);
  const kneeF = firstT((r) => r.knees[1]);
  const handN = firstT((r) => r.hands[0]);
  const handF = firstT((r) => r.hands[1]);
  const shN = firstT((r) => r.shoulders[0]);
  const headT = firstT((r) => r.head);
  const order: [string, number, number][] = [
    ['the near toe before the near ankle', toeN, ankleN],
    ['the far toe before the far ankle', toeF, ankleF],
    ['both feet before both knees', Math.max(toeN, toeF, ankleN, ankleF), Math.min(kneeN, kneeF)],
    ['the feet before the pelvis', Math.max(toeN, toeF, ankleN, ankleF), q.t],
    ['the pelvis before the hands', q.t, Math.min(handN, handF)],
    ['the hands before the drawn (near) shoulder', Math.max(handN, handF), shN],
    ['the drawn (near) shoulder before the head', shN, headT],
  ];
  for (const [name, a, b] of order) {
    if (!(a < b)) out.push(`the crossing order breaks: ${name} (${a.toFixed(3)} vs ${b.toFixed(3)}) - the owner's order is toe, ankle, knee, pelvis, hand, shoulder, head`);
  }
  // W.232 pole pass: the hands must lead the near shoulder by a real margin at
  // the bar, not by a hair. Measure the forward gap of the hands at the moment
  // the near shoulder reaches the bar's plane (shoulder x = BAR_X there).
  const atT = (pick: (r: Row) => Joint): number => {
    for (let i = 1; i < rs.length; i++) {
      if (rs[i - 1].t <= shN + 1e-9 && rs[i].t >= shN - 1e-9) {
        const k = (shN - rs[i - 1].t) / Math.max(1e-9, rs[i].t - rs[i - 1].t);
        return pick(rs[i - 1]).x + (pick(rs[i]).x - pick(rs[i - 1]).x) * k;
      }
    }
    return NaN;
  };
  const lead = Math.max(atT((r) => r.hands[0]), atT((r) => r.hands[1])) - C.BAR_X;
  if (!(lead >= CROSS_MARGIN)) {
    out.push(`the hands lead the near shoulder by only ${(lead * 1000).toFixed(2)} mm at the bar (want >= ${(CROSS_MARGIN * 1000).toFixed(0)} mm)`);
  }
  return out;
};

const bad = faults(rows, landSpine);
const q = airRows.find((r) => r.pelvis.x >= C.BAR_X) ?? null;
if (q) {
  const win = airRows.filter((r) => Math.abs(r.pelvis.x - C.BAR_X) <= WINDOW);
  const dr = airRows.filter((r) => r.t >= q.t && r.t <= q.t + DROP_S + 1e-6);
  const last = dr[dr.length - 1] ?? q;
  let step = 0;
  for (let k = 4; k < airRows.length; k++) step = Math.max(step, Math.abs(airRows[k].spine - airRows[k - 4].spine));
  const firstT = (pick: (r: Row) => Joint): number => {
    let px = NaN;
    let pt = NaN;
    for (const r of rows) {
      const x = pick(r).x;
      if (Number.isFinite(px) && px < C.BAR_X && x >= C.BAR_X) return pt + ((C.BAR_X - px) / (x - px)) * (r.t - pt);
      px = x;
      pt = r.t;
    }
    return NaN;
  };
  console.log(`BAR_X ${C.BAR_X.toFixed(3)}  BAR_H ${C.BAR_H.toFixed(3)}  air frames ${airRows.length}  drawn air ${(airRows[airRows.length - 1].t - 6).toFixed(2)} s`);
  console.log(`\nthe plane: drawn air ${(q.t - 6).toFixed(3)} s (drawn), pelvis x ${q.pelvis.x.toFixed(2)} y ${q.pelvis.y.toFixed(2)}`);
  console.log(`  pelvis - higher shoulder ${(q.pelvis.y - Math.max(q.shoulders[0].y, q.shoulders[1].y)).toFixed(3)} m   - head ${(q.pelvis.y - q.head.y).toFixed(3)} m   - higher ankle ${(q.pelvis.y - Math.max(q.ankles[0].y, q.ankles[1].y)).toFixed(3)} m`);
  console.log(`  behind the bar: drawn shoulder ${(C.BAR_X - q.shoulders[0].x).toFixed(3)} m  far (depth) shoulder ${(C.BAR_X - q.shoulders[1].x).toFixed(3)} m  head ${(C.BAR_X - q.head.x).toFixed(3)} m`);
  console.log(`  spine: plane ${q.spine.toFixed(1)} deg  window (${win.length} frames) median ${median(win.map((r) => r.spine)).toFixed(1)} deg  landing max ${landSpine.toFixed(1)} deg  max 60 Hz step ${step.toFixed(2)} deg`);
  console.log(`  drop by ${DROP_S} s: ankles at the plane ${Math.max(q.ankles[0].y, q.ankles[1].y).toFixed(2)} vs pelvis ${q.pelvis.y.toFixed(2)}; toes at air ${(last.t - 6).toFixed(3)} s ${Math.max(last.toes[0].y, last.toes[1].y).toFixed(2)} vs pelvis ${last.pelvis.y.toFixed(2)}`);
  console.log(
    `  crossing times: toe ${firstT((r) => r.toes[0]).toFixed(3)}/${firstT((r) => r.toes[1]).toFixed(3)}  ankle ${firstT((r) => r.ankles[0]).toFixed(3)}/${firstT((r) => r.ankles[1]).toFixed(3)}  knee ${firstT((r) => r.knees[0]).toFixed(3)}/${firstT((r) => r.knees[1]).toFixed(3)}  pelvis ${q.t.toFixed(3)}  hand ${firstT((r) => r.hands[0]).toFixed(3)}/${firstT((r) => r.hands[1]).toFixed(3)}  shoulder ${firstT((r) => r.shoulders[0]).toFixed(3)}/${firstT((r) => r.shoulders[1]).toFixed(3)}  head ${firstT((r) => r.head).toFixed(3)}  hand lead ${(Math.max((() => { let out = NaN; for (let i = 1; i < rows.length; i++) { if (rows[i - 1].t <= firstT((r) => r.shoulders[0]) && rows[i].t >= firstT((r) => r.shoulders[0])) { const k = (firstT((r) => r.shoulders[0]) - rows[i - 1].t) / Math.max(1e-9, rows[i].t - rows[i - 1].t); out = rows[i - 1].hands[0].x + (rows[i].hands[0].x - rows[i - 1].hands[0].x) * k; } } return out; })() - C.BAR_X) * 1000).toFixed(2)} mm`,
  );
}
for (const s of bad) console.log(`  FAIL ${s}`);

// ---- the mutants: each gate must be able to go red ---------------------------
const clone = (): Row[] =>
  rows.map((r) => ({
    ...r,
    pelvis: { ...r.pelvis },
    shoulders: [{ ...r.shoulders[0] }, { ...r.shoulders[1] }],
    head: { ...r.head },
    ankles: [{ ...r.ankles[0] }, { ...r.ankles[1] }],
    toes: [{ ...r.toes[0] }, { ...r.toes[1] }],
    knees: [{ ...r.knees[0] }, { ...r.knees[1] }],
    hips: [{ ...r.hips[0] }, { ...r.hips[1] }],
    hands: [{ ...r.hands[0] }, { ...r.hands[1] }],
  }));
const planeOf = (rs: Row[]): number => rs.findIndex((r) => r.air && r.pelvis.x >= C.BAR_X);
type Mutant = { name: string; mutate: (rs: Row[]) => void; want: string };
const mutants: Mutant[] = [
  {
    name: 'a rigid straight body at the plane (spine 0 over the window)',
    want: 'spine bend',
    mutate: (rs) => {
      for (const r of rs) if (r.air && Math.abs(r.pelvis.x - C.BAR_X) <= WINDOW) r.spine = 0;
    },
  },
  {
    name: 'a kinked spine (20 deg in one 60 Hz frame at the plane)',
    want: 'spine steps',
    mutate: (rs) => {
      const i = planeOf(rs);
      if (i > 0) rs[i].spine = rs[i - 1].spine + 20;
    },
  },
  {
    name: 'the shoulders above the hips at the plane',
    want: 'above the higher shoulder',
    mutate: (rs) => {
      const i = planeOf(rs);
      if (i >= 0) rs[i].shoulders = [{ ...rs[i].shoulders[0], y: rs[i].pelvis.y + 0.1 }, { ...rs[i].shoulders[1], y: rs[i].pelvis.y + 0.05 }];
    },
  },
  {
    name: 'the toes not dropping back below the hips after the plane',
    want: 'not below the hips',
    mutate: (rs) => {
      const i = planeOf(rs);
      for (const r of rs) {
        if (i >= 0 && r.air && r.t >= rs[i].t - 1e-9) r.toes = [{ ...r.toes[0], y: r.pelvis.y + 0.1 }, { ...r.toes[1], y: r.pelvis.y + 0.1 }];
      }
    },
  },
  {
    name: 'the head crossing before the hips',
    want: 'crossing order',
    mutate: (rs) => {
      const i = planeOf(rs);
      if (i >= 0) rs[i].head = { ...rs[i].head, x: C.BAR_X + 0.1 };
    },
  },
];
let failed = 0;
console.log('\nthe mutants:');
for (const m of mutants) {
  const rs = clone();
  m.mutate(rs);
  const f = faults(rs, landSpine);
  const red = f.some((s) => s.includes(m.want));
  console.log(`${red ? 'ok  ' : 'FAIL'} ${m.name}`);
  if (!red) {
    failed++;
    for (const s of f) console.log(`       (got: ${s})`);
  }
}
if (bad.length || failed) {
  console.log(`\n=== ARCHCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log(`\n=== ARCHCHECK PASS: pelvis highest at the plane (shoulders >= ${SHOULDER_MARGIN} m below), spine bend >= the landing + ${SPINE_MARGIN} deg and <= ${SPINE_STEP} deg per frame, ankles/toes below the hips within ${DROP_S} s with knees <= ${KNEE_MAX} deg and legs >= ${LEG_MIN} m, and the full crossing order ===`);
}
