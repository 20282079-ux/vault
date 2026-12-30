import { readVault } from '../tools/w178glitch';
import { poleHang } from '../src/rig';
import { polePath, polePointOn } from '../src/pole';
import { C } from '../src/sim';
for (const bar of [5.5, 6.0]) {
  const rows = readVault(bar).filter((r) => r.frame >= 330 && r.frame <= 365);
  let p: any = null, mx = 0, mf = '';
  console.log(`C374 ${bar}`);
  for (const r of rows) {
    const f: any = (r as any).f;
    if (f.stage !== 'pole') continue;
    const h = poleHang(f);
    if (!h) continue;
    const path = polePath(f.tip, f.handTop, f.bend, 4096);
    const HL = f.phaseTime > 0.85 ? polePointOn(path, 1 - C.GRIP_GAP / path.len) : f.handLow;
    const mxp = (f.handTop.x + HL.x) / 2, myp = (f.handTop.y + HL.y) / 2;
    const hx = f.handTop.x - mxp, hy = f.handTop.y - myp;
    const half = Math.hypot(hx, hy) || 1;
    const perp = (h.chest.x - mxp) * (-hy / half) + (h.chest.y - myp) * (hx / half);
    const d = Math.hypot(h.chest.x - f.handTop.x, h.chest.y - f.handTop.y);
    let st = '';
    if (p) { const s = Math.hypot(h.chest.x - p.x, h.chest.y - p.y); st = ` dchest ${s.toFixed(3)}`; if (s > mx) { mx = s; mf = `f${r.frame}`; } }
    console.log(`f${r.frame} t${f.phaseTime.toFixed(3)} perp ${perp.toFixed(3)} chestand ${d.toFixed(3)} chest ${h.chest.x.toFixed(3)},${h.chest.y.toFixed(3)}${st}`);
    p = { x: h.chest.x, y: h.chest.y };
  }
  console.log(`C374MAX ${bar} ${mx.toFixed(3)} ${mf}`);
}
