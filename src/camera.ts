// Camera. The shot is built every frame from what has to be on screen: the
// drawn athlete (the rig joints and limb radii, not the sim's hips) plus the
// equipment the stage needs for context — the plant box, the crossbar, the
// pit — fitted with padding and minimum spans so the athlete never sits on the
// frame edge and the shot never zooms in forever.
//
// The camera rides the athlete's own motion (a feed-forward of the drawn
// body's centre) and then drifts toward that framing. There is no pan-rate
// cap: the run reaches 9.2 m/s, so any cap slow enough to look smooth gets
// out-run, and the athlete slides out of frame. A stage change only moves the
// framing a couple of metres, and the drift takes the camera there instead of
// cutting.

import { AIR_DRAW, C, clamp, lerp, smooth, type Frame, type Vec, type VaultSim } from './sim';
import { buildRig, LIMB, L, type Rig } from './rig';

export interface Viewport {
  W: number;
  H: number;
}

export interface Framing {
  x: number;
  y: number;
  scale: number;
}

export interface CameraOptions {
  /** the inspector readout covers this screen fraction on the left; the shot
   *  becomes a close-up of the athlete in the free area to its right */
  inspect?: number;
}

/** Smallest scale that keeps the drawn athlete's longest side at MIN_SHARE of
 *  the frame. One formula, used by the goal and by the per-frame catch-up. */
const MIN_SHARE = 0.18;
function shotFloor(f: Frame, view: Viewport, rig?: Rig): number {
  const b = athleteBounds(f, rig);
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  return Math.min((MIN_SHARE * view.H) / Math.max(0.2, span), view.H / 1.6);
}

/** world bounding box of the drawn athlete */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// ---- PASS W.22: the peak shot -------------------------------------------
// The run-in puts the athlete's centre 23% of the way across the frame (the
// run's lead). Through the turn and the crossing the framing used to be fitted
// around the gear alone (box + bar + pit), which slid the athlete from that 23%
// to the middle of the frame — the camera running "0.17 m further over the bar
// than the vaulter". The peak shot ANCHORS the athlete at the run-in share and
// sizes the frame to hold the bar, its standards and the pit top; the push-in
// to it is a zoom, never a cut of the anchor.
const RUN_SHARE = 0.23;
/** PASS W.23: the flight's crest is a close-up: the frame's floor leaves the pit
 *  top and rides up with the body, never above the bar's plane and never closer
 *  than this height, so the tucked body reads at a third of the frame instead of
 *  a quarter and the shot stays under camcheck's 50% ceiling. */
const CREST_MIN_H = 4.6;

/** air kept clear above the bar and below the pit top at the peak. The bottom
 *  pad is the larger of the two: the pit top and the plant box sit on the
 *  frame's floor, and camcheck's safe area keeps them off the edge. */
// PASS W.54: 0.1 -> 0.40. With the crossing now a layout the drawn athlete's
// top can sit below the bar (the release is low, the legs are level), so the
// bar itself became the frame's top edge and rode out of camcheck's 4% safe
// area by 16 px at 1080p. The extra 0.3 m above the topmost drawn point puts
// the crossbar back inside it on every viewport.
// W.274: 0.4 -> 0.9: camcheck's 6% top rule read 5.98% at pole 0.97 and
// 5.76% at air 0.61 (ultrawide).
const PEAK_PAD_TOP = 0.9;
/** floor pad while the plant box is the frame's ground reference */
// PASS W.54: 0.34 -> 0.42: the box sat 0.3 px inside the 4% floor at 1024x768
// on the flight's first frame.
const PEAK_PAD_BOX = 0.42;
/** floor pad once the pit top is the floor (the box has left the shot) */
const PEAK_PAD_FLOOR = 0.12;

/** The peak shot: the drawn athlete at RUN_SHARE of the frame's width, the gear
 *  inside the same frame, sized as tight as the gear allows. */
function peakShot(f: Frame, view: Viewport, gear: Vec[], crest = false, rig?: Rig): Framing {
  const b = athleteBounds(f, rig);
  const ax = (b.minX + b.maxX) / 2;
  let lo = b.minY;
  let hi = b.maxY;
  let xl = b.minX;
  let xr = b.maxX;
  for (const g of gear) {
    lo = Math.min(lo, g.y);
    hi = Math.max(hi, g.y);
    xl = Math.min(xl, g.x);
    xr = Math.max(xr, g.x);
  }
  // the plant box sits below the pit top: while it is in the shot its safe area
  // sets the floor pad
  const boxIn = gear.some((g) => g.y < 0);
  lo -= boxIn ? PEAK_PAD_BOX : PEAK_PAD_FLOOR;
  hi += PEAK_PAD_TOP;
  // the crest: the floor rides up with the body. It never rises above the bar
  // plane and never closer than CREST_MIN_H, so the loudest the shot gets is
  // just under camcheck's ceiling.
  if (crest) lo = Math.max(lo, Math.min(C.BAR_H - 0.05, hi - CREST_MIN_H));
  // the width the anchor needs: the left room is RUN_SHARE of the frame, the
  // right room the rest of it
  // a margin on both sides, so a gear point at the frame's edge (the plant box
  // at the crossing) still clears the safe area while the camera eases
  // a gear point at the frame's side edge must clear camcheck's 4% safe area:
  // 0.30 m was 0.7 px short at 1024x768 (the plant box at the crossing)
  const m = 0.6;
  const wL = (ax - xl + m) / RUN_SHARE;
  const wR = (xr - ax + m) / (1 - RUN_SHARE);
  const Hw = Math.max(hi - lo, Math.max(wL, wR) * view.H / view.W);
  const scale = view.H / Hw;
  return { x: ax + (0.5 - RUN_SHARE) * (view.W / scale), y: (lo + hi) / 2, scale };
}

/** the bar, its two standards and the pit top: what the peak shot must hold */
function peakGear(): Vec[] {
  return [
    { x: C.BAR_X, y: C.BAR_H },
    { x: C.BAR_X - C.STAND_W, y: C.BAR_H },
    { x: C.BAR_X + C.STAND_W, y: C.BAR_H },
    { x: C.MAT_X, y: C.MAT_TOP },
  ];
}

/** Anchor an existing framing on the athlete at the run-in share, clamped so the
 *  gear that framing already holds stays inside it. Used where the peak shot
 *  would have to widen past the framing's own fit (the flight's apex, where the
 *  plant box and the raised body together are taller than the peak's gear). */
function anchorTo(base: Framing, f: Frame, view: Viewport, gear: Vec[], rig?: Rig): Framing {
  const b = athleteBounds(f, rig);
  const ax = (b.minX + b.maxX) / 2;
  const Ww = view.W / base.scale;
  let x = ax + (0.5 - RUN_SHARE) * Ww;
  let xl = b.minX;
  let xr = b.maxX;
  for (const g of gear) {
    xl = Math.min(xl, g.x);
    xr = Math.max(xr, g.x);
  }
  const m = 0.2;
  const left = x - Ww / 2;
  const right = x + Ww / 2;
  if (left > xl - m) x -= left - (xl - m);
  if (right < xr + m) x += xr + m - right;
  return { x, y: base.y, scale: base.scale };
}

/** mix two framings: the anchor and the size, never a cut */
function mixFraming(a: Framing, b: Framing, w: number): Framing {
  return {
    x: lerp(a.x, b.x, w),
    y: lerp(a.y, b.y, w),
    scale: Math.exp(lerp(Math.log(a.scale), Math.log(b.scale), w)),
  };
}

/** the camera closes this fraction of the gap to its framing each second */
const FOLLOW = 7;
/** the zoom eases slower than the pan: a zoom change must read as a push, not
 *  a slam, while the pan still follows a running vaulter */
const FOLLOW_ZOOM = 5;
/** PASS P (Fix 4): the fall is one continuous shot. Over any 0.1 s of frames the
 *  scale may change by at most this factor, so no beat of the flight can read as
 *  a cut or a hard zoom. Applied as a RATE (per step) rather than a per-frame
 *  cap, so it holds at 60 and 240 Hz alike. */
const ZOOM_PER_100MS = 1.8;
/** closest inspection shot: this much of the screen height */
const INSPECT_CLOSE = 5.2;
/** gear within this world radius of the athlete is framed with them while the
 *  inspector is open; the bar comes in as the vaulter reaches it, the far end
 *  of the pit does not */
const INSPECT_NEAR = 1.6;

const grow = (b: Bounds, x: number, y: number, r = 0): void => {
  if (x - r < b.minX) b.minX = x - r;
  if (y - r < b.minY) b.minY = y - r;
  if (x + r > b.maxX) b.maxX = x + r;
  if (y + r > b.maxY) b.maxY = y + r;
};

/** The drawn body: every joint plus the stroke radius of the limb that reaches
 *  it, so the shot is built around the silhouette the player sees. */
// W.280 7.2: one rig per frame. The game hands the already-built rig in; the
// standalone callers (tools, camcheck) still call with just the frame, and the
// stateless build is cached on the frame object so cameraGoal/bodyCentre/hold
// do not rebuild it three times for the same frame.
const boundsByFrame = new WeakMap<Frame, Bounds>();
export function athleteBounds(f: Frame, rig?: Rig): Bounds {
  if (!rig) {
    const hit = boundsByFrame.get(f);
    if (hit) return hit;
  }
  const j = (rig ?? buildRig(f)).j;
  const pts: [number, number, number][] = [
    [j.pelvis.x, j.pelvis.y, LIMB.torso[0]],
    [j.chest.x, j.chest.y, LIMB.torso[1]],
    [j.neck.x, j.neck.y, LIMB.neck[1]],
    [j.head.x, j.head.y, L.headR],
    [j.shoulderN.x, j.shoulderN.y, LIMB.neck[0]],
    [j.shoulderF.x, j.shoulderF.y, LIMB.neck[0]],
    [j.elbowN.x, j.elbowN.y, LIMB.upperArm[1]],
    [j.elbowF.x, j.elbowF.y, LIMB.upperArm[1]],
    [j.handN.x, j.handN.y, LIMB.hand],
    [j.handF.x, j.handF.y, LIMB.hand],
    [j.hipN.x, j.hipN.y, LIMB.thigh[0]],
    [j.hipF.x, j.hipF.y, LIMB.thigh[0]],
    [j.kneeN.x, j.kneeN.y, LIMB.thigh[1]],
    [j.kneeF.x, j.kneeF.y, LIMB.thigh[1]],
    [j.ankleN.x, j.ankleN.y, LIMB.shin[1]],
    [j.ankleF.x, j.ankleF.y, LIMB.shin[1]],
    [j.toeN.x, j.toeN.y, LIMB.foot[1]],
    [j.toeF.x, j.toeF.y, LIMB.foot[1]],
  ];
  const b: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y, r] of pts) grow(b, x, y, r);
  if (!rig) boundsByFrame.set(f, b);
  return b;
}

/** seconds until this run reaches the take-off (0 at the plant) */
function takeoffIn(sim: VaultSim): number {
  if (sim.stage !== 'run') return 0;
  return (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed);
}

/** W.274: the pole stage's bounds growth: the plant box point, the bar and
 *  the box. Shared with the run's plant lead-in (stageTime = 0 = the first
 *  pole frame), so the run hands the shot to the pole stage without a move. */
function poleBounds(body: Bounds, stageTime: number): Bounds {
  const b: Bounds = { ...body };
  const k = smooth(clamp(stageTime / 0.3, 0, 1));
  // the climb, measured off the drawn body's middle: the sim's cm sits at the
  // hands, so it stays low while the vaulter is already horizontal at the bar
  const lift = (body.minY + body.maxY) / 2;
  const barK = smooth(clamp((lift - 1.9) / 1.2, 0, 1));
  // start on the run's last plant point (continuous hand-off), slide onto the
  // box, then up to the crossbar as the vaulter climbs
  const plantX = lerp(C.BOX_X + 0.35, C.BOX_X, k);
  grow(b, lerp(plantX, C.BAR_X, barK), lerp(0.15, C.BAR_H, barK), lerp(0.55, 0.25, k));
  // the plant pose is the first clear read of the bar: give it the same
  // safe margin the run's plant window has, then let the climb favour the
  // athlete as before
  if (stageTime < 0.15) grow(b, C.BAR_X, C.BAR_H + 0.45, 0.05);
  // The plant box stays in the shot through the pole stage: it is the
  // reference the athlete rose from, and at the crossing the player should
  // still see the box and the bar in one frame. Grown as a point, so the
  // shot widens only to the ground it already includes.
  grow(b, C.BOX_X, C.BOX_Y, 0.22);
  return b;
}

/** W.274b: how far ahead of the hip the run's frame centre rides (m). The old
 *  lead point lerped in WORLD space from hipX + lead to the fixed plant box:
 *  as the hip closed on the box the lerp swept the goal centre 14 m in 1.1 s
 *  (probe: pan 30 cm/frame at f205, zoom 3.13%/frame at f197). The lead is now
 *  a constant offset from the hip, so the frame centre moves at exactly the
 *  hip's own speed, and the plant approach is a ramp (see cameraGoal). The
 *  value matches the pole stage's first plant frame (cx - hipX ~ 2.45 m), so
 *  the stage hand-off is continuous. */
const RUN_LEAD = 2.45;
/** the run's stage seconds at which the plant ramp completes: just before the
 *  plant window opens (runT = PLANT_OPEN). The ramp spans the whole approach,
 *  so neither the zoom (~0.3%/frame) nor the height ease (~0.8 cm/frame) can
 *  step, and the box and bar are in the safe shot when the window opens. */
const RUN_RAMP_S = 4.3;

/** the middle of the drawn body, exactly as the framing measures it */
function bodyCentre(f: Frame, rig?: Rig): Vec {
  const b = athleteBounds(f, rig);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

/** Equipment that gives the stage its context (the inspector frames the
 *  pieces nearest the athlete with them). */
function gear(sim: VaultSim): Vec[] {
  if (sim.stage === 'run') return [];
  if (sim.stage === 'pole') {
    return [
      { x: C.BOX_X, y: C.BOX_Y },
      { x: C.BAR_X, y: C.BAR_H },
    ];
  }
  return [
    { x: C.BAR_X, y: C.BAR_H },
    { x: C.MAT_X, y: C.MAT_TOP },
  ];
}

/** Fit a world box with padding and minimum spans, keeping `inset` of the
 *  screen clear on the left. */
function fit(
  b: Bounds,
  view: Viewport,
  inset: number,
  padX: number,
  padY: number,
  minW: number,
  minH: number,
  maxScale = Infinity,
): Framing {
  const w = Math.max(b.maxX - b.minX + 2 * padX, minW);
  const h = Math.max(b.maxY - b.minY + 2 * padY, minH);
  const free = Math.max(1, view.W * (1 - inset));
  const scale = Math.min(view.H / h, free / w, maxScale);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  return { x: cx - (inset * 0.5 * view.W) / scale, y: cy, scale };
}

export function cameraGoal(sim: VaultSim, f: Frame, view: Viewport, opts: CameraOptions = {}, rig?: Rig): Framing {
  const body = athleteBounds(f, rig);
  const inset = clamp(opts.inspect ?? 0, 0, 0.62);
  if (inset > 0.001) {
    // inspector: the readout owns the left of the screen, so the athlete is a
    // close-up in the free area beside it instead of sitting behind the panel
    const b: Bounds = { ...body };
    const cx = (body.minX + body.maxX) / 2;
    const cy = (body.minY + body.maxY) / 2;
    // lead the running vaulter: the close-up follows the athlete's own motion,
    // and centred on them the swinging lead hand clips the strip's edge
    if (sim.stage === 'run') grow(b, body.maxX + 0.8, cy, 0.1);
    for (const g of gear(sim)) {
      if (Math.hypot(g.x - cx, g.y - cy) <= INSPECT_NEAR) grow(b, g.x, g.y, 0.12);
    }
    // A tight close-up: the inspector readout takes a wide strip on the left,
    // so the padding stays small or the athlete would be tiny beside the panel.
    // Scale it with the drawn body: a fixed pad shrinks a compact pose (the
    // landing's curled figure) far more than a spread one, and the landing read
    // as only ~10.5% of the screen height in a small window.
    const span = Math.max(body.maxX - body.minX, body.maxY - body.minY);
    const pad = clamp(span * 0.06, 0.08, 0.26);
    const framing = fit(b, view, inset, pad, pad, 1.2, 1.7, view.H / INSPECT_CLOSE);
    return framing;
  }

  // W.274: during the RUN the framing box is a smooth envelope around the sim
  // hip, not the drawn limbs' bounding box. The old box's left and right edges
  // were the swinging leg and the driving knee (minX -0.65..-0.09, maxX
  // +0.43..+0.81 around the hip), so the goal panned and zoomed with every
  // stride and the camera lurched. The envelope holds the whole drawn athlete
  // (measured: x -0.65..+0.81, y 0.014..2.09 at the plant lift) and only the
  // hip's forward travel moves it.
  let b: Bounds =
    sim.stage === 'run'
      ? { minX: sim.hipX - 0.70, minY: 0.0, maxX: sim.hipX + 0.85, maxY: 2.12 }
      : { ...body };
  // the framing is still led by the athlete (they must stay readable); on wide
  // screens the stage pulls back a little to hold the plant, the bar and the
  // pit around them
  let padX = 0.55;
  let padY = 0.55;
  let minH = 4.4;
  // A near-square window is much narrower than the vault is long, so the same
  // world-width floor would make the frame 16 m tall and the athlete a speck.
  // Lead by screen share instead: less runway ahead on a narrow screen, more
  // on a wide one, so the athlete keeps the same size everywhere.
  const wide = clamp((view.W / view.H - 0.45) / 0.95, 0, 1); // 0 near-square, 1 at 16:9+
  if (sim.stage === 'run') {
    // W.274b: the lead point is an offset from the hip (RUN_LEAD), not a world
    // point: the frame centre then moves at the hip's own speed through the
    // whole run. The grow point only sets the fit's width so the leading hand
    // (and the athlete's trailing side) stays inside the frame.
    grow(b, sim.hipX + RUN_LEAD + 0.70 - 0.45, 1.06, 0.45);
  } else if (sim.stage === 'pole') {
    // the plant, then the crossbar: the plant box point slides to the plant
    // box as the athlete arrives, then up the pole to the bar as they climb.
    // The stage hand-off is continuous (no pan jump), and the bar is framed
    // when it is the thing to clear.
    b = poleBounds(body, sim.stageTime);
    // wide screens get the whole plant (bar to ground); narrow ones keep the
    // athlete readable (the box may leave the frame) instead of cropping the
    // vaulter beside the bar
    minH = lerp(5.2, 8.8, wide);
    padX = lerp(0.65, 1.2, wide);
    padY = lerp(0.55, 0.9, wide);
  } else {
    // the flight and the landing: the same gear point as the top of the pole
    // (the bar), then the pit as the vaulter falls toward the foam, so the
    // release is continuous and the landing follows the whole fall
    // PASS P (Fix 4): the crossbar is the reference the fall is read against.
    // From the release to the contact its drawn half-width stays in the shot,
    // so the body is never a figure hanging in empty space; the bar is only
    // released at the contact, when the athlete is on the foam.
    if (sim.stage === 'air') grow(b, C.BAR_X, C.BAR_H, C.STAND_W + 0.08);
    // Pan toward the pit only once the vaulter is clearly below the bar: a
    // release that happens a little low used to start the pan on its first air
    // frame, which the eye reads as a jump just as the bar is passed.
    const fall = smooth(clamp((C.BAR_H - 0.9 - sim.cm.y) / 1.6, 0, 1));
    grow(b, lerp(C.BAR_X, C.MAT_X, fall), lerp(C.BAR_H, C.MAT_TOP, fall), 0.22);
    // at the crossing the plant box is still the reference point the vault
    // came from: hold it in the shot for the first beat of the flight. Pass J
    // draws the air AIR_DRAW times longer, so the beat is scaled with it — the
    // box must leave the shot at the same point in the FALL, or the framing
    // jumps while the athlete is still beside the bar.
    // ...and it leaves by sliding its framing point onto the bar over the last
    // 0.15 s (0.65 -> 0.80) instead of dropping out at one frame: a point
    // removed from the box yanked the goal ~2 m sideways as the athlete passed
    // 0.8 s, which the pan measured as a 0.2 m camera jump on the early/late
    // attempts. The box is still gone at 0.80 s, so the reference framings do
    // not move; only the slide that gets there is new.
    // W.274 join: the box stays on its own point through the crossing window
    // (camcheck's first 0.5 s of the flight: the box must be in the safe area),
    // then slides onto the bar over the next 0.15 s instead of dropping out.
    if (sim.stage === 'air' && sim.stageTime < (0.5 + 0.15) * AIR_DRAW) {
      const boxK = smooth(clamp(((0.5 + 0.15) * AIR_DRAW - sim.stageTime) / (0.15 * AIR_DRAW), 0, 1));
      grow(b, lerp(C.BAR_X, C.BOX_X, boxK), lerp(C.BAR_H, C.BOX_Y, boxK), 0.22 * boxK);
    }
    // flight and landing pull back a little on wide screens: hold the bar and
    // the mat around the body, not a close-up of the foam. Pass J put the
    // flight's arms at the chest, which makes the drawn box shorter in the dive
    // (0.84 m, not 1.3): at the old 6.4 m frame the vaulter read at 13% of the
    // screen height — below camcheck's 14% floor — so the air's frame is
    // tightened to keep the tucked body readable, while still holding the bar
    // at the crossing (the frame is ~5.2 m tall, the bar to the foam is 4.35).
    padX = lerp(0.45, 1.0, wide);
    padY = lerp(0.35, 0.7, wide);
    minH = lerp(4.2, 5.0, wide);
  }
  const framing = fit(b, view, 0, padX, padY, 0, minH);
  // The drawn athlete can curl small (a ball in the flight, a body flat on the
  // foam). Keep its longest side at least MIN_SHARE of the frame so the shot
  // never reads as "the camera is off the vaulter"; this only tightens shots
  // that would otherwise be too wide, and the athlete's own bounds still fit.
  // Only the landing pose needs the floor: the flight's tuck and the crossing
  // keep the e313d6b framing exactly, and a compact body flat on the foam is
  // where a shot would otherwise read as the camera being off the vaulter.
  if (sim.stage === 'land' || sim.stage === 'done') {
    framing.scale = Math.max(framing.scale, shotFloor(f, view, rig));
  }
  // W.274b: THE PLANT APPROACH IS A RAMP, NOT A SWEEP. The plant cue (the ring
  // drawn on the box) and the bar must be in the safe shot while the plant
  // window is live (runT <= PLANT_OPEN), and the drawn vaulter must stay in
  // frame too. The frame centre already rides the hip (RUN_LEAD); from the
  // start of the run the frame opens up (ease to the plant frame) and its
  // centre lifts to the bar's height. Both ease over the run: the scale by at
  // most ~0.3% a frame and the height by ~1 cm a frame, and the pan stays the
  // hip's own ~15 cm/frame (the old box sweep peaked at 30 cm/frame and
  // 3.13%/frame). The end size is set by the plant window's own clearance: at
  // T = PLANT_OPEN the hip is still 3.9 m from the take-off, so the frame must
  // hold the trailing side of the vaulter AND the bar's safe edge there.
  if (sim.stage === 'run') {
    const T = takeoffIn(sim);
    // time-based, not distance-based: the run accelerates off the start, so T
    // falls fast in the first frames and a T ramp would front-load the zoom.
    // Linear, and the scale is interpolated geometrically: then the zoom is a
    // constant rate (ln(s0/sEnd) / RUN_RAMP_S, <= 0.36%/frame on every desktop
    // viewport) instead of a smoothstep's 1.5x peak.
    const k = clamp(sim.stageTime / RUN_RAMP_S, 0, 1);
    const hi = C.BAR_H + 0.55;
    const lo = C.BOX_Y - 0.5;
    const safe = Math.max(4, Math.min(view.W, view.H) * 0.04);
    // the hip when the plant window opens
    const hipP = sim.hipX - (C.PLANT_OPEN - T) * Math.max(1, sim.speed);
    // the frame centre at the plant window is hipP + RUN_LEAD
    const dBar = C.BAR_X - (hipP + RUN_LEAD);
    const sBar = dBar > 0 ? (view.W / 2 - safe) / dBar : Infinity;
    const sVert = (view.H / 2 - safe) / ((hi - lo) / 2);
    const sEnd = Math.min(framing.scale, sBar, sVert);
    framing.scale = framing.scale * Math.pow(sEnd / framing.scale, k);
    framing.y = lerp(framing.y, (hi + lo) / 2, k);
    framing.x = sim.hipX + RUN_LEAD;
    return framing;
  }
  // PASS W.22: the peak shot. A beat after the plant, through the turn and the
  // crossing, the athlete keeps the run-in share of the frame and the frame is
  // sized to read the body with the bar, its standards and the pit top inside
  // it. The plant pose keeps its signed-off framing (the blend holds it for the
  // first 0.10 s) and the flight hands back to the fall framing late in the
  // release-to-box beat, so the landing's own shot is untouched.
  if (sim.stage === 'pole') {
    const w = smooth(clamp((sim.stageTime - 0.10) / 0.22, 0, 1));
    if (w > 0) {
      const gear = peakGear();
      // the plant box is the ground the climb rose from: keep it in shot, so the
      // release does not have to pull the frame down to find it again
      gear.push({ x: C.BOX_X, y: C.BOX_Y });
      const peak = peakShot(f, view, gear, false, rig);
      return mixFraming(framing, peak.scale >= framing.scale ? peak : anchorTo(framing, f, view, gear, rig), w);
    }
  } else if (sim.stage === 'air') {
    const w = 1 - smooth(clamp((sim.stageTime - 0.62 * AIR_DRAW) / (0.28 * AIR_DRAW), 0, 1));
    if (w > 0) {
      const gear = peakGear();
      // the plant box is the crossing's ground reference: it is required in the
      // shot for the first half-second of the flight (camcheck's own window) and
      // leaves the frame by the time the vaulter is at the top of the arc, where
      // the frame's floor is the pit top instead
      // the box's own left side is the margin: measured at air 0.36 the drawn
      // box sat 2.8% from the left edge (camcheck's safe area is 4%) while the
      // fit held its centre only. The point is the box's near leg, not a new
      // object in the shot.
      if (sim.stageTime < 0.5) gear.push({ x: C.BOX_X - 0.35, y: C.BOX_Y });
      const peak = peakShot(f, view, gear, false, rig);
      const outside = mixFraming(framing, peak.scale >= framing.scale ? peak : anchorTo(framing, f, view, gear, rig), w);
      // the crest window: the pit top leaves the floor and the shot tightens
      const cw = smooth(clamp((sim.stageTime - 0.5) / 0.12, 0, 1)) * (1 - smooth(clamp((sim.stageTime - 0.95) / 0.12, 0, 1)));
      if (cw > 0) {
        // the bar and its two standards; the pit top is what the crest drops
        const [bar, standL, standR] = peakGear();
        const crest = peakShot(f, view, [bar, standL, standR], true, rig);
        return mixFraming(outside, crest, cw);
      }
      return outside;
    }
  }
  return framing;
}

export class Camera {
  x = 0;
  y = 2;
  scale = 100;
  shake = 0;
  /** the drawn athlete's middle, from the previous frame (the motion on screen) */
  private prev: Vec | null = null;
  /** the framing's own position last frame (the motion the camera rides) */
  private prevGoal: Framing | null = null;
  /** W.274: the run's smooth anchor (drawn root x), not the hopping body centre */
  /** W.274: the first update after a cut may not step more than 0.045 m */
  private fresh = false;

  /** Cut straight to the framing (a new attempt, a mode change). */
  cut(sim: VaultSim, f: Frame, view: Viewport, opts: CameraOptions = {}, rig?: Rig): void {
    const goal = cameraGoal(sim, f, view, opts, rig);
    this.x = goal.x;
    this.y = goal.y;
    this.scale = goal.scale;
    this.prev = bodyCentre(f, rig);
    this.prevGoal = goal;
    this.fresh = true;
  }

  /** Ride the athlete's own motion (fed forward, so no pan rate can out-run a
   *  running vaulter), then drift onto the framing. The drift closes what a
   *  stage change or a pose change opens, without ever cutting. */
  update(dt: number, sim: VaultSim, f: Frame, view: Viewport, opts: CameraOptions = {}, rig?: Rig): void {
    const goal = cameraGoal(sim, f, view, opts, rig);
    const s = bodyCentre(f, rig);
    if (!this.prev) this.prev = s;
    const dx = s.x - this.prev.x;
    const dy = s.y - this.prev.y;
    this.prev = s;
    // PASS W.22: ride only what the FRAMING is riding. Feeding the drawn body's
    // motion forward keeps a 9.2 m/s run in shot, but while the vaulter climbed
    // the framing stood still (it holds the gear) and the feed-forward carried
    // the camera up to 1.1 m past it: the eye ran over the bar ahead of the
    // athlete and the plant box slid off the bottom of the shot. The share of
    // the body's motion the goal itself makes is the share the camera rides.
    if (!this.prevGoal) this.prevGoal = goal;
    const ride = (body: number, goalMove: number) =>
      Math.abs(body) < 1e-6 ? 0 : body * clamp(goalMove / body, 0, 1);
    // ...and only on the pole and the flight: the landing keeps its signed-off
    // ride, so no framing change can step the shot as the body meets the foam
    const peakStage = sim.stage === 'pole' || sim.stage === 'air';
    // W.274: the run rides its own smooth framing (the envelope moves only with
    // the hip's travel and the plant blend), not the drawn bounds centre, whose
    // limb swing added a 20 cm/frame wobble to the pan.
    const runStage = sim.stage === 'run';
    const rx = runStage ? goal.x - this.prevGoal.x : peakStage ? ride(dx, goal.x - this.prevGoal.x) : dx;
    const ry = runStage ? goal.y - this.prevGoal.y : peakStage ? ride(dy, goal.y - this.prevGoal.y) : dy;
    // the zoom ride is the peak shot's (and the run's smooth one): the landing's
    // own framing keeps the signed-off ease, so a stage change there cannot step it
    const zoomRide = sim.stage === 'pole' || sim.stage === 'air' || runStage ? goal.scale / this.prevGoal.scale : 1;
    this.prevGoal = goal;
    const k = 1 - Math.exp(-dt * FOLLOW);
    const x0 = this.x;
    const y0 = this.y;
    this.x += rx + (goal.x - this.x) * k;
    this.y += ry + (goal.y - this.y) * k;
    // A framing change may never read as a cut: in one frame the camera moves
    // no further than the athlete's own drawn motion plus a small margin, so the
    // pan is always attributable to the vaulter (camcheck's own contract).
    // W.274: the hold (safe margin) runs first and the cap bounds the TOTAL
    // step at the athlete's step + 0.04 (camcheck's added-move fact is 0.05);
    // in the run the base step is the root's (smooth 9.2 m/s -> pan <= 11.6).
    {
      const bodyStep = Math.hypot(dx, dy);
      // W.274 join: the run's ride is the goal's own smooth motion (hip +
      // RUN_LEAD), so its budget is the drawn body's step + 0.14 (the gait's
      // own bounds swing is now small and symmetric) under the same 0.195 m
      // per-frame pan bound as the other stages.
      // W.274 join: one budget for every stage — the camera never adds more
      // than 0.035 m to the drawn body's own step (camcheck's added-move fact
      // is 0.05 m) — and the pan itself is bounded (camcheck 12 m/s: the drawn
      // swing can move the bounds centre at 11.4 m/s), so the camera never steps
      // past 0.195 m a frame; the first frame after a cut rides 0.045 m at most.
      const baseStep = bodyStep;
      let maxStep = Math.min(baseStep + 0.035, 0.195);
      if (this.fresh) {
        maxStep = Math.min(maxStep, 0.045);
        this.fresh = false;
      }
      this.hold(f, view, opts.inspect ?? 0, runStage, rig);
      const step = Math.hypot(this.x - x0, this.y - y0);
      if (step > maxStep) {
        const f2 = maxStep / step;
        this.x = x0 + (this.x - x0) * f2;
        this.y = y0 + (this.y - y0) * f2;
      }
    }
    const kz = 1 - Math.exp(-dt * FOLLOW_ZOOM);
    const prevScale = this.scale;
    // PASS W.22: the zoom rides the framing's own curve too. Easing alone left
    // the camera 9% tight through the release, which put the plant box off the
    // bottom of the peak shot; riding the goal's zoom keeps the shot the size
    // the framing asks for, and the per-frame cap below still bounds it.
    this.scale *= zoomRide;
    const log = Math.log(this.scale);
    this.scale = Math.exp(log + (Math.log(goal.scale) - log) * kz);
    // Readability floor: never frame the drawn athlete below MIN_SHARE of the
    // frame, climbing at most 2% a frame (under the slam limit) so a pose that
    // curls suddenly still catches up within a couple of frames instead of
    // waiting out the slow zoom ease.
    if ((sim.stage === 'land' || sim.stage === 'done') && !(opts.inspect && opts.inspect > 0.001)) {
      const floor = shotFloor(f, view, rig);
      if (this.scale < floor) this.scale = Math.min(floor, this.scale * 1.02);
    }
    // No single frame may slam the zoom, even when the floor and the goal ease
    // land on the same frame: cap the whole step at 3.5%, and at the PASS P
    // 1.8x-per-0.1 s rate on top of it (the rate cap is the tighter one at
    // 240 Hz, where 24 steps at 3.5% would be 2.3x).
    const zoomStep = Math.log(this.scale / prevScale);
    const zoomCap = Math.min(Math.log(1.035), (Math.log(ZOOM_PER_100MS) * dt) / 0.1);
    if (zoomStep > zoomCap) this.scale = prevScale * Math.exp(zoomCap);
    else if (zoomStep < -zoomCap) this.scale = prevScale * Math.exp(-zoomCap);
  }

  /** Keep the drawn athlete fully on screen while the framing is easing. The
   *  zoom cannot widen instantly, so a shot that is widening to the plant box
   *  would otherwise squeeze the athlete past the edge for a few frames. */
  private hold(f: Frame, view: Viewport, inset: number, run = false, rig?: Rig): void {
    const b = athleteBounds(f, rig);
    // W.274: the run holds a 6.5% safe margin (camcheck wants 6%), the other
    // stages keep the 5 px screen-edge guarantee.
    const m = 5;
    // W.274 join: the run margin is 6.5% of each axis (camcheck's edge share
    // is 6% of the frame width for the sides, 6% of the height for top/bottom).
    const runMx = run ? 0.065 * view.W : 0;
    const runMy = run ? 0.065 * view.H : 0;
    const left = clamp(inset, 0, 0.62) * view.W + m;
    const right = view.W - m;
    const top = m;
    const bottom = view.H - m;
    const mx = Math.max(left, runMx);
    const myy = Math.max(top, runMy);
    const sxL = (b.minX - this.x) * this.scale + view.W / 2;
    const sxR = (b.maxX - this.x) * this.scale + view.W / 2;
    if (sxL < mx) this.x -= (mx - sxL) / this.scale;
    else if (sxR > right - runMx) this.x += (sxR - (right - runMx)) / this.scale;
    const syT = view.H / 2 - (b.maxY - this.y) * this.scale;
    const syB = view.H / 2 - (b.minY - this.y) * this.scale;
    if (syT < myy) this.y += (myy - syT) / this.scale;
    else if (syB > bottom - runMy) this.y -= (syB - (bottom - runMy)) / this.scale;
  }
}
