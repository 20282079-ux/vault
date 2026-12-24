// W.281 knee probe: print the drawn far/near knee relative to the hips over a
// row window for one path, to find a one-row jump.
// Usage: npx tsx tools/knprobe.ts [swingAt] [from] [to]
import { VaultSim, type Frame } from '../src/sim';
import { buildRig } from '../src/rig';

const swingAt = Number(process.argv[2] ?? 0.25);
const from = Number(process.argv[3] ?? 1630);
const to = Number(process.argv[4] ?? 1680);

const s = new VaultSim();
s.reset();
s.runQ = 1;
s.plantQ = 1;
let swung = false;
let turned = false;
const rows: Array<{ i: number; stage: string; st: number; f: Frame; latin: Record<string, { x: number; y: number }> }> = [];
let i = 0;
let guard = 0;
while (s.stage !== 'done' && guard++ < 20000) {
  if (s.stage === 'pole') {
    if (!swung && s.stageTime >= swingAt) { swung = true; s.swing(); }
    if (!turned && s.stageTime >= 1.0) { turned = true; s.turn(); }
  }
  s.step(1 / 240);
  i++;
  if (i >= from && i <= to) {
    const f = s.frame();
    const r = buildRig(f);
    const j: Record<string, { x: number; y: number }> = {};
    for (const k of Object.keys(r.j)) j[k] = { x: (r.j as never as Record<string, { x: number; y: number }>)[k].x, y: (r.j as never as Record<string, { x: number; y: number }>)[k].y };
    rows.push({ i, stage: f.stage, st: (f as unknown as { phaseTime: number }).phaseTime, f, latin: j });
  }
}
let prev: Record<string, { x: number; y: number }> | null = null;
let prevPel: { x: number; y: number } | null = null;
for (const r of rows) {
  const pel = r.latin.pelvis;
  const line: string[] = [`#${r.i} ${r.stage} t=${r.st.toFixed(3)}`];
  if (prev && prevPel) {
    for (const k of ['kneeN', 'kneeF', 'ankleN', 'ankleF']) {
      const a = prev[k];
      const b = r.latin[k];
      const dPel = { x: pel.x - prevPel.x, y: pel.y - prevPel.y };
      const d = Math.hypot(b.x - a.x - dPel.x, b.y - a.y - dPel.y);
      line.push(`${k} ${(d * 100).toFixed(1)}cm`);
    }
  }
  {
    const info: string[] = [];
    for (const [s2, h, k2, a] of [['N', 'hipN', 'kneeN', 'ankleN'], ['F', 'hipF', 'kneeF', 'ankleF']] as const) {
      const hp = r.latin[h], kn = r.latin[k2], an = r.latin[a];
      const u = { x: hp.x - kn.x, y: hp.y - kn.y };
      const v = { x: an.x - kn.x, y: an.y - kn.y };
      const lu = Math.hypot(u.x, u.y) || 1, lv = Math.hypot(v.x, v.y) || 1;
      const cur = Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (lu * lv)))) * 180 / Math.PI;
      const off = ((hp.x - an.x) * (kn.y - an.y) - (hp.y - an.y) * (kn.x - an.x)) / (Math.hypot(hp.x - an.x, hp.y - an.y) || 1);
      info.push(`${s2} bend ${cur.toFixed(1)}deg offchord ${(off * 100).toFixed(1)}cm chord ${(Math.hypot(hp.x - an.x, hp.y - an.y) * 100).toFixed(1)}`);
    }
    line.push(info.join('  '));
  }
  console.log(line.join('  '));
  prev = r.latin;
  prevPel = { x: pel.x, y: pel.y };
}
