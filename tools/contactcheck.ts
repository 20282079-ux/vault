// W.117: print the contact points measured from the air's last drawn frame.
// Nothing here is typed: every x is read from the seam rig; every y is the
// drawn foam at that x plus the limb's own skin.
import { foamTopAt } from '../src/sim';
import { readLand } from './landread';

const rows = readLand();
const land = rows.filter((r) => r.stage === 'land');
const seam = land[0];
const last = land.find((r) => r.t >= 0.6 - 1e-9) ?? land[land.length - 1];
const f3 = (n: number): string => n.toFixed(3);
if (!seam || !last) throw new Error('no land frames');
const pad = (x: number): number => foamTopAt(x, seam.dent, seam.root.x);
console.log('W.117 measured contacts from the air seam (land 0.000)');
console.log(`near hand   x ${f3(seam.j.handN.x)}  pad ${f3(pad(seam.j.handN.x))}  y ${f3(pad(seam.j.handN.x) + 0.064)}`);
console.log(`far hand    x ${f3(seam.j.handF.x)}  pad ${f3(pad(seam.j.handF.x))}  y ${f3(pad(seam.j.handF.x) + 0.064)}`);
console.log(`hip/seat    x ${f3(seam.j.pelvis.x)}  pad ${f3(pad(seam.j.pelvis.x))}  root y ${f3(pad(seam.j.pelvis.x) + 0.08)}`);
console.log(`near ankle  x ${f3(seam.j.ankleN.x)}  pad ${f3(pad(seam.j.ankleN.x))}  y ${f3(pad(seam.j.ankleN.x) + 0.05)}`);
console.log(`far ankle   x ${f3(seam.j.ankleF.x)}  pad ${f3(pad(seam.j.ankleF.x))}  y ${f3(pad(seam.j.ankleF.x) + 0.05)}`);
console.log(`pad at the seam root ${f3(pad(seam.root.x))}`);
console.log(`root 0.000  ${f3(seam.root.x)} ${f3(seam.root.y)}`);
console.log(`root 0.600  ${f3(last.root.x)} ${f3(last.root.y)}`);
console.log(`near hand skin 0.000 ${f3(seam.handAboveN)}  0.083 ${f3(land[5]?.handAboveN ?? NaN)}  0.450 ${f3(land.find((r) => r.t >= 0.45)?.handAboveN ?? NaN)}`);
console.log(`far hand skin  0.000 ${f3(seam.handAboveF)}  0.083 ${f3(land[5]?.handAboveF ?? NaN)}  0.450 ${f3(land.find((r) => r.t >= 0.45)?.handAboveF ?? NaN)}`);
