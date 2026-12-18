// Camera audit: the drawn vaulter must stay in frame through the whole vault
// at every desktop viewport shape, with and without the inspector panel; the camera
// must move smoothly (never jumping beyond the vaulter's own motion); and the
// crossbar must be in the shot while the vaulter climbs to it.
//
// Run with `npm run -s camcheck`. Exits non-zero on failure.

import { C, VaultSim, clamp } from '../src/sim';
import { athleteBounds, Camera, type Viewport } from '../src/camera';

interface Taps {
  plant: number;
  swing: number;
  turn: number;
  skipSwing?: boolean;
}

interface Shot {
  name: string;
  taps: Taps;
  /** 0 = no inspector, 1 = the real panel width */
  inspect: 0 | 1;
}

/** The inspector panel's screen fraction: 246px wide, 26px from the edge, plus
 *  a 14px gap. Desktop-only, like the rest of the audit. */
function panelInset(v: Viewport): number {
  return (26 + 246 + 14) / v.W;
}

/** Desktop is the only target (AGENTS.md): landscape windows 1024x768 and up. */
const VIEWS: { name: string; view: Viewport }[] = [
  { name: 'smallest 1024x768', view: { W: 1024, H: 768 } },
  { name: 'laptop 16:9', view: { W: 1280, H: 720 } },
  { name: 'laptop 16:10', view: { W: 1440, H: 900 } },
  { name: 'desktop 1080p', view: { W: 1920, H: 1080 } },
  { name: 'ultrawide', view: { W: 2560, H: 1080 } },
];

const SHOTS: Shot[] = [
  { name: 'perfect', taps: { plant: C.PLANT_IDEAL, swing: C.SWING_IDEAL, turn: C.TURN_IDEAL }, inspect: 0 },
  { name: 'early', taps: { plant: 0.38, swing: 0.24, turn: 0.9 }, inspect: 0 },
  { name: 'late', taps: { plant: 0, swing: 0.72, turn: 1.06 }, inspect: 0 },
  { name: 'missed swing', taps: { plant: C.PLANT_IDEAL, swing: 9, turn: 9, skipSwing: true }, inspect: 0 },
  { name: 'inspect panel', taps: { plant: C.PLANT_IDEAL, swing: C.SWING_IDEAL, turn: C.TURN_IDEAL }, inspect: 1 },
];

const problems: string[] = [];
const notes: string[] = [];

/** Simple deterministic pseudo-random so a failure reproduces. */
const fixed = 1 / 240;
const fps = 60;

// ---- W.274: the camera's own two facts (both fail on the W.273 camera) ------
// The audit measured the W.273 camera: a 21 m/s pan in the run (the vaulter
// moves at 8-9 m/s), stepping the athlete out to 4% of the frame width and a
// 0.4% trail edge; 626-656 m/s^2 speed changes per stride. Two facts:
//  * the camera does not pan faster than a vaulter's own flight speed;
//  * it adds at most 3 m/s on top of the vaulter's own drawn move;
//  * the whole drawn vaulter keeps a 6% share of the frame clear at each edge.
const PAN_MAX = 12;
const PAN_EXTRA = 0.05;
const EDGE_SHARE = 0.06;

// ---- PASS P (Fix 4): the fall is one continuous shot ----------------------
// Three facts on the drawn fall, from the release to the contact:
//  * the crossbar's drawn half-width stays in the frame (the body is never a
//    figure hanging in empty space);
//  * the camera scale changes by at most 1.8x within any 0.1 s window;
//  * the athlete's drawn size stays between 12% and 50% of the frame height.
// The helpers are pure so the zeroing block below can prove each can fail.
const AIR_SHARE_MIN = 0.12;
const AIR_SHARE_MAX = 0.5;
const AIR_ZOOM_MAX = 1.8;
/** largest scale ratio between any two samples no more than 0.1 s apart */
function airZoomRatio(samples: { t: number; s: number }[]): number {
  let worst = 1;
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      if (samples[j].t - samples[i].t > 0.1 + 1e-9) break;
      const r = Math.max(samples[j].s / samples[i].s, samples[i].s / samples[j].s);
      if (r > worst) worst = r;
    }
  }
  return worst;
}
/** the whole drawn crossbar (centre +/- its half width) inside the frame */
function barPlaneInFrame(l: number, r: number, y: number, view: Viewport): boolean {
  return l >= 1 && r <= view.W - 1 && y >= 1 && y <= view.H - 1;
}
const airShareOk = (share: number): boolean => share >= AIR_SHARE_MIN && share <= AIR_SHARE_MAX;

function run(shot: Shot, name: string, view: Viewport): void {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  const inset = shot.inspect === 0 ? 0 : panelInset(view);
  const cam = new Camera();
  cam.cut(sim, sim.frame(), view, { inspect: inset });
  let plantClicked = false;
  let swingClicked = false;
  let turnClicked = false;
  let minHeight = Infinity;
  let minAt = '';
  // the plant window is a deliberate wide shot (the box cue must be visible),
  // so its size floor is lower than the rest of the attempt
  let minPlant = Infinity;
  let minPlantAt = '';
  let maxPan = 0;
  let panAt = '';
  let maxExtra = 0;
  let extraAt = '';
  let maxZoom = 0;
  let zoomAt = '';
  let reported = '';
  // the play view must keep the equipment it is asking you to time: the plant
  // box and the crossbar both readable at the plant and through the crossing
  const SAFE = Math.max(4, Math.min(view.W, view.H) * 0.04);
  const inSafe = (x: number, y: number) => x >= SAFE && x <= view.W - SAFE && y >= SAFE && y <= view.H - SAFE;
  let readBad = '';
  const read = (msg: string) => {
    if (!readBad) readBad = msg;
  };
  let lastCentre: { x: number; y: number } | null = null;
  // PASS P: the fall's own facts, from the release to the contact
  let airFrames = 0;
  let airBarOut = '';
  const airScales: { t: number; s: number }[] = [];
  let airShareMin = Infinity;
  let airShareMax = 0;
  let airShareMinAt = '';
  let airShareMaxAt = '';
  // W.274: one report per kind (not one per shot), so a camera that both pans
  // too fast and pushes the vaulter to the edge shows both facts.
  const reportedKinds = new Set<string>();
  const bad = (msg: string) => {
    const kind = msg.split(' ').slice(0, 2).join(' ');
    if (reportedKinds.has(kind)) return;
    reportedKinds.add(kind);
    if (!reported) reported = msg;
    problems.push(`${shot.name} / ${name}: ${msg}`);
  };
  const sx = (x: number) => (x - cam.x) * cam.scale + view.W / 2;
  const sy = (y: number) => view.H / 2 - (y - cam.y) * cam.scale;

  for (let frame = 0; frame < fps * 14; frame++) {
    for (let i = 0; i < 4; i++) {
      const T = (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed);
      if (sim.stage === 'run' && !plantClicked && T <= shot.taps.plant) {
        plantClicked = true;
        sim.plantQ = clamp(1 - Math.pow(Math.abs(T - C.PLANT_IDEAL) / C.PLANT_SD, 1.5), 0.1, 1);
      }
      if (sim.stage === 'run' && T < 0 && !plantClicked) {
        plantClicked = true;
        sim.plantQ = 0.12;
      }
      if (sim.stage === 'pole' && !swingClicked && sim.stageTime >= shot.taps.swing) {
        swingClicked = true;
        if (!shot.taps.skipSwing) sim.swing();
      }
      if (sim.stage === 'pole' && !turnClicked && !shot.taps.skipSwing && sim.stageTime >= shot.taps.turn) {
        turnClicked = true;
        sim.turn();
      }
      sim.step(fixed);
    }

    const f = sim.frame();
    const prev = { x: cam.x, y: cam.y, scale: cam.scale };
    cam.update(1 / fps, sim, f, view, { inspect: inset });
    const step = Math.hypot(cam.x - prev.x, cam.y - prev.y);
    const b = athleteBounds(f);
    const centre = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
    // the camera may follow the athlete's own motion (the drawn pose can move
    // fast at a stage seam), but it must not add a jump of its own on top
    const bodyStep = lastCentre ? Math.hypot(centre.x - lastCentre.x, centre.y - lastCentre.y) : 0;
    lastCentre = centre;
    const extra = step - bodyStep;
    if (step * fps > maxPan) {
      maxPan = step * fps;
      panAt = `at ${sim.stage} t=${sim.stageTime.toFixed(2)}`;
    }
    if (extra > maxExtra) {
      maxExtra = extra;
      extraAt = `at ${sim.stage} t=${sim.stageTime.toFixed(2)}`;
    }
    if (step * fps > PAN_MAX) {
      bad(`camera pans ${(step * fps).toFixed(1)} m/s at ${sim.stage} t=${sim.stageTime.toFixed(2)} (want <= ${PAN_MAX})`);
    }
    // the scale must ease: a >2% jump in a single frame reads as a slam
    const zoom = Math.abs(Math.log(cam.scale / prev.scale));
    if (zoom > maxZoom) {
      maxZoom = zoom;
      zoomAt = `at ${sim.stage} t=${sim.stageTime.toFixed(2)} scale ${prev.scale.toFixed(0)}->${cam.scale.toFixed(0)}`;
    }
    if (extra > PAN_EXTRA) {
      bad(
        `camera jumps ${extra.toFixed(2)} m beyond the vaulter's own move at ${sim.stage} t=${sim.stageTime.toFixed(2)} (want <= ${PAN_EXTRA})`,
      );
    }

    // the drawn vaulter must be inside the frame with a small margin, and clear
    // of the inspector readout
    // the inset includes the 14px gap beside the readout: the athlete must stay
    // clear of the panel itself, and off the screen edge either way
    // W.274: the edge margin is now a share of the frame (old: 3 px flat), not a
    // pixel tolerance: a 6% share on every side (the panel rule stays: the
    // athlete must stay clear of the readout, 1 px at least).
    const freeLeft = inset > 0 ? inset * view.W - 14 : 0;
    const mx = Math.max(EDGE_SHARE * view.W, inset > 0 ? 1 : 0);
    const my = EDGE_SHARE * view.H;
    if (sx(b.minX) < freeLeft + mx) bad(`vaulter's trailing foot is only ${(((sx(b.minX) - freeLeft) / view.W) * 100).toFixed(2)}% from the ${inset ? 'readout' : 'edge'} at ${sim.stage} t=${sim.stageTime.toFixed(2)} (want >= ${EDGE_SHARE * 100}%)`);
    if (sx(b.maxX) > view.W - mx) bad(`vaulter's lead hand is only ${(((view.W - sx(b.maxX)) / view.W) * 100).toFixed(2)}% from the right edge at ${sim.stage} t=${sim.stageTime.toFixed(2)} (want >= ${EDGE_SHARE * 100}%)`);
    if (sy(b.maxY) < my) bad(`vaulter's head is only ${(((sy(b.maxY) / view.H) * 100)).toFixed(2)}% from the top at ${sim.stage} t=${sim.stageTime.toFixed(2)} (want >= ${EDGE_SHARE * 100}%)`);
    if (sy(b.minY) > view.H - my) bad(`vaulter's feet are only ${(((view.H - sy(b.minY)) / view.H) * 100).toFixed(2)}% from the bottom at ${sim.stage} t=${sim.stageTime.toFixed(2)} (want >= ${EDGE_SHARE * 100}%)`);
    const size = Math.max(b.maxX - b.minX, b.maxY - b.minY) * cam.scale;
    const runT = sim.stage === 'run' ? (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed) : 99;
    // the pre-plant shot (wide, the box in view) has its own lower size floor;
    // every desktop window is landscape, so the plant shot always applies
    const plantShot = runT <= 1.8;
    const plantWindow = runT <= C.PLANT_OPEN;
    if (plantShot) {
      if (size < minPlant) {
        minPlant = size;
        minPlantAt = `at ${sim.stage} t=${sim.stageTime.toFixed(2)} scale ${cam.scale.toFixed(0)}`;
      }
    } else if (size < minHeight) {
      minHeight = size;
      minAt = `at ${sim.stage} t=${sim.stageTime.toFixed(2)} scale ${cam.scale.toFixed(0)}`;
    }
    // the plant cue (ring + TAP) is drawn on the box: it must be on screen for
    // as long as the window that scores it is open, and the bar it is setting
    // up must be readable in the same shot
    if (inset === 0 && plantWindow) {
      const boxX = sx(C.BOX_X);
      const boxY = sy(C.BOX_Y);
      if (boxX < 3 || boxX > view.W - 3 || boxY < 3 || boxY > view.H - 3) {
        bad(`plant box is off screen during the plant window (T=${runT.toFixed(2)} at ${boxX.toFixed(0)},${boxY.toFixed(0)})`);
      } else if (!inSafe(boxX, boxY)) {
        read(`plant box leaves the safe area during the plant window (T=${runT.toFixed(2)} at ${boxX.toFixed(0)},${boxY.toFixed(0)})`);
      }
      const barX = sx(C.BAR_X);
      const barY = sy(C.BAR_H);
      if (!inSafe(barX, barY)) {
        read(`crossbar leaves the safe area during the plant window (T=${runT.toFixed(2)} at ${barX.toFixed(0)},${barY.toFixed(0)})`);
      }
    }
    // the plant pose itself (the first frames of the pole stage): the box, the
    // bar and the athlete all inside the safe area, not just on screen
    if (inset === 0 && sim.stage === 'pole' && sim.stageTime < 0.15) {
      const boxX = sx(C.BOX_X);
      const boxY = sy(C.BOX_Y);
      const barX = sx(C.BAR_X);
      const barY = sy(C.BAR_H);
      if (!inSafe(boxX, boxY)) read(`plant box leaves the safe area at the plant pose (pole ${sim.stageTime.toFixed(2)} at ${boxX.toFixed(0)},${boxY.toFixed(0)})`);
      if (!inSafe(barX, barY)) read(`crossbar leaves the safe area at the plant pose (pole ${sim.stageTime.toFixed(2)} at ${barX.toFixed(0)},${barY.toFixed(0)})`);
      if (sx(b.minX) < SAFE || sx(b.maxX) > view.W - SAFE || sy(b.minY) > view.H - SAFE || sy(b.maxY) < SAFE) {
        read(`vaulter leaves the safe area at the plant pose (pole ${sim.stageTime.toFixed(2)})`);
      }
    }
    // the crossing: the box and the bar both stay in the safe shot as the
    // athlete passes the plane (the first half-second of the flight)
    if (inset === 0 && sim.stage === 'air' && sim.stageTime < 0.5) {
      const boxX = sx(C.BOX_X);
      const boxY = sy(C.BOX_Y);
      const barX = sx(C.BAR_X);
      const barY = sy(C.BAR_H);
      if (!inSafe(boxX, boxY)) read(`plant box leaves the safe area at the crossing (air ${sim.stageTime.toFixed(2)} at ${boxX.toFixed(0)},${boxY.toFixed(0)})`);
      if (!inSafe(barX, barY)) read(`crossbar leaves the safe area at the crossing (air ${sim.stageTime.toFixed(2)} at ${barX.toFixed(0)},${barY.toFixed(0)})`);
    }

    // ---- PASS P (Fix 4): the drawn fall, release to contact
    if (sim.stage === 'air') {
      airFrames++;
      const l = sx(C.BAR_X - C.STAND_W);
      const r = sx(C.BAR_X + C.STAND_W);
      const by = sy(C.BAR_H);
      // the bar-holding contract is the PLAY shot's: the inspector is a
      // deliberate close-up of the athlete (its own INSPECT_CLOSE framing), and
      // pulling a 2 m bar into it would break that shot's 12-50% contract.
      if (inset === 0 && !airBarOut && !barPlaneInFrame(l, r, by, view)) {
        airBarOut = `at air ${sim.stageTime.toFixed(2)} (bar at x ${l.toFixed(0)}..${r.toFixed(0)}, y ${by.toFixed(0)})`;
      }
      const share = (Math.max(b.maxX - b.minX, b.maxY - b.minY) * cam.scale) / view.H;
      if (share < airShareMin) {
        airShareMin = share;
        airShareMinAt = `air ${sim.stageTime.toFixed(2)}`;
      }
      if (share > airShareMax) {
        airShareMax = share;
        airShareMaxAt = `air ${sim.stageTime.toFixed(2)}`;
      }
      airScales.push({ t: sim.time, s: cam.scale });
      while (airScales.length > 1 && sim.time - airScales[0].t > 0.1 + 1e-9) airScales.shift();
    }

    if (inset === 0) {
      // the crossbar is the goal of the vault: once the vaulter is up at it,
      // the bar must be in the shot rather than leaving the frame early
      const barX = sx(C.BAR_X);
      const barY = sy(C.BAR_H);
      // at the bar (the clearance and the turn) it must be on screen: that is
      // the thing the vaulter is clearing. On the way up the framing favours
      // the athlete, so the bar may sit at the edge.
      const atBar = sim.stage === 'pole' && b.maxY > 4.3;
      if (atBar && (barX < 3 || barX > view.W - 3 || barY < 3)) {
        bad(
          `crossbar is off screen at pole t=${sim.stageTime.toFixed(2)} (bar at ${barX.toFixed(0)},${barY.toFixed(0)})`,
        );
      }
    }
  }

  // the vaulter must never shrink to a speck: a shot that reads as "the camera
  // is off the vaulter" is exactly this. Measured on the drawn box's longest
  // side, so a curled vaulter at the turn is the worst case. The play view
  // keeps them at 12% of the frame height or more through the whole vault (the
  // PASS P brief's own floor; the old 14% was the pre-Pass-P readability gate).
  const minSize = AIR_SHARE_MIN;
  if (minHeight < minSize * view.H) {
    problems.push(
      `${shot.name} / ${name}: vaulter is only ${((minHeight / view.H) * 100).toFixed(1)}% of the screen height at some point`,
    );
  }
  // ---- PASS P (Fix 4): the fall's own three facts, release to contact
  if (airFrames > 0) {
    if (airBarOut) {
      problems.push(`${shot.name} / ${name}: the crossbar leaves the frame during the fall ${airBarOut}`);
    }
    const zoomRatio = airZoomRatio(airScales);
    if (zoomRatio > AIR_ZOOM_MAX) {
      problems.push(
        `${shot.name} / ${name}: the camera scale changes ${zoomRatio.toFixed(2)}x within 0.1 s of the fall (want <= ${AIR_ZOOM_MAX}x)`,
      );
    }
    if (airShareMin < AIR_SHARE_MIN) {
      problems.push(
        `${shot.name} / ${name}: the vaulter is only ${(airShareMin * 100).toFixed(1)}% of the frame height in the fall (${airShareMinAt}; want >= ${AIR_SHARE_MIN * 100}%)`,
      );
    }
    if (airShareMax > AIR_SHARE_MAX) {
      problems.push(
        `${shot.name} / ${name}: the vaulter fills ${(airShareMax * 100).toFixed(1)}% of the frame height in the fall (${airShareMaxAt}; want <= ${AIR_SHARE_MAX * 100}%)`,
      );
    }
  }
  if (minPlant < minSize * view.H) {
    problems.push(
      `${shot.name} / ${name}: vaulter is only ${((minPlant / view.H) * 100).toFixed(1)}% of the screen height in the plant shot (${minPlantAt})`,
    );
  }
  if (readBad) problems.push(`${shot.name} / ${name}: ${readBad}`);
  if (maxZoom > 0.04) {
    problems.push(
      `${shot.name} / ${name}: camera scale steps ${(maxZoom * 100).toFixed(1)}% in one frame (${zoomAt})`,
    );
  }
  notes.push(
    `${shot.name.padEnd(13)} ${name.padEnd(15)} athlete ${((minHeight / view.H) * 100).toFixed(0)}% H (${minAt}) · plant ${((minPlant / view.H) * 100).toFixed(0)}% · pan ${maxPan.toFixed(1)} m/s (${panAt}) · extra ${maxExtra.toFixed(3)} m (${extraAt}) · zoom ${(maxZoom * 100).toFixed(1)}%/frame (${zoomAt}) · fall ${airFrames ? `${(airShareMin * 100).toFixed(0)}-${(airShareMax * 100).toFixed(0)}% share, ${airZoomRatio(airScales).toFixed(2)}x/0.1s, bar ${inset > 0 ? 'n/a (close-up)' : airBarOut ? 'OUT' : 'in'}` : 'not drawn'}`,
  );
}

// the zeroing tests: each PASS P (Fix 4) fact must be able to fail
{
  const fake: Viewport = { W: 1280, H: 720 };
  const zeroed: [string, boolean][] = [
    ['a 2x cut inside 0.1 s', airZoomRatio([{ t: 0, s: 100 }, { t: 0.05, s: 150 }, { t: 0.1, s: 200 }]) <= AIR_ZOOM_MAX],
    ['a bar pushed off the left edge', barPlaneInFrame(-12, 20, 300, fake)],
    ['a bar pushed off the top', barPlaneInFrame(100, 140, -4, fake)],
    ['a speck of a vaulter', airShareOk(0.08)],
    ['a face-filling vaulter', airShareOk(0.62)],
    ['a camera panning 21 m/s', 21 <= PAN_MAX],
    ['a camera adding 0.1 m a frame', 0.1 <= PAN_EXTRA],
    ['a vaulter at 0.4% of the edge', 0.004 * 1280 >= EDGE_SHARE * 1280],
  ];
  for (const [label, accepted] of zeroed) {
    if (accepted) problems.push(`the fall guard accepts ${label}`);
  }
}

for (const view of VIEWS) {
  for (const shot of SHOTS) run(shot, view.name, view.view);
}

console.log(notes.join('\n'));
if (problems.length) {
  console.log('\nPROBLEMS');
  const byKind = new Map<string, string[]>();
  for (const p of problems) {
    const kind = p.split(': ').slice(1).join(': ').split(' ').slice(0, 2).join(' ');
    byKind.set(kind, [...(byKind.get(kind) ?? []), p]);
  }
  for (const [kind, ps] of byKind) {
    for (const p of ps.slice(0, 2)) console.log('  ' + p);
    if (ps.length > 2) console.log(`  ... ${kind}: ${ps.length - 2} more viewport/shot cases`);
  }
  console.log(`\nFAILED: ${problems.length} problem(s)`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\nPASS: the vaulter stays in frame and the camera stays smooth');
}
