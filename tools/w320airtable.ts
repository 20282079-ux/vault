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
// the arms run on their OWN sides of the body axis (the head sits on the axis):
// the far arm PHI_F off the torso axis on the far (upper) side, the near arm
// PHI_N off on the near side; the radius breathes so the elbow is never frozen
// (airshape: no elbow hold > 0.15 s) and stays inside the arm's bend range.
const argDeg = (name: string, dflt: number): number => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? Number(a.split('=')[1]) : dflt; };
const PHI_F = argDeg('phif', -40), PHI_N = argDeg('phin', 40), RF0 = argDeg('rf', 0.555), RN0 = argDeg('rn', 0.555), RAMP = argDeg('ramp', 0.03);
// The table starts on the POLE RELEASE hand bearings (the W.291 reference: near
// -155.11, far -162.16 deg: the W.291 seam walk's zero point) and eases into the
// body-line rule over kf 2..24 (0.05..0.64 s), so the release hand-over stays
// inside the drawn air guard (no 0.25 m hand step, no upper-arm pop).
const SEAM_N = -155.11, SEAM_F = -162.16;
const RN: number[] = [], PN: number[] = [], RF: number[] = [], PF: number[] = [];
for (let i = 0; i < N; i++) {
  const f = sm[i];
  const br = Math.cos(((i - 2) / 18) * 2 * Math.PI); // breathe over 18 kf (0.48 s)
  const u = Math.max(0, Math.min(1, (i - 2) / 22));
  const blend = u * u * (3 - 2 * u);
  const e0 = Math.max(0, 1 - i / 6);
  const rF = RF0 + RAMP * br + (0.598 - RF0 - RAMP * br) * e0;
  const rN = RN0 - RAMP * br + (0.598 - RN0 + RAMP * br) * e0;
  RF.push(rF); RN.push(rN);
  const tF = ((wrap(f + (PHI_F * Math.PI) / 180) * 180) / Math.PI), tN = ((wrap(f + (PHI_N * Math.PI) / 180) * 180) / Math.PI);
  PF.push(((SEAM_F + wrap(((tF - SEAM_F) * Math.PI) / 180) * blend * 180) / Math.PI + 540) % 360 - 180);
  PN.push(((SEAM_N + wrap(((tN - SEAM_N) * Math.PI) / 180) * blend * 180) / Math.PI + 540) % 360 - 180);
}
const fmt = (a: number[]) => `[${a.map((x) => x.toFixed(2)).join(', ')}]`;
const maxStep = (a: number[], ang = true): number => { let m = 0; for (let i = 1; i < N; i++) { const d = ang ? Math.abs(wrap(((a[i] - a[i - 1]) * Math.PI) / 180)) * 180 / Math.PI : Math.abs(a[i] - a[i - 1]); if (d > m) m = d; } return m; };
console.log(`w320airtable: kf  note: 1 kf = 1.6 air frames; airarmcheck upper arm <= 13 deg/frame = 8.1 deg/kf`);
console.log(`w320airtable: new far arm bearing: max step ${maxStep(PF).toFixed(2)} deg/kf, near ${maxStep(PN).toFixed(2)} deg/kf`);
for (const bar of BARS) {
  const bi = BARS.indexOf(bar);
  const row: string[] = [];
  for (const i of [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44]) {
    const oldB = (curB[bi][1][i] * 180) / Math.PI, tb = (torsoB[bi][i] * 180) / Math.PI;
    row.push(`kf${i}: far ${oldB.toFixed(0)}(r ${curR[bi][1][i].toFixed(2)}) -> ${PF[i].toFixed(0)} torso ${tb.toFixed(0)}`);
  }
  console.log(`bar ${bar} ${row.join(' | ')}`);
}
if (process.argv.includes('--write')) {
  let s = readFileSync('src/rig.ts', 'utf8');
  const rep = (name: string, arr: string) => {
    const re = new RegExp(`const ${name} = \\[[^\\]]*\\];`);
    if (!re.test(s)) throw new Error(`no ${name}`);
    s = s.replace(re, `const ${name} = ${arr};`);
  };
  rep('W291_RN', fmt(RN)); rep('W291_PN', fmt(PN)); rep('W291_RF', fmt(RF)); rep('W291_PF', fmt(PF));
  writeFileSync('src/rig.ts', s);
  console.log('w320airtable: wrote W291_RN/PN/RF/PF into src/rig.ts');
}
