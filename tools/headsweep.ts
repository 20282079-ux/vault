// w277-c pass 12 experiment: sweep the head solve's two global weights and the
// authored-table gate, and measure the drawn head path (bare 60 Hz rows, the
// same rows headhop uses). For each config: rows, max offset step, steps over
// the 0.05 local cap (before 0.86; graded after), depth sign changes (unwrapped)
// and sign changes under arm coverage > 0.03 m.
import { VaultSim, C } from '../src/sim';
import { buildRig, resetDrawLimit, HEAD_TUNE, headAuth } from '../src/rig';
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
type Row = { tp: number; ox: number; oy: number; d: number; cov: number; wx: number; wy: number; ax: number; ay: number };
const collect = (): Row[] => {
  resetDrawLimit();
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, lastTick = -1;
  const rows: Row[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(DT);
    const f = sim.frame();
    if (sim.stage === 'air' || sim.stage === 'done' || sim.stage === 'land') break;
    const rig = buildRig(f);
    if (sim.stage !== 'pole') continue;
    const tk = Math.floor(f.time * 60 + 1e-6);
    if (tk === lastTick) continue;
    lastTick = tk;
    const j = rig.j as any;
    const sg = rig.front >= 0 ? 1 : -1;
    const ox = j.head.x - j.chest.x, oy = j.head.y - j.chest.y;
    const a = headAuth(f.phaseTime);
    rows.push({ tp: f.phaseTime, ox, oy, d: (ox * rig.fwd.x + oy * rig.fwd.y) * sg, cov: armsCov(j.head, j), wx: j.head.x, wy: j.head.y, ax: a.x, ay: a.y });
  }
  return rows;
};
const report = (label: string, rows: Row[], verbose: boolean): void => {
  const dU: number[] = [rows[0].d];
  for (let i = 1; i < rows.length; i++) { const a = Math.abs(rows[i].d), pv = dU[i - 1]; dU.push(Math.abs(a - pv) <= Math.abs(-a - pv) ? a : -a); }
  let over = 0, maxStep = 0, at = 0, ch = 0, badCov = 0, authGap = 0;
  const ov: string[] = [];
  for (let i = 1; i < rows.length; i++) {
    const s = Math.hypot(rows[i].ox - rows[i - 1].ox, rows[i].oy - rows[i - 1].oy);
    if (s > maxStep) { maxStep = s; at = rows[i].tp; }
    if (rows[i].tp >= 0.50 && rows[i].tp <= 0.92 && s > CAP(rows[i].tp)) { over++; ov.push(`${rows[i].tp.toFixed(4)} s ${s.toFixed(4)} f ${(s / CAP(rows[i].tp)).toFixed(2)}`); }
    if (Math.sign(dU[i]) !== Math.sign(dU[i - 1])) { ch++; if (Math.max(rows[i - 1].cov, rows[i].cov) > 0.03) badCov++; }
    if (rows[i].tp >= 0.55 && rows[i].tp <= 0.90) authGap = Math.max(authGap, Math.hypot(rows[i].ox - rows[i].ax, rows[i].oy - rows[i].ay));
  }
  console.log(`${label}: rows ${rows.length}; scored over ${over}; max step ${maxStep.toFixed(4)} at ${at.toFixed(3)}; unwrapped sign changes ${ch}, under cov>0.03 ${badCov}; worst key gap (0.55..0.90) ${authGap.toFixed(3)}`);
  if (verbose) for (const o of ov) console.log('   OVER ' + o);
};
const cfgs: [number, number, boolean, number, number][] = [];
const arg = process.argv.find((a) => a.startsWith('--grid='));
if (arg) {
  for (const anch of (arg.split('=')[1] || '0.2,6,15,30').split(',').map(Number)) {
    for (const cont of (process.argv.find((a) => a.startsWith("--cont="))?.split("=")[1] || "0").split(",").map(Number)) cfgs.push([anch, 30, false, 0, cont]);
  }
} else cfgs.push([HEAD_TUNE.anch, HEAD_TUNE.far, HEAD_TUNE.auth, HEAD_TUNE.cap, HEAD_TUNE.cont]);
for (const [anch, far, auth, cap, cont] of cfgs) {
  HEAD_TUNE.cap = cap;
  HEAD_TUNE.cont = cont;
  HEAD_TUNE.anch = anch; HEAD_TUNE.far = far; HEAD_TUNE.auth = auth;
  report(`anch ${anch} far ${far} auth ${auth ? "key table" : "solve"} cap ${cap} cont ${cont}`, collect(), process.argv.includes("--rows"));
}
