// W.469 probe: the drawn chain exactly as tools/landread.ts builds it.
import { C, VaultSim, type Vec, type Frame } from '../src/sim';
import { buildRig, LIMB, L, w469State, W469D } from '../src/rig';
const lerpR = (r: readonly [number, number], u: number): number => r[0] + (r[1] - r[0]) * u;
const pen = (p: Vec, a: Vec, b: Vec, rad: readonly [number, number]): number => {
  const abx = b.x - a.x, aby = b.y - a.y; const l2 = abx * abx + aby * aby || 1e-12;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
  return L.headR + lerpR(rad, u) - Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
};
const segD = (p: Vec, a: Vec, b: Vec): number => {
  const abx = b.x - a.x, aby = b.y - a.y; const l2 = abx * abx + aby * aby || 1e-12;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
  return Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
};
const dirOf = (a: Vec, b: Vec): Vec => { const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
const args = process.argv.slice(2);
const detail = args.includes('-d');
const wArg = args.find((a) => a.startsWith('-w'));
const wWin = wArg ? wArg.slice(2).split(',').map(Number) : null;
const wRun = args.includes('-R');
const bars = args.filter((a) => !a.startsWith('-')).map(Number);
if (!bars.length) bars.push(4.6, 4.9, 5.5, 6.0);
const BUD: Record<string, [number, number]> = { '4.6': [0.212, 0.198], '4.9': [0.24, 0.262], '5.5': [0.371, 0.406], '6': [0.25, 0.253] };
for (const bar of bars) {
  C.BAR_H = bar;
  const sim = new VaultSim() as any; sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  let swing = false, turn = false, k = 0; let prev: any = undefined; let prevStage: string | undefined; let prevJ: any = undefined;
  const bud = BUD[String(bar)] ?? [0.167, 0.184];
  const tP0 = C.TURN_IDEAL + C.RELEASE_DELAY - 0.45;
  const mk = () => ({ c: 9, w: 0, e: 0, h: 0, t: 0, wt: 0, et: 0, ht: 0, ct: 0 });
  const S: any = { pp: mk(), lg: mk(), air: mk(), land: mk() }; const CU: any = { pp: 9, lg: 9, air: 9, land: 9 };
  let vis3 = 0, all0 = 0, seamW = 0, seamT = 0, seamAng = 0; const rows: string[] = [];
  let lg0: any = null; let lgEnd: any = null;
  while (sim.time < 18) {
    if (sim.stage === 'pole') { if (!swing && sim.stageTime >= C.SWING_IDEAL) { swing = true; sim.swing(); } if (!turn && sim.stageTime >= C.TURN_IDEAL) { turn = true; sim.turn(); } }
    sim.step(1 / 240); k++;
    if (sim.stage === 'done') break;
    if (k % 4 !== 0) continue;
    const f: Frame = sim.frame();
    if (f.stage === 'land' && f.phaseTime > 1.10) break;
    if (f.stage === 'run' && prevStage !== 'run') { prev = undefined; }
    const rig = buildRig(f, prev ? { n: prev.n, f: prev.f, dn: prev.dn, df: prev.df } : undefined);
    const j = rig.j;
    prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
    const ph = f.stage === 'run' ? 'pp' : f.stage === 'pole' ? (f.phaseTime > tP0 ? 'lg' : 'pp') : f.stage;
    if (!ph || ph === 'run') { prevJ = j; prevStage = f.stage; continue; }
    const t = f.phaseTime;
    const ws = w469State();
    const down = Math.atan2(j.pelvis.y - j.chest.y, j.pelvis.x - j.chest.x);
    const rel = (Sx: Vec, E: Vec) => { let a = (Math.atan2(E.y - Sx.y, E.x - Sx.x) - down) * 180 / Math.PI; return ((a % 360) + 540) % 360 - 180; };
    const aN = rel(j.shoulderN, j.elbowN), aF = rel(j.shoulderF, j.elbowF), bN = rel(j.elbowN, j.handN), bF = rel(j.elbowF, j.handF);
    const cuN = segD(j.head, j.shoulderN, j.elbowN), cfN = segD(j.head, j.elbowN, j.handN);
    const cuF = segD(j.head, j.shoulderF, j.elbowF), cfF = segD(j.head, j.elbowF, j.handF);
    const cN = Math.min(cuN, cfN), cF = Math.min(cuF, cfF);
    const pN = Math.max(pen(j.head, j.shoulderN, j.elbowN, LIMB.upperArm), pen(j.head, j.elbowN, j.handN, LIMB.foreArm));
    const pF = Math.max(pen(j.head, j.shoulderF, j.elbowF, LIMB.upperArm), pen(j.head, j.elbowF, j.handF, LIMB.foreArm));
    const pAll = Math.max(pN, pF);
    if (pAll > 0) all0++;
    if (pAll > 0.03) vis3++;
    const dd = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
    let wN = 0, wF = 0, eN = 0, eF = 0, hN = 0, hF = 0, abN = 0, abF = 0, sN = 0, sF = 0;
    if (prevJ) {
      wN = dd(Math.atan2(j.elbowN.y - j.shoulderN.y, j.elbowN.x - j.shoulderN.x) * 180 / Math.PI, Math.atan2(prevJ.elbowN.y - prevJ.shoulderN.y, prevJ.elbowN.x - prevJ.shoulderN.x) * 180 / Math.PI);
      wF = dd(Math.atan2(j.elbowF.y - j.shoulderF.y, j.elbowF.x - j.shoulderF.x) * 180 / Math.PI, Math.atan2(prevJ.elbowF.y - prevJ.shoulderF.y, prevJ.elbowF.x - prevJ.shoulderF.x) * 180 / Math.PI);
      abN = dd(bN, rel(prevJ.elbowN, prevJ.handN)); abF = dd(bF, rel(prevJ.elbowF, prevJ.handF));
      sN = Math.hypot(j.shoulderN.x - prevJ.shoulderN.x, j.shoulderN.y - prevJ.shoulderN.y);
      sF = Math.hypot(j.shoulderF.x - prevJ.shoulderF.x, j.shoulderF.y - prevJ.shoulderF.y);
      eN = Math.hypot(j.elbowN.x - prevJ.elbowN.x, j.elbowN.y - prevJ.elbowN.y);
      eF = Math.hypot(j.elbowF.x - prevJ.elbowF.x, j.elbowF.y - prevJ.elbowF.y);
      hN = Math.hypot(j.handN.x - prevJ.handN.x, j.handN.y - prevJ.handN.y);
      hF = Math.hypot(j.handF.x - prevJ.handF.x, j.handF.y - prevJ.handF.y);
      if (f.stage === 'land' && prevStage === 'air') { seamW = Math.max(wN, wF); seamAng = Math.max(abN, abF); seamT = t; }
    }
    CU[ph] = Math.min(CU[ph], cuN, cuF);
    const s = S[ph];
    if (cN < s.c) { s.c = cN; s.ct = t; } if (cF < s.c) { s.c = cF; s.ct = t; }
    if (wN > s.w) { s.w = wN; s.wt = t; } if (wF > s.w) { s.w = wF; s.wt = t; }
    if (eN > s.e) { s.e = eN; s.et = t; } if (eF > s.e) { s.e = eF; s.et = t; }
    if (hN > s.h) { s.h = hN; s.ht = t; } if (hF > s.h) { s.h = hF; s.ht = t; }
    if (ph === 'lg' && f.phaseTime <= tP0 + 0.03) lg0 = { aN, aF, bN, bF, cN, cF };
    if (ph === 'lg') lgEnd = { t, aN, aF, bN, bF, cN, cF };
    const bad = pAll > 0 || wN > 13.01 || wF > 13.01 || eN > bud[0] + 0.0005 || eF > bud[0] + 0.0005 || hN > bud[1] + 0.0005 || hF > bud[1] + 0.0005;
    if (wWin && ((wRun && f.stage === 'run') || (f.stage !== 'run' && t >= wWin[0] && t <= wWin[1]))) rows.push(`  ${f.stage} ${ph} ${t.toFixed(3)} N a ${aN.toFixed(0)} b ${bN.toFixed(0)} cu ${cuN.toFixed(3)} cf ${cfN.toFixed(3)} pen ${pN.toFixed(3)} ${ws?.bN} hold ${JSON.stringify((W469D as any)?.['Nu'])} | F a ${aF.toFixed(0)} b ${bF.toFixed(0)} cu ${cuF.toFixed(3)} cf ${cfF.toFixed(3)} pen ${pF.toFixed(3)} ${ws?.bF} hold ${JSON.stringify((W469D as any)?.['Fu'])}`);
    if (detail && bad) rows.push(`  ${f.stage} ${ph} ${t.toFixed(3)} dbg ${JSON.stringify(W469D)} N a ${aN.toFixed(0)} b ${bN.toFixed(0)} c ${cN.toFixed(3)} w ${wN.toFixed(1)} e ${eN.toFixed(3)} h ${hN.toFixed(3)} pen ${pN.toFixed(3)} ${ws?.bN} | F a ${aF.toFixed(0)} b ${bF.toFixed(0)} c ${cF.toFixed(3)} w ${wF.toFixed(1)} e ${eF.toFixed(3)} h ${hF.toFixed(3)} pen ${pF.toFixed(3)} ${ws?.bF}`);
    prevJ = j; prevStage = f.stage;
  }
  const g = (x: any) => `c${x.c.toFixed(3)}@${x.ct.toFixed(2)} w${x.w.toFixed(1)}@${x.wt.toFixed(2)} e${x.e.toFixed(3)}@${x.et.toFixed(2)} h${x.h.toFixed(3)}@${x.ht.toFixed(2)}`;
  console.log(`bar ${bar}: cu pp ${CU.pp.toFixed(3)} lg ${CU.lg.toFixed(3)} air ${CU.air.toFixed(3)} land ${CU.land.toFixed(3)}; lg ${g(S.lg)} | air ${g(S.air)} | land ${g(S.land)} | pen>0.03 ${vis3} pen>0 ${all0} | seam w${seamW.toFixed(1)} angle ${seamAng.toFixed(1)} @${seamT.toFixed(3)}`);
  console.log(`  lg start${JSON.stringify(lg0)} end${JSON.stringify(lgEnd)}`);
  if (rows.length) console.log((wWin ? rows.slice(-30) : rows.slice(0, detail ? 120 : 12)).join('\n'));
}
