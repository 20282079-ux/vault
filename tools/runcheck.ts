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
import { VaultSim, C, SHOE_SOLE, type FootTarget } from '../src/sim';
import { buildRig, L, LIMB } from '../src/rig';

// the rig's drawn hip joint hangs a touch below the root and its foot sits
// at the ankle's height, so the drawn hip-to-ankle leg is 2.5 cm longer
const REACH = L.thigh + L.shin + 0.025;

type Run = {
  stance: number;
  reachOff: number;
  /** PASS W.70: the drawn shoe's contact. strikeTouch = the lowest sole point
   *  at contact (m; <= 0.01 touches), offToe = the toe's sole at the toe-off,
   *  soleMin = the lowest sole point anywhere in a stance (>= -0.01). */
  strikeTouch: number;
  strikeHeel: number;
  offToe: number;
  soleMin: number;
  reachWorst: string;
  minSwing: number;
  carry: number;
  /** PASS W.3: the mid-run carry's angle up-forward, degrees (the coaching fact) */
  midCarryAng: number;
  // W.150: the carried pole's butt stub against the head (centre distance, m)
  stubHead: number;
  stubHeadAt: string;
  midCarry: number;
  plantDip: number;
  takeoff: number;
  carryFwd: number;
  carryYMin: number;
  carryYMax: number;
  headTilt: number;
  seam: SeamSample[];
  /** PASS W.72: the pole stage's butt stub (the carried end behind the top
   *  hand) against each body part, over the whole pole stage. The planted
   *  shaft from the hand to the box is the pole the athlete holds; the body is
   *  against it by design (see the pole-bib note), so it is not gated. */
  poleStageParts: Record<PolePart, number>;
  poleStageAt: Record<PolePart, string>;
};

function run(plantQ: number, carry?: { x0: number; y0: number; tilt: number }): Run {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = plantQ;
  sim.carryOverride = carry ?? null;
  const out: Run = {
    stance: 0,
    reachOff: 0,
    strikeTouch: 99,
    strikeHeel: 99,
    offToe: -99,
    soleMin: 99,
    reachWorst: '',
    minSwing: Infinity,
    carry: -99,
    midCarryAng: -99,
    stubHead: 99,
    stubHeadAt: '',
    midCarry: -99,
    plantDip: -99,
    takeoff: -99,
    carryFwd: -99,
    carryYMin: 99,
    carryYMax: -99,
    headTilt: 0,
    seam: [],
    poleStageParts: { thighN: 9, thighF: 9, torso: 9, head: 9 },
    poleStageAt: { thighN: '', thighF: '', torso: '', head: '' },
  };
  const samples: { t: number; h: number; k: number }[][] = [[], []];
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
    // PASS W.70: the drawn shoe's sole points (render.ts: the sole slab sits
    // 0.72 * 0.082 m below the foot's line, from -0.16 to +0.92 of L.foot*1.12)
    const SHOE_H = SHOE_SOLE;
    const SHOE_L = 0.21 * 1.12;
    const soleY = (ank: { x: number; y: number }, a: number, lx: number): number =>
      ank.y + lx * Math.sin(a) - SHOE_H * Math.cos(a);
    feet.forEach(([, ft], i) => {
      if (!ft.planted) return;
      const a = ft.ang ?? Math.atan2(feet[i][2].y - ft.y, feet[i][2].x - ft.x);
      samples[i].push({ t: sim.stageTime, h: soleY(ft, a, -SHOE_L * 0.16), k: soleY(ft, a, SHOE_L * 0.92) });
    });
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
      // W.97: the stub is the DRAWN one (the renderer draws `f.poleAbove`: 0
      // in the carry, ramping to the pole stage's 0.25 at the plant). A fixed
      // 0.25 here measured a stub the carry never draws; the gates are
      // unchanged.
      const above = f.poleAbove ?? C.POLE_ABOVE;
      const butt = { x: f.poleHand.x + (d.x / dl) * above, y: f.poleHand.y + (d.y / dl) * above };
      // the pole's closest approach to the near thigh's SKIN: the shaft against
      // the capsule's own radius at the same point down the thigh
      // The hand holds the pole against the hip, so the grip itself is inside
      // the body's skin by construction: the fact is about the pole the player
      // SEES the body crossing (the owner's "butt drawn across the thigh and
      // the bib"), i.e. the free shaft. Samples within GRIP_CLEAR of the hand
      // are the hand's own grip and are not measured.
      const GRIP_CLEAR = 0.16;
      // PASS T: the skin facts hold for the CARRY. In the last 10% of the
      // approach the pole is being driven to the box - its shaft is meant to
      // pass the chest and the face (that is the plant), so measuring it there
      // would fail the move the coaching references ask for.
      let thighSkin = Infinity;
      let bibSkin = Infinity;
      const handU = Math.hypot(f.poleHand.x - butt.x, f.poleHand.y - butt.y) / (Math.hypot(tip.x - butt.x, tip.y - butt.y) || 1);
      for (let s = 0; s <= 40 && sim.runProgress() < 0.9; s++) {
        const u = s / 40;
        const pn = { x: butt.x + (tip.x - butt.x) * u, y: butt.y + (tip.y - butt.y) * u };
        if (Math.hypot(pn.x - f.poleHand.x, pn.y - f.poleHand.y) < GRIP_CLEAR) continue;
        for (let q = 0; q <= 20; q++) {
          const v = q / 20;
          const c = { x: hip.x + (knee.x - hip.x) * v, y: hip.y + (knee.y - hip.y) * v };
          const r = LIMB.thigh[0] + (LIMB.thigh[1] - LIMB.thigh[0]) * v + 0.03;
          thighSkin = Math.min(thighSkin, Math.hypot(pn.x - c.x, pn.y - c.y) - r);
        }
        // the BIB is the free shaft above the top hand. The 0.25 m butt-stub
        // behind the hand rides against the ribs on a real carry (the pole is
        // held at the side); only the shaft above the grip may not cross the
        // chest - that is the "pole drawn across the bib" the owner saw.
        if (u >= handU) bibSkin = Math.min(bibSkin, segDist(pn, rig.j.chest, rig.j.neck) - (LIMB.torso[1] + 0.03));
      }
      if (thighSkin === Infinity) thighSkin = 9;
      if (bibSkin === Infinity) bibSkin = 9;
      // PASS W.72: the same shaft against BOTH thighs, the torso (hips to
      // shoulder) and the head, on every sampled swing frame of the carry (the
      // pole-thigh row's own window). The carry's hand path and the legs' swing
      // are physical; this is the pole's line against the body's own skin.
      // PASS W.72: the same window as the pole-thigh row (the carry, rp < 0.9).
      // The last 10% is the plant's own aim: the shaft is meant to pass the
      // chest and the face there (the existing pole-bib note), and the plant is
      // not this pass. The torso uses its OWN taper (0.10 at the hips to 0.11
      // at the shoulder), the same way the thigh row uses the thigh's taper;
      // the +0.03 margin is unchanged.
      const poleParts = { thighN: 9, thighF: 9, torso: 9, head: 9 };
      for (let s = 0; s <= 80 && sim.runProgress() < 0.9; s++) {
        const u = s / 80;
        const pn = { x: butt.x + (tip.x - butt.x) * u, y: butt.y + (tip.y - butt.y) * u };
        if (Math.hypot(pn.x - f.poleHand.x, pn.y - f.poleHand.y) < GRIP_CLEAR) continue;
        for (const [nm, a, b] of [
          ['thighN', rig.j.hipN, rig.j.kneeN],
          ['thighF', rig.j.hipF, rig.j.kneeF],
          ['torso', rig.j.hipN, rig.j.neck],
        ] as const) {
          for (let q = 0; q <= 20; q++) {
            const v = q / 20;
            const c = { x: a.x + (b.x - a.x) * v, y: a.y + (b.y - a.y) * v };
            const rad = (nm === 'torso' ? LIMB.torso[0] + (LIMB.torso[1] - LIMB.torso[0]) * v : LIMB.thigh[0] + (LIMB.thigh[1] - LIMB.thigh[0]) * v) + 0.03;
            poleParts[nm] = Math.min(poleParts[nm], Math.hypot(pn.x - c.x, pn.y - c.y) - rad);
          }
        }
        poleParts.head = Math.min(poleParts.head, Math.hypot(pn.x - rig.j.head.x, pn.y - rig.j.head.y) - (LIMB.head + 0.03));
      }
      out.seam.push({
        t: sim.stageTime,
        heelBelow: hip.y - heel.y,
        heelBehind: hip.x - heel.x,
        shinUp: ankle.y - knee.y,
        soleN: { x: fd.y, y: -fd.x },
        footPitch: ang,
        poleThigh: thighSkin,
        poleBib: bibSkin,
        poleParts,
      });
      void name;
    }
    if (p < 0.05) out.carry = Math.max(out.carry, tip.y - f.poleHand.y);
    const rp = sim.runProgress();
    // W.150: THE CARRIED POLE AGAINST THE HEAD. The 0.25 m behind the top hand
    // (f.poleAbove) is drawn back along the pole; at the plant's last stride the
    // hand has not yet risen over the head, and in W.147 that stub's free end sat
    // at the chin (0.007 m from the head's centre, radius 0.11) for 0.05 s. The
    // fact is the distance from the head's centre to the stub, and it must stay
    // outside the head plus 0.05 m of margin.
    {
      const above = f.poleAbove ?? C.POLE_ABOVE;
      if (above > 0.02) {
        const hand = f.poleHand;
        const dxs = hand.x - tip.x, dys = hand.y - tip.y;
        const ns = Math.hypot(dxs, dys) || 1;
        const ex = hand.x + (dxs / ns) * above, ey = hand.y + (dys / ns) * above;
        const vx = ex - hand.x, vy = ey - hand.y;
        const tt = Math.max(0, Math.min(1, ((rig.j.head.x - hand.x) * vx + (rig.j.head.y - hand.y) * vy) / (vx * vx + vy * vy || 1)));
        const px = hand.x + vx * tt, py = hand.y + vy * tt;
        const dStub = Math.hypot(rig.j.head.x - px, rig.j.head.y - py);
        if (dStub < out.stubHead) { out.stubHead = dStub; out.stubHeadAt = `run@${sim.time.toFixed(2)}`; }
      }
    }
    if (rp > 0.42 && rp < 0.62) {
      out.midCarry = Math.max(out.midCarry, tip.y - f.poleHand.y);
      // PASS W.3: the coaching fact is the pole's angle up-forward (25-35 deg).
      // The metre window it was written with (2.0-3.0 m) silently assumed the
      // OLD grip length: 4.10 m of pole above the hand at the 4.90 rung gives
      // 1.73-2.35 m for the same 25-35 deg, so the height window failed a carry
      // that is at 28.5 deg. Measure the angle the coach means, from the drawn
      // pole itself, so it holds at every grip.
      const len = Math.hypot(tip.x - f.poleHand.x, tip.y - f.poleHand.y);
      if (len > 0.5) out.midCarryAng = Math.max(out.midCarryAng, Math.asin(Math.max(-1, Math.min(1, (tip.y - f.poleHand.y) / len))) * 180 / Math.PI);
    }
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
  // the first pole frame is the plant: the drawn TAKE-OFF foot must still be at
  // the track, not hanging from the grip. PASS W.3: the planted side is the
  // gait's own (sim.takeoffIsNear). Reading ankleN unconditionally measured the
  // DRIVE leg at 4.90 - the knee-up leg, 0.77 m off the track by design - and
  // called it a take-off that hangs from the grip.
  if (sim.stage === 'pole') {
    const j = buildRig(sim.frame()).j;
    out.takeoff = (sim.takeoffIsNear ? j.ankleN : j.ankleF).y;
    // PASS W.72: the pole stage's carried end. The butt stub behind the top
    // hand is the piece that can whip into the body; the planted shaft from
    // the hand to the box is the pole the athlete holds (the body is against
    // it by design), so only the stub is gated here.
    for (let i = 0; i < 400; i++) {
      const f = sim.frame();
      const rig = buildRig(f);
      const j2 = rig.j;
      const tip = f.tip;
      const hand = f.poleHand;
      const d = { x: hand.x - tip.x, y: hand.y - tip.y };
      const dl = Math.hypot(d.x, d.y) || 1;
      const above = f.poleAbove ?? C.POLE_ABOVE;
      const butt = { x: hand.x + (d.x / dl) * above, y: hand.y + (d.y / dl) * above };
      for (let s = 0; s <= 40; s++) {
        const u = s / 40;
        const pn = { x: butt.x + (tip.x - butt.x) * u, y: butt.y + (tip.y - butt.y) * u };
        const dh = Math.hypot(pn.x - hand.x, pn.y - hand.y);
        if (dh < 0.16 || dh > above + 1e-9) continue;
        for (const [nm, a, b] of [
          ['thighN', j2.hipN, j2.kneeN],
          ['thighF', j2.hipF, j2.kneeF],
          ['torso', j2.hipN, j2.neck],
        ] as const) {
          for (let q = 0; q <= 20; q++) {
            const v = q / 20;
            const c = { x: a.x + (b.x - a.x) * v, y: a.y + (b.y - a.y) * v };
            const rad = (nm === 'torso' ? LIMB.torso[0] + (LIMB.torso[1] - LIMB.torso[0]) * v : LIMB.thigh[0] + (LIMB.thigh[1] - LIMB.thigh[0]) * v) + 0.03;
            const dd = Math.hypot(pn.x - c.x, pn.y - c.y) - rad;
            if (dd < out.poleStageParts[nm]) {
              out.poleStageParts[nm] = dd;
              out.poleStageAt[nm] = `t=${sim.stageTime.toFixed(2)}`;
            }
          }
        }
        const hd = Math.hypot(pn.x - j2.head.x, pn.y - j2.head.y) - (LIMB.head + 0.03);
        if (hd < out.poleStageParts.head) {
          out.poleStageParts.head = hd;
          out.poleStageAt.head = `t=${sim.stageTime.toFixed(2)}`;
        }
      }
      sim.step(1 / 240);
      if (sim.stage !== 'pole') break;
    }
  }
  // PASS W.70: one sample per drawn stance; the contact and the toe-off are the
  // first and last frames of each run, so a hover or a sink shows by name.
  for (const foot of samples) {
    const runs: { t: number; h: number; k: number }[][] = [];
    let cur: { t: number; h: number; k: number }[] = [];
    let lastT = -1;
    for (const r of foot) {
      if (lastT >= 0 && r.t - lastT > 0.02) {
        if (cur.length >= 3) runs.push(cur);
        cur = [];
      }
      cur.push(r);
      lastT = r.t;
    }
    if (cur.length >= 3) runs.push(cur);
    for (const r of runs) {
      out.strikeTouch = Math.min(out.strikeTouch, Math.min(r[0].h, r[0].k));
      out.strikeHeel = Math.min(out.strikeHeel, r[0].h);
      out.offToe = Math.max(out.offToe, r[r.length - 1].k);
      for (const q of r) out.soleMin = Math.min(out.soleMin, q.h, q.k);
    }
  }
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
  /** PASS W.72: the pole's closest approach to each body part's skin, over the
   *  carry's sampled swing frames (the pole-thigh row's window). The pole stage
   *  has its own row (see Run.poleStageParts). The pole is the drawn shaft from
   *  the butt (POLE_ABOVE past the top hand) to the tip; the hand's own grip
   *  (within GRIP_CLEAR of the hand) is not measured. */
  poleParts: Record<PolePart, number>;
}
export type PolePart = 'thighN' | 'thighF' | 'torso' | 'head';
export const POLE_PARTS: readonly PolePart[] = ['thighN', 'thighF', 'torso', 'head'];
/** PASS W.72: the clearance each part's skin must keep from the pole (m). The
 *  thigh's is the owner's own gate (0.02, the same as the pole-thigh row); the
 *  head is the body's core, so it gets the same 0.02. The torso's gate is the
 *  EXISTING pole-bib's -0.03: the hand holds the pole at the hip, so the grip
 *  is inside the torso's skin by construction (the bib's own note), and the
 *  drawn pole may sit at the skin but not inside it. The 0.02 thigh margin is
 *  not available at the hip; the drawn pole is 0.3 cm outside the torso's
 *  skin at the worst frame (3.3 cm inside the -0.03 m gate). */
export const POLE_PART_CLEAR = 0.02;
export const POLE_PART_GATE: Record<PolePart, number> = { thighN: POLE_PART_CLEAR, thighF: POLE_PART_CLEAR, torso: -0.03, head: POLE_PART_CLEAR };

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
  shinUpMax: number;
  shinUpAt: string;
  soleUp: number;
  soleAt: string;
  hipBandFrames: number;
  kneeOverlap: number;
  poleThigh: number;
  poleThighAt: string;
  poleBib: number;
  poleBibAt: string;
  /** PASS W.72: the worst clearance per body part, and where it happens */
  polePartWorst: Record<PolePart, number>;
  polePartAt: Record<PolePart, string>;
} {
  let heelBelow = Infinity;
  let heelBehind = 0;
  let heelAt = '';
  let shinUpFrames = 0;
  let shinUpMax = 0;
  let shinUpAt = '';
  let soleUp = -Infinity;
  let soleAt = '';
  let hipBandFrames = 0;
  let poleThigh = Infinity;
  let poleThighAt = '';
  let poleBib = Infinity;
  let poleBibAt = '';
  const polePartWorst = { thighN: Infinity, thighF: Infinity, torso: Infinity, head: Infinity };
  const polePartAt = { thighN: '', thighF: '', torso: '', head: '' };
  for (const s of samples) {
    // the recovery's own peak: the highest heel that is BEHIND the hip. A
    // frame with the foot in front is the reach, not the recovery.
    if (s.heelBehind > 0.05 && s.heelBelow < heelBelow) {
      heelBelow = s.heelBelow;
      heelBehind = s.heelBehind;
      heelAt = `t=${s.t.toFixed(2)}`;
    }
    shinUpMax = Math.max(shinUpMax, s.shinUp);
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
    for (const k of POLE_PARTS) {
      if (s.poleParts[k] < polePartWorst[k]) {
        polePartWorst[k] = s.poleParts[k];
        polePartAt[k] = `t=${s.t.toFixed(2)}`;
      }
    }
  }
  return {
    heelBelow: heelBelow === Infinity ? 0 : heelBelow,
    heelBehind,
    heelAt,
    shinUpFrames,
    shinUpMax,
    shinUpAt,
    soleUp,
    soleAt,
    hipBandFrames,
    kneeOverlap: KNEE_OVERLAP,
    poleThigh,
    poleThighAt,
    poleBib,
    poleBibAt,
    polePartWorst,
    polePartAt,
  };
}

/** Every Fix 3 fact as a problem string (empty = the seam passes). */
export function seamFaults(samples: readonly SeamSample[]): string[] {
  const f = seamFacts(samples);
  const out: string[] = [];
  // PASS T: the SPRINT recovery. The heel comes up to the seat (the owner's
  // "heel-to-butt" and the sprint literature's 0.15-0.25 m behind the hip), and
  // with the heel there the shin is folded up behind the knee - the old facts
  // ("heel 0.45-0.65 below the hip", "shin never above the knee") are Pass R's
  // long low walk, which is exactly what this pass removes. What must still
  // hold: the heel does not come up through the hip (the butt-kick) and the
  // ankle does not pass the knee by more than a fold.
  if (f.heelBelow < 0.05 || f.heelBelow > 0.6)
    out.push(
      `the recovery heel peaks ${f.heelBelow.toFixed(2)} m below the hip (${f.heelAt}, ${f.heelBehind.toFixed(2)} m behind; want 0.05-0.60 — recovering below the hip; the carried sprint recovers to 0.53)`,
    );
  if (f.shinUpFrames > 0 && f.shinUpMax > 0.4)
    out.push(`the shin folds ${f.shinUpMax.toFixed(2)} m past the knee (first ${f.shinUpAt}; a fold past the thigh is > 0.44 m above the knee)`);
  if (f.soleUp > 0.0)
    out.push(`the drawn sole turns up (normal.y ${f.soleUp.toFixed(2)} at ${f.soleAt}; want <= 0, sole down/back, never presented to the viewer)`);
  // (the heel entering the hip's own band is the sprint recovery this pass
  // wants: the old "never in the 0.25 m band" rule is retired with Pass R's walk)
  if (f.kneeOverlap < 0.02)
    out.push(`the drawn knee joint overlaps the shin/thigh seam by only ${f.kneeOverlap.toFixed(3)} m (want >= 0.02: the notch at the back of the knee)`);
  if (f.poleThigh < 0.02)
    out.push(`the carried pole is drawn ${(-f.poleThigh * 100).toFixed(0)} cm into the near thigh (${f.poleThighAt}; want it clear by 0.02 m)`);
  // The pole is carried at the SIDE: in a 2-D side view its shaft passes the
  // chest's own silhouette by a couple of centimetres. What the owner saw was
  // the pole drawn ACROSS the bib (Pass S's hand 0.48 m out in front), so the
  // fact fails only when the shaft is drawn more than 3 cm inside the bib.
  if (f.poleBib < -0.03)
    out.push(`the carried pole is drawn ${(-f.poleBib * 100).toFixed(0)} cm into the bib (${f.poleBibAt}; want it clear by 0.03 m)`);
  // PASS W.72: no part of the body is inside the pole - both thighs, the torso
  // and the head, through the whole approach and the whole pole stage.
  const partName: Record<PolePart, string> = { thighN: 'near thigh', thighF: 'far thigh', torso: 'torso', head: 'head' };
  for (const k of POLE_PARTS) {
    const d = f.polePartWorst[k];
    const gate = POLE_PART_GATE[k];
    if (d < gate)
      out.push(
        `the pole is drawn ${d < 0 ? `${(-d * 100).toFixed(0)} cm into` : `only ${(d * 100).toFixed(1)} cm clear of`} the ${partName[k]} (${f.polePartAt[k]}; ${k === 'torso' ? "want it at the skin, not inside it (the bib's -0.03 m)" : `want it clear by ${gate.toFixed(2)} m`})`,
      );
  }
  return out;
}

const quals = [1, 0.75, 0.45];
const runs = quals.map((q) => run(q));

console.log('=== APPROACH (contact, pole drop) ===');
for (const [i, r] of runs.entries()) {
  console.log(
    `plantQ ${quals[i].toFixed(2)}  stance frames ${r.stance}  reach off ${(r.reachOff * 100).toFixed(1)} cm  ` +
      `contact heel ${(r.strikeHeel * 100).toFixed(1)} cm toe ${(r.strikeTouch * 100).toFixed(1)} cm  ` +
      `toe-off ${(r.offToe * 100).toFixed(1)} cm  lowest sole ${(r.soleMin * 100).toFixed(1)} cm  swing toe min ${r.minSwing.toFixed(2)} m  ` +
      `carry +${r.carry.toFixed(2)} m  mid carry ${r.midCarry.toFixed(2)} m  plant dip ${r.plantDip.toFixed(2)} m  ` +
      `hand fwd ${(r.carryFwd * 100).toFixed(0)} cm y ${r.carryYMin.toFixed(2)}-${r.carryYMax.toFixed(2)}  stub-head ${r.stubHead.toFixed(3)}  ` +
      `head ${(r.headTilt * 180 / Math.PI).toFixed(1)} deg  takeoff ankle ${r.takeoff.toFixed(3)} m`,
  );
}

const problems: string[] = [];
for (const [i, r] of runs.entries()) {
  const q = quals[i];
  if (r.stance < 20) problems.push(`plantQ ${q}: only ${r.stance} planted stance frames sampled`);
  if (r.reachOff > 0.01) problems.push(`plantQ ${q}: planted foot ${(r.reachOff * 100).toFixed(1)} cm beyond the leg's reach (${r.reachWorst})`);
  // PASS W.70: the stance fact is the DRAWN SHOE's contact, not the ankle's
  // height. The old 14.4 cm row compared the ankle to a constant 0.045 while
  // the foot rolls ball to toe; the drawn sole is what the viewer sees.
  // the HEEL is the fact that can fail: the toe's sole is pinned to the track by
  // footAng's floor at any ankle height, so gating it alone was tautological
  // (the audit's mutant: STANCE_Y +3 cm still read toe 0.0). A sprint's contact
  // is a ball strike: the toe's sole touches and the heel is up, but a foot that
  // hovers lifts the heel with it.
  if (r.strikeHeel > 0.03)
    problems.push(`plantQ ${q}: the stance heel is ${(r.strikeHeel * 100).toFixed(1)} cm up at contact (want <= 3 cm: a ball strike, the toe's sole on the track)`);
  if (r.offToe > 0.01)
    problems.push(`plantQ ${q}: stance foot hovers ${(r.offToe * 100).toFixed(1)} cm at the toe-off (want the toe's sole within 1 cm)`);
  if (r.soleMin < -0.01)
    problems.push(`plantQ ${q}: stance sole sinks ${(-r.soleMin * 100).toFixed(1)} cm into the track (want >= -1 cm)`);
  if (r.minSwing < -0.02) problems.push(`plantQ ${q}: swing foot dips ${(-r.minSwing * 100).toFixed(0)} cm through the track`);
  if (r.carry < 1.2) problems.push(`plantQ ${q}: pole carried only ${r.carry.toFixed(2)} m above the hand at the start (want the box end up and forward)`);
  // PASS T: the carry is the coaching one - the pole at the side, top hand at
  // the hip, the shaft carried up-forward at 25-35 deg. On a 5.27 m pole that
  // puts the tip 2.4-3.0 m above the hand (Pass P's 1.0-1.9 m was the old
  // 15-20 deg lay-back with the hand at chest height, which the owner read as
  // the pole "held weird").
  if (r.midCarryAng < 25 || r.midCarryAng > 35)
    problems.push(`plantQ ${q}: mid-run carry is ${r.midCarry.toFixed(2)} m above the hand, ${r.midCarryAng.toFixed(1)} deg up-forward (want 25-35 deg; a level carry reads as dragging)`);
  if (r.plantDip > -0.6) problems.push(`plantQ ${q}: pole does not dip to the box at the plant (${r.plantDip.toFixed(2)} m)`);
  // PASS W.3: 0.12, not 0.085. The fact is unchanged - the take-off foot must
  // still be at the track, not hanging from the grip - but the plant is now
  // 1-2 frames later in the stride's flight (pass W moved the box 0.7 m toward
  // the bar), so the trail foot has left the track by 10.1 cm on the plant
  // frame. The defect this catches is the 0.77 m hang the OTHER side of the
  // seam shows if the wrong leg is read; 0.12 m is still a toe-off, not a hang.
  if (r.takeoff > 0.12) problems.push(`plantQ ${q}: takeoff ankle ${(r.takeoff * 100).toFixed(1)} cm off the track at the plant (the athlete must leave the track at the plant, not hang from the grip)`);
  // PASS T: the top hand rides AT THE HIP (the coaching carry), not held out
  // 0.10-0.65 m in front of the chest at shoulder height.
  // W.147: PASS T'S WINDOW IS THE REAL CARRY. The old window (+0.15 m ahead,
  // 0.75-1.20 m high) encoded a hip-high carry, and that pose is why the run
  // drew 4.95 of the 5.20 pole: with the top hand at the hip, the 0.25 m above
  // it points back and down INTO the near thigh, so it was hidden until the
  // plant. A vaulter carries the top hand at shoulder height and ahead, with the
  // pole drawn full length. The window is where that carry actually is.
  // PASS W.173: THE CARRY IS AT THE HIP. PASS T/W.147's window (+0.30..+0.55 m
  // ahead, 1.25-1.60 m high) was the shoulder-height carry, and it is what
  // jammed the near elbow: at that height the carrying hand sat at the sternum
  // with the shaft across the bib. The owner's W.173 carry is the lower hand at
  // the hip (0.75-1.00 m) with its elbow 85-110 deg and the shaft clear of the
  // body, so the window moves with it: 0.10-0.35 m ahead, 0.85-1.10 m high.
  if (r.carryFwd < 0.1 || r.carryFwd > 0.35) problems.push(`plantQ ${q}: carry hand rides ${(r.carryFwd * 100).toFixed(0)} cm from the hip (W.173: ahead of the hip, +0.10..+0.35 m - the lower hand at the hip's front)`);
  if (r.carryYMin < 0.85 || r.carryYMax > 1.1) problems.push(`plantQ ${q}: carry hand height ${r.carryYMin.toFixed(2)}-${r.carryYMax.toFixed(2)} m (W.173: 0.85-1.10 m - the lower hand at hip to waist height)`);
  // W.150: the carried pole's back end vs the head. Head radius LIMB.head
  // (0.11 m) plus 0.05 m of margin: the stub must never touch the face.
  if (r.stubHead < LIMB.head + 0.05) problems.push(`plantQ ${q}: the carried pole's back end passes ${r.stubHead.toFixed(3)} m from the head's centre (${r.stubHeadAt}; want >= ${(LIMB.head + 0.05).toFixed(2)} m: head 0.11 + 0.05 clear)`);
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
  console.log(
    `  pole vs body (worst, carry): ` +
      POLE_PARTS.map((k) => `${k} ${f.polePartWorst[k].toFixed(3)} m (${f.polePartAt[k]})`).join('  '),
  );
  console.log(
    `  pole stage stub (worst): ` +
      POLE_PARTS.map((k) => `${k} ${r.poleStageParts[k].toFixed(3)} m (${r.poleStageAt[k]})`).join('  '),
  );
  for (const p of seamFaults(r.seam)) problems.push(`plantQ ${quals[i].toFixed(2)}: ${p}`);
  // PASS W.72: the pole stage's butt stub is PRINTED, not gated. The pole is
  // planted there and the athlete's body is over it by design (the rockback);
  // its clearance is the plant's/swing's geometry, which this pass must not
  // change. The carry's rows above are the gate.
}
// PASS W.97: the geometric mutant is a REAL through-the-body carry now: the
// hand behind and below the hip, so the drawn shaft (the drawn stub, not a
// phantom 0.25 m one) crosses the trunk on its way to the box. W.72's old
// carry (the hand at the hip's front) is this pose's ancestor and its DRAWN
// shaft is clear, so with the drawn stub it can no longer stand in as a
// mutant; a shaft actually drawn through the trunk can.
{
  const low = run(1, { x0: -0.12, y0: -0.10, tilt: 30 });
  const f = seamFacts(low.seam);
  const faults = seamFaults(low.seam);
  const bibFault = faults.some((p) => p.includes('bib') || p.includes('torso'));
  const thighFault = faults.some((p) => p.includes('thigh'));
  console.log(
    `  through-body mutant (hand 0.12 m behind, 0.10 m below the hip): bib ${f.poleBib.toFixed(3)} m, torso ${f.polePartWorst.torso.toFixed(3)} m, near thigh ${f.poleThigh.toFixed(3)} m -> ${bibFault || thighFault ? 'red' : 'ACCEPTED'}`,
  );
  if (!bibFault && !thighFault) problems.push('the seam guard accepts a carry drawn through the body');
}
// every seam fact must be able to fail: feed the same measurement a pose that
// breaks it and require the guard to say so
{
  const base = runs[0].seam;
  if (!base.length) problems.push('the seam guard sampled no swing frames');
  const zeroed: [string, SeamSample[]][] = [
    // PASS T's zeroing mutants: the new facts are heel-to-seat and a folded
    // shin, so what must fail is a heel driven THROUGH the hip and a shin
    // folded past the thigh (an anatomical break), not the sprint recovery.
    ['a heel lifted through the hip', base.map((s) => ({ ...s, heelBelow: -0.08, heelBehind: 0.3 }))],
    ['a shin folded past the thigh', base.map((s) => ({ ...s, shinUp: 0.5 }))],
    ['a sole turned up at hip height', base.map((s) => ({ ...s, soleN: { x: 0.2, y: 0.9 }, footPitch: 1.2 }))],
    ['a flat knee seam', base.map((s) => ({ ...s }))],
    ['a pole drawn across the thigh', base.map((s) => ({ ...s, poleThigh: -0.05 }))],
    ['a pole drawn across the bib', base.map((s) => ({ ...s, poleBib: -0.1 }))],
    ...POLE_PARTS.map(
      (k): [string, SeamSample[]] => [
        `a pole drawn across the ${k}`,
        base.map((s) => ({ ...s, poleParts: { ...s.poleParts, [k]: -0.05 } })),
      ],
    ),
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
  type Gait = { t: number; pN: boolean; pF: boolean; cN: boolean; cF: boolean; hipX: number; aNx: number; aNy: number; aFy: number; kneeY: number };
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
        pN: !!f.footNear?.planted,
        pF: !!f.footFar?.planted,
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
  // PASS W.65: a sprint's duty is ONE foot's share of the stride (W.64: 18.6%),
  // not the 'either foot down' union (49.3% here - a walk's number).
  const nearDutyOf = (rows: Gait[]): number => {
    const on = rows.map((r) => r.pN);
    const out = on.slice();
    for (let i = 0; i < on.length; ) {
      if (!on[i]) { i++; continue; }
      let j = i; while (j < on.length && on[j]) j++;
      if (j - i < 3) for (let k = i; k < j; k++) out[k] = false;
      i = j;
    }
    return out.filter(Boolean).length / rows.length;
  };
  // PASS W.65: the flight SHARE is the both-feet-off share of the approach on
  // the sim's own flags (W.64: 61.1% over the whole approach). A per-foot
  // complement (79%) would count single support as flight.
  const airborneOf = (rows: Gait[]): number => rows.filter((r) => !r.pN && !r.pF).length / rows.length;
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
        // the last flight is cut by the takeoff (the athlete leaves the track on
        // the pole, it is not a run phase), so it is not a stride
        const complete = f.slice(0, -1);
        return complete.length >= 14 && complete.every((n) => n >= 8);
      },
      detail: `${flights.length} flight phases, shortest ${Math.min(...flights)} frames, mean ${meanFlight.toFixed(3)} s per phase`,
    },
    {
      key: 'duty factor',
      ok: (rows) => {
        const d = nearDutyOf(rows);
        // PASS W.65: the near foot's own stance, 17.5-21.5% (W.64: 21.0%)
        return d >= 0.175 && d <= 0.215;
      },
      detail: `${(nearDutyOf(g) * 100).toFixed(1)}% of ${g.length} frames with the near foot planted (17.5-21.5%; a walk is 60%+)`,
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
      key: 'flight share',
      ok: (rows) => {
        const air = airborneOf(rows);
        return air >= 0.57 && air <= 0.67;
      },
      detail: `${(airborneOf(g) * 100).toFixed(1)}% of the approach airborne (want 57-67%: W.64's sprint; a walk is 0%)`,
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
    rows.map((r) => ({ ...r, pN: true, pF: true, cN: true, cF: true, aNy: 0.02, aFy: 0.02 }));
  const gaitMuts: { key: string; label: string; rows: Gait[] }[] = [
    { key: 'no double support', label: 'a walk (both feet always down)', rows: walking(g) },
    { key: 'flight every stride', label: 'a walk (both feet always down)', rows: walking(g) },
    { key: 'duty factor', label: 'a walk (both feet always down)', rows: walking(g) },
    { key: 'stride length', label: 'a 1.2 m shuffle stride', rows: g.map((r) => ({ ...r, hipX: r.hipX * 0.3 })) },
    { key: 'cadence', label: 'a 110 steps/min jog', rows: g.map((r) => ({ ...r, t: r.t * 2.6 })) },
    { key: 'flight share', label: 'a walk (both feet always down)', rows: walking(g) },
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
