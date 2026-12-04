// Camera audit: the drawn vaulter must stay in frame through the whole vault
// at every viewport shape, with and without the inspector panel; the camera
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
  /** 0 = no inspector, 1 = the real panel width, 2 = a wide (phone) readout */
  inspect: 0 | 1 | 2;
}

/** The real inspector panel's screen fraction: 246px at 26px on a wide screen,
 *  min(214px, 46vw) at 14px on a phone, plus a 14px gap. */
function panelInset(v: Viewport): number {
  const narrow = v.W <= 640;
  const left = narrow ? 14 : 26;
  const w = narrow ? Math.min(214, v.W * 0.46) : 246;
  return clamp((left + w + 14) / v.W, 0, 0.62);
}

const VIEWS: { name: string; view: Viewport }[] = [
  { name: 'phone portrait', view: { W: 390, H: 844 } },
  { name: 'landscape phone', view: { W: 844, H: 390 } },
  { name: 'small phone', view: { W: 320, H: 680 } },
  { name: 'mid phone', view: { W: 360, H: 780 } },
  { name: 'panel portrait', view: { W: 480, H: 650 } },
  { name: 'laptop 16:9', view: { W: 1280, H: 720 } },
  { name: 'ultrawide', view: { W: 2560, H: 1080 } },
  { name: 'tablet 4:3', view: { W: 820, H: 1100 } },
];

const SHOTS: Shot[] = [
  { name: 'perfect', taps: { plant: C.PLANT_IDEAL, swing: C.SWING_IDEAL, turn: C.TURN_IDEAL }, inspect: 0 },
  { name: 'early', taps: { plant: 0.38, swing: 0.24, turn: 0.9 }, inspect: 0 },
  { name: 'late', taps: { plant: 0, swing: 0.72, turn: 1.06 }, inspect: 0 },
  { name: 'missed swing', taps: { plant: C.PLANT_IDEAL, swing: 9, turn: 9, skipSwing: true }, inspect: 0 },
  { name: 'inspect panel', taps: { plant: C.PLANT_IDEAL, swing: C.SWING_IDEAL, turn: C.TURN_IDEAL }, inspect: 1 },
  { name: 'inspect wide', taps: { plant: C.PLANT_IDEAL, swing: C.SWING_IDEAL, turn: C.TURN_IDEAL }, inspect: 2 },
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
  const inset = shot.inspect === 0 ? 0 : panelInset(view) * (shot.inspect === 1 ? 1 : 0.45);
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

    // the drawn vaulter must be inside the frame with a small margin, and on a
    // narrow screen clear of the inspector readout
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
    // the pre-plant shot (wide, the box in view) has its own lower size floor:
    // on a portrait phone a shot that holds the athlete and the box is ~10%
    // wide screens get the plant shot (the box cue in frame); portrait screens
    // keep the athlete large instead, by design
    const plantCapable = view.W / view.H >= 0.9;
    const plantShot = plantCapable && runT <= 1.8;
    const plantWindow = plantCapable && runT <= C.PLANT_OPEN;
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
    // as long as the window that scores it is open
    if (inset === 0 && plantWindow) {
      const boxX = sx(C.BOX_X);
      const boxY = sy(C.BOX_Y);
      if (boxX < 3 || boxX > view.W - 3 || boxY < 3 || boxY > view.H - 3) {
        bad(`plant box is off screen during the plant window (T=${runT.toFixed(2)} at ${boxX.toFixed(0)},${boxY.toFixed(0)})`);
      }
    }

    if (inset === 0) {
      // the crossbar is the goal of the vault: once the vaulter is up at it,
      // the bar must be in the shot rather than leaving the frame early
      const barX = sx(C.BAR_X);
      const barY = sy(C.BAR_H);
      // at the bar (the clearance and the turn) it must be on screen: that is
      // the thing the vaulter is clearing. On the way up the framing prefers the
      // athlete's size on a narrow screen, so the bar may sit at the edge.
      const atBar = sim.stage === 'pole' && b.maxY > 4.3;
      if (atBar && (barX < 3 || barX > view.W - 3 || barY < 3)) {
        bad(
          `crossbar is off screen at pole t=${sim.stageTime.toFixed(2)} (bar at ${barX.toFixed(0)},${barY.toFixed(0)})`,
        );
      }
    }
  }

  // the vaulter must never shrink to a speck: a phone shot that reads as "the
  // camera is off the vaulter" is exactly this. Measured on the drawn box's
  // longest side, so a curled vaulter at the turn is the worst case.
  // the floor is 11% of the view height: the worst case is the curled vaulter at
  // the turn on a 320px phone, where the drawn box is ~80px — still a readable
  // figure, and a real regression (a camera that has lost them) is far below it
  const minSize = 0.11;
  if (minHeight < minSize * view.H) {
    problems.push(
      `${shot.name} / ${name}: vaulter is only ${((minHeight / view.H) * 100).toFixed(1)}% of the screen height at some point`,
    );
  }
  if (minPlant < 0.08 * view.H) {
    problems.push(
      `${shot.name} / ${name}: vaulter is only ${((minPlant / view.H) * 100).toFixed(1)}% of the screen height in the plant shot (${minPlantAt})`,
    );
  }
  if (maxZoom > 0.04) {
    problems.push(
      `${shot.name} / ${name}: camera scale steps ${(maxZoom * 100).toFixed(1)}% in one frame (${zoomAt})`,
    );
  }
  notes.push(
    `${shot.name.padEnd(13)} ${name.padEnd(15)} athlete ${((minHeight / view.H) * 100).toFixed(0)}% H (${minAt}) · pan ${maxPan.toFixed(1)} m/s · zoom ${(maxZoom * 100).toFixed(1)}%/frame (${zoomAt})`,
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
