import { CharacterId, TILE_LABELS, TileCode } from '@guobiao/shared';

const CHAR_VOICE_PROFILE: Record<CharacterId, { pitch: number; rate: number; playbackRate: number }> = {
  kaiji: { pitch: 1.05, rate: 1.08, playbackRate: 1.03 },
  endou: { pitch: 0.86, rate: 0.98, playbackRate: 0.94 },
  ohtsuki: { pitch: 0.78, rate: 1.02, playbackRate: 0.92 },
  tonegawa: { pitch: 0.82, rate: 0.95, playbackRate: 0.96 },
  ichijou: { pitch: 1.12, rate: 1.04, playbackRate: 1.08 },
  hyoudou: { pitch: 0.68, rate: 0.9, playbackRate: 0.88 },
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  private zhVoice: SpeechSynthesisVoice | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingCache = new Map<string, Promise<AudioBuffer | null>>();
  private activeVoiceNode: AudioBufferSourceNode | null = null;
  private activeHtmlAudio: HTMLAudioElement | null = null;
  private unlocked = false;
  public enabled = true;

  constructor() {
    if (typeof window !== 'undefined') {
      const unlockHandler = () => {
        this.unlock();
      };
      window.addEventListener('pointerdown', unlockHandler, { passive: true });
      window.addEventListener('touchstart', unlockHandler, { passive: true });
      window.addEventListener('click', unlockHandler, { passive: true });
      const resumeOnVisible = () => {
        if (document.visibilityState === 'visible') {
          this.unlocked = false;
          if (this.ctx && (this.ctx.state as string) !== 'running') {
            this.ctx.resume().catch(() => {});
          }
        }
      };
      document.addEventListener('visibilitychange', resumeOnVisible);
      window.addEventListener('pageshow', resumeOnVisible);

      if ('speechSynthesis' in window) {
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
  }

  private createFreshCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const old = this.ctx;
    if (old) {
      try {
        old.close().catch(() => {});
      } catch {
        // Ignore
      }
    }
    this.ctx = null;
    this.bufferCache.clear();
    this.loadingCache.clear();
    this.unlocked = false;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const next = new AC();
    next.onstatechange = () => {
      if ((next.state as string) === 'interrupted' || next.state === 'suspended') {
        this.unlocked = false;
      }
    };
    this.ctx = next;
    return next;
  }

  /** Toggle game sound on/off; turning ON inside a user click rebuilds any stuck/interrupted iOS AudioContext */
  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (!next) {
      if (this.activeVoiceNode) {
        try { this.activeVoiceNode.stop(); } catch {}
        this.activeVoiceNode = null;
      }
      if (this.activeHtmlAudio) {
        try { this.activeHtmlAudio.pause(); } catch {}
        this.activeHtmlAudio = null;
      }
      return;
    }
    // User explicitly turned sound ON: force-recover or recreate AudioContext inside this user gesture
    const state = this.ctx ? (this.ctx.state as string) : 'none';
    if (!this.ctx || state === 'closed' || state === 'interrupted') {
      this.createFreshCtx();
    }
    this.unlocked = false;
    this.unlock();
    // If still not running after resume attempt (zombie iOS audio session), recreate once
    if (this.ctx && (this.ctx.state as string) !== 'running') {
      this.ctx.resume().then(() => {
        if (this.ctx && (this.ctx.state as string) !== 'running') {
          this.createFreshCtx();
          this.unlock();
        }
      }).catch(() => {
        this.createFreshCtx();
        this.unlock();
      });
    }
  }

  /** Unlock Web Audio on iOS Safari & Chrome Mobile on first/resumed user gesture */
  public unlock(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const st = ctx.state as string;
    if (st === 'closed') {
      const fresh = this.createFreshCtx();
      if (!fresh) return;
      fresh.resume().catch(() => {});
    } else if (st !== 'running') {
      // Handles both 'suspended' and iOS Safari's 'interrupted' state!
      ctx.resume().catch(() => {
        this.createFreshCtx();
      });
    }
    if (!this.unlocked && this.ctx) {
      try {
        const silentBuf = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(this.ctx.destination);
        src.start(0);
        this.unlocked = true;
      } catch {
        // Ignore
      }
    }
  }

  private ensureCtx(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx || (this.ctx.state as string) === 'closed') {
      this.createFreshCtx();
    }
    if (this.ctx && (this.ctx.state as string) !== 'running') {
      // Resume both 'suspended' and WebKit 'interrupted' states
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private async loadVoiceBuffer(clipKey: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(clipKey);
    if (cached) return cached;

    const existing = this.loadingCache.get(clipKey);
    if (existing) return existing;

    const ctx = this.ensureCtx();
    if (!ctx) return null;

    const promise = (async () => {
      try {
        const res = await fetch(`/audio/zh/${clipKey}.mp3`, { cache: 'force-cache' });
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.bufferCache.set(clipKey, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loadingCache.delete(clipKey);
      }
    })();

    this.loadingCache.set(clipKey, promise);
    return promise;
  }

  private playVoiceClip(clipKey: string, characterId: CharacterId = 'kaiji', fallbackText?: string): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const profile = CHAR_VOICE_PROFILE[characterId] || { pitch: 1.0, rate: 1.05, playbackRate: 1.0 };

    const stopCurrent = () => {
      if (this.activeVoiceNode) {
        try {
          this.activeVoiceNode.stop();
        } catch {
          // Ignore
        }
        this.activeVoiceNode = null;
      }
      if (this.activeHtmlAudio) {
        try {
          this.activeHtmlAudio.pause();
          this.activeHtmlAudio.currentTime = 0;
        } catch {
          // Ignore
        }
        this.activeHtmlAudio = null;
      }
    };

    const ctx = this.ensureCtx();
    if (ctx) {
      this.loadVoiceBuffer(clipKey).then((buf) => {
        if (!this.enabled) return;
        if (buf && this.ctx) {
          if ((this.ctx.state as string) !== 'running') {
            this.ctx.resume().catch(() => {});
          }
          stopCurrent();
          try {
            const src = this.ctx.createBufferSource();
            src.buffer = buf;
            src.playbackRate.value = profile.playbackRate;
            const gain = this.ctx.createGain();
            gain.gain.value = 1.35;
            src.connect(gain);
            gain.connect(this.ctx.destination);
            src.onended = () => {
              if (this.activeVoiceNode === src) this.activeVoiceNode = null;
            };
            this.activeVoiceNode = src;
            src.start(0);
            return;
          } catch {
            // Fall through to HTMLAudioElement
          }
        }
        this.playHtmlAudioFallback(clipKey, profile.playbackRate, fallbackText, characterId);
      });
    } else {
      this.playHtmlAudioFallback(clipKey, profile.playbackRate, fallbackText, characterId);
    }
  }

  private playHtmlAudioFallback(
    clipKey: string,
    playbackRate: number,
    fallbackText?: string,
    characterId: CharacterId = 'kaiji'
  ): void {
    if (!this.enabled || typeof window === 'undefined') return;
    try {
      if (this.activeHtmlAudio) {
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio.currentTime = 0;
      }
      const audio = new Audio(`/audio/zh/${clipKey}.mp3`);
      audio.playbackRate = playbackRate;
      audio.volume = 1.0;
      this.activeHtmlAudio = audio;
      audio.play().catch(() => {
        if (fallbackText) this.speak(fallbackText, characterId, true);
      });
    } catch {
      if (fallbackText) this.speak(fallbackText, characterId, true);
    }
  }

  /** Fallback Web Speech Synthesis (used only if pre-recorded mp3 fails) */
  public speak(text: string, characterId: CharacterId = 'kaiji', interrupt = true): void {
    if (!this.enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      if (interrupt) window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      if (this.zhVoice) utter.voice = this.zhVoice;
      const profile = CHAR_VOICE_PROFILE[characterId] || { pitch: 1.0, rate: 1.05, playbackRate: 1.0 };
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

  /** Announce discarded tile name clearly via real Chinese voice .mp3 + tile clack */
  public announceDiscard(tile: TileCode, characterId: CharacterId = 'kaiji'): void {
    this.playTileClick();
    const label = TILE_LABELS[tile] || tile;
    const clipKey = tile.startsWith('H') ? 'flower' : tile;
    this.playVoiceClip(clipKey, characterId, label);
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

  public playAction(
    kind: 'chi' | 'pong' | 'kong' | 'flower' | 'ting',
    label?: string,
    characterId: CharacterId = 'kaiji'
  ): void {
    this.playTileClick();
    let clipKey = 'chi';
    if (kind === 'chi') clipKey = 'chi';
    else if (kind === 'pong') clipKey = 'pong';
    else if (kind === 'flower') clipKey = 'flower';
    else if (kind === 'ting') {
      clipKey = 'ting';
      this.playTone(440, 0.18, 'triangle', 0.12, 0);
      this.playTone(659.25, 0.24, 'triangle', 0.12, 0.07);
    } else if (kind === 'kong') {
      if (label?.includes('暗杠')) clipKey = 'kong_concealed';
      else if (label?.includes('补杠')) clipKey = 'kong_added';
      else if (label?.includes('明杠')) clipKey = 'kong_exposed';
      else clipKey = 'kong';
      this.playTone(150, 0.22, 'sawtooth', 0.12, 0.02);
    }
    const fallback =
      label ||
      (kind === 'chi' ? '吃' : kind === 'pong' ? '碰' : kind === 'kong' ? '杠' : kind === 'ting' ? '听牌' : '补花');
    this.playVoiceClip(clipKey, characterId, fallback);
  }

  private resolveHuClipKey(spokenText?: string): string {
    const text = spokenText || '';
    if (text.includes('国士无双')) return 'sp_guoshi';
    if (text.includes('十三幺')) return 'sp_thirteen_orphans';
    if (text.includes('大四喜')) return 'sp_big_four_winds';
    if (text.includes('大三元')) return 'sp_big_three_dragons';
    if (text.includes('九莲宝灯')) return 'sp_nine_gates';
    if (text.includes('绿一色')) return 'sp_all_green';
    if (text.includes('字一色')) return 'sp_all_honors';
    if (text.includes('清一色')) return 'sp_full_flush';
    if (text.includes('碰碰和')) return 'sp_all_pungs';
    if (text.includes('海底捞月')) return 'sp_haidi';
    if (text.includes('妙手回春')) return 'sp_miaoshou';
    if (text.includes('杠上开花')) return 'sp_gangkai';
    if (text.includes('抢杠')) return 'robbing_kong';
    if (text.includes('自摸')) return 'zimo';
    return 'hu';
  }

  public playHu(isSpecial = false, spokenText?: string, characterId: CharacterId = 'kaiji'): void {
    const notes = isSpecial ? [262, 330, 392, 523, 659] : [330, 440, 554];
    notes.forEach((f, idx) => {
      this.playTone(f, 0.24, 'triangle', 0.1, idx * 0.06);
    });
    const clipKey = this.resolveHuClipKey(spokenText);
    this.playVoiceClip(clipKey, characterId, spokenText || '和牌');
  }

  /** Mechanical Pachinko steel-ball launch spring click */
  public playPachinkoLaunch(): void {
    this.playTone(1200, 0.045, 'triangle', 0.14, 0);
    this.playTone(620, 0.06, 'sine', 0.1, 0.02);
  }

  /** Metallic steel-ball-into-roulette-plate chime (tier 1 -> 2 -> 3 ascending suspense) */
  public playPachinkoTierDrop(tier: 1 | 2 | 3): void {
    if (tier === 1) {
      this.playTone(987.77, 0.09, 'sine', 0.14, 0);
      this.playTone(1318.5, 0.13, 'triangle', 0.13, 0.06);
    } else if (tier === 2) {
      this.playTone(1174.66, 0.1, 'sine', 0.15, 0);
      this.playTone(1567.98, 0.14, 'triangle', 0.15, 0.06);
      this.playTone(1975.53, 0.16, 'sine', 0.12, 0.12);
    } else {
      this.playTone(880, 0.12, 'sawtooth', 0.08, 0);
      this.playTone(1318.5, 0.14, 'triangle', 0.14, 0.06);
      this.playTone(1760, 0.18, 'sine', 0.15, 0.12);
      this.playTone(2349.32, 0.22, 'sine', 0.14, 0.18);
    }
  }

  /** Arcade Pachinko coin-cascade / jackpot fanfare (zero Mahjong voice!) */
  public playPachinkoWin(isJackpot = false): void {
    const notes = isJackpot
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98, 2093.0]
      : [587.33, 739.99, 880, 1174.66];
    notes.forEach((f, idx) => {
      this.playTone(f, isJackpot ? 0.28 : 0.18, 'triangle', isJackpot ? 0.14 : 0.11, idx * 0.055);
    });
  }

  /** Espoir crisp cardstock snap onto velvet table (NOT a Mahjong tile clack) */
  public playCardPlace(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * 0.055);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.22));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 900;
    const gain = ctx.createGain();
    gain.gain.value = 0.22;
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
    this.playTone(220, 0.05, 'sine', 0.09, 0);
  }

  /** Espoir dramatic CHECK lock sound (mechanical latch + tension pulse) */
  public playCardCheck(): void {
    this.playTone(330, 0.07, 'square', 0.08, 0);
    this.playTone(493.88, 0.14, 'triangle', 0.14, 0.05);
    this.playTone(659.25, 0.18, 'sine', 0.12, 0.1);
  }

  /** Espoir card-flip reveal whoosh */
  public playCardFlip(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * 0.11);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.6;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 1.2;
    const gain = ctx.createGain();
    gain.gain.value = 0.24;
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
    this.playTone(440, 0.12, 'triangle', 0.1, 0.03);
  }

  /** Espoir round judgment fanfare (win / lose / draw) */
  public playEspoirResult(outcome: 'win' | 'lose' | 'draw'): void {
    if (outcome === 'win') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        this.playTone(f, 0.22, 'triangle', 0.13, idx * 0.065);
      });
    } else if (outcome === 'lose') {
      [311.13, 277.18, 220.0].forEach((f, idx) => {
        this.playTone(f, 0.26, 'sawtooth', 0.08, idx * 0.09);
      });
    } else {
      this.playTone(440, 0.14, 'sine', 0.11, 0);
      this.playTone(440, 0.16, 'sine', 0.1, 0.12);
    }
  }

  /** Play pre-recorded neural Chinese voice for a character's quick-chat phrase */
  public playQuickChat(characterId: CharacterId = 'kaiji', phraseIndex?: number, fallbackText?: string): void {
    if (phraseIndex !== undefined && phraseIndex >= 0 && phraseIndex <= 3) {
      this.playVoiceClip(`chat_${characterId}_${phraseIndex}`, characterId, fallbackText);
    } else if (fallbackText) {
      this.speak(fallbackText, characterId, true);
    }
  }
}

export const soundEngine = new SoundEngine();
