class SoundEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private ensureCtx(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(freq: number, duration: number, type: OscillatorType = 'triangle', gainVal = 0.14, delay = 0): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
    gain.gain.setValueAtTime(gainVal, ctx.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime + delay);
    osc.stop(ctx.currentTime + delay + duration);
  }

  public playTileClick(): void {
    this.playTone(880, 0.05, 'triangle', 0.12);
    this.playTone(420, 0.07, 'sine', 0.1, 0.015);
  }

  public playAction(kind: 'chi' | 'pong' | 'kong' | 'flower'): void {
    if (kind === 'kong') {
      this.playTone(140, 0.28, 'sawtooth', 0.18);
      this.playTone(520, 0.18, 'square', 0.12, 0.05);
      this.playTone(780, 0.25, 'triangle', 0.15, 0.12);
    } else if (kind === 'pong') {
      this.playTone(320, 0.12, 'sawtooth', 0.14);
      this.playTone(640, 0.16, 'triangle', 0.14, 0.04);
    } else if (kind === 'chi') {
      this.playTone(440, 0.1, 'triangle', 0.12);
      this.playTone(554, 0.12, 'triangle', 0.12, 0.05);
    } else {
      this.playTone(660, 0.08, 'sine', 0.1);
      this.playTone(990, 0.12, 'sine', 0.1, 0.05);
    }
  }

  public playHu(isSpecial = false): void {
    const notes = isSpecial ? [220, 330, 440, 554, 659, 880] : [330, 440, 554, 659];
    notes.forEach((f, idx) => {
      this.playTone(f, 0.32, isSpecial ? 'sawtooth' : 'triangle', 0.14, idx * 0.07);
    });
  }
}

export const soundEngine = new SoundEngine();
