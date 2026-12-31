// W.391: dump the land-stage joint angles, joint positions and root for each bar
// from the drawn 60 Hz chain into one table file (audit/w391_land_table.json).
// Row 0 of each bar is the last air drawn frame (the air->land seam pose); the
// rest are the drawn land rows (land 0.017 .. 1.150).
import { writeFileSync, mkdirSync } from 'node:fs';
import { C } from '../src/sim';
import { readLand } from './landread';

const BARS = [4.6, 4.9, 5.5, 6.0];
const deg = (r: number): number => (r * 180) / Math.PI;

const out: Record<string, unknown> = { fps: 60, bars: {} };
for (const bar of BARS) {
  C.BAR_H = bar;
  const rows = readLand();
  const fi = rows.findIndex((r) => r.stage === 'land');
  const sel = rows.slice(fi - 1).filter((r) => r.stage === 'air' || r.stage === 'land');
  const table = sel.map((r) => {
    const j = r.j as unknown as Record<string, { x: number; y: number }>;
    const pos: Record<string, { x: number; y: number }> = {};
    for (const k of Object.keys(j)) pos[k] = { x: j[k].x, y: j[k].y };
    const headWorld = deg(Math.atan2(j.head.y - j.neck.y, j.head.x - j.neck.x));
    return {
      stage: r.stage,
      t: r.t,
      root: { x: r.root.x, y: r.root.y },
      up: { x: r.up.x, y: r.up.y },
      joints: pos,
      angles: { ...r.jointAngles },
      headWorld,
    };
  });
  (out.bars as Record<string, unknown>)[bar.toFixed(2)] = table;
  console.log(`bar ${bar.toFixed(2)}: ${table.length} rows (seam + ${table.length - 1} land), seam headWorld ${table[0].headWorld.toFixed(1)} deg, land1 headWorld ${table[1].headWorld.toFixed(1)} deg, seam neck ${table[0].angles.neck.toFixed(1)} deg`);
}
out.bars = out.bars;
mkdirSync('audit', { recursive: true });
writeFileSync('audit/w391_land_table.json', JSON.stringify(out, null, 1) + '\n');
console.log('wrote audit/w391_land_table.json');
