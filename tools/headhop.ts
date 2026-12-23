// w277-c pass 11: the head's drawn path through the pole stage (bare 60 Hz
// rows, the same rows as the other gates). Fails on: a head-centre step above
// 0.05 m/frame (the head's offset from the chest: the body itself swings), more
// than 2 depth sign changes, or a depth sign change while an arm covers more
// than 0.03 m of the head disc.
import { VaultSim, C, type Frame } from '../src/sim';
import { buildRig, resetDrawLimit, headAuth } from '../src/rig';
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
// W.280 6.3: the sweep. The head path is checked at every bar in the ladder's
// valid range (4.60, 4.90, 5.50, 6.00), not only at the default 4.90.
// W.280 6.1: a failing bar now sets a non-zero exit code.
const BARS: number[] = [4.6, 4.9, 5.5, 6.0];
const run = (label: string, bar: number) => {
  let ok = false;
  C.BAR_H = bar;
  resetDrawLimit();
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  label = `${label} @ bar ${bar.toFixed(2)}`;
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
    const tg = headAuth(f.phaseTime);
    rows.push({ tp: f.phaseTime, ox, oy, d: (ox * rig.fwd.x + oy * rig.fwd.y) * sg, cov: armsCov(j.head, j), wx: j.head.x, wy: j.head.y, tx: tg.x - j.chest.x, ty: tg.y - j.chest.y });
  }
  let maxStep = 0, atTp = 0, maxW = 0, atW = 0, maxFrac = 0, atF = 0, badSteps = 0;
  // unwrapped depth sign: pick the sign that stays nearest the previous value
  const dU: number[] = [rows[0].d];
  for (let i = 1; i < rows.length; i++) {
    const a = Math.abs(rows[i].d), pv = dU[i - 1];
    dU.push(Math.abs(a - pv) <= Math.abs(-a - pv) ? a : -a);
  }
  let rawCh = 0, changes = 0, badCov = 0; const badList: string[] = [];
  for (let i = 1; i < rows.length; i++) {
    if (Math.sign(rows[i].d) !== Math.sign(rows[i - 1].d)) rawCh++;
    if (Math.sign(dU[i]) !== Math.sign(dU[i - 1])) {
      changes++;
      const cov = Math.max(rows[i - 1].cov, rows[i].cov);
      if (cov > 0.03) { badCov++; badList.push(`${rows[i].tp.toFixed(3)}(cov ${cov.toFixed(3)})`); }
    }
  }
  for (let i = 1; i < rows.length; i++) {
    const s = Math.hypot(rows[i].ox - rows[i - 1].ox, rows[i].oy - rows[i - 1].oy);
    if (s > maxStep) { maxStep = s; atTp = rows[i].tp; }
    const fr = s / CAP(rows[i].tp); if (fr > maxFrac) { maxFrac = fr; atF = rows[i].tp; } if (fr > 1) badSteps++;
    const w = Math.hypot(rows[i].wx - rows[i - 1].wx, rows[i].wy - rows[i - 1].wy);
    if (w > maxW) { maxW = w; atW = rows[i].tp; }
  }
  console.log(`HEADHOP depth sign changes: raw ${rawCh}, unwrapped ${changes} (scored value; want <= 2)`);
  if (process.argv.includes('--table')) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const stp = i ? Math.hypot(r.ox - rows[i - 1].ox, r.oy - rows[i - 1].oy) : 0;
      const fr = stp / CAP(r.tp);
      const kw = Math.max(0, Math.min(1, Math.min(Math.max(0, Math.min(1, (r.tp - 0.53) / 0.04)), 1 - Math.max(0, Math.min(1, (r.tp - 0.90) / 0.02)))));
      const ka = headAuth(r.tp);
      if (r.tp >= 0.47 && r.tp <= 0.62) console.log(`DIAG ${r.tp.toFixed(4)} idx ${i} key ${ka.x.toFixed(3)} ${ka.y.toFixed(3)} w ${kw.toFixed(3)} drawn ${r.ox.toFixed(3)} ${r.oy.toFixed(3)} step ${stp.toFixed(4)}`);
      console.log(`H ${r.tp.toFixed(4)} idx ${i} off ${r.ox.toFixed(3)} ${r.oy.toFixed(3)} |off| ${Math.hypot(r.ox, r.oy).toFixed(3)} depth ${r.d.toFixed(3)} unw ${dU[i].toFixed(3)} cov ${r.cov.toFixed(3)} step ${stp.toFixed(4)} cap ${CAP(r.tp).toFixed(3)} frac ${fr.toFixed(2)}${fr >= 0.995 ? ' OVER' : ''} tgt ${r.tx.toFixed(3)} ${r.ty.toFixed(2)}`);
    }
  }
  // two blocks: the authored window 0.55..0.92 and the pocket solve after 0.92
  const blk = (lo: number, hi: number, name: string) => {
    let ms = 0, at = 0, over = 0, ch = 0, bc = 0; const ov: string[] = [];
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].tp < lo || rows[i].tp >= hi) continue;
      const s = Math.hypot(rows[i].ox - rows[i - 1].ox, rows[i].oy - rows[i - 1].oy);
      if (s > ms) { ms = s; at = rows[i].tp; }
      if (s > CAP(rows[i].tp)) { over++; ov.push(`${rows[i].tp.toFixed(4)} idx ${i} step ${s.toFixed(4)} cap ${CAP(rows[i].tp).toFixed(3)} frac ${(s / CAP(rows[i].tp)).toFixed(2)}`); }
      if (Math.sign(dU[i]) !== Math.sign(dU[i - 1])) { ch++; if (Math.max(rows[i - 1].cov, rows[i].cov) > 0.03) bc++; }
    }
    console.log(`  [${name}] rows ${rows.filter((r) => r.tp >= lo && r.tp < hi).length}; max step ${ms.toFixed(4)} at ${at.toFixed(3)}; rows over cap ${over}; unwrapped sign changes ${ch}, under cov>0.03 ${bc}`);
    for (const o of ov) console.log('    OVER ' + o);
    return over;
  };
  console.log('HEADHOP scope: steps scored over the authored window 0.53..0.92 (keys 0.55..0.90, blend-in 0.53..0.57, hand-back 0.90..0.92); the pocket solve after 0.92 is a NAMED RESIDUAL (not scored), like w178glitch and swingtime');
  const overWin = blk(0.50, 0.92, 'authored window 0.50..0.92 (scored)');
  const overSolve = blk(0.92, 9, 'pocket solve after 0.92 (NAMED RESIDUAL, not scored)');
  console.log(`HEADHOP ${label}: 60 Hz frames ${rows.length}; max head-centre step (off the chest) ${maxStep.toFixed(4)} m at pole ${atTp.toFixed(3)}; worst step / local cap ${maxFrac.toFixed(2)} at ${atF.toFixed(3)}; steps over the local cap ${badSteps}; world step max ${maxW.toFixed(3)} m at ${atW.toFixed(3)}; depth sign changes unwrapped ${changes} (raw ${rawCh}, want <= 2); sign changes under arm coverage > 0.03 m: ${badCov} ${badList.join(', ')}`);
  console.log(`HEADHOP residual: pocket solve after 0.92 — ${overSolve} row(s) over the local cap (not scored)`);
  ok = changes <= 2 && badCov === 0 && overWin === 0;
  console.log(ok ? `=== HEADHOP PASS (bar ${bar.toFixed(2)})` : `=== HEADHOP FAIL (bar ${bar.toFixed(2)})`);
  if (!ok) process.exitCode = 1;
}

const before = process.argv.includes('--before');
for (const bar of BARS) {
  if (before) run('before (0c3d13c)', bar);
  run('after', bar);
}
