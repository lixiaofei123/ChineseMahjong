import { Room, RoomEvent, Track, RemoteTrack, RemoteTrackPublication } from 'livekit-client';

class VoiceChatClient {
  private room: Room | null = null;
  private remoteAudioEls = new Map<string, HTMLAudioElement>();
  public connected = false;
  public micEnabled = true;
  public speakerEnabled = true;
  private onStatusChange: ((state: { connected: boolean; micEnabled: boolean; speakerEnabled: boolean; error?: string }) => void) | null = null;

  public setListener(
    cb: ((state: { connected: boolean; micEnabled: boolean; speakerEnabled: boolean; error?: string }) => void) | null
  ): void {
    this.onStatusChange = cb;
  }

  private emit(error?: string): void {
    this.onStatusChange?.({
      connected: this.connected,
      micEnabled: this.micEnabled,
      speakerEnabled: this.speakerEnabled,
      error,
    });
  }

  private attachAudioTrack(track: RemoteTrack, pub: RemoteTrackPublication): void {
    if (track.kind !== Track.Kind.Audio) return;
    const key = pub.trackSid || track.sid || String(Date.now());
    this.detachAudioTrack(key);
    const el = track.attach() as HTMLAudioElement;
    el.autoplay = true;
    (el as unknown as { playsInline?: boolean }).playsInline = true;
    el.muted = !this.speakerEnabled;
    el.volume = 1.0;
    el.style.display = 'none';
    document.body.appendChild(el);
    this.remoteAudioEls.set(key, el);
    el.play().catch(() => {});
  }

  private detachAudioTrack(key: string): void {
    const el = this.remoteAudioEls.get(key);
    if (el) {
      el.pause();
      el.srcObject = null;
      el.remove();
      this.remoteAudioEls.delete(key);
    }
  }

  public async connect(url: string, token: string): Promise<void> {
    await this.disconnect();

    const room = new Room({
      adaptiveStream: false,
      dynacast: true,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.room = room;

    room.on(RoomEvent.TrackSubscribed, (track, pub) => {
      if (track.kind === Track.Kind.Audio) {
        this.attachAudioTrack(track, pub);
      }
    });

    room.on(RoomEvent.TrackUnsubscribed, (track, pub) => {
      track.detach().forEach((el) => el.remove());
      this.detachAudioTrack(pub.trackSid || track.sid || '');
    });

    room.on(RoomEvent.Disconnected, () => {
      this.cleanupAudioEls();
      this.connected = false;
      this.room = null;
      this.emit();
    });

    try {
      await room.connect(url, token);
      this.connected = true;
      this.speakerEnabled = true;

      // Unlock audio playback on iOS Safari
      room.startAudio().catch(() => {});

      // Attempt to enable microphone; if user denies permission, stay connected in listen-only mode
      try {
        await room.localParticipant.setMicrophoneEnabled(true);
        this.micEnabled = true;
        this.emit();
      } catch {
        this.micEnabled = false;
        this.emit('未获取到麦克风权限，已以仅收听模式加入语音');
      }
    } catch (err) {
      this.cleanupAudioEls();
      this.connected = false;
      this.room = null;
      const msg = err instanceof Error ? err.message : '连接语音服务器失败';
      this.emit(`语音连接失败：${msg}`);
      throw err;
    }
  }

  public async setMicEnabled(enabled: boolean): Promise<boolean> {
    if (!this.room || !this.connected) return false;
    try {
      await this.room.localParticipant.setMicrophoneEnabled(enabled);
      this.micEnabled = enabled;
      this.emit();
      return true;
    } catch {
      this.micEnabled = false;
      this.emit('无法开启麦克风，请检查浏览器麦克风权限');
      return false;
    }
  }

  public setSpeakerEnabled(enabled: boolean): void {
    this.speakerEnabled = enabled;
    for (const el of this.remoteAudioEls.values()) {
      el.muted = !enabled;
      if (enabled) el.play().catch(() => {});
    }
    if (enabled && this.room) {
      this.room.startAudio().catch(() => {});
    }
    this.emit();
  }

  private cleanupAudioEls(): void {
    for (const el of this.remoteAudioEls.values()) {
      el.pause();
      el.srcObject = null;
      el.remove();
    }
    this.remoteAudioEls.clear();
  }

  public async disconnect(): Promise<void> {
    this.cleanupAudioEls();
    if (this.room) {
      const r = this.room;
      this.room = null;
      this.connected = false;
      try {
        await r.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    } else {
      this.connected = false;
    }
    this.micEnabled = true;
    this.speakerEnabled = true;
    this.emit();
  }
}

export const voiceClient = new VoiceChatClient();
