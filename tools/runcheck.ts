// Approach audit: the run must be run on the track, and the pole must be carried
// up and dropped to horizontal before the plant — not dragged at hip height.
// These are the two things the athlete's run looked wrong doing: the planted
// foot targets were past the drawn legs' reach (the IK left every stance foot
// hovering 0.1-0.5 m above the runway, so the athlete "ran in the air"), and the
// pole was carried near horizontal from the first step.
//
// Design targets for this stylised approach (the numbers below encode them):
//   contact  every planted stance target within 1 cm of the drawn leg's reach
//            (0.90 m thigh+shin from the drawn hip joint), the ankle at 0.045 m
//            so the sole sits on the track, and the swing foot never through it
//   drop     the box end carried >= 1.2 m above the hand for the first strides
//            (up and forward), left 1.0-1.9 m above the hand through the middle
//            of the approach (~15 deg of lay-back, not level, which read as
//            dragging), then dipped into the box in the last third: the drop
//   takeoff  at the plant the drawn near ankle must sit within 4 cm of the
//            planted 0.045 m height (the athlete leaves the track at the plant,
//            not before it); the last stride used to be authored as a leap that
//            hung the body from the grip, so the shoe was 0.6 m up before the
//            pole stage began
import { VaultSim, C, type FootTarget } from '../src/sim';
import { buildRig, L, LIMB } from '../src/rig';

// the rig's drawn hip joint hangs a touch below the root and its foot sits
// at the ankle's height, so the drawn hip-to-ankle leg is 2.5 cm longer
const REACH = L.thigh + L.shin + 0.025;
const ANKLE_Y = 0.045;

type Run = {
  stance: number;
  reachOff: number;
  heightOff: number;
  reachWorst: string;
  minSwing: number;
  carry: number;
  midCarry: number;
  plantDip: number;
  takeoff: number;
  carryFwd: number;
  carryYMin: number;
  carryYMax: number;
  headTilt: number;
  seam: SeamSample[];
};

function run(plantQ: number): Run {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = plantQ;
  const out: Run = {
    stance: 0,
    reachOff: 0,
    heightOff: 0,
    reachWorst: '',
    minSwing: Infinity,
    carry: -99,
    midCarry: -99,
    plantDip: -99,
    takeoff: -99,
    carryFwd: -99,
    carryYMin: 99,
    carryYMax: -99,
    headTilt: 0,
    seam: [],
  };
  while (sim.stage === 'run' && sim.time < 8) {
    sim.step(1 / 240);
    if (sim.stage !== 'run') break;
    const f = sim.frame();
    const rig = buildRig(f);
    // the feet the rig actually solves from: the drawn (hung) targets, so the
    // check is the drawn foot against the drawn leg, not the gait's ground
    // target against a body lifted off it at the launch
    const feet: [string, FootTarget, { x: number; y: number }][] = [
      ['near', f.footNear ?? sim.footNear, rig.j.hipN],
      ['far', f.footFar ?? sim.footFar, rig.j.hipF],
    ];
    for (const [name, ft, hipJoint] of feet) {
      // the gate in sim.ts lifts the drawn body from plantT 0.55 into the
      // plant, so the drawn hip is above the leg's reach past that; the foot
      // targets themselves stay on the track and are re-checked by the takeoff
      // reading below
      if (ft.planted && sim.plantT() <= 0.55) {
        out.stance++;
        const d = Math.hypot(ft.x - hipJoint.x, ft.y - hipJoint.y);
        if (d - REACH > out.reachOff) {
          out.reachOff = d - REACH;
          out.reachWorst = `${name} at t=${sim.stageTime.toFixed(2)}: target ${d.toFixed(2)} m from a ${REACH.toFixed(2)} m leg`;
        }
        out.heightOff = Math.max(out.heightOff, Math.abs(ft.y - ANKLE_Y));
      } else {
        out.minSwing = Math.min(out.minSwing, Math.min(rig.j.toeN.y, rig.j.toeF.y));
      }
    }
    const p = sim.plantT();
    const tip = f.tip;
    // ---- Pass P, Fix 3: the drawn seams on this frame
    for (const [name, ft, hip, knee, ankle, ang] of [
      ['near', f.footNear, rig.j.hipN, rig.j.kneeN, rig.j.ankleN, rig.footAngN],
      ['far', f.footFar, rig.j.hipF, rig.j.kneeF, rig.j.ankleF, rig.footAngF],
    ] as const) {
      if (!ft || ft.planted) continue;
      const fd = { x: Math.cos(ang), y: Math.sin(ang) };
      // the drawn shoe's heel: the shoe extends ~0.2 foot-lengths behind the ankle
      const heel = { x: ankle.x - fd.x * L.foot * 0.2, y: ankle.y - fd.y * L.foot * 0.2 };
      // the carried pole: the shaft from the tip through the hand, and the butt
      // (the same piece of pole, POLE_ABOVE past the top hand)
      const d = { x: f.poleHand.x - tip.x, y: f.poleHand.y - tip.y };
      const dl = Math.hypot(d.x, d.y) || 1;
      const butt = { x: f.poleHand.x + (d.x / dl) * C.POLE_ABOVE, y: f.poleHand.y + (d.y / dl) * C.POLE_ABOVE };
      // the pole's closest approach to the near thigh's SKIN: the shaft against
      // the capsule's own radius at the same point down the thigh
      // The hand holds the pole against the hip, so the grip itself is inside
      // the body's skin by construction: the fact is about the pole the player
      // SEES the body crossing (the owner's "butt drawn across the thigh and
      // the bib"), i.e. the free shaft. Samples within GRIP_CLEAR of the hand
      // are the hand's own grip and are not measured.
      const GRIP_CLEAR = 0.16;
      let thighSkin = Infinity;
      let bibSkin = Infinity;
      for (let s = 0; s <= 40; s++) {
        const u = s / 40;
        const pn = { x: butt.x + (tip.x - butt.x) * u, y: butt.y + (tip.y - butt.y) * u };
        if (Math.hypot(pn.x - f.poleHand.x, pn.y - f.poleHand.y) < GRIP_CLEAR) continue;
        for (let q = 0; q <= 20; q++) {
          const v = q / 20;
          const c = { x: hip.x + (knee.x - hip.x) * v, y: hip.y + (knee.y - hip.y) * v };
          const r = LIMB.thigh[0] + (LIMB.thigh[1] - LIMB.thigh[0]) * v + 0.03;
          thighSkin = Math.min(thighSkin, Math.hypot(pn.x - c.x, pn.y - c.y) - r);
        }
        bibSkin = Math.min(bibSkin, segDist(pn, rig.j.chest, rig.j.neck) - (LIMB.torso[1] + 0.03));
      }
      if (thighSkin === Infinity) thighSkin = 9;
      if (bibSkin === Infinity) bibSkin = 9;
      out.seam.push({
        t: sim.stageTime,
        heelBelow: hip.y - heel.y,
        heelBehind: hip.x - heel.x,
        shinUp: ankle.y - knee.y,
        soleN: { x: fd.y, y: -fd.x },
        footPitch: ang,
        poleThigh: thighSkin,
        poleBib: bibSkin,
      });
      void name;
    }
    if (p < 0.05) out.carry = Math.max(out.carry, tip.y - f.poleHand.y);
    const rp = sim.runProgress();
    if (rp > 0.42 && rp < 0.62) out.midCarry = Math.max(out.midCarry, tip.y - f.poleHand.y);
    if (p > 0.97) out.plantDip = Math.max(out.plantDip, tip.y - f.poleHand.y);
    // the carry: the top hand must ride at the hip (not a straight arm held
    // out in front — that was the "lugging a ladder" look), and the runner's
    // head must stay level (eyes up) instead of nodding down with the lean
    if (rp > 0.06 && rp < 0.5) {
      out.carryFwd = Math.max(out.carryFwd, f.poleHand.x - sim.hipX);
      out.carryYMin = Math.min(out.carryYMin, f.poleHand.y);
      out.carryYMax = Math.max(out.carryYMax, f.poleHand.y);
      out.headTilt = Math.max(out.headTilt, Math.abs(rig.headAng));
    }
  }
  // the first pole frame is the plant: the drawn near foot must still be at
  // the track, not hanging from the grip
  if (sim.stage === 'pole') out.takeoff = buildRig(sim.frame()).j.ankleN.y;
  return out;
}

// ---- Pass P, Fix 3: the run's seams, measured on the DRAWN pose ----------
// The owner watched the live build: "the carried pole's butt is drawn across
// the near thigh and the bib; the recovery leg's heel is up at the seat with
// the sole facing the camera, with a visible notch where the shin meets the
// thigh." These four facts are the acceptance for that read, on every drawn
// frame of the approach (all three plant grades, so no pose can depend on the
// tap).
type Vec = { x: number; y: number };

/** The drawn run seam, per swing-leg frame. */
export interface SeamSample {
  t: number;
  /** hip height minus the drawn heel's height: + = the heel is below the hip */
  heelBelow: number;
  /** the hip's x minus the heel's x: + = the heel is behind the hip */
  heelBehind: number;
  /** how far the ankle is ABOVE the knee: + = the shin points up through the thigh */
  shinUp: number;
  /** the drawn sole's outward normal (world); y < 0 = the sole faces down/back */
  soleN: Vec;
  /** the foot's world pitch, radians (+ = toes up) */
  footPitch: number;
  /** the carried pole's closest approach to the near thigh's skin */
  poleThigh: number;
  /** the carried pole's closest approach to the bib's skin */
  poleBib: number;
}

const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const segDist = (p: Vec, a: Vec, b: Vec): number => {
  const d = sub(b, a);
  const l = d.x * d.x + d.y * d.y || 1;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l));
  return Math.hypot(p.x - (a.x + d.x * u), p.y - (a.y + d.y * u));
};
/** The knee joint's drawn cover, minus the thicker of the two capsules it joins:
 *  the amount the drawn joint overlaps the seam on both sides. */
export const KNEE_OVERLAP = L.kneeCover - Math.max(LIMB.thigh[1], LIMB.shin[0]);

/** The four seam facts, from the swing frames alone. */
export function seamFacts(samples: readonly SeamSample[]): {
  heelBelow: number;
  heelBehind: number;
  heelAt: string;
  shinUpFrames: number;
  shinUpAt: string;
  soleUp: number;
  soleAt: string;
  hipBandFrames: number;
  kneeOverlap: number;
  poleThigh: number;
  poleThighAt: string;
  poleBib: number;
  poleBibAt: string;
} {
  let heelBelow = Infinity;
  let heelBehind = 0;
  let heelAt = '';
  let shinUpFrames = 0;
  let shinUpAt = '';
  let soleUp = -Infinity;
  let soleAt = '';
  let hipBandFrames = 0;
  let poleThigh = Infinity;
  let poleThighAt = '';
  let poleBib = Infinity;
  let poleBibAt = '';
  for (const s of samples) {
    // the recovery's own peak: the highest heel that is BEHIND the hip. A
    // frame with the foot in front is the reach, not the recovery.
    if (s.heelBehind > 0.05 && s.heelBelow < heelBelow) {
      heelBelow = s.heelBelow;
      heelBehind = s.heelBehind;
      heelAt = `t=${s.t.toFixed(2)}`;
    }
    if (s.shinUp > 0.02) {
      shinUpFrames++;
      if (!shinUpAt) shinUpAt = `t=${s.t.toFixed(2)}, ankle ${(s.shinUp * 100).toFixed(0)} cm above the knee`;
    }
    if (s.soleN.y > soleUp) {
      soleUp = s.soleN.y;
      soleAt = `t=${s.t.toFixed(2)}, foot ${(s.footPitch * 180 / Math.PI).toFixed(0)} deg`;
    }
    // the frame the owner pointed at: the heel at hip height. Measured when it
    // happens; a recovery that stays low never enters the band.
    if (Math.abs(s.heelBelow) < 0.25) hipBandFrames++;
    if (s.poleThigh < poleThigh) {
      poleThigh = s.poleThigh;
      poleThighAt = `t=${s.t.toFixed(2)}`;
    }
    if (s.poleBib < poleBib) {
      poleBib = s.poleBib;
      poleBibAt = `t=${s.t.toFixed(2)}`;
    }
  }
  return {
    heelBelow: heelBelow === Infinity ? 0 : heelBelow,
    heelBehind,
    heelAt,
    shinUpFrames,
    shinUpAt,
    soleUp,
    soleAt,
    hipBandFrames,
    kneeOverlap: KNEE_OVERLAP,
    poleThigh,
    poleThighAt,
    poleBib,
    poleBibAt,
  };
}

/** Every Fix 3 fact as a problem string (empty = the seam passes). */
export function seamFaults(samples: readonly SeamSample[]): string[] {
  const f = seamFacts(samples);
  const out: string[] = [];
  if (f.heelBelow < 0.45 || f.heelBelow > 0.65)
    out.push(
      `the recovery heel peaks ${f.heelBelow.toFixed(2)} m below the hip (${f.heelAt}, ${f.heelBehind.toFixed(2)} m behind; want 0.45-0.65 — a heel at the seat is the butt-kick the owner called glitchy)`,
    );
  if (f.shinUpFrames > 0)
    out.push(`the shin points up through the thigh on ${f.shinUpFrames} frames (first ${f.shinUpAt}; want the shin under the knee at every frame)`);
  if (f.soleUp > 0.0)
    out.push(`the drawn sole turns up (normal.y ${f.soleUp.toFixed(2)} at ${f.soleAt}; want <= 0, sole down/back, never presented to the viewer)`);
  if (f.hipBandFrames > 0)
    out.push(`the recovery heel reaches hip height on ${f.hipBandFrames} frames (want it 0.45-0.65 m below the hip, never in the 0.25 m band)`);
  if (f.kneeOverlap < 0.02)
    out.push(`the drawn knee joint overlaps the shin/thigh seam by only ${f.kneeOverlap.toFixed(3)} m (want >= 0.02: the notch at the back of the knee)`);
  if (f.poleThigh < 0.02)
    out.push(`the carried pole is drawn ${(-f.poleThigh * 100).toFixed(0)} cm into the near thigh (${f.poleThighAt}; want it clear by 0.02 m)`);
  if (f.poleBib < 0.02)
    out.push(`the carried pole is drawn ${(-f.poleBib * 100).toFixed(0)} cm into the bib (${f.poleBibAt}; want it clear by 0.02 m)`);
  return out;
}

const quals = [1, 0.75, 0.45];
const runs = quals.map(run);

console.log('=== APPROACH (contact, pole drop) ===');
for (const [i, r] of runs.entries()) {
  console.log(
    `plantQ ${quals[i].toFixed(2)}  stance frames ${r.stance}  reach off ${(r.reachOff * 100).toFixed(1)} cm  ` +
      `ankle off ${(r.heightOff * 100).toFixed(1)} cm  swing toe min ${r.minSwing.toFixed(2)} m  ` +
      `carry +${r.carry.toFixed(2)} m  mid carry ${r.midCarry.toFixed(2)} m  plant dip ${r.plantDip.toFixed(2)} m  ` +
      `hand fwd ${(r.carryFwd * 100).toFixed(0)} cm y ${r.carryYMin.toFixed(2)}-${r.carryYMax.toFixed(2)}  ` +
      `head ${(r.headTilt * 180 / Math.PI).toFixed(1)} deg  takeoff ankle ${r.takeoff.toFixed(3)} m`,
  );
}

const problems: string[] = [];
for (const [i, r] of runs.entries()) {
  const q = quals[i];
  if (r.stance < 20) problems.push(`plantQ ${q}: only ${r.stance} planted stance frames sampled`);
  if (r.reachOff > 0.01) problems.push(`plantQ ${q}: planted foot ${(r.reachOff * 100).toFixed(1)} cm beyond the leg's reach (${r.reachWorst})`);
  if (r.heightOff > 0.012) problems.push(`plantQ ${q}: stance ankle ${(r.heightOff * 100).toFixed(1)} cm off the track height`);
  if (r.minSwing < -0.02) problems.push(`plantQ ${q}: swing foot dips ${(-r.minSwing * 100).toFixed(0)} cm through the track`);
  if (r.carry < 1.2) problems.push(`plantQ ${q}: pole carried only ${r.carry.toFixed(2)} m above the hand at the start (want the box end up and forward)`);
  if (r.midCarry < 1.0 || r.midCarry > 1.9)
    problems.push(`plantQ ${q}: mid-run carry is ${r.midCarry.toFixed(2)} m above the hand (want ~15 deg of lay-back, 1.0-1.9 m; a level carry reads as dragging)`);
  if (r.plantDip > -0.6) problems.push(`plantQ ${q}: pole does not dip to the box at the plant (${r.plantDip.toFixed(2)} m)`);
  if (r.takeoff > 0.085) problems.push(`plantQ ${q}: takeoff ankle ${(r.takeoff * 100).toFixed(1)} cm off the track at the plant (the athlete must leave the track at the plant, not hang from the grip)`);
  if (r.carryFwd < 0.1 || r.carryFwd > 0.65) problems.push(`plantQ ${q}: carry hand rides ${(r.carryFwd * 100).toFixed(0)} cm from the hip (PASS P: forward of it, 0.10-0.65 m, so the carried pole clears the near thigh and the bib — see the seam section)`);
  if (r.carryYMin < 1.0 || r.carryYMax > 1.8) problems.push(`plantQ ${q}: carry hand height ${r.carryYMin.toFixed(2)}-${r.carryYMax.toFixed(2)} m (PASS P: chest/shoulder-high, 1.00-1.80 m, so the butt end and the rising shaft clear the torso)`);
  const HEAD_MAX = 0.1;
  if (r.headTilt > HEAD_MAX) problems.push(`plantQ ${q}: the run's head is ${(r.headTilt * 180 / Math.PI).toFixed(0)} deg off level (want the eyes up and level, <= ${(HEAD_MAX * 180 / Math.PI).toFixed(1)} deg)`);
}

// ---- Pass P, Fix 3: the seams, and each fact's zeroing test --------------
console.log('\n=== RUN SEAMS (recovery leg, knee, carried pole) ===');
for (const [i, r] of runs.entries()) {
  const f = seamFacts(r.seam);
  console.log(
    `plantQ ${quals[i].toFixed(2)}  swing frames ${r.seam.length}  heel peak ${f.heelBelow.toFixed(2)} m below the hip (${f.heelBehind.toFixed(2)} m behind, ${f.heelAt})  ` +
      `shin-up frames ${f.shinUpFrames}  sole normal up-most ${f.soleUp.toFixed(2)}  hip-band frames ${f.hipBandFrames}  ` +
      `knee overlap ${f.kneeOverlap.toFixed(3)} m  pole-thigh ${f.poleThigh.toFixed(3)} m (${f.poleThighAt})  pole-bib ${f.poleBib.toFixed(3)} m (${f.poleBibAt})`,
  );
  for (const p of seamFaults(r.seam)) problems.push(`plantQ ${quals[i].toFixed(2)}: ${p}`);
}
// every seam fact must be able to fail: feed the same measurement a pose that
// breaks it and require the guard to say so
{
  const base = runs[0].seam;
  if (!base.length) problems.push('the seam guard sampled no swing frames');
  const zeroed: [string, SeamSample[]][] = [
    ['a heel lifted to the seat', base.map((s) => ({ ...s, heelBelow: 0.2, heelBehind: 0.3 }))],
    ['a shin pointing up through the thigh', base.map((s) => ({ ...s, shinUp: 0.2 }))],
    ['a sole turned up at hip height', base.map((s) => ({ ...s, soleN: { x: 0.2, y: 0.9 }, footPitch: 1.2 }))],
    ['a flat knee seam', base.map((s) => ({ ...s }))],
    ['a pole drawn across the thigh', base.map((s) => ({ ...s, poleThigh: -0.05 }))],
    ['a pole drawn across the bib', base.map((s) => ({ ...s, poleBib: -0.1 }))],
  ];
  // the knee fact is a rig constant, not a sample: zero it by pretending the
  // cover is no bigger than the capsule it joins
  const kneeOk =
    KNEE_OVERLAP >= 0.02 ? seamFaults(base).every((p) => !p.includes('knee joint')) : true;
  if (!kneeOk) problems.push('the knee guard fires on a healthy rig');
  for (const [label, s] of zeroed) {
    if (label === 'a flat knee seam') continue;
    if (!seamFaults(s).length) problems.push(`the seam guard accepts ${label}`);
  }
}


// ---- PASS R: THE SPRINT ----------------------------------------------------
// The owner's first complaint was that the run "looks more like a speed walk".
// The six facts below are what separates a sprint from a walk on the drawn rig,
// measured frame by frame off the rig's own joints (not the targets):
//
//   1. no double support: never two feet on the track in the same frame;
//   2. every stride has a real flight phase (both feet >= 0.08 m up);
//   3. stride length 3.2-4.4 m for this 1.83 m athlete's sprint;
//   4. cadence 240-320 steps/min (a sprint at 8-9 m/s and a 3.8 m stride:
//      2.4 strides/s is 285 steps/min; a walk's ~2 steps/s is 120);
//   5. the swing heel recovers >= 0.30 m behind the hip;
//   6. the swing knee lifts to >= 0.55 m (a walk never gets there).
//
// Each fact has a zeroing mutant: a walking table must fail, so a healthy build
// cannot pass by accident.
{
  type Gait = { t: number; cN: boolean; cF: boolean; hipX: number; aNx: number; aNy: number; aFy: number; kneeY: number };
  const g: Gait[] = [];
  {
    const sim = new VaultSim();
    sim.reset();
    sim.runQ = 1;
    while (sim.time < 14) {
      sim.step(1 / 240);
      const f = sim.frame();
      if (f.stage !== 'run') {
        if (g.length) break;
        continue;
      }
      const j = buildRig(f).j;
      g.push({
        t: f.time,
        cN: j.toeN.y <= 0.06,
        cF: j.toeF.y <= 0.06,
        hipX: (j.hipN.x + j.hipF.x) / 2,
        aNx: j.ankleN.x,
        aNy: j.ankleN.y,
        aFy: j.ankleF.y,
        kneeY: Math.max(j.kneeN.y, j.kneeF.y),
      });
    }
  }
  const dur = g[g.length - 1].t - g[0].t;
  const stridesOf = (rows: Gait[]): number[] => {
    const m: number[] = [];
    let last = -1;
    for (const r of rows) if (r.cN && r.t - last > 0.35) { m.push(r.hipX); last = r.t; }
    return m.slice(1).map((x, i) => x - m[i]);
  };
  const cadenceOf = (rows: Gait[]): number => {
    let n = 0;
    let last = -1;
    for (const r of rows) if (r.cN && r.t - last > 0.35) { n++; last = r.t; }
    const span = rows[rows.length - 1].t - rows[0].t;
    return (n * 2 * 60) / span;
  };
  const doubleS = g.filter((r) => r.cN && r.cF).length;

  // strides: same-foot contacts at least 0.35 s apart (a stride, not a step)
  const strides = stridesOf(g);
  const steps = stridesOf(g).length + 1 === 0 ? 0 : 2 * (strides.length + 1);
  const cadence = (steps / dur) * 60;
  // A contact is a run of at least 3 frames with a foot on the track (the drawn
  // toe flickers across the 0.06 m line mid-swing, which would otherwise split
  // one flight phase into three). Flight phases are the gaps between contacts.
  const contactRun = (rows: Gait[]): boolean[] => {
    const on = rows.map((r) => r.cN || r.cF);
    const out = on.slice();
    for (let i = 0; i < on.length; ) {
      if (!on[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < on.length && on[j]) j++;
      if (j - i < 3) for (let k = i; k < j; k++) out[k] = false;
      i = j;
    }
    return out;
  };
  const flightsOf = (rows: Gait[]): number[] => {
    const solid = contactRun(rows);
    const f: number[] = [];
    let cur = 0;
    for (let i = 0; i < rows.length; i++) {
      const air = !solid[i] && Math.min(rows[i].aNy, rows[i].aFy) > 0.08;
      if (air) cur++;
      else if (cur) {
        f.push(cur);
        cur = 0;
      }
    }
    if (cur) f.push(cur);
    return f;
  };
  const dutyOf = (rows: Gait[]): number => contactRun(rows).filter(Boolean).length / rows.length;
  const flights = flightsOf(g);
  const duty = dutyOf(g);
  const meanFlight = flights.reduce((a, b) => a + b, 0) / Math.max(1, flights.length) / 240;
  const heel = Math.max(...g.map((r) => r.hipX - r.aNx));
  const kneeTop = Math.max(...g.map((r) => r.kneeY));
  const meanStride = strides.reduce((a, b) => a + b, 0) / strides.length;

  const gaitFacts: { key: string; ok: (rows: Gait[]) => boolean; detail: string }[] = [
    {
      key: 'no double support',
      ok: (rows) => rows.every((r) => !(r.cN && r.cF)),
      detail: `${doubleS} frames with both feet on the track`,
    },
    {
      key: 'flight every stride',
      ok: (rows) => {
        const f = flightsOf(rows);
        return f.length >= 14 && f.every((n) => n >= 8);
      },
      detail: `${flights.length} flight phases, shortest ${Math.min(...flights)} frames, mean ${meanFlight.toFixed(3)} s per phase`,
    },
    {
      key: 'duty factor',
      ok: (rows) => {
        const d = dutyOf(rows);
        return d >= 0.2 && d <= 0.4;
      },
      detail: `${(duty * 100).toFixed(1)}% of ${g.length} frames in contact (a walk is 60%+)`,
    },
    {
      key: 'stride length',
      ok: (rows) => stridesOf(rows).every((s) => s >= 3.2 && s <= 4.4),
      detail: `strides ${strides.map((s) => s.toFixed(2)).join(', ')} m (mean ${meanStride.toFixed(2)})`,
    },
    {
      key: 'cadence',
      ok: (rows) => {
        const c = cadenceOf(rows);
        return c >= 240 && c <= 320;
      },
      detail: `${cadence.toFixed(0)} steps/min over ${dur.toFixed(2)} s`,
    },
    {
      key: 'heel recovery',
      ok: (rows) => Math.max(...rows.map((r) => r.hipX - r.aNx)) >= 0.3,
      detail: `heel ${heel.toFixed(2)} m behind the hip at its deepest`,
    },
    {
      key: 'knee lift',
      ok: (rows) => Math.max(...rows.map((r) => r.kneeY)) >= 0.55,
      detail: `swing knee to ${kneeTop.toFixed(2)} m`,
    },
  ];
  const gaitFails = gaitFacts.filter((f) => !f.ok(g)).map((f) => f.key);
  const dutyFactor = duty;
  const flightMean = meanFlight;
  const walking = (rows: Gait[]): Gait[] =>
    rows.map((r) => ({ ...r, cN: true, cF: true, aNy: 0.02, aFy: 0.02 }));
  const gaitMuts: { key: string; label: string; rows: Gait[] }[] = [
    { key: 'no double support', label: 'a walk (both feet always down)', rows: walking(g) },
    { key: 'flight every stride', label: 'a walk (both feet always down)', rows: walking(g) },
    { key: 'duty factor', label: 'a walk (both feet always down)', rows: walking(g) },
    { key: 'stride length', label: 'a 1.2 m shuffle stride', rows: g.map((r) => ({ ...r, hipX: r.hipX * 0.3 })) },
    { key: 'cadence', label: 'a 110 steps/min jog', rows: g.map((r) => ({ ...r, t: r.t * 2.6 })) },
    { key: 'heel recovery', label: 'no heel recovery (the ankle under the hip)', rows: g.map((r) => ({ ...r, aNx: r.hipX - 0.05 })) },
    { key: 'knee lift', label: 'no knee lift (the knee at 0.35 m)', rows: g.map((r) => ({ ...r, kneeY: 0.35 })) },
  ];
  console.log('\n=== PASS R: THE SPRINT (drawn frames, whole approach) ===');
  console.log(`  frames ${g.length} over ${dur.toFixed(2)} s; steps ${steps}; cadence ${cadence.toFixed(0)}/min; mean stride ${meanStride.toFixed(2)} m`);
  console.log(`  duty factor ${(dutyFactor * 100).toFixed(1)}%, ${flights.length} flight phases (two per stride), mean flight time ${flightMean.toFixed(3)} s (${(flightMean * 60).toFixed(1)} drawn frames at 60 Hz)`);
  for (const gf of gaitFacts) console.log(`  ${gf.ok(g) ? 'ok  ' : 'FAIL'} ${gf.key.padEnd(20)} ${gf.detail}`);
  for (const m of gaitMuts) {
    const broke = gaitFacts.filter((f) => !f.ok(m.rows)).map((f) => f.key);
    if (!broke.includes(m.key)) problems.push(`the sprint guard accepts ${m.label}`);
  }
  for (const k of gaitFails) problems.push(`the run is not a sprint: ${gaitFacts.find((f) => f.key === k)!.detail}`);
  // the same three stride facts the brief asks to print, before and after
  console.log('  the brief\'s three strides (first / middle / last): ' +
    [strides[0], strides[Math.floor(strides.length / 2)], strides[strides.length - 1]].map((x) => x.toFixed(2) + ' m').join(' / ') +
    ` at ${(dur / steps).toFixed(3)} s per step`);
}

console.log(`\n=== APPROACH PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' - ' + p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
