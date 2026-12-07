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
import { buildRig, LIMB, L } from './rig';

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
function shotFloor(f: Frame, view: Viewport): number {
  const b = athleteBounds(f);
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
export function athleteBounds(f: Frame): Bounds {
  const j = buildRig(f).j;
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
  return b;
}

/** seconds until this run reaches the take-off (0 at the plant) */
function takeoffIn(sim: VaultSim): number {
  if (sim.stage !== 'run') return 0;
  return (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed);
}

/** 0 far from the plant, 1 by the time the plant cue window opens: the shot
 *  widens progressively instead of snapping to the box. The box joins the
 *  shot on a window wide enough to hold the athlete and the box at a readable
 *  size; at a near-square window a shot with both is a 12 m frame and a 6%
 *  speck, so it keeps the athlete and lets the box (and its ring) leave the
 *  frame instead. */
function plantBlend(sim: VaultSim, view: Viewport): number {
  // Framing both would shrink the athlete below the 8% plant floor on a
  // near-square window, so there it keeps the athlete and the runway instead.
  if (sim.stage !== 'run' || view.W / view.H < 0.9) return 0;
  return smooth(clamp((1.8 - takeoffIn(sim)) / 1.1, 0, 1));
}

/** the middle of the drawn body, exactly as the framing measures it */
function bodyCentre(f: Frame): Vec {
  const b = athleteBounds(f);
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

export function cameraGoal(sim: VaultSim, f: Frame, view: Viewport, opts: CameraOptions = {}): Framing {
  const body = athleteBounds(f);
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

  const b: Bounds = { ...body };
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
  const lead = lerp(1.4, 3.0, wide);
  if (sim.stage === 'run') {
    // lead the athlete so the runway ahead stays in view; the athlete sits a
    // third from the left instead of dead centre, and still fills the screen
    // the plant cue is a ring drawn on the box: the shot has to hold the box
    // while that window is live, or the player is timing a tap at nothing
    const blend = plantBlend(sim, view);
    grow(
      b,
      lerp(sim.hipX + lead, C.BOX_X + 0.35, blend),
      lerp(0.5, 0.15, blend),
      lerp(0.45, 0.55, blend),
    );
  } else if (sim.stage === 'pole') {
    // the plant, then the crossbar: the gear point starts exactly on the run's
    // lead point and slides to the plant box as the athlete arrives, then up
    // the pole to the bar as they climb. The stage hand-off is continuous
    // (no pan jump), and the bar is framed when it is the thing to clear.
    const k = smooth(clamp(sim.stageTime / 0.3, 0, 1));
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
    if (sim.stageTime < 0.15) grow(b, C.BAR_X, C.BAR_H + 0.45, 0.05);
    // The plant box stays in the shot through the pole stage: it is the
    // reference the athlete rose from, and at the crossing the player should
    // still see the box and the bar in one frame. Grown as a point, so the
    // shot widens only to the ground it already includes.
    grow(b, C.BOX_X, C.BOX_Y, 0.22);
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
    if (sim.stage === 'air' && sim.stageTime < 0.5 * AIR_DRAW) {
      const boxK = smooth(clamp((0.5 * AIR_DRAW - sim.stageTime) / 0.15, 0, 1));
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
    framing.scale = Math.max(framing.scale, shotFloor(f, view));
  }
  // The plant's story is the box AND the bar it is setting up. If the fit is
  // a little too short to hold both, widen it just enough and centre between
  // them, eased in over the last second of the run: the bar enters by a drift
  // and the athlete is never shrunk below the readable floor.
  if (sim.stage === 'run') {
    const k = smooth(clamp((1.15 - takeoffIn(sim)) / 0.5, 0, 1));
    if (k > 0) {
      const hi = C.BAR_H + 0.55;
      const lo = C.BOX_Y - 0.5;
      const scale = Math.min(framing.scale, view.H / (hi - lo));
      framing.scale = lerp(framing.scale, scale, k);
      framing.y = lerp(framing.y, (hi + lo) / 2, k);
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

  /** Cut straight to the framing (a new attempt, a mode change). */
  cut(sim: VaultSim, f: Frame, view: Viewport, opts: CameraOptions = {}): void {
    const goal = cameraGoal(sim, f, view, opts);
    this.x = goal.x;
    this.y = goal.y;
    this.scale = goal.scale;
    this.prev = bodyCentre(f);
  }

  /** Ride the athlete's own motion (fed forward, so no pan rate can out-run a
   *  running vaulter), then drift onto the framing. The drift closes what a
   *  stage change or a pose change opens, without ever cutting. */
  update(dt: number, sim: VaultSim, f: Frame, view: Viewport, opts: CameraOptions = {}): void {
    const goal = cameraGoal(sim, f, view, opts);
    const s = bodyCentre(f);
    if (!this.prev) this.prev = s;
    const dx = s.x - this.prev.x;
    const dy = s.y - this.prev.y;
    this.prev = s;
    const k = 1 - Math.exp(-dt * FOLLOW);
    this.x += dx + (goal.x - this.x) * k;
    this.y += dy + (goal.y - this.y) * k;
    const kz = 1 - Math.exp(-dt * FOLLOW_ZOOM);
    const prevScale = this.scale;
    const log = Math.log(this.scale);
    this.scale = Math.exp(log + (Math.log(goal.scale) - log) * kz);
    // Readability floor: never frame the drawn athlete below MIN_SHARE of the
    // frame, climbing at most 2% a frame (under the slam limit) so a pose that
    // curls suddenly still catches up within a couple of frames instead of
    // waiting out the slow zoom ease.
    if ((sim.stage === 'land' || sim.stage === 'done') && !(opts.inspect && opts.inspect > 0.001)) {
      const floor = shotFloor(f, view);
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
    this.hold(f, view, opts.inspect ?? 0);
  }

  /** Keep the drawn athlete fully on screen while the framing is easing. The
   *  zoom cannot widen instantly, so a shot that is widening to the plant box
   *  would otherwise squeeze the athlete past the edge for a few frames. */
  private hold(f: Frame, view: Viewport, inset: number): void {
    const b = athleteBounds(f);
    const m = 5;
    const left = clamp(inset, 0, 0.62) * view.W + m;
    const right = view.W - m;
    const top = m;
    const bottom = view.H - m;
    const sxL = (b.minX - this.x) * this.scale + view.W / 2;
    const sxR = (b.maxX - this.x) * this.scale + view.W / 2;
    if (sxL < left) this.x -= (left - sxL) / this.scale;
    else if (sxR > right) this.x += (sxR - right) / this.scale;
    const syT = view.H / 2 - (b.maxY - this.y) * this.scale;
    const syB = view.H / 2 - (b.minY - this.y) * this.scale;
    if (syT < top) this.y += (top - syT) / this.scale;
    else if (syB > bottom) this.y -= (syB - bottom) / this.scale;
  }
}
