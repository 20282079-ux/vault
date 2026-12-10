// PASS W.83: THE KNEES THROUGH THE AIR.
//
// The owner measured the published W.82 with the drawn rig (.probe/knees.ts):
// through the fall both legs were two straight sticks. The knee flexion held
// inside a 2 deg band for 0.479 s near (air 1.496-1.975) and 0.454 s far
// (1.500-1.954), and the air only ever bent 0-36 deg near / 4-36 far. The legs
// rode the fall as one rigid frame - the arms' mannequin tell, on the legs.
//
// This tool draws the vault like the renderer (the whole air, BOTH legs, the
// drawn rig) and fails on:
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
// Each fact has a mutant that goes red: a frozen knee, a knee that flaps, the
// near leg leading, and a knee that teleports.
//
//   npx tsx tools/airlegcheck.ts
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
const AIR = 0.8;
const LEAD_FROM = 1.72;
const BELOW_END = 2.0;
const STEP_MAX = 4.5;
const BAND = 2;
const HOLD_MAX = 0.15;
const LEAD_MIN = 0.03;
const LEAD_MAX = 0.3;

type V = { x: number; y: number };
type R = { t: number; n: number; f: number; dn: number; df: number; an: number; af: number };

const flex = (h: V, k: V, a: V): number => {
  const u = { x: h.x - k.x, y: h.y - k.y };
  const v = { x: a.x - k.x, y: a.y - k.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swing = false;
let turn = false;
const rows: R[] = [];
let prevN = 0;
let prevF = 0;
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
  if (sim.stage !== 'air') continue;
  const j = buildRig(sim.frame()).j;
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

const late = rows.filter((r) => r.t >= AIR - 1e-9);
type Rep = { hold: number; step: number; lead: number; above: number; minN: number; maxN: number; minF: number; maxF: number; lastN: number; lastF: number };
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
    above: Math.max(0, ...rs.filter((r) => r.t <= BELOW_END).map((r) => Math.max(r.an, r.af))),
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
  if (r.above > 0.02) bad.push(`a foot is ${r.above.toFixed(2)} m above its hip at air <= ${BELOW_END} (the feet hang until the landing's fold)`);
  return bad;
};

const r0 = measure(late);
const bad = faults(r0);
console.log('W.83/W.84 the knees through the air (from the crossing):');
console.log(
  `ideal  hold ${r0.hold.toFixed(3)} s  step ${r0.step.toFixed(2)} deg  lead ${r0.lead.toFixed(3)} s  ` +
    `above ${r0.above.toFixed(2)} m  near ${r0.minN.toFixed(0)}-${r0.maxN.toFixed(0)} far ${r0.minF.toFixed(0)}-${r0.maxF.toFixed(0)}  ` +
    `last ankle-hip ${r0.lastN.toFixed(2)}/${r0.lastF.toFixed(2)}`,
);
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
  const rs = late.map((r) => ({ ...r }));
  mutate(rs);
  const red = faults(measure(rs)).some((s) => s.includes(want));
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} ${name}`);
}
if (bad.length || failed) {
  console.log();
  console.log(`=== AIRLEGCHECK FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  process.exitCode = 1;
} else {
  console.log();
  console.log(
    `=== AIRLEGCHECK PASS: BOTH legs: the knees flex and extend through the fall, no knee held inside ${BAND} deg for ${HOLD_MAX} s, no knee step above ${STEP_MAX} deg a frame, the far knee leads the near by ${LEAD_MIN}-${LEAD_MAX} s, the feet hang below the hips until the landing's fold ===`,
  );
}
