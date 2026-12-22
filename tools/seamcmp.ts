// W.279 seam compare: high-precision drawn joints for frames 283..287.
import { readVault } from './w178glitch';
import type { Joints } from '../src/rig';
const rows = readVault();
const KEYS: (keyof Joints)[] = [
  'pelvis', 'chest', 'neck', 'head',
  'shoulderN', 'shoulderF', 'elbowN', 'elbowF', 'handN', 'handF',
  'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF',
];
for (const r of rows) {
  if (r.frame < 283 || r.frame > 287) continue;
  console.log(`f${r.frame} ${r.stage} t${r.time.toFixed(6)}`);
  console.log(KEYS.map((k) => `${k}(${r.j[k].x.toFixed(6)},${r.j[k].y.toFixed(6)})`).join(' '));
}
