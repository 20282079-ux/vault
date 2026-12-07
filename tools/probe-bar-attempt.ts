// Which drawn part crosses the bar's plane, per attempt. Pass M regression
// check: the extended flight must not put a limb through the bar on a graded
// attempt.
import { C, VaultSim, bodySegments, barPlaneClearance } from '../src/sim';

const dt = 1 / 240;
type Mode = { name: string; swingAt: number | null; turnAt: number | null };
const modes: Mode[] = [
  { name: 'perfect', swingAt: C.SWING_IDEAL, turnAt: C.TURN_IDEAL },
  { name: 'missed swing', swingAt: null, turnAt: C.TURN_IDEAL },
  { name: 'late turn', swingAt: C.SWING_IDEAL, turnAt: C.TURN_CLOSE },
  { name: 'no taps', swingAt: null, turnAt: null },
];
for (const m of modes) {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = 1;
  sim.plantQ = 1;
  let swung = false;
  let turned = false;
  let frame = 0;
  let min = Infinity;
  let minRow = '';
  const hits: string[] = [];
  while (sim.stage !== 'done' && frame++ < 8000) {
    sim.step(dt);
    if (sim.stage === 'pole') {
      if (!swung && m.swingAt !== null && sim.stageTime >= m.swingAt) { swung = true; sim.swing(); }
      if (!turned && m.turnAt !== null && sim.stageTime >= m.turnAt) { turned = true; sim.turn(); }
    }
    if (sim.stage !== 'air') continue;
    const f = sim.frame();
    if (Math.abs(sim.cm.x - C.BAR_X) > 1.2) continue;
    for (const s of bodySegments(f)) {
      const c = barPlaneClearance(s);
      if (c === null) continue;
      if (c < min) {
        min = c;
        minRow = `${m.name}: air ${sim.airTime.toFixed(3)} (p ${(f.phaseTime ? '' : '')}) part ${s.key} at ${c.toFixed(3)} m, cm x ${sim.cm.x.toFixed(2)}`;
      }
      if (c < -0.05) hits.push(`${sim.airTime.toFixed(3)} ${s.key} ${c.toFixed(2)} cmx ${sim.cm.x.toFixed(2)}`);
    }
  }
  console.log(`${m.name.padEnd(13)} margin ${sim.result?.margin.toFixed(2)} (${sim.result?.marginPart}) cleared ${sim.result?.cleared}`);
  console.log(`  plane min: ${minRow || '—'}`);
  console.log(`  below-plane crossings: ${hits.length ? hits.slice(0, 12).join(' | ') : 'none'}`);
  console.log();
}
