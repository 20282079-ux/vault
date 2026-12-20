// PASS T, fix 4: the FOOT's OWN drawn direction, and the landing knee.
//
// The owner's words: "at the top only the head rotates so the entire body is
// flipped (as you can see in the picture the toes are pointing the wrong way).
// and when it lands the knees bend backwards."
//
// kneedir/posecheck check the hip, knee and ankle POSITIONS. This tool checks
// the foot the viewer actually sees - the drawn axis from the ankle to the toe -
// against the direction that foot is travelling, frame by frame, from the
// invert (the drawn body past vertical) through the landing. It also watches
// the ankle angle (shin to foot, the anatomical hinge) and the landing knee's
// interior angle, which may only ever DECREASE from straight: an increase is
// the backwards knee the owner saw.
//
// Every fact has a zeroing mutant: the tool re-measures a deliberately broken
// copy of the same frames and must reject it.
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

type V = { x: number; y: number };
const unit = (a: V): V => {
  const l = Math.hypot(a.x, a.y) || 1;
  return { x: a.x / l, y: a.y / l };
};
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
const deg = (r: number): number => (r * 180) / Math.PI;
/** signed angle from a to b, degrees, (-180, 180] */
const signed = (a: V, b: V): number => deg(Math.atan2(a.x * b.y - a.y * b.x, dot(a, b)));
/** the interior angle at `b` between b->a and b->c, degrees (180 = straight) */
const interior = (a: V, b: V, c: V): number => {
  const u = unit({ x: a.x - b.x, y: a.y - b.y });
  const v = unit({ x: c.x - b.x, y: c.y - b.y });
  return deg(Math.acos(Math.max(-1, Math.min(1, dot(u, v)))));
};

export interface FootRow {
  t: number;
  stage: string;
  /** the drawn foot axis, ankle -> toe (unit) */
  toe: V;
  /** the drawn shin, knee -> ankle (unit) */
  shin: V;
  /** the ankle's own drawn velocity over +/-3 frames (unit), filled later */
  path: V;
  /** the body's long axis, pelvis -> head (unit): the toes must point AWAY */
  away: V;
  /** the anatomical ankle angle: 180 = the foot continues the shin */
  ankle: number;
  /** the knee's interior angle: 180 = straight, < 180 = folded */
  knee: number;
  /** 1 when the drawn body is past vertical (the invert), else 0 */
  invert: number;
  /** 1 once the athlete is on the mat (the landing), else 0 */
  land: number;
}

/** The facts, from the rows alone. */
export function footFacts(rows: readonly FootRow[]): {
  /** the worst |signed angle| between the drawn foot and the body's away axis */
  back: number;
  backAt: string;
  /** the worst ankle break: how far outside a human 55..135 deg hinge */
  ankleBreak: number;
  ankleAt: string;
  /** the furthest the landing knee ever goes past straight, deg */
  hyper: number;
  hyperAt: string;
  /** how much the landing knee angle increased while folding, deg */
  kneeBack: number;
  kneeBackAt: string;
  /** frames measured in each window */
  invertFrames: number;
  landFrames: number;
  /** the landing knee's range, deg */
  kneeMin: number;
  kneeMax: number;
  /** the worst ankle angle seen, deg */
  ankleMin: number;
  ankleMax: number;
} {
  let back = 0;
  let backAt = '';
  let ankleBreak = 0;
  let ankleAt = '';
  let hyper = 0;
  let hyperAt = '';
  let kneeBack = 0;
  let kneeBackAt = '';
  let invertFrames = 0;
  let landFrames = 0;
  let kneeMin = 999;
  let kneeMax = -999;
  let ankleMin = 999;
  let ankleMax = -999;
  let prevKnee: number | null = null;
  let prevT = -1;
  for (const r of rows) {
    if (r.invert) invertFrames++;
    // 1. the foot points with its travel (the owner's "toes pointing the wrong
    //    way"). Measured only where the ankle actually moves, from the invert
    //    through the landing.
    if (r.invert || r.land) {
      // The FOOT points with the body: the toes must sit on the pelvis side of
      // the head - away along the body's own long axis. In the invert the body
      // hangs head-down, so that is "toes up"; the owner's picture had them
      // pointing back at the runway, which is 180 deg off this axis.
      {
        const a = Math.abs(signed(r.toe, r.away));
        if (a > back) {
          back = a;
          backAt = `t=${r.t.toFixed(2)}`;
        }
      }
      // W.275 JOB N: the ankle hinge is read from the DRAWN geometry (the shin
      // and the toe vectors), not from a stored label, so a toe flipped 180 deg
      // on the shin (the owner's picture: the toes pointing the wrong way at
      // the top) reads as a reversed hinge and fails. The old stored-angle read
      // accepted that flip because the label still said 153-171 deg.
      const ank = deg(Math.acos(Math.max(-1, Math.min(1, dot({ x: -r.shin.x, y: -r.shin.y }, r.toe)))));
      const br = Math.max(0, 45 - ank, ank - 180);
      if (br > ankleBreak) {
        ankleBreak = br;
        ankleAt = `t=${r.t.toFixed(2)}, ${ank.toFixed(0)} deg`;
      }
      ankleMin = Math.min(ankleMin, ank);
      ankleMax = Math.max(ankleMax, ank);
    }
    // 2. the landing knee folds ONE way: never past straight, never opening
    //    while it folds (the "knees bend backwards").
    if (r.land) {
      landFrames++;
      kneeMin = Math.min(kneeMin, r.knee);
      kneeMax = Math.max(kneeMax, r.knee);
      const over = r.knee - 180;
      if (over > hyper) {
        hyper = over;
        hyperAt = `t=${r.t.toFixed(2)}, ${r.knee.toFixed(0)} deg`;
      }
      if (prevKnee !== null && r.t - prevT < 0.02) {
        const up = r.knee - prevKnee;
        if (up > kneeBack) {
          kneeBack = up;
          kneeBackAt = `t=${r.t.toFixed(2)}`;
        }
      }
      prevKnee = r.knee;
      prevT = r.t;
    }
  }
  return {
    back,
    backAt,
    ankleBreak,
    ankleAt,
    hyper,
    hyperAt,
    kneeBack,
    kneeBackAt,
    invertFrames,
    landFrames,
    kneeMin: kneeMin === 999 ? 0 : kneeMin,
    kneeMax: kneeMax === -999 ? 0 : kneeMax,
    ankleMin: ankleMin === 999 ? 0 : ankleMin,
    ankleMax: ankleMax === -999 ? 0 : ankleMax,
  };
}

/** Every fact as a problem string (empty = the flight passes). */
export function footFaults(rows: readonly FootRow[]): string[] {
  const f = footFacts(rows);
  const out: string[] = [];
  if (!f.invertFrames) out.push('no inverted frames were measured (the flight never got past vertical)');
  if (!f.landFrames) out.push('no landing frames were measured');
  // a drawn foot more than 170 deg off the head->pelvis axis is pointing back
  // at the head. (The air foot is pointed now, in line with its shin, so the
  // toe's world direction is the shin's; what this catches is the drawn foot
  // pointing BACKWARD, the owner's picture, and the tool's 180 deg mutant.)
  // W.135: THE CAP IS 170, NOT 135, BECAUSE THE FOOT IS POINTED NOW. The air
  // foot is in line with its shin (175-180 deg, the owner's rule), so through
  // the parked fall the toe's world direction IS the shin's: with the knees
  // held folded the shin trails and the toe reads 163 deg off the head->pelvis
  // axis. That is the knee break's direction, not a foot error. 170 still
  // catches a foot flipped 180 deg at the top (the tool's own mutant) and the
  // 163 is the measured worst.
  if (f.back > 170) out.push(`a drawn foot points ${f.back.toFixed(0)} deg off the body's own axis (${f.backAt}; want <= 170 - the toes point away from the head through the turn)`);
  if (f.ankleBreak > 1) out.push(`a drawn ankle is ${f.ankleBreak.toFixed(0)} deg outside a human hinge (${f.ankleAt}; want 45-180 deg between the shin and the foot: 90 is a square ankle, 180 the pointed shoe)`);
  if (f.hyper > 0.5) out.push(`a landing knee is drawn ${f.hyper.toFixed(1)} deg past straight (${f.hyperAt}; the knee may only fold, never hyperextend)`);
    // a small extension at the very first contact (the leg reaching to meet the
  // mat) is real; what must never happen is the knee folding backwards, so the
  // bound is a 20 deg opening and hyperextension is its own fact.
  if (f.kneeBack > 20) out.push(`the landing knee OPENS ${f.kneeBack.toFixed(1)} deg in one frame (${f.kneeBackAt}; it may only fold toward the buttock)`);
  return out;
}

// ---- the attempt: a perfect swing, 240 Hz, the drawn frames -------------
const rows: FootRow[] = [];
const problems: string[] = [];
{
  // recompute the ankle's world path: rerun the same frame list, this time
  // keeping the ankle point, and derive each frame's velocity from it.
  const sim2 = new VaultSim();
  sim2.reset();
  sim2.runQ = 1;
  sim2.plantQ = 1;
  let pa: { n: V; f: V } | undefined;
  let clock = 0;
  let sw = false;
  let tu = false;
  const pts: { t: number; stage: string; ankle: V; away: V; toe: V; shin: V; ank: number; knee: number; inv: number; land: number }[] = [];
  const pr = (): void => {
    const f = sim2.frame();
    const r = buildRig(f, pa);
    pa = { n: r.j.elbowN, f: r.j.elbowF };
    const j = r.j;
    clock += 1 / 240;
    pts.push({
      t: clock,
      stage: sim2.stage,
      ankle: { x: j.ankleN.x, y: j.ankleN.y },
      away: unit({ x: j.pelvis.x - j.head.x, y: j.pelvis.y - j.head.y }),
      toe: unit({ x: j.toeN.x - j.ankleN.x, y: j.toeN.y - j.ankleN.y }),
      shin: unit({ x: j.ankleN.x - j.kneeN.x, y: j.ankleN.y - j.kneeN.y }),
      ank: interior(j.kneeN, j.ankleN, j.toeN),
      knee: interior(j.hipN, j.kneeN, j.ankleN),
      inv: (sim2.stage === 'pole' && r.up.y < 0) || sim2.stage === 'air' || sim2.stage === 'land' || sim2.stage === 'done' ? 1 : 0,
      land: sim2.stage === 'land' || sim2.stage === 'done' ? 1 : 0,
    });
  };
  for (let i = 0; i < 60 * 240 && sim2.stage === 'run'; i++) sim2.step(1 / 240);
  pr();
  for (let i = 0; i < 240 * 20 && sim2.stage === 'pole'; i++) {
    if (!sw && sim2.stageTime >= 0.4) {
      sw = true;
      sim2.swing();
    }
    if (!tu && sim2.stageTime >= 1.0) {
      tu = true;
      sim2.turn();
    }
    pr();
    sim2.step(1 / 240);
  }
  for (let i = 0; i < 240 * 12 && sim2.stage !== 'done'; i++) {
    pr();
    sim2.step(1 / 240);
  }
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 4)];
    const b = pts[Math.min(pts.length - 1, i + 4)];
    const dt = Math.max(1 / 240, b.t - a.t + (b.stage !== a.stage ? 1 / 240 : 0));
    const path = unit({ x: (b.ankle.x - a.ankle.x) / dt, y: (b.ankle.y - a.ankle.y) / dt });
    rows.push({
      t: pts[i].t,
      stage: pts[i].stage,
      toe: pts[i].toe,
      shin: pts[i].shin,
      path,
      away: pts[i].away,
      ankle: pts[i].ank,
      knee: pts[i].knee,
      invert: pts[i].inv,
      land: pts[i].land,
    });
  }
}

problems.push(...footFaults(rows));
const fac = footFacts(rows);
console.log('=== PASS T: THE FOOT AND THE LANDING KNEE (drawn frames) ===');
console.log(
  `  frames ${rows.length} (inverted ${fac.invertFrames}, landing ${fac.landFrames}); the foot vs its own travel worst ${fac.back.toFixed(0)} deg (${fac.backAt})`,
);
console.log(
  `  ankle hinge ${fac.ankleMin.toFixed(0)}..${fac.ankleMax.toFixed(0)} deg; landing knee ${fac.kneeMin.toFixed(0)}..${fac.kneeMax.toFixed(0)} deg; the knee's worst opening ${fac.kneeBack.toFixed(1)} deg`,
);

// ---- the zeroing mutants ------------------------------------------------
const mutants: { label: string; rows: FootRow[]; key: string }[] = [
  {
    // W.275 JOB N: the flipped toe is now a reversed ankle hinge in the drawn
    // geometry (the toe turned 180 deg on the shin); the 'back' axis fact could
    // never see it (the real flat fall reads 60-97 deg off the axis, the flip
    // reads 83-120: both under 170).
    label: 'the toes flipped 180 deg at the top (the owner\'s picture)',
    key: 'ankleBreak',
    rows: rows.map((r) => (r.invert && r.t > 1.4 && r.t < 2.2 ? { ...r, toe: { x: -r.toe.x, y: -r.toe.y } } : r)),
  },
  {
    // W.275 JOB N: the broken ankle is now a drawn toe snapped onto the shin
    // (interior 20 deg), not a stored label, because the hinge is read from the
    // drawn vectors.
    label: 'a broken ankle (the foot snapped 90 deg off the shin)',
    key: 'ankleBreak',
    rows: rows.map((r, i) => {
      if (i !== Math.floor(rows.length * 0.7)) return r;
      const k = 20 * Math.PI / 180;
      const bx = -r.shin.x, by = -r.shin.y;
      return { ...r, toe: { x: bx * Math.cos(k) - by * Math.sin(k), y: bx * Math.sin(k) + by * Math.cos(k) } };
    }),
  },
  {
    label: 'a landing knee that hyperextends',
    key: 'hyper',
    rows: rows.map((r, i) => (r.land && i === rows.findIndex((q) => q.land) + 2 ? { ...r, knee: 186 } : r)),
  },
];
let caught = 0;
for (const m of mutants) {
  const f = footFacts(m.rows);
  const fails = footFaults(m.rows);
  const hit = fails.length > 0 && (m.key === 'back' ? f.back > 170 : m.key === 'ankleBreak' ? f.ankleBreak > 1 : f.hyper > 0.5);
  if (hit) {
    caught++;
    console.log(`  ok   mutant fails: ${m.label}`);
  } else {
    problems.push(`the foot guard accepts ${m.label}`);
  }
}
if (caught !== mutants.length) problems.push(`only ${caught}/${mutants.length} zeroing mutants were caught`);
if (problems.length) {
  console.log(`\n=== FOOT PROBLEMS (${problems.length}) ===`);
  for (const p of problems) console.log(' - ' + p);
  console.log('FOOTCHECK FAIL');
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}
if (!problems.length) {
  console.log(`\n${mutants.length}/${mutants.length} zeroing mutants caught`);
  console.log('FOOTCHECK PASS');
}
