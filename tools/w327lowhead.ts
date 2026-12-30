// W.327: the LOW HEAD at the invert. Slide the pole head plan's reach-circle
// angle psi (chest-relative offset) EARLIER: a raised-cosine angle bump about
// tc so the head is at the straight-down reach (-0.07, -0.395) through the
// invert (0.66..0.78) instead of at 0.955. Radius = the table's own d (0.401).
// Base = the committed src/headkeys.ts (W.317 plan + the W.326 0.955 release
// bump, untouched: the bump window ends before t 0.955 - hw).
//   tsx tools/w327lowhead.ts [--write] [--A=52] [--t1=0.45] [--t2=0.70] [--t3=0.80] [--t4=0.945]
// (committed W.327 result: A 52, t1 0.45, t2 0.70, t3 0.80, t4 0.945; base = tmp/headkeys_w326_committed.ts)
import { readFileSync, writeFileSync } from 'node:fs';
const arg = (n: string, d: number): number => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? Number(a.split('=')[1]) : d; };
const A = arg('A', 52), T1 = arg('t1', 0.45), T2 = arg('t2', 0.70), T3 = arg('t3', 0.80), T4 = arg('t4', 0.945);
// trapezoid in pole time: 0 before T1, linear up T1..T2, hold T2..T3, linear down
// T3..T4 (0 before 0.585 so the crown never dips; fully down by 0.745; the
// slew 52 deg / 0.16 s = 0.039 m/frame at 60 Hz, under the 0.05 headhop cap).
const prof = (t: number): number => {
  if (t <= T1 || t >= T4) return 0;
  if (t < T2) return (t - T1) / (T2 - T1);
  if (t <= T3) return 1;
  return (T4 - t) / (T4 - T3);
};
const src = readFileSync('src/headkeys.ts', 'utf8');
const rows: [number, number, number][] = [];
for (const m of src.matchAll(/^\s*\[([-\d.]+), ([-\d.]+), ([-\d.]+)\],\s*$/gm)) rows.push([+m[1], +m[2], +m[3]]);
const out = rows.map(([t, ox, oy]) => {
  const d = Math.hypot(ox, oy);
  // unwrap psi continuously: the circle slides from ~+177 deg at 0.50 up to
  // the down-left pose; atan2 is continuous here (no +-180 crossing in range)
  let psi = Math.atan2(oy, ox) * 180 / Math.PI;
  if (t > 0.44 && psi < 0 && psi > -170) psi += 360;
  const npsi = (psi + A * prof(t)) * Math.PI / 180;
  return [t, d * Math.cos(npsi), d * Math.sin(npsi)] as [number, number, number];
});
let ms = 0, at = 0, mrate = 0, atr = 0;
for (let i = 1; i < out.length; i++) {
  const s = Math.hypot(out[i][1] - out[i - 1][1], out[i][2] - out[i - 1][2]);
  if (s > ms) { ms = s; at = out[i][0]; }
  const r = s / (out[i][0] - out[i - 1][0]) * (1 / 60);
  if (r > mrate && out[i][0] > 0.45 && out[i][0] < 0.96) { mrate = r; atr = out[i][0]; }
}
console.log(`w327lowhead: ${out.length} keys, A ${A} t1 ${T1} t2 ${T2} t3 ${T3} t4 ${T4}: max offset step ${ms.toFixed(4)} m/row at t ${at.toFixed(3)}; max 60Hz step ${mrate.toFixed(4)} m/frame at t ${atr.toFixed(3)}`);
const atT = (t: number) => { const k = out.reduce((b, r) => Math.abs(r[0] - t) < Math.abs(b[0] - t) ? r : b, out[0]); return `t ${k[0].toFixed(3)}: (${k[1].toFixed(3)}, ${k[2].toFixed(3)}) d ${Math.hypot(k[1], k[2]).toFixed(3)} psi ${(Math.atan2(k[2], k[1]) * 180 / Math.PI).toFixed(1)}`; };
for (const t of [0.60, 0.66, 0.70, 0.76, 0.86, 0.955]) console.log('  ' + atT(t));
if (process.argv.includes('--write')) {
  const head = src.slice(0, src.indexOf('export const HEAD_KEYS_AUTHORED'));
  const body = out.map((k) => `  [${k[0].toFixed(6)}, ${k[1].toFixed(6)}, ${k[2].toFixed(6)}],`).join('\n');
  writeFileSync('src/headkeys.ts', `${head}export const HEAD_KEYS_AUTHORED: [number, number, number][] = [\n${body}\n];\n`);
  console.log('w327lowhead: wrote src/headkeys.ts');
}
