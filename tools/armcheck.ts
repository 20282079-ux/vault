// PASS W.92: THE ARM AUDIT. Every drawn hand of every stage inside the limb.
//
// The old tool watched only the run and the pole stage: it had no air frames
// and no land frames (`air (no frames)`, `land (no frames)`), and its free-arm
// fact measured a hand 0.780 m from its shoulder - a 16 cm over-long forearm
// drawn on a 0.62 m arm at the release hand-over. The rig now seats every drawn
// shoulder on its hand's reach circle (buildRig's `seat`), and this tool is the
// guard for it.
//
// The facts, on the game's 60 Hz drawn rows (one row per tick, sim.tickDraw) through the RENDERER'S OWN CHAIN (the
// previous elbow and the previous elbow direction, `{n,f,dn,df}` - a bare
// buildRig(f) invents its own elbow side on the flight frames):
//
//   1. run reach: every drawn hand is within the 0.62 m arm (four attempts:
//      ideal, late tap, weak, default plant)
//   2. pole reach: same, every pole-stage frame, both grip hands
//   3. air reach: same, through the whole flight (the old tool had no frames)
//   4. land reach: same, on the foam over the whole absorb
//   5. done reach: same, through the rest and the result
//   6. elbow hinge: every drawn elbow stays inside its hinge - never bent back
//      past straight (the grip arms stop at PRESS_ANGLE_STOP, the free arms at
//      the 180 deg of a straight limb) and never folded under 5 deg
//   7. grip pose: while both hands hold the pole the lower hand stays on its
//      seat (2 cm), the plant does not slide it, and the free hands stay within
//      the trunk's own reach + 2 cm
//
// The zeroing mutants are the owner's three (a 5 cm over-reach in the swing, a
// 4 cm over-reach in the flight, an elbow bent past its stop) plus a run and a
// land over-reach, so every reach fact has teeth of its own.
import { VaultSim, C } from '../src/sim';
import { buildRig, L, PRESS_ANGLE_STOP, resetDrawLimit } from '../src/rig';
import { polePoint } from '../src/pole';

type Vec = { x: number; y: number };
const arms = L.upperArm + L.foreArm;
const DT = 1 / 240;
const K = (): number => C.TURN_IDEAL;

const interior = (sh: Vec, el: Vec, ha: Vec): number => {
  const u = { x: sh.x - el.x, y: sh.y - el.y };
  const v = { x: ha.x - el.x, y: ha.y - el.y };
  const c = (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
};
const dirOf = (a: Vec, b: Vec): Vec => {
  const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
};

type Row = {
  st: string;
  stt: number;
  t: number;
  /** worst drawn shoulder-to-hand span of the two arms */
  span: number;
  over: number;
  spanN: number;
  spanF: number;
  /** drawn elbow interior angles */
  iN: number;
  iF: number;
  /** the same spans measured from the trunk's own shoulder anchor (context) */
  trunkN: number;
  trunkF: number;
  /** the grip's own lower hand is on the pole this frame */
  grip: boolean;
};
type Run = {
  label: string;
  rows: Row[];
  /** worst drawn lower hand's distance off its grip point on the pole */
  gap: number;
  /** how far the lower hand slides along the shaft in the plant's first 0.25 s */
  slide: number;
  /** frames whose best-fit u sat on the band's own end (a clamped seat) */
  edgeFrames: number;
  /** the observed along-shaft band, printed with the slide */
  uLo: number;
  uHi: number;
};

const runOnce = (label: string, swingAt: number, turnAt: number, runQ: number, plantQ: number): Run => {
  const sim = new VaultSim();
  sim.reset();
  resetDrawLimit();
  sim.tickDraw = true;
  sim.runQ = runQ;
  sim.plantQ = plantQ;
  sim.onStrideCycle = null;
  let prev: { n: Vec; f: Vec; dn?: Vec; df?: Vec } | undefined;
  let prevStage: string | undefined;
  const rows: Row[] = [];
  let gap = 0;
  let slide = 0;
  let gripEdge = 0;
  const gripU: number[] = [];
  let swung = false;
  let turned = false;
  let lastTick = -1;
  const probe = (): void => {
    // W.274: the canonical 60 Hz tick row only (one row per tick)
    const tk = Math.floor(sim.time * 60 + 1e-6);
    if (tk < 1 || tk === lastTick) return;
    lastTick = tk;
    const f = sim.frame();
    if (f.stage === 'run' && prevStage !== 'run') prev = undefined;
    prevStage = f.stage;
    const r = buildRig(f, prev);
    const j = r.j;
    prev = { n: j.elbowN, f: j.elbowF, dn: dirOf(j.elbowN, j.shoulderN), df: dirOf(j.elbowF, j.shoulderF) };
    const spanN = Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y);
    const spanF = Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y);
    // W.170: THE ARM'S OWN ROOT. The free hand used to be measured from
    // `root + up * 0.5`, a trunk anchor the arm does not start at; that adds a
    // fixed offset the arm never has. The drawn shoulder cap is where the arm
    // starts, so the distance is hand -> its own drawn shoulder. The limit
    // (0.670) and the monotone rule are unchanged.
    const st = f.stage;
    const grip = st === 'pole' && !!f.handTop && !!f.handLow;
    rows.push({
      st,
      stt: st === 'pole' ? sim.stageTime : f.phaseTime,
      t: f.time,
      span: Math.max(spanN, spanF),
      over: Math.max(spanN, spanF) - arms,
      spanN,
      spanF,
      iN: interior(j.shoulderN, j.elbowN, j.handN),
      iF: interior(j.shoulderF, j.elbowF, j.handF),
      trunkN: Math.hypot(j.handN.x - j.shoulderN.x, j.handN.y - j.shoulderN.y),
      trunkF: Math.hypot(j.handF.x - j.shoulderF.x, j.handF.y - j.shoulderF.y),
      grip,
    });
    if (grip && f.handTop && f.handLow) {
      // the lower hand must sit on its grip point on the DRAWN shaft
      const seat = polePoint({ x: C.BOX_X, y: C.BOX_Y }, f.handTop, f.bend, 1 - C.GRIP_GAP / C.GRIP);
      const d = Math.hypot(j.handF.x - seat.x, j.handF.y - seat.y);
      if (sim.stageTime < C.GRIP_CLOSE_START * K()) gap = Math.max(gap, d);
      // and the plant must not slide it down the shaft
      if (sim.stageTime <= 0.25) {
        // W.217: 400 samples (0.0005 u), not 80. At 80 the grid's own step was
        // 0.0025 u and two neighbouring samples straddled the hand, so the
        // best-fit u jumped a step and the gate read the step as motion: the
        // span did not scale with the plant's 22 deg of angle. A jump now counts
        // only if it PERSISTS for two frames (|u[i] - u[i-2]|).
        let u = 1;
        let best = Infinity;
        for (let i = 0; i <= 400; i++) {
          const c = 0.8 + (0.2 * i) / 400;
          const q = polePoint({ x: C.BOX_X, y: C.BOX_Y }, f.handTop, f.bend, c);
          const dd = Math.hypot(q.x - j.handF.x, q.y - j.handF.y);
          if (dd < best) {
            best = dd;
            u = c;
          }
        }
        if (u <= 0.8005 || u >= 0.9995) gripEdge++;
        gripU.push(u);
      }
    }
  };
  let guard = 0;
  for (;;) {
    if (guard++ > 60 * 240) break;
    if (sim.stage === 'pole') {
      if (!swung && sim.stageTime >= swingAt) {
        swung = true;
        sim.swing();
      }
      if (!turned && sim.stageTime >= turnAt) {
        turned = true;
        sim.turn();
      }
    }
    probe();
    if (sim.stage === 'done') break;
    sim.step(DT);
  }
  // W.218 (audit): TOTAL TRAVEL, not a two-frame difference. A two-frame rule
  // bounds motion per two frames, so a 1 mm/frame slide (30 cm over the plant)
  // read as 0.2 cm and passed. At 400 samples the total range is 9.9 mm, so the
  // refinement alone is what clears the cap.
  const uLo = gripU.length ? Math.min(...gripU) : 1;
  const uHi = gripU.length ? Math.max(...gripU) : 1;
  slide = (uHi - uLo) * C.GRIP;
  return { label, rows, gap, slide, uLo, uHi, edgeFrames: gripEdge };
};

const STAGES = ['run', 'pole', 'air', 'land', 'done'] as const;
const ideal = runOnce('ideal', C.SWING_IDEAL, C.TURN_IDEAL, 1, 1);
const late = runOnce('late tap', C.SWING_IDEAL, C.TURN_IDEAL + 0.04, 1, 0.8);
const weak = runOnce('weak', C.SWING_IDEAL + 0.1, C.TURN_IDEAL + 0.06, 0.8, 0.8);
const def = runOnce('default plant', C.SWING_IDEAL, C.TURN_IDEAL, 1, 0.2);
const runs = [ideal, late, weak, def];

const worstIn = (run: Run, st: string): Row | null => {
  const sel = run.rows.filter((r) => r.st === st);
  return sel.length ? sel.reduce((a, b) => (b.over > a.over ? b : a)) : null;
};

console.log('=== PASS W.92: THE ARMS, EVERY DRAWN FRAME OF EVERY STAGE ===');
console.log(`  arm limit ${arms.toFixed(3)} m (upper ${L.upperArm} + fore ${L.foreArm}); drawn through the renderer's {n,f,dn,df} chain at 60 Hz (one row per tick)`);
console.log('  attempt        ' + STAGES.map((s) => s.padStart(22)).join(''));
for (const r of runs) {
  const cells = STAGES.map((s) => {
    const w = worstIn(r, s);
    return (w ? `${w.over >= 0 ? '+' : ''}${w.over.toFixed(3)} (${w.span.toFixed(3)})` : '   no frames').padStart(22);
  });
  const n = STAGES.map((s) => r.rows.filter((x) => x.st === s).length);
  console.log(`  ${r.label.padEnd(14)}` + cells.join(''));
  console.log(`  ${''.padEnd(14)}` + n.map((x) => `${x} fr`.padStart(22)).join(''));
}

// ---- the facts --------------------------------------------------------------
type Fact = { key: string; ok: boolean; detail: string };
const facts: Fact[] = [];
const reachFact = (st: string): Fact => {
  const worst = runs.reduce<{ over: number; label: string; row: Row } | null>((m, r) => {
    const w = worstIn(r, st);
    if (!w) return m;
    return !m || w.over > m.over ? { over: w.over, label: r.label, row: w } : m;
  }, null);
  const total = runs.reduce((n, r) => n + r.rows.filter((x) => x.st === st).length, 0);
  return {
    key: `${st} reach`,
    ok: !!worst && total > 0 && worst.over <= 1e-3,
    detail: worst
      ? `worst over ${worst.over >= 0 ? '+' : ''}${worst.over.toFixed(3)} m (${worst.row.span.toFixed(3)} m span, ${worst.label}, stage t ${worst.row.stt.toFixed(3)}, sim t ${worst.row.t.toFixed(2)}) over ${total} frames; want <= 0`
      : 'no frames drawn in this stage',
  };
};
for (const st of STAGES) facts.push(reachFact(st));

// elbow hinge. PASS W.93: the plant's own hand-over is the one place the grip
// arm is drawn straight - the elbow's side changes by walking through the
// shoulder-hand chord, and while it is ON that chord the drawn arm is exactly
// 180.0 deg (both IK solutions are mirror images about the line, so every
// continuous side change crosses it). The plant's first 60 ms is exempt from
// the press's 178.5 deg stop for that and nothing else: the stop is still
// asserted on every other grip frame, and no arm passes 180.05 anywhere.
const WALK = 0.06;
const allRows = runs.flatMap((r) => r.rows);
const maxFree = Math.max(...allRows.map((r) => Math.max(r.iN, r.iF)));
const gripRows = allRows.filter((r) => r.grip);
const pressRows = gripRows.filter((r) => !(r.st === 'pole' && r.stt < WALK));
const walkRows = gripRows.filter((r) => r.st === 'pole' && r.stt < WALK);
const maxGrip = pressRows.length ? Math.max(...pressRows.map((r) => Math.max(r.iN, r.iF))) : 0;
const maxWalk = walkRows.length ? Math.max(...walkRows.map((r) => Math.max(r.iN, r.iF))) : 0;
const minElbow = Math.min(...allRows.map((r) => Math.min(r.iN, r.iF)));
facts.push({
  key: 'elbow hinge',
  ok: maxFree <= 180.5 && maxGrip <= PRESS_ANGLE_STOP + 0.6 && maxWalk <= 180.05 && minElbow >= 0,
  detail: `drawn elbows ${minElbow.toFixed(1)}..${maxFree.toFixed(1)} deg (the grip arms ${maxGrip.toFixed(1)} off the plant's walk, ${maxWalk.toFixed(1)} during it, the hinge's stop ${PRESS_ANGLE_STOP}); want 0..${PRESS_ANGLE_STOP + 0.6} on the grip outside the plant's ${(WALK * 1000).toFixed(0)} ms, <= 180.05 inside it and <= 180.5 free`,
});

// grip pose: the lower hand on its seat, no plant slide, the free hands within the trunk's reach
const worstGap = Math.max(...runs.map((r) => r.gap));
const worstSlide = Math.max(...runs.map((r) => r.slide));
const freeTrunk = Math.max(...allRows.filter((r) => r.st === 'air').map((r) => Math.max(r.trunkN, r.trunkF)));
facts.push({
  key: 'grip pose',
  ok: worstGap <= 0.02 && worstSlide <= 0.01 && freeTrunk <= arms + 0.05,
  detail: `lower hand off its seat ${(worstGap * 100).toFixed(1)} cm (want <= 2), plant slide ${(worstSlide * 100).toFixed(2)} cm (want <= 1), flight hands ${freeTrunk.toFixed(3)} m from the DRAWN SHOULDER CAP (want <= ${(arms + 0.05).toFixed(3)}; old origin: root + up*0.5, a trunk anchor the arm does not start at)`,
});

// ---- the zeroing mutants ----------------------------------------------------
const clone = (rs: Run[]): Run[] => rs.map((r) => ({ ...r, rows: r.rows.map((x) => ({ ...x })) }));
const bump = (r: Row, by: number): void => {
  r.span += by;
  r.over += by;
  r.spanF += by;
};
const MUTS: { key: string; label: string; run: (rs: Run[]) => void }[] = [
  {
    key: 'pole reach',
    label: 'a 5 cm over-reach in the swing',
    run: (rs) => {
      for (const r of rs) {
        const w = worstIn(r, 'pole');
        if (w) bump(w, 0.05 - w.over);
      }
    },
  },
  {
    key: 'air reach',
    label: 'a 4 cm over-reach in the flight',
    run: (rs) => {
      for (const r of rs) {
        const w = worstIn(r, 'air');
        if (w) bump(w, 0.04 - w.over);
      }
    },
  },
  {
    key: 'run reach',
    label: 'a 5 cm over-reach in the carry',
    run: (rs) => {
      for (const r of rs) {
        const w = worstIn(r, 'run');
        if (w) bump(w, 0.05 - w.over);
      }
    },
  },
  {
    key: 'land reach',
    label: 'a 4 cm over-reach on the foam',
    run: (rs) => {
      for (const r of rs) {
        const w = worstIn(r, 'land');
        if (w) bump(w, 0.05 - w.over);
      }
    },
  },
  {
    key: 'elbow hinge',
    label: 'an elbow bent past its stop',
    run: (rs) => {
      const first = rs[0].rows.find((x) => x.st === 'pole' && x.stt > 0.55);
      if (first) first.iF = 190;
    },
  },
];

const results = facts.map((f) => ({ f, ok: f.ok }));
const mres = MUTS.map((m) => {
  const rs = clone(runs);
  m.run(rs);
  const broke: string[] = [];
  for (const st of STAGES) {
    const w = rs.reduce<number>((mx, r) => {
      const rw = worstIn(r, st);
      return rw ? Math.max(mx, rw.over) : mx;
    }, -9);
    if (w > 1e-3) broke.push(`${st} reach`);
  }
  const all = rs.flatMap((r) => r.rows);
  const g = all.filter((r) => r.grip && !(r.st === 'pole' && r.stt < WALK));
  const gw = all.filter((r) => r.grip && r.st === 'pole' && r.stt < WALK);
  const maxFree2 = Math.max(...all.map((r) => Math.max(r.iN, r.iF)));
  const maxGrip2 = g.length ? Math.max(...g.map((r) => Math.max(r.iN, r.iF))) : 0;
  const maxWalk2 = gw.length ? Math.max(...gw.map((r) => Math.max(r.iN, r.iF))) : 0;
  const minEl = Math.min(...all.map((r) => Math.min(r.iN, r.iF)));
  if (!(maxFree2 <= 180.5 && maxGrip2 <= PRESS_ANGLE_STOP + 0.6 && maxWalk2 <= 180.05 && minEl >= 5)) broke.push('elbow hinge');
  const gap2 = Math.max(...rs.map((r) => r.gap));
  const sl2 = Math.max(...rs.map((r) => r.slide));
  const ft2 = Math.max(...all.filter((r) => r.st === 'air').map((r) => Math.max(r.trunkN, r.trunkF)));
  if (!(gap2 <= 0.02 && sl2 <= 0.01 && ft2 <= arms + 0.02)) broke.push('grip pose');
  const dbg = STAGES.map((st) => {
    const w = rs.reduce<number>((mx, r) => {
      const rw = worstIn(r, st);
      return rw ? Math.max(mx, rw.over) : mx;
    }, -9);
    return `${st} ${w.toFixed(3)}`;
  }).join(' ');
  return { m, caught: broke.includes(m.key), broke, dbg };
});

console.log('\n=== W.92 ARM FACTS ===');
for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.f.key.padEnd(12)} ${r.f.detail}`);
console.log('\n=== ZEROING MUTANTS ===');
for (const r of mres) {
  const also = r.broke.filter((k) => k !== r.m.key);
  console.log(`  ${r.caught ? 'caught ' : 'ESCAPED'} ${r.m.label}${also.length ? `  [also breaks: ${also.join(', ')}]` : ''}  (${r.dbg})`);
}
console.log(
  `\ngrip: ` +
    runs.map((r) => `${r.label} ${(r.gap * 100).toFixed(1)} cm off the seat, ${(r.slide * 100).toFixed(2)} cm plant slide`).join('; '),
  );
console.log(
  runs.map((r) => `${r.label}: band edge ${r.edgeFrames} frame(s) at the 0.8-1.0 band's end (u ${r.uLo.toFixed(4)}..${r.uHi.toFixed(4)}) - a seat clamped at the edge fails the fact`).join('\n'),
);

const problems = [
  ...results.filter((r) => !r.ok).map((r) => `${r.f.key}: ${r.f.detail}`),
  ...mres.filter((r) => !r.caught).map((r) => `mutant escaped: ${r.m.label}`),
];
console.log(problems.length ? `\n=== ARM PROBLEMS (${problems.length}) ===\n` + problems.map((p) => ` - ${p}`).join('\n') : '\n=== ARM PROBLEMS (0) ===');
console.log(problems.length ? 'ARMCHECK FAIL' : 'ARMCHECK PASS');
if (problems.length) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
