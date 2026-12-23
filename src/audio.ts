// Tiny synth sound layer — no audio assets, everything generated live.

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;

  init(): void {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    } catch {
      // audio is optional: a blocked AudioContext must never stop the game
      this.ctx = null;
      this.master = null;
    }
  }

  resume(): void {
    try {
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch {
      // ignore audio failures
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    try {
      if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.02);
    } catch {
      // ignore audio failures
    }
  }

  private now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private noiseBuf(dur: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private noise(dur: number, gain: number, type: BiquadFilterType, freq: number, q = 1, at = 0): void {
    if (!this.ctx || !this.master || this.muted) return;
    const buf = this.noiseBuf(dur);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    const t = this.now() + at;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', at = 0, slideTo?: number): void {
    if (!this.ctx || !this.master || this.muted) return;
    const o = this.ctx.createOscillator();
    o.type = type;
    const t = this.now() + at;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  step(strength = 1): void {
    this.noise(0.09, 0.16 * strength, 'bandpass', 320, 1.4);
    this.tone(84, 0.09, 0.16 * strength, 'sine', 0, 52);
  }

  /** W.280 5.1: the run's footfall — a light step under the rhythm tick, not
   *  the miss thud of step(). */
  footstep(): void {
    this.noise(0.07, 0.055, 'bandpass', 280, 1.4);
    this.tone(72, 0.07, 0.05, 'sine', 0, 46);
  }

  plant(): void {
    this.noise(0.16, 0.3, 'bandpass', 620, 1.1);
    this.tone(160, 0.18, 0.24, 'triangle', 0, 90);
    this.noise(0.4, 0.08, 'highpass', 1800, 0.7, 0.02);
  }

  whoosh(strength = 1): void {
    this.noise(0.42, 0.12 * strength, 'bandpass', 900, 0.8);
  }

  swing(): void {
    this.noise(0.5, 0.1, 'bandpass', 700, 0.7);
    this.tone(220, 0.3, 0.05, 'sine', 0, 340);
  }

  turn(): void {
    this.noise(0.6, 0.13, 'bandpass', 1400, 0.6);
    this.tone(180, 0.5, 0.06, 'sine', 0, 420);
  }

  bar(): void {
    this.tone(1240, 0.5, 0.28, 'triangle', 0, 620);
    this.tone(1870, 0.35, 0.14, 'sine', 0.01, 900);
    this.noise(0.25, 0.12, 'highpass', 2400, 0.6);
  }

  land(impact: number): void {
    const k = Math.min(1, impact);
    this.noise(0.4, 0.24 * (0.4 + k), 'lowpass', 420, 0.9);
    this.tone(62, 0.35, 0.3 * (0.3 + k), 'sine', 0, 38);
    this.noise(0.2, 0.07, 'highpass', 1600, 0.6, 0.05);
  }

  crowd(good: boolean): void {
    if (!this.ctx || !this.master || this.muted) return;
    const dur = good ? 2.4 : 1.1;
    const buf = this.noiseBuf(dur);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = good ? 1100 : 500;
    f.Q.value = 0.5;
    const g = this.ctx.createGain();
    const t = this.now();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(good ? 0.11 : 0.05, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur);
  }

  tick(high = false): void {
    this.tone(high ? 1320 : 880, 0.07, 0.06, 'sine');
  }
}
