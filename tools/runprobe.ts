// Drawn-run probe: one row per 60 Hz drawn frame of the run, through the game's
// own rig chain (persistent elbows, as tools/stills.ts drives it). Prints the
// gait facts that read on a side strip:
//   - foot plants (drawn frames each foot is on the ground), slide while down
//   - knee interior angle range (stance / swing), thigh angle range
//   - drawn trunk lean range
//   - both hands' offset from the drawn shaft line (slip) and the pole bob
//   - the largest single-frame drawn joint step in the run
//   - the game camera's largest pan and zoom step through the run and the plant
//   - the run -> pole seam: last run frame vs first pole frame, joint by joint
//
//   npx tsx tools/runprobe.ts
import { C, VaultSim, type Frame } from '../src/sim';
import { buildRig, type Joints } from '../src/rig';
import { Camera, type Viewport } from '../src/camera';

const DEG = 180 / Math.PI;
type V = { x: number; y: number };
const angAt = (a: V, b: V, c: V): number => {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const d = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / d))) * DEG;
};

type Row = {
  f: number; t: number;
  pN: boolean; pF: boolean;
  j: Joints; tip: V; handTop: V; handLow: V;
  lean: number;
  knN: number; knF: number;
  thN: number; thF: number;
  hipNx: number; ankNx: number; ankN_y: number;
  handN_off: number; handF_off: number;
  tipY: number;
};

const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
type SeamRef = { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number };
const rigP: { n: V; f: V; hn?: V; hf?: V; dn?: V; df?: V; seam?: SeamRef } = { n: { x: 0, y: 0 }, f: { x: 0, y: 0 } };
let prevStage: string | undefined;
let prevFrame: { stage: string; root: V; up: V; fwd: V; curl: number } | undefined;
let prevJoints: Record<string, V> | undefined;
const dirOf = (a: V, b: V): V => { const dx = a.x - b.x, dy = a.y - b.y; const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
const view: Viewport = { W: 1280, H: 720 };
const cam = new Camera();
const rows: Row[] = [];
let poleRow: { f: number; j: Joints; tip: V; handTop: V; handLow: V } | null = null;
let lastRun: Row | null = null;
let camMaxPan = 0, camMaxPanAt = '', camMaxZoom = 0, camMaxZoomAt = '';
let camPanRun = 0, camPanRunAt = '', camZoomRun = 0, camZoomRunAt = '';
let prevCam: { x: number; y: number; scale: number } | null = null;
const camRows: { f: number; pan: number; zoom: number }[] = [];
let k = 0;
let step = 0;
while (sim.stage !== 'done' && k < 6000) {
  // the ideal plant/swing/turn taps, as stills/camcheck take them
  const T = (C.TAKEOFF_HIP_X - sim.hipX) / Math.max(1, sim.speed);
  if (sim.stage === 'run' && sim.plantQ === 1 && T <= C.PLANT_IDEAL && step === 0) sim.plantQ = 1;
  sim.step(1 / 240);
  k++;
  if (k % 4 !== 0) continue; // 60 Hz drawn chain
  step++;
  const f: Frame = sim.frame();
  if (f.stage === 'run' && prevStage !== 'run') {
    rigP.seam = undefined;
    prevFrame = undefined;
    prevJoints = undefined;
  }
  if (prevStage !== undefined && prevStage !== f.stage && prevJoints && prevFrame) {
    rigP.seam = { stage: prevStage, pose: prevJoints, root: prevFrame.root, up: prevFrame.up, fwd: prevFrame.fwd, curl: prevFrame.curl };
  }
  prevFrame = { stage: f.stage, root: f.root, up: f.up, fwd: f.fwd, curl: f.curl };
  prevStage = f.stage;
  const rig = process.env.BARE ? buildRig(f) : buildRig(f, rigP as never);
  rigP.n = rig.j.elbowN; rigP.f = rig.j.elbowF; rigP.hn = rig.j.handN; rigP.hf = rig.j.handF;
  rigP.dn = dirOf(rig.j.elbowN, rig.j.shoulderN);
  rigP.df = dirOf(rig.j.elbowF, rig.j.shoulderF);
  prevJoints = rig.j as unknown as Record<string, V>;
  if (camMaxPan + camMaxZoom === 0) cam.cut(sim, f, view);
  prevCam = { x: cam.x, y: cam.y, scale: cam.scale };
  cam.update(1 / 60, sim, f, view);
  const pan = Math.hypot(cam.x - prevCam.x, cam.y - prevCam.y);
  const zoom = Math.abs(Math.log(cam.scale / prevCam.scale));
  const stageLabel = sim.stage === 'run' ? 'run' : `pole ${sim.stageTime.toFixed(2)}`;
  if (pan > camMaxPan) { camMaxPan = pan; camMaxPanAt = stageLabel; }
  if (zoom > camMaxZoom) { camMaxZoom = zoom; camMaxZoomAt = stageLabel; }
  if (sim.stage === 'run') {
    camRows.push({ f: Math.round(f.time * 60) - 1, pan, zoom });
    if (pan > camPanRun) { camPanRun = pan; camPanRunAt = `f${Math.round(f.time * 60) - 1}`; }
    if (zoom > camZoomRun) { camZoomRun = zoom; camZoomRunAt = `f${Math.round(f.time * 60) - 1}`; }
    const j = rig.j;
    const fnum = Math.round(f.time * 60) - 1;
    const handTop = f.handTop ?? j.handN;
    const dir = { x: f.tip.x - handTop.x, y: f.tip.y - handTop.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    const ux = dir.x / len, uy = dir.y / len;
    const off = (p: V): number => Math.abs((p.x - handTop.x) * -uy + (p.y - handTop.y) * ux);
    rows.push({
      f: fnum, t: f.time,
      pN: !!f.footNear?.planted, pF: !!f.footFar?.planted,
      j, tip: { ...f.tip }, handTop: { ...handTop },
      handLow: { x: handTop.x + ux * 0.38, y: handTop.y + uy * 0.38 },
      lean: Math.atan2(j.chest.x - j.pelvis.x, j.chest.y - j.pelvis.y) * DEG,
      knN: angAt(j.hipN, j.kneeN, j.ankleN), knF: angAt(j.hipF, j.kneeF, j.ankleF),
      thN: Math.atan2(j.kneeN.x - j.hipN.x, j.hipN.y - j.kneeN.y) * DEG,
      thF: Math.atan2(j.kneeF.x - j.hipF.x, j.hipF.y - j.kneeF.y) * DEG,
      hipNx: j.hipN.x, ankNx: j.ankleN.x, ankN_y: j.ankleN.y,
      handN_off: off(j.handN), handF_off: off(j.handF),
      tipY: f.tip.y,
    });
    lastRun = rows[rows.length - 1];
    // seam bookkeeping: the next pole frame's rig, first frame of the pole stage
    poleRow = null;
  } else if (sim.stage === 'pole' && !poleRow) {
    const j = rig.j;
    const handTop = f.handTop ?? j.handN;
    poleRow = { f: Math.round(f.time * 60) - 1, j, tip: { ...f.tip }, handTop: { ...handTop }, handLow: j.handF };
    break;
  }
}

const range = (xs: number[]): [number, number] => [Math.min(...xs), Math.max(...xs)];
const dump0 = process.env.DUMP0 ? Number(process.env.DUMP0) : -1;
const dump1 = process.env.DUMP1 ? Number(process.env.DUMP1) : -1;
if (dump0 >= 0) {
  for (const r of rows) {
    if (r.f < dump0 || r.f > dump1) continue;
    console.log(`f${r.f} t${r.t.toFixed(3)} pN ${r.pN ? 1 : 0} pF ${r.pF ? 1 : 0} pel (${r.j.pelvis.x.toFixed(3)},${r.j.pelvis.y.toFixed(3)}) hipN (${r.j.hipN.x.toFixed(3)},${r.j.hipN.y.toFixed(3)}) kneeN (${r.j.kneeN.x.toFixed(3)},${r.j.kneeN.y.toFixed(3)}) ankN (${r.j.ankleN.x.toFixed(3)},${r.j.ankleN.y.toFixed(3)}) knN ${r.knN.toFixed(0)} thN ${r.thN.toFixed(0)} | hipF (${r.j.hipF.x.toFixed(3)},${r.j.hipF.y.toFixed(3)}) kneeF (${r.j.kneeF.x.toFixed(3)},${r.j.kneeF.y.toFixed(3)}) ankF (${r.j.ankleF.x.toFixed(3)},${r.j.ankleF.y.toFixed(3)}) knF ${r.knF.toFixed(0)} thF ${r.thF.toFixed(0)}`);
  }
}
console.log('=== DRAWN RUN PROBE (60 Hz) ===');
console.log(`frames f${rows[0].f}..f${rows[rows.length - 1].f}, ${rows.length} drawn frames, t ${rows[0].t.toFixed(3)}..${rows[rows.length - 1].t.toFixed(3)} s`);

// plants
const plants = (key: 'pN' | 'pF', label: string): void => {
  const spans: string[] = [];
  let open = -1;
  for (let i = 0; i < rows.length; i++) {
    const on = rows[i][key];
    if (on && open < 0) open = i;
    if (!on && open >= 0) { spans.push(`f${rows[open].f}-f${rows[i - 1].f}`); open = -1; }
  }
  if (open >= 0) spans.push(`f${rows[open].f}-f${rows[rows.length - 1].f}`);
  console.log(`${label} planted drawn frames (${spans.length}): ${spans.slice(0, 12).join(' ')}${spans.length > 12 ? ' ...' : ''}`);
};
plants('pN', 'near');
plants('pF', 'far  ');

// foot slide and lowest foot point while planted
let slideN = 0, slideF = 0, minAnkN = 9, minAnkF = 9;
for (let i = 1; i < rows.length; i++) {
  if (rows[i].pN && rows[i - 1].pN) slideN = Math.max(slideN, Math.abs(rows[i].j.ankleN.x - rows[i - 1].j.ankleN.x));
  if (rows[i].pF && rows[i - 1].pF) slideF = Math.max(slideF, Math.abs(rows[i].j.ankleF.x - rows[i - 1].j.ankleF.x));
  if (rows[i].pN) minAnkN = Math.min(minAnkN, rows[i].j.ankleN.y);
  if (rows[i].pF) minAnkF = Math.min(minAnkF, rows[i].j.ankleF.y);
}
console.log(`foot slide while planted: near max ${(slideN * 100).toFixed(2)} cm/frame, far max ${(slideF * 100).toFixed(2)} cm/frame`);
console.log(`lowest planted ankle: near ${minAnkN.toFixed(3)} m, far ${minAnkF.toFixed(3)} m (track 0)`);

// strike / toe-off geometry per contact
for (const key of ['pN', 'pF'] as const) {
  const leg = key === 'pN' ? 'N' : 'F';
  const foot = leg === 'N' ? 'ankleN' : 'ankleF';
  const hip = leg === 'N' ? 'hipN' : 'hipF';
  const spans: string[] = [];
  let open = -1;
  for (let i = 0; i <= rows.length; i++) {
    const on = i < rows.length && rows[i][key];
    if (on && open < 0) open = i;
    if (!on && open >= 0) {
      const a = rows[open], b = rows[i - 1];
      let sl = 0;
      for (let q = open + 1; q < i; q++) sl = Math.max(sl, Math.abs(rows[q].j[foot].x - rows[q - 1].j[foot].x));
      spans.push(`f${a.f}: ${(a.j[foot].x - a.j[hip].x >= 0 ? '+' : '')}${(a.j[foot].x - a.j[hip].x).toFixed(2)} ahead, ank y ${a.j[foot].y.toFixed(2)}, knee ${(leg === 'N' ? a.knN : a.knF).toFixed(0)} -> f${b.f}: ${(b.j[foot].x - b.j[hip].x).toFixed(2)} behind, ank y ${b.j[foot].y.toFixed(2)}, knee ${(leg === 'N' ? b.knN : b.knF).toFixed(0)}, toe y ${b.j[leg === 'N' ? 'toeN' : 'toeF'].y.toFixed(3)}, slide ${(sl * 100).toFixed(2)}cm`);
      open = -1;
    }
  }
  console.log(`far leg contacts` .replace('far', leg === 'N' ? 'near' : 'far') + `: ${spans.slice(-4).join(' | ')}`);
}
// knee interior angle: stance vs swing
const stN = rows.filter((r) => r.pN).map((r) => r.knN);
const swN = rows.filter((r) => !r.pN).map((r) => r.knN);
const stF = rows.filter((r) => r.pF).map((r) => r.knF);
const swF = rows.filter((r) => !r.pF).map((r) => r.knF);
console.log(`knee interior angle near: stance ${range(stN)[0].toFixed(1)}..${range(stN)[1].toFixed(1)} deg, swing ${range(swN)[0].toFixed(1)}..${range(swN)[1].toFixed(1)} deg`);
console.log(`knee interior angle far : stance ${range(stF)[0].toFixed(1)}..${range(stF)[1].toFixed(1)} deg, swing ${range(swF)[0].toFixed(1)}..${range(swF)[1].toFixed(1)} deg`);
const th = range(rows.map((r) => r.thN));
console.log(`thigh angle from vertical (near): ${th[0].toFixed(1)}..${th[1].toFixed(1)} deg`);

// lean at start / middle / end
const lr = range(rows.map((r) => r.lean));
const leanStep = rows.slice(1).map((r, i) => Math.abs(r.lean - rows[i].lean));
console.log(`drawn trunk lean: ${lr[0].toFixed(1)}..${lr[1].toFixed(1)} deg; start f${rows[0].f} ${rows[0].lean.toFixed(1)}, f${rows[Math.floor(rows.length / 2)].f} ${rows[Math.floor(rows.length / 2)].lean.toFixed(1)}, end f${rows[rows.length - 1].f} ${rows[rows.length - 1].lean.toFixed(1)}; worst frame step ${Math.max(...leanStep).toFixed(2)} deg`);

// hands on the shaft
const hn = range(rows.map((r) => r.handN_off));
const hf = range(rows.map((r) => r.handF_off));
const lateF = rows.filter((r) => r.f >= 282);
console.log(`hand offset from drawn shaft: carry hand (near) ${(hn[0] * 1000).toFixed(1)}..${(hn[1] * 1000).toFixed(1)} mm; free hand (far) off the shaft while it swings ${(hf[0] * 1000).toFixed(1)}..${(hf[1] * 1000).toFixed(1)} mm, at f282..f285 ${(Math.max(...lateF.map((r) => r.handF_off)) * 1000).toFixed(1)} mm`);
const tipAng = rows.map((r) => Math.atan2(r.tip.y - r.handTop.y, r.tip.x - r.handTop.x) * DEG);
const ta = range(tipAng);
console.log(`pole shaft angle above ground (tip->hand line, tip forward): ${ta[0].toFixed(1)}..${ta[1].toFixed(1)} deg (carry, before the aim)`);
const handY = range(rows.map((r) => r.handTop.y));
console.log(`top hand height ${handY[0].toFixed(3)}..${handY[1].toFixed(3)} m; hand fore-aft vs hip: ${range(rows.map((r) => r.handTop.x - r.j.hipN.x))[0].toFixed(3)}..${range(rows.map((r) => r.handTop.x - r.j.hipN.x))[1].toFixed(3)} m`);

// largest single-frame joint step
const JOINT_KEYS: (keyof Joints)[] = ['pelvis', 'chest', 'neck', 'head', 'shoulderN', 'shoulderF', 'elbowN', 'elbowF', 'handN', 'handF', 'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF'];
let worstStep = 0, worstAt = '';
const stepByKey: Record<string, number> = {};
for (let i = 1; i < rows.length; i++) {
  for (const key of JOINT_KEYS) {
    const a = rows[i - 1].j[key], b = rows[i].j[key];
    if (!a || !b) continue;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    stepByKey[key] = Math.max(stepByKey[key] ?? 0, d);
    if (d > worstStep) { worstStep = d; worstAt = `${key} f${rows[i].f} (f${rows[i - 1].f}->f${rows[i].f})`; }
  }
}
console.log(`largest single-frame drawn joint step in the run: ${(worstStep * 100).toFixed(1)} cm at ${worstAt}`);
console.log('  per joint max (cm): ' + Object.entries(stepByKey).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}`).join(', '));
// body-relative largest step (pelvis travel removed)
let worstRel = 0, worstRelAt = '';
for (let i = 1; i < rows.length; i++) {
  const pdx = rows[i].j.pelvis.x - rows[i - 1].j.pelvis.x, pdy = rows[i].j.pelvis.y - rows[i - 1].j.pelvis.y;
  for (const key of JOINT_KEYS) {
    const a = rows[i - 1].j[key], b = rows[i].j[key];
    if (!a || !b) continue;
    const d = Math.hypot(b.x - a.x - pdx, b.y - a.y - pdy);
    if (d > worstRel) { worstRel = d; worstRelAt = `${key} f${rows[i].f}`; }
  }
}
console.log(`largest body-relative joint step: ${(worstRel * 100).toFixed(1)} cm at ${worstRelAt}`);

// camera
console.log(`camera through the run: max pan ${(camPanRun * 100).toFixed(1)} cm/frame (${(camPanRun * 60).toFixed(1)} m/s) at ${camPanRunAt}, max zoom ${(camZoomRun * 100).toFixed(2)}%/frame at ${camZoomRunAt}`);
const steady = camRows.filter((r) => r.f <= 170);
console.log(`camera steady run (f0..f170): max pan ${(Math.max(...steady.map((r) => r.pan)) * 100).toFixed(1)} cm/frame (${(Math.max(...steady.map((r) => r.pan)) * 60).toFixed(1)} m/s), max zoom ${(Math.max(...steady.map((r) => r.zoom)) * 100).toFixed(2)}%/frame`);
console.log(`camera through run+plant: max pan ${(camMaxPan * 100).toFixed(1)} cm/frame at ${camMaxPanAt}, max zoom ${(camMaxZoom * 100).toFixed(2)}%/frame at ${camMaxZoomAt}`);

// seam
if (lastRun && poleRow) {
  let ws = 0, wk = '';
  for (const key of JOINT_KEYS) {
    const a = lastRun.j[key], b = poleRow.j[key];
    if (!a || !b) continue;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > ws) { ws = d; wk = key; }
  }
  const tipD = Math.hypot(poleRow.tip.x - lastRun.tip.x, poleRow.tip.y - lastRun.tip.y);
  const hN = Math.hypot(poleRow.j.handN.x - lastRun.j.handN.x, poleRow.j.handN.y - lastRun.j.handN.y);
  const hF = Math.hypot(poleRow.j.handF.x - lastRun.j.handF.x, poleRow.j.handF.y - lastRun.j.handF.y);
  console.log(`seam f${lastRun.f} (run) -> f${poleRow.f} (pole): worst joint ${wk} ${(ws * 100).toFixed(1)} cm, root/pelvis ${(Math.hypot(poleRow.j.pelvis.x - lastRun.j.pelvis.x, poleRow.j.pelvis.y - lastRun.j.pelvis.y) * 100).toFixed(1)} cm, tip ${(tipD * 100).toFixed(1)} cm, handN ${(hN * 100).toFixed(1)} cm, handF ${(hF * 100).toFixed(1)} cm`);
}
