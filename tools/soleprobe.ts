// W.119q: the drawn shoe's sole and foot skin against the live foam, 240 Hz.
import { C, VaultSim, SHOE_SOLE } from '../src/sim';
import { buildRig } from '../src/rig';
import { landPose, lastAirSeam } from '../src/landpose';

type V = { x: number; y: number };
const sim = new VaultSim();
sim.reset();
sim.runQ = 1;
sim.plantQ = 1;
sim.onStrideCycle = null;
let swing = false, turn = false, prev: any;
const DT = 1 / 240;
while (sim.time < 18) {
  if (sim.stage === 'pole') {
    if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); }
    if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); }
  }
  sim.step(DT);
  if (sim.stage === 'done') break;
  prev = buildRig(sim.frame(), prev).j;
}
const seam = lastAirSeam()!;
const FOOT_R = 0.05;
const HAND_R = 0.048;
for (const tag of ['N', 'F'] as const) {
  const hk = tag === 'N' ? 'handN' : 'handF';
  let low = 9, at = 0, under = 0;
  for (let i = 0; i <= Math.round(0.7 * 240); i++) {
    const t = 0.5 + i / 240;
    const j = landPose(t, seam).joints! as unknown as Record<string, V>;
    const h = j[hk];
    const sk = h.y - HAND_R - seam.padAt(h.x, seam.root.x);
    if (sk < low) { low = sk; at = t; }
    if (sk < 0.001) under++;
  }
  const ed = (t: number): string => { const j = landPose(t, seam).joints! as unknown as Record<string, V>; const sh = j[tag === 'N' ? 'shoulderN' : 'shoulderF'], el = j[tag === 'N' ? 'elbowN' : 'elbowF']; return (Math.atan2(el.y - sh.y, el.x - sh.x) * 180 / Math.PI).toFixed(1); };
  const j12 = landPose(1.2, seam).joints! as unknown as Record<string, V>;
  const hh = Math.hypot(j12[hk].x - j12.head.x, j12[hk].y - j12.head.y);
  const shk = tag === 'N' ? 'shoulderN' : 'shoulderF', elk = tag === 'N' ? 'elbowN' : 'elbowF';
  const a1 = Math.atan2(j12[shk].y - j12[elk].y, j12[shk].x - j12[elk].x), a2 = Math.atan2(j12[hk].y - j12[elk].y, j12[hk].x - j12[elk].x);
  const fold = (Math.abs(Math.atan2(Math.sin(a1 - a2), Math.cos(a1 - a2))) * 180 / Math.PI).toFixed(1);
  console.log(`hand${tag} lowest skin ${low.toFixed(3)} at ${at.toFixed(4)}; frames <0.001: ${under}; elbow dir 1.10/1.15/1.20: ${ed(1.1)} / ${ed(1.15)} / ${ed(1.2)}; rest hand (${j12[hk].x.toFixed(3)}, ${j12[hk].y.toFixed(3)}) fold ${fold} hand-head ${hh.toFixed(3)}`);
}
for (const t of [0.95, 1.05, 1.2]) {
  const j = landPose(t, seam).joints! as unknown as Record<string, V>;
  const dep = Object.keys(j)
    .filter((k) => j[k] && typeof (j[k] as V).x === 'number')
    .map((k) => ({ k, d: j[k].y - seam.padAt(j[k].x, seam.root.x) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 6);
  console.log(`rest ${t.toFixed(2)} deepest: ` + dep.map((q) => `${q.k} ${q.d.toFixed(3)}`).join('  '));
}
console.log('span per hand and hand-to-hand, m');
for (const t of [0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1.05, 1.2]) {
  const j = landPose(t, seam).joints! as unknown as Record<string, V>;
  const sp = (a: string, b: string): number => Math.hypot(j[a].x - j[b].x, j[a].y - j[b].y);
  console.log(`  ${t.toFixed(3)}  near ${sp('shoulderN', 'handN').toFixed(3)}  far ${sp('shoulderF', 'handF').toFixed(3)}  hand-hand ${sp('handN', 'handF').toFixed(3)}`);
}
for (const tag of ['N', 'F'] as const) {
  const ak = tag === 'N' ? 'ankleN' : 'ankleF';
  const tk = tag === 'N' ? 'toeN' : 'toeF';
  const t0 = tag === 'N' ? 0.3 : 0.55;
  let worstSole = 1e9, wt = 0, worstSkin = 1e9, ws = 0, under = 0;
  const rows: string[] = [];
  for (let i = 0; i <= Math.round((1.2 - t0) * 240); i++) {
    const t = t0 + i / 240;
    const j = landPose(t, seam).joints! as unknown as Record<string, V>;
    const a = j[ak], b = j[tk];
    let sole = 1e9, skin = 1e9;
    for (let k = 0; k <= 10; k++) {
      const p = { x: a.x + (b.x - a.x) * (k / 10), y: a.y + (b.y - a.y) * (k / 10) };
      const surf = seam.padAt(p.x, seam.root.x);
      sole = Math.min(sole, p.y - SHOE_SOLE - surf);
      skin = Math.min(skin, p.y - FOOT_R - surf);
    }
    if (sole < worstSole) { worstSole = sole; wt = t; }
    if (skin < worstSkin) { worstSkin = skin; ws = t; }
    if (sole < 0) under++;
    for (const q of [0.55, 0.6, 0.9, 1.2]) if (Math.abs(t - q) < 1e-6 && t >= (tag === 'N' ? 0.55 : 0.55)) rows.push(`  ${t.toFixed(3)}  sole ${sole.toFixed(3)}  skin ${skin.toFixed(3)}`);
  }
  console.log(`${tag}: lowest sole ${worstSole.toFixed(3)} at ${wt.toFixed(3)}; lowest skin ${worstSkin.toFixed(3)} at ${ws.toFixed(3)}; frames ${under} under the foam`);
  console.log(rows.join('\n'));
}
for (const tag of ['N','F'] as const) {
  const sk = tag==='N'?'shoulderN':'shoulderF', ek = tag==='N'?'elbowN':'elbowF';
  let prev=0, worst=0, at=0;
  for (let i=0;i<=Math.round(0.7*240);i++){ const t=0.5+i/240; const j=landPose(t,seam).joints! as any;
    const d=Math.atan2(j[ek].y-j[sk].y,j[ek].x-j[sk].x); if(i>0){let s=Math.abs(d-prev); s=Math.min(s,2*Math.PI-s); s=s*180/Math.PI; if(s>worst){worst=s;at=t;}} prev=d; }
  console.log(`upper${tag} worst step ${worst.toFixed(2)} deg/frame at ${at.toFixed(4)}`);
}
