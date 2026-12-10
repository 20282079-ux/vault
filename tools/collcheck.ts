// Collision audit for the drawn athlete. Everything here is measured on thick
// limb segments built from the rig the renderer strokes, not on the sim's own
// sample points, so a limb that passes through the bar between two joints is
// still caught. Checks: bar knocks are real contacts and never missed, the
// athlete lands inside the pit without being slid into it, nothing sinks
// through the foam, and no foot goes under the runway.
import { VaultSim, C, bodySegments, barPlaneClearance, segClearance, matSurfaceAt, foamTopAt, type Frame } from '../src/sim';

/** Independent of the sim's checks; the shape itself is shared with the game. */
function drawn(f: Frame) {
  return bodySegments(f);
}

interface Run {
  plantQ: number;
  swingT: number;
  turnT: number;
  cleared: boolean;
  barHit: boolean;
  margin: number;
  reason: string;
  contact: number; // + = a drawn capsule overlaps the bar (through it)
  contactKey: string;
  plane: number; // min clearance of the drawn body at the bar's plane
  floor: number;
  floorKey: string;
  mat: number;
  matKey: string;
  matAt: string;
  landX: number;
  crossedBar: boolean; // some drawn part ever crossed the plane above the bar
  crossedPelvis: boolean; // the pelvis itself crossed above the bar
  jump: number; // biggest one-frame cm.x jump (a positional teleport)
  bad: string[];
}

function attempt(plantQ: number, swingT: number, turnT: number): Run {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = plantQ;
  const dt = 1 / 240; // the game's fixed step
  let swing = false;
  let turn = false;
  const bar = { x: C.BAR_X, y: C.BAR_H };
  const run: Run = {
    plantQ, swingT, turnT, cleared: false, barHit: false, margin: 99, reason: '',
    contact: -99, contactKey: '', plane: 99, floor: 99, floorKey: '',
    mat: -99, matKey: '', matAt: '', landX: 0, crossedBar: false, crossedPelvis: false, jump: 0,
    bad: [],
  };
  let crossed = false;
  while (sim.time < 14) {
    const before = sim.frame().root.x;
    sim.step(dt);
    run.jump = Math.max(run.jump, Math.abs(sim.frame().root.x - before));
    if (sim.stage === 'pole') {
      if (!swing && sim.stageTime >= swingT) {
        swing = true;
        sim.swing();
      }
      if (!turn && sim.stageTime >= turnT) {
        turn = true;
        sim.turn();
      }
    }
    const f = sim.frame();
    const air = sim.stage === 'pole' || sim.stage === 'air';
    for (const s of drawn(f)) {
      if (air) {
        // the drawn tapered capsule vs the bar's cross-section: + = through it
        const hit = C.BAR_R - segClearance(bar, s);
        if (hit > run.contact) {
          run.contact = hit;
          run.contactKey = s.key;
        }
        const clear = barPlaneClearance(s);
        if (clear !== null) {
          // a part above the bar starts the pass and counts its clearance; a
          // part crossing the plane inside the sim's graze window once the
          // pass has begun means the body grazed under it (deeper passes are
          // plainly under the bar, not a near miss)
          if (clear > 0) {
            crossed = true;
            if (s.key === 'pelvis') run.crossedPelvis = true;
            if (clear < run.plane) run.plane = clear;
          } else if (crossed && clear > -C.BAR_GRAZE && clear < run.plane) {
            run.plane = clear;
          }
        }
      }
      if (sim.stage === 'run' || sim.stage === 'pole' || sim.stage === 'air') {
        const g = Math.min(s.a.y - s.ra, s.b.y - s.rb);
        if (g < run.floor) {
          run.floor = g;
          run.floorKey = s.key;
        }
      }
      if (sim.stage === 'land' || sim.stage === 'done') {
        // PASS W.90: the foam's top is the DRAWN one, dented where the body
        // presses (foamTopAt), not the mat's original line: with the dent the
        // body sits ~0.26 m under that line while it rests on the drawn surface.
        const mx = (s.a.x + s.b.x) / 2;
        const top = matSurfaceAt(mx) > 0 ? foamTopAt(mx, f.matDent, f.root.x) : 0;
        if (top > 0) {
          const depth = top - Math.min(s.a.y - s.ra, s.b.y - s.rb);
          if (depth > run.mat) {
            run.mat = depth;
            run.matKey = s.key;
            run.matAt = `${sim.stage} t=${sim.stageTime.toFixed(2)}`;
          }
        }
      }
    }
    if (sim.stage === 'land' || sim.stage === 'done') {
      run.landX = sim.cm.x;
      if (sim.stage === 'done') break;
    }
  }
  run.crossedBar = crossed;
  const r = sim.result;
  if (r) {
    run.cleared = r.cleared;
    run.barHit = r.barHit;
    run.margin = r.margin;
    run.reason = r.reason;
  }
  if (run.cleared && !run.crossedBar) run.bad.push('cleared but no drawn part ever crossed above the bar');
  if (run.cleared && !run.crossedPelvis) run.bad.push('cleared without the pelvis crossing above the bar');
  if (run.cleared && run.plane < -0.01) run.bad.push('cleared with the drawn body below the bar at the plane');
  // The result card's margin must be the drawn-plane number this audit just
  // measured: both now call barPlaneClearance() on the same capsules. The small
  // tolerance covers this audit's once-per-frame sampling vs the sim's checks.
  if (run.cleared && Math.abs(run.margin - run.plane) > 0.02)
    run.bad.push(`cleared with the HUD margin ${run.margin.toFixed(2)} m but the drawn plane measures ${run.plane.toFixed(2)} m`);
  if (run.barHit && run.contact < -0.01) run.bad.push('bar knocked without a drawn capsule touching it');
  if (!run.barHit && run.contact > 0.02) run.bad.push(`a drawn ${run.contactKey} goes ${run.contact.toFixed(2)} m through the standing bar`);
  // the foam is soft: the body presses the DRAWN surface down and rests in it,
  // so the depth is measured against that surface (foamTopAt). The 5 cm band
  // covers the one-step lag of the dent behind the pose; deeper is a clip.
  if (run.mat > 0.05) run.bad.push(`body ${run.mat.toFixed(2)} m through the drawn foam (${run.matKey} at ${run.matAt})`);
  if (run.floor < -0.03) run.bad.push(`part ${(-run.floor).toFixed(2)} m under the runway (${run.floorKey})`);
  if (!r) run.bad.push('the attempt never reached its done stage');
  if (run.landX < C.MAT_X - C.MAT_HALF || run.landX > C.MAT_X + C.MAT_HALF)
    run.bad.push(`landed at x=${run.landX.toFixed(2)}, outside the pit`);
  // normal travel at the game's 1/240 s step is under 0.05 m; a teleport is
  // unmistakably bigger, so a 0.12 m cap still leaves real headroom
  if (run.jump > 0.12) run.bad.push(`position jumped ${run.jump.toFixed(2)} m in one frame`);
  return run;
}

const grid: Run[] = [];
// missed inputs: the pole stalls and the athlete comes down without a turn
grid.push(attempt(1, 99, 99));
grid.push(attempt(1, 0.4, 99));
for (const plantQ of [1, 0.75, 0.45]) {
  for (const swingT of [0.2, 0.4, 0.62]) {
    for (const turnT of [0.7, 1.0, 1.25]) grid.push(attempt(plantQ, swingT, turnT));
  }
}

const f2 = (v: number) => (Math.abs(v) > 90 ? '—' : v.toFixed(2));
console.log('\n=== ATTEMPTS ===');
console.log('plant swing turn | result     margin plane contact  floor   mat   landX');
for (const r of grid) {
  const verdict = r.cleared ? 'CLEARED' : r.barHit ? 'BAR DOWN' : 'SHORT';
  const swing = r.swingT > 90 ? '—' : r.swingT.toFixed(2);
  const turn = r.turnT > 90 ? '—' : r.turnT.toFixed(2);
  console.log(
    ` ${r.plantQ.toFixed(2)} ${swing.padStart(5)} ${turn.padStart(5)} | ${verdict.padEnd(8)} ${f2(r.margin).padStart(5)} ` +
      `${f2(r.plane).padStart(5)} ${f2(r.contact).padStart(5)}  ${f2(r.floor).padStart(6)} ${f2(r.mat).padStart(5)} ${r.landX.toFixed(2).padStart(5)}`,
  );
}
const bad = grid.flatMap((r) => r.bad.map((b) => `${r.plantQ.toFixed(2)}/${r.swingT}/${r.turnT}: ${b}`));
console.log(`\n=== COLLISION PROBLEMS (${bad.length}) ===`);
for (const b of bad) console.log(b);
if (bad.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
const outcomes = new Map<string, number>();
for (const r of grid) outcomes.set(r.reason, (outcomes.get(r.reason) ?? 0) + 1);
console.log('outcomes:', [...outcomes].map(([k, v]) => `${k}=${v}`).join(' '));
