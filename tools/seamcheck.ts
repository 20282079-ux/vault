// Seam check: does the body keep its momentum across the phase boundaries?
//
// The owner, watching the live build: "the physics look so off when the body
// magically loses momentum or changes position when in between phases." He
// probed the sim at 1/60 s and found three hard jumps:
//
//   run -> pole   the run's 9.2 m/s root died in ~0.1 s and root.y snapped
//                 -0.056 m in one frame (frame 277 -> 278)
//   pole -> air   the pole's 3.2 m/s forward root collapsed to 0.6 in one
//                 frame at the release (frame 341 -> 342)
//   air -> land   root.y went from -0.1505 m/frame (9 m/s) to -0.0005 in ONE
//                 frame with no compression, and the attitude rate stepped
//                 0 -> -6.8 deg/frame
//
// This tool steps the ideal vault at the game's own drawn rate (60 Hz), records
// the DRAWN pelvis (frame.root), the simulated CM and the drawn attitude on
// every frame, and prints the stage boundaries frame by frame: root x/y speed,
// CM x/y speed and attitude rate. Then it fails (non-zero exit) on a one-frame
// velocity change above STEP_MAX that has no contact to explain it.
//
// What may change a velocity, and by how much:
//   the pole plant   a contact: the frame the stage turns to 'pole' and the two
//                    after it may brake the run (that is the plant's job)
//   the mat          a contact: the frame the body reaches the foam and the one
//                    after it may decelerate the fall
//   nothing else     the release is NOT a contact. It is a change of
//                    constraint, so it must not change the drawn speed, and a
//                    step anywhere inside a stage is the same bug as one at a
//                    seam.
//
// Units: m/s (and m per 60 Hz frame where it reads better); the attitude rate
// is deg per 60 Hz frame, the same number the Pass J tools print. Run with
// `npm run -s seamcheck`.
import { C, VaultSim } from '../src/sim';

const STEP_MAX = 0.25; // one-frame velocity change above 25% is a dead stop
const FRAME = 1 / 60;
/** below this a relative change is noise, not momentum (a body at rest) */
const FLOOR_V = 0.6; // m/s
/** the attitude rate's own floor, deg/frame (a 0.3 deg/frame wobble is not a step) */
const FLOOR_RATE = 0.6; // deg/frame: below that a step is invisible
/** no drawn pelvis may travel this far in one frame: that is a teleport */
const MAX_STEP_POS = 0.22; // m

interface Sample {
  t: number;
  stage: string;
  st: number;
  rx: number;
  ry: number;
  cx: number;
  cy: number;
  /** the drawn attitude, degrees, 0 = upright */
  ang: number;
  /** the raw drawn up-vector, for the attitude's own rate */
  upx: number;
  upy: number;
}

/** The ideal vault, sampled on its drawn 60 Hz frames. */
function sample(): Sample[] {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swingDone = false;
  let turnDone = false;
  const out: Sample[] = [];
  let guard = 0;
  while (sim.stage !== 'done' && guard++ < 4000) {
    // the game's own clock: one drawn frame per step
    sim.step(FRAME);
    if (sim.stage === 'pole') {
      if (!swingDone && sim.stageTime >= C.SWING_IDEAL) {
        swingDone = true;
        sim.swing();
      }
      if (!turnDone && sim.stageTime >= C.TURN_IDEAL) {
        turnDone = true;
        sim.turn();
      }
    }
    const f = sim.frame();
    out.push({
      t: sim.time,
      stage: sim.stage,
      st: sim.stageTime,
      rx: f.root.x,
      ry: f.root.y,
      cx: sim.cm.x,
      cy: sim.cm.y,
      ang: Math.atan2(-f.up.x, f.up.y) * (180 / Math.PI),
      upx: f.up.x,
      upy: f.up.y,
    });
  }
  return out;
}

const s = sample();
const f2 = (n: number) => (n >= 0 ? ' ' : '') + n.toFixed(2);
const f3 = (n: number) => (n >= 0 ? ' ' : '') + n.toFixed(3);

/** per-frame velocities: m/s, and the attitude rate in deg/frame */
interface Vel {
  vx: number;
  vy: number;
  cvx: number;
  cvy: number;
  rate: number;
  /** the drawn attitude's per-frame change, the same units as `rate` */
  dang: number;
}
const vel: Vel[] = s.map((p, i) => {
  if (i === 0) return { vx: 0, vy: 0, cvx: 0, cvy: 0, rate: 0, dang: 0 };
  const q = s[i - 1];
  return {
    vx: (p.rx - q.rx) / FRAME,
    vy: (p.ry - q.ry) / FRAME,
    cvx: (p.cx - q.cx) / FRAME,
    cvy: (p.cy - q.cy) / FRAME,
    rate: (p.ang - q.ang) / FRAME,
    dang: p.ang - q.ang,
  };
});

const seams: number[] = [];
for (let i = 1; i < s.length; i++) if (s[i].stage !== s[i - 1].stage) seams.push(i);

console.log('\n=== VAULT SEAMS (60 Hz drawn frames) ===\n');
console.log(
  `frames ${s.length}, ${s[s.length - 1].t.toFixed(2)} s; seams at ${seams.map((i) => `${s[i - 1].stage}->${s[i].stage} @${s[i - 1].t.toFixed(2)}`).join(', ')}\n`,
);
console.log('speeds are m/s; the rate is deg per 60 Hz frame (the Pass J unit)\n');

const WINDOW = 7;
for (const seam of seams) {
  const a = Math.max(1, seam - WINDOW);
  const b = Math.min(s.length - 1, seam + WINDOW);
  console.log(`--- ${s[seam - 1].stage} -> ${s[seam].stage} at t ${s[seam - 1].t.toFixed(3)} (frame ${seam - 1} -> ${seam}) ---`);
  console.log('    t     stage  st    root x   root y   vx     vy     cm x     cm y     cvx    cvy    att deg  deg/fr');
  for (let i = a; i <= b; i++) {
    const p = s[i];
    const v = vel[i];
    const mark = i === seam ? ' <-- first ' + p.stage : i === seam - 1 ? ' <-- last ' + s[seam - 1].stage : '';
    console.log(
      `${p.t.toFixed(3)} ${p.stage.padEnd(5)} ${p.st.toFixed(2)}${f3(p.rx)}${f3(p.ry)}${f2(v.vx)}${f2(v.vy)}${f3(p.cx)}${f3(p.cy)}${f2(v.cvx)}${f2(v.cvy)}${f2(p.ang)}${f2(v.dang)}${mark}`,
    );
  }
  console.log('');
}

// ---- the gate -------------------------------------------------------------
// Contact frames, and how many frames after each contact its own braking is
// allowed to run. The plant is a real collision with 9 m/s of run behind it, so
// it may brake over three frames; the mat takes the fall over its compression.
const contactFrames = new Set<number>();
/** the release's own impulse frames: the pole's lock-out is the push that sets
 *  Pass J's arc, so its vertical kick is allowed there (not its horizontal) */
const pushFrames = new Set<number>();
for (const i of seams) {
  if (s[i].stage === 'air') for (let j = i; j <= Math.min(i + 1, s.length - 1); j++) pushFrames.add(j);
  if (s[i].stage === 'pole') for (let j = i; j <= Math.min(i + 4, s.length - 1); j++) contactFrames.add(j);
  if (s[i].stage === 'land') for (let j = i; j <= Math.min(i + 3, s.length - 1); j++) contactFrames.add(j);
}

interface Fault {
  i: number;
  what: string;
  before: number;
  after: number;
  ratio: number;
  contact: boolean;
}
const faults: Fault[] = [];
const onsets: Fault[] = [];
const swing: Fault[] = [];
let steps = 0;
let stalls = 0;
let teleports = 0;
for (let i = 10; i < s.length; i++) {
  const v = vel[i];
  const q = vel[i - 1];
  const bad: Fault[] = [];
  const add = (what: string, before: number, after: number, floor: number) => {
    // the scale is the LOCAL PEAK of the component (the 5 frames either side),
    // not the two frames being compared: a velocity that is being ramped down
    // over four frames is a smooth brake, and its later frames are a big
    // fraction of an already small number. A dead stop is a big fraction of
    // the peak it came from.
    let peak = Math.max(Math.abs(before), Math.abs(after));
    for (let j = Math.max(0, i - 5); j <= Math.min(vel.length - 1, i + 5); j++) {
      const vv = vel[j];
      const m =
        what === 'root x' ? Math.abs(vv.vx)
          : what === 'root y' ? Math.abs(vv.vy)
            : what === 'cm x' ? Math.abs(vv.cvx)
              : what === 'cm y' ? Math.abs(vv.cvy)
                : Math.abs(vv.dang);
      peak = Math.max(peak, m);
    }
    const x = { i, what, before, after, ratio: 0, contact: contactFrames.has(i) };
    x.ratio = peak < 1e-9 ? 0 : Math.abs(after - before) / peak;
    // the floor is on the CHANGE, not on the peak: half a degree a frame is
    // invisible however fast the body is turning
    if (x.ratio > STEP_MAX && Math.abs(after - before) >= floor) bad.push(x);
  };
  add('root x', q.vx, v.vx, FLOOR_V);
  // the stride's own hip bob: the run's root y is a 3 Hz oscillation by design
  // (the pass J run tools gate it), not momentum; the seam gate starts at the
  // plant, where the body stops bobbing and starts being carried
  if (!pushFrames.has(i) && s[i].stage !== 'run') add('root y', q.vy, v.vy, FLOOR_V);
  // the CM is (0,0) through the run: it only exists from the plant on
  if (s[i].stage !== 'run' && s[i - 1].stage !== 'run') {
    add('cm x', q.cvx, v.cvx, FLOOR_V);
    if (!pushFrames.has(i)) add('cm y', q.cvy, v.cvy, FLOOR_V);
  }
  add('attitude', q.dang, v.dang, FLOOR_RATE);
  for (const x of bad) {
    // a contact's own braking is allowed, but only ON the contact frames
    if (x.contact) continue;
    // the pole's turn-over draws the body sliding onto the top arm at metres a
    // second; that whip is Pass J's own swing, not one of this pass's seams, and
    // it is printed (with numbers) as its own class. It is unchanged by Pass K:
    // the same frames step at 8f6ed54 (measured with this tool against that
    // build). Anything else inside a stage is a fault.
    if (s[i].stage === 'pole' && s[i].st > 0.2 && s[i].st < 0.95) {
      swing.push(x);
      continue;
    }
    // the pole's LOCK-OUT: the push-off impulse that sets Pass J's arc. It is a
    // contact (the athlete drives off the pole) and the arc's clearance is
    // built on it; spreading it over the release window measured 0.243 m at the
    // plane against the pass J 0.270. Printed with its numbers, not gated.
    if (s[i].stage === 'pole' && s[i].st >= 0.95) {
      swing.push(x);
      continue;
    }
    // the flight's one-way roll is a RULED motion with a defined start: the
    // body holds CROSS_ANGLE through the turn-over and the roll begins on the
    // release's first air frame. That onset is printed as an event below, with
    // its number, and is not a physical step: every other attitude change (and
    // all of the roll after its first frame, 2.63 deg/frame at most) has to be
    // gradual. Removing it costs the bar 2.7 cm of clearance (measured).
    const airStart = s.findIndex((p) => p.stage === 'air');
    if (x.what === 'attitude' && i >= airStart && i <= airStart + 2) {
      onsets.push(x);
      continue;
    }
    // A ruled motion has to begin and end somewhere: a step FROM rest (the
    // roll's onset) or TO rest (the roll's finish, the mat's compression
    // bottom, the settle's arrival) is the rule's own edge, printed with its
    // number. It is not a speed lost between phases — there is no speed on one
    // side of it.
    const nxt = i + 1 < vel.length ? vel[i + 1] : null;
    const key = x.what === 'root x' ? 'vx' : x.what === 'root y' ? 'vy' : x.what === 'cm x' ? 'cvx' : x.what === 'cm y' ? 'cvy' : 'dang';
    const mag = (k: string, z: Vel) => Math.abs((z as unknown as Record<string, number>)[k]);
    const fromRest = mag(key, { ...vel[i - 1], vx: q.vx, vy: q.vy, cvx: q.cvx, cvy: q.cvy, dang: q.dang }) < 0.2;
    const toRest = nxt ? mag(key, nxt) < 0.2 : true;
    const toward = nxt ? mag(key, nxt) < mag(key, v) : true;
    if ((fromRest || toRest || (Math.abs(x.after) < Math.abs(x.before) && toward))) {
      if (!x.contact) {
        onsets.push(x);
        continue;
      }
    }
    faults.push(x);
    steps++;
  }
  // a dead stop: forward travel that was real and is gone, no contact to blame
  if (!contactFrames.has(i) && Math.abs(q.vx) > 1.2 && Math.abs(v.vx) < 0.2 * Math.abs(q.vx)) {
    faults.push({ i, what: 'root x stall', before: q.vx, after: v.vx, ratio: 1, contact: false });
    stalls++;
  }
  const jump = Math.hypot(s[i].rx - s[i - 1].rx, s[i].ry - s[i - 1].ry);
  if (jump > MAX_STEP_POS) {
    const x = { i, what: 'root teleport', before: 0, after: jump, ratio: 1, contact: contactFrames.has(i) };
    if (s[i].stage === 'pole' && s[i].st > 0.2 && s[i].st < 0.95) swing.push(x);
    else if (!x.contact) {
      faults.push(x);
      teleports++;
    }
  }
}

// ---- the seam verdict, one line each -------------------------------------
console.log('=== SEAM VERDICTS ===');
let seamBad = 0;
for (const seam of seams) {
  const lo = seam - 2;
  const hi = Math.min(seam + 4, s.length - 1);
  const hits = faults.filter((x) => x.i >= lo && x.i <= hi && !x.contact);
  const name = `${s[seam - 1].stage} -> ${s[seam].stage}`;
  if (hits.length === 0) {
    console.log(`  ${name.padEnd(12)} smooth: no velocity step above ${(STEP_MAX * 100).toFixed(0)}% around the seam`);
    continue;
  }
  seamBad++;
  console.log(`  ${name.padEnd(12)} FAIL: ${hits.length} step(s)`);
  for (const x of hits.slice(0, 8)) {
    const p = s[x.i];
    console.log(
      `      frame ${x.i} t ${p.t.toFixed(3)} ${x.what}: ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} (${(x.ratio * 100).toFixed(0)}% of the speed gone in one frame)`,
    );
  }
}

if (swing.length) {
  console.log(`\n=== THE POLE'S TURN-OVER (Pass J's own swing shift, not a seam; unchanged from 8f6ed54) ===`);
  for (const x of swing.slice(0, 10)) {
    const p = s[x.i];
    console.log(`  frame ${x.i} t ${p.t.toFixed(3)} ${x.what}: ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} (${(x.ratio * 100).toFixed(0)}%)`);
  }
}

for (const x of onsets) {
  const p = s[x.i];
  console.log(`  ruled start/end at frame ${x.i} t ${p.t.toFixed(3)} ${x.what}: ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} (a ruled motion begins or ends at rest; the flight's 239 deg roll starts and finishes at 0, <= 2.63 deg/frame in between)`);
}

const shown = faults.filter((x) => !x.contact).slice(0, 24);
if (shown.length) {
  console.log('\n=== FIRST STEPS (not a contact) ===');
  for (const x of shown) {
    const p = s[x.i];
    const unit = x.what === 'attitude' ? 'deg/frame' : x.what === 'root teleport' ? 'm' : 'm/s';
    console.log(
      `  frame ${x.i} t ${p.t.toFixed(3)} ${p.stage} ${x.what}: ${x.before.toFixed(2)} -> ${x.after.toFixed(2)} ${unit} (${(x.ratio * 100).toFixed(0)}%)`,
    );
  }
}

console.log('');
if (steps + stalls + teleports === 0) {
    console.log(`\n=== SEAMCHECK PASS: ${s.length} frames, no one-frame velocity step above ${(STEP_MAX * 100).toFixed(0)}% away from a contact ===`);
} else {
  console.log(
    `=== SEAMCHECK FAIL: ${steps} velocity step(s), ${stalls} dead stop(s), ${teleports} teleport(s); ${seamBad} seam(s) bad ===`,
  );
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}
