import { readLand } from './landread';

const rows = readLand().filter((r) => r.stage === 'land' && r.t < 0.06);
for (const r of rows) {
  console.log(
    r.t.toFixed(3),
    'root', r.root.x.toFixed(3), r.root.y.toFixed(3),
    'up', r.up.x.toFixed(3), r.up.y.toFixed(3),
    'handN', r.j.handN.x.toFixed(3), r.j.handN.y.toFixed(3),
    'shN', r.j.shoulderN.x.toFixed(3), r.j.shoulderN.y.toFixed(3),
    'elN', r.j.elbowN.x.toFixed(3), r.j.elbowN.y.toFixed(3),
    'ang', r.jointAngles.shoulderN.toFixed(1), r.jointAngles.elbowN.toFixed(1),
    'handF', r.j.handF.x.toFixed(3), r.j.handF.y.toFixed(3),
    'elF', r.j.elbowF.x.toFixed(3), r.j.elbowF.y.toFixed(3),
    'angF', r.jointAngles.shoulderF.toFixed(1), r.jointAngles.elbowF.toFixed(1),
  );
}
