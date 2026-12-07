export function isQuietNightHour(hour: number): boolean {
  return hour >= 22 || hour < 8;
}

/**
 * Pure Web Audio API procedural ASMR sound synthesizer.
 * Uses a master DynamicsCompressorNode so delicate clicks, silk plucks,
 * insect wing buzz, and crunches stay clearly audible without clipping.
 */
export class MicroAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.75;
  private quietHours = true;
  private hourOfDay: () => number = () => new Date().getHours();
  private lastStepMs = 0;
  private lastBuzzMs = 0;

  private targetGain(): number {
    if (this.muted) return 0;
    const scale = this.quietHours && isQuietNightHour(this.hourOfDay()) ? 0.45 : 1.0;
    return this.volume * scale;
  }

  private applyMasterGain(): void {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.targetGain(), this.ctx.currentTime, 0.02);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.applyMasterGain();
  }

  setQuietHours(enabled: boolean, hourFn?: () => number): void {
    this.quietHours = enabled;
    if (hourFn) this.hourOfDay = hourFn;
    this.applyMasterGain();
  }

  get effectiveGain(): number {
    return this.targetGain();
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || this.volume <= 0.01) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-14, this.ctx.currentTime);
      comp.ratio.setValueAtTime(4, this.ctx.currentTime);
      comp.attack.setValueAtTime(0.003, this.ctx.currentTime);
      comp.release.setValueAtTime(0.12, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.targetGain(), this.ctx.currentTime);
      comp.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.masterGain = this.masterGain;

      // Keep compressor input reference by wiring sounds to comp via masterBus
      this.busNode = comp;

      const len = Math.floor(this.ctx.sampleRate * 0.08);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
      }
      this.noiseBuffer = buf;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private busNode: AudioNode | null = null;

  private getOutputNode(): AudioNode | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    return this.busNode ?? this.masterGain;
  }

  /**
   * Subtle dual-transient chitinous tap when a spider leg lands on screen/window edge.
   */
  playStep(normX = 0.5, speed = 80): void {
    const nowMs = performance.now();
    if (nowMs - this.lastStepMs < 58) return;
    this.lastStepMs = nowMs;

    const ctx = this.ensureContext();
    const out = this.getOutputNode();
    if (!ctx || !out || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const speedFactor = 0.55 + Math.min(0.85, speed / 220);

    // 1) Crisp tarsal click transient
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const baseF = 950 + Math.random() * 650;
    osc.frequency.setValueAtTime(baseF, now);
    osc.frequency.exponentialRampToValueAtTime(baseF * 0.35, now + 0.016);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.16 * speedFactor, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);

    // 2) Micro chitin brush noise
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2800 + Math.random() * 1400, now);
    filter.Q.setValueAtTime(2.8, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.24 * speedFactor, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, normX * 2 - 1)), now);

    osc.connect(oscGain);
    oscGain.connect(pan);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(pan);
    pan.connect(out);

    osc.start(now);
    osc.stop(now + 0.024);
    src.start(now);
    src.stop(now + 0.028);
  }

  /**
   * Resonant elastic silk strand pluck (web spin, trap catch, pounce dragline).
   */
  playSilkPluck(normX = 0.5, strength = 0.7): void {
    const ctx = this.ensureContext();
    const out = this.getOutputNode();
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const level = Math.min(1.2, Math.max(0.25, strength)) * 0.34;
    const baseFreq = 195 + Math.random() * 65;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(baseFreq, now);
    osc1.frequency.exponentialRampToValueAtTime(baseFreq * 0.78, now + 0.24);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(baseFreq * 2.02, now);
    osc2.frequency.exponentialRampToValueAtTime(baseFreq * 1.5, now + 0.16);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    const gain2 = ctx.createGain();
    gain2.gain.setValueAtTime(level * 0.45, now);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, normX * 2 - 1)), now);

    osc1.connect(gain);
    osc2.connect(gain2);
    gain.connect(pan);
    gain2.connect(pan);
    pan.connect(out);

    osc1.start(now);
    osc1.stop(now + 0.29);
    osc2.start(now);
    osc2.stop(now + 0.19);
  }

  /**
   * Crisp bite / silk-wrap crunch when capturing prey.
   */
  playCrunch(normX = 0.5): void {
    const ctx = this.ensureContext();
    const out = this.getOutputNode();
    if (!ctx || !out || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1750, now);
    filter.Q.setValueAtTime(1.4, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    const snap = ctx.createOscillator();
    snap.type = 'sine';
    snap.frequency.setValueAtTime(420, now);
    snap.frequency.exponentialRampToValueAtTime(110, now + 0.04);
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.28, now);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, normX * 2 - 1)), now);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    snap.connect(snapGain);
    snapGain.connect(pan);
    pan.connect(out);

    src.start(now);
    src.stop(now + 0.06);
    snap.start(now);
    snap.stop(now + 0.05);
  }

  /**
   * Subtle delicate wing flutter / buzz when insects fly or struggle on a web.
   */
  playWingBuzz(normX = 0.5, trapped = false): void {
    const nowMs = performance.now();
    const cooldown = trapped ? 260 : 620;
    if (nowMs - this.lastBuzzMs < cooldown) return;
    this.lastBuzzMs = nowMs;

    const ctx = this.ensureContext();
    const out = this.getOutputNode();
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const dur = trapped ? 0.14 : 0.11;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(trapped ? 215 + Math.random() * 45 : 165 + Math.random() * 30, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(trapped ? 780 : 540, now);
    filter.Q.setValueAtTime(2.6, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(trapped ? 0.14 : 0.065, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, normX * 2 - 1)), now);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    pan.connect(out);

    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  /**
   * Chatter blips for a speech bubble ("beep beep beep"): one short square-wave tone
   * per syllable-ish chunk, pitch hopping around a voice note. Original synthesis.
   * @param syllables how many blips (clamped 2..8)
   * @param voiceHz the spider's base pitch, so each spider sounds a little different
   */
  playChatterBlips(normX = 0.5, syllables = 4, voiceHz = 620): void {
    const ctx = this.ensureContext();
    const out = this.getOutputNode();
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, normX * 2 - 1)), now);
    pan.connect(out);

    const count = Math.max(2, Math.min(8, Math.round(syllables)));
    const steps = [0, 3, -2, 5, 1, -3, 4, 2];
    for (let i = 0; i < count; i++) {
      const t0 = now + i * 0.085;
      const hz = voiceHz * Math.pow(2, steps[i % steps.length] / 12);
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(hz, t0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.06, t0 + 0.006);
      gain.gain.setValueAtTime(0.06, t0 + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.06);
      osc.connect(gain);
      gain.connect(pan);
      osc.start(t0);
      osc.stop(t0 + 0.07);
    }
  }

  /** Soft melodic jumping-spider purr / chirp when gently petted or stroked. */
  playHappyTrill(normX = 0.5): void {
    const ctx = this.ensureContext();
    const out = this.getOutputNode();
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, normX * 2 - 1)), now);
    pan.connect(out);

    const freqs = [520, 660, 790];
    for (let i = 0; i < freqs.length; i++) {
      const t0 = now + i * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], t0);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 1.15, t0 + 0.07);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.14, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
      osc.connect(gain);
      gain.connect(pan);
      osc.start(t0);
      osc.stop(t0 + 0.1);
    }
  }

  /** Warm silk greeting chord once per day on morning recognition. */
  playMorningChime(normX = 0.5): void {
    const ctx = this.ensureContext();
    const out = this.getOutputNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, normX * 2 - 1)), now);
    pan.connect(out);
    [440, 554.37, 659.25].forEach((freq, idx) => {
      const t0 = now + idx * 0.07;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.12, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
      osc.connect(gain);
      gain.connect(pan);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }

  /** Celebratory soft hatch crackle & chime when a new spiderling emerges. */
  playHatchChime(normX = 0.5): void {
    const ctx = this.ensureContext();
    const out = this.getOutputNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, normX * 2 - 1)), now);
    pan.connect(out);
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const t0 = now + idx * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.16, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
      osc.connect(gain);
      gain.connect(pan);
      osc.start(t0);
      osc.stop(t0 + 0.36);
    });
  }
}
