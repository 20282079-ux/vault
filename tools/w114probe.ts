// W.114 probe: the drawn rows, the chords, the bone lengths and the elbow turns.
import { readLand } from './landread';

const d = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
const rows = readLand();
const pick = rows.filter((r) => (r.stage === 'air' && r.t >= 1.9) || (r.stage === 'land' && r.t <= 0.6));
for (const r of pick) {
  const j = r.j;
  const chordN = d(j.shoulderN, j.handN);
  const chordF = d(j.shoulderF, j.handF);
  const upN = d(j.shoulderN, j.elbowN);
  const loN = d(j.elbowN, j.handN);
  const upF = d(j.shoulderF, j.elbowF);
  const loF = d(j.elbowF, j.handF);
  console.log(
    `${r.stage}@${r.t.toFixed(3)} bend ${r.bendN.toFixed(1)}/${r.bendF.toFixed(1)} chord ${chordN.toFixed(3)}/${chordF.toFixed(3)} ` +
      `arm ${upN.toFixed(3)}+${loN.toFixed(3)} / ${upF.toFixed(3)}+${loF.toFixed(3)} ` +
      `handAbove ${r.handAboveN.toFixed(3)}/${r.handAboveF.toFixed(3)} ` +
      `sh y ${j.shoulderN.y.toFixed(3)}/${j.shoulderF.y.toFixed(3)} ha y ${j.handN.y.toFixed(3)}/${j.handF.y.toFixed(3)} ` +
      `el-sh ${r.elbowAboveN.toFixed(3)}/${r.elbowAboveF.toFixed(3)} side ${r.sideN}/${r.sideF} chest ${r.chestN.toFixed(3)}/${r.chestF.toFixed(3)} ` +
      `travel ${r.travelHandN.toFixed(3)}/${r.travelHandF.toFixed(3)} joint ${r.jointTurn.toFixed(1)} ${r.jointTurnK}`,
  );
}
