import { readVault } from '../tools/w178glitch';
const D = 180 / Math.PI;
const wrap = (d: number) => { while (d > 180) d -= 360; while (d < -180) d += 360; return d; };
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  const rows = readVault(bar).filter((r) => r.frame >= 336 && r.frame <= 360);
  let line = '', flips: string[] = [], p: any = null;
  for (const r of rows) {
    const j: any = r.j;
    const offN = wrap(Math.atan2(j.shoulderN.y - j.chest.y, j.shoulderN.x - j.chest.x) * D - Math.atan2(j.handN.y - j.chest.y, j.handN.x - j.chest.x) * D);
    const offF = wrap(Math.atan2(j.shoulderF.y - j.chest.y, j.shoulderF.x - j.chest.x) * D - Math.atan2(j.handF.y - j.chest.y, j.handF.x - j.chest.x) * D);
    const sN = Math.sign(offN), sF = Math.sign(offF);
    line += `f${r.frame}:${r.stage[0]} N${sN >= 0 ? '+' : '-'}${offN.toFixed(0)} F${sF >= 0 ? '+' : '-'}${offF.toFixed(0)} | `;
    if (p) {
      if (sN !== p.sN) flips.push(`N f${r.frame} ${p.sN >= 0 ? '+' : '-'}->${sN >= 0 ? '+' : '-'} (off ${p.offN.toFixed(0)} -> ${offN.toFixed(0)})`);
      if (sF !== p.sF) flips.push(`F f${r.frame} ${p.sF >= 0 ? '+' : '-'}->${sF >= 0 ? '+' : '-'} (off ${p.offF.toFixed(0)} -> ${offF.toFixed(0)})`);
    }
    p = { sN, sF, offN, offF };
  }
  console.log(`SIDE ${bar}\n${line.replace(/ \| /g, '\n')}\nFLIPS ${bar}: ${flips.length ? flips.join(' ; ') : 'none'}`);
}
