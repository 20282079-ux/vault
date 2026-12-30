import { readVault } from '../tools/w178glitch';
import { poleHang } from '../src/rig';
for (const bar of [4.6, 4.9, 5.5, 6.0]) {
  const rows = readVault(bar).filter((r) => r.frame >= 330 && r.frame <= 365);
  let line = '';
  for (const r of rows) {
    const f: any = (r as any).f;
    if (f.stage !== 'pole') continue;
    const h = poleHang(f);
    if (!h) continue;
    const d = Math.hypot(h.chest.x - f.handTop.x, h.chest.y - f.handTop.y);
    line += `f${r.frame}:${d.toFixed(3)} `;
  }
  console.log(`C372 ${bar} ${line}`);
}
