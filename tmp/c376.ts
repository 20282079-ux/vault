import { readVault } from '../tools/w178glitch';
const deg = (r: number) => (r * 180) / Math.PI;
const wrap = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
for (const bar of [5.5, 6.0]) {
  const rows = readVault(bar).filter((r) => r.frame >= 330 && r.frame <= 365);
  console.log(`C376 ${bar}`);
  let p: any = null;
  for (const r of rows) {
    const j: any = (r as any).j, f: any = (r as any).f;
    if (f.stage !== 'pole') continue;
    const sh = j.shoulderF, el = j.elbowF, ha = j.handF, ch = j.chest;
    const chord = Math.hypot(ha.x - sh.x, ha.y - sh.y);
    const ang = deg(Math.acos(Math.max(-1, Math.min(1, ((el.x - sh.x) * (ha.x - el.x) + (el.y - sh.y) * (ha.y - el.y)) / (Math.hypot(el.x - sh.x, el.y - sh.y) * Math.hypot(ha.x - el.x, ha.y - el.y) || 1)))));
    const azs = Math.atan2(sh.y - ch.y, sh.x - ch.x), aze = Math.atan2(el.y - sh.y, el.x - sh.x);
    const att = Math.hypot(sh.x - ch.x, sh.y - ch.y);
    let st = '';
    if (p) {
      const dsh = Math.hypot(sh.x - p.sh.x, sh.y - p.sh.y), del = Math.hypot(el.x - p.el.x, el.y - p.el.y);
      st = ` shStep ${dsh.toFixed(3)} elStep ${del.toFixed(3)} shAzTurn ${deg(Math.abs(wrap(azs - p.azs))).toFixed(1)} elTurn ${deg(Math.abs(wrap(aze - p.aze))).toFixed(1)} angTurn ${(ang - p.ang).toFixed(1)}`;
    }
    console.log(`f${r.frame} t${f.phaseTime.toFixed(3)} att ${att.toFixed(3)} chord ${chord.toFixed(4)} ang ${ang.toFixed(1)}${st}`);
    p = { sh: { x: sh.x, y: sh.y }, el: { x: el.x, y: el.y }, azs, aze, ang };
  }
}
