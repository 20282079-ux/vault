// W.279: drawn 60 Hz per-joint step per stage (the renderer's own chain:
// w178glitch.readVault, cloned frames, persistent prevArms). Also prints the
// pole 0.55..1.10 rows for the named joints. Optional --bare uses the bare
// buildRig(f) per tick chain (the gates' old sample).
import { readVault } from './w178glitch';
import { C, VaultSim } from '../src/sim';
import { buildRig, resetDrawLimit } from '../src/rig';

const JOINTS = ['head', 'chest', 'shoulderN', 'shoulderF', 'elbowN', 'elbowF', 'handN', 'handF', 'pelvis', 'kneeN', 'kneeF', 'ankleN', 'ankleF'] as const;
const STAGES: [string, number, number][] = [
  ['run', 0, 285],
  ['pole', 286, 351],
  ['air', 352, 415],
  ['land', 416, 485],
];

function report(rows: { stage: string; phase: number; fi: number; j: Record<string, { x: number; y: number }> }[], label: string) {
  console.log(`\n=== ${label} (drawn 60 Hz rows ${rows.length}) ===`);
  for (const [st, lo, hi] of STAGES) {
    const idx = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.fi >= lo && r.fi <= hi);
    const out: string[] = [];
    let worst = 0;
    for (const k of JOINTS) {
      let mx = 0, at = 0;
      for (let n = 1; n < idx.length; n++) {
        const a = rows[idx[n].i].j[k], b = rows[idx[n - 1].i].j[k];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > mx) { mx = d; at = idx[n].r.fi; }
      }
      if (mx > worst) worst = mx;
      out.push(`${k} ${mx.toFixed(3)}@${at.toFixed(0)}`);
    }
    console.log(`${st.padEnd(5)} worst ${worst.toFixed(3)} | ${out.join('  ')}`);
  }
  // pole-stage detail: head/chest/shoulders/elbows biggest steps with pole value
  const pole = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.fi >= 286 && r.fi <= 351);
  for (const k of ['head', 'chest', 'shoulderN', 'shoulderF', 'elbowN', 'elbowF'] as const) {
    const steps: { v: number; p: number; p0: number }[] = [];
    for (let n = 1; n < pole.length; n++) {
      const a = rows[pole[n].i].j[k], b = rows[pole[n - 1].i].j[k];
      steps.push({ v: Math.hypot(a.x - b.x, a.y - b.y), p: pole[n].r.phase, p0: pole[n - 1].r.phase });
    }
    steps.sort((a, b) => b.v - a.v);
    console.log(`  pole top ${k.padEnd(9)}: ${steps.slice(0, 6).map((s) => `${s.v.toFixed(3)}@${s.p0.toFixed(2)}->${s.p.toFixed(2)}`).join('  ')}`);
  }
}

const rows = readVault().map((g) => ({ stage: g.stage, phase: g.stageTime, fi: g.frame, j: g.j as unknown as Record<string, { x: number; y: number }> }));
report(rows, 'drawn chain (readVault)');

if (process.argv.includes('--bare')) {
  resetDrawLimit();
  const sim = new VaultSim() as any;
  sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swung = false, turned = false, lastTick = -1;
  const brows: { stage: string; phase: number; fi: number; j: Record<string, { x: number; y: number }> }[] = [];
  while (sim.time < 18) {
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= C.SWING_IDEAL) { swung = true; sim.swing(); }
      if (!turned && sim.stageTime >= C.TURN_IDEAL) { turned = true; sim.turn(); }
    }
    sim.step(1 / 240);
    if (sim.stage === 'done') break;
    const f = sim.frame();
    const tk = Math.floor(f.time * 60 + 1e-6);
    if (tk === lastTick) continue;
    lastTick = tk;
    const rig = buildRig(f);
    brows.push({ stage: f.stage, phase: f.stage === 'pole' ? f.phaseTime : tk, fi: brows.length, j: rig.j as any });
  }
  report(brows, 'bare chain (buildRig per tick)');
}
