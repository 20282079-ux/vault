// PASS W.83: THE KNEES THROUGH THE AIR.
//
// The owner measured the published W.82 with the drawn rig (.probe/knees.ts):
// through the fall both legs were two straight sticks. The knee flexion held
// inside a 2 deg band for 0.479 s near (air 1.496-1.975) and 0.454 s far
// (1.500-1.954), and the air only ever bent 0-36 deg near / 4-36 far. The legs
// rode the fall as one rigid frame - the arms' mannequin tell, on the legs.
//
// W.271: this tool walks the renderer's drawn 60 Hz chain (the whole air, BOTH
// legs, the persistent elbow direction state and the seam walk) and fails on:
//   hold   a knee held inside a 2 deg band for more than 0.10 s of the fall (W.274: old 0.15 s / 11 frames -> 0.10 s / 6 frames)
//          (air 0.8 to the contact): the knees flex and extend with the turn.
//          The window starts after the bar (crossed at air ~0.63), not at 1.3:
//          W.83's own window hid a 0.379 s plateau through the first half of
//          the fall, and the owner named it. The pump now starts at 0.80;
//   step   a knee's flexion changes more than 18 deg in one drawn 60 Hz frame
//          of the air (old 4.5 deg in one 240 Hz frame -> new 18 deg in one
//          drawn 60 Hz frame: the same 1080 deg/s rate, now read on the
//          rendered frames; no teleport, no flap);
//   lead   DELETED by W.122: it read the first local minimum of the knee curve
//          after air 1.72, and the fold no longer has one there (the knees are
//          still descending into the landing's fold). It reported 0.000 on
//          every build including HEAD. What covers the pair now: the fold's
//          own depth (>= FOLD_MIN), the shins' hang and extend windows below,
//          and airfootcheck's pair separation through the whole air.
//   hang   W.271: the feet still hang below their hips until air 0.48 s (old
//          0.80 -> new 0.48). W.271 lays the body back early with the feet
//          leading above the pelvis by f400 (air 0.8125 s), so the drawn legs
//          start their lift at f380 (air 0.48); the old 0.80 deadline made the
//          new required pose impossible without a one-frame teleport;
//   lock   PASS W.99: no drawn knee is under 3 deg for more than 2 frames of
//          the WHOLE air (not just from 0.8). The W.99 audit measured the near
//          at exactly 0.00 deg at air 0.587 and under 3 deg for 20 frames: the
//          flight's knee table now keeps a 6 deg plane key, so the drawn legs
//          stay softly bent through the fall.
// W.272: the drawn f400-f452 trunk must be ONE continuous backward turn.
//   W.271 crept BACK UP from 194 deg (f380) to 204 deg (f427) - no rotation
//   for ~0.7 s on the back - then snapped 204 -> 61 deg in 11 frames (peak
//   14 deg/frame, 143 deg in 0.18 s). The new clauses, on the drawn 60 Hz
//   chain:
//   (d) reversal: a drawn trunk step above +0.5 deg/frame fails (old: no
//       clause; W.271 reverses up to +10 deg over f400-f427);
//   (e) max step: a drawn |trunk step| above 7.0 deg/frame fails (old: no
//       clause; W.271 peaks ~14 deg/frame, W.269 peaked 7.0 at f400);
//   (f) stall: a run of 4 or more consecutive drawn frames with |trunk step|
//       < 0.8 deg between f400 and f446 fails (old: no clause; W.271 holds
//       under 0.8 deg for tens of frames);
//   and VERT_RUN_MAX 5 -> 12 drawn frames inside 60..120 deg: the 5-frame
//       rule was what forced the 13 deg/frame whip (60 deg at ~6 deg/frame
//       needs ~10 frames). ANK_MARGIN 0.05 and LAID_DEG 25 are unchanged.
//   (g) arms, f400-f440 drawn: hands >= 0.30 m apart; neither elbow->hand
//       segment passes within 0.15 m of the head centre; the two hands are
//       not BOTH between the elbows above the chest (old: no clause; W.271
//       held the hands 0.11-0.17 m apart in a diamond over the face for
//       f396-f435). The 3 deg/frame upper-arm cap and the f454 seam are
//       untouched elsewhere in this tool / airarmcheck.
// W.273: clause (g) is tightened and extended, on the drawn f400-f440 arms:
//   - hand gap >= 0.30 m through f446 (old window ended f440; W.272 reads
//     0.159 m at f446, W.273 >= 0.30);
//   - EACH hand separately must stay out from between the elbows above the
//     chest (old: only BOTH hands together failed; W.272 had the far hand
//     alone there for f406-f410);
//   - each elbow interior bend >= 110 deg on f400-f440 (old: no clause;
//     W.272 folded to ~64 deg in the air).
//   Head clearance >= 0.15 m stays.
// Each fact has a mutant that goes red: a frozen knee, a knee that flaps, a
// knee that teleports, the W.99 rig defect (near knee drawn locked straight,
// re-walked through the same chain), and W.272/W.273 mutants for (d)(e)(f)
// and the arm clause (g): a reversed trunk step, a trunk whip, a stalled
// trunk, hands together, a forearm through the head, both hands between the
// elbows, the near hand alone between, the far hand alone between, and a
// folded elbow.
//
// W.274 piece 4B: the drawn air is the physical air (1.075 s, drawn rows
// f352..f415). The air's phaseTime is its pose clock (the authored seconds), so
// the time windows above are unchanged; the frame windows move to the real
// drawn rows (old f400..f452 -> f382..f414, f400..f446 -> f382..f410,
// f400..f440 -> f382..f406) and mutant rows move with them. TRUNK_STEP_MAX
// 12 -> 19 deg/frame (owner's raise, air only: the same look steps 1.6x).
//
//   npx tsx tools/airlegcheck.ts
import { VaultSim, C } from '../src/sim';
import { buildRig, setLegMutant, type LegMutant } from '../src/rig';

const DT = 1 / 240;
const AIR = 0.8;
// W.271: old 4.5 deg per 1/240 s frame -> new 18 deg per drawn 60 Hz frame.
const STEP_MAX = 18;
const BAND = 2;
const HOLD_MAX = 0.10; // W.274: old 0.15 s (9 frames) -> 0.10 s (6 frames)
const STRAIGHT = 3;
const STRAIGHT_MAX = 2;
// PASS W.270: W.122's folded late-air tuck is replaced by the approved long
// layout. The feet still hang until the break and the fold still lifts the
// foot no more than ABOVE_MAX, but the old >= FOLD_MIN folded plateau (the
// W.269 pose: knees held 60-80 deg folded through air 0.95-1.25) is gone.
// NEW RULE: by the end of the fold plateau (air 0.95-1.25) the drawn knee
// flexion must be <= FOLD_MAX = 30 deg on both legs, i.e. the legs are long
// ahead of the torso, not tucked. The old W.269 pose reads ~62+ deg there and
// fails; the W.270 pass reads ~19 deg. The other edges (hang, foot lift,
// extend, hold, step, lock) stay as they were.
// W.271: old 0.80 -> new 0.48 (the feet lead above the pelvis from f400).
const HANG_END = 0.48;
const FOLD_FROM = 0.85;
const FOLD_TO = 1.45;
// the fold's own measured plateau (the break tops out 0.95-1.30); the peak is
// read there, not across the extend ramp
const FOLD_PLATEAU = [0.95, 1.25] as const;
const HANG_BACK = 1.55;
// W.271: old 0.40 m above the hip -> new 0.70 m above the hip. The laid-back
// W.271 pose has the pelvis highest of pelvis/chest/head/ankles and the
// ankles above the pelvis (hip joints sit higher than pelvis; drawn feet read
// +0.66 m above the hip at f430), so the old 0.40 m ceiling would reject the
// required early layout.
const ABOVE_MAX = 0.70;
const FOLD_MIN = 60;
// PASS W.270: the fold plateau must now be OPEN (long legs), not folded.
// Old value required >= 60 deg folded; new rule requires <= 30 deg.
const FOLD_MAX = 30;

type V = { x: number; y: number };
type R = {
  t: number; n: number; f: number; dn: number; df: number; an: number; af: number;
  frame: number; pelvis: V; chest: V; head: V; ankN: V; ankF: V;
  shN: V; shF: V; elN: V; elF: V; haN: V; haF: V;
};

const flex = (h: V, k: V, a: V): number => {
  const u = { x: h.x - k.x, y: h.y - k.y };
  const v = { x: a.x - k.x, y: a.y - k.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};

/** One vault drawn through the renderer's own chain (render.ts drawAthlete):
 *  the previous frame's drawn joints carry into the next stage as the seam
 *  pose. `mut` is the rig's own test-only drawn defect (W.99). */
const DRAW_EVERY = 4;
const walk = (mut: LegMutant | null): R[] => {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let steps = 0;
  let prev: { n: V; f: V; dn: V; df: V } | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: V; up: V; fwd: V; curl: number } | undefined;
  let prevJoints: Record<string, V> | undefined;
  let seamRef: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number } | undefined;
  const dirOf = (a: V, b: V): V => {
    const dx = a.x - b.x, dy = a.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    return { x: dx / d, y: dy / d };
  };
  const rows: R[] = [];
  let prevN = 0;
  let prevF = 0;
  setLegMutant(mut);
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swing && sim.stageTime >= C.SWING_IDEAL) {
        swing = true;
        sim.swing();
      }
      if (!turn && sim.stageTime >= C.TURN_IDEAL) {
        turn = true;
        sim.turn();
      }
    }
    sim.step(DT);
    steps++;
    if (sim.stage === 'done') break;
    if (steps % DRAW_EVERY !== 0) continue;
    const fr = sim.frame();
    if (prevStage !== undefined && prevStage !== fr.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    const j = prev
      ? buildRig(fr, { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df, seam: seamRef }, true).j
      : seamRef
        ? buildRig(fr, { n: fr.root, f: fr.root, dn: undefined, df: undefined, seam: seamRef }, true).j
        : buildRig(fr, undefined, true).j;
    prevJoints = j as unknown as Record<string, V>;
    prevFrame = { stage: fr.stage, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl };
    prevStage = fr.stage;
    prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
    if (fr.stage !== 'air') continue;
    const n = flex(j.hipN, j.kneeN, j.ankleN);
    const f = flex(j.hipF, j.kneeF, j.ankleF);
    rows.push({
      t: fr.phaseTime,
      n,
      f,
      dn: prevN ? Math.abs(n - prevN) : 0,
      df: prevF ? Math.abs(f - prevF) : 0,
      an: j.ankleN.y - j.hipN.y,
      af: j.ankleF.y - j.hipF.y,
      // W.274 piece 4B: the REAL drawn row (wall tick). The air's phaseTime is
      // its pose clock (1.6x the wall), so its authored time windows stay valid.
      frame: Math.round(fr.time * 60) - 1,
      pelvis: { ...j.pelvis },
      chest: { ...j.chest },
      head: { ...j.head },
      ankN: { ...j.ankleN },
      ankF: { ...j.ankleF },
      shN: { ...j.shoulderN },
      shF: { ...j.shoulderF },
      elN: { ...j.elbowN },
      elF: { ...j.elbowF },
      haN: { ...j.handN },
      haF: { ...j.handF },
    });
    prevN = n;
    prevF = f;
  }
  setLegMutant(null);
  return rows;
};
const rows = walk(null);
const late = rows.filter((r) => r.t >= AIR - 1e-9);
type Rep = { hold: number; step: number; aboveEarly: number; abovePeak: number; extend: number; foldMin: number; minN: number; maxN: number; minF: number; maxF: number; lastN: number; lastF: number };
const lift = (rs: R[], lo: number, hi: number): number => Math.max(0, ...rs.filter((r) => r.t >= lo && r.t <= hi).map((r) => Math.max(r.an, r.af)));
const kneeOf = (r: R): number => Math.max(r.n, r.f);
const measure = (rs: R[]): Rep => {
  let hold = 0;
  for (const k of ['n', 'f'] as const) {
    for (let i = 0; i < rs.length; i++) {
      let lo = rs[i][k];
      let hi = lo;
      for (let q = i + 1; q < rs.length; q++) {
        lo = Math.min(lo, rs[q][k]);
        hi = Math.max(hi, rs[q][k]);
        if (hi - lo > BAND) break;
        hold = Math.max(hold, rs[q].t - rs[i].t);
      }
    }
  }
  // PASS W.122: THE LEAD FACT IS GONE (see the header and PINS.md).
  const last = rs[rs.length - 1];
  return {
    hold,
    step: Math.max(...rs.map((r) => Math.max(r.dn, r.df))),
    aboveEarly: lift(rs, 0, HANG_END),
    abovePeak: lift(rs, FOLD_FROM, FOLD_TO),
    extend: Math.max(...rs.filter((r) => r.t >= HANG_BACK && r.t <= HANG_BACK + 0.11).map(kneeOf)),
    foldMin: Math.min(...rs.filter((r) => r.t >= FOLD_PLATEAU[0] && r.t <= FOLD_PLATEAU[1]).map(kneeOf)),
    minN: Math.min(...rs.map((r) => r.n)),
    maxN: Math.max(...rs.map((r) => r.n)),
    minF: Math.min(...rs.map((r) => r.f)),
    maxF: Math.max(...rs.map((r) => r.f)),
    lastN: last.an,
    lastF: last.af,
  };
};
const faults = (r: Rep): string[] => {
  const bad: string[] = [];
  if (r.hold > HOLD_MAX + 1e-9) bad.push(`a knee is held ${r.hold.toFixed(3)} s inside a ${BAND} deg band (air, 0.8 s on; max ${HOLD_MAX} s)`);
  if (r.step > STEP_MAX + 1e-9) bad.push(`a knee steps ${r.step.toFixed(2)} deg in one frame`);
  if (r.aboveEarly > 0.02) bad.push(`a foot is ${r.aboveEarly.toFixed(2)} m above its hip before air ${HANG_END} (the feet hang until the break)`);
  if (r.abovePeak > ABOVE_MAX + 1e-9) bad.push(`the fold raises a foot ${r.abovePeak.toFixed(2)} m above its hip (want <= ${ABOVE_MAX}: a fold, not a somersault)`);
  if (r.extend > 48) bad.push(`the knee is still ${r.extend.toFixed(0)} deg at air ${HANG_BACK} (want <= 48: the legs extend again into the landing's fold)`);
  if (r.foldMin > FOLD_MAX + 1e-9) bad.push(`the knees are still folded ${r.foldMin.toFixed(0)} deg at the end of the fold window (want <= ${FOLD_MAX}: W.270 keeps the legs long ahead of the torso)`);
  return bad;
};

/** the longest run of air frames a drawn knee holds under STRAIGHT degrees */
const lock = (rs: R[]): { run: number; at: number } => {
  let run = 0;
  let at = 0;
  for (const k of ['n', 'f'] as const) {
    let q = 0;
    for (const r of rs) {
      if (r[k] < STRAIGHT) {
        q++;
        if (q > run) {
          run = q;
          at = r.t;
        }
      } else q = 0;
    }
  }
  return { run, at };
};
const lockFault = (rs: R[]): string[] => {
  const l = lock(rs);
  return l.run > STRAIGHT_MAX ? [`a knee locks under ${STRAIGHT} deg for ${l.run} frames (air ${l.at.toFixed(2)})`] : [];
};

// W.271 RENDER CLAUSES, ON THE DRAWN 60 Hz CHAIN, f400-f452:
//  (a) any run of more than 5 consecutive drawn frames whose drawn pelvis->
//      chest angle is inside 60..120 deg (near upright) fails.
//  (b) on every drawn frame inside 60..120 deg, the drawn near ankle must be
//      at or above pelvis.y - 0.05 m, else fail.
//  (c) laid back = drawn chest is on the runway side and below the pelvis
//      (chest.x < pelvis.x && chest.y < pelvis.y) and the pelvis->chest
//      direction is within 25 deg of horizontal. From the first drawn frame of the window
//      (f400) until (strictly before) the first laid-back frame, the drawn
//      pelvis must be the highest of pelvis/chest/head/both ankles. If f400 is
//      already laid back the range is empty (vacuous pass); old 08d20ae never
//      lays back in f400-f452, so it is checked on every frame and fails.
const VERT_LO = 60;
const VERT_HI = 120;
const VERT_RUN_MAX = 12; // W.272: old 5 -> new 12 drawn frames (60 deg at ~6 deg/frame)
const ANK_MARGIN = 0.05;
// W.272 trunk-turn and arm clauses (new; no old value)
const REV_MAX = 0.5; // deg/frame: a reverse step below -0.5 is a reversal
// W.274 piece 6 job 3: the old laid-back model (pelvis highest before laid
// back; trunk may rise <= +0.5 deg above its running low) is replaced by THE
// ONE-WAY DESCENT QUESTION. The drawn trunk turns one way (toward the mat) the
// whole way down, from -104.5 deg at the release to +20.5 deg at the seam:
//   W.271(c): no reverse step below -REV_MAX deg/frame, and no drop above
//             DROP_MAX deg below the running high of the turn;
//   W.272(d): no hold: every frame in f382..STALL_TO advances at least
//             PROG_MIN deg/frame (a hold also trips W.272(f) and the
//             roll-freeze mutant).
const DROP_MAX = 0.5; // deg below the running high of the turn
const PROG_MIN = 0.5; // deg/frame: least progress of the one-way turn
// W.274 piece 4B: the drawn air is the physical air (1.6x faster per frame):
// the trunk step cap scales with it, in the air's trunk-turn window only.
const TRUNK_STEP_MAX = 19.0; // deg/frame (attempt 4: owner raised 7 -> 12; piece 4B: 12 -> 19, air only)
const STALL_STEP = 0.40; // deg/frame (attempt 4: owner 0.8 -> 0.40, air only)
const STALL_RUN = 4; // consecutive drawn frames under STALL_STEP
// W.274 piece 4B frame windows: the drawn air rows are now f352..f415 (64 rows,
// 1.075 s). Every old window keeps its progress: old f400..f452 -> f382..f414,
// old f400..f446 -> f382..f410, old f400..f440 -> f382..f406.
const WIN_LO = 382; // old f400
const WIN_HI = 414; // old f452
const STALL_TO = 410; // old f446
const ARM_HI = 406; // old f440
const ARM_GAP = 0.30; // m between the drawn hands
const ARM_GAP_TO = 410; // W.273: gap must hold through old f446 (new f410)
const ARM_HEAD = 0.15; // m from either elbow->hand segment to the head centre
const ARM_BEND = 110; // W.273: minimum elbow interior bend, deg, on old f400-f440 (new f382-f406)
const distV = (a: V, b: V): number => Math.hypot(a.x - b.x, a.y - b.y);
const segDist = (p: V, a: V, b: V): number => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};
const renderFacts = (rs: R[]) => {
  const win = rs.filter((r) => r.frame >= WIN_LO && r.frame <= WIN_HI);
  const ang = (r: R): number => (Math.atan2(r.chest.y - r.pelvis.y, r.chest.x - r.pelvis.x) * 180) / Math.PI;
  const inside = (r: R): boolean => { const a = ang(r); return a >= VERT_LO && a <= VERT_HI; };
  let maxRun = 0, runAt = 0, run = 0;
  for (const r of win) {
    if (inside(r)) { run++; if (run > maxRun) { maxRun = run; runAt = r.frame; } } else run = 0;
  }
  const vert = win.filter(inside);
  const low = vert.reduce((m, r) => Math.min(m, r.ankN.y - r.pelvis.y), Infinity);
  const lowFrame = vert.find((r) => r.ankN.y - r.pelvis.y === low)?.frame ?? 0;
  // W.272(d)(e)(f): unwrapped drawn pelvis->chest angle from old f400 to f452
  // (new f382 to f414).
  const unw = new Map<number, number>();
  {
    let prev: number | undefined;
    for (const r of rs) {
      let a = ang(r);
      if (prev !== undefined) {
        while (a - prev > 180) a -= 360;
        while (a - prev < -180) a += 360;
      }
      unw.set(r.frame, a);
      prev = a;
    }
  }
  const step = new Map<number, number>();
  for (let f = WIN_LO; f <= WIN_HI; f++) {
    if (unw.has(f) && unw.has(f - 1)) step.set(f, unw.get(f)! - unw.get(f - 1)!);
  }
  let revMax = -Infinity, revFrame = 0;
  let revMin = Infinity, revMinFrame = 0;
  let stepMax = 0, stepMaxFrame = 0;
  for (const [f, d] of step) {
    if (d > revMax) { revMax = d; revFrame = f; }
    if (d < revMin) { revMin = d; revMinFrame = f; }
    if (Math.abs(d) > stepMax) { stepMax = Math.abs(d); stepMaxFrame = f; }
  }
  // W.271(c): a slow backward creep is a reversal too: drop below the running
  // high of the turn (deg, > 0 = the trunk went back toward the release).
  let dropMax = 0, dropFrame = 0;
  {
    let high = -Infinity;
    for (let f = WIN_LO; f <= WIN_HI; f++) {
      if (!unw.has(f)) continue;
      const u = unw.get(f)!;
      high = Math.max(high, u);
      const drop = high - u;
      if (drop > dropMax) { dropMax = drop; dropFrame = f; }
    }
  }
  // W.272(d): no hold: every frame advances at least PROG_MIN deg.
  let holdAt = 0, holdMin = Infinity;
  for (let f = WIN_LO; f <= STALL_TO; f++) {
    const d = step.get(f);
    if (d !== undefined && d < PROG_MIN) { if (!holdAt) holdAt = f; holdMin = Math.min(holdMin, d); }
  }
  let stallRun = 0, stallEnd = 0, stallRunAt = 0;
  {
    let q = 0;
    for (let f = WIN_LO; f <= STALL_TO; f++) {
      const d = step.get(f);
      if (d !== undefined && Math.abs(d) < STALL_STEP) {
        q++;
        if (q > stallRun) { stallRun = q; stallRunAt = f; }
      } else q = 0;
    }
    stallEnd = stallRunAt;
  }
  // W.272(g)/W.273(g): arms on old f400..f440 (new f382..f406); hand gap
  // through old f446 (new f410).
  const armWin = rs.filter((r) => r.frame >= WIN_LO && r.frame <= ARM_HI);
  const gapWin = rs.filter((r) => r.frame >= WIN_LO && r.frame <= ARM_GAP_TO);
  let gapMin = Infinity, gapFrame = 0;
  for (const r of gapWin) {
    const gap = distV(r.haN, r.haF);
    if (gap < gapMin) { gapMin = gap; gapFrame = r.frame; }
  }
  const elbowBend = (sh: V, el: V, ha: V): number => {
    const ux = sh.x - el.x, uy = sh.y - el.y;
    const vx = ha.x - el.x, vy = ha.y - el.y;
    const c = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1)));
    return (Math.acos(c) * 180) / Math.PI;
  };
  let headMin = Infinity, headFrame = 0, headSide = '';
  let bendMin = Infinity, bendFrame = 0, bendSide = '';
  let bothBetween = 0, bothBetweenAt = 0, nearBetween = 0, nearBetweenAt = 0, farBetween = 0, farBetweenAt = 0;
  for (const r of armWin) {
    const bN = elbowBend(r.shN, r.elN, r.haN);
    const bF = elbowBend(r.shF, r.elF, r.haF);
    if (bN < bendMin) { bendMin = bN; bendFrame = r.frame; bendSide = 'near'; }
    if (bF < bendMin) { bendMin = bF; bendFrame = r.frame; bendSide = 'far'; }
    const dN = segDist(r.head, r.elN, r.haN);
    const dF = segDist(r.head, r.elF, r.haF);
    if (dN < headMin) { headMin = dN; headFrame = r.frame; headSide = 'near'; }
    if (dF < headMin) { headMin = dF; headFrame = r.frame; headSide = 'far'; }
    const hx = r.head.x - r.chest.x, hy = r.head.y - r.chest.y;
    const hl = Math.hypot(hx, hy) || 1;
    const ux = hx / hl, uy = hy / hl;
    const lat = (p: V): number => (p.x - r.chest.x) * -uy + (p.y - r.chest.y) * ux;
    const up = (p: V): number => (p.x - r.chest.x) * ux + (p.y - r.chest.y) * uy;
    const lN = lat(r.elN), lF = lat(r.elF);
    const lo = Math.min(lN, lF), hi = Math.max(lN, lF);
    const betN = lat(r.haN) > lo && lat(r.haN) < hi && up(r.haN) > 0;
    const betF = lat(r.haF) > lo && lat(r.haF) < hi && up(r.haF) > 0;
    if (betN) { nearBetween++; if (!nearBetweenAt) nearBetweenAt = r.frame; }
    if (betF) { farBetween++; if (!farBetweenAt) farBetweenAt = r.frame; }
    if (betN && betF) {
      bothBetween++;
      if (!bothBetweenAt) bothBetweenAt = r.frame;
    }
  }
  return { win, vert, maxRun, runAt, low: vert.length ? low : Infinity, lowFrame,
    revMax, revFrame, revMin, revMinFrame, dropMax, dropFrame, holdAt, holdMin, stepMax, stepMaxFrame, stallRun, stallEnd, gapMin, gapFrame, headMin, headFrame, headSide, bendMin, bendFrame, bendSide, bothBetween, bothBetweenAt, nearBetween, nearBetweenAt, farBetween, farBetweenAt, armFrames: armWin.length, gapFrames: gapWin.length };
};
const clauseFaults = (rs: R[]): string[] => {
  const f = renderFacts(rs);
  const out: string[] = [];
  if (f.maxRun > VERT_RUN_MAX) out.push(`W.271(a) drawn trunk stays inside ${VERT_LO}..${VERT_HI} deg for ${f.maxRun} consecutive frames (limit ${VERT_RUN_MAX}, ends f${f.runAt})`);
  if (f.vert.length && f.low < -ANK_MARGIN - 1e-9) out.push(`W.271(b) drawn near ankle is ${(-f.low).toFixed(2)} m below the pelvis on a vertical frame (limit ${ANK_MARGIN} m below, f${f.lowFrame})`);
  if (f.revMin < -REV_MAX - 1e-9 || f.dropMax > DROP_MAX + 1e-9) out.push(`W.271(c) drawn trunk does not turn one way: step ${f.revMin.toFixed(2)} deg/frame at f${f.revMinFrame} (want >= -${REV_MAX}), drop ${f.dropMax.toFixed(2)} deg below its running high at f${f.dropFrame} (want <= ${DROP_MAX})`);
  if (f.holdAt) out.push(`W.272(d) drawn trunk holds: step ${f.holdMin.toFixed(2)} deg/frame at f${f.holdAt} (want >= +${PROG_MIN} deg/frame on every frame f${WIN_LO}-f${STALL_TO}: one-way descent, no hold)`);
  if (f.stepMax > TRUNK_STEP_MAX + 1e-9) out.push(`W.272(e) drawn trunk steps ${f.stepMax.toFixed(2)} deg/frame at f${f.stepMaxFrame} (limit ${TRUNK_STEP_MAX}: one smooth turn, no whip)`);
  if (f.stallRun >= STALL_RUN) out.push(`W.272(f) drawn trunk stalls (|step| < ${STALL_STEP} deg/frame) for ${f.stallRun} consecutive frames ending f${f.stallEnd} (limit < ${STALL_RUN} between f382 and f${STALL_TO})`);
  if (f.gapMin < ARM_GAP - 1e-9) out.push(`W.273(g) drawn hands are ${f.gapMin.toFixed(3)} m apart at f${f.gapFrame} (want >= ${ARM_GAP} m on f382-f${ARM_GAP_TO})`);
  if (f.headMin < ARM_HEAD - 1e-9) out.push(`W.273(g) drawn ${f.headSide} forearm is ${f.headMin.toFixed(3)} m from the head centre at f${f.headFrame} (want >= ${ARM_HEAD} m on f382-406)`);
  if (f.nearBetween > 0) out.push(`W.273(g) drawn near hand alone is between the elbows above the chest for ${f.nearBetween} frames from f${f.nearBetweenAt} (want neither hand alone on f382-406)`);
  if (f.farBetween > 0) out.push(`W.273(g) drawn far hand alone is between the elbows above the chest for ${f.farBetween} frames from f${f.farBetweenAt} (want neither hand alone on f382-406)`);
  if (f.bendMin < ARM_BEND - 1e-9) out.push(`W.273(g) drawn ${f.bendSide} elbow interior bend is ${f.bendMin.toFixed(1)} deg at f${f.bendFrame} (want >= ${ARM_BEND} deg on f382-406)`);
  return out;
};

const r0 = measure(late);
const lock0 = lock(rows);
const minAll = Math.min(...rows.map((r) => Math.min(r.n, r.f)));
const rf0 = renderFacts(late);
const bad = [...faults(r0), ...lockFault(rows), ...clauseFaults(late)];
console.log('W.83/W.84 the knees through the air (from the crossing):');
console.log(
  `ideal  hold ${r0.hold.toFixed(3)} s  step ${r0.step.toFixed(2)} deg  ` +
    `fold ${r0.foldMin.toFixed(0)} deg, foot +${r0.abovePeak.toFixed(2)} m, extend ${r0.extend.toFixed(0)}  near ${r0.minN.toFixed(0)}-${r0.maxN.toFixed(0)} far ${r0.minF.toFixed(0)}-${r0.maxF.toFixed(0)}  ` +
    `last ankle-hip ${r0.lastN.toFixed(2)}/${r0.lastF.toFixed(2)}`,
);
console.log(`lock ${lock0.run} frame(s) under ${STRAIGHT} deg${lock0.run ? ` at air ${lock0.at.toFixed(2)}` : ''} (whole air, min ${minAll.toFixed(1)} deg)`);
console.log(`W.271 drawn f382-414 (old f400-452): longest trunk ${VERT_LO}..${VERT_HI} run ${rf0.maxRun} drawn frames (limit ${VERT_RUN_MAX}, ends f${rf0.runAt}); vertical frames ${rf0.vert.length}; lowest near ankle on them ${rf0.vert.length ? (rf0.low >= 0 ? '+' : '') + rf0.low.toFixed(2) + ' m vs pelvis' : 'n/a'} (limit >= -${ANK_MARGIN} m); the old laid-back question is replaced by the one-way descent (W.271(c))`);
console.log(`W.272 drawn turn f382-414 (old f400-452): one-way descent: least step ${rf0.revMin >= 0 ? '+' : ''}${rf0.revMin.toFixed(2)} deg/frame at f${rf0.revMinFrame} (reverse limit -${REV_MAX}), drop ${rf0.dropMax.toFixed(2)} deg below the running high at f${rf0.dropFrame} (limit ${DROP_MAX}), hold ${rf0.holdAt ? 'YES at f' + rf0.holdAt + ' (' + rf0.holdMin.toFixed(2) + ')' : 'no'} (want >= +${PROG_MIN} deg/frame f382-f${STALL_TO}); peak |step| ${rf0.stepMax.toFixed(2)} deg/frame at f${rf0.stepMaxFrame} (limit ${TRUNK_STEP_MAX}); longest stall |step| < ${STALL_STEP} for ${rf0.stallRun} frame(s) (limit ${STALL_RUN - 1}, f382-f${STALL_TO})`);
console.log(`W.272/W.273 drawn arms f382-406 (old f400-440) (${rf0.armFrames} frames), hand gap f382-f${ARM_GAP_TO} (old f400-f446) (${rf0.gapFrames} frames): hands min ${rf0.gapMin.toFixed(3)} m apart at f${rf0.gapFrame} (min ${ARM_GAP}); forearm-head min ${rf0.headMin.toFixed(3)} m (${rf0.headSide}) at f${rf0.headFrame} (min ${ARM_HEAD}); elbow interior bend min ${rf0.bendMin.toFixed(1)} deg (${rf0.bendSide}) at f${rf0.bendFrame} (min ${ARM_BEND}); near hand alone between elbows above chest ${rf0.nearBetween} frame(s) from f${rf0.nearBetweenAt}, far hand alone ${rf0.farBetween} frame(s) from f${rf0.farBetweenAt} (want 0 each; both ${rf0.bothBetween} from f${rf0.bothBetweenAt})`);
for (const s of bad) console.log(`FAIL ${s}`);

const mutants: [string, string, (rs: R[]) => void][] = [
  [
    'a frozen knee through the fall',
    'held',
    (rs) => {
      const first = rs.find((r) => r.t >= AIR);
      if (first) rs.forEach((r) => r.t >= AIR && ((r.n = first.n), (r.f = first.f), (r.dn = 0), (r.df = 0)));
    },
  ],
  ['a knee that flaps', 'steps', (rs) => rs.forEach((r, i) => ((r.dn = i % 2 ? 22 : 1), (r.df = i % 2 ? 22 : 1)))],
  ['a knee that teleports', 'steps', (rs) => rs.forEach((r, i) => i === Math.floor(rs.length / 2) && (r.dn = 40))],
  ['the old W.269 tuck through the late fall', 'folded', (rs) => rs.forEach((r) => r.t >= FOLD_PLATEAU[0] && r.t <= FOLD_PLATEAU[1] && ((r.n = 70), (r.f = 70)))],
  ['W.271(a) a long standing trunk run', 'W.271(a)', (rs) => rs.forEach((r) => r.frame >= 384 && r.frame <= 400 && (r.chest = { x: r.pelvis.x, y: r.pelvis.y + 0.5 }))],
  // W.274 piece 5: replaces the old W.271(b) mutant (its near-ankle rows sat
  // on laid-back frames, so it could never fire: the W.271(b) fact needs a
  // vertical frame, and the drawn flight has none in the window). The new
  // mutant is the glitch the roll guard exists for: the drawn air roll pose
  // held still for 0.15 s in the middle of the roll (drawn rows f393..f402,
  // 9 intervals at 60 Hz = 0.15 s). It turns the knee-hold gate red (a knee
  // is held inside a 2 deg band for 0.15 s, max 0.10 s) and the W.272(f)
  // trunk-stall gate red; the live build keeps both green.
  ['a roll pose frozen for 0.15 s (the W.271 roll-freeze glitch)', 'is held', (rs) => {
    const f0 = rs.find((r) => r.frame === 393);
    if (!f0) return;
    for (const r of rs) {
      if (r.frame > 393 && r.frame <= 402) {
        r.n = f0.n; r.f = f0.f; r.dn = 0; r.df = 0;
        r.pelvis = { ...f0.pelvis }; r.chest = { ...f0.chest }; r.head = { ...f0.head };
        r.ankN = { ...f0.ankN }; r.ankF = { ...f0.ankF };
        r.shN = { ...f0.shN }; r.shF = { ...f0.shF }; r.elN = { ...f0.elN }; r.elF = { ...f0.elF };
        r.haN = { ...f0.haN }; r.haF = { ...f0.haF };
      }
    }
  }],
  ['W.271(c) a reversed trunk step (the chest turns back)', 'W.271(c)', (rs) => rs.forEach((r) => { if (r.frame === 396) { const dx = r.chest.x - r.pelvis.x, dy = r.chest.y - r.pelvis.y; const a = (-5 * Math.PI) / 180; r.chest = { x: r.pelvis.x + dx * Math.cos(a) - dy * Math.sin(a), y: r.pelvis.y + dx * Math.sin(a) + dy * Math.cos(a) }; } })],
  ['W.271(c) a trunk drop below its running high', 'W.271(c)', (rs) => { const f0 = rs.find((r) => r.frame === 402); if (f0) rs.forEach((r) => { if (r.frame >= 403 && r.frame <= 405) r.chest = { x: f0.pelvis.x + (f0.chest.x - f0.pelvis.x), y: f0.pelvis.y + (f0.chest.y - f0.pelvis.y) }; }); }],
  ['W.272(d) a held trunk (no progress)', 'W.272(d)', (rs) => { const f0 = rs.find((r) => r.frame === 388); if (f0) rs.forEach((r) => { if (r.frame >= 389 && r.frame <= 390) { const dx = f0.chest.x - f0.pelvis.x, dy = f0.chest.y - f0.pelvis.y; r.chest = { x: r.pelvis.x + dx, y: r.pelvis.y + dy }; } }); }],
  ['W.272(e) a trunk whip', 'W.272(e)', (rs) => rs.forEach((r) => { if (r.frame === 403) { const dx = r.chest.x - r.pelvis.x, dy = r.chest.y - r.pelvis.y; const a = (-22 * Math.PI) / 180; r.chest = { x: r.pelvis.x + dx * Math.cos(a) - dy * Math.sin(a), y: r.pelvis.y + dx * Math.sin(a) + dy * Math.cos(a) }; } })],
  ['W.272(f) a stalled trunk', 'W.272(f)', (rs) => { const first = rs.find((r) => r.frame === 383); if (first) rs.forEach((r) => { if (r.frame >= 383 && r.frame <= 388) { const dx = first.chest.x - first.pelvis.x, dy = first.chest.y - first.pelvis.y; r.chest = { x: r.pelvis.x + dx, y: r.pelvis.y + dy }; } }); }],
  ['W.272(g) hands together', 'W.273(g) drawn hands', (rs) => rs.forEach((r) => { if (r.frame === 394) r.haN = { x: r.haF.x + 0.05, y: r.haF.y }; })],
  ['W.272(g) a forearm through the head', 'W.273(g) drawn near forearm', (rs) => rs.forEach((r) => { if (r.frame === 394) { r.elN = { x: r.head.x - 0.1, y: r.head.y }; r.haN = { x: r.head.x + 0.2, y: r.head.y }; } })],
  ['W.272(g) both hands between the elbows', 'W.273(g) drawn near hand alone', (rs) => rs.forEach((r) => { if (r.frame === 394) { const hx = r.head.x - r.chest.x, hy = r.head.y - r.chest.y; const hl = Math.hypot(hx, hy) || 1; const ux = hx / hl, uy = hy / hl; const lx = -uy, ly = ux; const P = (u: number, l: number): V => ({ x: r.chest.x + ux * u + lx * l, y: r.chest.y + uy * u + ly * l }); r.elN = P(0.25, 0.35); r.elF = P(0.25, -0.35); r.haN = P(0.45, 0.05); r.haF = P(0.45, -0.05); } })],
  ['W.273(g) near hand alone between the elbows', 'W.273(g) drawn near hand alone', (rs) => rs.forEach((r) => { if (r.frame === 394) { const hx = r.head.x - r.chest.x, hy = r.head.y - r.chest.y; const hl = Math.hypot(hx, hy) || 1; const ux = hx / hl, uy = hy / hl; const lx = -uy, ly = ux; const P = (u: number, l: number): V => ({ x: r.chest.x + ux * u + lx * l, y: r.chest.y + uy * u + ly * l }); r.elN = P(0.25, 0.35); r.elF = P(0.25, -0.35); r.haN = P(0.45, 0.05); r.haF = P(0.45, -0.55); } })],
  ['W.273(g) far hand alone between the elbows', 'W.273(g) drawn far hand alone', (rs) => rs.forEach((r) => { if (r.frame === 394) { const hx = r.head.x - r.chest.x, hy = r.head.y - r.chest.y; const hl = Math.hypot(hx, hy) || 1; const ux = hx / hl, uy = hy / hl; const lx = -uy, ly = ux; const P = (u: number, l: number): V => ({ x: r.chest.x + ux * u + lx * l, y: r.chest.y + uy * u + ly * l }); r.elN = P(0.25, 0.35); r.elF = P(0.25, -0.35); r.haN = P(0.45, 0.55); r.haF = P(0.45, -0.05); } })],
  ['W.273(g) a folded elbow', 'W.273(g) drawn near elbow', (rs) => rs.forEach((r) => { if (r.frame === 394) { const dx = r.shN.x - r.elN.x, dy = r.shN.y - r.elN.y; const l = Math.hypot(dx, dy) || 1; r.haN = { x: r.elN.x + (0.30 * dx) / l, y: r.elN.y + (0.30 * dy) / l }; } })],
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const [name, want, mutate] of mutants) {
  const rs = rows.map((r) => ({ ...r }));
  mutate(rs);
  const red = [...faults(measure(rs.filter((r) => r.t >= AIR - 1e-9))), ...lockFault(rs), ...clauseFaults(rs)].some((s) => s.includes(want));
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} ${name}`);
}
// W.99: the RIG's own drawn defect, re-walked through the same chain.
const locked = walk('lock');
{
  const want = 'locks under 3 deg';
  const red = [...faults(measure(locked.filter((r) => r.t >= AIR - 1e-9))), ...lockFault(locked), ...clauseFaults(locked)].some((s) => s.includes(want));
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} a knee that locks straight`);
}
if (bad.length || failed) {
  console.log();
  console.log(`=== AIRLEGCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  process.exitCode = 1;
} else {
  console.log();
  console.log(
    `=== AIRLEGCHECK PASS: BOTH legs: the knees flex and extend through the fall, no knee held inside ${BAND} deg for ${HOLD_MAX} s, no knee step above ${STEP_MAX} deg a frame, the feet hang until the break, the knees stay long (<= ${FOLD_MAX} deg flexed by the end of the fold window, old W.269 pose >= ${FOLD_MIN} fails) with the foot no more than ${ABOVE_MAX} m above the hip and the knee back under 48 deg by ${HANG_BACK}, no knee under ${STRAIGHT} deg for more than ${STRAIGHT_MAX} frames; W.271/W.272 drawn f382-414 (old f400-452) clauses: trunk in 60..120 deg <= ${VERT_RUN_MAX} consecutive frames (old 5 -> new 12), near ankle >= pelvis-${ANK_MARGIN} m upright, one-way descent toward the mat (W.271(c): no reverse step below -${REV_MAX} deg/frame, no drop above ${DROP_MAX} deg from the running high; W.272(d): no hold, >= +${PROG_MIN} deg/frame on f382-f${STALL_TO}), peak |step| <= ${TRUNK_STEP_MAX} deg, no stall under ${STALL_STEP} deg for ${STALL_RUN}+ frames f382-f${STALL_TO}); W.272/W.273 drawn arms: hands >= ${ARM_GAP} m apart through f${ARM_GAP_TO}, forearms >= ${ARM_HEAD} m from head centre, neither hand alone between the elbows above the chest, each elbow interior bend >= ${ARM_BEND} deg on f382-f${ARM_HI} ===`,
  );
}
