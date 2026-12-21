// w277-c pass 11: the head's drawn path through the pole stage (bare 60 Hz
// rows, the same rows as the other gates). Fails on: a head-centre step above
// 0.05 m/frame (the head's offset from the chest: the body itself swings), more
// than 2 depth sign changes, or a depth sign change while an arm covers more
// than 0.03 m of the head disc.
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig, resetDrawLimit, headTarget } from '../src/rig';
const DT = 1 / 240;
const CAP = (tp: number): number => { const smc = (u: number) => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); }; return 0.05 + 0.10 * (smc((tp - 0.86) / 0.06) - smc((tp - 0.98) / 0.02)); };
const armsCov = (head: any, j: any) => {
  const cov = (sh: any, el: any, ha: any) => {
    let L = 0;
    for (const [a, b, r0, r1] of [[sh, el, 0.062, 0.048], [el, ha, 0.045, 0.03]] as any[]) {
      const n = 60;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const px = a.x + (b.x - a.x) * u, py = a.y + (b.y - a.y) * u;
        if (Math.hypot(px - head.x, py - head.y) < 0.112 + (r0 + (r1 - r0) * u)) L += Math.hypot(b.x - a.x, b.y - a.y) / n;
      }
    }
    return L;
  };
  return Math.max(cov(j.shoulderN, j.elbowN, j.handN), cov(j.shoulderF, j.elbowF, j.handF));
};
const run = (label: string) => {
  resetDrawLimit();
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, lastTick = -1;
  type Row = { tp: number; ox: number; oy: number; d: number; cov: number; wx: number; wy: number; tx: number; ty: number };
  const rows: Row[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(DT);
    const f: Frame = sim.frame();
    if (sim.stage === 'air' || sim.stage === 'done' || sim.stage === 'land') break;
    const rig = buildRig(f);
    if (sim.stage !== 'pole') continue;
    const tk = Math.floor(f.time * 60 + 1e-6);
    if (tk === lastTick) continue;
    lastTick = tk;
    const j = rig.j as any;
    const sg = rig.front >= 0 ? 1 : -1;
    const ox = j.head.x - j.chest.x, oy = j.head.y - j.chest.y;
    const tg = headTarget();
    rows.push({ tp: f.phaseTime, ox, oy, d: (ox * rig.fwd.x + oy * rig.fwd.y) * sg, cov: armsCov(j.head, j), wx: j.head.x, wy: j.head.y, tx: tg.x - j.chest.x, ty: tg.y - j.chest.y });
  }
  let maxStep = 0, atTp = 0, maxW = 0, atW = 0, maxFrac = 0, atF = 0, badSteps = 0;
  for (let i = 1; i < rows.length; i++) {
    const s = Math.hypot(rows[i].ox - rows[i - 1].ox, rows[i].oy - rows[i - 1].oy);
    if (s > maxStep) { maxStep = s; atTp = rows[i].tp; }
    const fr = s / CAP(rows[i].tp); if (fr > maxFrac) { maxFrac = fr; atF = rows[i].tp; } if (fr > 1) badSteps++;
    const w = Math.hypot(rows[i].wx - rows[i - 1].wx, rows[i].wy - rows[i - 1].wy);
    if (w > maxW) { maxW = w; atW = rows[i].tp; }
  }
  let changes = 0, badCov = 0, badList: string[] = [];
  let prevS = Math.sign(rows[0].d);
  for (let i = 1; i < rows.length; i++) {
    const s = Math.sign(rows[i].d);
    if (s !== 0 && s !== prevS) {
      changes++;
      const cov = Math.max(rows[i - 1].cov, rows[i].cov);
      if (cov > 0.03) { badCov++; badList.push(`${rows[i].tp.toFixed(3)}(cov ${cov.toFixed(3)})`); }
      prevS = s;
    }
  }
  if (process.argv.includes('--table')) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const stp = i ? Math.hypot(r.ox - rows[i - 1].ox, r.oy - rows[i - 1].oy) : 0;
      console.log(`H ${r.tp.toFixed(4)} off ${r.ox.toFixed(3)} ${r.oy.toFixed(3)} |off| ${Math.hypot(r.ox, r.oy).toFixed(3)} depth ${r.d.toFixed(3)} cov ${r.cov.toFixed(3)} step ${stp.toFixed(4)} cap ${CAP(r.tp).toFixed(3)} frac ${(stp / CAP(r.tp)).toFixed(2)} tgt ${r.tx.toFixed(3)} ${r.ty.toFixed(3)}`);
    }
  }
  const okStep = badSteps === 0;
  const okCh = changes <= 2 && badCov === 0;
  console.log(`HEADHOP ${label}: 60 Hz frames ${rows.length}; max head-centre step (off the chest) ${maxStep.toFixed(4)} m at pole ${atTp.toFixed(3)}; worst step / local cap ${maxFrac.toFixed(2)} at ${atF.toFixed(3)}; steps over the local cap ${badSteps}; world step max ${maxW.toFixed(3)} m at ${atW.toFixed(3)} (the body's swing); depth sign changes ${changes} (want <= 2); sign changes under arm coverage > 0.03 m: ${badCov} ${badList.join(', ')}`);
  return okStep && okCh;
};
const ok = run('after');
if (process.argv.includes('--before')) run('before');
console.log(ok ? '=== HEADHOP PASS' : '=== HEADHOP FAIL');
process.exit(ok ? 0 : 1);
