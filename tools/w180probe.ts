// W.180 probe: the drawn length of every bone over the whole vault.
//   npx tsx tools/w180probe.ts
import { readVault } from './w178glitch';
import type { Joints } from '../src/rig';

const PAIRS: [keyof Joints, keyof Joints][] = [
  ['pelvis', 'chest'],
  ['chest', 'neck'],
  ['neck', 'head'],
  ['chest', 'shoulderN'],
  ['chest', 'shoulderF'],
  ['pelvis', 'hipN'],
  ['pelvis', 'hipF'],
  ['shoulderN', 'elbowN'],
  ['shoulderF', 'elbowF'],
  ['elbowN', 'handN'],
  ['elbowF', 'handF'],
  ['hipN', 'kneeN'],
  ['hipF', 'kneeF'],
  ['kneeN', 'ankleN'],
  ['kneeF', 'ankleF'],
  ['ankleN', 'toeN'],
  ['ankleF', 'toeF'],
];

const rows = readVault();
for (const [a, b] of PAIRS) {
  const ls = rows.map((r) => Math.hypot(r.j[a].x - r.j[b].x, r.j[a].y - r.j[b].y)).sort((x, y) => x - y);
  const med = ls[ls.length >> 1];
  const byStage = new Map<string, number[]>();
  for (const r of rows) {
    const l = Math.hypot(r.j[a].x - r.j[b].x, r.j[a].y - r.j[b].y);
    const arr = byStage.get(r.stage) ?? [];
    arr.push(l);
    byStage.set(r.stage, arr);
  }
  const st = [...byStage.entries()]
    .map(([s, xs]) => `${s} ${(xs.reduce((n, x) => n + x, 0) / xs.length).toFixed(3)}`)
    .join('  ');
  console.log(`${`${String(a)}-${String(b)}`.padEnd(20)} median ${med.toFixed(3)}  min ${ls[0].toFixed(3)}  max ${ls[ls.length - 1].toFixed(3)}  | ${st}`);
}
