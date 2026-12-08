import { C, VaultSim } from '../src/sim';
const FRAME = 1 / 60;
interface P { t: number; stage: string; pts: Record<string, [number, number]>; }
function sample(): P[] {
  const sim = new VaultSim();
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swingDone = false, turnDone = false;
  const out: P[] = []; let guard = 0;
  while (sim.stage !== 'done' && guard++ < 4000) {
    sim.step(FRAME);
    if (sim.stage === 'pole') {
      if (!swingDone && sim.stageTime >= C.SWING_IDEAL) { swingDone = true; sim.swing(); }
      if (!turnDone && sim.stageTime >= C.TURN_IDEAL) { turnDone = true; sim.turn(); }
    }
    const f = sim.frame() as any;
    const pts: Record<string, [number, number]> = { root: [f.root.x, f.root.y] };
    const add = (n: string, v: any) => { if (v && typeof v.x === 'number') pts[n] = [v.x, v.y]; };
    add('handTop', f.handTop); add('handLow', f.handLow);
    add('kneeN', f.legKneeNear); add('kneeF', f.legKneeFar);
    add('ankleN', f.legAnkleNear); add('ankleF', f.legAnkleFar);
    add('footN', f.footNear); add('footF', f.footFar);
    pts['cm'] = [sim.cm.x, sim.cm.y];
    out.push({ t: sim.time, stage: sim.stage, pts });
  }
  return out;
}
const s = sample(); const LIMIT = 0.25; let worst = 0; const rows: string[] = [];
for (let i = 1; i < s.length; i++) {
  const a = s[i-1], b = s[i]; let name = '', d = 0;
  for (const k of Object.keys(b.pts)) { const p = b.pts[k], q = a.pts[k]; if (!p || !q) continue;
    const dd = Math.hypot(p[0]-q[0], p[1]-q[1]); if (dd > d) { d = dd; name = k; } }
  if (d > worst) worst = d;
  if (d > LIMIT) rows.push(`${b.t.toFixed(3)} ${a.stage}->${b.stage} ${name} ${d.toFixed(3)} m`);
}
console.log(`frames ${s.length}; worst one-frame point move ${worst.toFixed(3)} m; jumps over ${LIMIT}: ${rows.length}`);
for (const r of rows.slice(0, 60)) console.log('  ' + r);
