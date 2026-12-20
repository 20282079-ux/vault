// W.231: THE APPROACH AUDIT (drawn, one row per 1/120 s frame).
//
// The run was never audited the way the swing was. This tool builds the drawn
// rig through the renderer's own chain (the persistent elbow state), from the
// first frame to the plant, and measures the approach against real sprinting
// and a real pole carry:
//   1  flight and contact: contact time, flight share, foot slide, dead still
//   2  pelvis height: 3-6 cm per step, lowest at mid-stance
//   3  torso lean: upright at the start, forward at the plant, no backward
//      frame, no jump over 2 deg a frame through the last 5 strides
//   4  knee and heel: hip flexion >= 90 deg, heel-to-hip <= 0.35 m, trailing
//      leg behind the hip before it leaves the ground
//   5  arm swing: the free (far) arm opposite the near leg, elbow bent, not
//      across the body and not rigid
//   6  pole carry: angle to the ground, tip height and path, clearance from
//      legs and ground, tipped forward by the last stride
import { C, SHOE_SOLE, VaultSim, type Frame, type Vec } from '../src/sim';
import { buildRig, LIMB, resetDrawLimit, type Joints } from '../src/rig';

type V = { x: number; y: number };
const DT = 1 / 120;
const DEG = 180 / Math.PI;
const angleAt = (a: V, b: V, c: V): number => {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const d = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / d))) * DEG;
};
const dirOf = (to: V, from: V): V => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};
const mean = (xs: number[]): number => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const corr = (xs: number[], ys: number[]): number => {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
};
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const segDist = (p: V, a: V, b: V): number => {
  const d = sub(b, a);
  const l = d.x * d.x + d.y * d.y || 1;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l));
  return Math.hypot(p.x - (a.x + d.x * u), p.y - (a.y + d.y * u));
};
const segCross = (a: V, b: V, c: V, d: V): boolean => {
  const s = (p: V, q: V, r: V): number => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const d1 = s(a, b, c);
  const d2 = s(a, b, d);
  const d3 = s(c, d, a);
  const d4 = s(c, d, b);
  return d1 !== d2 && d3 !== d4;
};
const segSegDist = (a: V, b: V, c: V, d: V): number => {
  if (segCross(a, b, c, d)) return 0;
  return Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
};

type Row = {
  t: number;
  pt: number;
  pN: boolean;
  pF: boolean;
  j: Joints;
  tip: V;
  handTop: V;
  lean: number;
  armNear: number;
  armFar: number;
  thN: number;
  thF: number;
  sideElF: number;
  sideHaF: number;
  tipAngle: number;
  poleClear: number;
  polePart: string;
  tipMinY: number;
};

function sampleRows(): Row[] {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let prev: { n: V; f: V; dn: V; df: V } | undefined;
  const rows: Row[] = [];
  while (sim.stage === 'run' && rows.length < 120 * 10) {
    sim.step(DT);
    if (sim.stage !== 'run') break;
    const f: Frame = sim.frame();
    const rig = buildRig(f, prev);
    const j = rig.j;
    prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
    const lean = Math.atan2(j.chest.x - j.pelvis.x, j.chest.y - j.pelvis.y) * DEG;
    const handTop = f.handTop ?? j.handN;
    const armNear = Math.atan2(j.elbowN.x - j.shoulderN.x, j.shoulderN.y - j.elbowN.y) * DEG - lean;
    const armFar = Math.atan2(j.elbowF.x - j.shoulderF.x, j.shoulderF.y - j.elbowF.y) * DEG - lean;
    const thN = Math.atan2(j.kneeN.x - j.hipN.x, j.hipN.y - j.kneeN.y) * DEG - lean;
    const thF = Math.atan2(j.kneeF.x - j.hipF.x, j.hipF.y - j.kneeF.y) * DEG - lean;
    const tx = j.chest.x - j.pelvis.x;
    const ty = j.chest.y - j.pelvis.y;
    const tl = Math.hypot(tx, ty) || 1;
    const side = (p: V): number => ((p.x - j.pelvis.x) * ty - (p.y - j.pelvis.y) * tx) / tl;
    // the carried shaft from the top hand to the tip; clearance from the drawn
    // legs (thigh/shin/foot capsules), the torso and the head
    const shaft = [handTop, f.tip] as const;
    let clear = Infinity;
    let part = '';
    const test = (name: string, a: V, b: V, r0: number, r1: number): void => {
      for (let q = 0; q <= 12; q++) {
        const u = q / 12;
        const c = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
        const rad = r0 + (r1 - r0) * u;
        const d = segSegDist(shaft[0], shaft[1], a, b) - rad - 0.012;
        if (d < clear) {
          clear = d;
          part = name;
        }
        void c;
      }
    };
    test('thighN', j.hipN, j.kneeN, LIMB.thigh[0], LIMB.thigh[1]);
    test('thighF', j.hipF, j.kneeF, LIMB.thigh[0], LIMB.thigh[1]);
    test('shinN', j.kneeN, j.ankleN, LIMB.shin[0], LIMB.shin[1]);
    test('shinF', j.kneeF, j.ankleF, LIMB.shin[0], LIMB.shin[1]);
    test('footN', j.ankleN, j.toeN, LIMB.foot[0], LIMB.foot[1]);
    test('footF', j.ankleF, j.toeF, LIMB.foot[0], LIMB.foot[1]);
    rows.push({
      t: f.time,
      pt: sim.plantT(),
      pN: !!f.footNear?.planted,
      pF: !!f.footFar?.planted,
      j,
      tip: { ...f.tip },
      handTop: { ...handTop },
      lean,
      armNear,
      armFar,
      thN,
      thF,
      sideElF: side(j.elbowF),
      sideHaF: side(j.handF),
      tipAngle: Math.atan2(f.tip.y - handTop.y, f.tip.x - handTop.x) * DEG,
      poleClear: clear,
      polePart: part,
      tipMinY: Math.min(f.tip.y, handTop.y <= f.tip.y ? handTop.y : f.tip.y),
    });
  }
  return rows;
}

type Contact = { foot: 'N' | 'F'; t0: number; t1: number; i0: number; i1: number; partial: boolean };

function contactsOf(rows: Row[]): Contact[] {
  const out: Contact[] = [];
  for (const foot of ['N', 'F'] as const) {
    const key = foot === 'N' ? 'pN' : 'pF';
    let open = -1;
    for (let i = 0; i < rows.length; i++) {
      const on = rows[i][key];
      if (on && open < 0) open = i;
      if (!on && open >= 0) {
        out.push({ foot, t0: rows[open].t, t1: rows[i - 1].t, i0: open, i1: i - 1, partial: open === 0 });
        open = -1;
      }
    }
    if (open >= 0) out.push({ foot, t0: rows[open].t, t1: rows[rows.length - 1].t, i0: open, i1: rows.length - 1, partial: open === 0 });
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

type Step = {
  foot: 'N' | 'F';
  t0: number;
  t1: number;
  contact: number;
  minY: number;
  minAt: number;
  minOffMid: number;
  amp: number;
  maxAt: number;
  slide: number;
  hipFlex: number;
  heelMin: number;
  trailingBehind: number;
  trailingThigh: number;
  elbowLo: number;
  elbowHi: number;
};

type Metrics = {
  rows: number;
  t0: number;
  t1: number;
  contacts: Contact[];
  contactMin: number;
  contactMax: number;
  contactMeanN: number;
  contactMeanF: number;
  flightPhases: { t0: number; t1: number }[];
  flightMin: number;
  flightMax: number;
  flightShareMin: number;
  flightShareMax: number;
  strideTimes: number[];
  strideVar: number;
  strideChangeMax: number;
  slideMax: number;
  stillMax: number;
  strideAmpMin: number;
  strideAmpMax: number;
  pelvisPhaseWorst: number;
  pelvisMinAtMid: boolean;
  leanFirst: number;
  leanLast: number;
  leanMaxBack: number;
  leanMin: number;
  leanStepMax: number;
  leanStepMax5: number;
  leanLast5Grow: number;
  hipFlexMin: number;
  heelMax: number;
  trailingMin: number;
  armRange: number;
  armCorr: number;
  elbowLo: number;
  elbowHi: number;
  crossMin: number;
  poleAngleLo: number;
  poleAngleHi: number;
  tipAboveMin: number;
  tipMin: number;
  tipMax: number;
  tipStepMax: number;
  tipGroundMin: number;
  poleClearMin: number;
  poleClearAt: string;
  lastTipAngle: number;
  lastTipY: number;
  lastTipX: number;
  steps: Step[];
  df?: DrawnFoot;
  dg?: DrawnGait;
};

function measure(rows: Row[]): Metrics {
  const contacts = contactsOf(rows);
  const complete = contacts.filter((c) => !c.partial);
  const contactTimes = complete.map((c) => c.t1 - c.t0 + DT);
  const contactMeanN = mean(complete.filter((c) => c.foot === 'N').map((c) => c.t1 - c.t0 + DT));
  const contactMeanF = mean(complete.filter((c) => c.foot === 'F').map((c) => c.t1 - c.t0 + DT));
  // flight phases: both feet off the ground
  const flights: { t0: number; t1: number }[] = [];
  let open = -1;
  for (let i = 0; i < rows.length; i++) {
    const air = !rows[i].pN && !rows[i].pF;
    if (air && open < 0) open = i;
    if (!air && open >= 0) {
      flights.push({ t0: rows[open].t, t1: rows[i - 1].t });
      open = -1;
    }
  }
  if (open >= 0) flights.push({ t0: rows[open].t, t1: rows[rows.length - 1].t });
  const completeFlights = flights.filter((f) => f.t0 > rows[0].t + 1e-6 && f.t1 < rows[rows.length - 1].t - 0.4);
  // near strides
  const strikes = contacts.filter((c) => c.foot === 'N' && !c.partial);
  const strideShare: number[] = [];
  const strideTimes: number[] = [];
  const strideAmps: number[] = [];
  for (let i = 0; i + 1 < strikes.length; i++) {
    const a = strikes[i].i0;
    const b = strikes[i + 1].i0;
    const seg = rows.slice(a, b);
    strideTimes.push(rows[b].t - rows[a].t);
    const air = seg.filter((r) => !r.pN && !r.pF).length;
    strideShare.push(air / seg.length);
    let lo = Infinity;
    let hi = -Infinity;
    for (const r of seg) {
      lo = Math.min(lo, r.j.pelvis.y);
      hi = Math.max(hi, r.j.pelvis.y);
    }
    strideAmps.push(hi - lo);
  }
  // steps: every complete contact, plus pelvis min around the stance
  const steps: Step[] = [];
  for (const c of complete) {
    const a = c.i0;
    const b = c.i1;
    // slide: drawn BALL (toe joint) forward drift while planted. W.274: the
    // foot now rolls about the planted ball, so the ankle legitimately moves
    // 2-5 cm forward as the heel rises; the ball is the contact point.
    const key = c.foot === 'N' ? 'toeN' : 'toeF';
    const x0 = rows[a].j[key].x;
    let slide = 0;
    for (let i = a; i <= b; i++) slide = Math.max(slide, rows[i].j[key].x - x0);
    // pelvis: minimum in a window around the stance (the fall and rise)
    const w0 = Math.max(0, a - Math.round(0.08 / DT));
    const w1 = Math.min(rows.length - 1, b + Math.round(0.08 / DT));
    let minI = w0;
    for (let i = w0; i <= w1; i++) if (rows[i].j.pelvis.y < rows[minI].j.pelvis.y) minI = i;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = a; i <= Math.min(rows.length - 1, b + Math.round(0.32 / DT)); i++) {
      lo = Math.min(lo, rows[i].j.pelvis.y);
      hi = Math.max(hi, rows[i].j.pelvis.y);
    }
    const mid = (rows[a].t + rows[b].t) / 2;
    const minOffMid = rows[minI].t - mid;
    // swing knee/heel: the frames from this toe-off to the next contact of this foot
    const nextSame = complete.find((q) => q.foot === c.foot && q.t0 > c.t0 + 0.1);
    const s0 = b + 1;
    const s1 = nextSame ? nextSame.i0 : rows.length - 1;
    let hipFlex = nextSame ? -Infinity : NaN;
    let heelMin = nextSame ? Infinity : NaN;
    if (nextSame) {
      for (let i = s0; i <= s1; i++) {
        const r = rows[i];
        const hip = c.foot === 'N' ? r.j.hipN : r.j.hipF;
        const knee = c.foot === 'N' ? r.j.kneeN : r.j.kneeF;
        const ankle = c.foot === 'N' ? r.j.ankleN : r.j.ankleF;
        // W.274: hip flexion is the angle between the thigh and the TRUNK line:
        // a forward trunk lean (now a real 7-9 deg) opens the thigh's forward
        // angle from vertical, so the flexion is thigh + lean (the old
        // lean ~1 deg made the sign immaterial; subtracting it under-read 16 deg).
        const th = (Math.atan2(knee.x - hip.x, hip.y - knee.y) * DEG) + r.lean;
        hipFlex = Math.max(hipFlex, th);
        heelMin = Math.min(heelMin, Math.hypot(ankle.x - r.j.pelvis.x, ankle.y - r.j.pelvis.y));
      }
    }
    // trailing leg at the LAST planted frame (before it leaves the ground)
    const last = rows[b];
    const hipL = c.foot === 'N' ? last.j.hipN : last.j.hipF;
    const ankleL = c.foot === 'N' ? last.j.ankleN : last.j.ankleF;
    const kneeL = c.foot === 'N' ? last.j.kneeN : last.j.kneeF;
    const trailingBehind = hipL.x - ankleL.x;
    const trailingThigh = Math.atan2(kneeL.x - hipL.x, hipL.y - kneeL.y) * DEG;
    // elbows of the far arm during this step
    let elLo = Infinity;
    let elHi = -Infinity;
    for (let i = a; i <= Math.min(rows.length - 1, s1); i++) {
      const e = angleAt(rows[i].j.shoulderF, rows[i].j.elbowF, rows[i].j.handF);
      elLo = Math.min(elLo, e);
      elHi = Math.max(elHi, e);
    }
    steps.push({
      foot: c.foot,
      t0: rows[a].t,
      t1: rows[b].t,
      contact: rows[b].t - rows[a].t + DT,
      minY: rows[minI].j.pelvis.y,
      minAt: rows[minI].t,
      minOffMid,
      amp: hi - lo,
      maxAt: 0,
      slide,
      hipFlex,
      heelMin,
      trailingBehind,
      trailingThigh,
      elbowLo: elLo,
      elbowHi: elHi,
    });
  }
  // dead-still foot: longest run of either drawn ankle moving < 0.05 m/s
  let stillMax = 0;
  for (const key of ['ankleN', 'ankleF'] as const) {
    let run = 0;
    for (let i = 1; i < rows.length; i++) {
      const d = Math.hypot(rows[i].j[key].x - rows[i - 1].j[key].x, rows[i].j[key].y - rows[i - 1].j[key].y);
      if (d / DT < 0.05) run++;
      else {
        stillMax = Math.max(stillMax, run * DT);
        run = 0;
      }
    }
    stillMax = Math.max(stillMax, run * DT);
  }
  // lean
  const leanFirst = rows[0].lean;
  const leanLast = rows[rows.length - 1].lean;
  let leanMaxBack = 0;
  let leanStepMax = 0;
  let leanMin = Infinity;
  for (const r of rows) leanMin = Math.min(leanMin, r.lean);
  for (let i = 1; i < rows.length; i++) {
    leanMaxBack = Math.max(leanMaxBack, rows[i - 1].lean - rows[i].lean);
    leanStepMax = Math.max(leanStepMax, Math.abs(rows[i].lean - rows[i - 1].lean));
  }
  const last5Start = strikes.length >= 6 ? strikes[strikes.length - 6].t0 : rows[0].t;
  const last5Rows = rows.filter((r) => r.t >= last5Start);
  let leanStepMax5 = 0;
  for (let i = 1; i < last5Rows.length; i++) leanStepMax5 = Math.max(leanStepMax5, Math.abs(last5Rows[i].lean - last5Rows[i - 1].lean));
  // W.274: the lean now GROWS WITH SPEED (tall posture, leaning from the ankles)
  // and then straightens onto the plant. Measure the growth from the first
  // frames to the top-speed middle of the run (before the plant's straighten).
  const midRows = rows.filter((r) => r.pt <= 0.3);
  const midAt = midRows.length ? midRows[Math.floor(midRows.length * 0.75)] : rows[rows.length - 1];
  const leanLast5Grow = midAt.lean - rows[0].lean;
  // knee/heel/trailing across all complete steps
  const swingSteps = steps.filter((s) => Number.isFinite(s.hipFlex));
  const hipFlexMin = swingSteps.length ? Math.min(...swingSteps.map((s) => s.hipFlex)) : NaN;
  const heelMax = swingSteps.length ? Math.max(...swingSteps.map((s) => s.heelMin)) : NaN;
  const trailingMin = Math.min(...steps.map((s) => s.trailingBehind));
  // arm swing (the free/far arm against the near leg), over the run before the
  // plant's lift takes over (plantT <= 0.55)
  const armRows = rows.filter((r) => r.pt <= 0.55);
  const armAngles = armRows.map((r) => r.armFar);
  const armRange = Math.max(...armAngles) - Math.min(...armAngles);
  const armCorr = corr(armAngles, armRows.map((r) => r.thN));
  let elbowLo = Infinity;
  let elbowHi = -Infinity;
  let crossMin = Infinity;
  for (const r of rows) {
    const e = angleAt(r.j.shoulderF, r.j.elbowF, r.j.handF);
    elbowLo = Math.min(elbowLo, e);
    elbowHi = Math.max(elbowHi, e);
    crossMin = Math.min(crossMin, r.sideElF, r.sideHaF);
  }
  // pole carry
  const carry = rows.filter((r) => r.pt <= 0.55);
  const poleAngles = carry.map((r) => r.tipAngle);
  const poleAngleLo = Math.min(...poleAngles);
  const poleAngleHi = Math.max(...poleAngles);
  const tipAboveMin = Math.min(...carry.map((r) => r.tip.y - r.handTop.y));
  const tipYs = rows.map((r) => r.tip.y);
  const tipMin = Math.min(...tipYs);
  const tipMax = Math.max(...tipYs);
  let tipStepMax = 0;
  let tipGroundMin = Infinity;
  for (let i = 1; i < rows.length; i++) {
    tipStepMax = Math.max(tipStepMax, Math.hypot(rows[i].tip.x - rows[i - 1].tip.x, rows[i].tip.y - rows[i - 1].tip.y));
  }
  for (const r of rows) {
    // the box mouth is below the runway surface: a tip inside the mouth may dip
    // into the box, but no part of the shaft may go under the track outside it
    const inBox = Math.abs(r.tip.x - 0.42) <= 0.24 && r.tip.y >= -0.05;
    const shaftMin = inBox ? Math.min(0, r.handTop.y) : Math.min(r.tip.y, r.handTop.y);
    tipGroundMin = Math.min(tipGroundMin, shaftMin);
  }
  let poleClearMin = Infinity;
  let poleClearAt = '';
  for (const r of rows) {
    if (r.poleClear < poleClearMin) {
      poleClearMin = r.poleClear;
      poleClearAt = `${r.polePart} t=${r.t.toFixed(2)}`;
    }
  }
  const last = rows[rows.length - 1];
  return {
    rows: rows.length,
    t0: rows[0].t,
    t1: last.t,
    contacts,
    contactMin: contactTimes.length ? Math.min(...contactTimes) : NaN,
    contactMax: contactTimes.length ? Math.max(...contactTimes) : NaN,
    contactMeanN,
    contactMeanF,
    flightPhases: completeFlights,
    flightMin: Math.min(...completeFlights.map((f) => f.t1 - f.t0 + DT)),
    flightMax: Math.max(...completeFlights.map((f) => f.t1 - f.t0 + DT)),
    flightShareMin: strideShare.length ? Math.min(...strideShare) : NaN,
    flightShareMax: strideShare.length ? Math.max(...strideShare) : NaN,
    strideTimes,
    strideVar: strideTimes.length >= 2 ? Math.max(...strideTimes) - Math.min(...strideTimes) : NaN,
    strideChangeMax: strideTimes.length >= 2 ? Math.max(...strideTimes.slice(1).map((t, i) => Math.abs(t - strideTimes[i]))) : NaN,
    slideMax: steps.length ? Math.max(...steps.map((s) => s.slide)) : NaN,
    stillMax,
    strideAmpMin: strideAmps.length ? Math.min(...strideAmps) : NaN,
    strideAmpMax: strideAmps.length ? Math.max(...strideAmps) : NaN,
    pelvisPhaseWorst: Math.max(...steps.map((s) => Math.abs(s.minOffMid))),
    pelvisMinAtMid: steps.every((s) => Math.abs(s.minOffMid) <= 0.04),
    leanFirst,
    leanLast,
    leanMaxBack,
    leanMin,
    leanStepMax,
    leanStepMax5,
    leanLast5Grow,
    hipFlexMin,
    heelMax,
    trailingMin,
    armRange,
    armCorr,
    elbowLo,
    elbowHi,
    crossMin,
    poleAngleLo,
    poleAngleHi,
    tipAboveMin,
    tipMin,
    tipMax,
    tipStepMax,
    tipGroundMin,
    poleClearMin,
    poleClearAt,
    lastTipAngle: last.tipAngle,
    lastTipY: last.tip.y,
    lastTipX: last.tip.x,
    steps,
  };
}


// ---- W.274: THE DRAWN FOOT (one row per 60 Hz drawn tick) ------------------
// The facts above read the sim's planted flag and its 120 Hz targets. This one
// asks the drawing itself: where is the drawn sole of each foot, in metres
// above the track (0 = the track top)? The sole is the lower of the ankle and
// toe, less the foot capsule's end radius. The steady run is the part before
// the plant approach (more than 0.9 s to the plant).
// W.274: the drawn shoe sole is SHOE_SOLE (0.059 m) below the foot line, not the
// foot capsule's 0.045: the old constant read a shoe drawn 1.4 cm in the air as
// on the track.
const SOLE = SHOE_SOLE;
const ON_TRACK = 0.02;
type DRow = { frame: number; t: number; runT: number; j: Joints; poleAng: number };
const cloneData = <T,>(o: T): T =>
  Array.isArray(o)
    ? (o.map(cloneData) as unknown as T)
    : o && typeof o === 'object'
      ? (Object.fromEntries(Object.entries(o as Record<string, unknown>).map(([k, v]) => [k, typeof v === 'function' ? v : cloneData(v)])) as T)
      : o;
function drawnRun(): DRow[] {
  const sim = new VaultSim();
  sim.reset();
  resetDrawLimit();
  sim.runQ = 1;
  sim.plantQ = 1;
  let prev: { n: Vec; f: Vec; dn?: Vec; df?: Vec } | undefined;
  const rows: DRow[] = [];
  let steps = 0;
  let frame = 0;
  while (sim.stage === 'run' && rows.length < 60 * 10) {
    sim.step(1 / 240);
    steps++;
    if (sim.stage !== 'run') break;
    if (steps % 4 !== 0) continue;
    const f: Frame = cloneData(sim.frame());
    const rig = buildRig(f, prev ? { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df } : undefined);
    const dirOf2 = (e: Vec, s: Vec): Vec => {
      const dx = e.x - s.x;
      const dy = e.y - s.y;
      const l = Math.hypot(dx, dy) || 1;
      return { x: dx / l, y: dy / l };
    };
    prev = { n: rig.j.elbowN, f: rig.j.elbowF, dn: dirOf2(rig.j.elbowN, rig.j.shoulderN), df: dirOf2(rig.j.elbowF, rig.j.shoulderF) };
    // W.274: the drawn shaft's carry angle (the drawn pole hand to the tip)
    const poleAng = Math.atan2(Math.abs(f.tip.y - f.poleHand.y), Math.abs(f.tip.x - f.poleHand.x)) * DEG;
    rows.push({ frame: frame++, t: f.time, runT: (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed), j: rig.j, poleAng });
  }
  return rows;
}
// W.274: the depth is the lowest sole point (heel/ankle or ball/toe); the
// tracked x is the BALL (the toe joint, the sole's front), the contact point
// of a foot plant. Tracking whichever point is lower switched from the ankle to
// the toe at the foot's roll and reported the 0.21 m foot length as a skate.
const footOf = (j: Joints, side: 'N' | 'F'): { y: number; x: number } => {
  const a = side === 'N' ? j.ankleN : j.ankleF;
  const t = side === 'N' ? j.toeN : j.toeF;
  return { y: Math.min(a.y, t.y) - SOLE, x: t.x };
};
const hipOf = (j: Joints, side: 'N' | 'F'): { x: number; y: number } => (side === 'N' ? j.hipN : j.hipF);
type DrawnFoot = {
  frames: number;
  contactFrames: number;
  steps: number;
  contactMin: number;
  contactMax: number;
  flightMin: number;
  flightMax: number;
  low: number;
  skate: number;
  plantMin: number;
  plantMax: number;
};
function measureDrawnFoot(rows: DRow[]): DrawnFoot {
  const steady = rows.filter((r) => r.runT > 0.9);
  const contacts: { foot: 'N' | 'F'; i0: number; i1: number; skate: number; ahead: number }[] = [];
  for (const foot of ['N', 'F'] as const) {
    const y = steady.map((r) => footOf(r.j, foot).y);
    const x = steady.map((r) => footOf(r.j, foot).x);
    let i = 0;
    while (i < steady.length) {
      if (y[i] > ON_TRACK) {
        i++;
        continue;
      }
      let j = i;
      let skate = 0;
      while (j + 1 < steady.length && y[j + 1] <= ON_TRACK) {
        j++;
        skate = Math.max(skate, Math.abs(x[j] - x[i]));
      }
      // W.274: the ball strikes this far ahead of this leg's own hip
      const ahead = x[i] - hipOf(steady[i].j, foot).x;
      contacts.push({ foot, i0: i, i1: j, skate, ahead });
      i = j + 1;
    }
  }
  contacts.sort((a, b) => a.i0 - b.i0);
  const contactTimes = contacts.map((c) => (c.i1 - c.i0 + 1) / 60);
  const flights: number[] = [];
  for (let k = 1; k < contacts.length; k++) {
    const gap = contacts[k].i0 - contacts[k - 1].i1 - 1;
    if (gap >= 0) flights.push(gap / 60);
  }
  let low = Infinity;
  let contactFrames = 0;
  for (const r of steady) {
    const lo = Math.min(footOf(r.j, 'N').y, footOf(r.j, 'F').y);
    low = Math.min(low, lo);
    if (lo <= ON_TRACK) contactFrames++;
  }
  return {
    frames: steady.length,
    contactFrames,
    steps: contacts.length,
    contactMin: contactTimes.length ? Math.min(...contactTimes) : 0,
    contactMax: contactTimes.length ? Math.max(...contactTimes) : 0,
    flightMin: flights.length ? Math.min(...flights) : 0,
    flightMax: flights.length ? Math.max(...flights) : 0,
    low: low === Infinity ? 0 : low,
    plantMin: contacts.length ? Math.min(...contacts.map((c) => c.ahead)) : NaN,
    plantMax: contacts.length ? Math.max(...contacts.map((c) => c.ahead)) : NaN,
    skate: contacts.length ? Math.max(...contacts.map((c) => c.skate)) : 0,
  };
}

// ---- W.274: THE DRAWN GAIT (the rig's own joints, 60 Hz ticks) ------------
// The facts above read the sim's gait model. The drawing ran through its own
// governor and arm solver, and in W.273 that flattened what the player saw: the
// support knee never straightened (88..131 deg at push-off against the model's
// 150), the swing thigh stopped at 88 deg, the knee never folded past 53 deg,
// the heel stayed 0.82 m from the hip, the free arm barely swung and the pole
// carry sat welded at 32 deg. These four facts ask the DRAWN rig the same
// questions the model facts ask the sim.
const legAngle = (a: Vec, b: Vec, c: Vec): number => {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)))) * DEG;
};
type DrawnGait = {
  steps: number;
  /** drawn support knee angle at the last frame of the push-off: min..max */
  kneeEndMin: number;
  kneeEndMax: number;
  /** drawn swing thigh hip flexion (thigh + trunk lean), per step: min */
  flexMin: number;
  flexMax: number;
  /** drawn swing heel-to-pelvis closest point, worst step */
  heelMax: number;
  /** drawn swing knee fold: the smallest knee angle in any swing, worst step */
  foldMax: number;
  armRange: number;
  armCorr: number;
  /** drawn pole carry (the two drawn hands' shaft angle) range over the run */
  poleRange: number;
  poleLo: number;
  poleHi: number;
};
function measureDrawnGait(rows: DRow[]): DrawnGait {
  const steady = rows.filter((r) => r.runT > 0.9);
  const leanOf = (j: Joints): number => Math.atan2(j.chest.x - j.pelvis.x, j.chest.y - j.pelvis.y) * DEG;
  const arm: number[] = [];
  const th: number[] = [];
  const pole: number[] = [];
  for (const r of steady) {
    const j = r.j;
    const lean = leanOf(j);
    arm.push(Math.atan2(j.elbowF.x - j.shoulderF.x, j.shoulderF.y - j.elbowF.y) * DEG - lean);
    th.push(Math.atan2(j.kneeN.x - j.hipN.x, j.hipN.y - j.kneeN.y) * DEG - lean);
    pole.push(r.poleAng);
  }
  let steps = 0;
  let kneeEndMin = Infinity;
  let kneeEndMax = -Infinity;
  let flexMin = Infinity;
  let flexMax = -Infinity;
  let heelMax = 0;
  let foldMax = 0;
  for (const foot of ['N', 'F'] as const) {
    const end = (j: Joints) => (foot === 'N' ? j.ankleN : j.ankleF);
    let i = 0;
    while (i < steady.length) {
      if (footOf(steady[i].j, foot).y > ON_TRACK) {
        i++;
        continue;
      }
      let e = i;
      while (e + 1 < steady.length && footOf(steady[e + 1].j, foot).y <= ON_TRACK) e++;
      // the support knee at the last drawn frame of this contact (push-off)
      const jE = steady[e].j;
      const hipE = foot === 'N' ? jE.hipN : jE.hipF;
      const kneeE = foot === 'N' ? jE.kneeN : jE.kneeF;
      const ke = legAngle(hipE, kneeE, end(jE));
      kneeEndMin = Math.min(kneeEndMin, ke);
      kneeEndMax = Math.max(kneeEndMax, ke);
      // the swing: the frames after toe-off up to the next contact of this foot
      let nx = e + 1;
      while (nx < steady.length && footOf(steady[nx].j, foot).y > ON_TRACK) nx++;
      if (nx < steady.length) {
        steps++;
        let fmax = -Infinity;
        let hmin = Infinity;
        let kmin = Infinity;
        for (let q = e + 1; q <= nx - 1; q++) {
          const j = steady[q].j;
          const hip = foot === 'N' ? j.hipN : j.hipF;
          const knee = foot === 'N' ? j.kneeN : j.kneeF;
          const ank = foot === 'N' ? j.ankleN : j.ankleF;
          fmax = Math.max(fmax, Math.atan2(knee.x - hip.x, hip.y - knee.y) * DEG + leanOf(j));
          hmin = Math.min(hmin, Math.hypot(ank.x - j.pelvis.x, ank.y - j.pelvis.y));
          kmin = Math.min(kmin, legAngle(hip, knee, ank));
        }
        flexMin = Math.min(flexMin, fmax);
        flexMax = Math.max(flexMax, fmax);
        heelMax = Math.max(heelMax, hmin);
        foldMax = Math.max(foldMax, kmin);
      }
      i = e + 1;
    }
  }
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
  const ma = mean(arm);
  const mt = mean(th);
  let sa = 0;
  let sb = 0;
  let sab = 0;
  for (let i = 0; i < arm.length; i++) {
    sa += (arm[i] - ma) ** 2;
    sb += (th[i] - mt) ** 2;
    sab += (arm[i] - ma) * (th[i] - mt);
  }
  return {
    steps,
    kneeEndMin: Number.isFinite(kneeEndMin) ? kneeEndMin : 0,
    kneeEndMax: Number.isFinite(kneeEndMax) ? kneeEndMax : 0,
    flexMin: Number.isFinite(flexMin) ? flexMin : 0,
    flexMax: Number.isFinite(flexMax) ? flexMax : 0,
    heelMax,
    foldMax,
    armRange: arm.length ? Math.max(...arm) - Math.min(...arm) : 0,
    armCorr: sab / Math.sqrt(sa * sb || 1),
    poleRange: pole.length ? Math.max(...pole) - Math.min(...pole) : 0,
    poleLo: pole.length ? Math.min(...pole) : 0,
    poleHi: pole.length ? Math.max(...pole) : 0,
  };
}

type Fact = { key: string; ok: (m: Metrics) => boolean; detail: (m: Metrics) => string };


const FACTS: Fact[] = [
  {
    key: 'contact time',
    ok: (m) => m.contactMin >= 0.06 && m.contactMax <= 0.11,
    detail: (m) => `contacts ${m.contactMin.toFixed(3)}..${m.contactMax.toFixed(3)} s (mean near ${m.contactMeanN.toFixed(3)}, far ${m.contactMeanF.toFixed(3)}; want 0.06-0.11)`,
  },
  {
    key: 'flight share',
    ok: (m) => m.flightShareMin >= 0.60 && m.flightShareMax <= 0.65,
    detail: (m) => `per-stride airborne ${(m.flightShareMin * 100).toFixed(1)}..${(m.flightShareMax * 100).toFixed(1)}% (want 60-65%), flight phases ${m.flightMin.toFixed(3)}..${m.flightMax.toFixed(3)} s`,
  },
  {
    key: 'foot slide',
    ok: (m) => m.slideMax <= 0.01,
    detail: (m) => `planted foot forward drift ${(m.slideMax * 100).toFixed(2)} cm worst (want <= 1 cm)`,
  },
  {
    key: 'no dead still',
    ok: (m) => m.stillMax <= 0.10,
    detail: (m) => `longest drawn foot near-still ${m.stillMax.toFixed(3)} s (want <= 0.10)`,
  },
  {
    key: 'stride rhythm',
    ok: (m) => m.strideChangeMax <= 0.06 && Math.abs(m.contactMeanN - m.contactMeanF) <= 0.02,
    detail: (m) => `largest stride-to-stride change ${m.strideChangeMax.toFixed(3)} s (total spread ${m.strideVar.toFixed(3)} s through the acceleration), near/far contact ${m.contactMeanN.toFixed(3)}/${m.contactMeanF.toFixed(3)} s (want change <= 0.06, sides <= 0.02)`,
  },
  {
    key: 'pelvis bob',
    ok: (m) => m.strideAmpMin >= 0.03 && m.strideAmpMax <= 0.06,
    detail: (m) => `pelvis peak-to-peak ${(m.strideAmpMin * 100).toFixed(1)}..${(m.strideAmpMax * 100).toFixed(1)} cm per stride (want 3-6 cm)`,
  },
  {
    key: 'pelvis low mid-stance',
    ok: (m) => m.pelvisMinAtMid,
    detail: (m) => `pelvis minimum is ${m.pelvisPhaseWorst.toFixed(3)} s from mid-stance at the worst step (want within 0.04 s)`,
  },
  {
    // W.274: moved from 'lean upright start' (<= 3 deg, written for the old
    // upright walk): a sprint carry drives forward 10-15 deg at the start.
    key: 'lean forward start',
    ok: (m) => m.leanFirst >= 10 && m.leanFirst <= 15,
    detail: (m) => `first-frame trunk lean ${m.leanFirst.toFixed(1)} deg (want 10-15: forward drive; was <= 3 for the upright gait)`,
  },
  {
    key: 'lean forward at plant',
    ok: (m) => m.leanLast >= 3 && m.leanLast <= 14,
    detail: (m) => `last run-frame trunk lean ${m.leanLast.toFixed(1)} deg (want 3-14: forward into the plant)`,
  },
  {
    // W.274: moved from 'lean never backward' (largest backward step <= 0.2
    // deg/frame, written when the lean only grew 1 -> 3.5 deg). Now the lean
    // eases upright toward the plant, so the fact is: it always stays forward
    // (>= 2 deg, never through vertical) and no frame steps it over 2 deg.
    key: 'lean always forward, smooth',
    ok: (m) => m.leanMin >= 2 && m.leanStepMax <= 2,
    detail: (m) => `minimum trunk lean ${m.leanMin.toFixed(1)} deg, largest trunk step ${m.leanStepMax.toFixed(2)} deg/frame (want >= 2 deg forward throughout, <= 2 deg/frame; was max backward step <= 0.2)`,
  },
  {
    // W.274: moved from 'lean grows last 5' (>= 1 deg growth into the plant,
    // written for the old gait that started upright): the drive lean now eases
    // upright toward the plant, so the last 5 strides must ease by >= 2 deg.
    key: 'lean eases toward plant',
    ok: (m) => m.leanStepMax5 <= 2 && m.leanLast5Grow <= -2,
    detail: (m) => `last 5 strides lean eases ${m.leanLast5Grow.toFixed(1)} deg toward the plant, worst frame step ${m.leanStepMax5.toFixed(2)} deg (want <= -2 deg easing, <= 2 deg/frame; was >= 1 deg growth)`,
  },
  {
    key: 'hip flexion >= 90',
    ok: (m) => m.hipFlexMin >= 90,
    detail: (m) => `swing thigh hip flexion reaches ${m.hipFlexMin.toFixed(1)} deg at the worst step (want >= 90)`,
  },
  {
    key: 'heel under 0.35',
    ok: (m) => m.heelMax <= 0.35,
    detail: (m) => `heel-to-hip closest ${m.heelMax.toFixed(3)} m worst (want <= 0.35)`,
  },
  {
    key: 'trailing leg behind',
    ok: (m) => m.trailingMin >= 0.2,
    detail: (m) => `trailing ankle behind the hip ${m.trailingMin.toFixed(3)} m at the last planted frame worst (want >= 0.20)`,
  },
  {
    key: 'free arm swings opposite',
    ok: (m) => m.armRange >= 12 && m.armCorr <= -0.3,
    detail: (m) => `far upper-arm range ${m.armRange.toFixed(1)} deg, correlation with near thigh ${m.armCorr.toFixed(2)} (want range >= 12, corr <= -0.30)`,
  },
  {
    key: 'arm elbow bent, not rigid',
    ok: (m) => m.elbowLo >= 60 && m.elbowHi <= 170 && m.elbowHi - m.elbowLo >= 10,
    detail: (m) => `far elbow ${m.elbowLo.toFixed(0)}..${m.elbowHi.toFixed(0)} deg (want 60-170, variation >= 10)`,
  },
  {
    key: 'arm does not cross body',
    ok: (m) => m.crossMin >= 0.03,
    detail: (m) => `far elbow/hand stays in front of the trunk by ${m.crossMin.toFixed(3)} m worst (want >= 0.03)`,
  },
  {
    key: 'pole carry angle',
    ok: (m) => m.poleAngleLo >= 25 && m.poleAngleHi <= 35,
    detail: (m) => `carried pole ${m.poleAngleLo.toFixed(1)}..${m.poleAngleHi.toFixed(1)} deg above the ground (want 25-35)`,
  },
  {
    key: 'tip height above hand',
    ok: (m) => m.tipAboveMin >= 1.2,
    detail: (m) => `tip is at least ${m.tipAboveMin.toFixed(2)} m above the carry hand (want >= 1.2); absolute tip height ${m.tipMin.toFixed(2)}..${m.tipMax.toFixed(2)} m`,
  },
  {
    key: 'tip path smooth and clear',
    ok: (m) => m.tipStepMax <= 0.18 && m.tipGroundMin >= -0.01,
    detail: (m) => `tip step max ${m.tipStepMax.toFixed(3)} m/frame, lowest shaft point ${m.tipGroundMin.toFixed(3)} m (want <= 0.18 (the plant drop is ~0.16 m per 1/120 s), >= -0.01)`,
  },
  {
    key: 'pole clears the legs',
    ok: (m) => m.poleClearMin >= 0,
    detail: (m) => `pole clearance to drawn legs ${(m.poleClearMin * 100).toFixed(1)} cm worst at ${m.poleClearAt} (want >= 0)`,
  },
  {
    key: 'pole tipped into plant',
    ok: (m) => m.lastTipAngle <= -5 && m.lastTipY <= 0.6,
    detail: (m) => `last run frame pole angle ${m.lastTipAngle.toFixed(1)} deg (tip below hand), tip (${m.lastTipX.toFixed(2)}, ${m.lastTipY.toFixed(2)}) (want <= -5 deg, tip y <= 0.6)`,
  },
  {
    key: 'drawn foot contact',
    ok: (m) => m.df!.steps >= 6 && m.df!.contactMin >= 0.04 && m.df!.contactMax <= 0.15 && m.df!.flightMin >= 0.08 && m.df!.flightMax <= 0.22 && m.df!.low >= -0.005 && m.df!.low <= 0.01,
    detail: (m) => `drawn sole within 2 cm of the track: ${m.df!.steps} steps in ${m.df!.frames} steady frames; contact ${m.df!.contactMin.toFixed(3)}..${m.df!.contactMax.toFixed(3)} s; airborne gap ${m.df!.flightMin.toFixed(3)}..${m.df!.flightMax.toFixed(3)} s; lowest drawn sole ${(m.df!.low * 100).toFixed(1)} cm (want >= 6 steps, contact 0.04-0.15 s, gap 0.08-0.22 s (a real flight phase between plants), sole on the track -0.5..+1 cm)`,
  },
  {
    key: 'drawn foot skate',
    ok: (m) => m.df!.contactFrames >= 10 && m.df!.skate <= 0.02,
    detail: (m) => `planted drawn ball drifts ${(m.df!.skate * 100).toFixed(1)} cm over ${m.df!.contactFrames} contact frame(s) (want <= 2 cm)`,
  },
  {
    key: 'drawn ball plant',
    ok: (m) => m.df!.plantMin >= 0.0 && m.df!.plantMax <= 0.35,
    detail: (m) => `ball strikes ${m.df!.plantMin.toFixed(2)}..${m.df!.plantMax.toFixed(2)} m ahead of its own hip (want 0..0.35: under or just ahead of the hip)`,
  },
  {
    key: 'drawn knee extension',
    ok: (m) => m.dg!.steps >= 6 && m.dg!.kneeEndMin >= 140,
    detail: (m) => `drawn support knee at push-off ${m.dg!.kneeEndMin.toFixed(1)}..${m.dg!.kneeEndMax.toFixed(1)} deg over ${m.dg!.steps} steps (want >= 140 at every step: the knee straightens as the foot pushes off)`,
  },
  {
    key: 'drawn hip flexion',
    ok: (m) => m.dg!.steps >= 6 && m.dg!.flexMin >= 95,
    detail: (m) => `drawn swing thigh hip flexion ${m.dg!.flexMin.toFixed(1)}..${m.dg!.flexMax.toFixed(1)} deg per step (want >= 95 at every step: the thigh drives well past horizontal)`,
  },
  {
    key: 'drawn heel recovery',
    ok: (m) => m.dg!.steps >= 6 && m.dg!.heelMax <= 0.36 && m.dg!.foldMax <= 45,
    detail: (m) => `drawn swing heel-to-pelvis closest ${m.dg!.heelMax.toFixed(3)} m worst, knee folds to ${m.dg!.foldMax.toFixed(1)} deg worst (want heel <= 0.36 m under the hip and knee <= 45 deg: the shin folds and the heel comes back under the hip)`,
  },
  {
    key: 'drawn arm and pole',
    ok: (m) => m.dg!.armRange >= 25 && m.dg!.poleRange >= 4,
    detail: (m) => `drawn free arm range ${m.dg!.armRange.toFixed(1)} deg (correlation with the near thigh ${m.dg!.armCorr.toFixed(2)}); drawn pole carry ${m.dg!.poleLo.toFixed(1)}..${m.dg!.poleHi.toFixed(1)} deg (range ${m.dg!.poleRange.toFixed(1)}) (want arm range >= 25, carry range >= 4: the arm swings from the shoulder in opposition and the pole moves with it)`, 
  },
];

function printFacts(title: string, m: Metrics): number {
  console.log(`\n=== ${title} ===`);
  console.log(`  frames ${m.rows}, t ${m.t0.toFixed(3)}..${m.t1.toFixed(3)} s (one row per 1/120 s)`);
  let bad = 0;
  for (const f of FACTS) {
    const ok = f.ok(m);
    if (!ok) bad++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${f.key.padEnd(26)} ${f.detail(m)}`);
  }
  return bad;
}

const rows = sampleRows();
const drawnRows = drawnRun();
const m = measure(rows);
m.df = measureDrawnFoot(drawnRows);
m.dg = measureDrawnGait(drawnRows);
console.log('=== W.231 RUNCHECK: THE DRAWN APPROACH (1/120 s) ===');
console.log('  steps (foot contact, contact s, pelvis min offset from mid-stance s, slide cm, hip flex deg, heel m, trailing m):');
for (const s of m.steps.slice(0, 4).concat(m.steps.slice(-4))) {
  console.log(`    ${s.foot} ${s.t0.toFixed(2)}  ${s.contact.toFixed(3)}  ${s.minOffMid.toFixed(3)}  ${(s.slide * 100).toFixed(2)}  ${s.hipFlex.toFixed(1)}  ${s.heelMin.toFixed(3)}  ${s.trailingBehind.toFixed(2)}`);
}
const problems = printFacts('THE FACTS', m);

// zeroing mutants for each fact group
let mutBad = 0;
const mut = (label: string, changed: Row[], keys: string[]): void => {
  const mm = measure(changed);
  const broke = keys.filter((k) => !FACTS.find((f) => f.key === k)!.ok(mm));
  const ok = keys.every((k) => broke.includes(k));
  if (!ok) mutBad++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} mutant ${label}: broke [${broke.join(', ') || 'nothing'}]`);
};
console.log('\n=== ZEROING MUTANTS ===');
mut('a walk (all feet planted)', rows.map((r) => ({ ...r, pN: true, pF: true, j: { ...r.j, ankleN: { x: -20, y: 0.05 }, ankleF: { x: -20.4, y: 0.05 } } })), ['flight share', 'no dead still', 'stride rhythm']);
mut('a foot sliding 2 cm while planted', rows.map((r, i) => ({ ...r, j: { ...r.j, ankleN: { ...r.j.ankleN, x: r.j.ankleN.x + (r.pN ? i * 0.002 : 0) }, toeN: { ...r.j.toeN, x: r.j.toeN.x + (r.pN ? i * 0.002 : 0) } } })), ['foot slide']);
mut('a flat pelvis', rows.map((r) => ({ ...r, j: { ...r.j, pelvis: { ...r.j.pelvis, y: 0.94 } } })), ['pelvis bob']);
mut('pelvis high at mid-stance', rows.map((r) => ({ ...r, j: { ...r.j, pelvis: { ...r.j.pelvis, y: r.j.pelvis.y + 0.02 * Math.sin(2 * Math.PI * (r.t - rows[0].t) * 2.4) } } })), ['pelvis low mid-stance', 'pelvis bob']);
// W.274: keys follow the renamed lean facts; the old upright 1 deg trunk is a mutant too.
mut('a backward trunk', rows.map((r) => ({ ...r, lean: r.lean - 10 * r.t * r.t })), ['lean always forward, smooth', 'lean forward at plant']);
mut('a lean that grows into the plant (old gait)', rows.map((r) => ({ ...r, lean: 3.5 + 10 * (r.t / 4.78) })), ['lean forward start', 'lean eases toward plant']);
mut('an upright trunk (the old gait)', rows.map((r) => ({ ...r, lean: 1 })), ['lean forward start', 'lean always forward, smooth', 'lean forward at plant']);
mut('a low knee drive', rows.map((r) => ({ ...r, j: { ...r.j, kneeN: { ...r.j.kneeN, y: r.j.hipN.y - 0.2 } } })), ['hip flexion >= 90']);
mut('a straight rigid free arm', rows.map((r) => ({ ...r, j: { ...r.j, elbowF: { ...r.j.elbowF, x: r.j.shoulderF.x + (r.j.handF.x - r.j.shoulderF.x) * 0.5, y: r.j.shoulderF.y + (r.j.handF.y - r.j.shoulderF.y) * 0.5 } } })), ['arm elbow bent, not rigid']);
mut('a free arm through the trunk', rows.map((r) => ({ ...r, sideElF: -0.05, sideHaF: -0.02 })), ['arm does not cross body']);
mut('a level carried pole', rows.map((r) => ({ ...r, tipAngle: 5 })), ['pole carry angle']);
mut('the pole through a shin', rows.map((r) => ({ ...r, poleClear: -0.02, polePart: 'shinN' })), ['pole clears the legs']);
mut('a level last-stride pole', rows.map((r) => ({ ...r, tipAngle: Math.abs(r.tipAngle) })), ['pole tipped into plant']);

// drawn-foot mutants: a planted walk, and a foot that slides while planted
const mutDf = (label: string, changed: DRow[], keys: string[]): void => {
  const mm = { ...m, df: measureDrawnFoot(changed) };
  const broke = keys.filter((k) => !FACTS.find((f) => f.key === k)!.ok(mm));
  const ok = keys.every((k) => broke.includes(k));
  if (!ok) mutBad++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} mutant ${label}: broke [${broke.join(', ') || 'nothing'}]`);
};
if (mutBad === 0) mutDf('drawn feet glued to the track and sliding', drawnRows.map((r, i) => ({ ...r, j: { ...r.j, ankleN: { x: r.j.ankleN.x + i * 0.01, y: SOLE }, toeN: { x: r.j.toeN.x + i * 0.01, y: SOLE }, ankleF: { x: r.j.ankleF.x + i * 0.01, y: SOLE }, toeF: { x: r.j.toeF.x + i * 0.01, y: SOLE } } })), ['drawn foot skate']);
mutDf('drawn feet 8 cm above the track', drawnRows.map((r) => ({ ...r, j: { ...r.j, ankleN: { ...r.j.ankleN, y: 0.08 + SOLE }, toeN: { ...r.j.toeN, y: 0.08 + SOLE }, ankleF: { ...r.j.ankleF, y: 0.08 + SOLE }, toeF: { ...r.j.toeF, y: 0.08 + SOLE } } })), ['drawn foot contact']);
// drawn-gait mutants: each new drawn fact must be able to fail
const mutDg = (label: string, changed: DRow[], keys: string[]): void => {
  const mm = { ...m, dg: measureDrawnGait(changed) };
  const broke = keys.filter((k) => !FACTS.find((f) => f.key === k)!.ok(mm));
  const ok = keys.every((k) => broke.includes(k));
  if (!ok) mutBad++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} mutant ${label}: broke [${broke.join(', ') || 'nothing'}]`);
};
if (mutBad === 0) {
  // a knee that never straightens at push-off: fold both knees to a right angle
  const bent = (j: Joints): Joints => {
    const fold = (hip: Vec, knee: Vec, ank: Vec): Vec => {
      const L = Math.hypot(knee.x - hip.x, knee.y - hip.y) || 0.45;
      const mx = (hip.x + ank.x) / 2;
      const my = (hip.y + ank.y) / 2;
      const d = Math.hypot(ank.x - hip.x, ank.y - hip.y);
      const h = Math.sqrt(Math.max(0, L * L - (d / 2) ** 2)) || 0.01;
      const nx = -(ank.y - hip.y) / (d || 1);
      const ny = (ank.x - hip.x) / (d || 1);
      return { x: mx + nx * h, y: my + ny * h };
    };
    return { ...j, kneeN: fold(j.hipN, j.kneeN, j.ankleN), kneeF: fold(j.hipF, j.kneeF, j.ankleF) };
  };
  mutDg('drawn knees that never straighten', drawnRows.map((r) => ({ ...r, j: bent(r.j) })), ['drawn knee extension']);
  // a thigh that does not drive up: both knees pulled down beside the hip
  mutDg('a drawn thigh that never drives up', drawnRows.map((r) => ({ ...r, j: { ...r.j, kneeN: { x: r.j.hipN.x - 0.2, y: r.j.hipN.y - 0.35 }, kneeF: { x: r.j.hipF.x - 0.2, y: r.j.hipF.y - 0.35 } } })), ['drawn hip flexion']);
  // a heel that never comes back under the hip: both ankles tucked behind
  mutDg('a drawn heel that never recovers', drawnRows.map((r) => ({ ...r, j: { ...r.j, ankleN: { x: r.j.hipN.x - 0.75, y: 0.35 }, ankleF: { x: r.j.hipF.x - 0.75, y: 0.35 } } })), ['drawn heel recovery']);
  // a welded pole and a rigid arm: the carry angle fixed at 32 deg, the elbow fixed
  mutDg('a drawn pole welded at 32 deg and a rigid arm', drawnRows.map((r) => ({ ...r, j: { ...r.j, handF: { x: r.j.handN.x - 0.34, y: r.j.handN.y - 0.21 }, elbowF: { x: r.j.shoulderF.x + 0.1, y: r.j.shoulderF.y - 0.3 } } })), ['drawn arm and pole']);
}

console.log(`\n=== RUNCHECK ${problems === 0 ? 'PASS' : `FAIL: ${problems} fact(s)`} ===`);
process.exit(problems === 0 ? 0 : 1);
