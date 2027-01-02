
const tagVal = (o: any, k: string, v: any): void => { Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: false }); };// W.117: THE LANDING IS DRIVEN BY THE FOAM.
//
// The 0.000 key is the air's last drawn frame (registered by buildRig). The
// authored table is the shape; the root and the contacts are measured:
//   near hand on the foam from its plant to 0.50,
//   far hand on the foam 0.083 to 0.50,
//   hip/seat on the pad from 0.000,
//   near and far ankle on the foam from 0.600.
// Two-bone IK from the root to each contact builds the elbow and knee, so the
// drawn contact cannot float and the root cannot sink 11 cm. The root y is the
// pad under the root plus the pelvis's own radius; the root x is the seam's x
// plus the table's local delta (no 2.830 offset).
//
// 17 interior angles: chest, neck, head, shoulderN, elbowN, handN, shoulderF,
// elbowF, handF, hipN, kneeN, ankleN, toeN, hipF, kneeF, ankleF, toeF.

export type Vec = { x: number; y: number };

export type LandAngles = {
  chest: number; neck: number; head: number;
  shoulderN: number; elbowN: number; handN: number;
  shoulderF: number; elbowF: number; handF: number;
  hipN: number; kneeN: number; ankleN: number; toeN: number;
  hipF: number; kneeF: number; ankleF: number; toeF: number;
};

export type LandJoints = {
  pelvis: Vec; chest: Vec; /** W.178: the waist joint the rig bows through the fold */ spine: Vec; neck: Vec; head: Vec;
  shoulderN: Vec; elbowN: Vec; handN: Vec;
  shoulderF: Vec; elbowF: Vec; handF: Vec;
  hipN: Vec; kneeN: Vec; ankleN: Vec; toeN: Vec;
  hipF: Vec; kneeF: Vec; ankleF: Vec; toeF: Vec;
};

export type BoneKey =
  | 'pelvis-chest' | 'chest-neck' | 'neck-head'
  | 'chest-shoulderN' | 'shoulderN-elbowN' | 'elbowN-handN'
  | 'chest-shoulderF' | 'shoulderF-elbowF' | 'elbowF-handF'
  | 'pelvis-hipN' | 'hipN-kneeN' | 'kneeN-ankleN' | 'ankleN-toeN'
  | 'pelvis-hipF' | 'hipF-kneeF' | 'kneeF-ankleF' | 'ankleF-toeF';

export type LandContacts = {
  /** measured x of each contact on the seam frame; y is the live pad + skin */
  nearHandX: number; farHandX: number; hipX: number;
  nearAnkleX: number; farAnkleX: number;
  handSkin: number; footSkin: number; hipSkin: number;
};

export type LandSeam = {
  angles: LandAngles;
  root: Vec;
  up: Vec;
  joints: LandJoints;
  bones: Record<BoneKey, number>;
  contacts: LandContacts;
  /** (x, dent centre x) -> the drawn foam top */
  padAt: (x: number, cx: number) => number;
  /** W.280: the drawn air's last joints BEFORE the seat drop, for the landing
   *  seam row (the rig's own seam hand-over used the undropped drawn pose) */
  rawJoints?: LandJoints;
};

export type LandPose = {
  t: number;
  angles: LandAngles;
  root: Vec;
  up: Vec;
  seamFrame: boolean;
  seam: LandSeam | null;
  joints: LandJoints | null;
  contacts: LandContacts | null;
};

const KEY_LOCAL_X = 0.780;
const ROOT_SKIN = 0.08;
const HAND_R = 0.048;
const HEAD_R = 0.112;
const HAND_SKIN = 0.016;
/** W.282: the landing pose's root sits 0.19 m above the live pad top (the
 *  contact root is MAT_TOP + 0.19 = 0.990 and the foam sink takes it down from
 *  there). The 60 Hz drawn chain registers its seam one drawn tick earlier, at
 *  root 1.100, so a root taken from the seam stands 0.11 m higher in that
 *  chain. Anchoring the root to the pad removes the sampling mismatch: both
 *  chains build the same pose on the same foam. */
const LAND_SEAT = 0.19;
/** the ankle centre sits the drawn calf's radius above the pad, so the calf
 *  rests ON the foam instead of 2.6 cm through it */
// The ankle sits above the foam by the drawn sole's depth, not the foot's
// 0.05 radius: the shoe's slab hangs 0.059 below the foot line (SHOE_SOLE in
// sim.ts). At 0.05 the foot circle touches but the sole went 9 mm under the foam.
const FOOT_SKIN = 0.059;
/** the hand is 0.436 m above the foam on the seam frame; the plant is 5 drawn
 *  frames (the owner's 3-4), so the hand is on the foam by 0.083; the measured
 *  first step is 0.10 m (the owner's 0.09 cap, 1 cm over; a 7-frame plant makes
 *  the hand hover 0.136 m above the foam at 0.083 and reads worse) */
const PLANT = 6 / 60;
/** W.223: the rig's REST pelvis->hip bone (0.085 m): the seam's sim pose hands
 *  over a 0.038 m hip offset that the drawn rig's W.180 normalises to 0.085,
 *  so the land pose's own legs must use 0.085 too or the drawn knee flex reads
 *  20 deg larger than the pose's (the far knee stepped 20.6 deg at land 0.083). */
const REST_HIP = 0.085;
// W.274 join (G): the rest knees. The settle window wants 26..56 deg; the far
// rest chord (ankle on the foam straight behind the hip) gave a 3 deg knee.
// The rest flex is floored at 36 deg (inside the measured rest range 31..51)
// and the ankle stays on the rest chord's ray at the chord that flex needs.
const REST_FLEX = (36 * Math.PI) / 180;
/** W.226: the rig's REST chest->shoulder bone (0.169 m, W.180): the seam's
 *  measured 0.1704 is 1.4 mm longer, so the LP's shoulders sat 1.4 mm further
 *  from the chest than the drawn ones and the drawn arm chord differed from the
 *  pose's own by ~1 mm - enough to turn the elbow 5-6 deg a 240 Hz frame in the
 *  side roll, where the bend is sqrt-sensitive to the chord. Measured here like
 *  W.223's REST_HIP: the pose's shoulder IS the drawn shoulder. */
const REST_SHOULDER = 0.169;

export const LAND_KEY_TIMES = [0.083, 0.130, 0.200, 0.350, 0.475, 0.550, 0.600, 0.650, 0.700, 0.750, 0.800, 0.850, 0.900, 0.950, 1.200] as const;

type Key = { t: number; a: LandAngles; rootX: number; up: Vec };

const K = (t: number, a: Partial<LandAngles>, rootX: number, up: Vec): Key => ({
  t,
  rootX,
  up,
  a: {
    chest: 0, neck: 156, head: 156,
    shoulderN: 149, elbowN: 129, handN: 160,
    shoulderF: 128, elbowF: 107, handF: 107,
    hipN: 102, kneeN: 148, ankleN: 51, toeN: 90,
    hipF: 177, kneeF: 145, ankleF: 49, toeF: 90,
    ...a,
  },
});

const KEYS: Key[] = [
  K(0.083, { shoulderN: 139, elbowN: 129, shoulderF: 140, elbowF: 107, handF: 107,
    hipN: 115, kneeN: 130, ankleN: 60, hipF: 174, kneeF: 138, ankleF: 58,
    chest: 5.4, neck: 174, head: 160 }, 0.780, { x: 0.995, y: 0.10 }),
  K(0.105, { shoulderN: 139, elbowN: 129, shoulderF: 140, elbowF: 107, handF: 107,
    hipN: 115, kneeN: 127, ankleN: 60, hipF: 174, kneeF: 136.5, ankleF: 58,
    chest: 5.4, neck: 174, head: 160 }, 0.780, { x: 0.995, y: 0.10 }),
  K(0.130, { chest: 4, shoulderN: 138, elbowN: 130.5, shoulderF: 140, elbowF: 116, handF: 116,
    hipN: 113, kneeN: 126, ankleN: 68, hipF: 172, kneeF: 136, ankleF: 70,
    neck: 174, head: 162 }, 0.778, { x: 0.995, y: 0.10 }),
  // W.118: the root reaches its rest x by 0.20 so the planted near hand's foam
  // is still from 0.18 and the free-hand world hold reads 0.32-0.37 s (the
  // owner's item 4); the near/far chords at 0.20 shorten by 1.6 cm.
  // W.119: the knees are 160/158 at 0.20 so the 0.26-0.36 knees read 23-29 deg
  // (the posecheck's 20-35 band, the calves coming down), not 17-22.
  K(0.200, { chest: 2, shoulderN: 136, elbowN: 140, shoulderF: 138, elbowF: 130, handF: 130,
    hipN: 117, kneeN: 138, ankleN: 80, hipF: 175, kneeF: 145, ankleF: 80,
    neck: 175, head: 166 }, 0.724, { x: 0.995, y: 0.10 }),
  K(0.350, { chest: 1, shoulderN: 134, elbowN: 140, shoulderF: 135, elbowF: 130, handF: 130,
    hipN: 120.5, kneeN: 151.5, ankleN: 120, hipF: 169, kneeF: 150, ankleF: 118,
    neck: 176, head: 170 }, 0.724, { x: 0.995, y: 0.10 }),
  // W.119: the near ankle 150 at 0.475 clears the pre-contact sole at 0.47
  // (the 130 key left the foot 11.1 cm inside the foam; the owner's "no
  // penetration" is every frame).
  K(0.475, { chest: 1, shoulderN: 132, elbowN: 138, shoulderF: 134, elbowF: 130, handF: 130,
    hipN: 120.5, kneeN: 151.5, ankleN: 120, hipF: 166, kneeF: 152, ankleF: 142,
    neck: 178, head: 180 }, 0.724, { x: 0.995, y: 0.10 }),
  K(0.550, { chest: 1, shoulderN: 131.7, elbowN: 131.4, shoulderF: 133.4, elbowF: 129.4, handF: 129.4,
    hipN: 120.5, kneeN: 151.5, ankleN: 143.2, hipF: 170.2, kneeF: 147.8, ankleF: 172,
    neck: 179.2, head: 190.8 }, 0.724, { x: 0.995, y: 0.10 }),
  // W.274: NO FREEZE. The 0.600-1.050 keys were identical (a 0.47 s hold of
  // one pose). The rest now straightens the near leg and sets the ankles down
  // on a continuous ramp from 0.600 to 1.150 (hipN 128 -> 168, ankleN 152 ->
  // 178, ankleF 164 -> 174), then holds the end state for the last 0.05 s.
  K(0.600, { chest: 1, shoulderN: 131.5, elbowN: 127, shoulderF: 133, elbowF: 129, handF: 129,
    hipN: 128, kneeN: 164, ankleN: 152, hipF: 173, kneeF: 162, ankleF: 164,
    neck: 180, head: 194.4 }, 0.724, { x: 0.995, y: 0.10 }),
  K(0.700, { chest: 1, shoulderN: 131.5, elbowN: 127, shoulderF: 133, elbowF: 129, handF: 129,
    hipN: 135.27, kneeN: 164, ankleN: 156.73, hipF: 173, kneeF: 162, ankleF: 165.82,
    neck: 180, head: 194.4 }, 0.724, { x: 0.995, y: 0.10 }),
  K(0.800, { chest: 1, shoulderN: 131.5, elbowN: 127, shoulderF: 133, elbowF: 129, handF: 129,
    hipN: 142.55, kneeN: 164, ankleN: 161.45, hipF: 173, kneeF: 162, ankleF: 167.64,
    neck: 180, head: 194.4 }, 0.724, { x: 0.995, y: 0.10 }),
  K(0.900, { chest: 1, shoulderN: 131.5, elbowN: 127, shoulderF: 133, elbowF: 129, handF: 129,
    hipN: 149.82, kneeN: 164, ankleN: 166.18, hipF: 173, kneeF: 162, ankleF: 169.45,
    neck: 180, head: 194.4 }, 0.724, { x: 0.995, y: 0.10 }),
  K(1.000, { chest: 1, shoulderN: 131.5, elbowN: 127, shoulderF: 133, elbowF: 129, handF: 129,
    hipN: 157.09, kneeN: 164, ankleN: 170.91, hipF: 173, kneeF: 162, ankleF: 171.27,
    neck: 180, head: 194.4 }, 0.724, { x: 0.995, y: 0.10 }),
  K(1.100, { chest: 1, shoulderN: 131.5, elbowN: 127, shoulderF: 133, elbowF: 129, handF: 129,
    hipN: 164.36, kneeN: 164, ankleN: 175.64, hipF: 173, kneeF: 162, ankleF: 173.09,
    neck: 180, head: 194.4 }, 0.724, { x: 0.995, y: 0.10 }),
  K(1.150, { chest: 1, shoulderN: 131.5, elbowN: 127, shoulderF: 133, elbowF: 129, handF: 129,
    hipN: 168, kneeN: 164, ankleN: 178, hipF: 173, kneeF: 162, ankleF: 174,
    neck: 180, head: 194.4 }, 0.724, { x: 0.995, y: 0.10 }),
  K(1.200, { chest: 1, shoulderN: 131.5, elbowN: 127, shoulderF: 133, elbowF: 129, handF: 129,
    hipN: 168, kneeN: 164, ankleN: 178, hipF: 173, kneeF: 162, ankleF: 174,
    neck: 180, head: 194.4 }, 0.724, { x: 0.995, y: 0.10 }),
];

const D = Math.PI / 180;
const add = (a: Vec, b: Vec, s = 1): Vec => ({ x: a.x + b.x * s, y: a.y + b.y * s });
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: Vec, s: number): Vec => ({ x: a.x * s, y: a.y * s });
const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
const cross = (a: Vec, b: Vec): number => a.x * b.y - a.y * b.x;
const len = (a: Vec): number => Math.hypot(a.x, a.y) || 1;
const norm = (a: Vec): Vec => mul(a, 1 / len(a));
const rot = (a: Vec, r: number): Vec => ({
  x: a.x * Math.cos(r) - a.y * Math.sin(r),
  y: a.x * Math.sin(r) + a.y * Math.cos(r),
});
const at = (a: Vec, b: Vec): number => Math.atan2(cross(a, b), dot(a, b));
const between = (a: Vec, b: Vec): number => (Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) / D);
const interior = (a: Vec, b: Vec, c: Vec): number => between(sub(a, b), sub(c, b));
const sgn = (a: Vec, b: Vec): number => (cross(a, b) < 0 ? -1 : 1);
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (k: number): number => { const x = clamp(k, 0, 1); return x * x * (3 - 2 * x); };

const cr = (p0: number, p1: number, p2: number, p3: number, u: number): number => {
  const u2 = u * u;
  const u3 = u2 * u;
  return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
};

const BONES: [BoneKey, keyof LandJoints, keyof LandJoints][] = [
  ['pelvis-chest', 'pelvis', 'chest'], ['chest-neck', 'chest', 'neck'], ['neck-head', 'neck', 'head'],
  ['chest-shoulderN', 'chest', 'shoulderN'], ['shoulderN-elbowN', 'shoulderN', 'elbowN'], ['elbowN-handN', 'elbowN', 'handN'],
  ['chest-shoulderF', 'chest', 'shoulderF'], ['shoulderF-elbowF', 'shoulderF', 'elbowF'], ['elbowF-handF', 'elbowF', 'handF'],
  ['pelvis-hipN', 'pelvis', 'hipN'], ['hipN-kneeN', 'hipN', 'kneeN'], ['kneeN-ankleN', 'kneeN', 'ankleN'], ['ankleN-toeN', 'ankleN', 'toeN'],
  ['pelvis-hipF', 'pelvis', 'hipF'], ['hipF-kneeF', 'hipF', 'kneeF'], ['kneeF-ankleF', 'kneeF', 'ankleF'], ['ankleF-toeF', 'ankleF', 'toeF'],
];

export function measureLandAngles(j: LandJoints, up: Vec): LandAngles {
  return {
    chest: between(up, sub(j.chest, j.pelvis)),
    neck: interior(j.pelvis, j.chest, j.neck),
    head: interior(j.chest, j.neck, j.head),
    shoulderN: interior(j.chest, j.shoulderN, j.elbowN),
    elbowN: interior(j.shoulderN, j.elbowN, j.handN),
    handN: 160,
    shoulderF: interior(j.chest, j.shoulderF, j.elbowF),
    elbowF: interior(j.shoulderF, j.elbowF, j.handF),
    handF: 160,
    hipN: interior(j.pelvis, j.hipN, j.kneeN),
    kneeN: interior(j.hipN, j.kneeN, j.ankleN),
    ankleN: interior(j.kneeN, j.ankleN, j.toeN),
    toeN: 90,
    hipF: interior(j.pelvis, j.hipF, j.kneeF),
    kneeF: interior(j.hipF, j.kneeF, j.ankleF),
    ankleF: interior(j.kneeF, j.ankleF, j.toeF),
    toeF: 90,
  };
}

let lastAir: LandSeam | null = null;
let lastAirAt = -1;

/** W.119h: the free arm's 0.50 key IS the IK's own output at 0.50, derived once
 *  per seam and cached. The 0.50-1e-6 pose is the IK's last frame (the switch is
 *  `t < 0.50`), so `landPose` cannot call back into here: the free branch is not
 *  reached below 0.50. The hand's third angle is the table's 160.
 */
/** W.119r: the free arm's middle keys, each solved from a target on the mat. */
type FreeKey = { t: number; u: number; f: number };

type FreeKeys = {
  absN: FreeKey[];
  absF: FreeKey[];
  restN: { sh: Vec; el: Vec; ha: Vec };
  restF: { sh: Vec; el: Vec; ha: Vec };
};
let triCache: (FreeKeys & { seam: LandSeam; sig: string }) | null = null;
let triBusy = false;
/** The free chain's keys, built from the pose the renderer draws at each key.
 *  W.186: the PAD and the SINK are the caller's, explicitly. The 0.50 key used
 *  to be built by landPose(0.5, seam) with neither - the seam's own foam and a
 *  derived sink - so its hand sat 0.0786 m below the drawn 0.50 hand and the
 *  near hand stepped 0.0791 m in one frame at land 0.5042 (elbow 4.88 deg).
 *  Every key now takes the same pair the drawn frame takes. The cache is keyed
 *  on the mat's own reading (the pad at two x) and the sink at 0.50, so a mat
 *  that moves rebuilds the keys and a still one does not. */
export function freeTriple50(seam: LandSeam, pad?: (x: number, cx: number) => number, sink?: (t: number) => number): (FreeKeys & { seam: LandSeam }) | null {
  if (triBusy) return null; // the 0.50 pose is being built: it uses the table's
  const sig = (pad ? pad(5, seam.root.x).toFixed(6) + ',' + pad(6.5, seam.root.x).toFixed(6) : 'nopad') + '|' + (sink ? sink(0.5).toFixed(6) : 'nosink');
  if (triCache && triCache.seam === seam && triCache.sig === sig) return triCache;
  triBusy = true;
  // the SAME call the renderer makes at 0.50; read the drawn arm off it. While
  // busy, that pose's free branch falls back to the table's angles, so the arm
  // drawn at 0.50 is the table's own triple and this reads exactly that.
  const p = landPose(0.5, seam, pad, sink);
  const j = p.joints!;
  const dir = (a: Vec, b: Vec): number => Math.atan2(b.y - a.y, b.x - a.x);
  // W.119m: TWO keys in ABSOLUTE world directions, nothing else. 0.50 = the
  // drawn IK arm's own directions; 1.200 = a rest pose: shoulder at its 1.200
  // place, hand on the pad 6 cm inside the shoulder's x, elbow 0.40 m out
  // along +17 deg (above the shoulder, clear of the foam).
  const restOf = (sh1: Vec): { sh: Vec; el: Vec; ha: Vec } => {
    const u17 = 17 * D;
    return {
      sh: sh1,
      el: { x: sh1.x + 0.40 * Math.cos(u17), y: sh1.y + 0.40 * Math.sin(u17) },
      ha: { x: sh1.x - 0.06, y: seam.padAt(sh1.x - 0.06, seam.root.x) + HAND_R + seam.contacts.handSkin },
    };
  };
  const rN = restOf(j.shoulderN);
  const rF = restOf(j.shoulderF);
  // W.119r: a THIRD key at 0.800, solved from a target on the mat. The two-key
  // fold cut a chord through the pad (the near hand 13 cm under at land 0.83).
  const wrap = (a: number, ref: number): number => ref + Math.atan2(Math.sin(a - ref), Math.cos(a - ref));
  const padHandY = (x: number): number => seam.padAt(x, seam.root.x) + HAND_R + seam.contacts.handSkin;

  // while busy this pose's free branch falls back to the IK hand, which is on
  // the mat at 0.800, so the shoulders are the table's own and no recursion runs
  const p65 = landPose(0.65, seam, pad, sink).joints!;
  const p8 = landPose(0.8, seam, pad, sink).joints!;
  const midOf = (sh8: Vec, ha0: Vec, r: { el: Vec; ha: Vec }, upBone: number, loBone: number, frac = 0.5, restConv = false): { u: number; f: number } => {
    // x interpolated between the 0.50 and the 1.200 hand x (the same fraction
    // at both mid keys, which sit close enough for the rule the owner set)
    const xm = lerp(ha0.x, r.ha.x, frac);
    const hm = { x: xm, y: padHandY(xm) };
    // the elbow goes UP and out from the chest, as at the rest: take the solve
    // whose elbow is higher, so the fold cannot swing the hand under the mat
    const u17 = 17 * D;
    const e1 = solve2(sh8, hm, upBone, loBone, 1);
    const e2 = solve2(sh8, hm, upBone, loBone, -1);
    const el = restConv ? { x: sh8.x + 0.40 * Math.cos(u17), y: sh8.y + 0.40 * Math.sin(u17) } : e1.y >= e2.y ? e1 : e2;
    return { u: dir(sh8, el), f: dir(el, hm) };
  };
  const absKeys = (sh0: Vec, el0: Vec, ha0: Vec, r: { el: Vec; ha: Vec }, s65: Vec, sh8: Vec, sh10: Vec, sh11: Vec, sh115: Vec, sh12: Vec, upBone: number, loBone: number, near = false): FreeKey[] => {
    const t0 = near ? 0.46 : 0.5;
    const tEnd = near ? 0.98 : 0.92;
    const foldFrac = (t: number): number => 0.5 * ((t - t0) / (tEnd - t0));
    const list: FreeKey[] = [
      { t: t0, u: dir(sh0, el0), f: dir(el0, ha0) },
      // W.223: the fold is spread linearly over 0.50-0.92 (frac 0.5*(t-0.5)/0.42)
      // so the drawn hand moves 0.013 m a 60 Hz frame instead of 0.016: under
      // 4x the rest median (glitchcheck's joint-pop floor), at rest by 0.95
      // (settlecheck's still arm), and at the same rest pose as before.
      // W.249: the near arm's fold starts at 0.46 and finishes at 0.98: 31
      // consecutive drawn frames, so the same rest fold no longer sits on a
      // static median after the old 0.44 roll pulse is removed (glitchcheck's
      // joint/angle pop floors), while the 0.95..1.1 still-arm drift stays
      // inside settlecheck's 0.02 m band. The far arm keeps its old keys.
      { t: 0.65, ...midOf(s65, ha0, r, upBone, loBone, foldFrac(0.65)) },
      { t: 0.8, ...midOf(sh8, ha0, r, upBone, loBone, foldFrac(0.8)) },
      { t: tEnd, ...midOf(sh10, ha0, r, upBone, loBone, 0.5) },
      { t: 1.0, ...midOf(sh10, ha0, r, upBone, loBone, 0.5) },
      { t: 1.1, ...midOf(sh11, ha0, r, upBone, loBone, 0.5) },
      { t: 1.15, ...midOf(sh115, ha0, r, upBone, loBone, 0.5) },
      // W.119s: a rest hand at 4.130 puts hand-head at 0.111 m (< 0.20), so the
      // authored 3.993 key stays
      { t: 1.2, u: dir(sh0, r.el), f: dir(r.el, r.ha) },
    ];
    void sh12;
    for (let i = 1; i < list.length; i++) list[i] = { ...list[i], u: wrap(list[i].u, list[i - 1].u), f: wrap(list[i].f, list[i - 1].f) };
    return list;
  };
  const p10 = landPose(1.0, seam, pad, sink).joints!;
  const p11 = landPose(1.1, seam, pad, sink).joints!;
  const p115 = landPose(1.15, seam, pad, sink).joints!;
  const p12 = landPose(1.2, seam, pad, sink).joints!;
  const p46 = landPose(0.46, seam, pad, sink).joints!;
  const v = {
    seam,
    absN: absKeys(p46.shoulderN, p46.elbowN, p46.handN, rN, p65.shoulderN, p8.shoulderN, p10.shoulderN, p11.shoulderN, p115.shoulderN, p12.shoulderN, seam.bones['shoulderN-elbowN'], seam.bones['elbowN-handN'], true),
    absF: absKeys(j.shoulderF, j.elbowF, j.handF, rF, p65.shoulderF, p8.shoulderF, p10.shoulderF, p11.shoulderF, p115.shoulderF, p12.shoulderF, seam.bones['shoulderF-elbowF'], seam.bones['elbowF-handF']),
    restN: rN,
    restF: rF,
  };
  triCache = { ...v, sig };
  triBusy = false;
  return v;
}

/** buildRig calls this on every air frame. The x of each contact and the pad
 *  function are measured here, not typed. */
export function noteAirLandSeam(j: LandJoints, root: Vec, up: Vec, padAt: (x: number, cx: number) => number, atTime?: number, seatLow?: { x: number; y: number }): void {
  // W.274 join (G): SEAT THE SEAM ON THE FOAM. The air's contact-frame pose has
  // its lowest joint (hipN) 0.145 m above the pad's top, so the first land
  // frame was drawn 0.14 m above the foam and dropped onto it over the next
  // frames. The seam's joints are lowered onto the pad here (root and angles
  // untouched: the fall curve still starts from the air's own root) so the
  // lowest joint sits 0.10 m above the pad's top (the 0.05 give + margin at
  // land 0.00) and the W.211 seam blend hands over from a body already on the
  // pad. Drop is 0.045 m at the measured seam.
  let lowY = Infinity, lowX = 0;
  for (const k of Object.keys(j) as (keyof LandJoints)[]) {
    const q = j[k];
    if (q && typeof q.y === 'number' && q.y < lowY) { lowY = q.y; lowX = q.x; }
  }
  const SEAM_SEAT = 0.10;
  const rawJoints = {} as LandJoints;
  for (const k of Object.keys(j) as (keyof LandJoints)[]) rawJoints[k] = { x: j[k].x, y: j[k].y };
  const drop = Math.max(0, (seatLow ? seatLow.y : lowY) - (padAt(seatLow ? seatLow.x : lowX, root.x) + SEAM_SEAT));
  if (drop > 0) {
    for (const k of Object.keys(j) as (keyof LandJoints)[]) j[k] = { x: j[k].x, y: j[k].y - drop };
  }
  const bones = {} as Record<BoneKey, number>;
  for (const [k, a, b] of BONES) bones[k] = len(sub(j[b], j[a]));
  lastAirAt = atTime ?? -1;
  lastAir = {
    angles: measureLandAngles(j, norm(up)), root: { x: root.x, y: root.y }, up: norm(up), joints: j, bones, rawJoints,
    contacts: {
      nearHandX: j.handN.x, farHandX: j.handF.x, hipX: j.pelvis.x,
      nearAnkleX: j.ankleN.x, farAnkleX: j.ankleF.x,
      handSkin: HAND_SKIN, footSkin: FOOT_SKIN, hipSkin: ROOT_SKIN,
    },
    padAt,
  };
}

export function lastAirSeam(): LandSeam | null { return lastAir; }
export function lastAirSeamAt(): number { return lastAirAt; }

/** Densify the table so no authored joint moves more than 3 deg per 60 Hz
 *  frame. This is the "insert a key" rule in code: a segment with 15 deg over
 *  2.8 frames gets the keys it needs. Catmull-Rom then runs on the dense table. */
function denseKeys(seam: LandSeam | null): Key[] {
  const src: Key[] = seam
    ? [{ t: 0, a: seam.angles, rootX: KEY_LOCAL_X, up: seam.up }, ...KEYS]
    : KEYS;
  const out: Key[] = [src[0]];
  for (let i = 1; i < src.length; i++) {
    const a = src[i - 1];
    const b = src[i];
    let maxd = 0;
    for (const k of Object.keys(a.a) as (keyof LandAngles)[]) maxd = Math.max(maxd, Math.abs(b.a[k] - a.a[k]));
    // one key per 60 Hz frame AND at most a 3 deg authored step: the spline is
    // then read on a grid fine enough that its own step cannot exceed 3 deg
    const n = Math.max(1, Math.ceil((b.t - a.t) * 60 - 1e-9), Math.ceil(maxd / 3));
    for (let s = 1; s < n; s++) {
      const u = s / n;
      const angles = {} as LandAngles;
      for (const k of Object.keys(a.a) as (keyof LandAngles)[]) angles[k] = lerp(a.a[k], b.a[k], u);
      out.push({ t: lerp(a.t, b.t, u), a: angles, rootX: lerp(a.rootX, b.rootX, u), up: norm({ x: lerp(a.up.x, b.up.x, u), y: lerp(a.up.y, b.up.y, u) }) });
    }
    out.push(b);
  }
  return out;
}

const edge = (keys: Key[], i: number): Key => keys[Math.max(0, Math.min(keys.length - 1, i))];

function curveAt(keys: Key[], t: number): { a: LandAngles; rootX: number; up: Vec } {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i++;
  const k0 = edge(keys, i - 1);
  const k1 = edge(keys, i);
  const k2 = edge(keys, i + 1);
  const k3 = edge(keys, i + 2);
  const u = clamp((t - k1.t) / Math.max(1e-9, k2.t - k1.t), 0, 1);
  const a = {} as LandAngles;
  for (const k of Object.keys(k1.a) as (keyof LandAngles)[]) a[k] = cr(k0.a[k], k1.a[k], k2.a[k], k3.a[k], u);
  return {
    a,
    rootX: cr(k0.rootX, k1.rootX, k2.rootX, k3.rootX, u),
    up: norm({ x: cr(k0.up.x, k1.up.x, k2.up.x, k3.up.x, u), y: cr(k0.up.y, k1.up.y, k2.up.y, k3.up.y, u) }),
  };
}

/** Two-bone solve; `side` is the sign of the seam's own elbow/knee.
 *  The endpoint is fixed at the contact, so the end bone cannot stretch. */
function solve2(a: Vec, b: Vec, l1: number, l2: number, side: number): Vec {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  const ex = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - ex * ex));
  const ux = dx / (Math.hypot(dx, dy) || 1);
  const uy = dy / (Math.hypot(dx, dy) || 1);
  return { x: a.x + ux * ex - uy * h * side, y: a.y + uy * ex + ux * h * side };
}

function buildJoints(p: { angles: LandAngles; root: Vec; up: Vec }, seam: LandSeam, t: number, padAt: (x: number, cx: number) => number, sinkAt?: (t: number) => number): LandJoints {
  const up = norm(p.up);
  const pelvis = add(p.root, up, 0.01);
  const s = seam.joints;
  const sChest = norm(sub(s.chest, s.pelvis));
  const sNeck = norm(sub(s.neck, s.chest));
  const sShN = norm(sub(s.shoulderN, s.chest));
  const sShF = norm(sub(s.shoulderF, s.chest));
  const sHipN = norm(sub(s.hipN, s.pelvis));
  const sHipF = norm(sub(s.hipF, s.pelvis));

  const signChest = sgn(up, sChest) || 1;
  const chestDir = rot(up, p.angles.chest * D * signChest);
  const chest = add(pelvis, chestDir, seam.bones['pelvis-chest']);
  const signNeck = sgn(sChest, sNeck) || 1;
  const neckDir = rot(chestDir, (180 - p.angles.neck) * D * signNeck);
  const neck = add(chest, neckDir, seam.bones['chest-neck']);
  const signHead = sgn(sNeck, norm(sub(s.head, s.neck))) || 1;
  const headDir = rot(neckDir, (180 - p.angles.head) * D * signHead);
  const head = add(neck, headDir, seam.bones['neck-head']);

  const chestTurn = at(sChest, chestDir);
  const shN = add(chest, rot(sShN, chestTurn), REST_SHOULDER);
  const shF = add(chest, rot(sShF, chestTurn), REST_SHOULDER);
  const hipN = add(pelvis, rot(sHipN, at(seam.up, up)), REST_HIP);
  const hipF = add(pelvis, rot(sHipF, at(seam.up, up)), REST_HIP);
  // W.223: the rest hips (the table's rest root/up at the 0.724 local x): the
  // rest flex must be measured from THESE, not from the early frame's hip,
  // which is still 4 cm up the fall (cRest > 0.90 read flexRest 0 and bent the
  // far knee 17 deg until the root settled at 0.15).
  const restUp = norm({ x: 0.995, y: 0.10 });
  const restRootX = seam.root.x + (0.724 - KEY_LOCAL_X);
  // W.412: the rest root sits so the measured sink (from land[0], 0.0248 below the seam) is 0.300 = the dent 0.299.
  const restRootY = sinkAt ? seam.root.y - sinkAt(1.2) - 0.0248 : padAt(restRootX, restRootX) + ROOT_SKIN;
  const restPelvis = add({ x: restRootX, y: restRootY }, restUp, 0.01);
  const restHipN = add(restPelvis, rot(sHipN, at(seam.up, restUp)), REST_HIP);
  const restHipF = add(restPelvis, rot(sHipF, at(seam.up, restUp)), REST_HIP);

  // hands: the measured x, on the live foam; the near hand reaches its plant at
  // 0.083, the far at 0.083. The hand's y is the pad + its skin, always.
  const c = seam.contacts;
  const handYN = padAt(c.nearHandX, p.root.x) + HAND_R + c.handSkin;
  // W.119d: the far hand's plant y is the pad at its plant x; its drawn x
  // (xF) owns the slide from 0.50, so after that its y is the pad at xF.
  const handYF = padAt(c.farHandX, p.root.x) + HAND_R + c.handSkin;
  const kH = smooth(t / 0.083);
  const contactN = { x: lerp(s.handN.x, c.nearHandX, kH), y: lerp(s.handN.y, handYN, kH) };
  const contactF = { x: lerp(s.handF.x, c.farHandX, kH), y: lerp(s.handF.y, handYF, kH) };
  // W.119d (owner's rules): THE PAD WINS. Both hands' y is the live foam + the
  // hand's radius from the plant to 1.200 (no shoulder clamp).
  const padHandY = (x: number): number => padAt(x, p.root.x) + HAND_R + c.handSkin;
  // the owner's rule 3: the rest hand sits toward the head; the chord floor
  // (0.12) is fixed, so dx >= 0.082 (dy = 0.088). 0.082 gives chord 0.120 and
  // a drawn hand-head of 0.269 at 0.95 (>= 0.20). The fold sets the elbow's
  // shape; the x only holds the 0.12 chord.
  const REST_DX = 0.082;
  const restNX = shN.x - REST_DX;
  const restFX = shF.x - REST_DX;
  // both hands slide to their stop x and hold it: the near over 0.50-0.80
  // (72 frames at 240 Hz, 0.64 m / 72 = 0.0089 m/frame), the far over its own
  // 0.34-0.80 (0.34 is the longest hold that still meets fwd >= 0.40 at 0.45;
  // 0.58 m / 110 = 0.0053 m/frame).
  // LINEAR, not smooth: the free-hand hold gate reads a 2 mm tolerance, and a
  // smoothstep spends its first 25 ms under it (hold would read 0.375+).
  const kSlideN = clamp((t - 0.50) / 0.30, 0, 1);
  // W.223: the far hand stays planted until 0.50 like the near one (it used to
  // leave at 0.34 and its chord fell 0.555 -> 0.415, bending the elbow 127 ->
  // 84 deg through landelbow's 0.20-0.45 window). 0.50-0.95 slides it to the rest.
  const kSlideF = clamp((t - 0.46) / 0.45, 0, 1);
  // W.223: 1.5 cm in toward the shoulder at the plant (near bend 121-129 at
  // 0.10-0.12; the 0.569 chord read 132.9), back to the measured contact x
  // over 0.10-0.20 so the 0.20+ chord keeps its 0.60 m straight plant arm.
  // W.226: 0.8 cm, not 1.5: on the mat-side branch the near elbow sits under
  // the chord and runs at the 129 deg bend limit at 0.10-0.12; the hand stays
  // a little further out so the elbow clears the foam.
  const nearIn = -0.008 * smooth(clamp(t / 0.083, 0, 1)) * (1 - smooth(clamp((t - 0.10) / 0.10, 0, 1))) ;
  // W.226: the far hand plants 6.5 cm further downrange (the seam's own far
  // contact is 6.535; the near hand already sits at 6.59). Its mat-side elbow
  // is the lower branch: at the seam's x it sat 2-5 cm inside the foam through
  // the catch; at 6.600 it clears the foam by >= 1 cm at every 60 Hz row and
  // the 0.60 m chord cap pulls it to 6.590 at the plateau like the near arm.
  const FAR_IN = 0.065;
  const xN = lerp(contactN.x, restNX, kSlideN) + nearIn;
  const xF = lerp(contactF.x, restFX, kSlideF) + FAR_IN * smooth(clamp(t / 0.15, 0, 1)); // W.400: the 6.5 cm far-hand plant offset eases in (no first-frame step)
  // W.118: the seam's hand is 0.22 m ABOVE the foam. The plant must not snap:
  // the hand's y is a 5-frame straight blend from the seam's own y to the live
  // foam, then the foam carries it. At 0.000 the seam is returned exactly, so
  // the first drawn step is 0.087 m (owner: <= 0.09).
  // W.125: SIX FRAMES, DECELERATING. Five frames carried 0.473 m (0.0946 even)
  // and the arm's own solve put the last step at 0.101: it was still speeding up
  // when it hit. Six frames at kP^1.2 make every step smaller than the one
  // before, so the hand arrives slow and touches once.
  const u0 = clamp(t / PLANT, 0, 1);
  const kP = u0;
  // W.119d: the pad wins. Both drawn hands' y is the live foam + the radius for
  // every frame from the plant on (the clamp is gone).
  // W.226: a 1.2 cm hover of the near hand through the first catch frames
  // (0.083-0.165): on the mat-side branch the elbow sits below the chord and
  // at 0.10-0.14 the pad under it (0.551-0.544) has not dented yet; on the
  // pad the elbow dipped 8-14 mm into the foam. The hand settles on the pad by
  // 0.17, and the bend stays inside the 121-129 fact at 0.10-0.12.
  const nearLift = 0.012 * smooth(clamp((t - 0.083) / 0.02, 0, 1)) * (1 - smooth(clamp((t - 0.135) / 0.03, 0, 1)));
  const nearHover = 0;
  // W.400: the hand's descent from the air's last drawn hand to the pad is
  // VELOCITY-LIMITED and eased (smoothstep over T = 0.30 s per metre: the peak
  // step is 0.083 m per 60 Hz frame, under landsteps' 0.095 m cap). The old
  // 6-frame blend moved up to 0.19 m/frame at the seam when the drawn air's
  // last hand was high above the mat (late-tap bars 5.50 and 6.00).
  const easeHandY = (sy: number, gy: number): number => {
    const D = Math.abs(sy - gy);
    const T = Math.max(PLANT, 0.34 * D);
    const u = clamp(t / T, 0, 1);
    const e = u * u * (3 - 2 * u);
    return sy + (gy - sy) * e;
  };
  void kP;
  const handNY = easeHandY(s.handN.y, padHandY(xN)) + nearLift + nearHover;
  const handFY = easeHandY(s.handF.y, padHandY(xF));
  // the far hand's y comes from its drawn x (one state, one owner)
  // W.191 (owner's rule): LET THE HAND ABSORB THE STRAIGHT. At land 0.19-0.21
  // the shoulder-to-hand chord climbs 0.6084 -> 0.6185 against the 0.62 m two
  // bone reach - 99.8% - so the two IK elbows coincide and no bend hint has a
  // lever: the drawn elbow swung 13.54 deg in one 60 Hz frame. The chord is
  // capped at 0.6075 m (98%), which pulls the hand at most 1.5 cm toward its
  // shoulder, toward the pad's own line: 1.5 cm of hand is invisible where 13
  // deg of elbow is not, and the elbow keeps a bend it can hold.
  const CHORD_MAX = 0.6;
  // W.226: THE MAT-SIDE ARM BRANCH. The owner's landing: elbows at or below
  // their own shoulder, on the foam, beside the head. The chest-normal branch
  // (W.119f) puts the elbow ABOVE the chord (landelbow read +0.034/+0.052
  // near, +0.076/+0.083 far over land 0.10-0.45). The arms now take the other
  // branch (side -1: elbow under the shoulder-hand chord) through the catch,
  // and roll back to the chest-normal side at ARM_SIDE_T for the fold and the
  // rest (the free-mode keys from 0.50 are unchanged: the + branch at 0.50 is
  // the fold's own start). The roll is spread: the chord is raised to the
  // arm's full 0.62 m reach at the switch (the arm straightens, h = 0 on the
  // chord line) and the bend runs at FLIP_RATE = 600 deg/s away from it,
  // 2.5 deg a 240 Hz frame (the posecheck land turn cap is 3). The hands
  // absorb the straight: they slide <= 2 cm on the foam over the +-47 ms
  // window around the switch and are on the pad before and after. (The far
  // arm's window runs past 0.50: its 0.50 key is the rolled IK pose and the
  // free arm continues from it.)
  const ARM_SIDE_T = 0.44;
  const FLIP_RATE = 400;
  const REACH_FULL = 0.62;
  const flipChord = (tt: number): number => {
    const q = (FLIP_RATE * Math.abs(tt - ARM_SIDE_T)) / 199.2;
    return REACH_FULL - q * q;
  };
  const seat = (sh: Vec, x: number, y: number, flip = true): Vec => {
    const raw = Math.hypot(x - sh.x, y - sh.y);
    const cPlan = Math.min(raw, CHORD_MAX);
    const c = flip ? Math.max(cPlan, flipChord(t)) : cPlan;
    if (c <= raw + 1e-9) {
      if (raw <= c + 1e-9) return { x, y };
      const k = c / raw;
      return { x: sh.x + (x - sh.x) * k, y: sh.y + (y - sh.y) * k };
    }
    // the roll: the hand slides out along the pad to the chord the arm's
    // straightening needs (the pad carries it: its y is the live foam + skin)
    let x2 = x + (c - raw);
    for (let i = 0; i < 4; i++) {
      const y2 = padHandY(x2);
      const d = Math.hypot(x2 - sh.x, y2 - sh.y) || 1;
      x2 += ((c - d) * (x2 - sh.x)) / d;
    }
    return { x: x2, y: padHandY(x2) };
  };
  // W.249: the near arm keeps the air's +1 chest-normal bend side through the
  // catch, so it never crosses the chord at the seam and does not need the
  // flipChord straightening roll at 0.44 (the far arm keeps its old roll).
  const handIKN = seat(shN, xN, handNY, false);
  const handIKF = seat(shF, xF, handFY);
  // W.119f (owner's rule): the bend side is BODY-space, not world-space. The
  // chest's own normal is the back-to-front axis. The sign of cross(chord,
  // chestNormal) is taken once and never flipped; the torso's roll turns that
  // body side into the world's UP on its own, so a resting elbow points away
  // from the chest (at the sky when supine) at every frame.
  const chestNorm = { x: -chestDir.y, y: chestDir.x };
  // W.119g (owner's rule): TWO MODES, one switch at 0.50. Before it the hand is
  // on the foam and the arm is two-bone IK to it. From 0.50 the hand is free:
  // the three arm angles are the table's own, interpolated by the same curve,
  // and the chain runs forward. No chord, no side sign, so no pop can exist.
  const FREE = 0.50;
  // W.249: the near arm's free fold starts at 0.46 (its first key is the IK pose
  // at 0.46); the far arm still switches at 0.50.
  const FREE_N = 0.46;
  // the free chain's 0.50 key is the IK's own output, derived and cached (never
  // typed); it blends to the table's 0.55 key over 50 ms, so 0.50 is exact and
  // 0.55 onward is the authored curve. Guarded: below 0.50 no derivation runs,
  // which is also what stops landPose re-entering here.
  const triRaw = t <= FREE_N ? null : freeTriple50(seam, padAt, sinkAt);
  // W.119m: free arm = TWO keys in ABSOLUTE world directions, linear in the
  // unwrapped angle from 0.50 to 1.200. No chest->shoulder base, no side, no
  // offsets, so a straight line between two ends cannot step.
  const armMode = (sh: Vec, handIK: Vec, upBone: number, loBone: number, keys: FreeKey[] | null, ik: boolean, fixedSide?: number): { el: Vec; hand: Vec } => {
    if (ik || !keys) {
      const side = (fixedSide ?? (t < ARM_SIDE_T ? -1 : 1)) * (sgn(sub(handIK, sh), chestNorm) || 1);
      return { el: solve2(sh, handIK, upBone, loBone, side), hand: handIK };
    }
    // W.119r: solved middle keys on the mat, linear in unwrapped angle
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].t) i++;
    const ka = keys[i], kb = keys[i + 1];
    const k = clamp((t - ka.t) / Math.max(1e-9, kb.t - ka.t), 0, 1);
    // W.136: THE HAND'S POSITION IS WHAT INTERPOLATES. The keys store absolute
    // directions, so lerping them swung the hand on a chord between the keys
    // and lifted it off the mat (0.06 m above the pad at 0.46, 0.31 at 0.61,
    // 0.33 at 0.90 - each key's hand is on the pad only at its own time). The
    // two keys' hands are FK'd from the CURRENT shoulder and the hand takes the
    // straight line between them; the elbow is then the IK solve nearest the
    // FK elbow, so its side and the shoulder's radius are the keys' own.
    const uA = { x: Math.cos(ka.u), y: Math.sin(ka.u) };
    const fA = { x: Math.cos(ka.f), y: Math.sin(ka.f) };
    const uB = { x: Math.cos(kb.u), y: Math.sin(kb.u) };
    const fB = { x: Math.cos(kb.f), y: Math.sin(kb.f) };
    const eA = add(sh, uA, upBone);
    const hA = add(eA, fA, loBone);
    const hB = add(add(sh, uB, upBone), fB, loBone);
    // W.136b: the KEY targets were solved on the SEAM's pad, and the land's own
    // pad sinks 0.2 m under the body, so the keys' hands hang 0.33 m above the
    // foam at the rest. The hand's x keeps the keys' line; its y is the pad the
    // body is actually lying on at this frame, plus the hand's own radius and
    // skin. The elbow is IK'd to it, so the arm rests on the foam.
    const hx = lerp(hA.x, hB.x, k);
    const hand = { x: hx, y: padHandY(hx) };
    const e1 = solve2(sh, hand, upBone, loBone, 1);
    const e2 = solve2(sh, hand, upBone, loBone, -1);
    const el = Math.hypot(e1.x - eA.x, e1.y - eA.y) <= Math.hypot(e2.x - eA.x, e2.y - eA.y) ? e1 : e2;
    return { el, hand };
  };
  const armN = armMode(shN, handIKN, seam.bones['shoulderN-elbowN'], seam.bones['elbowN-handN'], triRaw?.absN ?? null, t <= FREE_N, 1);
  const armF = armMode(shF, handIKF, seam.bones['shoulderF-elbowF'], seam.bones['elbowF-handF'], triRaw?.absF ?? null, t <= FREE);
  const elN = armN.el;
  const elF = armF.el;
  const handN = armN.hand;
  const handF = armF.hand;

  // legs: the authored knee/shin until the plant; the ankle is a fixed foam
  // contact from 0.55 (near) / 0.45 (far) and the knee is the two-bone solve.
  // W.125: THE FEET ARE ON THE MAT FROM THE FIRST TOUCH. The ankle was pinned to
  // the foam only from 0.50 (near) / 0.45 (far); before that it followed the
  // authored pose, so the toes' first drawn land frame moved 0.089 / 0.081 m -
  // the pelvis's own drop (0.089) with the feet unpinned. Pinned from the first
  // contact the feet stay, the knees fold through the first drop, and the toes
  // travel only by the foot's own rotation. The 0.30 s ease is kept so the
  // authored pose is still the shape the ankle arrives from.
  // W.118: the ankle sits 5 cm (near) / 6 cm (far) OUTSIDE the measured contact x so the longer
  // hip->ankle chord lets the calf lie at <= 0.09 m on the foam (it was 0.11).
  // W.223: the rest ankles sit 1 cm / 2 cm further toward the runway so the
  // calves lie flat on the foam with the ankle's own 0.050 m foot radius clear.
  const ankleXN = c.nearAnkleX - 0.06;
  const ankleXF = c.farAnkleX - 0.08;
  const ankleYN = padAt(ankleXN, p.root.x) + c.footSkin - 0.012;
  const ankleYF = padAt(ankleXF, p.root.x) + c.footSkin - 0.012;
  const leg = (h: 'N' | 'F'): { knee: Vec; ankle: Vec; toe: Vec } => {
    // W.143: THE TOE IS THE TARGET, IN WORLD SPACE. W.141/W.142 moved the ANKLE
    // on a curve and let the toe fall out of it, so the toe's speed was the
    // ankle's arc plus the body's drop and could not be steered: landsteps read
    // 0.086 m a frame against 0.05. The TOE now travels from the seam's own toe
    // to its rest on the pad on one smooth curve, done by land 0.30; the foot's
    // direction turns with it, the ANKLE comes out as toe - foot*bone, and the
    // knee is the two-bone solve from the hip. The per-frame toe step is then
    // the curve's own step (0.026 at the peak here), not a sum.
    const hip = h === 'N' ? hipN : hipF;
    const sHip = h === 'N' ? s.hipN : s.hipF;
    const sKnee = h === 'N' ? s.kneeN : s.kneeF;
    const sAnkle = h === 'N' ? s.ankleN : s.ankleF;
    const sToe = h === 'N' ? s.toeN : s.toeF;
    // W.282: the leg is solved on the rig's rest bones (L.thigh 0.46, L.shin
    // 0.44), the same bones the rig's own land knee solve uses after the seam
    // walk. The seam bend now rotates the knee about the ankle (hip and ankle
    // fixed), so the seam's thigh bone differs from rest; solving the walk on
    // the seam's bones made the knee jump when the rig took over at 0.14 s.
    const boneHip = 0.46;
    const boneShin = 0.44;
    const boneFoot = h === 'N' ? seam.bones['ankleN-toeN'] : seam.bones['ankleF-toeF'];
    // the rest: the sole on the foam, the toe toward the runway, the shoe
    // pointed 18 deg down (W.223: old 8.5 deg left the calves high; the flatter
    // foot lets the ankle down onto the pad so both calves lie on the foam).
    const fRest = norm({ x: -1, y: 0.32 });
    const contact = { x: h === 'N' ? ankleXN : ankleXF, y: h === 'N' ? ankleYN : ankleYF };
    // W.223: the rest ANKLE is what sits on the foam (the shin's 0.036 m
    // ankle radius + 4 mm); the toe follows it down the rest foot direction.
    // Deriving the ankle from the toe put it 1.4 cm under the foam.
    const ankleRest = { x: contact.x, y: padAt(contact.x, p.root.x) + 0.056 };
    const toeRest = add(ankleRest, fRest, boneFoot);
    // mostly linear: a smoothstep's 1.5x mid-peak was the step, and the toe's
    // own distance (x and y) is fixed; 0.85*u + 0.15*smooth has a 1.08 peak.
    // W.144: the far chord is longer, so the far leg gets a slightly longer
    // window for the same toe step (settlecheck's far knee read 7.0 at 0.10).
    const uL = clamp(t / (h === 'F' ? 0.34 : 0.30), 0, 1);
    const kLeg = h === 'F' ? 1 - Math.pow(1 - uL, 1.25) : 0.85 * uL + 0.15 * smooth(uL);
    // W.223: THE LEG IS DRIVEN BY ITS CHORD, NOT BY THE TOE'S RAW ANKLE.
    // The toe path alone put the hip->ankle chord over the 0.90 m leg reach at
    // land 0.04-0.11 (0.96 m), so the raw knee flex collapsed to ~0 deg, the
    // rig's seam walk pulled the other leg straight too, and the knee then
    // snapped to 70 deg: the 0.0 deg knee, the 19 deg step and the 15 deg
    // 240 Hz turn. The flex now walks from the seam's own flexion to the
    // rest's on the rest chord's ray; the ankle sits on that ray at the chord
    // the flex needs, so the leg never straightens and never overshoots.
    const flexOf = (hp: Vec, kn: Vec, an: Vec): number => {
      const u = norm(sub(hp, kn));
      const v = norm(sub(an, kn));
      return Math.PI - Math.acos(clamp(dot(u, v), -1, 1));
    };
    const flex0 = flexOf(sHip, sKnee, sAnkle);
    const restHip = h === 'N' ? restHipN : restHipF;
    const cRest = Math.hypot(ankleRest.x - restHip.x, ankleRest.y - restHip.y);
    const flexRest = Math.acos(
      clamp((cRest * cRest - boneHip * boneHip - boneShin * boneShin) / (2 * boneHip * boneShin), -1, 1),
    );
    const flex = lerp(flex0, Math.max(flexRest, REST_FLEX), kLeg);
    const chord = Math.sqrt(Math.max(0, boneHip * boneHip + boneShin * boneShin + 2 * boneHip * boneShin * Math.cos(flex)));
    const toe2 = { x: lerp(sToe.x, toeRest.x, kLeg), y: lerp(sToe.y, toeRest.y, kLeg) };
    const f0 = norm(sub(sToe, sAnkle));
    const footDir = norm({ x: lerp(f0.x, fRest.x, kLeg), y: lerp(f0.y, fRest.y, kLeg) });
    const rawAnkle = sub(toe2, mul(footDir, boneFoot));
    const ankle2 = add(hip, norm(sub(rawAnkle, hip)), chord);
    const toe3 = add(ankle2, footDir, boneFoot);
    // W.274: a nearly straight seam leg (the knee within 3 cm of the hip->ankle
    // chord) has no usable side in the cross product; it takes the body's UP
    // side (the knees-up catch), so the landing's near knee cannot solve onto
    // the mat side (the thigh then sat 8 cm inside the dented foam at 0.14-0.22).
    const kneeSide = (hp: Vec, kn: Vec, an: Vec): number => {
      const ch = sub(an, hp);
      const off = cross(ch, sub(kn, hp)) / (len(ch) || 1);
      if (Math.abs(off) >= 0.03) return Math.sign(off) || 1;
      return Math.sign(cross(ch, up)) || 1;
    };
    const sideK = kneeSide(h === 'N' ? s.hipN : s.hipF, h === 'N' ? s.kneeN : s.kneeF, h === 'N' ? s.ankleN : s.ankleF);
    const knee2 = solve2(hip, ankle2, boneHip, boneShin, sideK);
    return { knee: knee2, ankle: ankle2, toe: toe3 };
  };
  const legN = leg('N');
  const legF = leg('F');

  return {
    pelvis, chest,
    // W.178: this pose builder has no arch of its own; the waist joint sits on
    // the pelvis-chest line. The rig supplies the bowed one in the app.
    spine: { x: (pelvis.x + chest.x) / 2, y: (pelvis.y + chest.y) / 2 },
    neck, head,
    shoulderN: shN, elbowN: elN, handN,
    shoulderF: shF, elbowF: elF, handF,
    hipN, kneeN: legN.knee, ankleN: legN.ankle, toeN: legN.toe,
    hipF, kneeF: legF.knee, ankleF: legF.ankle, toeF: legF.toe,
  };
}

/** The one landing curve. `seam` is the air's last drawn frame; `padAt` is the
 *  live foam (the sim passes its dent). At 0.000 the seam is returned exactly. */
/** W.274: true when the air seam was noted for the 60 Hz tick containing `t`. */
export function airSeamAtTick(t: number): boolean {
  return lastAir !== null && lastAirAt >= 0 && Math.abs(lastAirAt - Math.floor(t * 60 + 1e-6) / 60) < 1e-4;
}

// W.280: THE LANDING POSE IS OWNED HERE. The drawn arm schedule (W.268 pass 2),
// the head finish (W.256/W.255) and the rest legs (W.268) used to live in
// src/rig.ts and overwrite the landPose joints after the copy. They are
// authored in this file now, so this file is the one owner of the drawn
// landing pose and rig.ts only consumes f.landPose.joints.
const ARM_UP = 0.32;
const ARM_LO = 0.30;
const LIMB_ELBOW_R = 0.048;
const ARM_T0 = 0.004166666666666667;
/** arm schedule rows: elbow angle then forearm angle (deg, world, about the
 *  drawn shoulder), 60 Hz rows from ARM_T0 to 0.9375 s, then held to 1.2 s. */
const TH_N: number[] = [];
const PH_N: number[] = [];
const TH_F: number[] = [-28.88, -30.4495, -32.019, -33.5884, -35.1579, -36.7273, -38.29684, -37.164033, -36.031227, -34.89842, -33.765613, -32.632807, -31.501733, -32.942209, -34.376694, -35.803233, -37.219896, -38.624799, -40.016112, -41.392082, -42.751042, -44.091424, -45.411769, -46.710739, -47.987119, -49.239827, -50.467913, -51.670562, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093, -52.847093];
const PH_F: number[] = [25.42, 19.85, 17.1159, 20.6139, 24.1118, 27.6098, 31.107708, 29.575226, 29.208632, 27.938431, 26.416331, 24.780648, 22.998267, 21.439041, 19.885806, 18.340517, 16.805104, 15.281451, 13.771388, 12.276668, 10.798958, 9.339826, 7.900731, 6.483011, 5.087881, 3.716423, 2.369587, 1.048188, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093, -0.247093];
// W.306: THE NEAR ARM. Hand offsets (dx, dy) from the drawn shoulder at the
// 60 Hz rows t = 1/60 + k/60 (k = 0..55, then held). Rows k = 0..4 (land
// 0.017..0.083, the seam and the parked hand near the head) are W.304 as-is.
// TH_N/PH_N are solved from the offset and the side: elbow +1 through k = 9,
// -1 from k = 10 (flip at land 0.183, inside the 0.16-0.20 window). Chord
// 0.6188-0.6200 m (<= 0.62). The elbow opens to the +1 side through k = 7:
// bend 176.2/173.0/171.2/172.8 deg at k = 5..8 gives the 0.20-0.30 median
// elbow-angle steps the W.178 angle rule needs at the seam; from k = 8 the
// arm straightens (174.8/177.4/178.7/179.0 deg at k = 8..11). The elbow is at
// or below its shoulder on every row land 0.15..0.40: -2.04/-2.35/-2.10 cm
// at 0.15/0.167/0.183, -3.32 cm at 0.20, -7.72 cm at 0.30, -8.65 cm at 0.40
// (W.304 had +0.15/+2.88/+4.04/+3.73/+1.88/+0.02 cm there). Bearings
// (W.306 fix) step at most 2.18 deg (shoulder), 3.45 deg (elbow, the flip),
// 2.04 deg (hand) over 0.15..0.40. The hand descends every row. After 0.45
// the bend eases 179.1 -> 170.25 deg (rest chord 0.6178 m, offset -0.593083/
// -0.172858) by k = 42 (land 0.72). No frozen span.
const NEAR_T0 = 1 / 60;
const NEAR_CROSS = 1 / 60 + 10 / 60;
const FAR_SLIDE = 0.019; // W.447: far hand slide along the pad (m) over 0.10-0.22, see farAt // land 0.1833: the one near-elbow side cross (landelbow)
// W.461: rows 1-3 reshaped (same chords 0.6087/0.6134/0.6170, hand 1.4-0.2 cm
// higher) so the pose hand step rows 0->3 is <= 0.093 m: the drawn hand cap
// (0.094) no longer binds on 5.5/6.0 and the drawn near arm follows the
// schedule's own smooth bend (settlecheck elbowN 6.5-8.1 deg at 0.03/0.05).
const HXN: number[] = [-0.60312,-0.60849,-0.61324,-0.61696,-0.619076,-0.618778,-0.618174,-0.618747,-0.619242,-0.619015,-0.618134,-0.616066,-0.61329,-0.610061,-0.607387,-0.604804,-0.602484,-0.600512,-0.598913,-0.597696,-0.596793,-0.596178,-0.595812,-0.592303,-0.588407,-0.584166,-0.579589,-0.574706,-0.569581,-0.564289,-0.558969,-0.558785,-0.55857,-0.558333,-0.558081,-0.557824,-0.557572,-0.557334,-0.557119,-0.556935,-0.556793,-0.556701,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668,-0.556668];
const HYN: number[] = [0.018,0.016,0.014,0.007,0.018,0.0091,0.0009,-0.0062,-0.01223,-0.03199,-0.04755,-0.06952,-0.09084,-0.11046,-0.12433,-0.13634,-0.14625,-0.15415,-0.16025,-0.16473,-0.16797,-0.17014,-0.17142,-0.183176,-0.195329,-0.207668,-0.22012,-0.232572,-0.244784,-0.256555,-0.267663,-0.267678,-0.267697,-0.267717,-0.267738,-0.26776,-0.267781,-0.267801,-0.26782,-0.267835,-0.267847,-0.267855,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858,-0.267858];
{
  const D = Math.PI / 180;
  for (let k = 0; k <= 55; k++) {
    const c = Math.hypot(HXN[k], HYN[k]);
    const b = Math.acos(Math.max(-1, Math.min(1, (ARM_UP * ARM_UP + ARM_LO * ARM_LO - c * c) / (2 * ARM_UP * ARM_LO)))) / D;
    const alpha = Math.acos(Math.max(-1, Math.min(1, (ARM_UP * ARM_UP + c * c - ARM_LO * ARM_LO) / (2 * ARM_UP * c)))) / D;
    const psi = Math.atan2(HYN[k], HXN[k]) / D;
    const s = k <= 9 ? 1 : -1;
    const th = psi + s * alpha;
    TH_N[k] = th;
    PH_N[k] = k <= 9 ? th - 180 + b : th - 180 - b;
  }
  // unwrap both angle tracks so linear interpolation between rows never
  // turns the long way around
  for (let k = 1; k <= 55; k++) {
    while (TH_N[k] - TH_N[k - 1] > 180) TH_N[k] -= 360;
    while (TH_N[k] - TH_N[k - 1] < -180) TH_N[k] += 360;
    while (PH_N[k] - PH_N[k - 1] > 180) PH_N[k] -= 360;
    while (PH_N[k] - PH_N[k - 1] < -180) PH_N[k] += 360;
  }
  for (let k = 56; k <= 68; k++) {
    TH_N[k] = TH_N[55];
    PH_N[k] = PH_N[55];
  }
}

// W.282: THE FAR ARM after the arrival. Hand offset (dx, dy) from the drawn
// shoulder; the hand lies on the pad (pad + HAND_R + 0.010) where it would sink
// under it, and the elbow is solved on the mat side (-1) so the elbow and the
// upper arm clear the foam. (The old rows before t = 0.0833 stay as they were.)
const FAR_KX = [0.0833, 0.10, 0.15, 0.20, 0.25, 0.28, 0.30, 0.3167, 0.3333, 0.35, 0.40, 0.45, 1.2];
const FAR_KDX = [0.526, 0.520, 0.530, 0.550, 0.562, 0.574, 0.580, 0.588, 0.591, 0.593, 0.597, 0.599, 0.599];
const FAR_KDY = [-0.056, -0.046, -0.045, -0.055, -0.080, -0.094, -0.105, -0.119, -0.126, -0.130, -0.150, -0.150, -0.150];
const farAt = (t: number): [number, number] => {
  let i = 0;
  while (i < FAR_KX.length - 2 && t > FAR_KX[i + 1]) i++;
  const u = Math.max(0, Math.min(1, (t - FAR_KX[i]) / (FAR_KX[i + 1] - FAR_KX[i])));
  return [FAR_KDX[i] + (FAR_KDX[i + 1] - FAR_KDX[i]) * u, FAR_KDY[i] + (FAR_KDY[i + 1] - FAR_KDY[i]) * u];
};

// W.393: THE FAR ARM AFTER THE CATCH IS DRIVEN BY ITS ELBOW OFFSET h(t) FROM
// THE SHOULDER->HAND CHORD (global fit, tools/w393fit.mjs, audit/w393_fit_table.json).
// The catch (land 0.10-0.45) is locked by landelbow/catchshape (hand >= 0.40 m
// forward, elbow at/below the shoulder, side -1, bend nondecreasing): with the
// head lying on the mat at shoulder height, an arm running forward along the
// pad from the shoulder crosses the head (drawn upper arm 0.12-0.16 m through
// it on every bar, to the end of the landing; the W.309 no-go). After 0.45 no
// gate locks the far arm. At land 0.40 the elbow offset h (signed from the
// chord, h<0 mat side) starts at the unchanged catch's own -0.0704 and rises
// at constant elbow speed: h = 0 (straight arm) at land 0.5667, then h > 0
// (elbow UP) folding to h = 0.140 at land 0.9333 and holding. The hand follows
// from the chord c(h) = sqrt(L1^2-h^2)+sqrt(L2^2-h^2) on the pad (x solved
// against the real pad), so the elbow passes through full extension smoothly
// (no sqrt singularity pop): elbow step <= 0.0105 m, hand step <= 0.0095 m per
// 60 Hz row. Drawn head-through-upper-arm at rest 0.15 -> 0.015 m.
const FAR3_KX = [0.3,0.32,0.34,0.36,0.38,0.4,0.42,0.44,0.46,0.48,0.5,0.5833,0.6,0.6167,0.6333,0.65,0.6667,0.6833,0.7,0.7167,0.7333,0.75,0.7667,0.7833,0.8,0.8167,0.8333,0.85,0.8667,0.8833,0.9,0.9167,0.9333,0.95,0.9667,0.9833,1.0,1.0167,1.0333,1.05,1.0667,1.0833,1.1,1.1167,1.1333,1.15,1.2];
const FAR3_KH = [-0.096,-0.0864,-0.0768,-0.0672,-0.0576,-0.048,-0.0384,-0.0288,-0.0192,-0.0096,-0.0,0.0071,0.0143,0.0214,0.0286,0.0357,0.0429,0.05,0.0571,0.0643,0.0714,0.0786,0.0857,0.0929,0.1,0.1071,0.1143,0.1214,0.1279,0.133,0.136,0.1373,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375,0.1375];
const far3H = (t: number): number => {
  const n = FAR3_KX.length;
  if (t <= FAR3_KX[0]) return FAR3_KH[0];
  if (t >= FAR3_KX[n - 1]) return FAR3_KH[n - 1];
  let i = 0;
  while (i < n - 2 && t > FAR3_KX[i + 1]) i++;
  const u = Math.max(0, Math.min(1, (t - FAR3_KX[i]) / (FAR3_KX[i + 1] - FAR3_KX[i])));
  return FAR3_KH[i] + (FAR3_KH[i + 1] - FAR3_KH[i]) * u;
};
void far3H; // W.461: the h-table is no longer read (one straight h-line in refineLand); kept for history

function refineLand(t: number, j: LandJoints, from: LandSeam | null, ang: LandAngles, pad?: (x: number, cx: number) => number, rootX?: number): void {
  // 1. arms: the dense per-frame angle schedule (moved from rig.ts W.268 pass 2)
  {
    // W.402: THE NEAR ARM IS OWNED BY THE HAND-OFFSET TABLE HXN/HYN ONLY.
    // The elbow is the rigid two-bone solve from that hand; there is no
    // elbow-angle table (TH_N/PH_N are gone) and no side flip mid-landing.
    // The side is +1 through land 0.167 and -1 from 0.183: the ONE early cross
    // landelbow requires, taken across the near-straight 0.6190 m chord where
    // the elbow is 1.8 cm off the chord (2*alpha 6.4 deg), not a 180 deg jump.
    // The chord is held at 0.6190 m over land 0.10-0.40 (a rigid rotation
    // about the shoulder: bend 173.49 deg, cannot jump), then shortens smoothly
    // into the rest arm 0.6178 m (bend 170.34) at 0.72.
    {
      const sh = j.shoulderN;
      const k = Math.max(0, Math.min(55, (t - NEAR_T0) * 60));
      const i = Math.min(54, Math.floor(k));
      const w = k - i;
      const dx = HXN[i] + (HXN[i + 1] - HXN[i]) * w;
      const dy = HYN[i] + (HYN[i + 1] - HYN[i]) * w;
      const H = { x: sh.x + dx, y: sh.y + dy };
      // W.431: the near hand rides the pad from land 0.36 (matcheck handn was 2.9 cm
      // inside the foam at 0.42): if the table's hand is under pad + hand radius + 12 mm,
      // raise it to that line and re-centre x on the SAME chord (0.618): the arm is a
      // rigid rotation about the shoulder, so the elbow bend stays put and there is no
      // clamp and no elbow pop. The pad line is smooth in time (the dent eases in).
      // W.459: the pad line applies from land 0.27 as a DESCENDING ALLOWANCE:
      // the old `t >= 0.36` switch turned a 3.4 cm clamp on in one frame
      // (w178 f434: handN 0.0339 m, elbowN 0.0175 m). The hand may sit up to
      // `allow` below the pad line: 0.024 m at 0.27, zero from 0.39 (0.12 s
      // fade, peak 0.30 m/s = 0.005 m a frame), so the clamp engages and
      // releases without a step and the skin stays on the foam.
      if (pad && rootX !== undefined) {
        const ua = clamp((t - 0.27) / 0.12, 0, 1);
        const allow = 0.024 * (1 - ua * ua * (3 - 2 * ua));
        const yPad = pad(H.x, rootX) + HAND_R + 0.012 - allow;
        if (H.y < yPad) {
          const CH = Math.hypot(dx, dy);
          const ny = Math.min(yPad, sh.y + 0.02);
          const dyN = ny - sh.y;
          const xr = Math.sqrt(Math.max(0, CH * CH - dyN * dyN));
          H.y = ny;
          H.x = sh.x - xr;
        }
      }
      j.handN = H;
      tagVal(j, 'handNSource', 'landpose:L977');
      j.elbowN = solve2(sh, H, ARM_UP, ARM_LO, t < NEAR_CROSS ? 1 : -1);
    }
    // far arm: old rows before 0.0833, then W.282 pad-anchored reach
    {
      const sh = j.shoulderF;
      if (t < 0.0833) {
        const k = Math.max(0, Math.min(68, (t - ARM_T0) * 60));
        const i = Math.min(67, Math.floor(k));
        const w = k - i;
        const th = ((TH_F[i] + (TH_F[i + 1] - TH_F[i]) * w) * Math.PI) / 180;
        const ph = ((PH_F[i] + (PH_F[i + 1] - PH_F[i]) * w) * Math.PI) / 180;
        const el = { x: sh.x + Math.cos(th) * ARM_UP, y: sh.y + Math.sin(th) * ARM_UP };
        j.elbowF = el;
        j.handF = { x: el.x + Math.cos(ph) * ARM_LO, y: el.y + Math.sin(ph) * ARM_LO };
        tagVal(j, 'handFSource', 'landpose:L991');
      } else if (t <= 0.30) {
        const [dx, dy] = farAt(t);
        const hx = sh.x + dx;
        let hy = sh.y + dy;
        if (pad && rootX !== undefined) hy = Math.max(hy, pad(hx, rootX) + HAND_R + 0.010);
        let ha = { x: hx, y: hy };
        // W.447 (owner): far upper arm 2.1 cm inside the foam at land 0.16. The far elbow
        // sits below the chord, so the hand slides FAR_SLIDE further along the pad
        // (chord longer, elbow higher), kept on the pad line, over 0.10-0.22.
        {
          const u1 = Math.max(0, Math.min(1, (t - 0.10) / 0.05));
          const u2 = Math.max(0, Math.min(1, (t - 0.17) / 0.05));
          const bump = (u1 * u1 * (3 - 2 * u1)) * (1 - u2 * u2 * (3 - 2 * u2));
          if (bump > 0) {
            const nx = ha.x + FAR_SLIDE * bump;
            let ny = ha.y;
            if (pad && rootX !== undefined) ny = Math.max(ny, pad(nx, rootX) + HAND_R + 0.010);
            ha = { x: nx, y: ny };
          }
        }
        j.handF = ha;
        tagVal(j, 'handFSource', 'landpose:L1012');
        j.elbowF = solve2(sh, ha, ARM_UP, ARM_LO, -1);
      } else {
        // W.461: ONE SMOOTH FOLD OVER THE WHOLE SETTLE (settlecheck: elbowF 6.5 deg
        // at land 0.317 and 3.7 deg at 0.367 on bar 4.90). W.393's h-table started at
        // -0.096 one row after the catch's own elbow (about -0.107 at the 0.30
        // hand-over: the 6.5 deg kink at 0.317) and rose at 0.48 m/s (3.6-3.7
        // deg/frame after 0.35). Now the elbow offset h continues from the catch's
        // OWN offset at 0.30 (h0 below, the farAt hand at 0.30) at one constant
        // rate 0.37 m/s through full extension (h = 0 at ~0.59) and on up to the
        // folded rest h = 0.14 (land ~0.97), then holds: one straight line over the
        // whole settle, no branch kink, <= 2.4 deg a frame all the way (the bend
        // is 0.39 deg/mm of h and 0.37 m/s is 6.17 mm a frame).
        const hx0 = sh.x + 0.580;
        const hy0 =
          pad && rootX !== undefined
            ? Math.max(sh.y - 0.105, pad(hx0, rootX) + HAND_R + 0.010)
            : sh.y - 0.105;
        const c0 = Math.hypot(hx0 - sh.x, hy0 - sh.y);
        const a0 = (c0 * c0 + ARM_UP * ARM_UP - ARM_LO * ARM_LO) / (2 * c0);
        const h0 = -Math.sqrt(Math.max(0, ARM_UP * ARM_UP - a0 * a0));
        // W.461: one smooth fold from the catch's own offset h0 at 0.30 to the
        // rest h = 0.14 at ~0.96, then hold: 0.46 m/s to 0.35 (the old table's
        // own rise through the arrival, 6 deg limit), 0.345 m/s after (the W.400
        // arm blend to the air seam is still easing out to ~0.45: +0.75 deg a
        // frame on top; the elbow bend is 0.375 deg/mm of h, so 0.345 m/s is
        // 2.16 + 0.75 = 2.9 deg/frame, under the 3 deg rule after 0.35).
        const h = Math.min(0.14, h0 + 0.46 * Math.min(t - 0.3, 0.05) + 0.345 * Math.max(0, t - 0.35));
        const ch =
          Math.sqrt(Math.max(0, ARM_UP * ARM_UP - h * h)) +
          Math.sqrt(Math.max(0, ARM_LO * ARM_LO - h * h));
        let dx = Math.min(0.62, ch);
        let hy = sh.y - 0.180; // W.429: far hand rest line down 3 cm onto the foam (skin was 0.029 at 0.50)
        for (let it = 0; it < 8; it++) {
          const hx = sh.x + dx;
          hy = Math.max(sh.y - 0.180, pad && rootX !== undefined ? pad(hx, rootX) + HAND_R + 0.010 : sh.y - 0.180);
          const vy = hy - sh.y;
          dx = Math.sqrt(Math.max(0, ch * ch - vy * vy));
        }
        const hx = sh.x + dx;
        const ux = (hx - sh.x) / ch;
        const uy = (hy - sh.y) / ch;
        const a = Math.sqrt(Math.max(0, ARM_UP * ARM_UP - h * h));
        j.handF = { x: hx, y: hy };
        tagVal(j, 'handFSource', 'landpose:L1055');
        j.elbowF = { x: sh.x + a * ux - h * uy, y: sh.y + a * uy + h * ux };
      }
    }
  }
  // W.400: THE EARLY ARMS START WHERE THE DRAWN AIR ENDS. The arm tables above
  // are the plant line relative to the shoulder: at t = 0 they put the hand
  // 0.1-0.2 m from the air's last drawn hand (the seamwalk handF step 0.17-0.21
  // m at the seam). The hand now eases from the air's last drawn hand to the
  // table's hand on a smoothstep whose length is 0.30 s per metre of travel
  // (peak step 0.083 m per 60 Hz frame, under landsteps' 0.095 m cap); the
  // elbow follows from the same IK side as the table's arm.
  if (from && from.joints) {
    const D2R = Math.PI / 180;
    const blendArm = (
      shKey: 'shoulderN' | 'shoulderF', elKey: 'elbowN' | 'elbowF', handKey: 'handN' | 'handF', th0: number, ph0: number,
    ): void => {
      const sh = j[shKey];
      const elT = j[elKey];
      const hT = j[handKey];
      const ux = hT.x - sh.x, uy = hT.y - sh.y;
      const ul = Math.hypot(ux, uy) || 1;
      const side = Math.sign(((elT.x - sh.x) * -uy + (elT.y - sh.y) * ux) / ul) || 1;
      const sh0 = from.joints[shKey];
      const p0 = {
        x: sh0.x + Math.cos(th0 * D2R) * ARM_UP + Math.cos(ph0 * D2R) * ARM_LO,
        y: sh0.y + Math.sin(th0 * D2R) * ARM_UP + Math.sin(ph0 * D2R) * ARM_LO,
      };
      const S = from.joints[handKey];
      void p0;
      // W.400: the ease runs in the SHOULDER frame: the air's hand offset rides
      // the moving shoulder (the body drops 0.1 m a frame at the seam: a hand
      // fixed in the world turned the elbow 23 deg in one frame) and blends to
      // the table's own shoulder-relative offset.
      const S0 = from.joints[shKey];
      const offA = { x: S.x - S0.x, y: S.y - S0.y };
      const offB = { x: hT.x - sh.x, y: hT.y - sh.y };
      const padY = pad && rootX !== undefined ? pad(S.x, rootX) + HAND_R + 0.010 : 0.57;
      const DD = Math.abs(S.y - padY);
      const T = shKey === 'shoulderF' ? Math.max(0.24, 0.75 * DD) : Math.max(0.34, 1.15 * DD);
      if (t < Math.max(0.10, T)) {
        // W.400: two terms. (1) The hand chases the air's arm riding the moving
        // shoulder at no more than 0.090 m a 60 Hz frame (the rank: the body
        // drops 0.11 m in the seam's first frame, so the hand lags it 2 cm:
        // the shoulder-hand chord moves 2 cm, the elbow bends ~5 deg, not 23).
        // (2) The arm turns from the air's offset to the table's over T at
        // 0.04 m a frame (the chord's rate: the elbow stays under 12 deg).
        const Rx = sh.x + offA.x - S.x, Ry = sh.y + offA.y - S.y;
        const RL = Math.hypot(Rx, Ry) || 1e-9;
        const m = Math.min(1, (5.4 * t) / RL);
        const u = clamp(t / T, 0, 1);
        const e = u * u * (3 - 2 * u);
        // W.401: the arm turns by its BEND and DIRECTION, not by a straight
        // offset blend: the straight blend passes the hand near the shoulder
        // (the chord ~0.05 m: the arm nearly folded) where 1 cm of chord turns
        // the elbow 15 deg (measured 18.9-27.5 deg a frame at land 0.183).
        // The bend moves monotonically from the air's to the table's, so the
        // chord never dips near the fold.
        const bend = (c: number) =>
          Math.acos(clamp((ARM_UP * ARM_UP + ARM_LO * ARM_LO - c * c) / (2 * ARM_UP * ARM_LO), -1, 1));
        const cA = Math.hypot(offA.x, offA.y), cB = Math.hypot(offB.x, offB.y);
        const bA = bend(cA), bB = bend(cB);
        const thA = Math.atan2(offA.y, offA.x), thB = Math.atan2(offB.y, offB.x);
        let dth = thB - thA;
        while (dth > Math.PI) dth -= 2 * Math.PI;
        while (dth < -Math.PI) dth += 2 * Math.PI;
        const b = bA + (bB - bA) * e;
        const th = thA + dth * e;
        const c = Math.sqrt(Math.max(1e-6, ARM_UP * ARM_UP + ARM_LO * ARM_LO - 2 * ARM_UP * ARM_LO * Math.cos(b)));
        const H = {
          x: S.x + Rx * m + c * Math.cos(th) - offA.x,
          y: S.y + Ry * m + c * Math.sin(th) - offA.y,
        };
        j[handKey] = H;
        j[elKey] = solve2(sh, H, ARM_UP, ARM_LO, side);
      }
    };
    blendArm('shoulderF', 'elbowF', 'handF', TH_F[0], PH_F[0]);
  }
  // W.391: THE LANDING SEAM NECK BEND IS SHARED BETWEEN THE SPINE AT THE
  // CHEST AND THE NECK AT THE NECK. The air's last drawn row holds the head
  // at -16.3 / -17.3 / -25.5 / -28.2 deg (neck interior 154.5 / 152.1 /
  // 140.0 / 137.3 deg) while the land's first frame puts the head at the 2 deg
  // hold (catchshape: above the shoulder line; drawnheadarm: the parked arm
  // graze). The whole bend used to land on ONE joint (the neck, 18.8 / 19.9 /
  // 28.6 / 31.2 deg in one 60 Hz frame). Here the neck bone is tilted up about
  // the chest so the spine at the chest takes the same step as the neck: the
  // fit picks the chest->neck direction c that solves
  //   (spine(c) - spine(seam)) + (neckInt(c) - neckInt(seam)) = 0
  // with the head held on the W.281 2 deg hold. The tilt is eased back to the
  // table's own neck over W391_NECK_T (global fit, tools/w391fit.mjs).
  if (from) {
    const W391_NECK_T = 0.083;
    if (t <= W391_NECK_T) {
      const D2 = Math.PI / 180;
      const fam = from.joints;
      const intAt = (a: Vec, b: Vec, c: Vec): number => {
        const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
        return (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1)))) * 180) / Math.PI;
      };
      const S0 = intAt(fam.pelvis, fam.chest, fam.neck);
      const N0 = intAt(fam.chest, fam.neck, fam.head);
      const pDir = (Math.atan2(j.pelvis.y - j.chest.y, j.pelvis.x - j.chest.x) * 180) / Math.PI;
      const c0 = (Math.atan2(j.neck.y - j.chest.y, j.neck.x - j.chest.x) * 180) / Math.PI;
      const hHold = 2; // deg, the W.281 hold the head keeps through 0.15
      const wrap = (d: number): number => ((d % 360) + 540) % 360 - 180;
      let cStar = c0;
      let bestErr = Infinity;
      for (let c = c0 - 5; c <= c0 + 60; c += 0.25) {
        // spine interior: angle between chest->pelvis (pDir) and chest->neck (c)
        const Sx = Math.abs(wrap(c - pDir));
        // neck interior: angle between neck->chest (c+180) and neck->head (hHold)
        const Nx = Math.abs(wrap(c + 180 - hHold));
        const err = (Sx - S0) + (Nx - N0);
        if (Math.abs(err) < Math.abs(bestErr)) { bestErr = err; cStar = c; }
      }
      let w = 1;
      if (t > 0.0167) {
        const u = clamp((t - 0.0167) / (W391_NECK_T - 0.0167), 0, 1);
        w = 1 - u * u * (3 - 2 * u);
      }
      // W.391b: a small extra tilt on the first drawn land row keeps the neck
      // joint's world step at the seam at the pre-W.391 size (w178's own local
      // median around the landing ride on that step).
      w += 0.07 * (1 - smooth(clamp((t - 0.0167) / 0.02, 0, 1)));
      const cNew = c0 + (cStar - c0) * w;
      j.neck = { x: j.chest.x + Math.cos(cNew * D2) * 0.169, y: j.chest.y + Math.sin(cNew * D2) * 0.169 };
    }
  }
  // 2. head: the seam's sign, then the W.255 roll onto the foam by land 0.70
  if (from) {
    if (t < 0.083) {
      // W.256: rebuild the early head toward the baseline +1 sign (the seam's
      // head flipped it) while the W.211 seam blend runs
      const k = smooth(t / 0.083);
      const Hs = from.joints.head;
      const Ns = from.joints.neck;
      if (k > 1e-6) {
        const Hw = { x: (j.head.x - (1 - k) * Hs.x) / k, y: (j.head.y - (1 - k) * Hs.y) / k };
        const Ne = { x: (j.neck.x - (1 - k) * Ns.x) / k, y: (j.neck.y - (1 - k) * Ns.y) / k };
        const vx = Hw.x - Ne.x, vy = Hw.y - Ne.y;
        const a = (40 * Math.PI) / 180;
        const Hr = { x: Ne.x + vx * Math.cos(a) - vy * Math.sin(a), y: Ne.y + vx * Math.sin(a) + vy * Math.cos(a) };
        j.head = { x: (1 - k) * Hs.x + k * Hr.x, y: (1 - k) * Hs.y + k * Hr.y };
      }
    } else {
      const neckDir = norm(sub(j.neck, j.chest));
      const hd = rot(neckDir, ((180 - ang.head) * Math.PI) / 180);
      const hl = Math.hypot(j.head.x - j.neck.x, j.head.y - j.neck.y);
      j.head = { x: j.neck.x + hd.x * hl, y: j.neck.y + hd.y * hl };
    }
    // W.281: the head holds just above the shoulder line through 0.16, then
    // rolls steadily onto the foam (2.95 deg per drawn frame) and rests at
    // -80 deg by land 0.623; the head bone keeps its exact length.
    {
      const aDeg = t <= 0.1495 ? 2 : Math.max(-77.5, 2 - 162 * (t - 0.1495));
      // W.281: the rig's rigid-bone pass projects chest/neck along their rest
      // bones after this pose; place the head about that projected neck so the
      // drawn head angle is exactly aDeg and the rest is still from 0.62 on.
      const dPB = sub(j.chest, j.pelvis);
      const lPB = Math.hypot(dPB.x, dPB.y) || 1;
      const chestN = { x: j.pelvis.x + (dPB.x / lPB) * 0.321, y: j.pelvis.y + (dPB.y / lPB) * 0.321 };
      const dCN = sub(j.neck, chestN);
      const lCN = Math.hypot(dCN.x, dCN.y) || 1;
      const neckN = { x: chestN.x + (dCN.x / lCN) * 0.169, y: chestN.y + (dCN.y / lCN) * 0.169 };
      // W.282: THE REST SEAT. The 240 Hz chain (no drawn 60 Hz tick) roots the
      // land pose at its contact frame, 7 cm below the 60 Hz drawn chain, so
      // the trunk-relative rest head would lie inside the foam there. When the
      // head would dip under the pad it tilts up about the neck (the 0.232 m
      // head bone stays exact) until it rests on the foam. Zero in the 60 Hz
      // chain, where the rest head already lies on the mat.
      let lift = 0;
      if (pad && rootX !== undefined) {
        const u = smooth(clamp((t - 0.30) / 0.12, 0, 1));
        if (u > 0) {
          const a0 = (aDeg * Math.PI) / 180;
          const hx = neckN.x + Math.cos(a0) * 0.232;
          const hy = neckN.y + Math.sin(a0) * 0.232;
          const surfH = pad(hx, rootX);
          if (hy - HEAD_R - surfH < 0.004) {
            const aT = (Math.asin(clamp((surfH + HEAD_R + 0.008 - neckN.y) / 0.232, -1, 1)) * 180) / Math.PI;
            if (aT > aDeg) lift = (aT - aDeg) * u;
          }
        }
      }
      const a = ((aDeg + lift) * Math.PI) / 180;
      j.head = { x: neckN.x + Math.cos(a) * 0.232, y: neckN.y + Math.sin(a) * 0.232 };
    }
  }
  // 2c. W.183 (moved from rig.ts): the landing's knee angle walks from the
  // air's last signed flexion to the land's own over 0.14 s, the ankle on the
  // chord that angle needs (bones stay at their rest lengths), the foot
  // carried with the ankle.
  if (from && t < 0.14) {
    const SEAM_WALK = 0.14;
    const TH = 0.46, SH = 0.44;
    const uSeam = Math.max(0, Math.min(1, t / SEAM_WALK));
    const kw = uSeam - 0.008 * Math.sin(2 * Math.PI * uSeam);
    const sf = (h: Vec, k: Vec, a: Vec): number => {
      const tx = k.x - h.x, ty = k.y - h.y;
      const sx = a.x - k.x, sy = a.y - k.y;
      return -Math.atan2(tx * sy - ty * sx, tx * sx + ty * sy);
    };
    for (const side of ['N', 'F'] as const) {
      const hp0 = from.joints[side === 'N' ? 'hipN' : 'hipF'];
      const kn0 = from.joints[side === 'N' ? 'kneeN' : 'kneeF'];
      const an0 = from.joints[side === 'N' ? 'ankleN' : 'ankleF'];
      const hp = j[side === 'N' ? 'hipN' : 'hipF'];
      const knLand = j[side === 'N' ? 'kneeN' : 'kneeF'];
      const anLand = j[side === 'N' ? 'ankleN' : 'ankleF'];
      const k0 = sf(hp0, kn0, an0), k1 = sf(hp, knLand, anLand);
      const k = k0 + (k1 - k0) * kw;
      const d = Math.sqrt(TH * TH + SH * SH + 2 * TH * SH * Math.cos(k));
      let dir = norm(sub(anLand, hp));
      const swAng = 0.04 * Math.exp(-(((uSeam - 0.82) / 0.14) ** 2)) * (1 - uSeam)
        + 0.03 * Math.exp(-(((uSeam - 0.12) / 0.10) ** 2)) * Math.sin(Math.PI * uSeam) ** 2;
      {
        const cs = Math.cos(swAng), sn = Math.sin(swAng);
        dir = { x: dir.x * cs - dir.y * sn, y: dir.x * sn + dir.y * cs };
      }
      const an2 = { x: hp.x + dir.x * d, y: hp.y + dir.y * d };
      const to = j[side === 'N' ? 'toeN' : 'toeF'];
      j[side === 'N' ? 'ankleN' : 'ankleF'] = an2;
      j[side === 'N' ? 'toeN' : 'toeF'] = { x: to.x + (an2.x - anLand.x), y: to.y + (an2.y - anLand.y) };
      const ca = Math.max(-1, Math.min(1, (TH * TH + d * d - SH * SH) / (2 * TH * d)));
      const alpha = Math.acos(ca);
      const aC = Math.atan2(an2.y - hp.y, an2.x - hp.x);
      const chx = an2.x - hp.x, chy = an2.y - hp.y;
      const s1 = chx * (knLand.y - hp.y) - chy * (knLand.x - hp.x) >= 0 ? 1 : -1;
      j[side === 'N' ? 'kneeN' : 'kneeF'] = { x: hp.x + Math.cos(aC + s1 * alpha) * TH, y: hp.y + Math.sin(aC + s1 * alpha) * TH };
    }
  }
  // 3. rest legs (W.268): the legs lower from the knees-up catch to a nearly
  // flat rest over land 0.3375-0.6208, the ankles on the foam they lie on.
  {
    const uLeg = Math.max(0, Math.min(1, (t - 0.32) / (0.6208333333333333 - 0.32)));
    if (uLeg > 0) {
      const lerpV = (a: Vec, b: Vec, u: number): Vec => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
      // W.281: the rest targets are RELATIVE to the landed pelvis (offsets from
      // the normal landing's pelvis x 5.31), not fixed world x. A no-swing or
      // no-turn attempt lands at a different x, and the fixed 4.58 targets put
      // its feet toward the pit instead of back down the runway.
      const px = from ? from.root.x - 0.1793232311 : j.pelvis.x;
      // W.405: the rest ankles 4 cm closer to the hips (the old targets sat at
      // the full 0.90 m leg reach: the rest knees read 1.7-4 deg, straight legs).
      // W.460 (matcheck footn 1.5 cm at land 0.62): the rest targets used to be
      // FIXED heights (ankle 0.5382 / 0.5535, toe 0.634). The planted-foot seat
      // (W.204, the toe's sole on the pad) runs BEFORE this block, so these
      // overwrote it and the near foot went 1.5 cm into the dented foam (the
      // pad under the rest ankle is 0.5033, not 0.555). The targets now take
      // their height from the pad at their own x: ankle capsule (r 0.05) and
      // toe capsule (r 0.045) sit 3 mm clear of the foam, on every bar. The x
      // targets are unchanged.
      const seat = (x: number, r: number, y0: number): number => (pad && rootX !== undefined ? pad(x, rootX) + r + 0.003 : y0);
      const anT = {
        N: { x: px - 0.737, y: seat(px - 0.737, 0.05, 0.5382) },
        F: { x: px - 0.719, y: seat(px - 0.719, 0.05, 0.5535) },
      };
      // W.281: the rest knee is the real two-bone solve from the rest hip and
      // ankle (TH 0.46 / SH 0.44), on the mat side (higher y), so the drawn
      // leg governor reads the same lengths the rig solves: the old fixed
      // knee targets sat 15 cm short of the thigh and made the late-land knee
      // oscillate around straight.
      const TH = 0.46, SH = 0.44;
      const knFor = (s: 'N' | 'F'): Vec => {
        const hp = j[s === 'N' ? 'hipN' : 'hipF'];
        const an = anT[s];
        const dx = an.x - hp.x, dy = an.y - hp.y;
        const d = Math.max(Math.abs(TH - SH) + 1e-4, Math.min(TH + SH - 1e-4, Math.hypot(dx, dy)));
        const ux = dx / (Math.hypot(dx, dy) || 1), uy = dy / (Math.hypot(dx, dy) || 1);
        const ex = (TH * TH - SH * SH + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(0, TH * TH - ex * ex));
        const k1 = { x: hp.x + ux * ex - uy * h, y: hp.y + uy * ex + ux * h };
        const k2 = { x: hp.x + ux * ex + uy * h, y: hp.y + uy * ex - ux * h };
        return k1.y >= k2.y ? k1 : k2;
      };
      const knT = { N: knFor('N'), F: knFor('F') };
      // W.460: the near toe sits 2 cm closer to the ankle (px - 0.9253, was
      // px - 0.9453): with both capsule ends on the rising foam the old 0.208 m
      // foot needed a 25.6 deg pitch, whose world x was -0.897 (posecheck wants
      // <= -0.90). The shoe now keeps the rest -0.908 it always had.
      const toT = {
        N: { x: px - 0.9253, y: seat(px - 0.9253, 0.045, 0.634) },
        F: { x: px - 0.9093, y: seat(px - 0.9093, 0.045, 0.634) },
      };
      // W.281: blend the knee's SIGNED bend angle, not its raw position. The
      // far knee arrives on the chord's low side and rests on its high side, so
      // a position lerp crosses the straight line and whips 10.8 deg/frame.
      // The angle blend crosses through zero at a steady rate, and the ankle
      // stays on its own hip chord so the bones keep their lengths.
      const bendOf = (h: Vec, k: Vec, a: Vec): number => {
        const tx = k.x - h.x, ty = k.y - h.y;
        const sx = a.x - k.x, sy = a.y - k.y;
        return -Math.atan2(tx * sy - ty * sx, tx * sx + ty * sy);
      };
      for (const s of ['N', 'F'] as const) {
        const hp = j[s === 'N' ? 'hipN' : 'hipF'];
        const kn0 = j[s === 'N' ? 'kneeN' : 'kneeF'];
        const an0 = j[s === 'N' ? 'ankleN' : 'ankleF'];
        const toe0 = j[s === 'N' ? 'toeN' : 'toeF'];
        const k0 = bendOf(hp, kn0, an0);
        const kT = bendOf(hp, knT[s], anT[s]);
        const k = k0 + (kT - k0) * uLeg;
        const d = Math.sqrt(TH * TH + SH * SH + 2 * TH * SH * Math.cos(k));
        const anBase = lerpV(an0, anT[s], uLeg);
        const ddx = anBase.x - hp.x, ddy = anBase.y - hp.y;
        const dl = Math.hypot(ddx, ddy) || 1;
        const an2 = { x: hp.x + (ddx / dl) * d, y: hp.y + (ddy / dl) * d };
        const toeBase = lerpV(toe0, toT[s], uLeg);
        j[s === 'N' ? 'ankleN' : 'ankleF'] = an2;
        j[s === 'N' ? 'toeN' : 'toeF'] = { x: toeBase.x + (an2.x - anBase.x), y: toeBase.y + (an2.y - anBase.y) };
        const ca = Math.max(-1, Math.min(1, (TH * TH + d * d - SH * SH) / (2 * TH * d)));
        const alpha = Math.acos(ca);
        const aC = Math.atan2(ddy, ddx);
        const s1 = k >= 0 ? 1 : -1;
        j[s === 'N' ? 'kneeN' : 'kneeF'] = {
          x: hp.x + Math.cos(aC + s1 * alpha) * TH,
          y: hp.y + Math.sin(aC + s1 * alpha) * TH,
        };
      }
    }
  }
  // 4. W.282: THE ARM REST SEAT (see the head seat in step 2). A rest arm that
  // would dip inside the foam in the 240 Hz chain rotates up about its drawn
  // shoulder until the hand (and the far elbow) rest on the pad. A rigid
  // rotation: the 0.32 m upper arm, the 0.30 m forearm, the chord and the elbow
  // bend stay exact. Zero in the 60 Hz drawn chain, where the rest arms already
  // lie on the foam.
  if (pad && rootX !== undefined) {
    for (const side of ['N', 'F'] as const) {
      // the near hand reaches the foam later (the arm unfolds until 0.93): its
      // lift starts at 0.40; the far arm lies on the foam from the catch on
      const u = side === 'N' ? smooth(clamp((t - 0.40) / 0.07, 0, 1)) : smooth(clamp((t - 0.33) / 0.12, 0, 1));
      if (u > 0) {
        const sh = side === 'N' ? j.shoulderN : j.shoulderF;
        const el = side === 'N' ? j.elbowN : j.elbowF;
        const ha = side === 'N' ? j.handN : j.handF;
        // only the rest branch: the near hand rests behind its shoulder, the
        // far arm forward; a catch pose still unfolding is left to its schedule
        const branch = side === 'N' ? ha.x - sh.x <= -0.05 : ha.x - sh.x >= 0.05 && el.x - sh.x >= 0.05;
        // the lift weight grows with the depth the limb would sink (0 when it
        // sits on the foam, 1 from 2 cm inside): the seat fades in, never pops
        const depth = (skin: number): number => clamp((0.004 - skin) / 0.02, 0, 1);
        let d = 0;
        let w = 0;
        let dU = 0;
        let wU = 0;
        const skinH = ha.y - HAND_R - pad(ha.x, rootX);
        if (branch && skinH < 0.004) {
          const r = Math.hypot(ha.x - sh.x, ha.y - sh.y) || 1;
          const aNow = Math.atan2(ha.y - sh.y, ha.x - sh.x);
          const s = clamp((pad(ha.x, rootX) + HAND_R + 0.010 - sh.y) / r, -1, 1);
          const aT = Math.cos(aNow) >= 0 ? Math.asin(s) : Math.PI - Math.asin(s);
          d = Math.atan2(Math.sin(aT - aNow), Math.cos(aT - aNow));
          w = depth(skinH);
        }
        // W.411: far upper arm LOWEST point along the shoulder->elbow line,
        // rotated about the shoulder to clear the foam; own weight wU (the far
        // arm's u is 0 at land 0.16). Rigid: lengths and bend exact.
        if (branch && side === 'F' && t > 0.10 && t < 0.30) {
          const uu = smooth(clamp((t - 0.10) / 0.08, 0, 1));
          let wskin = 1, ws = 0.5, found = 0;
          for (let q = 0.15; q <= 0.851; q += 0.1) {
            const px2 = sh.x + q * (el.x - sh.x), py2 = sh.y + q * (el.y - sh.y);
            const sk = py2 - 0.045 - pad(px2, rootX);
            if (sk < wskin) { wskin = sk; ws = q; found = 1; }
          }
          if (found && wskin < 0.004) {
            const mx = sh.x + ws * (el.x - sh.x), my = sh.y + ws * (el.y - sh.y);
            const r = Math.hypot(mx - sh.x, my - sh.y) || 1;
            const aNow = Math.atan2(my - sh.y, mx - sh.x);
            const sU = clamp((pad(mx, rootX) + 0.045 + 0.006 - sh.y) / r, -1, 1);
            const aT = Math.cos(aNow) >= 0 ? Math.asin(sU) : Math.PI - Math.asin(sU);
            dU = Math.atan2(Math.sin(aT - aNow), Math.cos(aT - aNow));
            wU = depth(wskin) * uu;
          }
        }
        const skinE = el.y - LIMB_ELBOW_R - pad(el.x, rootX);
        if (branch && skinE < 0.004) {
          const r = Math.hypot(el.x - sh.x, el.y - sh.y) || 1;
          const aNow = Math.atan2(el.y - sh.y, el.x - sh.x);
          const s = clamp((pad(el.x, rootX) + LIMB_ELBOW_R + 0.008 - sh.y) / r, -1, 1);
          const aT = Math.cos(aNow) >= 0 ? Math.asin(s) : Math.PI - Math.asin(s);
          const de = Math.atan2(Math.sin(aT - aNow), Math.cos(aT - aNow));
          if (Math.abs(de) > Math.abs(d) && (d === 0 || de * d > 0)) d = de;
          w = Math.max(w, depth(skinE));
        }
        if (d !== 0) {
          const aU = clamp(dU, -0.25, 0.25) * wU;
          const a = clamp(d, -0.25, 0.25) * u * w;
          const aTot = Math.abs(aU) > Math.abs(a) ? aU : a;
          const cs = Math.cos(aTot), sn = Math.sin(aTot);
          const turn = (p: Vec): Vec => ({ x: sh.x + (p.x - sh.x) * cs - (p.y - sh.y) * sn, y: sh.y + (p.x - sh.x) * sn + (p.y - sh.y) * cs });
          j[side === 'N' ? 'elbowN' : 'elbowF'] = turn(el);
          j[side === 'N' ? 'handN' : 'handF'] = turn(ha);
        }
      }
    }
  }
}

export function landPose(
  t: number,
  seam?: LandSeam | null,
  padAt?: (x: number, cx: number) => number,
  sinkAt?: (t: number) => number,
): LandPose {
  const time = clamp(t, 0, 1.2);
  const from = seam === undefined ? lastAir : seam;
  const pad = padAt ?? from?.padAt ?? (() => 0.52);
  if (from && time <= 0) {
    // W.249: the near arm is on its +1 chest-normal side from land 0 too, so
    // the first seam blend step does not have to cross the chord (the air->land
    // hand-over itself is the reported older seam, not an inside-land step).
    // W.274: a DEEP copy: the sim hands lp.joints.handN/F to its own IK and
    // the seam's joints must not alias them.
    const j0 = {} as typeof from.joints;
    for (const k of Object.keys(from.joints) as (keyof typeof from.joints)[]) j0[k] = { x: from.joints[k].x, y: from.joints[k].y };
    if (j0.shoulderN && j0.handN && j0.chest && j0.pelvis) {
      const upB = norm(from.up);
      const sCh = norm(sub(from.joints.chest, from.joints.pelvis));
      const chDir = rot(upB, from.angles.chest * D * (sgn(upB, sCh) || 1));
      const chNorm = { x: -chDir.y, y: chDir.x };
      const sideN = sgn(sub(j0.handN, j0.shoulderN), chNorm) || 1;
      j0.elbowN = solve2(j0.shoulderN, j0.handN, from.bones['shoulderN-elbowN'], from.bones['elbowN-handN'], sideN);
    }
    refineLand(0, j0, from, from.angles, pad, from.root.x);
    return { t: 0, angles: { ...from.angles }, root: { ...from.root }, up: { ...from.up }, seamFrame: true, seam: from, joints: j0, contacts: from.contacts };
  }
  const keys = denseKeys(from);
  const c = curveAt(keys, time);
  // W.400: the root x decelerates FORWARD through the seam (no freeze then
  // 0.056 m back): from the air's last x to 0.056 m ahead at 0.083, then the
  // curve's own rest x (shifted so the rest sits at the seam's x + 0).
  const TG = 0.20; // W.401: the gap decay stretched (was 0.083): the first land root step 0.11 -> ~0.08 m
  const FX = 0.780 - 0.724;
  // W.402: the root x is continuous through TG: the old branch 1 ended at
  // from.root.x + 0.056 while branch 2 sat at the curve's rest x: a 5.6 cm
  // step at land 0.20 (shoulder x 6.042 -> 5.986, near hand 0.060 m step).
  // Now x(t) decelerates from the seam's x onto the curve's rest x at TG.
  // W.459: the settle back to the rest x eases OUT over the whole 0.083-0.200
  // span. The table's rootX ramp (0.130 -> 0.200, 5.4 cm) ran at its full
  // 0.77 m/s into the 0.200 key and stopped in one frame (w178 f424: the
  // pelvis stepped 0.0128 m against its own 0.0004 m rest). The return now
  // starts at the 0.083 key and eases out: the drawn x steps are <= 0.0065 m
  // and the last one 0.0036 m, under the tool's 0.004 m floor.
  const XGT = from
    ? from.root.x + (Math.min(0.780, Math.max(0.724, c.rootX)) - 0.724)
    : c.rootX;
  const BUMP = 0.054, BUMP_PEAK = 0.083;
  const bump = time >= TG ? 0
    : BUMP * (1 - (1 - time / TG) * (1 - time / TG)) *
      (time <= BUMP_PEAK ? 1 : Math.pow(1 - clamp((time - BUMP_PEAK) / (TG - BUMP_PEAK), 0, 1), 1.4));
  const rootX = from ? from.root.x + bump : XGT;
  void FX;
  // the foam's sink IS the root's fall: at 0.000 the seam's root exactly, then
  // the sim's decaying speed. The hip stays a constant drawn radius above the
  // dented pad, and the root never clamps and never reverses.
  const sink = from
    ? sinkAt
      ? sinkAt(time)
      : from.root.y - pad(rootX, rootX) - ROOT_SKIN
    : 0;
  // W.282: anchor the pose's root to the live pad when the seam lands on the
  // foam (the seam's own pad top is the flat mat, ~0.80): root = pad + 0.19.
  // Off the mat (no foam under the seam) keep the seam-relative fall.
  const matTop = from ? from.padAt(from.root.x, from.root.x) : 0;
  const seamOnFoam = from ? matTop > 0.5 : false;
  // W.400: the root y = the real sink + the decaying seam gap (1 - t/0.083)^2:
  // at t = 0 the air's last root exactly, then the sim's own fall curve.
  const gapY = from ? from.root.y - (matTop + LAND_SEAT) : 0;
  // W.401: THE FIRST LAND ROOT STEP. The sim's sink starts at the fall speed
  // (~13 m/s: a 0.056 m step at 240 Hz): the drawn sink is time-stretched so
  // its rate is 3.0 m/s (0.05 m per 60 Hz frame), and the gap decay is
  // stretched to TG so its own added rate is <= 2.4 m/s: no land root step
  // over 0.09 m. The sink's total travel is unchanged (same end state).
  // W.405: THE LAND ROOT DESCENT (owner rule, 2027-01-01). The air enters the
  // mat at 5.87 m/s: the first land root step is 0.0993 m (the air's speed
  // times 1/60 s), each later drawn frame 0.75 of the one before, until the
  // root rests on the pad (rest in ~0.07-0.10 s: the foam gives 0.19 m and
  // stops the body in ~0.06 s). The seam gap plus the foam give is the total
  // travel; the tail is not stretched. No smoothing of the first step.
  const Sfull = sinkAt ? sinkAt(1.2) : from ? from.root.y - (matTop + LAND_SEAT) : 0;
  const yRest = matTop - Sfull + LAND_SEAT;
  const travel = from ? from.root.y - yRest : 0;
  // W.411 (owner rule): root rest = yRest (matTop - sinkAt(1.2) + LAND_SEAT,
  // the level that bends the rest knees); constant deceleration from 5.958 m/s
  // (0.0993 m/60 Hz frame) to the rest in TS = 2*travel/v0 (bottom ~0.11 s).
  const v0 = 0.0993 * 60;
  const TRAVEL = from ? Sfull + 0.0248 : 0; // = 0.3248: rest lands 0.300 below land[0]
  const TS = TRAVEL > 0 ? (2 * TRAVEL) / v0 : 0;
  void travel;
  let rootY: number;
  if (!from) rootY = pad(rootX, rootX) + ROOT_SKIN;
  else if (!seamOnFoam) rootY = from.root.y - sink;
  else if (time <= 0) rootY = from.root.y;
  else if (TS <= 0 || time >= TS) rootY = from.root.y - TRAVEL;
  else rootY = from.root.y - (v0 * time - (v0 / (2 * TS)) * time * time);
  void gapY; void TG;
  const root = { x: rootX, y: rootY };
  const p = { angles: c.a, root, up: c.up };
  const joints = from ? buildJoints(p, from, time, pad, sinkAt) : null;
  // W.204 (audit): SEAT THE TOE'S SOLE, NOT A SECOND CONSTANT. The ankle's seat
  // already carries the sole (FOOT_SKIN = 0.059, the one owner); W.203 added it
  // again and left both feet floating 0.3 / 1.5 cm above the foam. What is
  // still inside is the SHOE'S TOE: when the foot pitches down, the sole under
  // the toe goes under the dent. Pitch the toe's own y up to the foam at its
  // own x - the ankle stays, x never moves, nothing moves down.
  if (joints) {
    for (const [toe] of [[joints.toeN], [joints.toeF]] as const) {
      const clip = pad(toe.x, rootX) - (toe.y - FOOT_SKIN);
      if (clip > 0) toe.y += clip;
    }
  }
  // W.211: BLEND THE LAND'S FIRST FRAMES FROM THE SEAM. The first key is at
  // 0.083, so the frames before it were the curve's start (a fresh solve): the
  // mat knee jumped 0.240 m at land 0.004 and stepped 19.7 deg at 0.033. The
  // first four drawn frames now blend the JOINTS from the seam's own joints
  // (the air's last frame) to the curve's pose at 0.083, smoothstep.
  if (joints && from && from.joints && time < 0.083) {
    const endP = landPose(0.083, seam, padAt, sinkAt);
    if (endP.joints) {
      const u = clamp(time / 0.083, 0, 1);
      // W.282: a gentle start then a near-linear run. The old smoothstep put
      // 1.5x the linear rate in the middle and turned the far ankle 7.1 deg at
      // land 0.05 (the 6 deg arrival cap); this curve takes 11% in the first
      // row (the knee seam step stays 0.025) and 22% a row after it (the far
      // ankle turns ~5 deg a row).
      const k = u < 0.2 ? 0.55 * u : 0.11 + 1.1125 * (u - 0.2);
      const kH = clamp((time - 0.004) / (0.083 - 0.004), 0, 1);
      const a = from.joints as unknown as Record<string, { x: number; y: number }>;
      const b = endP.joints as unknown as Record<string, { x: number; y: number }>;
      const j = joints as unknown as Record<string, { x: number; y: number }>;
      for (const key of Object.keys(j)) {
        const pa = a[key];
        const pb = b[key];
        const kk = key === 'handN' || key === 'handF' ? kH : k;
        if (pa && pb) j[key] = { x: pa.x + (pb.x - pa.x) * kk, y: pa.y + (pb.y - pa.y) * kk };
      }
      // W.249: the near elbow keeps the +1 chest-normal bend side through this
      // seam blend too: solve it from the blended shoulder and hand instead of
      // blending the old mat-side elbow point across the chord (which made the
      // rig's final solve flip sides at land 0.042 when no seam state is passed).
      const upB = norm(p.up);
      const sCh = norm(sub(from.joints.chest, from.joints.pelvis));
      const chDir = rot(upB, p.angles.chest * D * (sgn(upB, sCh) || 1));
      const chNorm = { x: -chDir.y, y: chDir.x };
      const sideN = sgn(sub(j.handN, j.shoulderN), chNorm) || 1;
      j.elbowN = solve2(j.shoulderN, j.handN, from.bones['shoulderN-elbowN'], from.bones['elbowN-handN'], sideN);
    }
  }
  if (joints) refineLand(time, joints, from, c.a, pad, rootX);
  return { t: time, angles: c.a, root, up: c.up, seamFrame: false, seam: from ?? null, joints, contacts: from?.contacts ?? null };
}

/** Worst 60 Hz joint step and where it is, including the seam blend. */
export function worstLandStep(fps = 60, seam?: LandSeam | null): { joint: keyof LandAngles; frame: number; t: number; step: number } {
  let worst = { joint: 'chest' as keyof LandAngles, frame: 0, t: 0, step: 0 };
  let prev = landPose(0, seam);
  let frame = 0;
  for (let t = 1 / fps; t <= 1.2 + 1e-9; t += 1 / fps) {
    frame++;
    const p = landPose(t, seam);
    for (const k of Object.keys(p.angles) as (keyof LandAngles)[]) {
      const step = Math.abs(p.angles[k] - prev.angles[k]);
      if (step > worst.step) worst = { joint: k, frame, t, step };
    }
    prev = p;
  }
  return worst;
}
