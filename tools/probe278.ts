// W.279 probe: per-stage per-joint max drawn step at 60 Hz through the game's
// own chain (readVault), plus the worst run frames and limb snap detail.
//   npx tsx tools/probe278.ts
// env: DUMP=f0-f1 prints one row per drawn frame in that range.
import { readVault } from './w178glitch';
import type { Joints } from '../src/rig';

const rows = readVault();
const KEYS: (keyof Joints)[] = [
  'pelvis', 'chest', 'neck', 'head',
  'shoulderN', 'shoulderF', 'elbowN', 'elbowF', 'handN', 'handF',
  'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF',
];
const stages = ['run', 'pole', 'air', 'land'];
for (const st of stages) {
  const m: Record<string, { v: number; f: number; t: number }> = {};
  for (const k of KEYS) m[k] = { v: 0, f: -1, t: 0 };
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].stage !== st || rows[i - 1].stage !== st) continue;
    for (const k of KEYS) {
      const a = rows[i - 1].j[k];
      const b = rows[i].j[k];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > m[k].v) m[k] = { v: d, f: rows[i].frame, t: rows[i].time };
    }
  }
  console.log(`\n=== ${st.toUpperCase()} max drawn joint step (60 Hz, m/frame) ===`);
  console.log(KEYS.map((k) => `${k} ${m[k].v.toFixed(3)} @f${m[k].f} t${m[k].t.toFixed(2)}`).join('\n'));
}

const run = rows.filter((r) => r.stage === 'run');
console.log('\n=== RUN worst steps for knee/toe/ankle (top 12 each) ===');
for (const k of ['kneeN', 'kneeF', 'toeN', 'toeF', 'ankleN', 'ankleF'] as const) {
  const list: { d: number; f: number; t: number; j: number; rel: number }[] = [];
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1].j[k];
    const b = run[i].j[k];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const pdx = run[i].j.pelvis.x - run[i - 1].j.pelvis.x;
    const pdy = run[i].j.pelvis.y - run[i - 1].j.pelvis.y;
    const rel = Math.hypot(b.x - a.x - pdx, b.y - a.y - pdy);
    list.push({ d, f: run[i].frame, t: run[i].time, j: i, rel });
  }
  list.sort((a, b) => b.d - a.d);
  console.log(k + ': ' + list.slice(0, 12).map((x) => `f${x.f} t${x.t.toFixed(2)} ${x.d.toFixed(3)} (rel ${x.rel.toFixed(3)})`).join(' | '));
  const med = [...list].sort((a, b) => a.d - b.d);
  console.log(`   median ${med[Math.floor(med.length / 2)].d.toFixed(3)}, ratio worst/median ${(list[0].d / med[Math.floor(med.length / 2)].d).toFixed(2)}`);
}

const dump = process.env.DUMP;
if (dump) {
  const [a0, a1] = dump.split('-').map(Number);
  console.log('\n=== DUMP ===');
  for (const r of rows) {
    if (r.frame < a0 || r.frame > a1) continue;
    const j = r.j;
    const prev = rows[r.frame - 1];
    const d = (k: keyof Joints): string => {
      if (!prev) return '0.000';
      return Math.hypot(j[k].x - prev.j[k].x, j[k].y - prev.j[k].y).toFixed(3);
    };
    console.log(
      `f${r.frame} ${r.stage} t${r.time.toFixed(3)} ped(${j.pelvis.x.toFixed(2)},${j.pelvis.y.toFixed(2)})` +
      ` hipN(${j.hipN.x.toFixed(2)},${j.hipN.y.toFixed(2)}) kN(${j.kneeN.x.toFixed(2)},${j.kneeN.y.toFixed(2)}) aN(${j.ankleN.x.toFixed(2)},${j.ankleN.y.toFixed(2)}) toeN(${j.toeN.x.toFixed(2)},${j.toeN.y.toFixed(2)})` +
      ` | hipF(${j.hipF.x.toFixed(2)},${j.hipF.y.toFixed(2)}) kF(${j.kneeF.x.toFixed(2)},${j.kneeF.y.toFixed(2)}) aF(${j.ankleF.x.toFixed(2)},${j.ankleF.y.toFixed(2)}) toeF(${j.toeF.x.toFixed(2)},${j.toeF.y.toFixed(2)})` +
      ` | step kN ${d('kneeN')} kF ${d('kneeF')} tN ${d('toeN')} tF ${d('toeF')}`
    );
  }
}
