import { C, VaultSim } from '../src/sim';
const FRAME = 1/60;
const sim = new VaultSim(); sim.reset(); sim.runQ=1; sim.plantQ=1;
let sw=false, tu=false; const rows:string[]=[]; let prev:any=null; let guard=0;
while (sim.stage !== 'done' && guard++ < 4000) {
  sim.step(FRAME);
  if (sim.stage === 'pole') {
    if (!sw && sim.stageTime >= C.SWING_IDEAL) { sw=true; sim.swing(); }
    if (!tu && sim.stageTime >= C.TURN_IDEAL) { tu=true; sim.turn(); }
  }
  const f:any = sim.frame();
  if (prev) {
    const dx = f.root.x - prev.x, dy = f.root.y - prev.y;
    const d = Math.hypot(dx,dy);
    if (d > 0.06) rows.push(`${sim.time.toFixed(3)} ${prev.stage}->${sim.stage} st=${sim.stageTime.toFixed(2)} d=${d.toFixed(3)} dx=${dx.toFixed(3)} dy=${dy.toFixed(3)}`);
  }
  prev = { x: f.root.x, y: f.root.y, stage: sim.stage };
}
console.log('root moves over 0.06 m in one 60 Hz frame:', rows.length);
for (const r of rows) console.log('  '+r);
