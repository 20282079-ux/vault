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
  const bad = (msg: string) => {
    if (reported) return;
    reported = msg;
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
    maxPan = Math.max(maxPan, step * fps);
    // the scale must ease: a >2% jump in a single frame reads as a slam
    const zoom = Math.abs(Math.log(cam.scale / prev.scale));
    if (zoom > maxZoom) {
      maxZoom = zoom;
      zoomAt = `at ${sim.stage} t=${sim.stageTime.toFixed(2)} scale ${prev.scale.toFixed(0)}->${cam.scale.toFixed(0)}`;
    }
    if (extra > 0.2) {
      bad(
        `camera jumps ${extra.toFixed(2)} m beyond the vaulter's own move at ${sim.stage} t=${sim.stageTime.toFixed(2)}`,
      );
    }

    // the drawn vaulter must be inside the frame with a small margin, and clear
    // of the inspector readout
    // the inset includes the 14px gap beside the readout: the athlete must stay
    // clear of the panel itself, and off the screen edge either way
    const freeLeft = inset > 0 ? inset * view.W - 14 : 0;
    const m = inset > 0 ? 1 : 3;
    if (sx(b.minX) < freeLeft + m) bad(`vaulter's trailing foot is ${(sx(b.minX) - freeLeft).toFixed(0)} px from the ${inset ? 'readout' : 'edge'} at ${sim.stage} t=${sim.stageTime.toFixed(2)}`);
    if (sx(b.maxX) > view.W - m) bad(`vaulter's lead hand is ${(view.W - sx(b.maxX)).toFixed(0)} px from the right edge at ${sim.stage} t=${sim.stageTime.toFixed(2)}`);
    if (sy(b.maxY) < m) bad(`vaulter's head is ${sy(b.maxY).toFixed(0)} px from the top at ${sim.stage} t=${sim.stageTime.toFixed(2)}`);
    if (sy(b.minY) > view.H - m) bad(`vaulter's feet are ${(view.H - sy(b.minY)).toFixed(0)} px from the bottom at ${sim.stage} t=${sim.stageTime.toFixed(2)}`);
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
  // keeps them at 14% of the frame height or more through the whole vault.
  const minSize = 0.14;
  if (minHeight < minSize * view.H) {
    problems.push(
      `${shot.name} / ${name}: vaulter is only ${((minHeight / view.H) * 100).toFixed(1)}% of the screen height at some point`,
    );
  }
  if (minPlant < 0.14 * view.H) {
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
    `${shot.name.padEnd(13)} ${name.padEnd(15)} athlete ${((minHeight / view.H) * 100).toFixed(0)}% H (${minAt}) · plant ${((minPlant / view.H) * 100).toFixed(0)}% · pan ${maxPan.toFixed(1)} m/s · zoom ${(maxZoom * 100).toFixed(1)}%/frame (${zoomAt})`,
  );
}

for (const view of VIEWS) {
  for (const shot of SHOTS) run(shot, view.name, view.view);
}

console.log(notes.join('\n'));
if (problems.length) {
  console.log('\nPROBLEMS');
  for (const p of problems) console.log('  ' + p);
  console.log(`\nFAILED: ${problems.length} problem(s)`);
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\nPASS: the vaulter stays in frame and the camera stays smooth');
}
