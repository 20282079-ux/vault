import { VaultSim, C, clearancePoints } from '../src/sim';

interface RunOpts {
  swingDelay?: number;
  turnDelay?: number;
  plantQ?: number;
  runQ?: number;
}

function attempt(o: RunOpts = {}) {
  const sim = new VaultSim();
  sim.reset();
  sim.runQ = o.runQ ?? 1;
  sim.plantQ = o.plantQ ?? 1;
  const dt = 1 / 240;
  let swingDone = false;
  let turnDone = false;
  let tTakeoff = 0;
  let tRelease = 0;
  let tLand = 0;
  let barCrossMargin = 99;
  let worstPt = '';
  let crossX = 0;
  const trajectory: number[][] = [];

  while (sim.time < 14) {
    const prevStage = sim.stage;
    sim.step(dt);
    if (prevStage === 'run' && sim.stage === 'pole') tTakeoff = sim.time;
    if (sim.stage === 'pole') {
      const t = sim.stageTime;
      if (!swingDone && o.swingDelay !== undefined && t >= o.swingDelay) {
        swingDone = true;
        sim.swing();
      }
      if (!turnDone && o.turnDelay !== undefined && t >= o.turnDelay) {
        turnDone = true;
        sim.turn();
      }
    }
    if (prevStage === 'pole' && sim.stage === 'air') tRelease = sim.time;
    if (prevStage === 'air' && sim.stage === 'land') tLand = sim.time;
    if (sim.stage === 'air') {
      const f = sim.frame();
      for (const p of clearancePoints(f)) {
        const dx = p.x - C.BAR_X;
        const m = Math.hypot(dx, p.y - C.BAR_H) - p.r - 0.035;
        if (m < barCrossMargin) {
          barCrossMargin = m;
          worstPt = p.key;
          crossX = sim.cm.x;
        }
      }
    }
    if (sim.stage === 'pole' && Math.floor(sim.stageTime * 10) !== Math.floor((sim.stageTime - dt) * 10)) {
      trajectory.push([sim.stageTime, sim.cm.y, sim.phi, sim.psi, sim.bend, sim.handTop.y, sim.cm.x, sim.phiDot, sim.psiDot]);
    }
    if (sim.stage === 'done') break;
  }
  return { sim, tTakeoff, tRelease, tLand, airTime: tRelease && tLand ? tLand - tRelease : 0, barCrossMargin, worstPt, crossX, trajectory };
}

const f = (n: number, d = 2) => n.toFixed(d).padStart(6);

const cases: [string, RunOpts][] = [
  ['ideal          ', { swingDelay: 0.4, turnDelay: 1.0 }],
  ['no swing input ', { turnDelay: 1.0 }],
  ['early swing    ', { swingDelay: 0.12, turnDelay: 1.0 }],
  ['late swing     ', { swingDelay: 0.72, turnDelay: 1.0 }],
  ['early turn     ', { swingDelay: 0.4, turnDelay: 0.84 }],
  ['late turn      ', { swingDelay: 0.4, turnDelay: 1.18 }],
  ['no turn        ', { swingDelay: 0.4 }],
  ['bad plant      ', { swingDelay: 0.4, turnDelay: 1.0, plantQ: 0.25 }],
  ['slower run     ', { swingDelay: 0.4, turnDelay: 1.0, runQ: 0.35 }],
  ['all mediocre   ', { swingDelay: 0.62, turnDelay: 1.2, plantQ: 0.55, runQ: 0.55 }],
];

console.log('\n=== VAULT PHYSICS TUNING ===\n');
console.log('case                 peak  peakH  margin   bar  airT landSpd  reason  lowpt@x');
for (const [name, opts] of cases) {
  const r = attempt(opts);
  const s = r.sim;
  const res = s.result;
  console.log(
    name +
      f(res ? res.peak : s.peak) +
      f(res ? res.peakHand : s.peakHand) +
      f(res ? res.margin : r.barCrossMargin) +
      (s.barHit ? '   HIT ' : '    ok ') +
      f(r.airTime) +
      f(s.landingSpeed, 1) +
      '   ' + (res ? res.reason : 'NOEND').padEnd(6) +
      ' ' + r.worstPt + '@' + r.crossX.toFixed(1),
  );
}

const r = attempt({ swingDelay: 0.4, turnDelay: 1.12 });
console.log('\nIdeal pole phase (t, cmY, phi, psi, bend, handY):');
for (const row of r.trajectory) {
  console.log(
    ' t=' + row[0].toFixed(2) +
    ' y=' + row[1].toFixed(2) +
    ' phi=' + ((row[2] * 180) / Math.PI).toFixed(0).padStart(4) +
    ' psi=' + ((row[3] * 180) / Math.PI).toFixed(0).padStart(4) +
    ' bend=' + row[4].toFixed(2) +
    ' hand=' + row[5].toFixed(2),
  );
}
console.log('\nTakeoff t=', r.tTakeoff.toFixed(2), ' release=', r.tRelease.toFixed(2), ' land=', r.tLand.toFixed(2));
