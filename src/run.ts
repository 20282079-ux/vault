// The run/competition layer around one vault: opening bar 4.60 m, 0.10 m
// steps, three attempts at each height. A clear moves up immediately; three
// misses at a height end the run. This module owns the state, the copy and the
// personal best so tools/runloop.ts can drive whole runs without a DOM.
export const OPENING_BAR = 4.6;
export const BAR_STEP = 0.1;
/** W.280 1.1: the top of the modelled ladder. The plan's tables and the
 *  perfect-vault clearance are defined through 6.00 m; above it the run ends. */
export const TOP_BAR = 6.0;
export const ATTEMPTS = 3;
export const PB_KEY = 'vaultr.pb';

export type AttemptOutcome = 'clear' | 'miss';

export interface LadderRow {
  height: number;
  results: AttemptOutcome[];
}

export interface RunSummary {
  best: number | null;
  failed: number | null;
  rows: LadderRow[];
  totalAttempts: number;
  clears: number;
  misses: number;
  pb: number | null;
  isPB: boolean;
  scoreLine: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Heights are metres on the 10 cm grid; round every step so 4.6 + 0.1 is
 *  never 4.699999999999999 and the HUD, the sim and the summary agree. */
export function roundHeight(h: number): number {
  return Math.round(h * 100) / 100;
}

/** localStorage when the browser offers it. A sandboxed frame or private mode
 *  can throw on the property access itself, and a missing PB is a working game. */
export function defaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** A stored PB is a height in metres. Anything unparsable, non-finite or out
 *  of range is ignored rather than trusted (a corrupted value must not crash
 *  the game or become a fake PB). */
export function readPB(storage: StorageLike | null): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PB_KEY);
    if (raw === null || raw.trim() === '') return null;
    const v = Number(raw);
    if (!Number.isFinite(v) || v < 2 || v > 12) return null;
    return roundHeight(v);
  } catch {
    return null;
  }
}

export function writePB(pb: number, storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(PB_KEY, pb.toFixed(2));
  } catch {
    // storage full or blocked: the run still works, the PB just will not stick
  }
}

export const heightText = (h: number): string => h.toFixed(2);
export const heightLine = (h: number): string => `${heightText(h)} m`;
export const nextBar = (h: number): number => roundHeight(Math.min(TOP_BAR, h + BAR_STEP));
export const nextBarText = (h: number): string => (h >= TOP_BAR ? 'top of the ladder' : `next bar ${heightText(nextBar(h))} m`);
export const attemptText = (n: number): string => `${n} of ${ATTEMPTS} attempts`;

/** The three dots of a height: completed attempts keep their result, the
 *  attempt being played is outlined, and the rest are empty. */
export function dotStates(row: LadderRow, current: number, over = false): Array<'clear' | 'miss' | 'current' | 'open'> {
  return [0, 1, 2].map((i) => {
    const r = row.results[i];
    if (r) return r;
    return !over && i === current - 1 ? 'current' : 'open';
  });
}

export class Run {
  height: number = OPENING_BAR;
  attempt = 1;
  best: number | null = null;
  over = false;
  /** W.280 1.1: the run ended by clearing the top bar */
  atTop = false;
  /** every attempted height, in order; the last row is the height in progress */
  rows: LadderRow[] = [{ height: OPENING_BAR, results: [] }];
  pb: number | null;
  /** the attempt that just finished, for the confirmation and the result card */
  lastResult: AttemptOutcome | null = null;
  lastHeight = OPENING_BAR;
  lastAttempt = 1;
  lastRow: LadderRow = { height: OPENING_BAR, results: [] };
  private storage: StorageLike | null;

  constructor(storage: StorageLike | null = defaultStorage()) {
    this.storage = storage;
    this.pb = readPB(storage);
  }

  get row(): LadderRow {
    return this.rows[this.rows.length - 1];
  }

  get totalAttempts(): number {
    return this.rows.reduce((n, r) => n + r.results.length, 0);
  }

  get clears(): number {
    return this.rows.reduce((n, r) => n + r.results.filter((x) => x === 'clear').length, 0);
  }

  get misses(): number {
    return this.rows.reduce((n, r) => n + r.results.filter((x) => x === 'miss').length, 0);
  }

  /** Record the finished attempt. A clear raises the bar by exactly one step
   *  and starts the new height; a miss keeps the bar and either moves to the
   *  next attempt or ends the run on the third. */
  record(cleared: boolean): void {
    if (this.over) throw new Error('run is over');
    const row = this.row;
    const result: AttemptOutcome = cleared ? 'clear' : 'miss';
    row.results.push(result);
    this.lastResult = result;
    this.lastHeight = this.height;
    this.lastAttempt = row.results.length;
    // a copy: a clear replaces the live row with the next height's row
    this.lastRow = { height: row.height, results: row.results.slice() };
    if (cleared) {
      if (this.best === null || this.height > this.best) this.best = this.height;
      if (this.pb === null || this.height > this.pb) {
        this.pb = this.height;
        writePB(this.pb, this.storage);
      }
      if (this.height >= TOP_BAR) {
        this.over = true;
        this.atTop = true;
      } else {
        this.height = nextBar(this.height);
        this.attempt = 1;
        this.rows.push({ height: this.height, results: [] });
      }
    } else if (row.results.length >= ATTEMPTS) {
      this.attempt = ATTEMPTS;
      this.over = true;
    } else {
      this.attempt = row.results.length + 1;
    }
  }

  reset(): void {
    this.height = OPENING_BAR;
    this.attempt = 1;
    this.best = null;
    this.over = false;
    this.atTop = false;
    this.rows = [{ height: OPENING_BAR, results: [] }];
    this.lastResult = null;
    this.lastHeight = OPENING_BAR;
    this.lastAttempt = 1;
    this.lastRow = { height: OPENING_BAR, results: [] };
  }

  summary(): RunSummary {
    const best = this.best;
    const isPB = best !== null && this.pb !== null && best >= this.pb - 1e-9;
    const scoreLine = this.over
      ? this.atTop
        ? `${best !== null ? heightText(best) + ' cleared' : 'no height cleared'} · top of the ladder`
        : `${best !== null ? heightText(best) + ' cleared · ' : 'no height cleared · '}${heightText(this.height)} — ${ATTEMPTS} misses`
      : '';
    return {
      best,
      failed: this.over ? this.height : null,
      rows: this.rows.map((r) => ({ height: r.height, results: r.results.slice() })),
      totalAttempts: this.totalAttempts,
      clears: this.clears,
      misses: this.misses,
      pb: this.pb,
      isPB,
      scoreLine,
    };
  }

  /** The end-of-run line, shared by the HUD and the result card so they can
   *  never disagree on the score. */
  private overLine(): string {
    if (this.best !== null) return `run over — best ${heightLine(this.best)}${this.atTop ? ' · top of the ladder' : ''}`;
    return 'run over — no height cleared';
  }

  /** The result card's next-action line: always the next attempt or the end
   *  of the run, never an empty string. */
  nextLine(): string {
    if (this.over) return this.overLine();
    if (this.lastResult === 'clear') return `next bar ${heightLine(this.height)} · attempt 1 of ${ATTEMPTS}`;
    return `attempt ${this.attempt} of ${ATTEMPTS} · ${heightText(BAR_STEP)} m to go`;
  }

  actionLabel(): string {
    return this.over ? 'NEW RUN' : 'NEXT ATTEMPT';
  }

  actionKey(): string {
    return 'SPACE';
  }

  /** The big number on the card: the attempt's bar, or the best at the end. */
  cardHeight(): number | null {
    return this.over ? this.best : this.lastHeight;
  }

  cardVerdict(): string {
    return this.over ? 'RUN OVER' : this.lastResult === 'clear' ? 'CLEARED' : 'MISSED';
  }

  cardSub(margin: number, barHit: boolean, near: boolean): string {
    if (this.over) return this.overLine();
    if (this.lastResult === 'clear') {
      return near
        ? `Clipped the bar — it stayed up · ${Math.max(0, margin).toFixed(2)} m`
        : `Clean clearance · ${Math.max(0, margin).toFixed(2)} m over the bar`;
    }
    return barHit ? 'You caught the bar on the way over' : 'Not high enough for the bar';
  }
}

