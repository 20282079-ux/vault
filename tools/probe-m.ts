// Pass M probe: the drawn flight's posture, frame by frame.
// Reports the shape the owner judges (tuck vs long), the bar-plane clearance,
// and the one-frame movement of every drawn joint so a pose retarget can be
// checked against the 0.25 m step gate.
import { C, VaultSim, bodySegments, barPlaneClearance, CROSS_ANGLE } from '../src/sim';
import { buildRig } from '../src/rig';

const D = Math.PI / 180;
const AIR_TURN_SPAN = CROSS_ANGLE + 112 * D;
const dt = 1 / 240;
const wrap = (a: number): number => {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x < -Math.PI) x += 2 * Math.PI;
  return x;
};

interface Row {
  t: number;
  time: number;
  p: number;
  a: number;
  up: { x: number; y: number };
  root: { x: number; y: number };
  hipFlexN: number;
  hipFlexF: number;
  kneeN: number;
  kneeF: number;
  ankleN: { x: number; y: number };
  ankleF: { x: number; y: number };
  trailing: number;
  headTrail: number;
  headDown: number;
  armAngN: number;
  armAngF: number;
  spanN: number;
  spanF: number;
  handHead: number;
  handHi: number;
  bar: number;
  barKey: string;
  plane: number;
  planeKey: string;
  low: number;
  hipsX: number;
  chestX: number;
  footX: number;
  handX: number;
  j: ReturnType<typeof buildRig>['j'];
}

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
let swung = false;
let turned = false;
let prevA: number | null = null;
let unwrapped = 0;
const rows: Row[] = [];
let frameNo = 0;

while (sim.stage !== 'done' && frameNo < 6000) {
  sim.step(dt);
  if (sim.stage === 'pole') {
    if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
    if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
  }
  frameNo++;
  if (frameNo % 4 !== 0) continue;
  if (sim.stage !== 'air') continue;
  const f = sim.frame();
  const j = buildRig(f).j;
  const rawA = Math.atan2(f.up.x, f.up.y);
  if (prevA === null) unwrapped = rawA;
  else unwrapped += Math.atan2(Math.sin(rawA - prevA), Math.cos(rawA - prevA));
  prevA = rawA;
  const a = unwrapped;
  const up = f.up;
  const fwd = f.fwd;
  const storedA = Math.atan2(-f.up.x, f.up.y);
  const hipFlex = (th: number): number => wrap(th - storedA) / D;
  const hipMid = { x: (j.hipN.x + j.hipF.x) / 2, y: (j.hipN.y + j.hipF.y) / 2 };
  const chestOff = { x: j.chest.x - f.root.x, y: j.chest.y - f.root.y };
  const headOff = { x: j.head.x - f.root.x, y: j.head.y - f.root.y };
  const trailing = -(chestOff.x * fwd.x + chestOff.y * fwd.y);
  const headTrail = -(headOff.x * fwd.x + headOff.y * fwd.y);
  const headDown = Math.atan2(j.head.x - j.neck.x, j.head.y - j.neck.y) / D + a / D; // 0 = along the trunk
  const shoulder = { x: f.root.x + up.x * 0.5, y: f.root.y + up.y * 0.5 };
  const armAng = (h: { x: number; y: number }): number => {
    const dx = h.x - shoulder.x;
    const dy = h.y - shoulder.y;
    return Math.atan2(dx * fwd.x + dy * fwd.y, dx * up.x + dy * up.y);
  };
  let bar = Infinity;
  let barKey = '';
  for (const s of bodySegments(f)) {
    const c = barPlaneClearance(s);
    if (c !== null && c < bar) { bar = c; barKey = s.key; }
  }
  let plane = Infinity;
  let planeKey = '';
  if (Math.abs(sim.cm.x - C.BAR_X) <= 1.2) {
    for (const s of bodySegments(f)) {
      const c = barPlaneClearance(s);
      if (c !== null && c < plane) { plane = c; planeKey = s.key; }
    }
  }
  let low = Infinity;
  for (const sg of bodySegments(f)) low = Math.min(low, sg.a.y - sg.ra, sg.b.y - sg.rb);
  rows.push({
    t: sim.airTime,
    time: sim.time,
    p: (CROSS_ANGLE - storedA) / AIR_TURN_SPAN,
    a: a / D,
    up: { ...up },
    root: { ...f.root },
    hipFlexN: hipFlex(f.thighNear),
    hipFlexF: hipFlex(f.thighFar),
    kneeN: f.kneeNear / D,
    kneeF: f.kneeFar / D,
    ankleN: { ...j.ankleN },
    ankleF: { ...j.ankleF },
    trailing,
    headTrail,
    headDown,
    armAngN: armAng(j.handN),
    armAngF: armAng(j.handF),
    spanN: Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y),
    spanF: Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y),
    handHead: Math.min(j.handN.y, j.handF.y) - j.head.y,
    handHi: Math.max(j.handN.y, j.handF.y) - j.head.y,
    bar,
    barKey,
    plane,
    planeKey,
    low,
    hipsX: hipMid.x,
    chestX: j.chest.x,
    footX: Math.max(j.ankleN.x, j.ankleF.x),
    handX: Math.max(j.handN.x, j.handF.x),
    j,
  });
}

const y = (n: number, d = 2) => n.toFixed(d).padStart(7);
console.log('air s    t     p    up.y  hipN hipF kneeN kneeF  ank-hip  ank-pit  trail headT  headD  armN  armF spanN spanF handHead handHi   bar    plane  low   hipsX');
for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  if (i % 3 !== 0 && i < rows.length - 14) continue;
  const hipY = r.root.y - r.up.y * 0.02;
  const ankHip = Math.max(r.ankleN.y - hipY, r.ankleF.y - hipY);
  const ankPit = Math.min(r.ankleN.x, r.ankleF.x) - r.hipsX;
  console.log(
    `${r.t.toFixed(2)} ${r.time.toFixed(3)} ${r.p.toFixed(2)} ${y(r.up.y)} ${r.hipFlexN.toFixed(0).padStart(5)}${r.hipFlexF.toFixed(0).padStart(5)}${r.kneeN.toFixed(0).padStart(6)}${r.kneeF.toFixed(0).padStart(6)} ${y(ankHip)} ${y(ankPit)} ${y(r.trailing)} ${y(r.headTrail)} ${y(r.headDown, 1)} ${y(r.armAngN)} ${y(r.armAngF)} ${y(r.spanN)} ${y(r.spanF)} ${y(r.handHead)} ${y(r.handHi)} ${r.bar < 90 ? y(r.bar) : '   —  '} ${r.plane < 90 ? y(r.plane) : '   —  '} ${y(r.low)} ${y(r.hipsX)}`,
  );
}
const first = rows[0];
const last = rows[rows.length - 1];
const cross = (key: 'hipsX' | 'chestX' | 'footX' | 'handX') => {
  const r = rows.reduce((b, r) => (Math.abs(r[key] - C.BAR_X) < Math.abs(b[key] - C.BAR_X) ? r : b), first);
  return `${r.t.toFixed(2)}s (${r[key].toFixed(2)} m)`;
};
console.log(`\nframes ${rows.length}; drawn flight ${first.t.toFixed(2)} -> ${last.t.toFixed(2)} s`);
console.log(`crossings of x=${C.BAR_X}: hips ${cross('hipsX')}, chest ${cross('chestX')}, lead foot ${cross('footX')}, lead hand ${cross('handX')}`);
const bmin = rows.reduce((b, r) => (r.bar < b.bar ? r : b), rows[0]);
const pmin = rows.reduce((b, r) => (r.plane < b.plane ? r : b), rows[0]);
console.log(`bar crossing min ${bmin.bar.toFixed(3)} m (${bmin.barKey}) at air ${bmin.t.toFixed(2)} / t ${bmin.time.toFixed(3)}; hips x ${bmin.hipsX.toFixed(2)}`);
console.log(`plane window min ${pmin.plane.toFixed(3)} m (${pmin.planeKey}) at air ${pmin.t.toFixed(2)}; hips x ${pmin.hipsX.toFixed(2)}`);
const hipCrossIdx = rows.findIndex((r, i) => i > 0 && rows[i - 1].hipsX < C.BAR_X && r.hipsX >= C.BAR_X);
const hc = rows[hipCrossIdx];
console.log(`the drawn hips cross x=${C.BAR_X} at air ${hc?.t.toFixed(3)} s (p ${hc?.p.toFixed(3)}, hips x ${hc?.hipsX.toFixed(3)})`);

const after = rows.filter((r) => r.hipsX > C.BAR_X + 0.25);
const kneeMax = Math.max(...after.map((r) => Math.max(r.kneeN, r.kneeF)));
const hipMax = Math.max(...after.map((r) => Math.max(r.hipFlexN, r.hipFlexF)));
const hipMin = Math.min(...after.map((r) => Math.min(r.hipFlexN, r.hipFlexF)));
const kneeMin = Math.min(...after.map((r) => Math.min(r.kneeN, r.kneeF)));
const trailMax = Math.max(...after.map((r) => r.headTrail));
console.log(`after the bar (hips x > ${(C.BAR_X + 0.25).toFixed(2)}): knees ${kneeMin.toFixed(0)}..${kneeMax.toFixed(0)} deg, hip flexion ${hipMin.toFixed(0)}..${hipMax.toFixed(0)} deg, head trail max ${trailMax.toFixed(3)} m`);

// one-frame movement of every drawn joint, 60 Hz
const keys = ['pelvis', 'chest', 'head', 'handN', 'handF', 'ankleN', 'ankleF', 'toeN', 'toeF', 'kneeN', 'kneeF'] as const;
let worst = { key: '', d: 0, t: 0, prev: 0, next: 0 };
for (let i = 1; i < rows.length; i++) {
  const a0 = rows[i - 1].j;
  const a1 = rows[i].j;
  for (const k of keys) {
    const d = Math.hypot(a1[k].x - a0[k].x, a1[k].y - a0[k].y);
    if (d > worst.d) {
      const nb = (j: number, key: (typeof keys)[number]): number =>
        j >= 0 && j < rows.length ? Math.hypot(rows[j].j[key].x - a1[key].x, rows[j].j[key].y - a1[key].y) : d;
      worst = { key: k, d, t: rows[i].t, prev: nb(i - 2, k), next: nb(i + 1, k) };
    }
  }
}
console.log(`largest drawn joint move ${worst.d.toFixed(3)} m (${worst.key}) at air ${worst.t.toFixed(2)}; neighbours ${worst.prev.toFixed(3)} / ${worst.next.toFixed(3)}`);
