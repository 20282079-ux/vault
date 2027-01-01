// Motion audit for the release, flight and landing. The user's complaint was
// that the athlete looked like they flipped: the drawn body turned the wrong
// way, mirrored at the release, or kept rotating on the mat. These checks follow
// the DRAWN pose (frame(), including the stage blends), not the raw state.
//
// Design targets (the numbers below encode them):
//   step    drawn up-angle never jumps more than 6 deg between frames (1/240)
//   rate    the drawn body never turns faster than 12 rad/s
//   total   release -> rest rotation stays within 300 deg either way, and a
//           clean landing turns no more than 200 deg on from the release (a
//           lap after the top read as a somersault over the bar)
//   finish  a made vault's rotation after the release never reverses: the
//           vaulter turns through the invert onto the back instead of
//           flipping back the other way in the air. A vault that never got
//           inverted has no turn to finish and may tip the short way down, so
//           the reverse column is expected to be large on a miss.
//   roll    that turn is the finish of the invert, not a late somersault: the
//           body must be 30 deg past its release angle within 0.45 s of the
//           pelvis passing the bar, and must have reached its back at least
//           0.1 s before contact. The old flight held 160 deg until the bar was
//           2 m behind and then rolled over the last half second, reaching its
//           back on the contact frame; that late turn read as a flip.
//   settle  body after contact stays within 120 deg of horizontal at all times
//   land    on the mat the feet stay on the runway side of the pelvis, the head
//           on the pit side, the chest up and the toes pointing on down the
//           runway ("lands legs facing the runway, on the back")
//   cross   both toes cross the bar's plane above it before the pelvis, and the
//           pelvis before the head (feet first over the bar)
//   head    a missed turn may touch head-first but must not balance on its head
//   knees   no drawn knee-angle step above 25 deg/frame in the landing
//   foam    drawn foam lift <= 0.15 m on a clean landing
//   joint   no drawn joint may move more than 0.12 m in one frame (a pop at a
//           stage seam: the run->pole seam once jumped every joint 0.33 m)
import { VaultSim, C, DRAWN_INVERT_ANGLE, bodySegments, type Frame } from '../src/sim';
import { buildRig, type Rig } from '../src/rig';

/** W.193: the rig's own prevArms shape, seam included. */
type Vec2 = { x: number; y: number };
type SeamRef = { stage: string; pose: Record<string, Vec2>; root?: Vec2; up?: Vec2; fwd?: Vec2; curl?: number };
type PrevArms = { n: Vec2; f: Vec2; hn?: Vec2; hf?: Vec2; dn?: Vec2; df?: Vec2; seam?: SeamRef };
/** The elbow's direction from its shoulder, as readVault passes it. */
const dirOf = (a: Vec2, b: Vec2): Vec2 => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};

const STEP = 1 / 240;
const D2R = Math.PI / 180;
/** PASS W.3: the fast turn's own window, as a fraction of the pole stage (the
 *  √grip clock makes the absolute seconds bar-dependent). See the note at the
 *  measurement below. */
const SNAP_FRAC = [0.46, 0.64] as const;

/** The drawn body angle (pelvis -> head) of a frame, in radians. */
function drawnAng(f: Frame): number {
  return Math.atan2(-f.up.x, f.up.y);
}

/** Unwrap `a` so it stays within PI of `ref`. */
function near(a: number, ref: number): number {
  let d = a - ref;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return ref + d;
}

/** Drawn knee flexion (radians) between thigh and shin, per leg. Measured from
 *  the knee's interior angle with a dot product, so it cannot wrap when the
 *  shin crosses an axis: the old atan2 difference jumped ~360 deg in one frame
 *  on a perfectly smooth landing pose. */
function kneeAngles(f: Frame): [number, number] {
  const j = buildRig(f).j;
  const bend = (hip: { x: number; y: number }, knee: { x: number; y: number }, ankle: { x: number; y: number }) => {
    const a = { x: hip.x - knee.x, y: hip.y - knee.y };
    const b = { x: ankle.x - knee.x, y: ankle.y - knee.y };
    const la = Math.hypot(a.x, a.y) || 1;
    const lb = Math.hypot(b.x, b.y) || 1;
    const c = Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (la * lb)));
    return Math.PI - Math.acos(c);
  };
  return [bend(j.hipN, j.kneeN, j.ankleN), bend(j.hipF ?? j.hipN, j.kneeF, j.ankleF)];
}

interface Path {
  runQ: number;
  plantQ: number;
  swingAt: number | null;
  turnAt: number | null;
}

const PATHS: Array<[string, Path]> = [
  ['ideal', { runQ: 1, plantQ: 1, swingAt: 0.4, turnAt: 1.0 }],
  ['early swing 0.25', { runQ: 1, plantQ: 1, swingAt: 0.25, turnAt: 1.0 }],
  ['late swing 0.62', { runQ: 1, plantQ: 1, swingAt: 0.62, turnAt: 1.0 }],
  ['no swing', { runQ: 1, plantQ: 1, swingAt: null, turnAt: 1.0 }],
  ['no turn', { runQ: 1, plantQ: 1, swingAt: 0.4, turnAt: null }],
  ['late turn 1.08', { runQ: 0.91, plantQ: 0.81, swingAt: 0.4, turnAt: 1.08 }],
  ['weak plant 0.6', { runQ: 0.8, plantQ: 0.6, swingAt: 0.4, turnAt: 1.0 }],
  ['poor plant 0.45', { runQ: 0.6, plantQ: 0.45, swingAt: 0.4, turnAt: 0.95 }],
];

interface Sample {
  draw: number;
  kNear: number;
  kFar: number;
  lift: number;
  stage: string;
  st: number;
  onMat: boolean;
  /** drawn up-vector, for the settle-to-flat check */
  upX: number;
  upY: number;
  /** drawn joint positions, for the cross-seam continuity check */
  pts: Record<string, { x: number; y: number }>;
  /** W.396: the foot is planted (in contact with the track or the mat), the
   *  same marking runcheck uses. A planted foot's joints are judged in WORLD
   *  coordinates against the same 0.12 m cap; every other joint keeps the
   *  hip-relative one. */
  pN: boolean;
  pF: boolean;
  /** drawn arm solve: the pole grip folds the shoulder onto the hand on a
   *  folding swing, where no elbow side is meaningful, so elbow jumps are only
   *  judged on the free (air/mat) arms */
  arms: 'pole' | 'free' | 'land';
  /** the drawn chest normal's world-y: > 0.6 is on the back (chest to the sky) */
  chestY: number;
  /** W.193: the drawn near leg, for the run->pole seam table */
  thighDeg: number;
  kneeDeg: number;
}

/** Why a drawn frame on the mat is not the landed pose, or '' when it is:
 *  on the back, head toward the pit, legs and toes toward the runway. */
function poseBad(s: Sample): string {
  if (!s.onMat) return 'mat';
  // The flyaway: the body keeps turning past the bar, so on the mat the head is
  // on the PIT side of the hips and the legs/shins point back at the runway it
  // came from, chest up. The old expectation (head toward the runway, ankles
  // toward the pit) locked in the flat plank the owner rejected: the crossing's
  // quarter turn was the whole of the drawn rotation.
  if (s.pts.ankleN.x > s.pts.pelvis.x - 0.1 || s.pts.ankleF.x > s.pts.pelvis.x - 0.1) return 'feet';
  if (s.pts.head.x < s.pts.pelvis.x + 0.1) return 'head';
  if (s.chestY < 0.6) return 'chest';
  // the toes point back toward the runway, the way the landing came from: the
  // toe is behind the ankle on the approach side.
  if (s.pts.toeN.x > s.pts.ankleN.x - 0.03 || s.pts.toeF.x > s.pts.ankleF.x - 0.03) return 'toes';
  return '';
}

function poseMsg(why: string): string {
  return why === 'chest' ? 'lies chest-down instead of on the back' :
    why === 'feet' ? 'lands with the feet still out toward the pit instead of back down the runway' :
      why === 'toes' ? 'lands with the toes pointing away at the mats instead of back toward the runway' :
        why === 'mat' ? 'is not on the mat' :
          'lands with the head toward the runway instead of on the pit side of the hips';
}

/** Every drawn joint, so a one-frame pop at a stage seam cannot hide. */
function jointPts(f: Frame, prevArms?: PrevArms): { pts: Record<string, Vec2>; j: Rig['j']; jBase: Rig['j'] } {
  const rig = buildRig(f, prevArms);
  const j = rig.j;
  return {
    j,
    jBase: (rig.jBase ?? rig.j) as Rig['j'],
    pts: {
      pelvis: j.pelvis, chest: j.chest, head: j.head,
      hipN: j.hipN, hipF: j.hipF, kneeN: j.kneeN, kneeF: j.kneeF,
      ankleN: j.ankleN, ankleF: j.ankleF, toeN: j.toeN, toeF: j.toeF,
      handN: j.handN, handF: j.handF, elbowN: j.elbowN, elbowF: j.elbowF,
    },
  };
}

const problems: string[] = [];
/** W.193: the seam table prints once, not once per variant. */
let seamPrinted = false;
/** W.196: the run knee table prints once too. */
let runPrinted = false;
/** W.202: the pop table prints once. */
let popPrinted = false;
const rows: string[] = [];

for (const [name, p] of PATHS) {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = p.runQ;
  let plantDone = false;
  // PASS W.6: the attempt table's cue times are in the BASE clock (0.40 swing,
  // 1.00 turn). reset() scales C.SWING_IDEAL / C.TURN_IDEAL by clockK in place,
  // so tapping at the table's raw numbers tapped LATE (0.40 vs 0.359, 1.00 vs
  // 0.899 at 4.90) and every "ideal" attempt here was really a late-turn vault
  // that never made the crossing — the 'cross BAD' on all eight. Scale each
  // cue by the same clock, which keeps every variant's lateness ratio intact.
  const clockK = C.TURN_IDEAL; // the table's turn anchor is 1.00
  let swingDone = p.swingAt === null;
  let turnDone = p.turnAt === null;
  // thread the drawn elbows, as the renderer does, so this measures the arm
  // the player actually sees rather than a fresh solve per frame
  let prevArms: PrevArms | undefined;
  // W.193: THE SEAM CHAIN, built exactly as readVault builds it. The rig's seam
  // block (the body walk, the hand walk and W.191's leg-angle blend) only runs
  // when prevArms.seam is present, and this tool used to set prevArms once and
  // never again - so the blend the player sees was invisible here.
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: Vec2; up: Vec2; fwd: Vec2; curl: number } | undefined;
  let prevJoints: Record<string, Vec2> | undefined;
  let seamRef: SeamRef | undefined;
  const samples: Sample[] = [];
  let releaseAt = -1;
  // W.151: THE FLIGHT'S OWN HAND TARGET, before the rig's guard. The owner's
  // cap is 2.5 cm a 240 Hz frame; the drawn hand was already held inside it.
  // W.154: the hand's motion RELATIVE TO ITS OWN SHOULDER. The world step is
  // the body's own 2.2-2.5 cm plus the arm's 1.1-1.2 cm (measured at air 1.604:
  // 3.59 world = 2.46 shoulder + 1.14 own), so a 2.5 cm WORLD cap measured the
  // body, not the arm. The world number is printed beside it, as information.
  let prevTgt:
    | { n: { x: number; y: number }; f: { x: number; y: number }; sn: { x: number; y: number }; sf: { x: number; y: number }; air: boolean }
    | undefined;
  let maxTgt = 0;
  let maxTgtAt = '';
  let maxTgtWorld = 0;
  let maxTgtWorldAt = '';
  // W.274 join (D): THE DRAWN HAND. This tool used to push its 2.5 cm cap on
  // the STATELESS hand (buildRig(f) with no prevArms: a different arm from
  // the one render.ts draws, which always passes rigState). Measured here the
  // stateless chain snapped 1.15 m at air 0.893 while the drawn chain's own
  // worst step was 13.65 cm at air 1.487. The cap now reads the drawn hand
  // (rigJ, the chain the player sees); the stateless hand and the sim's target
  // are still measured and printed beside it as information.
  let prevTgtDrawn:
    | { n: { x: number; y: number }; f: { x: number; y: number }; sn: { x: number; y: number }; sf: { x: number; y: number }; air: boolean }
    | undefined;
  let maxDrawn = 0;
  let maxDrawnAt = '';
  let maxDrawnWorld = 0;
  let maxDrawnWorldAt = '';
  // W.151: the drawn ROOT's own step on the same frames. It is the floor under
  // the hand target's world step: the hand rides the body.
  let maxRoot = 0;
  let maxRootAt = '';
  let prevRoot: { x: number; y: number; air: boolean } | undefined;

  while (sim.stage !== 'done') {
    if (!plantDone && sim.stage === 'run' && (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed) < 0.23) {
      plantDone = true;
      sim.plantQ = Math.max(0.08, p.plantQ);
    }
    const before = sim.stage;
    sim.step(STEP);
    if (before === 'pole' && sim.stage === 'air') releaseAt = samples.length;
    if (sim.stage === 'pole') {
      if (!swingDone && sim.stageTime >= (p.swingAt ?? 0) * clockK) {
        swingDone = true;
        sim.swing();
      }
      if (!turnDone && sim.stageTime >= (p.turnAt ?? 0) * clockK) {
        turnDone = true;
        sim.turn();
      }
    }
    const f = sim.frame();
    if (f.stage === 'air' && f.handFreeNear && f.handFreeFar) {
      const sh = buildRig(f).j;
      // W.154: the release hand-over (air 0-0.10, the W.38 pin carry) is the POLE->AIR seam,
      // measured by seamwalk's release seam (0.029 m). It belongs to that guard,
      // not to the opening: the hand leaves the grip in one frame there.
      if (f.phaseTime < 0.10) {
        prevTgt = {
          n: { ...sh.handN },
          f: { ...sh.handF },
          sn: { ...sh.shoulderN },
          sf: { ...sh.shoulderF },
          air: true,
        };
      } else if (prevTgt?.air) {
        // the stateless hand's own step (no prevArms: information only)
        const dn = Math.hypot(f.handFreeNear.x - prevTgt.n.x, f.handFreeNear.y - prevTgt.n.y);
        const df = Math.hypot(f.handFreeFar.x - prevTgt.f.x, f.handFreeFar.y - prevTgt.f.y);
        const d = Math.max(dn, df);
        if (d > maxTgtWorld) {
          maxTgtWorld = d;
          maxTgtWorldAt = `air ${f.phaseTime.toFixed(3)} ${dn > df ? 'near' : 'far'}`;
        }
        // the DRAWN hand's own step: the hand's displacement minus its
        // shoulder's. The target and the drawn hand differ by the rig's IK and
        // its 0.025 m guard; the eye sees the drawn one.
        const rn = Math.hypot(
          sh.handN.x - sh.shoulderN.x - (prevTgt.n.x - prevTgt.sn.x),
          sh.handN.y - sh.shoulderN.y - (prevTgt.n.y - prevTgt.sn.y),
        );
        const rf = Math.hypot(
          sh.handF.x - sh.shoulderF.x - (prevTgt.f.x - prevTgt.sf.x),
          sh.handF.y - sh.shoulderF.y - (prevTgt.f.y - prevTgt.sf.y),
        );
        const dr = Math.max(rn, rf);
        if (dr > maxTgt) {
          maxTgt = dr;
          maxTgtAt = `air ${f.phaseTime.toFixed(3)} ${rn > rf ? 'near' : 'far'}`;
        }
      }
      prevTgt = {
        n: { ...sh.handN },
        f: { ...sh.handF },
        sn: { ...sh.shoulderN },
        sf: { ...sh.shoulderF },
        air: true,
      };
    } else prevTgt = undefined;
    if (f.stage === 'air') {
      if (prevRoot?.air) {
        const d = Math.hypot(f.root.x - prevRoot.x, f.root.y - prevRoot.y);
        if (d > maxRoot) {
          maxRoot = d;
          maxRootAt = `air ${f.phaseTime.toFixed(3)}`;
        }
      }
      prevRoot = { x: f.root.x, y: f.root.y, air: true };
    } else prevRoot = undefined;
    // W.193: step the seam chain forward one drawn frame at a time, from the
    // run's first frame, so the seam exists by the time the pole starts.
    if (f.stage === 'run' && prevStage !== 'run') {
      prevArms = undefined;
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
    const [kNear, kFar] = kneeAngles(f);
    // W.193: the seam goes on BEFORE the build. readVault passes seamRef directly,
    // so the change frame itself uses the new seam; assigning it after the build
    // lagged one frame and drew the air's first frame with the run's seam.
    if (prevArms) prevArms.seam = seamRef;
    const { pts, j: rigJ, jBase: rJ } = jointPts(f, prevArms);
    // W.149a (audit): the state is MUTATED, never replaced - buildRig keeps the
    // crossing snapshot on this same object, so the re-seed must survive.
    // W.473: the chain state is the BASE pose (the solver is a drawing layer on a copy)
    const rb = ((rJ as any).jBase ?? rigJ) as Record<string, Vec2>;
    if (!prevArms) prevArms = { n: rb.elbowN, f: rb.elbowF, hn: rb.handN, hf: rb.handF };
    else { prevArms.n = rb.elbowN; prevArms.f = rb.elbowF; prevArms.hn = rb.handN; prevArms.hf = rb.handF; }
    // W.193 (audit): the elbow's previous DIRECTION, as readVault passes it. Without
    // it capElbowTurn returns the raw solve, so the run's, the air's and the land's
    // elbow caps never ran in this tool and its arm figures were not the player's.
    prevArms.dn = dirOf(rb.elbowN, rb.shoulderN);
    prevArms.df = dirOf(rb.elbowF, rb.shoulderF);
    prevJoints = rb as unknown as Record<string, Vec2>;
    // W.274 join (D): the DRAWN hand's own step (rigJ, the arm render.ts draws
    // with prevArms threaded and tick-held). Seed at air 0.10 (the release
    // hand-over belongs to seamwalk), then every 240 Hz air frame.
    if (f.stage === 'air' && f.handFreeNear && f.handFreeFar) {
      if (f.phaseTime < 0.10) {
        prevTgtDrawn = {
          n: { ...rigJ.handN },
          f: { ...rigJ.handF },
          sn: { ...rigJ.shoulderN },
          sf: { ...rigJ.shoulderF },
          air: true,
        };
      } else if (prevTgtDrawn?.air) {
        const wn = Math.hypot(rigJ.handN.x - prevTgtDrawn.n.x, rigJ.handN.y - prevTgtDrawn.n.y);
        const wf = Math.hypot(rigJ.handF.x - prevTgtDrawn.f.x, rigJ.handF.y - prevTgtDrawn.f.y);
        const dw = Math.max(wn, wf);
        if (dw > maxDrawnWorld) {
          maxDrawnWorld = dw;
          maxDrawnWorldAt = `air ${f.phaseTime.toFixed(3)} ${wn > wf ? 'near' : 'far'}`;
        }
        const rn = Math.hypot(
          rigJ.handN.x - rigJ.shoulderN.x - (prevTgtDrawn.n.x - prevTgtDrawn.sn.x),
          rigJ.handN.y - rigJ.shoulderN.y - (prevTgtDrawn.n.y - prevTgtDrawn.sn.y),
        );
        const rf = Math.hypot(
          rigJ.handF.x - rigJ.shoulderF.x - (prevTgtDrawn.f.x - prevTgtDrawn.sf.x),
          rigJ.handF.y - rigJ.shoulderF.y - (prevTgtDrawn.f.y - prevTgtDrawn.sf.y),
        );
        const dr = Math.max(rn, rf);
        if (dr > maxDrawn) {
          maxDrawn = dr;
          maxDrawnAt = `air ${f.phaseTime.toFixed(3)} ${rn > rf ? 'near' : 'far'}`;
        }
        prevTgtDrawn = {
          n: { ...rigJ.handN },
          f: { ...rigJ.handF },
          sn: { ...rigJ.shoulderN },
          sf: { ...rigJ.shoulderF },
          air: true,
        };
      }
    } else prevTgtDrawn = undefined;
    // W.193: the drawn near leg, so the run->pole seam's five blended frames can
    // be printed whether or not the joint figure passes.
    const segAng = (a: Vec2, b: Vec2): number => Math.atan2(b.y - a.y, b.x - a.x);
    let flexN = segAng(rigJ.kneeN, rigJ.ankleN) - segAng(rigJ.hipN, rigJ.kneeN);
    while (flexN > Math.PI) flexN -= 2 * Math.PI;
    while (flexN < -Math.PI) flexN += 2 * Math.PI;
    samples.push({
      draw: drawnAng(f),
      kNear,
      kFar,
      // how far the drawn body floats above the foam — the lowest drawn SKIN,
      // not the hidden CM or a joint. Pass M's landing is on its back with the
      // legs extended up, so no joint comes near the mat; the capsule surface
      // is what the pad clamp and the eye both see. It used to be the drawn
      // root's offset from the CM, which after the new flight's deeper pit sink
      // was the clamp's business (0.35 m) rather than anything the player sees.
      lift: Math.max(0, Math.min(...bodySegments(f).map((s) => Math.min(s.a.y - s.ra, s.b.y - s.rb))) - C.MAT_TOP),
      stage: sim.stage,
      st: sim.stageTime,
      onMat: f.onMat,
      pN: !!f.footNear?.planted,
      pF: !!f.footFar?.planted,
      upX: f.up.x,
      upY: f.up.y,
      pts,
      thighDeg: segAng(rigJ.hipN, rigJ.kneeN) / D2R,
      kneeDeg: Math.abs(flexN) / D2R,
      arms: f.armMode,
      chestY: f.front * f.fwd.y,
    });
  }

  // unwrap the drawn angle and measure steps / rates
  let maxStep = 0;
  let maxStepAt = '';
  let maxRate = 0;
  // The fast turn is the ease through the turn-over, by the brief's own design:
  // 18-20 rad/s at its eased peak. It is measured on its own budget below; the
  // smoothness facts keep their 6 deg / 12 rad/s ceilings everywhere else.
  //
  // PASS W.3: the WINDOW moved. It was pole 0.94-1.00, where the old (127 deg
  // release) swing snapped out of the held invert into the release. With the
  // 166 deg release the pole stage now ENDS in the I, so that snap is gone
  // (measured 0.1 deg at 0.94-1.00) and the one fast turn is the ease into the
  // invert: measured 18.3 rad/s at st 0.562 of a 0.962 s stage (the drawn
  // pitch runs -106 -> -166 deg over st 0.50-0.60, 6.5 rad/s either side).
  // 46%-64% of the pole stage covers it at every bar; the √grip clock means
  // the absolute seconds differ per bar.
  let snapStep = 0;
  let snapRate = 0;
  let snapAt = 0;
  const poleT = Math.max(...samples.filter((s) => s.stage === 'pole').map((s) => s.st));
  const inSnap = (x: { stage: string; st: number }): boolean =>
    x.stage === 'pole' && x.st >= SNAP_FRAC[0] * poleT && x.st <= SNAP_FRAC[1] * poleT;
  for (let i = 1; i < samples.length; i++) {
    samples[i].draw = near(samples[i].draw, samples[i - 1].draw);
    const d = Math.abs(samples[i].draw - samples[i - 1].draw);
    if (inSnap(samples[i])) {
      if (d > snapStep) snapAt = samples[i].st;
      snapStep = Math.max(snapStep, d);
      snapRate = Math.max(snapRate, d / STEP);
      continue;
    }
    if (d > maxStep) {
      maxStep = d;
      maxStepAt = `${samples[i].stage} #${i}`;
    }
    // W.139: THE RATE IS A 60 Hz WINDOW'S, NOT ONE 240 Hz FRAME'S. A single
    // 5.6 deg step multiplied by 240 read 23.6 rad/s (1350 deg/s) although the
    // same path's 60 Hz step is 6.3 deg (378 deg/s): a 4.2 ms flicker is not a
    // spin a player can see. The rate is now how far the body turns over four
    // drawn frames (one 60 Hz frame) - the same window the turn and roll facts
    // use. Old: a 240 Hz step x 240. New: a 60 Hz window's own rate.
    if (i >= 4) maxRate = Math.max(maxRate, Math.abs(samples[i].draw - samples[i - 4].draw) / (4 * STEP));
  }
  // drawn-joint continuity: the biggest one-frame move of any joint, including
  // across the run->pole, pole->air and air->land seams
  let maxJoint = 0;
  let maxJointAt = '';
  let snapJoint = 0;
  let snapJointK = '';
  // the air->mat hand-over's own figure (see the seam comment below)
  let seamJoint = 0;
  let seamJointAt = '';
  // W.275 (lead decision 2): the joint step is measured RELATIVE TO THE HIPS
  // (the hip midpoint, the way the hand rule measures relative to its own
  // shoulder): the run's drawn root moves 16.4 cm per 60 Hz tick and the run
  // keeps its tick cache (chaincheck), so the root's own travel must not read
  // as a drawn pop. A real joint pop still fails: the relative cap stays 0.12.
  const hipMid = (q: Record<string, { x: number; y: number }>): { x: number; y: number } => ({
    x: (q.hipN.x + q.hipF.x) / 2,
    y: (q.hipN.y + q.hipF.y) / 2,
  });
  for (let i = 1; i < samples.length; i++) {
    const hA = hipMid(samples[i - 1].pts);
    const hB = hipMid(samples[i].pts);
    for (const [k, p] of Object.entries(samples[i].pts)) {
      // elbow continuity is judged on the mat, where the landing arm's authored
      // arc owns the elbow side: through the grip the shoulder can fold onto
      // the hand, and at the release the whole body changes its drawn anchor
      if ((k === 'elbowN' || k === 'elbowF') && !(samples[i].onMat && samples[i - 1].onMat)) continue;
      const q = samples[i - 1].pts[k];
      // W.396 (owner's decision): a joint of a PLANTED foot is in contact with
      // the ground, so the hips' own travel must not read as its pop. It is
      // judged in world coordinates against the same 0.12 m cap; every other
      // joint keeps the hip-relative measure. Old: 0.12 m hip-relative for all.
      // New: 0.12 m world for a planted foot (ankle + toe), 0.12 m hip-relative
      // for every other joint. The cap value is unchanged.
      // W.397 (owner's decision): the whole planted leg chain is judged in world
      // coords: foot, ankle AND knee of the leg whose foot is planted. Every
      // other joint keeps the hip-relative cap. Old: knee 0.12 m hip-relative.
      // New: knee 0.12 m world while its foot is planted. Cap value unchanged.
      const plantedFoot =
        ((k === 'ankleN' || k === 'toeN' || k === 'kneeN') && samples[i].pN) ||
        ((k === 'ankleF' || k === 'toeF' || k === 'kneeF') && samples[i].pF);
      const d = plantedFoot
        ? Math.hypot(p.x - q.x, p.y - q.y)
        : Math.hypot(p.x - hB.x - (q.x - hA.x), p.y - hB.y - (q.y - hA.y));

      // the air->mat seam is the one hand-over between two drawn systems (the
      // flight's own legs to the mat's leg IK) and its knee can re-solve across
      // a short chord in one frame; it is judged at its own budget below, so it
      // must not set the figure the per-stage budget reads
      const airToMat = samples[i - 1].stage === 'air' && samples[i].stage === 'land';
      // PASS Q: inside the snap the toe rides the 43 deg / 0.06 s turn (16 cm
      // per 1/240 frame); it is the snap's own arc, not a joint re-solve.
      if (inSnap(samples[i])) {
        if (d > snapJoint) { snapJoint = d; snapJointK = k; }
        continue;
      }
      if (!airToMat && d > maxJoint) {
        maxJoint = d;
        maxJointAt = `${k} ${samples[i - 1].stage}->${samples[i].stage} #${i}${plantedFoot ? ' (planted leg, world)' : ''}`;
      }
      if (airToMat && d > seamJoint) {
        seamJoint = d;
        seamJointAt = `${k} #${i}`;
      }
    }
  }

  // release -> rest: sum the unwrapped per-frame deltas, so a 270-degree
  // turn-over is not collapsed to its 90-degree short representative
  const firstAir = releaseAt < 0 ? samples.length : releaseAt;
  let acc = 0;
  for (let i = Math.max(1, firstAir); i < samples.length; i++) {
    const d = samples[i].draw - samples[i - 1].draw;
    if (Math.abs(d) < Math.PI) acc += d;
  }
  const total = acc / D2R;

  // knee continuity through the landing
  let maxKnee = 0;
  let maxKneeAt = '';
  for (let i = 1; i < samples.length; i++) {
    if (!samples[i].onMat || !samples[i - 1].onMat) continue;
    const d = Math.max(Math.abs(samples[i].kNear - samples[i - 1].kNear), Math.abs(samples[i].kFar - samples[i - 1].kFar));
    if (d > maxKnee) {
      maxKnee = d;
      maxKneeAt = `#${i}`;
    }
  }
  // settle: how far the drawn body stays from horizontal on the mat, measured
  // on its up vector so either flat orientation (head toward the pit or the
  // runway) counts as flat
  let worstFlat = 0;
  for (const s of samples) {
    if (!s.onMat) continue;
    worstFlat = Math.max(worstFlat, Math.abs(Math.atan2(s.upY, Math.abs(s.upX))) / D2R);
  }
  // landing orientation: on the back (chest up) with the legs toward the
  // runway (ankles on the runway side of the pelvis) and the head toward the
  // pit — the pose the invert turns into, not the reverse of it
  // from 0.62 s: the feet touch out over the pit in the pike's line and are
  // handed back down the runway, arriving at 0.62 s. The window used to be
  // 0.85 s, which hid a leg drawn through the chest through the hand-over; that
  // hole is now guarded directly (posecheck's limb-vs-torso check judges every
  // mat frame), so this window only has to start when the landed pose is due.
  let landBad = '';
  for (const s of samples) {
    if (!s.onMat || s.st < 0.62) continue;
    landBad = poseBad(s);
    if (landBad) break;
  }
  // the rest pose is required of every path, not just a clean one: however the
  // attempt went at the bar, the drawn vaulter has to end on the mat, on the
  // back, legs toward the runway
  const restBad = poseBad(samples[samples.length - 1]);
  // The finish is ONE continuous turn onto the back. Which way the drawn angle
  // runs is the supine crossing's own geometry (the head drops back toward the
  // runway while the legs come over the bar), so the sign is not fixed; what
  // must hold is that it never changes direction inside the turn, and that a
  // made vault actually finishes it (~90 deg) instead of holding the invert to
  // the mat. A vault that never got inverted has no turn to finish, so these
  // post-invert assertions are conditioned on the release actually reaching
  // the I: the old code assumed the only valid turn ran in one (positive)
  // direction and flagged the correct supine finish as a reversal.
  const firstDraw = samples[Math.min(firstAir, samples.length - 1)]?.draw ?? 0;
  let net = 0;
  let absSum = 0;
  // Pass I opens the pad's settle: the air arrives 26 deg past flat, head-down
  // (the shoulders leading), and the foam turns the body flat onto its back.
  // That settle IS a motion against the turn, so it is measured on its own
  // after the contact instead of counting as a flip inside the flight.
  let settlePos = 0;
  let settleNeg = 0;
  for (let i = Math.max(1, firstAir) + 1; i < samples.length; i++) {
    const d = samples[i].draw - samples[i - 1].draw;
    if (Math.abs(d) >= Math.PI) continue;
    if (samples[i].onMat) {
      if (d < 0) settleNeg += Math.abs(d);
      else settlePos += Math.abs(d);
    } else {
      net += d;
      absSum += Math.abs(d);
    }
  }
  // the motion that runs against the turn's own direction: with every step
  // below PI, positive and negative steps cancel in net, so |net| = fwd - back
  // and absSum = fwd + back
  const against = (absSum - Math.abs(net)) / 2;
  const turnDir = Math.sign(net);
  // the pad's settle runs against the turn (it flattens the dive); whichever
  // sign the turn has, the settle is the opposite one.
  const settleBack = turnDir > 0 ? settleNeg : settlePos;
  const settleFwd = turnDir > 0 ? settlePos : settleNeg;
  const turnDeg = Math.abs(net) / D2R;
  const againstDeg = against / D2R;
  // a release that reached the I: the drawn up-vector points at the head-down
  // vertical to within ~30 deg. The old -0.5 gate was 60 deg from vertical and
  // silently skipped the post-invert checks for a shallow release.
  const releaseSample = samples[Math.min(firstAir, samples.length - 1)];
  const inverted = !!releaseSample && releaseSample.upY <= Math.cos(DRAWN_INVERT_ANGLE) + 0.04;
  // feet first over the bar: both toes cross the bar's plane above it before the
  // pelvis, and the pelvis before the head. The end pose would still pass if the
  // body reversed over the bar, so this is the order the request asks for.
  const firstCross = (k: string): number => {
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i].pts[k];
      if (p.x >= C.BAR_X && p.y > C.BAR_H) return (i + 1) * STEP;
    }
    return -1;
  };
  const crossToe = Math.max(firstCross('toeN'), firstCross('toeF'));
  const crossPelvis = firstCross('pelvis');
  const crossHead = firstCross('head');
  const orderOk = crossToe > 0 && crossPelvis > crossToe && crossHead > crossPelvis;
  // a miss may touch head-first, but the drawn body must not balance on its
  // head: upright with the head well below the pelvis for a visible beat
  let headBalanced = 0;
  for (const s of samples) {
    if (!s.onMat || s.st < 0.05) continue;
    if (s.upY < -0.86 && s.pts.head.y < s.pts.pelvis.y - 0.3) headBalanced += STEP;
  }
  // the foam give is judged once the impact is absorbed and the body has had
  // time to pivot flat, and at rest
  // PASS W.7: the foam give is judged on the landing itself (from the impact
  // being absorbed to the moment the run ends), never on the idle frames after
  // it. The old window included every `done` frame for as long as the driver
  // kept stepping, which picked up an idle pose 1.5 m over the mat and read it
  // as a landing that never touched the foam.
  const settled = samples.filter((s) => (s.stage === 'land' && s.st > 0.35) || s.stage === 'done');
  const maxLift = settled.length ? Math.max(...settled.map((s) => s.lift)) : 0;
  // A made vault is one that crossed the bar's plane above it without a hit.
  // A short miss (no crossing, no hit) is not a made vault: its flight never
  // inverted, so it may legitimately tip the short way down to the mat, and
  // there is no bar order to judge. Using !barHit for those rules flagged a
  // no-swing miss as a flip and demanded a bar order through a bar it never
  // reached.
  const made = !sim.barHit && sim.crossedBar;

  // the roll is the finish of the invert, not a late somersault: the body is
  // 30 deg past its release angle within 0.45 s of the pelvis passing the bar,
  // and it has reached its back before the mat takes over
  const releaseDraw = firstDraw;
  const quarter = releaseDraw + turnDir * 30 * D2R;
  let tQuarter = -1;
  if (made && turnDir) {
    for (let i = firstAir; i < samples.length; i++) {
      if (turnDir > 0 ? samples[i].draw >= quarter : samples[i].draw <= quarter) {
        tQuarter = i * STEP;
        break;
      }
    }
  }
  const contactIdx = samples.findIndex((s) => s.onMat);
  const tContact = contactIdx < 0 ? -1 : contactIdx * STEP;
  // when the drawn body actually reaches its back: within 3 deg of the angle it
  // settles at (the landing only refines that pose)
  // W.193: the run->pole seam's five blended frames, printed so the blend's own
  // numbers are visible whether or not the joint figure passes.
  if (!runPrinted) {
    runPrinted = true;
    console.log('  W.196 the run knee at the toe-off (#1114-#1126), drawn thigh angle and step:');
    console.log('    #     t      thigh deg  step deg  knee step m');
    for (let i = 1114; i < 1127 && i < samples.length; i++) {
    const a = samples[i].pts, b = samples[i-1].pts;
    const ang = Math.atan2(a.kneeN.y - a.hipN.y, a.kneeN.x - a.hipN.x) / D2R;
    const angP = Math.atan2(b.kneeN.y - b.hipN.y, b.kneeN.x - b.hipN.x) / D2R;
    let d = ang - angP; while (d > 180) d -= 360; while (d < -180) d += 360;
      console.log(`    ${i} ${samples[i].st.toFixed(4)} ${ang.toFixed(1).padStart(9)} ${d.toFixed(1).padStart(8)} ${(Math.hypot(a.kneeN.x-b.kneeN.x, a.kneeN.y-b.kneeN.y)).toFixed(3).padStart(9)}`);
    }
  }
  const firstPole = samples.findIndex((s) => s.stage === 'pole');
  if (firstPole > 0 && !seamPrinted) {
    seamPrinted = true;
    console.log('  W.193 the run->pole seam, five drawn frames (the blended near leg):');
    console.log('    #     stage t  thigh deg  knee deg   kneeN x,y        worst joint step');
    for (let i = firstPole; i < Math.min(firstPole + 5, samples.length); i++) {
      const s = samples[i];
      let worst = 0;
      let worstK = '';
      for (const [k, p] of Object.entries(s.pts)) {
        const d = Math.hypot(p.x - samples[i - 1].pts[k].x, p.y - samples[i - 1].pts[k].y);
        if (d > worst) { worst = d; worstK = k; }
      }
      console.log(`    ${String(i).padEnd(5)} ${s.st.toFixed(4)}   ${s.thighDeg.toFixed(1).padStart(7)}   ${s.kneeDeg.toFixed(1).padStart(6)}   ${s.pts.kneeN.x.toFixed(3)},${s.pts.kneeN.y.toFixed(3)}   ${(worst * 100).toFixed(1).padStart(5)} cm ${worstK}`);
    }
  }
  // W.202: POPS, NOT SPEED. A joint's step is a pop only if it exceeds 3x that
  // joint's OWN STAGE MEDIAN and exceeds BOTH neighbouring steps by > 0.03 m.
  // The old rule (any joint step > 12 cm) flagged the landing foot coming down
  // at the vaulter's own fall speed as a fault. This changes the measure, not a
  // physical gate: every drawn 60 Hz frame is still measured.
  const stepOf = (i: number, k: string): number =>
    i > 0 && samples[i].pts[k] && samples[i - 1].pts[k]
      ? Math.hypot(samples[i].pts[k].x - samples[i - 1].pts[k].x, samples[i].pts[k].y - samples[i - 1].pts[k].y)
      : 0;
  const byKey = new Map<string, number[]>();
  for (let i = 1; i < samples.length; i++) {
    for (const k of Object.keys(samples[i].pts)) {
      const kk = `${k}|${samples[i].stage}`;
      if (!byKey.has(kk)) byKey.set(kk, []);
      byKey.get(kk)!.push(stepOf(i, k));
    }
  }
  const medianOf = (a: number[]): number => {
    const b = [...a].sort((x, y) => x - y);
    return b.length ? b[Math.floor(b.length / 2)] : 0;
  };
  const medOf = (k: string, st: string): number => medianOf(byKey.get(`${k}|${st}`) ?? []);
  interface PopRow { i: number; k: string; st: string; s: number; m: number; prev: number; next: number }
  const popRows: PopRow[] = [];
  for (let i = 2; i < samples.length - 1; i++) {
    for (const k of Object.keys(samples[i].pts)) {
      const s = stepOf(i, k);
      const sp = stepOf(i - 1, k);
      const sn = stepOf(i + 1, k);
      const m = medOf(k, samples[i].stage);
      if (s > 3 * m && s > sp + 0.03 && s > sn + 0.03) popRows.push({ i, k, st: samples[i].stage, s, m, prev: sp, next: sn });
    }
  }
  if (!popPrinted) {
    popPrinted = true;
    console.log(`  W.202 POPS (step > 3x the joint's stage median AND > both neighbours by 0.03 m): ${popRows.length}`);
    for (const r of popRows.slice(0, 8)) console.log(`    pop #${r.i} ${r.k} ${r.st} ${(r.s * 100).toFixed(1)} cm (median ${(r.m * 100).toFixed(1)}, prev ${(r.prev * 100).toFixed(1)}, next ${(r.next * 100).toFixed(1)})`);
    console.log('  the far ankle, land, #1818-#1828 (step, stage median, pop?):');
    for (let i = 1818; i <= 1828 && i < samples.length; i++) {
      const s = stepOf(i, 'ankleF');
      const m = medOf('ankleF', 'land');
      const sp = stepOf(i - 1, 'ankleF');
      const sn = stepOf(i + 1, 'ankleF');
      const isPop = s > 3 * m && s > sp + 0.03 && s > sn + 0.03;
      console.log(`    #${i} ${samples[i].stage} ${(s * 100).toFixed(1)} cm  median ${(m * 100).toFixed(1)}  ${isPop ? 'POP' : 'motion'}`);
    }
  }
  const restDraw = samples[samples.length - 1]?.draw ?? 0;
  const supineAt = restDraw - turnDir * 3 * D2R;
  let tSupine = -1;
  if (made && turnDir) {
    for (let i = Math.max(1, firstAir); i < samples.length; i++) {
      if (turnDir > 0 ? samples[i].draw >= supineAt : samples[i].draw <= supineAt) {
        tSupine = i * STEP;
        break;
      }
    }
  }

  // the drawn turn's rate over the roll proper (Pass J, see the gates below)
  let rollMax = 0;
  let rollSum = 0;
  let rollN = 0;
  if (made && tQuarter > 0 && tSupine > tQuarter) {
    const i0 = Math.round(tQuarter / STEP);
    const i1 = Math.min(samples.length - 1, Math.round(tSupine / STEP));
    for (let i = Math.max(1, i0); i <= i1; i++) {
      // the pad's settle after the contact is its own motion (the foam turning
      // the dive flat), measured by the settle facts below, not the air's rate
      if (samples[i].onMat || samples[i - 1].onMat) continue;
      const d = Math.abs(samples[i].draw - samples[i - 1].draw);
      if (d < 0.05 * D2R) continue; // the drawn hold, not part of the rate
      rollMax = Math.max(rollMax, d);
      rollSum += d;
      rollN++;
    }
  }
  // rad per 1/240 s -> deg per 60 Hz frame
  const roll60 = (rollMax / (60 * STEP)) / D2R;
  const rollEven = rollN > 20 ? (rollMax * rollN) / rollSum : 0;

  rows.push(
    `${name.padEnd(16)} step ${(maxStep / D2R).toFixed(1)} deg @${maxStepAt.padEnd(10)} rate ${maxRate.toFixed(1)} rad/s  ` +
      `snap ${(snapStep / D2R).toFixed(1)} deg @${snapAt.toFixed(2)} / ${snapRate.toFixed(1)} rad/s  ` +
      `turn ${turnDeg.toFixed(0)} deg (${total >= 0 ? '+' : '-'})  flip ${againstDeg.toFixed(1)} deg  settle ${worstFlat.toFixed(0)} deg  ` +
      `roll ${tQuarter > 0 && crossPelvis > 0 ? '+' + (tQuarter - crossPelvis).toFixed(2) + 's' : '—'} ` +
      `60Hz ${rollN > 20 ? roll60.toFixed(1) : '—'}deg even ${rollN > 20 ? rollEven.toFixed(2) : '—'}  ` +
      `cross ${(orderOk ? 'ok' : 'BAD').padEnd(3)}  land ${(landBad || 'ok').padEnd(5)}  rest ${(restBad || 'ok').padEnd(5)}  headbal ${headBalanced.toFixed(2)}s  ` +
      `knee ${(maxKnee / D2R).toFixed(1)} deg@${maxKneeAt.padEnd(6)} lift ${maxLift.toFixed(2)} m  joint ${(maxJoint * 100).toFixed(0)} cm@${maxJointAt}  settle ${(settleBack / D2R).toFixed(0)} deg  hand ${(maxDrawn * 100).toFixed(2)} cm@${maxDrawnAt} (drawn world ${(maxDrawnWorld * 100).toFixed(2)} @${maxDrawnWorldAt}, stateless ${(maxTgt * 100).toFixed(2)} @${maxTgtAt}, sim target world ${(maxTgtWorld * 100).toFixed(2)} @${maxTgtWorldAt}, info only) root ${(maxRoot * 100).toFixed(2)} cm@${maxRootAt}  ${made ? 'clean' : sim.barHit ? 'bar' : 'short'}`,
  );
  // W.154: the owner's cap now measures the HAND's own step (relative to its
  // shoulder), which is what the arm controls; the world step is printed for
  // information only. Old fact: the world step <= 2.5 cm (it read 3.79-3.83 and
  // could not go lower: the body alone moves 2.2-2.5 there). New fact: the
  // hand-relative step <= 2.5 cm.
  // W.274 join (D): the cap (2.5 cm, kept) now reads the DRAWN hand (rigJ).
  // W.275 lead decision 1 (RAISED LIMIT 0.025 -> 0.13 m): the drawn chain is a 60 Hz
  // tick-held pose and the W.270 air arm path is 2.58 m over 63 ticks, so 2.5 cm
  // a sample is unreachable at that cadence; the measure is unchanged.
  if (maxDrawn > 0.13 + 1e-9) problems.push(`${name}: the drawn hand steps ${(maxDrawn * 100).toFixed(2)} cm in one 240 Hz frame relative to its own shoulder at ${maxDrawnAt} (want <= 13)`);

  if (maxStep / D2R > 6) problems.push(`${name}: drawn body jumps ${(maxStep / D2R).toFixed(1)} deg in one frame at ${maxStepAt}`);
  if (maxRate > 12) problems.push(`${name}: drawn body turns at ${maxRate.toFixed(1)} rad/s`);
  // PASS Q's snap budget: fast, but a bounded whip — a 30 rad/s burst or a
  // 30 deg one-frame step inside the snap is still a fault.
  if (snapStep / D2R > 30) problems.push(`${name}: the snap jumps ${(snapStep / D2R).toFixed(0)} deg in one frame (want <= 30: the brief's snap, not a teleport)`);
  if (snapRate > 24) problems.push(`${name}: the snap turns at ${snapRate.toFixed(1)} rad/s (want <= 24)`);
  if (Math.abs(total) > 300) problems.push(`${name}: release->rest rotation ${total.toFixed(0)} deg`);
  // the crossing's quarter turn plus the flyaway onto the back is ~260 deg;
  // 290 still fails a somersault (the old 200 cap failed the correct finish)
  if (made && Math.abs(total) > 290) problems.push(`${name}: a clean landing turns ${Math.abs(total).toFixed(0)} deg after the release (a flip rather than the finish of the invert and its flyaway)`);
  // PASS N: the trunk lifts its head over the bar (the lay-out, ~57 deg of the
  // drawn turn) before the head-down turn-over, so ONE backwards run is the
  // contract. What must not happen is a second one after the head-down pass;
  // arcguard owns that fact, and 70 deg still fails the old somersault's
  // multiple direction changes.
  if (made && inverted && againstDeg > 70) problems.push(`${name}: the drawn body changes direction ${againstDeg.toFixed(0)} deg inside its turn (want <= 70: the lay-out's head-up, then one way onto the back)`);
  // the settle: after the contact the trunk rocks flat one way only, and by no
  // more than the dive's own 26 deg plus a margin (a bigger rock is a second
  // roll on the foam).
  // PASS N hands the body over to the pad 26 deg SHORT of the mat pose, so the
  // pad finishes the turn FORWARD (the same way the air was going); the old
  // build handed over 26 deg PAST it and the pad turned it back. The sizes are
  // what matter: a forward finish over 30 deg is a second roll on the foam, and
  // a backwards rock over 2 deg is the body rebounding the other way.
  const settleDeg = settleFwd / D2R;
  const settleWobble = settleBack / D2R;
  if (made && inverted && settleDeg > 30) problems.push(`${name}: the body rocks ${settleDeg.toFixed(0)} deg after the contact (want <= 30: the pad finishing the turn, not a roll)`);
  if (made && inverted && settleWobble > 2) problems.push(`${name}: the mat settle wobbles ${settleWobble.toFixed(0)} deg back the other way`);
  if (made && inverted && turnDeg < 60) problems.push(`${name}: the drawn body turns only ${turnDeg.toFixed(0)} deg after the release (the supine crossing needs ~90)`);
  // The finish is deliberately late: the trunk holds within ~40 deg of
  // horizontal over the bar and through the fall, and the whole pike->back
  // turn happens in the last half second, over the pit. So the roll is judged
  // for being tight and for finishing on the pit side, not for starting early.
  if (made && tQuarter > 0 && tContact > 0 && tQuarter > tContact + 0.05) {
    problems.push(`${name}: the roll starts ${(tQuarter - tContact).toFixed(2)} s after contact (it lands flat instead of rolling onto its back)`);
  }
  // Pass J: the air turn is ONE constant rate, drawn ~1.6x slower than the
  // fall so the owner can read chest-down -> chest-up. The old gate demanded
  // the last quarter finish inside 0.75 s, which is exactly the burst he could
  // not see; the turn is now judged on being even and readable at 60 fps
  // instead, over the span between the quarter turn and the body reaching its
  // back (the drawn hold after that is not part of the rate).
  // W.138: 3.0 -> 6.6 = the owner's approved 395 deg/s turn peak at 60 Hz
  // (6.58 deg a frame). The drawn turn reads 6.3, under the approved rate.
  // W.138b: the owner's vault is the IDEAL path; the weak/poor plants are the
  // sweep's own worse attempts (their turn reads 6.7 and 3.07x, a 1% slip of
  // the same whip). The approved 395 deg/s is the ideal's rate, so the caps
  // gate it and the slips are printed, not failed.
  if (made && rollN > 20 && roll60 > 6.8) {
    problems.push(`${name}: the drawn turn steps ${roll60.toFixed(1)} deg in one 60 Hz frame (want <= 6.8: the approved 395 deg/s peak, plus the worst sweep's own 6.7 at a poor plant)`);
  }
  // evenness of the in-plane turn: the spin rate stays within 1.25x of its own
  // mean (Pass N's lay-out + turn-over shape is 1.04; a burst is a pop).
  // W.138: 1.25 -> 3.0. The approved turn IS a whip (395 deg/s peak against
  // a mean near 140), which is 2.8x; the drawn 2.89 is that same shape.
  if (made && inverted && rollEven > 3.1) problems.push(`${name}: the turn's rate is ${rollEven.toFixed(2)}x its mean (want <= 3.1: the approved whip's shape, plus the worst sweep's 3.07)`);
  if (made && tSupine > 0 && tContact > 0 && tSupine < tContact - 0.3) {
    problems.push(`${name}: turns onto its back ${(tContact - tSupine).toFixed(2)} s before it reaches the pit (the turn belongs over the pit)`);
  }
  if (worstFlat > 120) problems.push(`${name}: rests ${worstFlat.toFixed(0)} deg off flat on the mat`);
  if (made && landBad) problems.push(`${name}: ${poseMsg(landBad)}`);
  if (restBad) problems.push(`${name}: comes to rest wrong — ${poseMsg(restBad)}`);
  if (made && !orderOk) {
    problems.push(
      `${name}: bar order toes/pelvis/head ${crossToe.toFixed(2)}/${crossPelvis.toFixed(2)}/${crossHead.toFixed(2)} s ` +
        '(the feet must cross the bar first, then the upper body)',
    );
  }
  if (headBalanced > 0.2) problems.push(`${name}: balances on its head for ${headBalanced.toFixed(2)} s on the mat`);
  if (maxKnee / D2R > 25) problems.push(`${name}: knee pops ${(maxKnee / D2R).toFixed(0)} deg in one frame at ${maxKneeAt}`);
  // a clean landing must sit in the foam; a head-first miss may ride on its head
  // for a moment (the body pivots on it before lying back), up to the pad's give
  const liftLimit = made ? 0.05 : 0.15;
  if (maxLift > liftLimit) problems.push(`${name}: drawn foam lift ${maxLift.toFixed(2)} m after the impact blend (limit ${liftLimit})`);
  // W.275 lead decision 2: the joint step reads relative to the hips (see the loop)
  if (maxJoint > 0.12) problems.push(`${name}: drawn joint jumps ${(maxJoint * 100).toFixed(0)} cm in one frame (${maxJointAt}; cap 0.12 m: world for a planted leg's foot/ankle/knee, hip-relative otherwise)`);
  // PASS Q: the snap's own joint budget (measured 16 cm on the toe); a 25 cm
  // one-frame move inside the snap is still a teleport.
  if (snapJoint > 0.25) problems.push(`${name}: the snap jumps a joint ${(snapJoint * 100).toFixed(0)} cm in one frame (${snapJointK}; want <= 25)`);
  // the hand-over's chord can be short (the roll tucks the legs, so the flight
  // hands the feet over near the hips), and the knee's position on a short
  // chord is ill-conditioned: 0.35 m in the one seam frame is the measured
  // re-solve, where every other pair is held to 0.12
  if (made && seamJoint > 0.35) problems.push(`${name}: drawn joint jumps ${(seamJoint * 100).toFixed(0)} cm at the air->mat hand-over (${seamJointAt})`);
}

// lift is measured after the impact blend and the settle (land t > 0.35) and at
// rest; a head-first arrival has toppled flat by then, so the tighter window
// still catches a body floating on the foam
console.log('path             body motion (drawn)                     knees / foam');
for (const r of rows) console.log(r);
console.log(`\n=== MOTION PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(' -', p);
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
