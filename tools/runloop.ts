// Runloop: the competition layer, driven end to end by the naive cue-lag bot
// (tools/bot.ts, the same bot playcheck.ts uses) at each attempt's real bar.
//
// Assertions (exit 1 on failure):
//   1. at most three attempts at any height, numbered 1..3
//   2. the bar only rises after a clear, by exactly one 0.10 m step
//   3. the run ends on the third miss at a height, with no attempt after it
//   4. the recorded best is the highest cleared height
//   5. the summary totals, rows and score line match the attempt log
//   6. the HUD's bar string equals C.BAR_H at the start of every attempt
//   7. PB persistence round-trips, and a corrupted or throwing storage falls
//      back safely without crashing
//   8. no state waits forever: a card action exists for every state, the bot's
//      every attempt finishes and every run terminates
// Each rule is also checked against a deliberately broken log (sabotage), so
// flipping any rule makes this tool fail.
import { C } from '../src/sim';
import { TUTORIAL_FORGIVE } from '../src/taps';
import { playAttempt } from './bot';
import { poolMap } from './pool';
import {
  ATTEMPTS,
  BAR_STEP,
  OPENING_BAR,
  PB_KEY,
  Run,
  TOP_BAR,
  heightText,
  readPB,
  writePB,
  type LadderRow,
  type RunSummary,
  type StorageLike,
} from '../src/run';

interface LogEvent {
  height: number;
  attempt: number;
  cleared: boolean;
  /** what the game set C.BAR_H to for this attempt */
  barH: number;
  /** what the HUD's bar readout showed at the attempt's start */
  hud: string;
}

interface CheckInput {
  log: LogEvent[];
  summary: RunSummary;
}

const $ = (h: number): string => h.toFixed(2);
const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

/** Group the log by height, in first-seen order. */
function groups(log: LogEvent[]): Array<{ height: number; events: LogEvent[] }> {
  const out: Array<{ height: number; events: LogEvent[] }> = [];
  for (const e of log) {
    const g = out.find((x) => same(x.height, e.height));
    if (g) g.events.push(e);
    else out.push({ height: e.height, events: [e] });
  }
  return out;
}

/** The mechanical rules. Every violation is a phrase another tool can print. */
function violations({ log, summary }: CheckInput): string[] {
  const p: string[] = [];
  if (!log.length) return ['the run log is empty'];
  const gs = groups(log);

  // 1. at most three attempts at a height, numbered 1..3
  for (const g of gs) {
    if (g.events.length > ATTEMPTS) p.push(`height ${$(g.height)} has ${g.events.length} attempts (max ${ATTEMPTS})`);
    g.events.forEach((e, i) => {
      if (e.attempt !== i + 1) p.push(`height ${$(g.height)} attempt ${i + 1} is numbered ${e.attempt}`);
    });
    const clears = g.events.filter((e) => e.cleared).length;
    if (clears > 1) p.push(`height ${$(g.height)} was cleared ${clears} times (a clear must move up)`);
    if (clears === 1 && g.events[g.events.length - 1].cleared === false) {
      p.push(`height ${$(g.height)} continued after a clear`);
    }
  }

  // 2. the bar only rises after a clear, by exactly one step
  for (let i = 1; i < log.length; i++) {
    const prev = log[i - 1];
    const cur = log[i];
    if (cur.height < prev.height - 1e-9) p.push(`the bar fell from ${$(prev.height)} to ${$(cur.height)}`);
    if (prev.cleared) {
      if (!same(cur.height, prev.height + BAR_STEP)) {
        p.push(`a clear at ${$(prev.height)} moved the bar to ${$(cur.height)} (want ${$(prev.height + BAR_STEP)})`);
      }
    } else if (!same(cur.height, prev.height)) {
      p.push(`the bar moved from ${$(prev.height)} to ${$(cur.height)} after a miss`);
    }
  }

  // 3. the run ends on the third miss at its height, and nothing follows —
  //    OR (W.280 1.1) it ends on the clear of the TOP_BAR rung: the ladder is
  //    capped at TOP_BAR, so a clear there ends the run ("top of the ladder").
  const last = log[log.length - 1];
  const lastGroup = gs[gs.length - 1];
  const endedAtTop = last.cleared && same(last.height, TOP_BAR) && same(lastGroup.events[lastGroup.events.length - 1].height, TOP_BAR);
  if (summary.failed !== null) {
    if (!same(summary.failed, last.height)) p.push(`the summary's failed height ${$(summary.failed)} is not the last attempt's ${$(last.height)}`);
    if (!endedAtTop) {
      if (lastGroup.events.length !== ATTEMPTS || lastGroup.events.some((e) => e.cleared)) {
        p.push(`the run is over but ${$(last.height)} does not have exactly ${ATTEMPTS} misses`);
      }
      if (last.cleared) p.push('the run ended on a clear');
    }
  } else {
    if (lastGroup.events.length >= ATTEMPTS && lastGroup.events.every((e) => !e.cleared)) {
      p.push(`three misses at ${$(last.height)} did not end the run`);
    }
  }

  // 4. best = the highest cleared height
  const clearedHeights = log.filter((e) => e.cleared).map((e) => e.height);
  const maxClear = clearedHeights.length ? Math.max(...clearedHeights) : null;
  const recorded = summary.best;
  if (maxClear === null ? recorded !== null : recorded === null || !same(recorded, maxClear)) {
    p.push(`best is ${recorded === null ? 'none' : $(recorded)} but the highest clear is ${maxClear === null ? 'none' : $(maxClear)}`);
  }

  // 5. the summary's counts, rows and score line match the log
  if (summary.totalAttempts !== log.length) p.push(`summary has ${summary.totalAttempts} attempts, log has ${log.length}`);
  const clears = log.filter((e) => e.cleared).length;
  const misses = log.length - clears;
  if (summary.clears !== clears) p.push(`summary has ${summary.clears} clears, log has ${clears}`);
  if (summary.misses !== misses) p.push(`summary has ${summary.misses} misses, log has ${misses}`);
  const rowsWithResults = summary.rows.filter((r) => r.results.length > 0);
  if (rowsWithResults.length !== gs.length) {
    p.push(`summary has ${rowsWithResults.length} attempted rows, log has ${gs.length}`);
  } else {
    for (let i = 0; i < gs.length; i++) {
      const row: LadderRow = rowsWithResults[i];
      const g = gs[i];
      if (!same(row.height, g.height)) {
        p.push(`summary row ${i} is ${$(row.height)}, log is ${$(g.height)}`);
        continue;
      }
      const want = g.events.map((e) => (e.cleared ? 'clear' : 'miss')).join(',');
      if (row.results.join(',') !== want) p.push(`summary row ${$(row.height)} marks ${row.results.join(',')}, log ${want}`);
    }
  }
  if (summary.failed !== null) {
    const expected = endedAtTop
      ? `${summary.best !== null ? $(summary.best) + ' cleared' : 'no height cleared'} · top of the ladder`
      : summary.best !== null
        ? `${$(summary.best)} cleared · ${$(summary.failed)} — ${ATTEMPTS} misses`
        : `no height cleared · ${$(summary.failed)} — ${ATTEMPTS} misses`;
    if (summary.scoreLine !== expected) p.push(`score line is "${summary.scoreLine}", want "${expected}"`);
  }

  // 6. the HUD string the player saw is the bar the sim used
  for (const e of log) {
    if (e.hud !== heightText(e.barH)) p.push(`HUD shows "${e.hud}" while the sim bar is ${$(e.barH)} at ${$(e.height)}`);
    if (!same(e.barH, e.height)) p.push(`attempt bar ${$(e.barH)} is not the run height ${$(e.height)}`);
  }
  return p;
}

// --------------------------------------------------------------- driving -- //

/** Play one attempt at the run's current height with the naive bot. */
function play(run: Run, seed: number, cueLag: boolean): { event: LogEvent; cleared: boolean; attemptBar: number } {
  // the game's one assignment, before the sim is reset: the run's bar is C.BAR_H
  C.BAR_H = run.height;
  const attemptBar = C.BAR_H;
  const hud = heightText(run.height);
  const event: LogEvent = { height: run.height, attempt: run.attempt, cleared: false, barH: attemptBar, hud };
  const forgive = run.attempt === 1 ? TUTORIAL_FORGIVE : 1;
  const res = playAttempt(seed, forgive, { barH: run.height, cueLag });
  event.cleared = res.cleared;
  return { event, cleared: res.cleared, attemptBar };
}

function drive(seed: number, cueLag: boolean): { run: Run; log: LogEvent[] } {
  const run = new Run(new MemoryStorage());
  const log: LogEvent[] = [];
  let guard = 0;
  while (!run.over && guard < 40) {
    const { event, cleared } = play(run, seed * 1000 + guard, cueLag);
    log.push(event);
    run.record(cleared);
    guard++;
  }
  if (!run.over) throw new Error(`seed ${seed}: run never ended after ${guard} attempts`);
  return { run, log };
}

function scripted(outcomes: boolean[], storage: StorageLike | null = null): { run: Run; log: LogEvent[] } {
  const run = new Run(storage);
  const log: LogEvent[] = [];
  for (const cleared of outcomes) {
    if (run.over) break;
    C.BAR_H = run.height;
    log.push({ height: run.height, attempt: run.attempt, cleared, barH: C.BAR_H, hud: heightText(run.height) });
    run.record(cleared);
  }
  return { run, log };
}

/** A localStorage-shaped store for the round-trip tests. */
class MemoryStorage implements StorageLike {
  private m = new Map<string, string>();
  getItem(key: string): string | null {
    return this.m.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.m.set(key, value);
  }
}

const thrower: StorageLike = {
  getItem() {
    throw new Error('storage blocked');
  },
  setItem() {
    throw new Error('storage blocked');
  },
};

// ------------------------------------------------------------- the tool -- //

let failed = false;
const check = (ok: boolean, msg: string): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failed = true;
};

console.log('Runloop — whole runs with the naive cue-lag bot, at each attempt\'s real bar');
console.log('');

// real whole runs, ending on the third miss at the height the bot cannot clear
// W.280 6.5: each whole run is independent of the others; play them in the
// process pool and keep the plain data the checks below read (the log, the
// best, the attempt count and the summary).
type Driven = { log: LogEvent[]; best: number | null; totalAttempts: number; summary: RunSummary };
const playRun = (job: { seed: number; cueLag: boolean }): Driven => {
  const { run, log } = drive(job.seed, job.cueLag);
  return { log, best: run.best, totalAttempts: run.totalAttempts, summary: run.summary() };
};
const runJobs = [1, 2, 3, 4].map((seed) => ({ seed, cueLag: true })).concat([{ seed: 7, cueLag: false }]);
const driven: Driven[] = await poolMap('runs', './runloop.ts', runJobs, playRun);

let hudChecked = 0;
let runCount = 0;
for (const seed of [1, 2, 3, 4]) {
  const { log, best, totalAttempts, summary } = driven[runCount];
  runCount++;
  hudChecked += log.length;
  const gs = groups(log);
  const line = gs
    .map((g) => `${$(g.height)} ${g.events.map((e) => (e.cleared ? '✓' : '✗')).join('')}`)
    .join(' · ');
  console.log(
    `run ${seed}: ${line}  →  best ${best !== null ? $(best) : '—'} · ${totalAttempts} attempts · "${summary.scoreLine}"`,
  );
  const p = violations({ log, summary });
  check(p.length === 0, `run ${seed} obeys every rule${p.length ? ' — ' + p.join('; ') : ''}`);
  check(log.every((e) => same(e.barH, e.height)), `run ${seed}: every attempt used the run's height as C.BAR_H`);
  check(log.every((e) => e.hud === heightText(e.barH)), `run ${seed}: every attempt's HUD string equalled C.BAR_H`);
}
check(runCount === 4, `played ${runCount} complete runs`);
check(hudChecked > 0, `${hudChecked} attempts: HUD bar string === C.BAR_H at the start of each`);

// a practised run too: the rules are not particular to the naive reader
{
  const { log, best, totalAttempts, summary } = driven[4];
  const p = violations({ log, summary });
  check(p.length === 0, `practised run 7 obeys every rule${p.length ? ' — ' + p.join('; ') : ''}`);
  console.log(`practised run 7: best ${best !== null ? $(best) : '—'} · ${totalAttempts} attempts`);
}

// ------------------------------------------------------ sabotage checks -- //
// Each is the valid base run with one rule flipped; the checker must catch it.
const base = scripted([true, true, false, false, false]); // 4.60 ✓, 4.70 ✓, 4.80 ✗✗✗
const baseSummary = base.run.summary();
check(violations({ log: base.log, summary: baseSummary }).length === 0, 'base run is clean');
const clone = (log: LogEvent[]): LogEvent[] => log.map((e) => ({ ...e }));

const sabotage: Array<{ name: string; input: CheckInput }> = [
  {
    name: 'run ends on a clear below the top of the ladder',
    input: {
      log: clone(base.log).slice(0, 2),
      summary: {
        ...baseSummary,
        best: 4.7,
        failed: 4.7,
        rows: [
          { height: 4.6, results: ['clear'] as LadderRow['results'] },
          { height: 4.7, results: ['clear'] as LadderRow['results'] },
        ],
        totalAttempts: 2,
        clears: 2,
        misses: 0,
        scoreLine: '4.70 cleared · top of the ladder',
      },
    },
  },
  {
    name: 'four attempts at one height',
    input: {
      log: [...clone(base.log), { height: 4.8, attempt: 4, cleared: false, barH: 4.8, hud: '4.80' }],
      summary: baseSummary,
    },
  },
  {
    name: 'bar rises after a miss',
    input: {
      log: [...clone(base.log), { height: 4.9, attempt: 1, cleared: true, barH: 4.9, hud: '4.90' }],
      summary: baseSummary,
    },
  },
  {
    name: 'bar jumps two steps after a clear',
    input: {
      log: [
        { height: 4.6, attempt: 1, cleared: true, barH: 4.6, hud: '4.60' },
        { height: 4.8, attempt: 1, cleared: true, barH: 4.8, hud: '4.80' },
        ...base.log.slice(2),
      ],
      summary: baseSummary,
    },
  },
  {
    name: 'run continues after three misses',
    input: {
      log: [...clone(base.log), { height: 4.9, attempt: 1, cleared: false, barH: 4.9, hud: '4.90' }],
      summary: { ...baseSummary, failed: null, scoreLine: '' },
    },
  },
  {
    name: 'best is not the highest clear',
    input: { log: base.log, summary: { ...baseSummary, best: 4.8 } },
  },
  {
    name: 'summary attempt total is wrong',
    input: { log: base.log, summary: { ...baseSummary, totalAttempts: 6 } },
  },
  {
    name: 'score line quotes the wrong height',
    input: { log: base.log, summary: { ...baseSummary, scoreLine: '4.70 cleared · 4.90 — 3 misses' } },
  },
  {
    name: 'HUD bar string is truncated',
    input: { log: [{ ...base.log[0], hud: '4.6' }, ...clone(base.log.slice(1))], summary: baseSummary },
  },
  {
    name: 'attempt bar is not the run height',
    input: { log: [{ ...base.log[0], barH: 4.65 }, ...clone(base.log.slice(1))], summary: baseSummary },
  },
];
for (const s of sabotage) {
  const p = violations(s.input);
  check(p.length > 0, `sabotage "${s.name}" caught${p.length ? ' — ' + p[0] : ''}`);
}

// ------------------------------------------------------- PB round trips -- //
{
  const mem = new MemoryStorage();
  writePB(4.7, mem);
  check(readPB(mem) === 4.7, 'PB write/read round-trips 4.70');
  const r1 = new Run(mem);
  check(r1.pb === 4.7, 'a new Run loads the stored 4.70 PB');
  r1.record(true); // 4.60, below the stored PB
  check(r1.pb === 4.7 && r1.summary().isPB === false, 'a lower run keeps the stored PB and does not mark it as new');
  r1.record(true); // 4.70, ties the PB
  check(r1.best === 4.7 && r1.summary().isPB === true, 'tying the PB marks it as the personal best');
  r1.record(true); // 4.80, a new PB
  check(r1.pb === 4.8 && mem.getItem(PB_KEY) === '4.80', 'a new best writes 4.80 to storage');
  const r2 = new Run(mem);
  check(r2.pb === 4.8, 'a second Run loads the new 4.80 PB');
}
for (const bad of ['not-a-number', '-4', '99', 'NaN', 'Infinity', '', '   ']) {
  const mem = new MemoryStorage();
  mem.setItem(PB_KEY, bad);
  const r = new Run(mem);
  check(r.pb === null, `corrupted PB ${JSON.stringify(bad)} falls back to no PB`);
}
{
  const r = new Run(thrower);
  check(r.pb === null, 'a throwing storage reads as no PB');
  r.record(true);
  check(r.best === 4.6, 'a throwing storage still lets the run play and keeps the in-memory best');
}
check(readPB(null) === null, 'a missing storage reads as no PB');

// ----------------------------------------------------- no dead-end state -- //
{
  // every outcome state has a visible action and a working key
  const states: string[] = [];
  const r = new Run(new MemoryStorage());
  const label = (): void => {
    states.push(`${r.lastResult}@${$(r.lastHeight)}#${r.lastAttempt}`);
    check(
      !!r.actionLabel() && !!r.actionKey() && !!r.nextLine() && !!r.cardVerdict(),
      `state ${r.lastResult} attempt ${r.lastAttempt} has an action, key and card copy`,
    );
  };
  r.record(true); // 4.60 clear, up to 4.70
  label();
  r.record(false); // 4.70 attempt 1 miss
  label();
  r.record(false); // 4.70 attempt 2 miss
  label();
  r.record(false); // 4.70 attempt 3 miss, run over
  label();
  check(r.over && r.actionLabel() === 'NEW RUN', 'the over state offers NEW RUN');
  check(r.actionKey() === 'SPACE', 'the over state offers a working key (SPACE)');
  check(r.nextLine() === r.cardSub(0, true, false), 'the over HUD and card quote the same line');
  r.reset();
  check(!r.over && r.height === OPENING_BAR && r.attempt === 1, 'NEW RUN resets to the opening height and attempt 1');
  check(r.actionLabel() === 'NEXT ATTEMPT', 'a fresh run still offers NEXT ATTEMPT on its result card');
  check(states.some((s) => s.endsWith('#3')), 'the state sweep reached a third attempt');
}

// -------------------------------------------------------- no-clear run -- //
{
  const r = new Run(null);
  r.record(false);
  r.record(false);
  r.record(false);
  const s = r.summary();
  check(
    s.best === null && s.scoreLine === `no height cleared · ${$(OPENING_BAR)} — ${ATTEMPTS} misses`,
    'a run with no clear says so in its score line',
  );
  check(r.cardHeight() === null && r.cardVerdict() === 'RUN OVER' && r.actionLabel() === 'NEW RUN', 'a no-clear run ends on NEW RUN');
  check(r.nextLine() === 'run over — no height cleared' && r.cardSub(0, true, false) === r.nextLine(), 'the HUD and card agree on a no-clear run');
}

if (failed) {
  console.error('\nRUNLOOP FAILED');
  (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
} else {
  console.log('\nPASS: the run loop keeps three attempts per bar, steps exactly 0.10 m on a clear, ends on the third miss, records the true best and summary, and never strands a state');
}
