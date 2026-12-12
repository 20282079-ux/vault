// W.116: the landing pose as data. Prints the one key table, the 60 Hz curve
// for land 0.000-1.200, the 16 constant bone lengths and the worst joint step.
import { LAND_KEY_TIMES, landPose, worstLandStep } from '../src/landpose';

const A = ['chest', 'neck', 'head', 'shoulderN', 'elbowN', 'handN', 'shoulderF', 'elbowF', 'handF',
  'hipN', 'kneeN', 'ankleN', 'toeN', 'hipF', 'kneeF', 'ankleF', 'toeF'] as const;

console.log('W.116 landing keys: 17 interior joint angles (deg), root, up');
console.log('t     ' + A.map((k) => k.padStart(9)).join('') + '   root x/y      up x/y');
for (const t of LAND_KEY_TIMES) {
  const p = landPose(t);
  console.log(
    t.toFixed(3).padEnd(6) + A.map((k) => p.angles[k].toFixed(1).padStart(9)).join('') +
      `   ${p.root.x.toFixed(3)}/${p.root.y.toFixed(3)}  ${p.up.x.toFixed(2)}/${p.up.y.toFixed(2)}`,
  );
}

console.log('\n60 Hz land curve 0.083-1.200 (17 angles, deg; 0.000 is the air seam at runtime):');
console.log('t     ' + A.map((k) => k.padStart(9)).join(''));
for (let i = 5; i <= 72; i++) {
  const t = i / 60;
  const p = landPose(t);
  console.log(t.toFixed(3).padEnd(6) + A.map((k) => p.angles[k].toFixed(1).padStart(9)).join(''));
}
const w = worstLandStep(60);
console.log(`\nworst 60 Hz joint step: ${w.joint} ${w.step.toFixed(2)} deg at frame ${w.frame} (land ${w.t.toFixed(3)})`);
