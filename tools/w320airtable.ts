// W.320: the AIR arm table generator (the drawn chain: Renderer prevJoints).
// The air arm pose is polar from the shoulder: W291_RN/W291_PN (near hand) and
// W291_RF/W291_PF (far hand), 64 keys kf = 0..63, kf = (phaseTime - 0.009)/0.026667.
// W.320 rule: both arms CONTINUE THE BODY'S LINE through the air: the arm
// bearing is the drawn torso axis (pelvis -> chest, toward the head), so the
// arm reaches down/along the body toward the pole instead of throwing out
// sideways (the W.291 table swung the far arm to +34 deg while the torso was at
// -53 deg). The near arm is the torso axis + 16 deg (its own side), the far
// arm the torso axis itself; both at full reach. The four bars share one table:
// the torso axis is averaged over the bars, unwrapped, then smoothed.
// The pole seam (kf 0..4.5), the W.303/W.304 far overshoot curves, the W.281/
// W.283 hand-over to the landing seam (air > 1.20 s) and the landing poses are
// untouched.
//   tsx tools/w320airtable.ts [--write]
import { createCanvas } from '@napi-rs/canvas';
import { readFileSync, writeFileSync } from 'node:fs';
import { C, VaultSim } from '../src/sim';
import { Renderer, type SceneExtras } from '../src/render';
import { resetDrawLimit } from '../src/rig';
const BARS = [4.6, 4.9, 5.5, 6.0];
const W = 840, H = 760;
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener() {}, removeEventListener() {} };
const extras: SceneExtras = { rings: [], trail: [], flash: 0, resultFade: 0, intro: 0, slow: 0 };
const wrap = (u: number) => { while (u > Math.PI) u -= 2 * Math.PI; while (u < -Math.PI) u += 2 * Math.PI; return u; };
const N = 64;
const torsoB: number[][] = BARS.map(() => new Array(N).fill(NaN));
const curB: number[][][] = BARS.map(() => [new Array(N).fill(NaN), new Array(N).fill(NaN)]);
const curR: number[][][] = BARS.map(() => [new Array(N).fill(NaN), new Array(N).fill(NaN)]);
BARS.forEach((bar, bi) => {
  C.BAR_H = bar; resetDrawLimit();
  const canvas = createCanvas(W, H); const rend = new Renderer(canvas as any); rend.W = W; rend.H = H; rend.dpr = 1;
  const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let k = 0;
  while (sim.time < 18) {
    sim.step(1 / 240); k++;
    if (k % 4 !== 0) continue;
    const f = sim.frame();
    if (f.stage !== 'air') { if (f.stage === 'land' || f.stage === 'done') break; continue; }
    const pg = { x: f.root.x, y: f.root.y + 0.25 };
    rend.draw(f, { x: pg.x - 0.02, y: pg.y + 0.05, scale: H / 2.05, shake: 0 }, extras);
    const j = (rend as any).prevJoints;
    const kf = (f.phaseTime - 0.009) / (1.6 / 60);
    const i = Math.round(kf);
    if (i < 0 || i >= N || Math.abs(kf - i) > 0.05) continue;
    torsoB[bi][i] = Math.atan2(j.chest.y - j.pelvis.y, j.chest.x - j.pelvis.x);
    curB[bi][0][i] = Math.atan2(j.handN.y - j.shoulderN.y, j.handN.x - j.shoulderN.x);
    curB[bi][1][i] = Math.atan2(j.handF.y - j.shoulderF.y, j.handF.x - j.shoulderF.x);
    curR[bi][0][i] = Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y);
    curR[bi][1][i] = Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y);
  }
});
// the mean torso axis per kf (unwrapped about the first complete value)
const meanT: number[] = [];
{
  let ref = 0;
  for (let i = 0; i < N; i++) {
    const v = BARS.map((_, bi) => torsoB[bi][i]).filter((x) => Number.isFinite(x));
    if (!v.length) { meanT.push(NaN); continue; }
    if (i === 0) ref = v[0];
    let sx = 0;
    for (const a of v) sx += ref + wrap(a - ref);
    meanT.push(sx / v.length);
  }
  // fill the gaps (the last rows run past the drawn air end on the low bars)
  for (let i = 0; i < N; i++) if (!Number.isFinite(meanT[i])) { meanT[i] = i ? meanT[i - 1] : 0; }
}
// smooth (moving average 3) then rate-limit at 2.2 deg/kf (the airarmcheck cap
// is 13 deg per 60 Hz frame = 8.1 deg/kf on the upper arm)
const sm: number[] = meanT.map((_, i) => {
  const a = meanT[Math.max(0, i - 1)], b = meanT[i], c = meanT[Math.min(N - 1, i + 1)];
  return (a + b + c) / 3;
});
const RATE = (2.2 * Math.PI) / 180;
for (let pass = 0; pass < 30; pass++) {
  for (let i = 1; i < N; i++) sm[i] = sm[i - 1] + Math.max(-RATE, Math.min(RATE, sm[i] - sm[i - 1]));
  for (let i = N - 2; i >= 0; i--) sm[i] = sm[i + 1] + Math.max(-RATE, Math.min(RATE, sm[i] - sm[i + 1]));
}
// the W.281/W.283 hand-over block owns the arms from air 1.20 s (kf 44.66) on;
// the table there only seeds the block's start pose, so the same body-line rule
// runs to kf 63.
// W.328: the table KEEPS the W.291 radii (same elbow bends: airshape's elbow
// range and hold facts are unchanged) and the old first keys' hand positions,
// and turns the BEARINGS from the pole release into the body-line rule with a
// rate limit: the far arm goes to torso - 34 deg (down along the body toward
// the pole), the near arm to torso + 70 deg. Rate limit PHI_RATE deg/kf keeps
// every drafted hand step well inside the drawn air guard (0.25 m/frame).
const argN = (name: string, dflt: number): number => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? Number(a.split('=')[1]) : dflt; };
const PHI_F = argN('phif', 46), PHI_N = argN('phin', 92);
// The base arrays (release keys, W.291 tail keys, radii) come from the
// committed base rig, so the generator is idempotent and the W.328 radius
// bumps in the working src/rig.ts never stack.
const src = readFileSync('tmp/rig_base.ts', 'utf8');
const arrOf = (name: string): number[] => {
  const tag = `const ${name} = [`;
  const a = src.indexOf(tag);
  if (a < 0) throw new Error(`no ${name}`);
  const b = src.indexOf('];', a);
  return src.slice(a + tag.length, b).split(',').map((x) => Number(x.trim()));
};
const RN = arrOf('W291_RN'), RF = arrOf('W291_RF');
const PN0 = arrOf('W291_PN'), PF0 = arrOf('W291_PF');
const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI;
// W.328b: rows 0..4 (kf <= 4.5) ARE the W.291 release keys, so the pole seam
// walk (dN/dF per bar) and the W.281 hand-over stay exactly the base's on
// every bar (no seam shoulder/elbow pops). From kf 4.5 the profile starts at
// the W.291 key value there and turns to the target at PHI_RATE deg/kf.
const an0 = (PN0[4] + PN0[5]) / 2, af0 = (PF0[4] + PF0[5]) / 2;
const drawnN: number[] = PN0.slice(0, 5), drawnF: number[] = PF0.slice(0, 5);

// The far arm goes the OTHER way round: from the release key down through the
// bottom of the circle (the W.291 far sweep side) into torso + PHI_F, so it
// never crosses the head that hangs on the release side (drawnheadarm).
// W.329: the turn is a velocity ramp with a limited acceleration (smoothstep
// in and out): the near (vmax 8 deg/kf) and the far (vmax 6 deg/kf, negative:
// down through the bottom, the W.291 far side) never ask the drawn hand for
// more than the W.274 hips-relative cap (0.112 m/frame), so the guard does
// not clip the hand and the elbow bend stays smooth.
const N_RATE = argN('nrate', 9.5), N_ACC = argN('nacc', 3), F_RATE = argN('frate', 7), F_ACC = argN('facc', 2.5);
let pNc = an0, pFc = af0, vN = 0, vF = 0;
for (let i = 5; i < N; i++) {
  const errN = wrap(rad(deg(sm[i]) + PHI_N - pNc)) * 180 / Math.PI;
  const vNt = Math.max(-N_RATE, Math.min(N_RATE, errN * 1.2));
  vN = Math.max(vN - N_ACC, Math.min(vN + N_ACC, vNt));
  pNc += vN;
  const errF = deg(sm[i]) + PHI_F - 360 - pFc;
  const vFt = Math.max(-F_RATE, Math.min(F_RATE, errF * 1.2));
  vF = Math.max(vF - F_ACC, Math.min(vF + F_ACC, vFt));
  pFc += vF;
  drawnF.push(pFc); drawnN.push(pNc);
}
const PF: number[] = [], PN: number[] = [];
// W.328b tail: the drawn air ends at kf 56 (= air 1.50 s: the contact and the
// air->land seam pose the landing registers from), so by kf 56 the table IS
// the W.291 key there (near 174.2, far +8.9) and from kf 56 on it is the
// W.291 tail row for row. The near eases from kf 38 (smoothstep, 18 kf: peak
// 9.7 deg/kf), the far from kf 47 (9 kf).
const TAIL0_N = 38, TAIL0_F = 48, TAIL1 = 56;
const sstep = (u: number) => u * u * (3 - 2 * u);
const nBase = drawnN[TAIL0_N], fBase = drawnF[TAIL0_F];
for (let i = 0; i < N; i++) {
  let pF = drawnF[i], pN = drawnN[i];
  if (i > TAIL0_N) {
    const w = sstep(Math.min(1, (i - TAIL0_N) / (TAIL1 - TAIL0_N)));
    pN = i >= TAIL1 ? PN0[i] : nBase + ((wrap(rad(PN0[TAIL1] - nBase)) * 180) / Math.PI) * w;
  }
  if (i > TAIL0_F) {
    // W.329: the far eases onto the W.291 far key CURVE (not a line to kf 56):
    // its shoulder-angle steps over kf 48..56 are then the W.291 ones, so the
    // late-air shoulder pops of the base stay under the ratio test.
    const w = sstep(Math.min(1, (i - TAIL0_F) / (TAIL1 - TAIL0_F)));
    const fOff = wrap(rad(fBase - PF0[TAIL0_F])) * 180 / Math.PI;
    pF = PF0[i] + fOff * (1 - w);
  }
  PF.push(pF); PN.push(pN);
}
// W.330: the far arm's late-air shoulder angle (f400-f414). The drawn far upper
// arm's absolute direction is upF = PF[i] - alpha(RF[i]); the drawn shoulder
// angle is 180 - |upF - seat|, where seat is the drawn chest->shoulderF
// direction (the same curve on all bars at these keys). The table's far is set
// so d = upF - seat: +33.8 at kf 41 -> 0 at kf 50 (the shoulder angle rises at
// 3.76 deg/kf to its 180 fold) -> -5 at kf 56 (the far forearm stays >= 0.15 m
// from the head at f406) -> -38.65 at kf 62 (the W.291 seam value, upF =
// -28.65: the air->land seam is unchanged). Every shoulder step f400-f414 is
// then <= 5.6 deg (no pop at any median) and the far arm keeps its elbow bend.
{
  const U = 0.32, Fo = 0.30;
  // chest->shoulderF direction per kf 41..63 (bar 4.6 probe; kf 46..58 equal on
  // every bar, kf 59..62 differ by < 1.5 deg)
  const SEAT = [-52.1, -49.6, -47.0, -44.4, -41.7, -39.2, -31.4, -28.9, -26.9, -24.9, -22.9, -20.9, -18.9, -16.9, -14.8, -12.0, -8.6, -4.7, 0.0, 4.5, 8.5, 10.0, 11.5];
  for (let i = 41; i < N; i++) {
    const rr = Math.max(Math.abs(U - Fo) + 0.004, Math.min(U + Fo - 0.004, RF[i]));
    const al = (Math.acos(Math.max(-1, Math.min(1, (U * U + rr * rr - Fo * Fo) / (2 * U * rr)))) * 180) / Math.PI;
    const k = Math.min(i, 62);
    const DB = [33.8, 33.9, 34.4, 35.0, 35.5, 36.1, 31.1, 31.4, 27.7, 23.3, 19.5, 15.9, 13.6, 11.8];
    const d = k <= 54 ? DB[k - 41] : k === 55 ? 6.0 : k === 61 ? -32.25 : k >= 62 ? -36.25 : -3.75 - 5.8 * (k - 56);
    PF[i] = SEAT[i - 41] + d + al;
  }
}
const fmt = (a: number[], d = 2) => `[${a.map((x) => x.toFixed(d)).join(', ')}]`;
const norm = (a: number[]) => a.map((x) => ((x + 540) % 360) - 180);
const maxStep = (a: number[]): number => { let m = 0; for (let i = 1; i < N; i++) { const d = Math.abs(wrap(((a[i] - a[i - 1]) * Math.PI) / 180)) * 180 / Math.PI; if (d > m) m = d; } return m; };
console.log(`w320airtable W.329: far = torso ${PHI_F} (vmax ${F_RATE}, acc ${F_ACC}), near = torso +${PHI_N} (vmax ${N_RATE}, acc ${N_ACC}) deg/kf; far radius curve kf 10..36`);
console.log(`w320airtable: new far arm bearing: max step ${maxStep(PF).toFixed(2)} deg/kf, near ${maxStep(PN).toFixed(2)} deg/kf`);
for (const bar of BARS) {
  const bi = BARS.indexOf(bar);
  const row: string[] = [];
  for (const i of [0, 4, 8, 12, 16, 24, 32, 40, 44]) {
    const oldB = (curB[bi][1][i] * 180) / Math.PI, tb = (torsoB[bi][i] * 180) / Math.PI;
    row.push(`kf${i}: old ${oldB.toFixed(0)} -> ${PF[i].toFixed(0)} (torso ${tb.toFixed(0)})`);
  }
  console.log(`bar ${bar} far: ${row.join(' | ')}`);
  const rowN: string[] = [];
  for (const i of [0, 8, 16, 24, 32, 44]) {
    const oldB = (curB[bi][0][i] * 180) / Math.PI;
    rowN.push(`kf${i}: old ${oldB.toFixed(0)} -> ${PN[i].toFixed(0)}`);
  }
  console.log(`bar ${bar} near: ${rowN.join(' | ')}`);
}
if (process.argv.includes('--write')) {
  let s = readFileSync('src/rig.ts', 'utf8');
  const rep = (name: string, arr: string) => {
    const tag = `const ${name} = [`;
    const a = s.indexOf(tag);
    if (a < 0) throw new Error(`no ${name}`);
    const b = s.indexOf('];', a);
    s = s.slice(0, a) + `const ${name} = ${arr};` + s.slice(b + 2);
  };
  // W.328: near radius bump kf 38..42 (+0.036 peak at kf 40): the W.291 RN dip
  // there pulls the hands to 0.290 m at f392 (airlegcheck wants >= 0.30).
  for (let i = 38; i <= 42; i++) RN[i] += 0.036 * (1 - Math.abs(i - 40) / 2.5);
  // W.329: near radius bump kf 18..30 (+0.03 peak at kf 24): widens the hand gap
  // where the far's under-sweep passes the near's direction.
  for (let i = 18; i <= 30; i++) RN[i] += 0.03 * (1 - Math.abs(i - 24) / 6);
  // W.329: far radius curve kf 10..36, piecewise linear with |slope| <= 0.0125/kf
  // (elbow bend steps <= ~5 deg/frame: no elbow pop): 0.580 at kf 10 down to
  // 0.440 at kf 24 (the fold that keeps the hands >= 0.12 m apart at the
  // under-sweep crossing), back to 0.515 at kf 30 (far elbow bend 112 deg >= 110
  // at f382), then to the W.291 key RF0[36] = 0.530; the W.291 rows before kf 10
  // and from kf 36 on are kept.
  {
    const kA = 10, kB = 24, kC = 30, kD = 36;
    const rA = RF[kA], rB = 0.44, rC = 0.515, rD = RF[kD];
    for (let i = kA + 1; i < kD; i++) {
      if (i <= kB) RF[i] = rA + ((rB - rA) * (i - kA)) / (kB - kA);
      else if (i <= kC) RF[i] = rB + ((rC - rB) * (i - kB)) / (kC - kB);
      else RF[i] = rC + ((rD - rC) * (i - kC)) / (kD - kC);
    }
  }
  const PNn = norm(PN), PFn = norm(PF);
  rep('W291_RN', fmt(RN, 4)); rep('W291_PN', fmt(PNn)); rep('W291_RF', fmt(RF, 4)); rep('W291_PF', fmt(PFn));
  writeFileSync('src/rig.ts', s);
  console.log('w320airtable: wrote W291_RN/PN/RF/PF into src/rig.ts');
}
