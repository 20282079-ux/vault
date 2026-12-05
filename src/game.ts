import {
  C,
  GRADE_Q,
  VaultSim,
  clamp,
  grade,
  timingQuality,
  type Frame,
  type Vec,
} from './sim';
import { CORE_OUT, ZONE_IN, ZONE_OUT, beatDriftR, ringR, tapWindowState, type TapWindowState } from './cues';
import { Renderer, type Cam, type Ring } from './render';
import { Camera as CameraRig, type Viewport } from './camera';
import { buildRig, L } from './rig';
import { Sfx } from './audio';

type Mode = 'title' | 'run' | 'vault' | 'result';

type CueKind = 'rhythm' | 'plant' | 'swing' | 'turn';

interface Cue {
  id: CueKind;
  kicker: string;
  action: string;
  phase: string;
  sub: string;
  tone: 'run' | 'plant' | 'swing' | 'turn';
  compact?: boolean;
}

const CUES: Record<CueKind, Cue> = {
  rhythm: { id: 'rhythm', kicker: 'RHYTHM', action: 'TAP', phase: 'ON THE BEAT', sub: 'tap when the ring shrinks into the gold zone', tone: 'run', compact: true },
  plant: { id: 'plant', kicker: 'SLOW MOTION', action: 'TAP', phase: 'PLANT', sub: 'tap when the ring is in the gold zone', tone: 'plant' },
  swing: { id: 'swing', kicker: 'SLOW MOTION', action: 'TAP', phase: 'SWING', sub: 'tap when the ring is in the gold zone', tone: 'swing' },
  turn: { id: 'turn', kicker: 'SLOW MOTION', action: 'TAP', phase: 'TURN', sub: 'tap when the ring is in the gold zone', tone: 'turn' },
};

// Every cue ring shrinks exactly with the timing quality, so "the ring is in
// the gold zone" means "GREAT or better" and the brighter core is a perfect
// tap. src/cues.ts owns that geometry and the grade table; the athlete's form
// never changes with any of this.

const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

export class Game {
  private sim = new VaultSim();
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
  private attempt = 0;
  private muted = false;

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
    this.renderer = new Renderer(canvas);
    this.sim.reset();
    this.bind();
    this.setCueDOM(CUES.plant);
    this.setBarUI();
    window.addEventListener('resize', () => this.renderer.resize());
    if (this.auto) setTimeout(() => this.beginAttempt(), 50);
    (window as unknown as { __vault: Game }).__vault = this;
    requestAnimationFrame(this.loop);
  }

  private bind(): void {
    const start = () => {
      if (this.mode !== 'title') return;
      this.sfx.init();
      this.sfx.resume();
      this.beginAttempt();
    };
    $('#start').addEventListener('click', (e) => {
      e.stopPropagation();
      start();
    });
    $('#retry').addEventListener('click', (e) => {
      e.stopPropagation();
      this.restart();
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

  private beginAttempt(): void {
    this.inspect = false;
    this.inspectPaused = false;
    this.el.inspect.classList.remove('on');
    this.el.inspect.setAttribute('aria-hidden', 'true');
    this.attempt++;
    this.hideOverlay(this.el.title);
    this.hideOverlay(this.el.result);
    this.el.hud.classList.add('on');
    this.el.prompt.classList.add('on');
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
    this.snapCamera();
    this.setPrompt('RUN THE RHYTHM', 'tap when the ring shrinks into the gold zone');
    this.el.barState.textContent = 'BAR SET';
    this.el.barState.classList.remove('down');
    this.showToast('ATTEMPT ' + this.attempt, 'bar at ' + C.BAR_H.toFixed(2) + ' m', 'good', 1.6);
  }

  private restart(): void {
    this.sfx.init();
    this.sfx.resume();
    this.hideOverlay(this.el.result);
    this.beginAttempt();
  }

  private beginInspect(): void {
    this.sfx.init();
    this.sfx.resume();
    this.beginAttempt();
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
    this.snapCamera();
    this.showToast('PERFECT VAULT', 'ideal timing — inspect every phase', 'perfect', 1.8);
  }

  private exitInspect(): void {
    this.inspect = false;
    this.inspectPaused = false;
    this.el.inspect.classList.remove('on');
    this.el.inspect.setAttribute('aria-hidden', 'true');
    this.el.hud.classList.remove('on');
    this.el.prompt.classList.remove('on');
    this.hideOverlay(this.el.result);
    this.mode = 'title';
    this.sim.reset();
    this.snapCamera();
    this.showOverlay(this.el.title);
  }

  private setPrompt(title: string, sub: string, key = 'SPACE'): void {
    this.el.promptTitle.textContent = title;
    this.el.promptSub.textContent = sub;
    const k = this.el.promptKey.querySelector('.kbd');
    if (k) k.textContent = key;
  }

  private showToast(main: string, sub: string, tone: 'perfect' | 'good' | 'bad', dur = 1.1): void {
    this.el.toast.className = 'toast on ' + tone;
    this.el.toastMain.textContent = main;
    this.el.toastSub.textContent = sub;
    this.toastTimer = dur;
  }

  /** The grade word for one tap. Early and late are called out by direction. */
  private tapLabel(q: number, early: boolean): string {
    if (q >= GRADE_Q.great) return grade(q).label;
    if (q >= GRADE_Q.good) return 'GOOD';
    return q > 0 ? (early ? 'EARLY' : 'LATE') : 'MISSED';
  }

  private tapTone(q: number): 'perfect' | 'good' | 'bad' {
    return q >= GRADE_Q.great ? 'perfect' : q >= GRADE_Q.good ? 'good' : 'bad';
  }

  /** The live call for a swing/turn window, in one place so the prompt and the
   *  ring tell the same story (a late GOOD tap is still worth taking). */
  private tapPrompt(state: TapWindowState, kind: 'swing' | 'turn'): void {
    switch (state.phase) {
      case 'tap':
        this.setPrompt(`TAP — ${kind === 'swing' ? 'SWING' : 'TURN'}`, 'the ring is in the gold zone');
        break;
      case 'late-ok':
        this.setPrompt('TAP — LATE', 'still counts — it finishes lower');
        break;
      case 'too-late':
        this.setPrompt('TOO LATE', kind === 'swing' ? 'the ring has left the zone' : 'the top has passed');
        break;
      default:
        this.setPrompt('GET READY', 'tap when the ring is in the gold zone');
    }
  }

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
      } else {
        this.restart();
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
      const err = T - C.PLANT_IDEAL;
      this.plantQ = timingQuality(err, C.PLANT_SD);
      this.sim.plantQ = Math.max(0.08, this.plantQ);
      this.plantClicked = true;
      this.plantEarly = err < 0;
      this.showToast(
        this.tapLabel(this.plantQ, this.plantEarly) + ' PLANT',
        err < -0.1 ? 'early — plant as the ring reaches gold' : err > 0.1 ? 'late — the box came up on you' : 'ring in the gold zone',
        this.tapTone(this.plantQ),
      );
      if (this.plantQ >= 0.45) this.sfx.plant();
      else this.sfx.step(0.6);
      this.flash = 0.25;
      return;
    }

    // rhythm tap: nearest beat
    const err = this.beatOffset();
    const q = timingQuality(err, C.BEAT_SD);
    this.runSum += q;
    this.runCount++;
    this.sim.runQ = clamp(0.22 + 0.78 * (this.runSum / this.runCount), 0, 1);
    if (q >= 0.9) {
      this.sfx.tick(true);
      this.showToast('PERFECT', 'on the beat', 'perfect', 0.55);
    } else if (q >= 0.45) {
      this.sfx.tick();
      this.showToast('GOOD', 'keep the turnover', 'good', 0.5);
    } else {
      this.sfx.step(0.5);
      this.showToast(err < 0 ? 'EARLY' : 'LATE', 'hit the next one', 'bad', 0.55);
    }
  }

  private vaultTap(): void {
    const t = this.sim.stageTime;
    if (this.sim.stage !== 'pole') return;

    if (!this.swingClicked && t >= C.SWING_OPEN && t < C.SWING_CLOSE) {
      const err = t - C.SWING_IDEAL;
      this.swingClicked = true;
      this.swingEarly = err < 0;
      this.sim.swing();
      this.swingQ = this.sim.swingQ;
      this.showToast(
        this.tapLabel(this.swingQ, this.swingEarly) + ' SWING',
        err < -0.15 ? 'early — let the ring reach gold' : err > 0.15 ? 'late — the ring had passed' : 'ring in the gold zone',
        this.tapTone(this.swingQ),
      );
      this.sfx.swing();
      this.flash = 0.3;
      return;
    }

    if (!this.turnClicked && t > C.TURN_OPEN - C.TURN_LEAD) {
      const err = t - C.TURN_IDEAL;
      this.turnClicked = true;
      this.turnEarly = err < 0;
      this.sim.turn();
      this.turnQ = this.sim.turnQ;
      this.showToast(
        this.tapLabel(this.turnQ, this.turnEarly) + ' TURN',
        err < -0.15 ? 'early — the top comes a beat later' : err > 0.05 ? 'late — the top had passed' : 'ring in the gold zone',
        this.tapTone(this.turnQ),
      );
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
    const nb = this.nextBeat();
    const stepT = (2 * C.STEP_LEN) / Math.max(1, this.sim.speed);
    const prev = nb.t - stepT;
    return Math.abs(nb.t) < Math.abs(prev) ? nb.t : prev;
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
      if (!this.swingClicked && t >= C.SWING_OPEN && t < C.SWING_CLOSE) return { cue: CUES.swing, slow: C.SLOW_VAULT };
      // after a missed swing the turn is still live — cue it once the swing window is gone
      const turnLive = this.swingClicked || t >= C.SWING_CLOSE;
      if (turnLive && !this.turnClicked && t >= C.TURN_OPEN - C.TURN_LEAD && t < C.TURN_CLOSE) {
        return { cue: CUES.turn, slow: C.SLOW_VAULT };
      }
    }
    return { cue: null, slow: 1 };
  }

  private setCueDOM(cue: Cue): void {
    this.el.cue.dataset.tone = cue.tone;
    this.el.cue.classList.toggle('compact', !!cue.compact);
    this.el.cueKicker.textContent = cue.kicker;
    this.el.cueAction.textContent = cue.action;
    this.el.cuePhase.textContent = cue.phase;
    this.el.cueSub.textContent = cue.sub;
  }

  private updateCue(): void {
    if (this.inspect) {
      this.slowTarget = this.inspectSpeed;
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
      this.el.cue.classList.toggle('hot', hot);
    } else if (this.cueId) {
      this.cueId = '';
      this.el.cue.setAttribute('aria-hidden', 'true');
      this.el.cue.classList.remove('on', 'hot', 'swap');
    }
    this.el.prompt.classList.toggle('suppressed', !!cue);
  }

  /** The cue card's sub line as the live call for a swing/turn window. */
  private updateCueSub(kind: 'swing' | 'turn'): void {
    const st = tapWindowState(kind, this.sim.stageTime, false);
    this.el.cueSub.textContent =
      st.phase === 'tap'
        ? 'ring in the gold zone — tap'
        : st.phase === 'late-ok'
          ? 'late — tap now, it still counts'
          : st.phase === 'too-late'
            ? 'too late — this one finishes lower'
            : 'wait for the ring to reach the gold zone';
  }

  private updateTimeScale(dt: number): void {
    const rate = this.slowTarget < this.timeScale ? 10 : 6;
    this.timeScale += (this.slowTarget - this.timeScale) * (1 - Math.exp(-dt * rate));
    if (Math.abs(this.timeScale - 1) < 0.004) this.timeScale = 1;
  }

  private stepSim(dt: number): void {
    const s = this.sim;
    // the title screen holds a still scene: never run an attempt behind it
    if (this.mode === 'title') return;
    if (this.paused) return;
    if (this.auto || this.inspect) {
      if (s.stage === 'run') {
        this.plantQ = 1;
        s.plantQ = 1;
        s.runQ = 1;
        this.runSum = 6;
        this.runCount = 6;
        this.plantClicked = true;
      }
      if (s.stage === 'pole' && !this.autoSwing && s.stageTime >= 0.4) {
        this.autoSwing = true;
        this.swingQ = 1;
        this.swingClicked = true;
        s.swing();
      }
      if (s.stage === 'pole' && !this.autoTurn && s.stageTime >= 1.0) {
        this.autoTurn = true;
        this.turnQ = 1;
        this.turnClicked = true;
        s.turn();
      }
      if (!isNaN(this.shotT) && s.stage === this.shotStage && s.stageTime >= this.shotT) this.paused = true;
      if (!isNaN(this.shotX) && s.stage === 'run' && s.hipX >= this.shotX) this.paused = true;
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
      this.setPrompt('TIME THE SWING', 'then the turn at the top');
      s.plantQ = Math.max(0.08, this.plantQ);
      this.sfx.plant();
      this.cam.shake = 0.25;
    }
    if (before === 'pole' && s.stage === 'air') {
      // the tap window closes at the release, so the missed turn has to be
      // called on the transition — the old stage-time check could never fire
      if (!this.turnClicked && !this.turnMissed) {
        this.turnMissed = true;
        this.showToast('TURN MISSED', 'same form — a lower launch', 'bad', 1);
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
      this.sfx.crowd(!s.barHit);
      this.resultTimer = 0.75;
      this.el.prompt.classList.remove('on');
      this.mode = 'result';
      this.fillResult();
    }
    // a window that closes untouched still needs to say so
    if (s.stage === 'pole' && !this.swingClicked && !this.swingMissed && s.stageTime >= C.SWING_CLOSE) {
      this.swingMissed = true;
      this.showToast('SWING MISSED', 'same form — a lower vault', 'bad', 1);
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

  // dev-only inspection mode: ?auto=1&s=pole&t=1.1&cam=0.6,3,105
  private q = new URLSearchParams(location.search);
  private auto = this.q.has('auto');
  private shotStage = this.q.get('s') ?? 'pole';
  private shotT = this.q.has('t') ? parseFloat(this.q.get('t') ?? '0') : NaN;
  private shotX = this.q.has('x') ? parseFloat(this.q.get('x') ?? '0') : NaN;
  private debugCam = this.q.has('cam') ? (this.q.get('cam') ?? '').split(',').map(Number) : null;
  private paused = false;

  // ---------------------------------------------------------------- UI ----

  private setBarUI(): void {
    this.el.barHeight.textContent = C.BAR_H.toFixed(2);
  }

  private updateUI(dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.classList.remove('on');
    }
    if (this.resultTimer > 0) {
      this.resultTimer -= dt;
      if (this.resultTimer <= 0) this.showOverlay(this.el.result);
    }
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.2);
    if (this.sim.barHit) {
      this.el.barState.textContent = 'BAR DOWN';
      this.el.barState.classList.add('down');
    }
    if (this.mode === 'vault' && this.sim.stage === 'pole') {
      const t = this.sim.stageTime;
      if (!this.swingClicked && t < C.SWING_OPEN) {
        this.setPrompt('LOAD THE POLE', 'the gold zone is coming');
      } else if (!this.swingClicked && t < C.SWING_CLOSE) {
        this.tapPrompt(tapWindowState('swing', t, this.swingClicked), 'swing');
      } else if (!this.turnClicked && t < C.TURN_OPEN - C.TURN_LEAD) {
        this.setPrompt('HOLD THE TURN', 'the gold zone opens at the top');
      } else if (!this.turnClicked && t < C.TURN_CLOSE) {
        this.tapPrompt(tapWindowState('turn', t, this.turnClicked), 'turn');
      } else {
        this.setPrompt('EXTEND', 'ride the recoil');
      }
    }
    if (this.inspect) this.updateInspect();
  }

  private updateInspect(): void {
    const s = this.sim;
    const f = s.frame();
    const rig = buildRig(f);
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
    this.el.insPole.textContent = `${ang.toFixed(0)}° · sag ${f.bend.toFixed(2)} m`;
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
    const cleared = r.cleared;
    const near = cleared && r.margin < 0.12;
    this.el.verdict.textContent = cleared ? 'CLEARED' : r.barHit ? 'BAR DOWN' : 'NO HEIGHT';
    this.el.verdict.classList.toggle('fail', !cleared);
    this.el.verdict.classList.toggle('tight', !!near);
    this.el.resHeight.textContent = cleared ? C.BAR_H.toFixed(2) : '—';
    this.el.resSub.textContent = cleared
      ? near
        ? `Kissed the bar and it stayed up · ${Math.max(0, r.margin).toFixed(2)} m`
        : `Clean clearance · ${Math.max(0, r.margin).toFixed(2)} m above the bar`
      : r.barHit
        ? 'The bar came off the standards'
        : 'The vault fell short of the bar';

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
      // OFF instead of a direction that does not exist
      const label = g.label === 'APPROACH' && q < GRADE_Q.good ? 'OFF' : this.tapLabel(q, g.early);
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

  // ------------------------------------------------------------- render ---

  private updateRings(): void {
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
    if (s.stage === 'run') {
      const T = this.timeToTakeoff();
      if (T < C.PLANT_OPEN) {
        // plant reticle: the ring rides the plant timing window
        const q = timingQuality(T - C.PLANT_IDEAL, C.PLANT_SD);
        push('plant', { x: C.BOX_X, y: 0.02 }, { q, inZone: q >= GRADE_Q.great, late: T < C.PLANT_IDEAL }, 'PLANT');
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
          const q = timingQuality(-nb.t, C.BEAT_SD);
          if (q > 0) {
            push('run', { x: nb.cycleX + 0.15, y: 0.03 }, { q, inZone: q >= GRADE_Q.great, late: false }, 'BEAT');
          } else {
            // outside the scoring window the ring keeps drifting in toward the
            // beat instead of freezing and then snapping inward at the edge
            rings.push({
              pos: { x: nb.cycleX + 0.15, y: 0.03 },
              r: beatDriftR(nb.t),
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
      if (!this.swingClicked && t < C.SWING_CLOSE) {
        push('swing', { x: s.cm.x, y: s.cm.y - 0.15 }, tapWindowState('swing', t, this.swingClicked), 'SWING');
      }
      if (!this.turnClicked && t >= C.TURN_OPEN - C.TURN_LEAD && t < C.TURN_CLOSE) {
        push('turn', { x: s.cm.x, y: s.cm.y + 0.25 }, tapWindowState('turn', t, this.turnClicked), 'TURN');
      }
    }
    this.rings = rings;
  }

  private lastView: Viewport = { W: 0, H: 0 };

  private updateCamera(dt: number): void {
    if (this.debugCam && this.debugCam.length === 3) return;
    const view = this.view();
    // the canvas resized (a rotation, a window drag): the old framing belongs
    // to the old shape, so re-frame rather than drift through a clipped shot
    if (view.W !== this.lastView.W || view.H !== this.lastView.H) {
      this.lastView = view;
      this.snapCamera();
    }
    this.cam.update(dt, this.sim, this.sim.frame(), view, { inspect: this.inspectInset() });
    if (this.cam.shake > 0) this.cam.shake = Math.max(0, this.cam.shake - dt * 1.8);
  }

  /** Cut straight to the current framing (a new attempt or a mode change). */
  private snapCamera(): void {
    this.cam.cut(this.sim, this.sim.frame(), this.view(), { inspect: this.inspectInset() });
    this.cam.shake = 0;
  }

  private view(): Viewport {
    return { W: this.renderer.W || 1280, H: this.renderer.H || 720 };
  }

  /** Screen fraction the inspector readout covers on the left. The close-up is
   *  framed in the free area beside it, so the vaulter is never hidden by the
   *  panel that is there to inspect them. */
  private inspectInset(): number {
    if (!this.inspect) return 0;
    const r = this.el.inspect.getBoundingClientRect();
    return clamp((r.right + 14) / (this.renderer.W || 1), 0, 0.62);
  }

  private render(dt: number): void {
    const s = this.sim;
    this.updateRings();
    this.updateCamera(dt);
    const f: Frame = s.frame();
    if (this.debugCam && this.debugCam.length === 3) {
      this.cam.x = this.debugCam[0];
      this.cam.y = this.debugCam[1];
      this.cam.scale = this.debugCam[2];
      this.cam.shake = 0;
    }

    if (s.stage === 'pole' || s.stage === 'air') {
      this.trailT += dt;
      if (this.trailT > 0.045) {
        this.trailT = 0;
        this.trail.push({ x: s.cm.x, y: s.cm.y });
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
    });
  }
}
