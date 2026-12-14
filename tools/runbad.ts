// W.171 ITEM 2: DIAGNOSE THE DRAWN APPROACH, WITH NUMBERS.
//
// No gate in the ten covers the run's read, so this tool measures the drawn
// approach at the renderer's 60 Hz from the first frame to the plant:
//
//   stride     count, length (same-foot strike to strike), stance and flight
//              share per stride, cadence
//   root       height over one stride (peak to peak), vertical speed at each
//              contact and each toe-off
//   leg        the swing knee's peak height and the ankle's height on that
//              frame, the front-side shin angle at contact, the heel's recovery
//              height behind the hip
//   arm        elbow angle range, the hand's height at the front and the back
//
//   npx tsx tools/runbad.ts
import { VaultSim, type Frame, type Vec } from '../src/sim';
import { buildRig, L } from '../src/rig';

const DT = 1 / 240;
const DRAW = 4;
const FPS = 1 / (DT * DRAW);

type Row = {
  frame: number;
  t: number;
  time: number;
  rootY: number;
  hipX: number;
  pN: boolean;
  pF: boolean;
  j: ReturnType<typeof buildRig>['j'];
  root: Vec;
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
const rows: Row[] = [];
let steps = 0;
let frame = 0;
while (sim.stage === 'run' && sim.time < 12) {
  sim.step(DT);
  steps++;
  if (sim.stage !== 'run') break;
  if (steps % DRAW !== 0) continue;
  const f: Frame = sim.frame();
  const rig = buildRig(f);
  const j = rig.j;
  rows.push({
    frame,
    t: f.time,
    time: f.time,
    rootY: f.root.y,
    hipX: (j.hipN.x + j.hipF.x) / 2,
    pN: !!f.footNear?.planted,
    pF: !!f.footFar?.planted,
    j,
    root: f.root,
  });
  frame++;
}

const DEG = 180 / Math.PI;
const n = rows.length;
const t0 = rows[0].t;
const t1 = rows[n - 1].t;
const dur = t1 - t0;

// ---- strides: the near foot's own contacts ---------------------------------
type Strike = { i: number; t: number; hipX: number };
const strikes: Strike[] = [];
for (let i = 1; i < n; i++) {
  if (rows[i].pN && !rows[i - 1].pN && rows[i].t - (strikes.at(-1)?.t ?? -9) > 0.3) {
    strikes.push({ i, t: rows[i].t, hipX: rows[i].hipX });
  }
}
const strides: { len: number; from: number; to: number; i0: number; i1: number }[] = [];
for (let k = 1; k < strikes.length; k++) {
  strides.push({
    len: strikes[k].hipX - strikes[k - 1].hipX,
    from: strikes[k - 1].t,
    to: strikes[k].t,
    i0: strikes[k - 1].i,
    i1: strikes[k].i,
  });
}

console.log('=== THE DRAWN APPROACH (60 Hz, first frame -> plant) ===');
console.log(`frames ${n}, ${dur.toFixed(2)} s, cadence ${(((strikes.length + 1) * 2) / dur) * 60 | 0}/min (strides ${strides.length})`);
console.log('');
console.log('stride   from-to s      length m   stance near/far s   flight s   stance share   flight share   root p2p cm   root min/max m');
for (const s of strides) {
  const span = rows.slice(s.i0, s.i1 + 1);
  const stN = span.filter((r) => r.pN).length / FPS;
  const stF = span.filter((r) => r.pF).length / FPS;
  const fl = span.filter((r) => !r.pN && !r.pF).length / FPS;
  const maxSt = Math.max(stN, stF);
  const ys = span.map((r) => r.rootY);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  console.log(
    `  ${String(strides.indexOf(s) + 1).padStart(2)}    ${s.from.toFixed(2)}-${s.to.toFixed(2)}   ${s.len.toFixed(2)}      ${stN.toFixed(2)}/${stF.toFixed(2)}        ${fl.toFixed(2)}      ${(maxSt / (s.to - s.from)).toFixed(2)}         ${(fl / (s.to - s.from)).toFixed(2)}        ${((y1 - y0) * 100).toFixed(1)}        ${y0.toFixed(3)}/${y1.toFixed(3)}`,
  );
}

// ---- vertical speed at contact and toe-off (240 Hz, from the root) ---------
{
  const sim2 = new VaultSim();
  sim2.reset();
  sim2.runQ = 1;
  sim2.plantQ = 1;
  let prevRoot: Vec | null = null;
  let prevN = true;
  let prevF = false;
  const contacts: string[] = [];
  const takeoffs: string[] = [];
  let k = 0;
  while (sim2.stage === 'run' && sim2.time < 12) {
    const f = sim2.frame();
    const vy = prevRoot ? (f.root.y - prevRoot.y) / DT : 0;
    const pN = !!f.footNear?.planted;
    const pF = !!f.footFar?.planted;
    if (k > 0) {
      if (pN && !prevN) contacts.push(`near ${f.time.toFixed(2)}s vy ${(vy * 100).toFixed(1)} cm/s`);
      if (pF && !prevF) contacts.push(`far ${f.time.toFixed(2)}s vy ${(vy * 100).toFixed(1)} cm/s`);
      if (!pN && prevN) takeoffs.push(`near ${f.time.toFixed(2)}s vy ${(vy * 100).toFixed(1)} cm/s`);
      if (!pF && prevF) takeoffs.push(`far ${f.time.toFixed(2)}s vy ${(vy * 100).toFixed(1)} cm/s`);
    }
    prevN = pN;
    prevF = pF;
    prevRoot = f.root;
    k++;
    sim2.step(DT);
  }
  console.log('');
  console.log(`root vertical speed at contact: ${contacts.slice(0, 8).join(', ')}`);
  console.log(`root vertical speed at toe-off: ${takeoffs.slice(0, 8).join(', ')}`);
  const all = [...contacts, ...takeoffs].map((s) => Number(/vy (-?\d+\.\d)/.exec(s)![1]));
  console.log(`  range ${Math.min(...all).toFixed(1)} .. ${Math.max(...all).toFixed(1)} cm/s`);
}

// ---- the legs, per stride -------------------------------------------------
console.log('');
console.log('per stride: swing knee peak, ankle on that frame, contact shin angle (front side), heel recovery behind the hip');
for (const s of strides) {
  const span = rows.slice(s.i0, s.i1 + 1);
  let best = span[0];
  let kneeMax = -9;
  for (const r of span) {
    const k = Math.max(r.j.kneeN.y, r.j.kneeF.y);
    if (k > kneeMax) { kneeMax = k; best = r; }
  }
  const swingNear = best.j.kneeN.y >= best.j.kneeF.y;
  const ank = swingNear ? best.j.ankleN : best.j.ankleF;
  const knee = swingNear ? best.j.kneeN : best.j.kneeF;
  const hip = swingNear ? best.j.hipN : best.j.hipF;
  // shin angle from vertical at the strike frame (front side = the shin's top
  // leans forward of the ankle, i.e. the ankle is ahead of the knee)
  const c = span[0];
  const shinN = Math.atan2(c.j.ankleN.x - c.j.kneeN.x, c.j.kneeN.y - c.j.ankleN.y) * DEG;
  const shinF = Math.atan2(c.j.ankleF.x - c.j.kneeF.x, c.j.kneeF.y - c.j.ankleF.y) * DEG;
  // the heel's highest point behind the hip (both legs)
  let heel = 9;
  for (const r of span) {
    for (const [a, h] of [[r.j.ankleN, r.j.hipN], [r.j.ankleF, r.j.hipF]] as const) {
      if (h.x - a.x > 0.05) heel = Math.min(heel, h.y - a.y);
    }
  }
  console.log(
    `  stride ${String(strides.indexOf(s) + 1).padStart(2)}  ${s.from.toFixed(2)}-${s.to.toFixed(2)}s  knee peak ${(kneeMax * 100).toFixed(0)} cm (${swingNear ? 'near' : 'far'} at ${best.t.toFixed(2)}s)  ` +
      `ankle ${(ank.y * 100).toFixed(0)} cm, knee ${(knee.y * 100).toFixed(0)} cm, hip ${(hip.y * 100).toFixed(0)} cm  ` +
      `contact shin ${shinN.toFixed(0)} / ${shinF.toFixed(0)} deg`,
  );
  console.log(`             heel recovery ${(heel * 100).toFixed(0)} cm below the hip at its highest (behind the hip)`);
}

// ---- the arm swing --------------------------------------------------------
console.log('');
console.log('arm swing (free arm = the one not on the pole; drawn elbow interior angle, hand height above the track):');
{
  let lo = 999;
  let hi = -9;
  let fwdLead = -9;
  let backLead = 9;
  let handFrontY = 0;
  let handBackY = 0;
  const lead = (r: Row): number => {
    const arm = r.j.handN.x > r.j.handF.x ? r.j.handN : r.j.handF;
    const sh = r.j.handN.x > r.j.handF.x ? r.j.shoulderN : r.j.shoulderF;
    return arm.x - sh.x;
  };
  for (const r of rows) {
    for (const [s, e, h] of [[r.j.shoulderN, r.j.elbowN, r.j.handN], [r.j.shoulderF, r.j.elbowF, r.j.handF]] as const) {
      const u = { x: s.x - e.x, y: s.y - e.y };
      const v = { x: h.x - e.x, y: h.y - e.y };
      const cc = Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1))));
      const d = cc * DEG;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    const ld = lead(r);
    const ph = r.j.handN.y > r.j.handF.y ? r.j.handN.y : r.j.handF.y;
    if (ld > fwdLead) { fwdLead = ld; handFrontY = ph; }
    if (ld < backLead) { backLead = ld; handBackY = ph; }
  }
  console.log(`  elbow interior angle ${lo.toFixed(0)}-${hi.toFixed(0)} deg over the whole approach`);
  console.log(`  free hand lead ${(backLead * 100).toFixed(0)} .. ${(fwdLead * 100).toFixed(0)} cm vs its shoulder; hand height ${(handBackY * 100).toFixed(0)} cm at the back, ${(handFrontY * 100).toFixed(0)} cm at the front`);
}

// ---- one stride, frame by frame ------------------------------------------
console.log('');
console.log('one stride, every drawn frame (rootY cm, knee cm, ankle cm, shin deg, foot planted):');
if (strides.length) {
  const s = strides[Math.min(1, strides.length - 1)];
  for (const r of rows.slice(s.i0, s.i1 + 1)) {
    const near = r.j.kneeN.y >= r.j.kneeF.y;
    const knee = near ? r.j.kneeN : r.j.kneeF;
    const ank = near ? r.j.ankleN : r.j.ankleF;
    const hip = near ? r.j.hipN : r.j.hipF;
    console.log(
      `  ${r.t.toFixed(2)}s root ${(r.rootY * 100).toFixed(0)}  ${near ? 'N' : 'F'} knee ${(knee.y * 100).toFixed(0)}  ankle ${(ank.y * 100).toFixed(0)}  hip ${(hip.y * 100).toFixed(0)}  ` +
        `knee-hip dx ${((knee.x - hip.x) * 100).toFixed(0)}  planted N${r.pN ? 'y' : 'n'} F${r.pF ? 'y' : 'n'}`,
    );
  }
}
void L;
