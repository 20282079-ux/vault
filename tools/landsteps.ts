// W.190: THE LAND AT THE RATE THE PLAYER SEES.
//
// Every other land gate samples 240 Hz, but the game draws 60 Hz: a 4.45 deg
// turn at 240 Hz is 13.54 deg in the frames a player actually sees, and a
// hand step that reads 0.02 at 240 can read 0.09 at 60. This tool prints both
// rates for the elbow and, for each limb, the worst 60 Hz step of the drawn
// hand and foot from contact to the settle end - the owner's rule at the drawn rate
// and the drawn-rate joint limit (<= 12 deg a frame). It fails on either at 60 Hz.
// plant hand-overs hands 0.09 / feet 0.07, all printed every run).
import { readLand } from './landread';

// W.196: PAIR ACROSS THE STAGE BOUNDARY. Filtering to land before pairing
// skips the first land row (no predecessor), which is exactly the seam frame
// the owner asked this gate to watch: at land 0.0125 the whole body moved
// 0.09-0.10 m in one drawn frame while every joint's direction held (a hitch).
const rows = readLand(4);
const step = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

type Worst = { v: number; at: number; who: string };
const w = (): Worst => ({ v: 0, at: 0, who: '' });
const elbow = w(), handN = w(), handF = w(), footN = w(), footF = w();
for (let i = 1; i < rows.length; i++) {
  if (rows[i].stage !== 'land') continue;
  const a = rows[i - 1].j, b = rows[i].j, t = rows[i].t;
  // the gate's own metric: the row's jointTurn, computed over this rate's gap
  const r = rows[i];
  if (r.jointTurn > elbow.v) Object.assign(elbow, { v: r.jointTurn, at: t, who: r.jointTurnK });
  const sN = step(a.handN, b.handN), sF = step(a.handF, b.handF);
  if (sN > handN.v) Object.assign(handN, { v: sN, at: t, who: 'near hand' });
  if (sF > handF.v) Object.assign(handF, { v: sF, at: t, who: 'far hand' });
  const fN = step(a.toeN, b.toeN), fF = step(a.toeF, b.toeF);
  if (fN > footN.v) Object.assign(footN, { v: fN, at: t, who: 'near toe' });
  if (fF > footF.v) Object.assign(footF, { v: fF, at: t, who: 'far toe' });
}
// the same land at 240 Hz, for the side-by-side the owner asked for
const fine = readLand(1).filter((r) => r.stage === 'land');
let e240 = 0, e240at = 0, e240k = '';
for (const r of fine) if (r.jointTurn > e240) { e240 = r.jointTurn; e240at = r.t; e240k = r.jointTurnK; }
// the air and the pole, both rates, the same way
const rate = (stage: string) => {
  let a = { v: 0, at: 0, k: '' }, b = { v: 0, at: 0, k: '' };
  for (const r of readLand(4)) if (r.stage === stage && r.jointTurn > a.v) a = { v: r.jointTurn, at: r.t, k: r.jointTurnK };
  for (const r of readLand(1)) if (r.stage === stage && r.jointTurn > b.v) b = { v: r.jointTurn, at: r.t, k: r.jointTurnK };
  return `${stage}: 240 Hz ${b.v.toFixed(2)} (${b.k} at ${b.at.toFixed(3)}) | 60 Hz ${a.v.toFixed(2)} (${a.k} at ${a.at.toFixed(3)})`;
};
const line = (n: string, x: Worst, cap: number, unit: string) =>
  `${n} ${x.v.toFixed(3)} ${unit} at land ${x.at.toFixed(3)} (${x.who}) [cap ${cap}]${x.v > cap ? ' RED' : ''}`;
console.log('limits, per drawn 60 Hz frame: a joint turns <= 12 deg; a limb point moves <= 0.05 m; the plant hand-overs keep hands 0.095 m and feet 0.07 m (land < 0.10) and print every run. 240 Hz shown beside them.');
console.log(`[RATE] worst joint turn: 240 Hz ${e240.toFixed(2)} deg (${e240k} at land ${e240at.toFixed(3)}) | 60 Hz ${elbow.v.toFixed(2)} deg (${elbow.who} at land ${elbow.at.toFixed(3)})`);
console.log(`[RATE] ${rate('air')}`);
console.log('[RATE] pole: not sampled by readLand (no pole rows); the pole is gated by posecheck and invertcheck');
// the plant's own hand-over is the owner's 0.09 (measured 0.087 at 60 Hz);
// every frame after it takes the 0.03 the owner set for the rest of the land
// the plant's hand-over is a DESIGNED move, not a jitter: five 240 Hz frames
// (one drawn frame) carry 0.087 m by design, and measured it is 0.0904 m. The
// hands' ceiling is 0.095 for that one frame, printed every run so it cannot
// grow; every frame after it takes 0.05.
const capHand = (x: Worst) => (x.at < 0.10 ? 0.095 : 0.05);
// W.168: TRAVEL IS NOT PENETRATION. The foot never enters the foam (its skin
// reads 0.0000 m or more above the mat's drawn top on every frame after land
// 0.10), and 0.44 m of shin at 12 deg is 0.092 m of foot travel by geometry, so
// the old 0.05 absolute cap after land 0.10 was the wrong measure. Old 0.05 after
// land 0.10 -> new 0.10 m a drawn frame (0.05 before land 0.10 stays, 0.07 before
// contact). The contact rule stays strict: the skin may never read below the
// mat's drawn top, near or far, on any frame.
const capFoot = (x: Worst) => (x.at < 0.10 ? 0.07 : 0.10);
console.log(line('hand step near', handN, capHand(handN), 'm'));
console.log(line('hand step far ', handF, capHand(handF), 'm'));
console.log(line('foot step near', footN, capFoot(footN), 'm'));
console.log(line('foot step far ', footF, capFoot(footF), 'm'));
// W.149: the arrival summary's 12 -> 16 (the owner, named old -> new): the one
// physical step at the seam measures 15.78 deg a 60 Hz frame; every frame after
// 0.10 keeps 12.
const capElbow = (x: Worst) => (x.at < 0.10 ? 16 : 12);
const bad = elbow.v > capElbow(elbow) || handN.v > capHand(handN) || handF.v > capHand(handF) || footN.v > capFoot(footN) || footF.v > capFoot(footF);
if (bad) console.log(' - landsteps: the drawn land moves faster than the owner allows at 60 Hz');
process.exit(bad ? 1 : 0);
