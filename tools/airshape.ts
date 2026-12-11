// PASS W.103: THE FALL'S SILHOUETTE.
//
// The owner measured this build's own stills: at air 1.62 s the drawn arms
// were folded in front of the chest like a boxing guard - the far elbow bent
// 97.6 deg and its hand 0.5 m from the head. Through the air phase the drawn
// far elbow ran 90.9 (0.5) -> 118.3 (1.0) -> 105.6 (1.5) -> 91.3 (1.9): the
// trail arm never came off the guard, so the fall read as a person sitting up
// with his hands up. The near arm ran 94.3 -> 131.1 -> 61.1 -> 55.1 in the
// same frames.
//
// This tool draws the vault like the renderer (the whole air, both arms, the
// previous-frame chain) and fails on:
//   nearBand  the near drawn elbow bends more than 72 deg anywhere from air
//             1.20 to the contact 2.05;
//   farBand   the far drawn elbow bends more than 85 deg in the same window
//             (the measured defect was 105.6 at air 1.50 and 97.6 at 1.62);
//   span      either drawn hand comes closer than 0.44 m to its shoulder in
//             the window (a folded arm: the measured defect was 0.4 m at 1.50);
//   face      either drawn hand comes closer than 0.30 m to the head in the
//             window;
//   hold      an elbow held inside a 2 deg band for 0.15 s in the window (the
//             W.80 freeze fact, kept for this pass's longer arms).
// Each fact has a mutant that goes red: the far arm folded to the face, a far
// hand drawn inside the guard, a hand drawn onto the face, and a frozen elbow
// through the fall.
//
//   npx tsx tools/airshape.ts
import { VaultSim, C } from '../src/sim';
import { buildRig } from '../src/rig';

const DT = 1 / 240;
// the band and position gates run from the owner's first still (air 1.20);
// the hold gate starts at 1.30, the same window airarmcheck's freeze fact
// uses: before 1.30 the arms are still lifting out of the crossing's fold.
const WINDOW = 1.2;
const HOLD_FROM = 1.3;
const CONTACT = 2.05;
const NEAR_MAX = 72;
const FAR_MAX = 85;
const SPAN_MIN = 0.44;
const FACE_MIN = 0.3;
const BAND = 2;
const HOLD_MAX = 0.15;

type V = { x: number; y: number };
type R = { t: number; n: number; f: number; sn: number; sf: number; hn: number; hf: number };

const bend = (s: V, e: V, h: V): number => {
  const u = { x: s.x - e.x, y: s.y - e.y };
  const v = { x: h.x - e.x, y: h.y - e.y };
  const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
};
const dist = (a: V, b: V): number => Math.hypot(a.x - b.x, a.y - b.y);

/** One vault drawn through the renderer's own chain (airarmcheck's walk). */
const walk = (): R[] => {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swing = false;
  let turn = false;
  let prev:
    | {
        n: V;
        f: V;
        dn?: V;
        df?: V;
        seam?: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number };
      }
    | undefined;
  let prevStage: string | undefined;
  let prevFrame: { stage: string; root: V; up: V; fwd: V; curl: number } | undefined;
  let prevJoints: Record<string, V> | undefined;
  let seamRef: { stage: string; pose: Record<string, V>; root?: V; up?: V; fwd?: V; curl?: number } | undefined;
  const rows: R[] = [];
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
        ? buildRig(fr, { n: fr.root, f: fr.root, dn: undefined, df: undefined, seam: seamRef }).j
        : buildRig(fr).j;
    prevJoints = j as unknown as Record<string, V>;
    prevFrame = { stage: fr.stage, root: fr.root, up: fr.up, fwd: fr.fwd, curl: fr.curl };
    prevStage = fr.stage;
    const dir = (e: V, s: V): V => {
      const dx = e.x - s.x;
      const dy = e.y - s.y;
      const l = Math.hypot(dx, dy) || 1;
      return { x: dx / l, y: dy / l };
    };
    prev = { n: j.elbowN, f: j.elbowF, dn: dir(j.elbowN, j.shoulderN), df: dir(j.elbowF, j.shoulderF) };
    if (sim.stage !== 'air') continue;
    rows.push({
      t: sim.stageTime,
      n: bend(j.shoulderN, j.elbowN, j.handN),
      f: bend(j.shoulderF, j.elbowF, j.handF),
      sn: dist(j.handN, j.shoulderN),
      sf: dist(j.handF, j.shoulderF),
      hn: dist(j.handN, j.head),
      hf: dist(j.handF, j.head),
    });
  }
  return rows;
};

type Rep = {
  near: number;
  far: number;
  nearT: number;
  farT: number;
  span: number;
  spanT: number;
  face: number;
  faceT: number;
  hold: number;
  holdT: number;
};
const at = (rs: R[], t: number): R => rs.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
const measure = (rs: R[]): Rep => {
  const win = rs.filter((r) => r.t >= WINDOW - 1e-9 && r.t <= CONTACT + 1e-9);
  let near = -Infinity;
  let far = -Infinity;
  let nearT = 0;
  let farT = 0;
  let span = Infinity;
  let spanT = 0;
  let face = Infinity;
  let faceT = 0;
  for (const r of win) {
    if (r.n > near) {
      near = r.n;
      nearT = r.t;
    }
    if (r.f > far) {
      far = r.f;
      farT = r.t;
    }
    for (const s of [r.sn, r.sf]) {
      if (s < span) {
        span = s;
        spanT = r.t;
      }
    }
    for (const h of [r.hn, r.hf]) {
      if (h < face) {
        face = h;
        faceT = r.t;
      }
    }
  }
  let hold = 0;
  let holdT = 0;
  const hw = win.filter((r) => r.t >= HOLD_FROM - 1e-9);
  for (const k of ['n', 'f'] as const) {
    for (let i = 0; i < hw.length; i++) {
      let lo = hw[i][k];
      let hi = lo;
      for (let q = i + 1; q < hw.length; q++) {
        lo = Math.min(lo, hw[q][k]);
        hi = Math.max(hi, hw[q][k]);
        if (hi - lo > BAND) break;
        if (hw[q].t - hw[i].t > hold) {
          hold = hw[q].t - hw[i].t;
          holdT = hw[i].t;
        }
      }
    }
  }
  return { near, far, nearT, farT, span, spanT, face, faceT, hold, holdT };
};
const contact = (rs: R[]): R => at(rs, CONTACT);

const faults = (r: Rep): string[] => {
  const bad: string[] = [];
  if (r.near > NEAR_MAX) bad.push(`the near elbow bends ${r.near.toFixed(1)} deg at air ${r.nearT.toFixed(2)} (want <= ${NEAR_MAX}: the lead arm stays long)`);
  if (r.far > FAR_MAX) bad.push(`the far elbow bends ${r.far.toFixed(1)} deg at air ${r.farT.toFixed(2)} (want <= ${FAR_MAX}: the trail arm comes off the guard, not folded)`);
  if (r.span < SPAN_MIN) bad.push(`a hand is only ${r.span.toFixed(2)} m from its shoulder at air ${r.spanT.toFixed(2)} (want >= ${SPAN_MIN}: the arm is drawn out, not folded)`);
  if (r.face < FACE_MIN) bad.push(`a hand is only ${r.face.toFixed(2)} m from the head at air ${r.faceT.toFixed(2)} (want >= ${FACE_MIN})`);
  if (r.hold > HOLD_MAX + 1e-9) bad.push(`elbow hold ${r.hold.toFixed(2)} s at air ${r.holdT.toFixed(2)} (want <= ${HOLD_MAX}: no elbow freezes)`);
  return bad;
};

const rows = walk();
const r0 = measure(rows);
const c = contact(rows);
const bad = faults(r0);
console.log('W.103 the fall\'s silhouette:');
console.log(
  `ideal  near elbow ${r0.near.toFixed(1)} deg at air ${r0.nearT.toFixed(2)}  far elbow ${r0.far.toFixed(1)} deg at air ${r0.farT.toFixed(2)}  ` +
    `hand-shoulder min ${r0.span.toFixed(2)} m at ${r0.spanT.toFixed(2)}  hand-head min ${r0.face.toFixed(2)} m at ${r0.faceT.toFixed(2)}  hold ${r0.hold.toFixed(3)} s`,
);
console.log(
  `contact  near elbow ${c.n.toFixed(1)} deg  far elbow ${c.f.toFixed(1)} deg  near hand-shoulder ${c.sn.toFixed(2)} m  far hand-shoulder ${c.sf.toFixed(2)} m`,
);
for (const s of bad) console.log(`FAIL ${s}`);

const mutants: [string, string, (rs: R[]) => void][] = [
  ['the far arm folded to the face again', 'trail arm comes off the guard', (rs) => rs.forEach((r) => r.t >= WINDOW && (r.f = Math.max(r.f, 100)))],
  ['a far hand drawn inside the guard', 'drawn out, not folded', (rs) => rs.forEach((r) => r.t >= WINDOW && (r.sf = Math.min(r.sf, 0.38)))],
  ['a hand drawn onto the face', 'from the head', (rs) => rs.forEach((r) => r.t >= WINDOW && (r.hf = Math.min(r.hf, 0.2)))],
  [
    'a frozen elbow through the fall',
    'no elbow freezes',
    (rs) => {
      const first = rs.find((r) => r.t >= HOLD_FROM + 0.2);
      if (first) rs.forEach((r) => r.t >= HOLD_FROM + 0.2 && ((r.n = first.n), (r.f = first.f)));
    },
  ],
];
let failed = 0;
console.log();
console.log('the mutants:');
for (const [name, want, mutate] of mutants) {
  const rs = rows.map((r) => ({ ...r }));
  mutate(rs);
  const red = faults(measure(rs)).some((s) => s.includes(want));
  if (!red) failed++;
  console.log(`${red ? 'ok  ' : 'FAIL'} ${name}`);
}
if (bad.length || failed) {
  console.log();
  console.log(`=== AIRSHAPE FAIL: ${bad.length} gate(s), ${failed} mutant(s) ===`);
  process.exitCode = 1;
} else {
  console.log();
  console.log(
    `=== AIRSHAPE PASS: both drawn elbows <= ${NEAR_MAX}/${FAR_MAX} deg from air ${WINDOW} to ${CONTACT}, both hands >= ${SPAN_MIN} m from their shoulders, >= ${FACE_MIN} m from the head, no elbow held inside ${BAND} deg for ${HOLD_MAX} s ===`,
  );
}
