import { CharacterId, TILE_LABELS, TileCode } from '@guobiao/shared';

const CHAR_VOICE_PROFILE: Record<CharacterId, { pitch: number; rate: number }> = {
  kaiji: { pitch: 1.05, rate: 1.08 },
  endou: { pitch: 0.86, rate: 0.98 },
  ohtsuki: { pitch: 0.78, rate: 1.02 },
  tonegawa: { pitch: 0.82, rate: 0.95 },
  ichijou: { pitch: 1.12, rate: 1.04 },
  hyoudou: { pitch: 0.68, rate: 0.9 },
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  private zhVoice: SpeechSynthesisVoice | null = null;
  public enabled = true;

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const pickVoice = () => {
        const voices = window.speechSynthesis.getVoices();
        this.zhVoice =
          voices.find((v) => v.lang === 'zh-CN' && /Xiaoxiao|Yunxi|Tingting|Sinji|Google/i.test(v.name)) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('zh')) ||
          null;
      };
      pickVoice();
      window.speechSynthesis.onvoiceschanged = pickVoice;
    }
  }

  private ensureCtx(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Crisp Chinese voice callout using Web Speech Synthesis */
  public speak(text: string, characterId: CharacterId = 'kaiji', interrupt = true): void {
    if (!this.enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      if (interrupt) window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      if (this.zhVoice) utter.voice = this.zhVoice;
      const profile = CHAR_VOICE_PROFILE[characterId] || { pitch: 1.0, rate: 1.05 };
      utter.pitch = profile.pitch;
      utter.rate = profile.rate;
      utter.volume = 1.0;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore browser autoplay restrictions before first tap
    }
  }

  /** Realistic wooden/ivory mahjong tile clack sound */
  public playTileClick(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    // Short filtered noise burst + crisp resonant knock
    const bufferSize = Math.floor(ctx.sampleRate * 0.04);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1850;
    filter.Q.value = 2.4;
    const gain = ctx.createGain();
    gain.gain.value = 0.28;
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
  }

  /** Announce discarded tile name clearly (e.g. "三万", "红中", "发财") + clack */
  public announceDiscard(tile: TileCode, characterId: CharacterId = 'kaiji'): void {
    this.playTileClick();
    const label = TILE_LABELS[tile] || tile;
    this.speak(label, characterId, true);
  }

  /** Gentle chime when it becomes the player's turn */
  public playMyTurnChime(): void {
    this.playTone(587.33, 0.1, 'sine', 0.11, 0);
    this.playTone(880, 0.16, 'sine', 0.12, 0.08);
  }

  private playTone(freq: number, duration: number, type: OscillatorType = 'triangle', gainVal = 0.12, delay = 0): void {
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

  public playAction(kind: 'chi' | 'pong' | 'kong' | 'flower', label?: string, characterId: CharacterId = 'kaiji'): void {
    this.playTileClick();
    const spoken =
      label ||
      (kind === 'chi' ? '吃' : kind === 'pong' ? '碰' : kind === 'kong' ? '杠' : '补花');
    this.speak(spoken, characterId, true);
    if (kind === 'kong') {
      this.playTone(150, 0.22, 'sawtooth', 0.12, 0.02);
    }
  }

  public playHu(isSpecial = false, spokenText?: string, characterId: CharacterId = 'kaiji'): void {
    const notes = isSpecial ? [262, 330, 392, 523, 659] : [330, 440, 554];
    notes.forEach((f, idx) => {
      this.playTone(f, 0.24, 'triangle', 0.1, idx * 0.06);
    });
    this.speak(spokenText || (isSpecial ? '绝命逆转，和牌！' : '和牌！'), characterId, true);
  }
}

export const soundEngine = new SoundEngine();
