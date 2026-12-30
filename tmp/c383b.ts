import { readVault } from '../tools/w178glitch';
import { buildRig } from '../src/rig';
import { C } from '../src/sim';
const deg = (r: number) => (r * 180) / Math.PI;
const wrap = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
// W270_TOR table values from rig.ts
import { readFileSync } from 'fs';
const src = readFileSync(new URL('../src/rig.ts', import.meta.url), 'utf8');
const m = src.match(/const W270_TOR: readonly number\[\] = \[([^\]]+)\]/)!;
const TOR = m[1].split(',').map((x) => Number(x));
const SEAMT = Number(src.match(/const AIR_ROW_SEAM_T\s*=\s*([-\d.]+)/)![1]);
const sm = (z: number) => { z = Math.max(0, Math.min(1, z)); return z * z * (3 - 2 * z); };
const tag = process.argv[2] ?? 'X';
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  C.BAR_H = bar;
  const rows: any[] = readVault(bar) as any;
  console.log(`C383B ${tag} BAR ${bar}`);
  let pT = NaN;
  for (const r of rows) {
    if (r.stage !== 'air' || r.frame < 348 || r.frame > 390) continue;
    const j = r.j;
    const trunk = deg(Math.atan2(j.chest.y - j.pelvis.y, j.chest.x - j.pelvis.x));
    const fr = 454 - 60 * (SEAMT - r.stageTime);
    const tf = Math.max(0, Math.min(100, fr - 354));
    const t0 = Math.min(100, Math.floor(tf)), t1 = Math.min(100, t0 + 1);
    const tor = TOR[t0] + (TOR[t1] - TOR[t0]) * (tf - t0);
    const preW = sm((fr - 354) / 12);
    const bare = buildRig(r.f) as any;
    const raw = deg(Math.atan2(bare.j.chest.y - bare.j.pelvis.y, bare.j.chest.x - bare.j.pelvis.x));
    let rawU = raw; while (rawU - tor > 180) rawU -= 360; while (rawU - tor < -180) rawU += 360;
    const tilt = trunk - rawU;
    const step = Number.isFinite(pT) ? wrap((trunk - pT) * Math.PI / 180) * 180 / Math.PI : 0;
    console.log(`C383B ${tag} ${bar} f${r.frame} tp${r.stageTime.toFixed(4)} fr${fr.toFixed(2)} preW ${preW.toFixed(3)} raw ${rawU.toFixed(2)} torT ${tor.toFixed(2)} tilt ${tilt.toFixed(2)} trunk ${trunk.toFixed(2)} dTrunk ${step.toFixed(2)} | bareTilt ${deg(bare.airTilt ?? 0).toFixed(2)}`);
    pT = trunk;
  }
}
