// W.470 base/compare probe: per-stage max steps (shoulder/elbow/hand, m) and pole->air step; -b = W.464 (solver off)
import { C, VaultSim, type Vec, type Frame } from '../src/sim';
import { buildRig, setW469 } from '../src/rig';
const dirOf = (a: Vec, b: Vec): Vec => { const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
const args = process.argv.slice(2);
setW469(!args.includes('-b'));
const bars = args.filter((a) => !a.startsWith('-')).map(Number);
if (!bars.length) bars.push(4.6, 4.9, 5.5, 6.0);
for (const bar of bars) {
  C.BAR_H = bar;
  const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swing = false, turn = false, k = 0; let prev: any = undefined; let prevJ: any = undefined; let prevStage = '';
  const st: any = {};
  const mk = () => ({ s: 0, e: 0, h: 0, t: 0, st: 0, et: 0, ht: 0 });
  let trans: any = { s: 0, e: 0, h: 0 };
  while (sim.time < 18) {
    if (sim.stage === 'pole') { if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); } if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); } }
    sim.step(1 / 240); k++;
    if (sim.stage === 'done') break;
    if (k % 4 !== 0) continue;
    const f: Frame = sim.frame();
    if (f.stage === 'land' && f.phaseTime > 1.10) break;
    if (f.stage === 'run') { prev = undefined; prevJ = undefined; continue; }
    const rig = buildRig(f, prev ? { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df } : undefined);
    const j = rig.j;
    prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
    if (prevJ) {
      const d = (a: keyof typeof j, b: keyof typeof j) => Math.hypot((j as any)[a].x - prevJ[a].x, (j as any)[a].y - prevJ[a].y);
      const sN = Math.hypot(j.shoulderN.x - prevJ.shoulderN.x, j.shoulderN.y - prevJ.shoulderN.y);
      const sF = Math.hypot(j.shoulderF.x - prevJ.shoulderF.x, j.shoulderF.y - prevJ.shoulderF.y);
      const eN = d('elbowN', 'elbowN'), eF = d('elbowF', 'elbowF'), hN = d('handN', 'handN'), hF = d('handF', 'handF');
      const s = Math.max(sN, sF), e = Math.max(eN, eF), h = Math.max(hN, hF);
      if (f.stage === 'air' && prevStage === 'pole') trans = { s, e, h };
      const key = f.stage === 'air' && prevStage === 'pole' ? 'air0' : f.stage;
      if (!st[key]) st[key] = mk();
      const x = st[key];
      if (s > x.s) { x.s = s; x.st = f.phaseTime; } if (e > x.e) { x.e = e; x.et = f.phaseTime; } if (h > x.h) { x.h = h; x.ht = f.phaseTime; }
    }
    prevJ = j; prevStage = f.stage;
  }
  const g = (x: any) => x ? `s${x.s.toFixed(3)}@${x.st.toFixed(2)} e${x.e.toFixed(3)}@${x.et.toFixed(2)} h${x.h.toFixed(3)}@${x.ht.toFixed(2)}` : '-';
  console.log(`bar ${bar} ${setOf(args)}: pole ${g(st.pole)} | air0 ${g(st.air0)} | air ${g(st.air)} | land ${g(st.land)}`);
}
function setOf(a: string[]) { return a.includes('-b') ? 'W464' : 'W469'; }
