import {
  C,
  GRADE_Q,
  VaultSim,
  clamp,
  lerp,
  smooth,
  type Frame,
  type Vec,
} from './sim';
import { BEAT_COPY, CALL, CORE_OUT, ZONE_IN, ZONE_OUT, beatDriftR, cueCall, plantLiveAt, ringLiveAt, ringR, tapWindowState } from './cues';
import { capByOutcome, formatOffset, judge, labelFor, plantErr, runBeatOffset, tapQuality, TUTORIAL_FORGIVE, type Beat, type Tap } from './taps';
import { ATTEMPTS, OPENING_BAR, Run, attemptText, dotStates, heightLine, heightText, nextBarText } from './run';
import { Renderer, type Cam, type Ring } from './render';
import { Camera as CameraRig, type Viewport } from './camera';
import { L } from './rig';
import { Sfx } from './audio';

// W.280 5.2: Vite replaces `import.meta.env.DEV` with a literal in a production
// build, so every branch behind DEV (the dev-only ?auto still mode and the debug
// camera) is removed from the shipped bundle. DEV is true in `vite dev` and tsx.
declare global {
  interface ImportMeta {
    readonly env: { readonly DEV: boolean };
  }
}
const DEV = import.meta.env.DEV;
/** dev-only query (never read in production: QUERY is null there) */
const QUERY = DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
/** dev-only still mode: ?auto=1&s=pole&t=1.1&cam=0.6,3,105 */
const AUTO = !!QUERY && QUERY.has('auto');
const SHOT_STAGE = QUERY?.get('s') ?? 'pole';
const SHOT_T = QUERY?.has('t') ? parseFloat(QUERY.get('t') ?? '0') : NaN;
const SHOT_X = QUERY?.has('x') ? parseFloat(QUERY.get('x') ?? '0') : NaN;
const DEBUG_CAM = QUERY?.has('cam') ? (QUERY.get('cam') ?? '').split(',').map(Number) : null;

type Mode = 'title' | 'run' | 'vault' | 'result';

type CueKind = 'rhythm' | 'plant' | 'swing' | 'turn';

interface Cue {
  id: CueKind;
  kicker: string;
  action: string;
  phase: string;
  sub?: string;
  tone: 'run' | 'plant' | 'swing' | 'turn';
  compact?: boolean;
}

const CUES: Record<CueKind, Cue> = {
  rhythm: { id: 'rhythm', kicker: 'RHYTHM', action: 'TAP', phase: 'ON THE BEAT', sub: 'as the ring closes on gold', tone: 'run', compact: true },
  plant: { id: 'plant', kicker: 'PLANT', action: 'TAP', phase: 'PLANT', sub: CALL.plantApproach, tone: 'plant' },
  // swing/turn subs are the live call, filled by updateCueSub from cueCall()
  swing: { id: 'swing', kicker: 'SWING', action: 'TAP', phase: 'SWING', tone: 'swing' },
  turn: { id: 'turn', kicker: 'TURN', action: 'TAP', phase: 'TURN', tone: 'turn' },
};

// Every cue ring shrinks exactly with the timing quality, so "the ring is in
// the gold zone" means "GREAT or better" and the brighter core is a perfect
// tap. src/cues.ts owns that geometry and the grade table; the athlete's form
// never changes with any of this.

const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

export class Game {
  private sim = new VaultSim();
  // W.274: the game draws the canonical 60 Hz tick rows (one pose chain at any refresh rate).
  private renderer: Renderer;
  private sfx = new Sfx();
  private mode: Mode = 'title';
  private last = 0;
  private acc = 0;
  private cam = new CameraRig();
  private rings: Ring[] = [];
  private trail: Vec[] = [];
  private trailT = 0;
  private flash = 0;
  private resultTimer = -1;
  private run = new Run();
  private muted = false;
  /** the first attempt at each height is the teaching attempt */
  private tutorial = false;
  /** the height the HUD shows (it counts up when a new bar is set) */
  private barShown = OPENING_BAR;
  private barTween: { from: number; to: number; t: number } | null = null;
  /** a short gold pulse around the crossbar after a new bar is set */
  private barFlash = 0;
  private barFlashTone: 'clear' | 'miss' | 'reset' = 'reset';
  /** the result confirmation before the card: gold for a clear, ember for a miss */
  private confirmTone: 'clear' | 'miss' = 'clear';
  private verdictTimer = -1;
  /** which beat the corner verdict belongs to (null when hidden) */
  private verdictBeat: Beat | null = null;
  private helpOpen = false;

  // perfect vault: the ideal inputs, paused and stepped at will so every phase
  // of the animation and the physics can be inspected up close
  private inspect = false;
  private inspectPaused = false;
  private inspectSpeed = 1;
  private inspectStep = 0;
  private inspectPeak = -9;

  // input bookkeeping
  private runSum = 0;
  private runCount = 0;
  private lastBeatIdx = -99;
  private plantQ = 0.2;
  private plantClicked = false;
  private swingClicked = false;
  private turnClicked = false;
  private plantEarly = false;
  private swingEarly = false;
  private turnEarly = false;
  private swingQ = 0;
  private turnQ = 0;
  private lastTap = -1;
  private swingMissed = false;
  private turnMissed = false;
  private toastTimer = -1;

  // slow-motion decisions
  private timeScale = 1;
  private slowTarget = 1;
  private cueId = '';

  private el = {
    hud: $('#hud'),
    title: $('#title'),
    result: $('#result'),
    prompt: $('#prompt'),
    promptTitle: $('#prompt-title'),
    promptSub: $('#prompt-sub'),
    promptKey: document.querySelector('.prompt-key') as HTMLElement,
    barHeight: $('#bar-height'),
    barState: $('#bar-state'),
    barLine: document.querySelector('.bar-line') as HTMLElement,
    runAttempt: $('#run-attempt'),
    runBest: $('#run-best'),
    runNext: $('#run-next'),
    dots: $('#attempt-dots'),
    titleRun: $('#title-run'),
    resRunline: $('#result-runline'),
    runSummary: $('#run-summary'),
    runScore: $('#run-score'),
    ladder: $('#ladder'),
    sumBest: $('#sum-best'),
    sumAttempts: $('#sum-attempts'),
    sumPb: $('#sum-pb'),
    pbChip: $('#pb-chip'),
    resultDetail: $('#result-detail'),
    retry: $('#retry'),
    retryLabel: $('#retry-label'),
    verdict: $('#result-verdict'),
    resHeight: $('#result-height'),
    resSub: $('#result-sub'),
    grades: $('#grades'),
    statPeak: $('#stat-peak'),
    statMargin: $('#stat-margin'),
    statAir: $('#stat-air'),
    toast: $('#toast'),
    toastMain: $('#toast-main'),
    toastSub: $('#toast-sub'),
    cue: $('#cue'),
    cueKicker: $('#cue-kicker'),
    cueAction: $('#cue-action'),
    cuePhase: $('#cue-phase'),
    cueSub: $('#cue-sub'),
    cueCoach: $('#cue-coach'),
    tutorial: $('#tutorial'),
    verdictStrip: $('#verdict'),
    verdictLabel: $('#verdict-label'),
    verdictOffset: $('#verdict-offset'),
    verdictReason: $('#verdict-reason'),
    help: $('#help'),
    helpBtn: $('#help-btn'),
    helpClose: $('#help-close'),
    helpRows: $('#help-rows'),
    sound: $('#sound'),
    soundWave: $('#sound-wave'),
    soundMute: $('#sound-mute'),
    inspect: $('#inspect'),
    perfect: $('#perfect'),
    insStage: $('#insp-stage'),
    insPlant: $('#insp-plant'),
    insSwing: $('#insp-swing'),
    insTurn: $('#insp-turn'),
    insPole: $('#insp-pole'),
    insArm: $('#insp-arm'),
    insCm: $('#insp-cm'),
    insBar: $('#insp-bar'),
  };

  constructor(private canvas: HTMLCanvasElement) {
    // The HUD's keycaps are the one label that has to change with the input
    // device: on a phone the only control is a tap anywhere on the stage.
    // A touchscreen laptop with a mouse is still a desktop: only a device with
    // no hover and a coarse pointer gets the phone UI.
    const touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
    document.documentElement.classList.toggle('touch', touch);
    if (touch) {
      const kbd = this.el.promptKey.querySelector('.kbd');
      if (kbd) kbd.textContent = 'TAP';
    }
    // the help overlay's rows come from the same beat table as the coach lines
    const order = ['rhythm', 'plant', 'swing', 'turn'] as const;
    this.el.helpRows.innerHTML = order
      .map((id) => `<div><b>${BEAT_COPY[id].label}</b><span>${BEAT_COPY[id].line}</span><em>${BEAT_COPY[id].role}</em></div>`)
      .join('');
    this.renderer = new Renderer(canvas);
    // W.274: the game draws the canonical 60 Hz tick rows, one pose chain at any refresh rate
    this.sim.tickDraw = true;
    // the opening height is the bar the first attempt will use; set it before
    // the first sim reset so the title scene and the HUD agree
    C.BAR_H = this.run.height;
    this.sim.reset();
    this.bind();
    this.setCueDOM(CUES.plant);
    this.barShown = this.run.height;
    this.el.barHeight.textContent = heightText(this.run.height);
    this.syncRunHud('attempt');
    this.syncTitle();
    // W.280 5.1: the run's stride: a light footstep on each foot plant, from
    // the sim's own footfall beat (onFootstrike). The plant, swing, release,
    // bar and landing already have their own sfx calls in game.ts, so the sim's
    // onTakeoff/onSwing/onRelease/onBarHit/onLand/onStrideCycle callbacks stay
    // unwired here (wiring them would play every one of those twice).
    this.sim.onFootstrike = () => {
      if (this.mode === 'run' || this.mode === 'vault') this.sfx.footstep();
    };
    window.addEventListener('resize', () => this.renderer.resize());
    if (DEV && AUTO) {
      // Dev still mode: no title, no await, no user gesture. Begin the attempt
      // synchronously so the very first frame is the vault, then strip the
      // prompts that belong to play (the HUD's bar/attempt readout stays).
      this.beginAttempt(false);
      // ?seek=<seconds>: run the attempt forward to the still in one go. The
      // still's own pause (s/t) stops it. Without this the frame only arrives
      // at wall-clock speed, which a background tab throttles to a crawl — the
      // shot script cannot tell what it is looking at.
      if (QUERY?.has('seek')) {
        const steps = Math.round((parseFloat(QUERY.get('seek') ?? '0') || 0) * 240);
        for (let i = 0; i < steps && !this.paused; i++) this.stepSim(1 / 240);
      }
      this.el.hud.classList.add('on');
      this.el.prompt.classList.remove('on');
      this.el.cue.classList.remove('on', 'hot', 'swap');
      this.el.toast.classList.remove('on');
      this.toastTimer = -1;
      this.el.tutorial.classList.remove('on');
      this.hideOverlay(this.el.result);
    }
    (window as unknown as { __vault: Game }).__vault = this;
    requestAnimationFrame(this.loop);
  }

  private bind(): void {
    const start = () => {
      if (this.mode !== 'title') return;
      this.sfx.init();
      this.sfx.resume();
      // a run that ended while the title was showing starts fresh
      if (this.run.over) this.run.reset();
      this.beginAttempt();
    };
    $('#start').addEventListener('click', (e) => {
      e.stopPropagation();
      start();
    });
    this.el.retry.addEventListener('click', (e) => {
      e.stopPropagation();
      this.advanceResult();
    });
    this.el.helpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.el.helpBtn.blur();
      this.toggleHelp();
    });
    this.el.helpClose.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeHelp();
    });
    this.el.perfect.addEventListener('click', (e) => {
      e.stopPropagation();
      // the button must not keep focus: its default activation would fire on
      // every later Space, restarting the vault instead of pausing it
      this.el.perfect.blur();
      this.beginInspect();
    });
    this.el.sound.addEventListener('click', (e) => {
      e.stopPropagation();
      this.muted = !this.muted;
      this.sfx.init();
      this.sfx.setMuted(this.muted);
      this.el.soundWave.style.display = this.muted ? 'none' : 'block';
      this.el.soundMute.style.display = this.muted ? 'block' : 'none';
    });
    document.querySelector('#replay')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.restart();
    });

    // The title and result overlays cover the canvas, so the canvas can never
    // receive the "tap anywhere" they advertise. Wire the overlays themselves.
    this.el.title.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      start();
    });
    this.el.result.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      this.tap();
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'KeyH') {
        e.preventDefault();
        this.toggleHelp();
        return;
      }
      if (this.helpOpen) {
        // the overlay freezes the vault: only closing, or a deliberate restart
        if (e.code === 'Escape') this.closeHelp();
        else if (e.code === 'KeyR') {
          this.closeHelp();
          this.restart();
        }
        return;
      }
      if (e.code === 'KeyV') {
        e.preventDefault();
        if (this.inspect) this.exitInspect();
        else this.beginInspect();
        return;
      }
      if (this.inspect) {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          this.inspectPaused = !this.inspectPaused;
          return;
        }
        if (e.code === 'ArrowRight') {
          e.preventDefault();
          this.inspectStep += e.shiftKey ? 16 : 1;
          this.inspectPaused = true;
          // drop the running frame's leftover fraction so a step is exactly
          // the advertised 1 (or 16) frames
          this.acc = 0;
          return;
        }
        if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
          e.preventDefault();
          this.inspectSpeed = clamp(this.inspectSpeed * (e.code === 'BracketRight' ? 1.25 : 0.8), 0.05, 1);
          return;
        }
        if (e.code === 'KeyR') {
          this.beginInspect();
          return;
        }
        return;
      }
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (this.mode === 'title') start();
        else this.tap();
      } else if (e.code === 'KeyR') {
        this.restart();
      } else if (e.code === 'KeyM') {
        this.el.sound.click();
      }
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.mode === 'title') start();
      else this.tap();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.last = performance.now();
    });
  }

  // -------------------------------------------------------------- flow ----

  /** One owner for overlay visibility: the class runs the opacity transition,
   *  while inert + aria-hidden take the hidden controls out of the tab order
   *  and the accessibility tree (opacity alone leaves both behind). */
  private showOverlay(el: HTMLElement): void {
    el.classList.remove('hidden');
    el.removeAttribute('inert');
    el.setAttribute('aria-hidden', 'false');
  }

  private hideOverlay(el: HTMLElement): void {
    // aria-hidden is ignored (and warns) when focus is still inside; drop it to
    // the page before the overlay hides so the controls leave together
    if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    el.classList.add('hidden');
    el.setAttribute('inert', '');
    el.setAttribute('aria-hidden', 'true');
  }

  /** `playable` is false for the inspector's dry run: viewing the perfect
   *  vault must not spend the height's teaching attempt. */
  private beginAttempt(playable = true): void {
    this.inspect = false;
    this.inspectPaused = false;
    this.paused = false;
    this.closeHelp();
    this.el.inspect.classList.remove('on');
    this.el.inspect.setAttribute('aria-hidden', 'true');
    // The first attempt at each height teaches. R replays the current attempt
    // without consuming it, so the wider window stays for attempt one.
    this.tutorial = playable && !this.run.over && this.run.attempt === 1;
    this.el.tutorial.classList.toggle('on', this.tutorial);
    this.hideVerdict();
    this.hideOverlay(this.el.title);
    this.hideOverlay(this.el.result);
    this.el.hud.classList.add('on');
    this.el.prompt.classList.add('on');
    // one number: the run's bar is the sim's bar for the whole attempt
    C.BAR_H = this.run.height;
    const rising = playable && this.run.height > this.barShown + 1e-9;
    this.sim.reset();
    this.sim.runQ = 0.35;
    this.plantQ = 0.2;
    this.sim.plantQ = 0.2;
    this.mode = 'run';
    this.lastTap = -1;
    this.timeScale = 1;
    this.slowTarget = 1;
    this.cueId = '';
    this.el.cue.classList.remove('on', 'hot', 'swap');
    this.runSum = 0;
    this.runCount = 0;
    this.lastBeatIdx = -99;
    this.plantClicked = false;
    this.swingClicked = false;
    this.turnClicked = false;
    this.plantEarly = false;
    this.swingEarly = false;
    this.turnEarly = false;
    this.swingQ = 0;
    this.turnQ = 0;
    this.swingMissed = false;
    this.turnMissed = false;
    this.autoSwing = false;
    this.autoTurn = false;
    this.rings = [];
    this.trail = [];
    this.trailT = 0;
    this.flash = 0;
    this.resultTimer = -1;
    this.barHitSound = false;
    this.confirmTone = 'clear';
    this.barFlash = 0;
    this.barTween = null;
    this.el.barLine.classList.remove('cleared', 'missed', 'resetting');
    this.setBarState('BAR SET', 'set');
    this.showBarHeight(this.run.height, rising);
    this.syncRunHud('attempt');
    this.syncTitle();
    this.snapCamera();
    this.setPrompt('FIND THE RHYTHM', 'tap as the ring closes on the gold zone');
    if (playable) {
      if (rising) this.showToast('NEW BAR ' + heightText(this.run.height) + ' m', 'first attempt of three', 'good', 1.6);
      else this.showToast('ATTEMPT ' + this.run.attempt + ' OF ' + ATTEMPTS, 'the bar is at ' + heightText(this.run.height) + ' m', 'good', 1.5);
    }
  }

  private restart(): void {
    this.sfx.init();
    this.sfx.resume();
    if (this.mode === 'result') {
      this.advanceResult();
      return;
    }
    this.hideOverlay(this.el.result);
    if (this.mode === 'title' && this.run.over) this.run.reset();
    this.beginAttempt();
  }

  /** The result card's one action: next attempt at the same bar, or a fresh
   *  run from the opening height after the third miss. */
  private advanceResult(): void {
    this.sfx.init();
    this.sfx.resume();
    if (this.run.over) this.run.reset();
    this.beginAttempt();
  }

  private beginInspect(): void {
    this.sfx.init();
    this.sfx.resume();
    // a viewer, not an attempt: V must not cost the player the teaching run
    this.beginAttempt(false);
    this.tutorial = false;
    this.el.tutorial.classList.remove('on');
    this.hideVerdict();
    this.inspect = true;
    this.inspectPaused = false;
    this.inspectStep = 0;
    this.inspectSpeed = 1;
    this.inspectPeak = -9;
    this.timeScale = 1;
    this.plantQ = 1;
    this.sim.plantQ = 1;
    this.sim.runQ = 1;
    this.plantClicked = true;
    this.el.prompt.classList.remove('on');
    this.el.cue.classList.remove('on', 'hot', 'swap');
    this.cueId = '';
    this.el.inspect.classList.add('on');
    this.el.inspect.setAttribute('aria-hidden', 'false');
    // the readout takes the left of the screen: cut to the close-up beside it
    this.measureInspect();
    this.snapCamera();
    this.showToast('PERFECT VAULT', 'ideal timing — inspect every phase', 'perfect', 1.8);
  }

  private exitInspect(): void {
    this.inspect = false;
    this.inspectPaused = false;
    this.tutorial = false;
    this.el.tutorial.classList.remove('on');
    this.hideVerdict();
    this.el.inspect.classList.remove('on');
    this.el.inspect.setAttribute('aria-hidden', 'true');
    this.inspectInsetFrac = 0;
    this.el.hud.classList.remove('on');
    this.el.prompt.classList.remove('on');
    this.hideOverlay(this.el.result);
    this.mode = 'title';
    this.sim.reset();
    this.snapCamera();
    this.syncTitle();
    this.showOverlay(this.el.title);
  }

  private setPrompt(title: string, sub: string, key = 'SPACE'): void {
    this.el.promptTitle.textContent = title;
    this.el.promptSub.textContent = sub;
    const k = this.el.promptKey.querySelector('.kbd');
    if (k) k.textContent = key;
  }

  private toggleHelp(): void {
    if (this.helpOpen) this.closeHelp();
    else this.openHelp();
  }

  private openHelp(): void {
    if (this.helpOpen) return;
    this.helpOpen = true;
    this.showOverlay(this.el.help);
  }

  private closeHelp(): void {
    if (!this.helpOpen) return;
    this.helpOpen = false;
    this.hideOverlay(this.el.help);
  }

  /** First-attempt forgiveness, live only: the windows widen, the table, the
   *  ladder and the sim never move. */
  private forgive(): number {
    return this.tutorial ? TUTORIAL_FORGIVE : 1;
  }

  /** The per-tap call in the corner: grade, measured offset, consequence. */
  private showTap(t: Tap): void {
    this.verdictBeat = t.beat;
    this.showVerdict(t.beat.toUpperCase(), t.label, formatOffset(t.err), t.reason, t.tone);
  }

  private showMiss(beat: Beat): void {
    const reason = beat === 'swing' ? 'the pole holds you low' : 'the vault stays low';
    this.verdictBeat = beat;
    this.showVerdict(beat.toUpperCase(), 'MISSED', '', reason, 'bad');
  }

  private showVerdict(label: string, word: string, offset: string, reason: string, tone: 'perfect' | 'good' | 'bad'): void {
    this.el.verdictStrip.className = 'verdict-strip on ' + tone;
    this.el.verdictLabel.textContent = label + ' · ' + word;
    this.el.verdictOffset.textContent = offset;
    this.el.verdictReason.textContent = reason;
    this.el.verdictStrip.setAttribute('aria-hidden', 'false');
    this.verdictTimer = 1.7;
  }

  private hideVerdict(): void {
    this.verdictTimer = -1;
    this.verdictBeat = null;
    this.el.verdictStrip.classList.remove('on');
    this.el.verdictStrip.setAttribute('aria-hidden', 'true');
  }

  private showToast(main: string, sub: string, tone: 'perfect' | 'good' | 'bad', dur = 1.1): void {
    this.el.toast.className = 'toast on ' + tone;
    this.el.toastMain.textContent = main;
    this.el.toastSub.textContent = sub;
    this.toastTimer = dur;
  }

  /** The live call for a swing/turn window, in one place so the prompt and the
   *  ring tell the same story (a late GOOD tap is still worth taking). */

  // -------------------------------------------------------------- input ---

  private timeToTakeoff(): number {
    return (C.TAKEOFF_HIP_X - this.sim.hipX) / Math.max(1, this.sim.speed);
  }

  /** time until the next plant of the tapped foot */
  private nextBeat(): { t: number; index: number; cycleX: number } {
    const cycleDist = (this.sim.hipX - C.START_X) / (2 * C.STEP_LEN);
    const idx = Math.ceil(cycleDist + 1e-4);
    const targetX = C.START_X + idx * 2 * C.STEP_LEN;
    const t = (targetX - this.sim.hipX) / Math.max(1, this.sim.speed);
    return { t, index: idx, cycleX: targetX };
  }

  private tap(): void {
    // the inspector is a viewer: a click on the scene must never overwrite
    // the perfect plant, swing or turn with a timing-game input
    if (this.inspect) return;
    if (this.mode === 'run') this.runTap();
    else if (this.mode === 'vault') this.vaultTap();
    else if (this.mode === 'result') {
      // a tap during the landing settle skips straight to the card
      if (this.resultTimer > 0) {
        this.resultTimer = 0;
        this.showOverlay(this.el.result);
        // the teaching hint belongs to the attempt that just ended, not the
        // next-attempt card (a new height turns it back on in beginAttempt)
        this.el.tutorial.classList.remove('on');
        this.syncRunHud('result');
      } else {
        this.advanceResult();
      }
    }
  }

  private runTap(): void {
    const now = this.sim.time;
    if (now - this.lastTap < 0.1) return;
    this.lastTap = now;
    const T = this.timeToTakeoff();

    // plant phase takes over in the last plant window (one plant per attempt)
    if (T < C.PLANT_OPEN) {
      if (this.plantClicked) return;
      const tap = judge('plant', plantErr(T), this.forgive());
      this.plantQ = tap.q;
      this.sim.plantQ = Math.max(0.08, tap.q);
      this.plantClicked = true;
      this.plantEarly = tap.early;
      this.showTap(tap);
      if (tap.q >= 0.45) this.sfx.plant();
      else this.sfx.step(0.6);
      this.flash = 0.25;
      return;
    }

    // rhythm tap: the nearest beat. beatOffset is the time *to* the beat, so
    // the timing error is its negative (a beat still ahead is an early tap).
    const tap = judge('rhythm', -this.beatOffset(), this.forgive());
    this.runSum += tap.q;
    this.runCount++;
    this.sim.runQ = clamp(0.22 + 0.78 * (this.runSum / this.runCount), 0, 1);
    if (tap.q >= GRADE_Q.perfect) this.sfx.tick(true);
    else if (tap.q >= GRADE_Q.good) this.sfx.tick();
    else this.sfx.step(0.5);
    this.showTap(tap);
  }

  private vaultTap(): void {
    const t = this.sim.stageTime;
    if (this.sim.stage !== 'pole') return;

    if (!this.swingClicked && t >= C.SWING_OPEN && t < C.SWING_CLOSE) {
      const err = t - C.SWING_IDEAL;
      this.swingClicked = true;
      this.swingEarly = err < 0;
      this.sim.swing();
      const tap = judge('swing', err, this.forgive());
      // the tutorial only widens the window the tap is scored against; the
      // sim's positions and the grade table never move
      this.sim.swingQ = tap.q;
      this.swingQ = tap.q;
      this.showTap(tap);
      this.sfx.swing();
      this.flash = 0.3;
      return;
    }

    if (!this.turnClicked && t > C.TURN_OPEN - C.TURN_LEAD) {
      const err = t - C.TURN_IDEAL;
      this.turnClicked = true;
      this.turnEarly = err < 0;
      this.sim.turn();
      const tap = judge('turn', err, this.forgive());
      this.sim.turnQ = tap.q;
      this.turnQ = tap.q;
      this.showTap(tap);
      this.sfx.turn();
      this.flash = 0.3;
    }
  }


  // --------------------------------------------------------------- loop ---

  private lastFrameError = '';

  private loop = (now: number): void => {
    const dtRaw = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    const dt = Math.min(0.05, Math.max(0.0001, dtRaw));
    try {
      this.updateCue();
      this.updateTimeScale(dt);
    } catch (err) {
      this.reportFrameError('cue', err);
    }
    this.acc += dt * this.timeScale;
    if (this.inspect && this.inspectPaused) this.acc = 0;
    const fixed = 1 / 240;
    const stepQueue = this.inspectStep;
    this.inspectStep = 0;
    let guard = 0;
    // Separate failure domains: a throw in the sim or the UI must never stop
    // the renderer, and every throw is logged instead of freezing a dead frame.
    try {
      for (let i = 0; i < stepQueue; i++) this.stepSim(fixed);
      while (this.acc >= fixed && guard < 16) {
        this.stepSim(fixed);
        this.acc -= fixed;
        guard++;
      }
      if (guard === 16) this.acc = 0;
    } catch (err) {
      this.reportFrameError('sim', err);
    }
    try {
      this.updateUI(dt);
    } catch (err) {
      this.reportFrameError('ui', err);
    }
    try {
      this.render(dt);
    } catch (err) {
      this.reportFrameError('render', err);
    }
    requestAnimationFrame(this.loop);
  };

  private reportFrameError(where: string, err: unknown): void {
    const msg = where + ': ' + (err instanceof Error ? err.message : String(err));
    if (msg === this.lastFrameError) return;
    this.lastFrameError = msg;
    console.error('[vaultr] frame error —', msg, err);
  }

  // ------------------------------------------------------------- slow-mo ---

  /** Sim-seconds to the nearest footfall beat (negative = just past it). */
  private beatOffset(): number {
    return runBeatOffset(this.sim.hipX, this.sim.speed);
  }

  /** The decision on screen right now, and how far to slow the world for it. */
  private pickCue(): { cue: Cue | null; slow: number } {
    const s = this.sim;
    if (this.mode === 'run') {
      const T = this.timeToTakeoff();
      if (T < C.PLANT_OPEN && !this.plantClicked) return { cue: CUES.plant, slow: C.SLOW_PLANT };
      if (T > C.PLANT_OPEN) {
        const slow = Math.abs(this.beatOffset()) < C.BEAT_ARM ? C.SLOW_BEAT : 1;
        return { cue: CUES.rhythm, slow };
      }
      return { cue: null, slow: 1 };
    }
    // the vault decisions only exist while the pole is still in the box
    if (this.mode === 'vault' && s.stage === 'pole') {
      const t = s.stageTime;
      if (ringLiveAt('swing', t, this.swingClicked, this.turnClicked)) return { cue: CUES.swing, slow: C.SLOW_VAULT };
      // after a missed swing the turn is still live — cue it once the swing window is gone
      if (ringLiveAt('turn', t, this.swingClicked, this.turnClicked)) return { cue: CUES.turn, slow: C.SLOW_VAULT };
    }
    return { cue: null, slow: 1 };
  }

  private setCueDOM(cue: Cue): void {
    this.el.cue.dataset.tone = cue.tone;
    this.el.cue.classList.toggle('compact', !!cue.compact);
    this.el.cueKicker.textContent = cue.kicker;
    this.el.cueAction.textContent = cue.action;
    this.el.cuePhase.textContent = cue.phase;
    this.el.cueSub.textContent = cue.sub ?? '';
    // the one teaching line, first attempt only: the beat's concrete action
    const coach = this.tutorial ? BEAT_COPY[cue.id].line : '';
    this.el.cueCoach.textContent = coach;
    this.el.cueCoach.classList.toggle('on', !!coach);
  }

  private updateCue(): void {
    // a still-mode frame (?auto=1) is a photograph, not a playable beat: the
    // cue card and the canvas rings would sit on the pose being judged. Pass M:
    // hide them whenever auto is on, for the same reason the inspector does.
    if (this.inspect || AUTO) {
      this.slowTarget = this.inspect ? this.inspectSpeed : 1;
      this.el.prompt.classList.remove('on');
      if (this.cueId) {
        this.cueId = '';
        this.el.cue.classList.remove('on', 'hot', 'swap');
        this.el.cue.setAttribute('aria-hidden', 'true');
      }
      return;
    }
    const { cue, slow } = this.pickCue();
    this.slowTarget = slow;
    const hot = cue !== null && (cue.id === 'rhythm' ? Math.abs(this.beatOffset()) < C.BEAT_ARM : slow < 0.9);
    if (cue) {
      if (cue.id !== this.cueId) {
        // the run's last beat must not leave its verdict in the plant's way
        if (cue.id === 'plant' && this.verdictBeat === 'rhythm') this.hideVerdict();
        this.cueId = cue.id;
        this.setCueDOM(cue);
        this.el.cue.setAttribute('aria-hidden', 'false');
        this.el.cue.classList.add('on');
        this.el.cue.classList.remove('swap');
        void this.el.cue.offsetWidth;
        this.el.cue.classList.add('swap');
      }
      // the prompt is suppressed while the card is up, so the card's sub line
      // is the live call: late but still in the GOOD band keeps offering the tap
      if (cue.id === 'swing' || cue.id === 'turn') this.updateCueSub(cue.id);
      else if (cue.id === 'plant') this.updatePlantSub();
      this.el.cue.classList.toggle('hot', hot);
    } else if (this.cueId) {
      this.cueId = '';
      this.el.cue.setAttribute('aria-hidden', 'true');
      this.el.cue.classList.remove('on', 'hot', 'swap');
    }
    this.el.prompt.classList.toggle('suppressed', !!cue);
  }

  /** The plant reticle's live call: the same gold/late wording as the vault
   *  rings, driven by the same forgiven window the tap is scored against. */
  private updatePlantSub(): void {
    const T = this.timeToTakeoff();
    const q = tapQuality('plant', plantErr(T), this.forgive());
    const text = q >= GRADE_Q.great ? CALL.tap : plantErr(T) > 0 ? CALL.late : CALL.plantApproach;
    if (this.el.cueSub.textContent !== text) this.el.cueSub.textContent = text;
  }

  /** The cue card's sub line as the live call for a swing/turn window. */
  private updateCueSub(kind: 'swing' | 'turn'): void {
    const state = tapWindowState(kind, this.sim.stageTime, this.forgive());
    const text = cueCall(state);
    if (this.el.cueSub.textContent !== text) this.el.cueSub.textContent = text;
    // the last beat's verdict clears when this beat's tap window goes live:
    // the corner never competes with the ring the player has to hit
    if (this.verdictBeat && this.verdictBeat !== kind && (state.phase === 'tap' || state.phase === 'late-ok')) {
      this.hideVerdict();
    }
  }

  private updateTimeScale(dt: number): void {
    const rate = this.slowTarget < this.timeScale ? 10 : 6;
    this.timeScale += (this.slowTarget - this.timeScale) * (1 - Math.exp(-dt * rate));
    if (Math.abs(this.timeScale - 1) < 0.004) this.timeScale = 1;
  }

  private stepSim(dt: number): void {
    const s = this.sim;
    // the title screen holds a still scene: never run an attempt behind it.
    // The dev still mode is the exception: ?auto begins its attempt before the
    // first frame, and a stray title state must not freeze it again.
    if (this.mode === 'title' && !AUTO) return;
    if (this.paused || this.helpOpen) return;
    if (AUTO || this.inspect) {
      if (s.stage === 'run') {
        this.plantQ = 1;
        s.plantQ = 1;
        s.runQ = 1;
        this.runSum = 6;
        this.runCount = 6;
        this.plantClicked = true;
      }
      // PASS W.53: the driver taps on the SIM's own ideals, never on literals.
      // reset() scales every pole-stage beat by clockK (sqrt(grip / 5.08)), so
      // at the opening bar the swing ideal is 0.348 s and the turn window shuts
      // at 0.932 s. The old literals (0.4 / 1.0) swung 52 ms late and turned
      // 129 ms after the window had closed: the perfect vault hit 4.60-5.40 on
      // every rung but the one where clockK happened to be ~1.
      if (s.stage === 'pole' && !this.autoSwing && s.stageTime >= C.SWING_IDEAL) {
        this.autoSwing = true;
        s.swing();
        // the quality the tap actually earned, not a claimed perfect
        this.swingQ = Math.max(0, s.swingQ);
        this.swingClicked = true;
      }
      if (s.stage === 'pole' && !this.autoTurn && s.stageTime >= C.TURN_IDEAL) {
        this.autoTurn = true;
        s.turn();
        this.turnQ = Math.max(0, s.turnQ);
        this.turnClicked = true;
      }
      if (!isNaN(SHOT_T) && s.stage === SHOT_STAGE && s.stageTime >= SHOT_T) this.paused = true;
      if (!isNaN(SHOT_X) && s.stage === 'run' && s.hipX >= SHOT_X) this.paused = true;
    }
    // capture run input deadlines
    const T = this.timeToTakeoff();
    if (s.stage === 'run' && !this.plantClicked && T < 0) {
      // auto plant, punished
      this.plantQ = 0.12;
      s.plantQ = 0.12;
      this.plantClicked = true;
    }

    const before = s.stage;
    s.step(dt);
    if (before === 'run' && s.stage === 'pole') {
              this.mode = 'vault';
      this.setPrompt('SWING, THEN TURN', 'two taps: feet up, then the peak');
      s.plantQ = Math.max(0.08, this.plantQ);
      this.sfx.plant();
      this.cam.shake = 0.25;
    }
    if (before === 'pole' && s.stage === 'air') {
      // the tap window closes at the release, so the missed turn has to be
      // called on the transition — the old stage-time check could never fire
      if (!this.turnClicked && !this.turnMissed) {
        this.turnMissed = true;
        this.showMiss('turn');
      }
      this.sfx.whoosh();
      this.el.prompt.classList.remove('on');
    }
    if (before === 'air' && s.stage === 'land') {
      this.sfx.land(s.landImpact);
      this.cam.shake = 0.5 + s.landImpact * 0.7;
      if (s.barHit) this.sfx.bar();
    }
    if (before === 'land' && s.stage === 'done') {
      // dev still mode: hold the landed frame, never record a run or open a card
      if (DEV && AUTO) {
        this.paused = true;
        return;
      }
      // the sim always has a result here, but never strand the run on it
      const cleared = s.result?.cleared ?? false;
      this.sfx.crowd(!s.barHit);
      this.confirmTone = cleared ? 'clear' : 'miss';
      // record the attempt now, so the dots and the bar are right from the
      // instant the outcome is known, not when the card opens
      this.run.record(cleared);
      this.resultTimer = 0.65;
      this.barFlash = 1;
      this.barFlashTone = this.confirmTone;
      this.el.prompt.classList.remove('on');
      this.el.cue.classList.remove('on', 'hot', 'swap');
      this.cueId = '';
      this.hideVerdict();
      this.mode = 'result';
      this.fillResult();
      this.setBarState(cleared ? 'CLEARED' : 'MISSED', this.confirmTone);
      this.el.barLine.classList.add(cleared ? 'cleared' : 'missed');
      this.el.barHeight.textContent = heightText(this.run.lastHeight);
      this.syncRunHud('confirm');
    }
    // a window that closes untouched still needs to say so
    if (s.stage === 'pole' && !this.swingClicked && !this.swingMissed && s.stageTime >= C.SWING_CLOSE) {
      this.swingMissed = true;
      this.showMiss('swing');
    }

    if (s.barHit && !this.barHitSound) {
      this.barHitSound = true;
      this.sfx.bar();
      this.cam.shake = 0.7;
    }
  }

  private barHitSound = false;
  private autoSwing = false;
  private autoTurn = false;

  // dev-only still mode and debug camera live in the module-level DEV block
  // (W.280 5.2); only the paused flag is a real field
  private paused = false;

  // ---------------------------------------------------------------- UI ----

  /** One owner for the bar-height readout: a new height counts up to its
   *  value instead of jumping, and the bar gets a short gold pulse. */
  private showBarHeight(target: number, animate: boolean): void {
    if (animate && Math.abs(this.barShown - target) > 1e-9) {
      this.barTween = { from: this.barShown, to: target, t: 0 };
      this.el.barLine.classList.add('resetting');
      this.barFlash = 1;
      this.barFlashTone = 'reset';
      return;
    }
    this.barTween = null;
    this.barShown = target;
    this.el.barHeight.textContent = heightText(target);
    this.el.barLine.classList.remove('resetting');
  }

  private setBarState(text: string, tone: 'set' | 'clear' | 'miss' | 'down'): void {
    this.el.barState.textContent = text;
    this.el.barState.classList.toggle('down', tone === 'miss' || tone === 'down');
    this.el.barState.classList.toggle('clear', tone === 'clear');
  }

  /** The run line under the bar, the three attempt dots and the next bar.
   *  `attempt` is the attempt being played, `confirm` the one just finished,
   *  `result` the card's state (bar stays the completed height, dots are the
   *  run's next attempt), so the HUD and the card always quote one another. */
  private syncRunHud(view: 'attempt' | 'confirm' | 'result'): void {
    const run = this.run;
    const row = view === 'confirm' ? run.lastRow : run.row;
    const attempt = view === 'confirm' ? run.lastAttempt : run.attempt;
    const shownHeight = view === 'attempt' ? run.height : run.lastHeight;
    this.el.runAttempt.textContent = attemptText(attempt);
    this.el.runBest.textContent = run.best !== null ? `best ${heightLine(run.best)}` : 'best —';
    // a finished run has no next bar: quote the card word for word instead of
    // promising a height the player will never jump
    this.el.runNext.textContent = run.over ? run.nextLine() : nextBarText(shownHeight);
    const states = dotStates(row, attempt, run.over);
    const children = this.el.dots.children;
    for (let i = 0; i < children.length; i++) {
      const d = children[i] as HTMLElement;
      const state = states[i] ?? 'open';
      d.className = state;
      d.title =
        state === 'clear' ? 'cleared' : state === 'miss' ? 'missed' : state === 'current' ? 'current attempt' : 'attempt not used';
    }
    this.el.dots.setAttribute('aria-label', `attempt ${attempt} of ${ATTEMPTS}`);
  }

  private syncTitle(): void {
    this.el.titleRun.textContent = this.run.over
      ? `New run from ${heightLine(OPENING_BAR)} · three attempts at each height`
      : `Bar ${heightLine(this.run.height)} · attempt ${this.run.attempt} of ${ATTEMPTS} · three attempts at each height`;
  }

  /** The crossbar's confirmation glow: gold for a clear or a new bar, ember
   *  for a miss. Fades with the same timer as the confirmation. */
  private barGlow(): { tone: 'clear' | 'miss' | 'reset'; k: number } | undefined {
    if (this.resultTimer > 0) return { tone: this.confirmTone, k: clamp(this.resultTimer / 0.65, 0, 1) };
    if (this.barFlash > 0) return { tone: this.barFlashTone, k: clamp(this.barFlash, 0, 1) };
    return undefined;
  }

  private updateUI(dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.classList.remove('on');
    }
    if (this.verdictTimer > 0) {
      this.verdictTimer -= dt;
      if (this.verdictTimer <= 0) this.hideVerdict();
    }
    if (this.resultTimer > 0) {
      this.resultTimer -= dt;
      if (this.resultTimer <= 0) {
        this.showOverlay(this.el.result);
        this.hideVerdict();
        // a finished attempt is not a teaching attempt; hide the note so the
        // HUD cannot say "first attempt" behind an attempt-2 card
        this.el.tutorial.classList.remove('on');
        this.syncRunHud('result');
      }
    }
    if (this.barTween) {
      this.barTween.t += dt;
      const k = clamp(this.barTween.t / 0.42, 0, 1);
      this.el.barHeight.textContent = heightText(lerp(this.barTween.from, this.barTween.to, smooth(k)));
      if (k >= 1) {
        this.barShown = this.barTween.to;
        this.barTween = null;
        this.el.barLine.classList.remove('resetting');
      }
    }
    if (this.barFlash > 0) this.barFlash = Math.max(0, this.barFlash - dt * 1.8);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.2);
    if (this.sim.barHit && this.mode !== 'result') this.setBarState('BAR DOWN', 'down');
    if (this.mode === 'run') {
      // the run cues suppress this prompt, so the visible case is after the
      // plant: never leave RUN THE RHYTHM up once the plant is taken
      const T = this.timeToTakeoff();
      if (this.plantClicked) this.setPrompt('PLANTED', 'the pole takes your weight');
      else if (T < C.PLANT_OPEN) this.setPrompt('PLANT THE POLE', 'tap as the ring reaches the gold zone');
      else this.setPrompt('FIND THE RHYTHM', 'tap as the ring closes on the gold zone');
    } else if (this.mode === 'vault' && this.sim.stage === 'pole') {
      // the swing/turn calls live on the cue card; the prompt is only visible
      // in the sliver before the first cue, so it just sets the scene
      const t = this.sim.stageTime;
      this.setPrompt(
        t < C.SWING_OPEN && !this.swingClicked ? 'LOAD THE POLE' : 'RIDE THE POLE',
        t < C.SWING_OPEN && !this.swingClicked ? 'wait for the gold zone' : 'turn at the top',
      );
    }
    if (this.inspect) this.updateInspect();
  }

  private updateInspect(): void {
    const s = this.sim;
    const f = s.frame();
    // W.280 7.2: the same rig the camera and the draw will use this frame
    const rig = this.renderer.athleteRig(f);
    const arms = L.upperArm + L.foreArm;
    const overN = Math.hypot(rig.j.handN.x - rig.j.shoulderN.x, rig.j.handN.y - rig.j.shoulderN.y) - arms;
    const overF = Math.hypot(rig.j.handF.x - rig.j.shoulderF.x, rig.j.handF.y - rig.j.shoulderF.y) - arms;
    this.inspectPeak = Math.max(this.inspectPeak, s.cm.y - C.BAR_H);
    const ang = (Math.atan2(f.tip.y - f.poleHand.y, f.tip.x - f.poleHand.x) * 180) / Math.PI;
    this.el.insStage.textContent = `${s.stage} · ${s.stageTime.toFixed(2)} s${this.inspectPaused ? ' · PAUSED' : ''}`;
    this.el.insPlant.textContent = `${Math.round(s.plantQ * 100)}%`;
    const started = s.stage !== 'run';
    this.el.insSwing.textContent = started ? `${Math.round(Math.max(0, s.swingQ) * 100)}%` : '—';
    this.el.insTurn.textContent = started ? `${Math.round(Math.max(0, s.turnQ) * 100)}%` : '—';
    // the drawn bend as the depth that matters: the chord shortening as a
    // fraction of the grip (a real vault loads to 26-29% at peak)
    this.el.insPole.textContent = `${ang.toFixed(0)}° · bend ${f.bend.toFixed(2)} m (${Math.round((f.bend / C.GRIP) * 100)}% of grip)`;
    this.el.insArm.textContent = `${(overN * 100).toFixed(1)} / ${(overF * 100).toFixed(1)} cm`;
    // the CM's peak is the headline number; the bar just reports whether the
    // athlete's mass ever came down onto it (the bar's own clearance)
    this.el.insCm.textContent =
      this.inspectPeak > -0.9 ? `${this.inspectPeak >= 0 ? '+' : ''}${this.inspectPeak.toFixed(2)} m over the bar` : '—';
    this.el.insBar.textContent = s.barHit ? 'DOWN' : s.stage === 'pole' ? 'CLEAR' : '—';
  }

  private fillResult(): void {
    const r = this.sim.result;
    if (!r) return;
    const run = this.run;
    const cleared = run.lastResult === 'clear';
    const over = run.over;
    const near = cleared && r.margin < 0.12;
    this.el.verdict.textContent = run.cardVerdict();
    this.el.verdict.classList.toggle('fail', !cleared);
    this.el.verdict.classList.toggle('tight', !!near);
    const cardH = run.cardHeight();
    this.el.resHeight.textContent = cardH !== null ? heightText(cardH) : 'NO HEIGHT';
    // a run with no clear has no metre value to print; hide the unit rather
    // than leaving a cryptic "— m" over the end-of-run card
    this.el.resHeight.parentElement?.classList.toggle('no-height', cardH === null);
    this.el.resSub.textContent = run.cardSub(r.margin, r.barHit, !!near);
    this.el.resRunline.textContent = over ? '' : run.nextLine();
    this.el.resRunline.classList.toggle('hidden', over);
    this.el.runSummary.classList.toggle('hidden', !over);
    this.el.runSummary.setAttribute('aria-hidden', over ? 'false' : 'true');
    this.el.resultDetail.classList.toggle('hidden', over);
    this.el.retryLabel.textContent = run.actionLabel();
    if (over) this.fillSummary();

    const grades = [
      { label: 'APPROACH', q: this.runCount ? clamp(this.runSum / this.runCount, 0, 1) : 0, early: false },
      { label: 'PLANT', q: this.plantQ, early: this.plantEarly },
      { label: 'SWING', q: this.swingQ, early: this.swingEarly },
      { label: 'TURN', q: this.turnQ, early: this.turnEarly },
    ];
    this.el.grades.innerHTML = '';
    for (const g of grades) {
      const q = clamp(g.q, 0, 1);
      // the approach is a rhythm average, not one timed tap: a poor one reads
      // SLOW instead of a direction that does not exist
      const raw = g.label === 'APPROACH' && q < GRADE_Q.good ? 'SLOW' : labelFor(q, g.early);
      // PASS W.6: the player's grade is the ladder capped by what actually
      // happened - a PERFECT over a fallen bar is the whole game lying.
      const label = capByOutcome(raw, cleared, r.margin);
      const tone = q >= 0.68 ? '' : q >= 0.45 ? 'warn' : 'bad';
      const d = document.createElement('div');
      d.className = 'grade';
      d.innerHTML = `<label>${g.label}</label><b class="${tone}">${label}</b>`;
      this.el.grades.appendChild(d);
    }
    this.el.statPeak.textContent = r.peak.toFixed(2) + ' m';
    this.el.statMargin.textContent = cleared ? '+' + r.margin.toFixed(2) + ' m' : r.margin > -8 ? r.margin.toFixed(2) + ' m' : '—';
    this.el.statAir.textContent = Math.max(0, r.airTime).toFixed(2) + ' s';
  }

  /** The end-of-run ladder: every height attempted, the marks for its
   *  attempts, the best, the total and the personal best. */
  private fillSummary(): void {
    const s = this.run.summary();
    this.el.runScore.textContent = s.scoreLine;
    this.el.ladder.innerHTML = s.rows
      .map((row) => {
        const marks = row.results.map((x) => `<i class="${x}"></i>`).join('');
        const open = [0, 1, 2]
          .slice(row.results.length)
          .map(() => '<i class="open"></i>')
          .join('');
        return `<div><b>${heightText(row.height)} m</b><span>${marks}${open}</span></div>`;
      })
      .join('');
    this.el.sumBest.textContent = s.best !== null ? heightLine(s.best) : '—';
    this.el.sumAttempts.textContent = String(s.totalAttempts);
    this.el.sumPb.textContent = s.pb !== null ? heightLine(s.pb) : '—';
    this.el.pbChip.style.display = s.pb !== null ? '' : 'none';
  }

  // ------------------------------------------------------------- render ---

  private updateRings(): void {
    // the inspector is a viewer: its taps are controls, so an interactive-looking
    // ring there would invite an input that never reaches the athlete. A still
    // (?auto=1) is the same: no ring on the vaulter being photographed.
    if (this.inspect || AUTO) {
      this.rings = [];
      return;
    }
    const s = this.sim;
    const rings: Ring[] = [];
    const push = (
      kind: Ring['kind'],
      pos: { x: number; y: number },
      state: { q: number; inZone: boolean; late: boolean },
      label: string,
    ): void => {
      rings.push({
        pos,
        r: ringR(state.q),
        kind,
        label,
        inBand: state.inZone,
        late: state.late,
        bandIn: ZONE_IN,
        bandOut: ZONE_OUT,
        coreOut: CORE_OUT,
      });
    };
    if (s.stage === 'run' && !this.plantClicked) {
      const T = this.timeToTakeoff();
      if (plantLiveAt(T, this.plantClicked)) {
        // plant reticle: the ring rides the plant timing window
        const q = tapQuality('plant', plantErr(T), this.forgive());
        push('plant', { x: C.BOX_X, y: 0.02 }, { q, inZone: q >= GRADE_Q.great, late: plantErr(T) > 0 }, 'PLANT');
      } else {
        // rhythm: the ring closes onto the next foot plant, and it stays
        // visible right up to the plant window so the cue card never points
        // at a ring that is not there
        const nb = this.nextBeat();
        if (nb.t < 0.52) {
          if (nb.index !== this.lastBeatIdx) {
            this.lastBeatIdx = nb.index;
            this.sfx.tick();
          }
          const q = tapQuality('rhythm', -nb.t, this.forgive());
          if (q > 0) {
            push('run', { x: nb.cycleX + 0.15, y: 0.03 }, { q, inZone: q >= GRADE_Q.great, late: false }, 'BEAT');
          } else {
            // outside the scoring window the ring keeps drifting in toward the
            // beat instead of freezing and then snapping inward at the edge
            rings.push({
              pos: { x: nb.cycleX + 0.15, y: 0.03 },
              r: beatDriftR(nb.t, this.forgive()),
              kind: 'run',
              label: 'BEAT',
              inBand: false,
              late: false,
              bandIn: ZONE_IN,
              bandOut: ZONE_OUT,
              coreOut: CORE_OUT,
            });
          }
        }
      }
    } else if (s.stage === 'pole') {
      const t = s.stageTime;
      if (ringLiveAt('swing', t, this.swingClicked, this.turnClicked)) {
        push('swing', { x: s.cm.x, y: s.cm.y - 0.15 }, tapWindowState('swing', t, this.forgive()), 'SWING');
      }
      if (ringLiveAt('turn', t, this.swingClicked, this.turnClicked)) {
        push('turn', { x: s.cm.x, y: s.cm.y + 0.25 }, tapWindowState('turn', t, this.forgive()), 'TURN');
      }
    }
    this.rings = rings;
  }

  private lastView: Viewport = { W: 0, H: 0 };

  private updateCamera(dt: number, f: Frame, rig: ReturnType<Renderer['athleteRig']>): void {
    if (DEV && DEBUG_CAM && DEBUG_CAM.length === 3) return;
    const view = this.view();
    // the canvas resized (a rotation, a window drag, a DPR change): the old
    // framing belongs to the old shape, so re-frame rather than drift through a
    // clipped shot, and re-measure the inspector panel
    if (view.W !== this.lastView.W || view.H !== this.lastView.H) {
      this.lastView = view;
      this.measureInspect();
      this.snapCamera(f, rig);
    }
    this.cam.update(dt, this.sim, f, view, { inspect: this.inspectInset() }, rig);
    if (this.cam.shake > 0) this.cam.shake = Math.max(0, this.cam.shake - dt * 1.8);
  }

  /** Cut straight to the current framing (a new attempt or a mode change). */
  private snapCamera(f?: Frame, rig?: ReturnType<Renderer['athleteRig']>): void {
    const fr = f ?? this.sim.frame();
    this.cam.cut(this.sim, fr, this.view(), { inspect: this.inspectInset() }, rig ?? this.renderer.athleteRig(fr));
    this.cam.shake = 0;
  }

  private view(): Viewport {
    return { W: this.renderer.W || 1280, H: this.renderer.H || 720 };
  }

  /** Screen fraction the inspector readout covers on the left. The close-up is
   *  framed in the free area beside it, so the vaulter is never hidden by the
   *  panel that is there to inspect them. W.280 7.2: measured on inspect open
   *  and on resize, not with a layout-forcing getBoundingClientRect every frame. */
  private inspectInsetFrac = 0;
  private measureInspect(): void {
    if (!this.inspect) {
      this.inspectInsetFrac = 0;
      return;
    }
    const r = this.el.inspect.getBoundingClientRect();
    this.inspectInsetFrac = clamp((r.right + 14) / (this.renderer.W || 1), 0, 0.62);
  }
  private inspectInset(): number {
    return this.inspectInsetFrac;
  }

  private render(dt: number): void {
    const s = this.sim;
    this.updateRings();
    const f: Frame = s.frame();
    // W.280 7.2: ONE rig per frame, shared by the camera and the draw
    const rig = this.renderer.athleteRig(f);
    this.updateCamera(dt, f, rig);
    if (DEV && DEBUG_CAM && DEBUG_CAM.length === 3) {
      this.cam.x = DEBUG_CAM[0];
      this.cam.y = DEBUG_CAM[1];
      this.cam.scale = DEBUG_CAM[2];
      this.cam.shake = 0;
    }

    if (s.stage === 'pole' || s.stage === 'air') {
      this.trailT += dt;
      if (this.trailT > 0.045) {
        this.trailT = 0;
        this.trail.push({ x: f.cm.x, y: f.cm.y });
        if (this.trail.length > 70) this.trail.shift();
      }
    } else if (s.stage === 'run' || s.stage === 'land') {
      if (this.trail.length) this.trail.shift();
    }

    const shake = this.cam.shake;
    const cam: Cam = {
      ...this.cam,
      x: this.cam.x + (Math.sin(s.time * 97) * shake * 0.035),
      y: this.cam.y + (Math.cos(s.time * 83) * shake * 0.03),
    };

    this.renderer.draw(f, cam, {
      rings: this.rings,
      trail: this.trail,
      flash: this.flash * 0.5,
      resultFade: this.mode === 'result' ? 0.6 : 0,
      intro: 0,
      slow: clamp((1 - this.timeScale) / 0.6, 0, 1),
      barGlow: this.barGlow(),
    });
  }
}
