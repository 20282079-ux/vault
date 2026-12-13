// PASS W.83: THE KNEES THROUGH THE AIR.
//
// The owner measured the published W.82 with the drawn rig (.probe/knees.ts):
// through the fall both legs were two straight sticks. The knee flexion held
// inside a 2 deg band for 0.479 s near (air 1.496-1.975) and 0.454 s far
// (1.500-1.954), and the air only ever bent 0-36 deg near / 4-36 far. The legs
// rode the fall as one rigid frame - the arms' mannequin tell, on the legs.
//
// This tool draws the vault like the renderer (the whole air, BOTH legs, the
// drawn rig, the seam walk) and fails on:
//   hold   a knee held inside a 2 deg band for more than 0.15 s of the fall
//          (air 0.8 to the contact): the knees flex and extend with the turn.
//          The window starts after the bar (crossed at air ~0.63), not at 1.3:
//          W.83's own window hid a 0.379 s plateau through the first half of
//          the fall, and the owner named it. The pump now starts at 0.80;
//   step   a knee's flexion changes more than 4.5 deg in one 240 Hz frame of
//          the air (no teleport, no flap). The first land frame is the
//          landing's own foot-IK transient (8.6 deg, 8.3 on the base) and is
//          not this pass's to change;
//   lead   the far (trail) knee leads the near one by 0.03-0.30 s (the first
//          local minimum after air 1.72; a mirror pair leads by 0.000 s);
//   below  each drawn ankle is at or below its hip from air 0.8 to air 2.0.
//          The last 0.2 s raise the feet for the landing's own fold (the W.73
//          hand-over), so the fact stops there.
//   lock   PASS W.99: no drawn knee is under 3 deg for more than 2 frames of
//          the WHOLE air (not just from 0.8). The W.99 audit measured the near
//          at exactly 0.00 deg at air 0.587 and under 3 deg for 20 frames: the
//          flight's knee table now keeps a 6 deg plane key, so the drawn legs
//          stay softly bent through the fall.
// Each fact has a mutant that goes red: a frozen knee, a knee that flaps, the
// near leg leading, a knee that teleports, and the W.99 rig defect - the near
// knee drawn locked straight, re-walked through the same chain.
//
//   npx tsx tools/airlegcheck.ts
import { VaultSim, C } from '../src/sim';
import { buildRig, setLegMutant, type LegMutant } from '../src/rig';

const DT = 1 / 240;
const AIR = 0.8;
const LEAD_FROM = 1.72;
const STEP_MAX = 4.5;
const BAND = 2;
const HOLD_MAX = 0.15;
const LEAD_MIN = 0.03;
const LEAD_MAX = 0.3;
const STRAIGHT = 3;
const STRAIGHT_MAX = 2;
// PASS W.122: THE FEET HANG BECOMES THE FOLD. The owner authorized the knees
// to break 60-90 deg after the plane, so "each ankle at or below its hip" can
// no longer hold through the fall: a broken knee raises the foot. The fact is
// re-derived from the shape the owner asked for - the feet hang until the
// break, the fold raises them by no more than ABOVE_MAX, the knee really does
// break (>= FOLD_MIN), and the shin comes back under the hip for the landing's
// own fold. Same gate, four measured edges instead of one flat one.
const HANG_END = 0.80;
const FOLD_FROM = 0.85;
const FOLD_TO = 1.45;
// the fold's own measured plateau (the break tops out 0.95-1.30); the peak is
// read there, not across the extend ramp
const FOLD_PLATEAU = [0.95, 1.25] as const;
const HANG_BACK = 1.55;
const ABOVE_MAX = 0.40;
const FOLD_MIN = 60;

type V = { x: number; y: number };
type R = { t: number; n: number; f: number; dn: number; df: number; an: number; af: number };

const flex = (h: V, k: V, a: V): number => {
  const u = { x: h.x - k.x, y: h.y - k.y };
  const v = { x: a.x - k.x, y: a.y - k.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};

/** One vault drawn through the renderer's own chain (render.ts drawAthlete):
 *  the previous frame's drawn joints carry into the next stage as the seam
 *  pose. `mut` is the rig's own test-only drawn defect (W.99). */
const walk = (mut: LegMutant | null): R[] => {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let prev: { n: V; f: V; seam?: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number } } | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: V; up: V; fwd: V; curl: number } | undefined;
  let prevJoints: Record<string, V> | undefined;
  let seamRef: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number } | undefined;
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
    if (sim.stage === 'done') break;
    const fr = sim.frame();
    if (prevStage !== undefined && prevStage !== fr.stage && prevJoints && prevFrame) {
      seamRef = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
    }
    const j = prev
      ? buildRig(fr, { ...prev, seam: seamRef }).j
      : seamRef
        ? buildRig(fr, { n: fr.root, f: fr.root, seam: seamRef }).j
        : buildRig(fr).j;
    prevJoints = j as unknown as Record<string, V>;
    prevFrame = { stage: fr.stage, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl };
    prevStage = fr.stage;
    prev = { n: j.elbowN, f: j.elbowF };
    if (sim.stage !== 'air') continue;
    const n = flex(j.hipN, j.kneeN, j.ankleN);
    const f = flex(j.hipF, j.kneeF, j.ankleF);
    rows.push({
      t: sim.stageTime,
      n,
      f,
      dn: prevN ? Math.abs(n - prevN) : 0,
      df: prevF ? Math.abs(f - prevF) : 0,
      an: j.ankleN.y - j.hipN.y,
      af: j.ankleF.y - j.hipF.y,
    });
    prevN = n;
    prevF = f;
  }
  setLegMutant(null);
  return rows;
};

const rows = walk(null);
const late = rows.filter((r) => r.t >= AIR - 1e-9);
type Rep = { hold: number; step: number; lead: number; aboveEarly: number; abovePeak: number; extend: number; foldMin: number; minN: number; maxN: number; minF: number; maxF: number; lastN: number; lastF: number };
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
  const mins = (k: 'n' | 'f'): number[] => {
    const out: number[] = [];
    for (let i = 1; i < rs.length - 1; i++) {
      if (rs[i].t < LEAD_FROM) continue;
      if (rs[i][k] <= rs[i - 1][k] && rs[i][k] < rs[i + 1][k]) out.push(rs[i].t);
    }
    return out;
  };
  const mn = mins('n');
  const mf = mins('f');
  const last = rs[rs.length - 1];
  return {
    hold,
    step: Math.max(...rs.map((r) => Math.max(r.dn, r.df))),
    lead: mn.length && mf.length ? mn[0] - mf[0] : 0,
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
  if (r.hold > HOLD_MAX + 1e-9) bad.push(`a knee is held ${r.hold.toFixed(3)} s inside a ${BAND} deg band (air, 0.8 s on)`);
  if (r.step > STEP_MAX + 1e-9) bad.push(`a knee steps ${r.step.toFixed(2)} deg in one frame`);
  if (r.lead < LEAD_MIN - 1e-9) bad.push(`the near leg leads the far by ${(-r.lead).toFixed(3)} s (want the far to lead by ${LEAD_MIN}-${LEAD_MAX} s)`);
  if (r.lead > LEAD_MAX + 1e-9) bad.push(`the far leg leads by ${r.lead.toFixed(3)} s (want <= ${LEAD_MAX} s)`);
  if (r.aboveEarly > 0.02) bad.push(`a foot is ${r.aboveEarly.toFixed(2)} m above its hip before air ${HANG_END} (the feet hang until the break)`);
  if (r.abovePeak > ABOVE_MAX + 1e-9) bad.push(`the fold raises a foot ${r.abovePeak.toFixed(2)} m above its hip (want <= ${ABOVE_MAX}: a fold, not a somersault)`);
  if (r.extend > 48) bad.push(`the knee is still ${r.extend.toFixed(0)} deg at air ${HANG_BACK} (want <= 48: the legs extend again into the landing's fold)`);
  if (r.foldMin < FOLD_MIN - 1e-9) bad.push(`the knee only reaches ${r.foldMin.toFixed(0)} deg in the fold window (want >= ${FOLD_MIN}: the knees break after the plane)`);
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

const r0 = measure(late);
const lock0 = lock(rows);
const minAll = Math.min(...rows.map((r) => Math.min(r.n, r.f)));
const bad = [...faults(r0), ...lockFault(rows)];
console.log('W.83/W.84 the knees through the air (from the crossing):');
console.log(
  `ideal  hold ${r0.hold.toFixed(3)} s  step ${r0.step.toFixed(2)} deg  lead ${r0.lead.toFixed(3)} s  ` +
    `fold ${r0.foldMin.toFixed(0)} deg, foot +${r0.abovePeak.toFixed(2)} m, extend ${r0.extend.toFixed(0)}  near ${r0.minN.toFixed(0)}-${r0.maxN.toFixed(0)} far ${r0.minF.toFixed(0)}-${r0.maxF.toFixed(0)}  ` +
    `last ankle-hip ${r0.lastN.toFixed(2)}/${r0.lastF.toFixed(2)}`,
);
console.log(`lock ${lock0.run} frame(s) under ${STRAIGHT} deg${lock0.run ? ` at air ${lock0.at.toFixed(2)}` : ''} (whole air, min ${minAll.toFixed(1)} deg)`);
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
  ['a knee that flaps', 'steps', (rs) => rs.forEach((r, i) => ((r.dn = i % 2 ? 6 : 1), (r.df = i % 2 ? 6 : 1)))],
  [
    'the near leg leading',
    'near leg leads',
    (rs) =>
      rs.forEach((r) => {
        const t = r.n;
        r.n = r.f;
        r.f = t;
      }),
  ],
  ['a knee that teleports', 'steps', (rs) => rs.forEach((r, i) => i === Math.floor(rs.length / 2) && (r.dn = 40))],
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const [name, want, mutate] of mutants) {
  const rs = rows.map((r) => ({ ...r }));
  mutate(rs);
  const red = [...faults(measure(rs.filter((r) => r.t >= AIR - 1e-9))), ...lockFault(rs)].some((s) => s.includes(want));
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} ${name}`);
}
// W.99: the RIG's own drawn defect, re-walked through the same chain.
const locked = walk('lock');
{
  const want = 'locks under 3 deg';
  const red = [...faults(measure(locked.filter((r) => r.t >= AIR - 1e-9))), ...lockFault(locked)].some((s) => s.includes(want));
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
    `=== AIRLEGCHECK PASS: BOTH legs: the knees flex and extend through the fall, no knee held inside ${BAND} deg for ${HOLD_MAX} s, no knee step above ${STEP_MAX} deg a frame, the far knee leads the near by ${LEAD_MIN}-${LEAD_MAX} s, the feet hang until the break and the knees then fold to ${FOLD_MIN}+ deg with the foot no more than ${ABOVE_MAX} m above the hip and the knee back under 48 deg by ${HANG_BACK}, no knee under ${STRAIGHT} deg for more than ${STRAIGHT_MAX} frames ===`,
  );
}
