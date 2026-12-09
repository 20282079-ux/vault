// PASS W.60: THE SPRINT, MEASURED ON THE FOOT THE SIM ACTUALLY PLANTS.
//
// The owner: the run "still looks terrible". Earlier passes tuned the pose and
// the toe-height curve, and the foot still grazed the track for ~0.06 s. This
// guard reads the sim's own contact flags (frame.footNear.planted) and the
// DRAWN joints off the rig, so it cannot be satisfied by a taller hip alone:
//
//   1. stance    each foot is down 20-25% of one stride cycle
//                (a 0.417 s stride at 277 steps/min: contact 0.085-0.105 s);
//   2. flight    both feet are off the track 50-58% of the cycle;
//   3. planted   the drawn ankle's WORLD x holds still while the foot is down
//                (<= 0.02 m), and the hip travels past it: the ankle goes from
//                0.26-0.34 m ahead of the hip at touchdown to 0.42-0.56 m behind
//                at toe-off, so the hip travels 0.8 m over a fixed foot;
//   4. strike    the knee is flexed 20-30 deg and the thigh is 10-25 deg
//                forward of vertical at touchdown;
//   5. swing     the swing ankle never rises above 0.40 m;
//   6. pelvis    trough >= 0.90 m and peak-to-peak <= 0.055 m;
//   7. arms      the free hand travels 0.20-0.25 m in the cycle, the carry
//                hand stays within 0.12 m of its mean.
//
//   npx tsx tools/runflight.ts            # gate (exit 1 on a miss)
//   npx tsx tools/runflight.ts --verbose  # print every stance
import { VaultSim } from '../src/sim';
import { buildRig } from '../src/rig';

const DEG = 180 / Math.PI;
type V = { x: number; y: number };
const VERBOSE = process.argv.includes('--verbose');
const flex = (h: V, k: V, a: V) => {
  const t1 = Math.atan2(k.x - h.x, -(k.y - h.y));
  const t2 = Math.atan2(a.x - k.x, -(a.y - k.y));
  return Math.abs(t2 - t1) * DEG;
};
const thigh = (h: V, k: V) => Math.atan2(k.x - h.x, -(k.y - h.y)) * DEG;

interface S {
  t: number; px: number; py: number;
  ankNxRel: number; ankNxWorld: number; ankNy: number;
  ankFxRel: number; ankFxWorld: number; ankFy: number;
  flexN: number; flexF: number; thN: number; thF: number;
  handNxRel: number; handFxRel: number;
  plantN: boolean; plantF: boolean;
}

function samples(): S[] {
  const sim = new VaultSim(); sim.reset(); sim.runQ = 1; sim.plantQ = 1;
  const out: S[] = [];
  let i = 0;
  while (sim.stage === 'run' && i++ < 240 * 20) {
    if (sim.stageTime >= 2.35) {
      const f = sim.frame();
      const j: any = buildRig(f).j;
      out.push({
        t: sim.stageTime, px: j.pelvis.x, py: j.pelvis.y,
        ankNxRel: j.ankleN.x - j.pelvis.x, ankNxWorld: j.ankleN.x, ankNy: j.ankleN.y,
        ankFxRel: j.ankleF.x - j.pelvis.x, ankFxWorld: j.ankleF.x, ankFy: j.ankleF.y,
        flexN: flex(j.hipN, j.kneeN, j.ankleN), flexF: flex(j.hipF, j.kneeF, j.ankleF),
        thN: thigh(j.hipN, j.kneeN), thF: thigh(j.hipF, j.kneeF),
        handNxRel: j.handN.x - j.pelvis.x, handFxRel: j.handF.x - j.pelvis.x,
        plantN: !!f.footNear?.planted, plantF: !!f.footFar?.planted,
      });
    }
    sim.step(1 / 240);
  }
  return out;
}

interface Stance { side: string; t0: number; t1: number; slide: number; ahead: number; behind: number; flex: number; th: number; }

function stances(S: S[]): Stance[] {
  const out: Stance[] = [];
  for (const side of ['near', 'far'] as const) {
    const key = side === 'near';
    let t0: number | null = null, ahead = 0, flexAt = 0, thAt = 0, minX = 1e9, maxX = -1e9;
    for (let k = 0; k < S.length; k++) {
      const s = S[k];
      const down = key ? s.plantN : s.plantF;
      const wx = key ? s.ankNxWorld : s.ankFxWorld;
      const rel = key ? s.ankNxRel : s.ankFxRel;
      if (down && t0 === null) { t0 = s.t; ahead = rel; flexAt = key ? s.flexN : s.flexF; thAt = key ? s.thN : s.thF; minX = maxX = wx; }
      else if (down) { minX = Math.min(minX, wx); maxX = Math.max(maxX, wx); }
      else if (t0 !== null) {
        out.push({ side, t0, t1: s.t, slide: maxX - minX, ahead, behind: -rel, flex: flexAt, th: thAt });
        t0 = null;
      }
    }
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

const S = samples();
const st = stances(S);
const W = S.filter(s => s.t >= 2.55 && s.t <= 3.30);
const STEP = 0.217;               // s, one step at 277 steps/min
const STRIDE = 2 * STEP;          // s, one full cycle (two steps)
const steady = st.filter(s => s.t0 >= 2.55 && s.t1 <= 3.30);

const fails: string[] = [];
const note = (ok: boolean, msg: string) => { if (!ok) fails.push(msg); return ok ? 'ok  ' : 'FAIL'; };

// 1 + 2: duty and flight, from the sim's own contact flags
let downN = 0, downF = 0, either = 0;
for (const s of W) { if (s.plantN) downN++; if (s.plantF) downF++; if (s.plantN || s.plantF) either++; }
const dutyN = downN / W.length, dutyF = downF / W.length, flight = (W.length - either) / W.length;
// a stance's share of one stride cycle, taken from the flags too
const dutyShare = steady.length ? steady.reduce((a, s) => a + (s.t1 - s.t0), 0) / steady.length / STRIDE : 0;
const contact = steady.length ? steady.reduce((a, s) => a + (s.t1 - s.t0), 0) / steady.length : 0;

console.log('runflight: the sprint, measured on the planted foot');
console.log(`  samples ${W.length} at 240 Hz, ${steady.length} complete stances in 2.55-3.30 s`);
console.log(`  stance share of one stride cycle ${(100 * dutyShare).toFixed(1)}%  (contact ${contact.toFixed(3)} s)   ${note(dutyShare >= 0.20 && dutyShare <= 0.25, `stance share ${(100 * dutyShare).toFixed(1)}% outside 20-25%`)}`);
console.log(`  both feet off                    ${(100 * flight).toFixed(1)}%                        ${note(flight >= 0.50 && flight <= 0.58, `flight ${(100 * flight).toFixed(1)}% outside 50-58%`)}`);
console.log(`  per-foot down (stride basis)     near ${(100 * dutyN).toFixed(1)}%  far ${(100 * dutyF).toFixed(1)}%`);

// 3: a planted foot holds still in the world, and the hip passes over it
const slides = steady.map(s => s.slide);
const aheads = steady.map(s => s.ahead);
const behinds = steady.map(s => s.behind);
const mx = (a: number[]) => a.length ? Math.max(...a) : NaN;
const mn = (a: number[]) => a.length ? Math.min(...a) : NaN;
console.log(`  planted foot slide (world x)     max ${mx(slides).toFixed(3)} m                    ${note(mx(slides) <= 0.02, `planted foot slides ${mx(slides).toFixed(3)} m`)}`);
console.log(`  ankle ahead of hip at touchdown  ${mn(aheads).toFixed(3)}-${mx(aheads).toFixed(3)} m               ${note(mn(aheads) >= 0.26 && mx(aheads) <= 0.34, `touchdown ankle ${mn(aheads).toFixed(3)}-${mx(aheads).toFixed(3)} m ahead outside 0.26-0.34`)}`);
console.log(`  ankle behind the hip at toe-off  ${mn(behinds).toFixed(3)}-${mx(behinds).toFixed(3)} m               ${note(mn(behinds) >= 0.42 && mx(behinds) <= 0.56, `toe-off ankle ${mn(behinds).toFixed(3)}-${mx(behinds).toFixed(3)} m behind outside 0.42-0.56`)}`);
console.log(`  hip travel over the planted foot ${(mn(behinds) + mn(aheads)).toFixed(2)}-${(mx(behinds) + mx(aheads)).toFixed(2)} m`);

// 4: the strike
const sf = steady.map(s => s.flex), sth = steady.map(s => s.th);
console.log(`  strike knee flex                 ${mn(sf).toFixed(0)}-${mx(sf).toFixed(0)} deg                    ${note(mn(sf) >= 20 && mx(sf) <= 30, `strike knee flex ${mn(sf).toFixed(0)}-${mx(sf).toFixed(0)} deg outside 20-30`)}`);
console.log(`  strike thigh (forward of vert)   ${mn(sth).toFixed(0)}-${mx(sth).toFixed(0)} deg                    ${note(mn(sth) >= 10 && mx(sth) <= 25, `strike thigh ${mn(sth).toFixed(0)}-${mx(sth).toFixed(0)} deg outside 10-25`)}`);

// 5: the swing foot
const ank = W.map(s => Math.min(s.ankNy, s.ankFy));
console.log(`  swing ankle peak                 ${mx(ank).toFixed(3)} m                    ${note(mx(ank) <= 0.40, `swing ankle peaks ${mx(ank).toFixed(3)} m`)}`);

// 6: the pelvis
const py = W.map(s => s.py);
console.log(`  pelvis trough / peak             ${mn(py).toFixed(3)} / ${mx(py).toFixed(3)} m         ${note(mn(py) >= 0.90 && mx(py) - mn(py) <= 0.055, `pelvis ${mn(py).toFixed(3)}-${mx(py).toFixed(3)} m outside trough >= 0.90 and p-p <= 0.055`)}`);

// 7: the arms
const free = W.map(s => s.handFxRel), carry = W.map(s => s.handNxRel);
const freeTravel = mx(free) - mn(free), carryTravel = mx(carry) - mn(carry);
console.log(`  free hand travel                 ${freeTravel.toFixed(3)} m                    ${note(freeTravel >= 0.20 && freeTravel <= 0.25, `free hand travels ${freeTravel.toFixed(3)} m`)}`);
console.log(`  carry hand drift                 ${carryTravel.toFixed(3)} m                    ${note(carryTravel <= 0.12, `carry hand drifts ${carryTravel.toFixed(3)} m`)}`);

if (VERBOSE) for (const s of steady) console.log(`  stance ${s.side.padEnd(4)} ${s.t0.toFixed(3)}-${s.t1.toFixed(3)} ${(s.t1 - s.t0).toFixed(3)} s  slide ${s.slide.toFixed(3)}  ahead ${s.ahead.toFixed(2)}  behind ${s.behind.toFixed(2)}  flex ${s.flex.toFixed(0)}  thigh ${s.th.toFixed(0)}`);

if (fails.length) {
  console.log(`\nrunflight: FAIL (${fails.length})`);
  for (const f of fails) console.log(`  - ${f}`);
  process.exit(1);
}
console.log('\nrunflight: PASS');
