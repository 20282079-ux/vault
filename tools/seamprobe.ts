import { VaultSim } from '../src/sim';

const sim = new VaultSim();
sim.reset();
type Row = { t: number; stage: string; st: number; rx: number; ry: number; cx: number; cy: number; a: number };
const rows: Row[] = [];
const dt = 1 / 60;
let guard = 0;
while (sim.time < 14 && guard++ < 5000) {
  const f = sim.frame();
  rows.push({ t: sim.time, stage: sim.stage, st: sim.stageTime, rx: f.root.x, ry: f.root.y, cx: sim.cm.x, cy: sim.cm.y, a: Math.atan2(f.up.x, f.up.y) });
  sim.step(dt);
  if (sim.stage === 'done') break;
}
const seams: number[] = [];
for (let i = 1; i < rows.length; i++) if (rows[i].stage !== rows[i - 1].stage) seams.push(i);
console.log('frames', rows.length, 'seams:', seams.map((i) => `${rows[i].stage}@${rows[i].t.toFixed(2)}`).join(', '));
const pick = (i: number, k: keyof Row) => rows[i][k] as number;
const d = (i: number, k: keyof Row) => pick(i, k) - pick(i - 1, k);
const ang = (a: number, b: number) => { let x = a - b; while (x > Math.PI) x -= 2 * Math.PI; while (x < -Math.PI) x += 2 * Math.PI; return x; };
const show = (i: number) => {
  const r = rows[i];
  console.log(`#${i} ${r.stage}@${r.st.toFixed(2)} t=${r.t.toFixed(3)} root=(${r.rx.toFixed(3)},${r.ry.toFixed(3)}) cm=(${r.cx.toFixed(3)},${r.cy.toFixed(3)}) droot=(${d(i, 'rx').toFixed(4)},${d(i, 'ry').toFixed(4)}) dcm=(${d(i, 'cx').toFixed(4)},${d(i, 'cy').toFixed(4)}) dang=${(ang(r.a, rows[i - 1].a) * 180 / Math.PI).toFixed(2)}`);
};
for (const s of seams) {
  console.log(`\n=== seam -> ${rows[s].stage} (stageTime resets) ===`);
  for (let i = Math.max(1, s - 2); i <= Math.min(rows.length - 1, s + 10); i++) show(i);
}
const second = (i: number) => Math.hypot(d(i, 'rx') - d(i - 1, 'rx'), d(i, 'ry') - d(i - 1, 'ry'));
const med = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
console.log('\n=== root-velocity jumps (2nd diff) above 4x local median ===');
for (let i = 3; i < rows.length - 3; i++) {
  const local = med([second(i - 3), second(i - 2), second(i - 1), second(i + 1), second(i + 2)]) + 1e-6;
  if (second(i) > 4 * local && second(i) > 2e-3) console.log(`frame #${i} ${rows[i].stage}@${rows[i].st.toFixed(2)} t=${rows[i].t.toFixed(2)} jump=${second(i).toFixed(4)} local=${local.toFixed(4)}`);
}
